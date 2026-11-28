import { addDays, format, parseISO } from "date-fns";
import { collection, doc, getDocs, query, updateDoc, where, writeBatch } from "firebase/firestore";
import { db } from "../firebase";
import { createFirestoreService } from "../firestoreService";
import type { SessionRecord } from "../../types";
import { buildScheduleSessionDrafts, type ScheduleSessionInput } from "../scheduleSessions";

export { MAX_SCHEDULE_RANGE_DAYS, buildScheduleSessionDrafts } from "../scheduleSessions";
export type { ScheduleSessionDraft, ScheduleSessionInput } from "../scheduleSessions";

const service = createFirestoreService<SessionRecord>("sessions");

/**
 * Sunday-first weekday counts for bulk generation, e.g. `[2, 1, 0, 1, 0]`
 * means: 2 sessions every Sunday, 1 every Monday, 0 Tuesdays, 1 every
 * Wednesday, 0 Thursdays. Index 0 = Sunday … index 4 = Thursday (the app's
 * 5-day school week). Fridays/Saturdays are never scheduled.
 */
export type WeekdaySessionCounts = [number, number, number, number, number];

export interface BulkSessionInput {
  classId: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  weekdayCounts: WeekdaySessionCounts;
}

/** Pure date-math helper (exported for testing) — builds the list of session drafts a bulk-generate request will create. */
export function buildBulkSessionDrafts(
  input: BulkSessionInput
): Omit<SessionRecord, "id" | "createdAt">[] {
  const drafts: Omit<SessionRecord, "id" | "createdAt">[] = [];
  const start = parseISO(input.startDate);
  const end = parseISO(input.endDate);
  if (start > end) return drafts;

  let cursor = start;
  while (cursor <= end) {
    const jsDay = cursor.getDay(); // 0=Sun..6=Sat
    if (jsDay >= 0 && jsDay <= 4) {
      const count = input.weekdayCounts[jsDay] || 0;
      const dateStr = format(cursor, "yyyy-MM-dd");
      for (let slot = 1; slot <= count; slot++) {
        drafts.push({
          classId: input.classId,
          title: count > 1 ? `${dateStr} (${slot})` : dateStr,
          date: dateStr,
        });
      }
    }
    cursor = addDays(cursor, 1);
  }
  return drafts;
}

export async function createSessionsBulk(input: BulkSessionInput) {
  const drafts = buildBulkSessionDrafts(input);
  if (drafts.length === 0) return [];
  return service.createMany(drafts);
}

export function subscribeToSessions(
  classId: string,
  onData: (sessions: SessionRecord[]) => void,
  onError?: (error: Error) => void
) {
  // Ordered by the real session date first (earliest first). `title` is the
  // secondary sort key so that when a day has more than one session (e.g.
  // "2026-07-18 (1)", "2026-07-18 (2)") session 1 always lists before
  // session 2 instead of relying on Firestore's arbitrary tie-break.
  return service.subscribe(
    [
      service.where("classId", "==", classId),
      service.orderBy("date", "asc"),
      service.orderBy("title", "asc"),
    ],
    onData,
    onError
  );
}

export async function createSession(data: { classId: string; date: string }) {
  return service.create({
    classId: data.classId,
    date: data.date,
    title: data.date,
  } as Omit<SessionRecord, "id" | "createdAt">);
}

export async function updateSession(id: string, data: Partial<SessionRecord>) {
  return service.update(id, data);
}

export async function deleteSession(id: string) {
  return service.remove(id);
}

/**
 * The session for one period of one day, so a teacher can go straight from the "current period" indicator to its
 * attendance sheet. Reuses the session already made for that period; otherwise takes a bulk-generated session of that
 * day that no period has claimed yet; otherwise creates one. Returns the session id.
 */
export async function ensurePeriodSession(classId: string, date: string, period: number): Promise<string> {
  const snap = await getDocs(query(collection(db, "sessions"), where("classId", "==", classId), where("date", "==", date)));
  const list = snap.docs.map((d) => ({ ...(d.data() as Omit<SessionRecord, "id">), id: d.id }));
  const mine = list.find((s) => s.period === period);
  if (mine) return mine.id;
  const free = list.filter((s) => s.period == null).sort((a, b) => a.title.localeCompare(b.title))[0];
  if (free) {
    await updateDoc(doc(db, "sessions", free.id), { period });
    return free.id;
  }
  return service.create({ classId, date, title: `${date} (${period})`, period } as Omit<SessionRecord, "id" | "createdAt">);
}

export interface ScheduleSessionResult {
  created: number;
  /** Sessions made earlier without a period (bulk generation) that now belong to a period instead of being duplicated. */
  claimed: number;
  /** Periods that already had their session. */
  skipped: number;
}

/**
 * "Add from my schedule": creates the sessions the timetable calls for between two dates. Safe to run again — a period
 * that already has its session is left alone, and a session of that day created earlier without a period is given the
 * period rather than adding a duplicate (the same rule the "current period" card uses).
 */
export async function createSessionsFromSchedule(input: ScheduleSessionInput): Promise<ScheduleSessionResult> {
  const drafts = buildScheduleSessionDrafts(input);
  if (drafts.length === 0) return { created: 0, claimed: 0, skipped: 0 };

  const existing = new Map<string, (Omit<SessionRecord, "id"> & { id: string })[]>(); // classId|date → sessions
  for (const classId of Array.from(new Set(drafts.map((d) => d.classId)))) {
    const snap = await getDocs(query(collection(db, "sessions"), where("classId", "==", classId)));
    snap.docs.forEach((d) => {
      const data = d.data() as Omit<SessionRecord, "id">;
      if (data.date < input.startDate || data.date > input.endDate) return;
      const key = `${classId}|${data.date}`;
      existing.set(key, [...(existing.get(key) || []), { ...data, id: d.id }]);
    });
  }

  const result: ScheduleSessionResult = { created: 0, claimed: 0, skipped: 0 };
  const toCreate: Omit<SessionRecord, "id" | "createdAt">[] = [];
  const toClaim: { id: string; period: number }[] = [];
  for (const draft of drafts) {
    const day = existing.get(`${draft.classId}|${draft.date}`) || [];
    if (day.some((s) => s.period === draft.period)) {
      result.skipped++;
      continue;
    }
    const free = day.filter((s) => s.period == null).sort((a, b) => a.title.localeCompare(b.title))[0];
    if (free) {
      free.period = draft.period; // no longer free for the next period of this day
      toClaim.push({ id: free.id, period: draft.period });
      result.claimed++;
      continue;
    }
    toCreate.push({ classId: draft.classId, date: draft.date, title: `${draft.date} (${draft.period})`, period: draft.period });
    result.created++;
  }

  for (let i = 0; i < toClaim.length; i += 400) {
    const batch = writeBatch(db);
    toClaim.slice(i, i + 400).forEach((c) => batch.update(doc(db, "sessions", c.id), { period: c.period }));
    await batch.commit();
  }
  if (toCreate.length > 0) await service.createMany(toCreate);
  return result;
}
