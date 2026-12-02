import { doc, runTransaction, collection, serverTimestamp, getDocs, query, where, writeBatch, increment } from "firebase/firestore";
import { auth, db } from "../firebase";
import { createFirestoreService } from "../firestoreService";
import type { PointsTransaction, PointsReason } from "../../types";
import { BADGE_CATALOG, evaluateBadgesForStudent } from "./badgesService";
import { toMillis } from "../timestamps";
import { getDocsFromAny } from "../safeQueries";
import { markRankingStale } from "./classRankingsService";
import { sendParentAlert } from "./parentAlertsService";

const service = createFirestoreService<PointsTransaction>("pointsTransactions");

/** What is needed to take one mark back: the log entry to delete and the amount to subtract from the student's total. */
export interface UndoableMark {
  id: string;
  studentId: string;
  classId: string;
  amount: number;
}

/**
 * Takes marks back: deletes their log entries and subtracts the amounts from the students' running totals, in batched
 * writes (totals use `increment`, so they stay right even if another mark landed in the meantime). Parent alerts that
 * were already sent and badges already awarded are not withdrawn.
 */
export async function undoPointsTransactions(marks: UndoableMark[]): Promise<void> {
  const CHUNK = 190; // each mark is one delete; plus at most one total update per student — well under 500 ops
  for (let i = 0; i < marks.length; i += CHUNK) {
    const group = marks.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    const perStudent = new Map<string, number>();
    group.forEach((m) => {
      batch.delete(doc(db, "pointsTransactions", m.id));
      perStudent.set(m.studentId, (perStudent.get(m.studentId) || 0) + m.amount);
    });
    perStudent.forEach((sum, studentId) => {
      if (sum !== 0) batch.update(doc(db, "students", studentId), { points: increment(-sum) });
    });
    await batch.commit();
  }
  new Set(marks.map((m) => m.classId)).forEach((classId) => markRankingStale(classId));
}

export function subscribeToStudentPointsHistory(
  studentId: string,
  onData: (transactions: PointsTransaction[]) => void,
  onError?: (error: Error) => void
) {
  return service.subscribe(
    [service.where("studentId", "==", studentId), service.orderBy("createdAt", "desc")],
    onData,
    onError
  );
}

/**
 * Teacher view of a student's points history. Firestore rules are not filters, so a teacher's query must carry a
 * filter the rules can verify (`awardedBy` = the teacher); `orderBy` is dropped (no composite index) and the
 * list is sorted here instead.
 */
export function subscribeToStudentPointsHistoryAsTeacher(
  studentId: string,
  teacherUid: string,
  onData: (transactions: PointsTransaction[]) => void,
  onError?: (error: Error) => void
) {
  return service.subscribe(
    [service.where("studentId", "==", studentId), service.where("awardedBy", "==", teacherUid)],
    (rows) => onData([...rows].sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))),
    onError
  );
}

/**
 * Awards (or deducts) points for a student. Runs as a Firestore transaction so
 * the student's running total and the transaction log stay consistent even
 * under concurrent writes ("instant updates" from the spec). After the points
 * total changes, badge criteria are re-evaluated so new badges are awarded
 * automatically (the "automatic badge engine").
 */
export async function awardPoints(data: {
  studentId: string;
  classId: string;
  amount: number;
  reason: PointsReason;
  note?: string;
  awardedBy: string;
  /** The session the mark was given in, if any (shown in the Session Summary). */
  sessionId?: string;
}) {
  const studentRef = doc(db, "students", data.studentId);
  const transactionRef = doc(collection(db, "pointsTransactions"));

  let newTotal = 0;

  await runTransaction(db, async (tx) => {
    const studentSnap = await tx.get(studentRef);
    if (!studentSnap.exists()) {
      throw new Error("Student not found.");
    }
    const currentPoints = (studentSnap.data().points as number) || 0;
    newTotal = currentPoints + data.amount;

    tx.update(studentRef, { points: newTotal });
    tx.set(transactionRef, {
      studentId: data.studentId,
      classId: data.classId,
      amount: data.amount,
      reason: data.reason,
      note: data.note || "",
      awardedBy: data.awardedBy,
      ...(data.sessionId ? { sessionId: data.sessionId } : {}),
      createdAt: serverTimestamp(),
    });
  });

  markRankingStale(data.classId);

  // Instant alert + log entry for the parent.
  if (data.amount !== 0) {
    sendParentAlert({
      studentId: data.studentId,
      classId: data.classId,
      type: "points",
      tone: data.amount > 0 ? "positive" : "negative",
      amount: data.amount,
      reason: data.reason,
      text: (data.note || "").trim().slice(0, 160),
    });
  }

  // Self-healing re-evaluation: check if the new total unlocks any badges.
  // Fire-and-forget like the parent alert above: the teacher's press must not wait on the
  // badge check (its extra read/write round trips were most of the visible delay), and the
  // engine can always be re-run on demand if one is ever missed.
  void evaluateBadgesForStudent(data.studentId, newTotal).catch((err) => {
    console.error("Badge re-check failed", err);
  });

  return {
    newTotal,
    undo: { id: transactionRef.id, studentId: data.studentId, classId: data.classId, amount: data.amount } as UndoableMark,
  };
}

/** One-off (non-realtime) fetch of a student's points transactions within a date range, for report emails. */
export async function getPointsForStudentInRange(
  studentId: string,
  startMs: number,
  endMs: number
): Promise<PointsTransaction[]> {
  const col = collection(db, "pointsTransactions");
  const uid = auth.currentUser?.uid;
  // Parent / student: the plain studentId query. Teacher: the points they awarded (rules can verify awardedBy).
  const queries = [query(col, where("studentId", "==", studentId))];
  if (uid) queries.push(query(col, where("studentId", "==", studentId), where("awardedBy", "==", uid)));
  const all = await getDocsFromAny<PointsTransaction>("points", queries);
  return all.filter((txn) => {
    const created = toMillis(txn.createdAt);
    return created >= startMs && created <= endMs;
  });
}

/** Gives the same mark to several students at once (e.g. a whole group). Resolves with the saved marks (for Undo). */
export async function awardPointsToMany(
  studentIds: string[],
  data: Omit<Parameters<typeof awardPoints>[0], "studentId">
): Promise<{ count: number; undo: UndoableMark[] }> {
  const results = await Promise.allSettled(studentIds.map((studentId) => awardPoints({ ...data, studentId })));
  const failed = results.filter((r) => r.status === "rejected").length;
  if (failed === results.length && failed > 0) throw new Error("Could not save the marks.");
  const undo = results.flatMap((r) => (r.status === "fulfilled" ? [r.value.undo] : []));
  return { count: undo.length, undo };
}

/** Every mark the teacher gave inside one session (one-off fetch, oldest first). */
export async function getSessionTransactions(sessionId: string, teacherId: string): Promise<PointsTransaction[]> {
  const snapshot = await getDocs(
    query(
      collection(db, "pointsTransactions"),
      where("sessionId", "==", sessionId),
      where("awardedBy", "==", teacherId)
    )
  );
  return snapshot.docs
    .map((d) => ({ id: d.id, ...d.data() } as PointsTransaction))
    .sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
}

export interface SheetMark {
  /** Signed: positive = gained, negative = deducted. */
  amount: number;
  reason: PointsReason;
  note?: string;
  /** Marks from the mark sheet are assessments (quiz, exam…): reports list them apart from the detailed points. */
  assessment?: { kind: string; label?: string; name: string };
}

export interface SheetEntry {
  studentId: string;
  marks: SheetMark[];
  /** The student's points / badges as the teacher's screen has them — used to decide whether a badge may be due. */
  currentPoints: number;
  badgeIds: string[];
}

/**
 * Saves a whole mark sheet (many students × several reasons) in a few batched writes: one log entry per mark plus ONE
 * running-total update per student (using increment, so no reads are needed and totals stay correct even if another
 * mark lands at the same moment). Much cheaper than one transaction per mark. Badges are only re-checked for students
 * whose new total crosses a badge threshold. Resolves with the ids of the students that were saved; students in a
 * failed batch are left out so the caller can keep their cells.
 */
export async function awardSheet(
  classId: string,
  awardedBy: string,
  entries: SheetEntry[]
): Promise<{ saved: string[]; failed: string[]; undo: UndoableMark[] }> {
  const MAX_OPS = 400; // Firestore allows 500 per batch
  const saved: string[] = [];
  const failed: string[] = [];
  const undo: UndoableMark[] = [];
  const pendingUndo = new Map<string, UndoableMark[]>(); // per student, kept only once its batch is committed

  let batch = writeBatch(db);
  let ops = 0;
  let inBatch: SheetEntry[] = [];

  const commit = async () => {
    if (inBatch.length === 0) return;
    const group = inBatch;
    try {
      await batch.commit();
      group.forEach((e) => {
        saved.push(e.studentId);
        undo.push(...(pendingUndo.get(e.studentId) || []));
      });
    } catch (err) {
      console.error("Mark sheet batch failed", err);
      group.forEach((e) => failed.push(e.studentId));
    }
    batch = writeBatch(db);
    ops = 0;
    inBatch = [];
  };

  for (const entry of entries) {
    const need = 1 + entry.marks.length;
    if (ops + need > MAX_OPS) await commit();
    const total = entry.marks.reduce((sum, m) => sum + m.amount, 0);
    batch.update(doc(db, "students", entry.studentId), { points: increment(total) });
    const marksUndo: UndoableMark[] = [];
    pendingUndo.set(entry.studentId, marksUndo);
    for (const m of entry.marks) {
      const markRef = doc(collection(db, "pointsTransactions"));
      marksUndo.push({ id: markRef.id, studentId: entry.studentId, classId, amount: m.amount });
      batch.set(markRef, {
        studentId: entry.studentId,
        classId,
        amount: m.amount,
        reason: m.reason,
        note: m.note || "",
        awardedBy,
        ...(m.assessment
          ? {
              assessmentKind: m.assessment.kind,
              ...(m.assessment.label ? { assessmentLabel: m.assessment.label } : {}),
              assessmentName: m.assessment.name,
            }
          : {}),
        createdAt: serverTimestamp(),
      });
    }
    ops += need;
    inBatch.push(entry);
  }
  await commit();

  if (saved.length > 0) markRankingStale(classId);

  // One instant alert per saved student, summarising the whole sheet (net marks).
  for (const id of saved) {
    const e = entries.find((x) => x.studentId === id);
    if (!e) continue;
    const net = e.marks.reduce((sum, m) => sum + m.amount, 0);
    if (net === 0) continue;
    const names = e.marks.map((m) => m.assessment?.name || m.note || "").filter(Boolean);
    sendParentAlert({
      studentId: id,
      classId,
      type: "points",
      tone: net > 0 ? "positive" : "negative",
      amount: net,
      reason: e.marks.length === 1 ? e.marks[0].reason : "manual",
      text: names.join(", ").slice(0, 160),
    });
  }

  // Badge check only where a threshold was actually crossed (avoids a read per student).
  const byId = new Map(entries.map((e) => [e.studentId, e]));
  await Promise.allSettled(
    saved.map(async (id) => {
      const e = byId.get(id)!;
      const newTotal = e.currentPoints + e.marks.reduce((sum, m) => sum + m.amount, 0);
      const due = BADGE_CATALOG.some(
        (b) => b.criteria.type === "points_threshold" && b.criteria.value !== undefined && newTotal >= b.criteria.value && !e.badgeIds.includes(b.id)
      );
      if (due) await evaluateBadgesForStudent(id, newTotal);
    })
  );

  return { saved, failed, undo };
}
