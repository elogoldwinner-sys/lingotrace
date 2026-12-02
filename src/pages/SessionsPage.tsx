import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { startOfWeek, addDays, format as formatDate, parseISO } from "date-fns";
import { Plus, Minus, Trash2, Disc3, ChevronDown, X, Layers, NotebookPen, Users, ClipboardList, CalendarCheck, CalendarClock } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { useParentAlertsEnabled } from "../contexts/SchoolContext";
import { buildNoteAlertText, finishWhatsappTab, openPendingWhatsappTab } from "../lib/parentAlerts";
import { subscribeToClasses } from "../lib/services/classesService";
import { subscribeToStudents } from "../lib/services/studentsService";
import { awardPoints, awardPointsToMany } from "../lib/services/pointsService";
import { usePointsUndo } from "../lib/hooks/usePointsUndo";
import { useUndo } from "../contexts/UndoContext";
import { studentDisplayName } from "../lib/studentName";
import { createNote } from "../lib/services/notesService";
import RichTextEditor from "../components/common/RichTextEditor";
import { richHtmlToPlainText, sanitizeRichHtml } from "../lib/richText";
import {
  subscribeToSessions,
  createSession,
  createSessionsBulk,
  deleteSession,
  type WeekdaySessionCounts,
} from "../lib/services/sessionsService";
import { subscribeToAttendanceBySession } from "../lib/services/attendanceService";
import type {
  ClassRecord,
  SessionRecord,
  StudentRecord,
  PointsReason,
  AttendanceRecord,
  AttendanceStatus,
  NoteSentiment,
} from "../types";
import Modal from "../components/common/Modal";
import EmptyState from "../components/common/EmptyState";
import Spinner from "../components/common/Spinner";
import ClassSelector from "../components/common/ClassSelector";
import NumberedHeadsModal from "../components/common/NumberedHeadsModal";
import FeatureGate from "../components/common/FeatureGate";
import SessionSummaryModal from "../components/common/SessionSummaryModal";
import SessionAttendanceModal from "../components/common/SessionAttendanceModal";
import NamesWheelModal from "../components/common/NamesWheelModal";
import SoundToggle from "../components/common/SoundToggle";
import StudentSearchBox from "../components/common/StudentSearchBox";
import { filterStudentsByQuery } from "../lib/searchStudents";
import { sortByName, useRosterSort } from "../lib/rosterSort";
import { unlockSound } from "../lib/sounds";
import MarkReinforcement, { type MarkReinforcementEvent } from "../components/common/MarkReinforcement";
import { reasonsForAmount, POSITIVE_POINTS_REASONS } from "../lib/pointsReasons";
import ReasonPicker, { useSaveCustomReason } from "../components/common/ReasonPicker";
import FixedReasonBar from "../components/common/FixedReasonBar";
import { activeFixedReason, getReasonDefaults } from "../lib/reasonDefaults";
import { useConfirm } from "../contexts/ConfirmContext";
import { useSchedule } from "../lib/useSchedule";
import { buildScheduleSessionDrafts, createSessionsFromSchedule, MAX_SCHEDULE_RANGE_DAYS } from "../lib/services/sessionsService";
import TimetableModal from "../components/common/TimetableModal";

const STATUS_STYLES: Record<AttendanceStatus, string> = {
  present: "bg-green-100 text-green-700 border-green-300",
  absent: "bg-red-100 text-red-700 border-red-300",
  late: "bg-gold-100 text-gold-700 border-gold-300",
  excused: "bg-navy-100 text-navy border-navy-200",
};

// Sunday-first, 5-day school week.
const WEEKDAY_LABELS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"];

// Only students flagged present or late in the active session are eligible for random pick.
const RANDOM_PICK_ELIGIBLE_STATUSES: AttendanceStatus[] = ["present", "late"];

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * `archived` shows the same weeks with every feature intact, but only the ones older than last
 * week; the normal Sessions page shows the current week and the week before. The split is
 * computed from the dates each time, so weeks move to the Archive on their own.
 */
export default function SessionsPage({ archived = false }: { archived?: boolean }) {
  const { t, i18n } = useTranslation();
  const confirm = useConfirm();
  const registerUndo = usePointsUndo();
  const { notifyError } = useUndo();
  const { user, profile } = useAuth();
  const parentAlerts = useParentAlertsEnabled();
  const [classes, setClasses] = useState<ClassRecord[]>([]);
  const [selectedClassId, setSelectedClassId] = useState("");
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);

  const [date, setDate] = useState(todayISO());

  // Bulk-generation form state — just the date range + weekly distribution now.
  const [bulkStart, setBulkStart] = useState(todayISO());
  const [bulkEnd, setBulkEnd] = useState(todayISO());
  const [weekdayCounts, setWeekdayCounts] = useState<WeekdaySessionCounts>([0, 1, 1, 1, 1]);

  // "Add from my schedule": sessions created from the teacher's timetable for a date range.
  const { schedule } = useSchedule();
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [timetableOpen, setTimetableOpen] = useState(false);
  const [schedStart, setSchedStart] = useState(() => formatDate(new Date(), "yyyy-MM-dd"));
  const [schedEnd, setSchedEnd] = useState(() => formatDate(addDays(new Date(), 27), "yyyy-MM-dd"));
  const [schedScope, setSchedScope] = useState<"class" | "all">("class");
  const [schedBusy, setSchedBusy] = useState(false);
  const [schedError, setSchedError] = useState("");
  const [schedResult, setSchedResult] = useState("");

  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [pointsModalStudent, setPointsModalStudent] = useState<StudentRecord | null>(null);
  const [pointsAmount, setPointsAmount] = useState(1);
  const [pointsReason, setPointsReason] = useState<PointsReason>(POSITIVE_POINTS_REASONS[0]);
  const [pointsNote, setPointsNote] = useState("");
  const [rememberReason, setRememberReason] = useState(true);
  const saveCustomReason = useSaveCustomReason();

  const [noteModalStudent, setNoteModalStudent] = useState<StudentRecord | null>(null);
  // Formatted note body (HTML) from the editor.
  const [noteContent, setNoteContent] = useState("");
  const [noteSentiment, setNoteSentiment] = useState<NoteSentiment>("positive");
  const [noteSubmitting, setNoteSubmitting] = useState(false);

  const [wheelOpen, setWheelOpen] = useState(false);
  // Written reinforcement ("Perfect!", "Oops!"…) flashed on screen after a mark is saved.
  const [reinforcement, setReinforcement] = useState<MarkReinforcementEvent | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [pickNotice, setPickNotice] = useState("");
  // Random pick works in rounds: nobody is picked twice until every eligible student has had a turn.
  const pickedIdsRef = useRef<Set<string>>(new Set());
  const lastPickedIdRef = useRef<string | null>(null);
  // Mirrors pickedIdsRef.size so the "x of y picked" hint re-renders.
  const [pickedCount, setPickedCount] = useState(0);
  const [groupPickOpen, setGroupPickOpen] = useState(false);
  const [summarySession, setSummarySession] = useState<SessionRecord | null>(null);
  const [attendanceReportSession, setAttendanceReportSession] = useState<SessionRecord | null>(null);
  // "Give the same mark to the whole group" tick in the marks window.
  const [awardWholeGroup, setAwardWholeGroup] = useState(false);

  // Active session (the one currently expanded to apply session procedures)
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [rosterQuery, setRosterQuery] = useState("");
  // Deep link: ?classId=…&sessionId=… opens that session ready to run.
  const [searchParams] = useSearchParams();
  const focusClass = searchParams.get("classId");
  const focusSession = searchParams.get("sessionId");
  const focusedRef = useRef<string | null>(null);
  const [sessionAttendance, setSessionAttendance] = useState<AttendanceRecord[]>([]);

  // Which week groups are expanded. Keyed by that week's Sunday (yyyy-MM-dd).
  const [expandedWeeks, setExpandedWeeks] = useState<Set<string>>(new Set());
  // Tracks which class we've already applied the "open latest week" default
  // for, so a teacher's manual expand/collapse of an older week isn't
  // stomped on every time the sessions snapshot re-fires.
  const defaultedClassRef = useRef<string | null>(null);

  useEffect(() => {
    if (!user) return;
    const unsubscribe = subscribeToClasses(user.uid, (data) => {
      setClasses(data);
      if (!selectedClassId && data.length > 0) {
        // Arriving from the attendance page / "current period" card: open that class.
        setSelectedClassId(focusClass && data.some((c) => c.id === focusClass) ? focusClass : data[0].id);
      }
    });
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  useEffect(() => {
    if (!selectedClassId) {
      setStudents([]);
      return;
    }
    const unsubscribe = subscribeToStudents(selectedClassId, setStudents);
    return unsubscribe;
  }, [selectedClassId]);

  useEffect(() => {
    if (!selectedClassId) return;
    setLoading(true);
    setActiveSessionId(null);
    const unsubscribe = subscribeToSessions(
      selectedClassId,
      (data) => {
        setSessions(data);
        setLoading(false);
      },
      () => setLoading(false)
    );
    return unsubscribe;
  }, [selectedClassId]);

  // A new session (or class) starts a fresh random-pick round.
  useEffect(() => {
    pickedIdsRef.current = new Set();
    lastPickedIdRef.current = null;
    setPickedCount(0);
  }, [activeSessionId, selectedClassId]);

  useEffect(() => {
    if (!activeSessionId) {
      setSessionAttendance([]);
      return;
    }
    const unsubscribe = subscribeToAttendanceBySession(activeSessionId, setSessionAttendance);
    return unsubscribe;
  }, [activeSessionId]);

  // Search-by-name for the roster: the filter never changes who is in the class (wheel, picks and totals still use everyone).
  const { alpha, setAlpha } = useRosterSort();
  const visibleStudents = useMemo(() => {
    const found = filterStudentsByQuery(students, rosterQuery);
    return alpha ? sortByName(found, i18n.language) : found;
  }, [students, rosterQuery, alpha, i18n.language]);
  useEffect(() => setRosterQuery(""), [activeSessionId, selectedClassId]);

  const sessionAttendanceByStudent = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    sessionAttendance.forEach((r) => map.set(r.studentId, r));
    return map;
  }, [sessionAttendance]);

  // Group sessions into their Sunday-first school week. `sessions` already
  // arrives sorted ascending by date, so each group's contents stay sorted
  // too; we just bucket them and then list the weeks most-recent-first so
  // the latest week (the one open by default) is the one teachers see
  // without scrolling. Week numbers count up chronologically (Week 1 =
  // earliest week) regardless of that most-recent-first display order.
  const weekGroups = useMemo(() => {
    const byWeek = new Map<string, SessionRecord[]>();
    for (const s of sessions) {
      const weekStart = startOfWeek(parseISO(s.date), { weekStartsOn: 0 });
      const key = formatDate(weekStart, "yyyy-MM-dd");
      const bucket = byWeek.get(key);
      if (bucket) bucket.push(s);
      else byWeek.set(key, [s]);
    }
    const ascendingKeys = Array.from(byWeek.keys()).sort((a, b) => a.localeCompare(b));
    const weekNumberByKey = new Map(ascendingKeys.map((key, index) => [key, index + 1]));
    return Array.from(byWeek.entries())
      .map(([key, weekSessions]) => ({
        key,
        weekStart: parseISO(key),
        weekNumber: weekNumberByKey.get(key)!,
        sessions: weekSessions,
      }))
      .sort((a, b) => b.key.localeCompare(a.key));
  }, [sessions]);

  // Current and previous week stay on Sessions; anything older is archived (Sunday-first weeks, like the grouping above).
  // Weeks after the current one are kept out of the list until the teacher asks to see them, to avoid a crowded page.
  const currentWeekKey = formatDate(startOfWeek(new Date(), { weekStartsOn: 0 }), "yyyy-MM-dd");
  const keepFromKey = formatDate(addDays(startOfWeek(new Date(), { weekStartsOn: 0 }), -7), "yyyy-MM-dd");
  const visibleWeeks = useMemo(
    () => weekGroups.filter((w) => (archived ? w.key < keepFromKey : w.key >= keepFromKey && w.key <= currentWeekKey)),
    [weekGroups, archived, keepFromKey, currentWeekKey]
  );
  /** Next week first, then the weeks after it. */
  const upcomingWeeks = useMemo(
    () => (archived ? [] : weekGroups.filter((w) => w.key > currentWeekKey).sort((a, b) => a.key.localeCompare(b.key))),
    [weekGroups, archived, currentWeekKey]
  );
  const [showUpcoming, setShowUpcoming] = useState(false);
  const shownWeeks = showUpcoming ? [...upcomingWeeks, ...visibleWeeks] : visibleWeeks;

  // Reset the "latest week open" default whenever the selected class
  // changes, then apply it once the first batch of weeks for that class
  // has loaded.
  useEffect(() => {
    defaultedClassRef.current = null;
    setExpandedWeeks(new Set());
    setShowUpcoming(false);
  }, [selectedClassId]);

  useEffect(() => {
    if (defaultedClassRef.current === selectedClassId) return;
    if (visibleWeeks.length === 0) return;
    setExpandedWeeks(new Set([visibleWeeks[0].key]));
    defaultedClassRef.current = selectedClassId;
  }, [visibleWeeks, selectedClassId]);

  // Open the linked session once its class's sessions have loaded: expand its week, activate it and scroll to it.
  useEffect(() => {
    if (!focusSession || focusedRef.current === focusSession) return;
    const target = sessions.find((s) => s.id === focusSession);
    if (!target || target.classId !== selectedClassId) return;
    focusedRef.current = focusSession;
    const weekKey = formatDate(startOfWeek(parseISO(target.date), { weekStartsOn: 0 }), "yyyy-MM-dd");
    if (weekKey > currentWeekKey) setShowUpcoming(true); // a linked session in a later week must be visible
    setExpandedWeeks((prev) => new Set(prev).add(weekKey));
    setActiveSessionId(target.id);
    window.setTimeout(() => document.getElementById(`session-${target.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
  }, [sessions, focusSession, selectedClassId, currentWeekKey]);

  function toggleWeek(key: string) {
    setExpandedWeeks((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  /** The reason to pre-select: the teacher's default for this class (if one is in effect), else the first built-in one. It is only a starting choice — the picker still lets them choose another. */
  function startingReason(classId: string, amount: number): { reason: PointsReason; note: string } {
    const fixed = activeFixedReason(getReasonDefaults(profile), classId, amount >= 0, activeSessionId);
    if (fixed) return { reason: fixed.reason, note: fixed.note || "" };
    return { reason: reasonsForAmount(amount)[0], note: "" };
  }

  function openPointsModal(student: StudentRecord, direction: 1 | -1 = 1) {
    const start = startingReason(student.classId, direction);
    setPointsAmount(direction * 1);
    setPointsReason(start.reason);
    setPointsNote(start.note);
    setAwardWholeGroup(false);
    setPointsModalStudent(student);
  }

  /** Keeps the selected reason valid for the current sign of the amount — resetting to that side's first option (and clearing the custom-detail box) the moment the sign flips, e.g. from typing a negative number directly into the amount field. */
  function handlePointsAmountChange(next: number) {
    const flipped = (next < 0) !== (pointsAmount < 0);
    setPointsAmount(next);
    if (flipped) {
      const start = startingReason(pointsModalStudent?.classId || selectedClassId, next);
      setPointsReason(start.reason);
      setPointsNote(start.note);
    }
  }

  function openNoteModal(student: StudentRecord) {
    setNoteContent("");
    setNoteSentiment("positive");
    setNoteModalStudent(student);
  }

  function resetRandomPickRound() {
    pickedIdsRef.current = new Set();
    lastPickedIdRef.current = null;
    setPickedCount(0);
    setPickNotice("");
  }

  /** Students who can be picked: only those flagged present or late in the active session. */
  const eligibleStudents = useMemo(
    () =>
      students.filter((st) => {
        const status = sessionAttendanceByStudent.get(st.id)?.status;
        return status && RANDOM_PICK_ELIGIBLE_STATUSES.includes(status);
      }),
    [students, sessionAttendanceByStudent]
  );
  const eligibleIds = useMemo(() => new Set(eligibleStudents.map((st) => st.id)), [eligibleStudents]);

  /**
   * Decides who the wheel will stop on (called when the teacher spins).
   * Same rules as before: only present/late students are in the draw, nobody
   * is picked twice until everyone has had a turn, and a new round's first
   * pick can't be the student who just finished the previous round.
   */
  function handleWheelDraw(): string | null {
    const eligible = eligibleStudents;
    if (eligible.length === 0) {
      setPickNotice(t("sessions.noEligibleForPick"));
      return null;
    }
    setPickNotice("");

    let pool = eligible.filter((st) => !pickedIdsRef.current.has(st.id));
    if (pool.length === 0) {
      pickedIdsRef.current = new Set();
      pool = eligible;
      if (eligible.length > 1 && lastPickedIdRef.current) {
        pool = eligible.filter((st) => st.id !== lastPickedIdRef.current);
      }
    }
    return pool[Math.floor(Math.random() * pool.length)].id;
  }

  /** The wheel has stopped: record the pick and highlight the student. */
  function handleWheelLanded(studentId: string) {
    const winner = students.find((st) => st.id === studentId);
    if (!winner) return;
    pickedIdsRef.current.add(winner.id);
    lastPickedIdRef.current = winner.id;
    setPickedCount(pickedIdsRef.current.size);
    setHighlightedId(winner.id);
  }

  /** The chosen name has been on screen long enough (or the teacher tapped the button): open the marks window. */
  function handleWheelContinue(studentId: string) {
    const winner = students.find((st) => st.id === studentId);
    if (winner) openPointsModal(winner);
  }

  /** Students of `student`'s group who can receive a group mark (not absent/excused in this session). */
  function groupRecipients(student: StudentRecord): StudentRecord[] {
    if (!student.group) return [student];
    return students.filter((st) => {
      if (st.group !== student.group) return false;
      if (st.id === student.id) return true;
      const status = sessionAttendanceByStudent.get(st.id)?.status;
      return status !== "absent" && status !== "excused";
    });
  }

  async function handleAwardPoints(e: React.FormEvent) {
    e.preventDefault();
    if (!pointsModalStudent || !user) return;
    const customText = pointsReason === "custom" ? pointsNote.trim() : "";
    if (pointsReason === "custom" && !customText) return;
    unlockSound();
    // Optimistic: close the modal and show the reinforcement right away instead of waiting on the
    // Firestore round trips. The save runs in the background, the live listener lands the new total,
    // and a failure surfaces as an error toast.
    const target = pointsModalStudent;
    const wholeGroup = awardWholeGroup && !!target.group;
    const recipientIds = wholeGroup ? groupRecipients(target).map((st) => st.id) : [];
    const base = {
      classId: target.classId,
      amount: pointsAmount,
      reason: pointsReason,
      note: customText || undefined,
      awardedBy: user.uid,
      sessionId: activeSessionId || undefined,
    };
    if (pointsAmount !== 0) setReinforcement({ id: Date.now(), amount: pointsAmount });
    setPointsModalStudent(null);
    setHighlightedId(null);
    try {
      if (customText && rememberReason) await saveCustomReason(target.classId, pointsAmount >= 0, customText);
      if (wholeGroup) {
        const { undo } = await awardPointsToMany(recipientIds, base);
        registerUndo(undo, t("undo.groupWho", { defaultValue: "{{count}} students", count: undo.length }));
      } else {
        const { undo } = await awardPoints({ ...base, studentId: target.id });
        registerUndo([undo], studentDisplayName(target, i18n.language));
      }
    } catch (err) {
      console.error("Saving the mark failed", err);
      notifyError(t("points.saveFailed", "Couldn't save the mark. Please try again."));
    }
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    const plainNote = richHtmlToPlainText(noteContent);
    if (!noteModalStudent || !user || !plainNote) return;
    // Automatic parent alert: open the parent's WhatsApp chat right away (inside the click) when the school has it on.
    const waNumber = parentAlerts ? noteModalStudent.parentWhatsapp : undefined;
    const win = waNumber ? openPendingWhatsappTab() : null;
    setNoteSubmitting(true);
    try {
      await createNote({
        studentId: noteModalStudent.id,
        classId: noteModalStudent.classId,
        authorId: user.uid,
        content: plainNote,
        contentHtml: sanitizeRichHtml(noteContent),
        sentiment: noteSentiment,
        visibleToParent: true,
        sessionId: activeSessionId || undefined,
      });
      if (waNumber) {
        const className = classes.find((c) => c.id === noteModalStudent.classId)?.name || "";
        finishWhatsappTab(
          win,
          waNumber,
          buildNoteAlertText({
            header: t("alerts.noteHeader", { student: noteModalStudent.name, className }),
            positive: noteSentiment === "positive",
            label: noteSentiment === "positive" ? t("alerts.positive") : t("alerts.negative"),
            content: plainNote,
          })
        );
      }
      setNoteModalStudent(null);
    } catch (err) {
      win?.close();
      throw err;
    } finally {
      setNoteSubmitting(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    await createSession({ classId: selectedClassId, date });
    setModalOpen(false);
  }

  async function handleBulkGenerate(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedClassId) return;
    setBulkSubmitting(true);
    try {
      await createSessionsBulk({
        classId: selectedClassId,
        startDate: bulkStart,
        endDate: bulkEnd,
        weekdayCounts,
      });
      setBulkModalOpen(false);
    } finally {
      setBulkSubmitting(false);
    }
  }

  const timetable = profile?.timetable;
  const schedRangeDays = Math.round((parseISO(schedEnd).getTime() - parseISO(schedStart).getTime()) / 86_400_000) + 1;
  const schedRangeOk = !isNaN(schedRangeDays) && schedRangeDays >= 1 && schedRangeDays <= MAX_SCHEDULE_RANGE_DAYS;
  const schedDrafts = useMemo(() => {
    if (!schedule || !schedRangeOk) return [];
    const classIds = schedScope === "all" ? classes.map((c) => c.id) : selectedClassId ? [selectedClassId] : [];
    return buildScheduleSessionDrafts({ schedule, timetable: timetable || {}, classIds, startDate: schedStart, endDate: schedEnd });
  }, [schedule, timetable, classes, selectedClassId, schedScope, schedStart, schedEnd, schedRangeOk]);

  function openScheduleModal() {
    setSchedResult("");
    setSchedError("");
    setScheduleModalOpen(true);
  }

  async function handleScheduleGenerate() {
    if (!schedule || schedDrafts.length === 0 || schedBusy) return;
    setSchedBusy(true);
    setSchedError("");
    try {
      const r = await createSessionsFromSchedule({
        schedule,
        timetable: timetable || {},
        classIds: Array.from(new Set(schedDrafts.map((d) => d.classId))),
        startDate: schedStart,
        endDate: schedEnd,
      });
      const existing = r.skipped + r.claimed;
      const hasUpcoming = schedDrafts.some((d) => formatDate(startOfWeek(parseISO(d.date), { weekStartsOn: 0 }), "yyyy-MM-dd") > currentWeekKey);
      setSchedResult(
        t("sessions.fromScheduleDone", { defaultValue: "Added {{count}} sessions.", count: r.created }) +
          (r.created > 0 && hasUpcoming ? " " + t("sessions.fromScheduleUpcomingHint", "Weeks after this one stay hidden until you press “Show upcoming weeks”.") : "") +
          (existing > 0 ? " " + t("sessions.fromScheduleExisting", { defaultValue: "{{count}} periods already had a session, so they were left as they are.", count: existing }) : "")
      );
    } catch (err) {
      console.error("Adding sessions from the schedule failed", err);
      setSchedError(t("sessions.fromScheduleError", "Couldn't add the sessions. Please try again."));
    } finally {
      setSchedBusy(false);
    }
  }

  function updateWeekdayCount(index: number, value: number) {
    setWeekdayCounts((prev) => {
      const next = [...prev] as WeekdaySessionCounts;
      next[index] = Math.max(0, Math.min(4, value));
      return next;
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <h1 className="text-2xl font-semibold text-navy">{t(archived ? "sessions.archiveTitle" : "sessions.title")}</h1>
        <div className={`flex flex-wrap items-center gap-3 ${archived ? "hidden" : ""}`}>
          <button onClick={openScheduleModal} className="btn-secondary" disabled={classes.length === 0}>
            <CalendarClock size={16} />
            {t("sessions.fromSchedule", "Add from my schedule")}
          </button>
          <button
            onClick={() => setBulkModalOpen(true)}
            className="btn-secondary"
            disabled={!selectedClassId}
          >
            <Layers size={16} />
            {t("sessions.bulkGenerate")}
          </button>
          <button onClick={() => setModalOpen(true)} className="btn-primary" disabled={!selectedClassId}>
            <Plus size={16} />
            {t("sessions.newSession")}
          </button>
        </div>
      </div>

      <ClassSelector classes={classes} selectedClassId={selectedClassId} onSelect={setSelectedClassId} />

      {!archived && selectedClassId && <FixedReasonBar classId={selectedClassId} activeSessionId={activeSessionId} />}

      {loading ? (
        <Spinner />
      ) : sessions.length === 0 ? (
        <EmptyState message={t("sessions.noSessions")} icon="📝" />
      ) : visibleWeeks.length === 0 && upcomingWeeks.length === 0 ? (
        <EmptyState message={t(archived ? "sessions.archiveEmpty" : "sessions.allArchived")} icon={archived ? "🗄️" : "📝"} />
      ) : (
        <div className="space-y-3">
          {archived && <p className="text-sm text-cream-600">{t("sessions.archiveHint")}</p>}
          {upcomingWeeks.length > 0 && (
            <button
              type="button"
              onClick={() => setShowUpcoming((v) => !v)}
              aria-expanded={showUpcoming}
              className="flex w-full items-center justify-between gap-2 rounded-xl border border-dashed border-cream-400 bg-white px-5 py-3 text-sm font-semibold text-navy transition hover:bg-cream-300/30"
            >
              <span>
                {showUpcoming
                  ? t("sessions.hideUpcoming", "Hide upcoming weeks")
                  : t("sessions.showUpcoming", { defaultValue: "Show upcoming weeks ({{count}})", count: upcomingWeeks.length })}
              </span>
              <ChevronDown size={18} className={`text-cream-600 transition-transform ${showUpcoming ? "rotate-180" : ""}`} />
            </button>
          )}
          {shownWeeks.length === 0 && <p className="text-sm text-cream-600">{t("sessions.allArchived")}</p>}
          {shownWeeks.map((week) => {
            const isWeekOpen = expandedWeeks.has(week.key);
            const weekEnd = addDays(week.weekStart, 4);
            const weekRange = `${formatDate(week.weekStart, "MMM d")} – ${formatDate(weekEnd, "MMM d, yyyy")}`;
            const weekLabel = t("sessions.weekLabel", { number: week.weekNumber, range: weekRange });
            return (
              <div key={week.key} className="card overflow-hidden">
                <button
                  onClick={() => toggleWeek(week.key)}
                  className={`w-full flex items-center justify-between px-5 py-3.5 transition-colors ${
                    isWeekOpen ? "bg-cream-300/50" : "hover:bg-cream-300/30"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-navy">{weekLabel}</span>
                    <span className="pill border text-xs bg-white text-cream-600 border-cream-400">
                      {t("sessions.weekSessionCount", { count: week.sessions.length })}
                    </span>
                  </div>
                  <ChevronDown
                    size={18}
                    className={`text-cream-600 transition-transform ${isWeekOpen ? "rotate-180" : ""}`}
                  />
                </button>

                {isWeekOpen && (
                  <div className="divide-y divide-cream-400 border-t border-cream-400">
                    {week.sessions.map((s) => (
                      <div key={s.id} id={`session-${s.id}`}>
                        <button
                          onClick={() => setActiveSessionId(activeSessionId === s.id ? null : s.id)}
                          className={`w-full text-left flex items-start justify-between px-5 py-4 transition-colors ${
                            activeSessionId === s.id ? "bg-gold-50" : "hover:bg-cream-300/40"
                          }`}
                        >
                          <div>
                            <p className="font-semibold text-navy">{s.title}</p>
                            <p className="text-xs text-cream-600">{s.date}</p>
                            {s.topic && (
                              <p className="text-sm text-navy mt-1">
                                {t("sessions.topic")}: {s.topic}
                              </p>
                            )}
                            {s.objectives && <p className="text-sm text-cream-600 mt-1">{s.objectives}</p>}
                          </div>
                          <span
                            onClick={async (e) => {
                              e.stopPropagation();
                              const ok = await confirm({
                                message: t("confirm.deleteSession", { defaultValue: "Delete the session “{{title}}”? Its roster and summary will be removed.", title: s.title }),
                              });
                              if (!ok) return;
                              deleteSession(s.id);
                              if (activeSessionId === s.id) setActiveSessionId(null);
                            }}
                            className="text-cream-600 hover:text-red-600 p-1 shrink-0"
                          >
                            <Trash2 size={16} />
                          </span>
                        </button>

                        {activeSessionId === s.id && (
                          <div className="px-5 pb-5 space-y-4 bg-cream-100/60">
                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-2">
                              <h3 className="text-sm font-semibold text-navy">{t("sessions.rosterTitle")}</h3>
                              <div className="flex items-center gap-2">
                                <button
                                  onClick={() => {
                                    setPickNotice("");
                                    setWheelOpen(true);
                                  }}
                                  className="btn-gold py-1.5 px-3 text-sm"
                                >
                                  <Disc3 size={16} />
                                  {t("sessions.wheelButton")}
                                </button>
                                <FeatureGate feature="numberedHeads" as="span">
                                  <button
                                    onClick={() => setGroupPickOpen(true)}
                                    className="btn-secondary py-1.5 px-3 text-sm"
                                  >
                                    <Users size={16} />
                                    {t("numberedHeads.button")}
                                  </button>
                                </FeatureGate>
                                <button
                                  onClick={() => setSummarySession(s)}
                                  className="btn-secondary py-1.5 px-3 text-sm"
                                >
                                  <ClipboardList size={16} />
                                  {t("sessionSummary.button")}
                                </button>
                                <button
                                  onClick={() => setAttendanceReportSession(s)}
                                  className="btn-secondary py-1.5 px-3 text-sm"
                                >
                                  <CalendarCheck size={16} />
                                  {t("sessionSummary.attendanceButton")}
                                </button>
                                <SoundToggle />
                                <button
                                  onClick={() => setActiveSessionId(null)}
                                  className="h-8 w-8 flex items-center justify-center rounded-full text-cream-600 hover:bg-cream-300"
                                >
                                  <X size={16} />
                                </button>
                              </div>
                            </div>

                            {pickNotice && (
                              <p className="text-xs text-red-600 -mt-2">{pickNotice}</p>
                            )}
                            <p className="text-xs text-cream-600 -mt-2">{t("sessions.attendanceHint")}</p>
                            <p className="text-xs text-cream-600 -mt-2">{t("sessions.randomPickHint")}</p>
                            {pickedCount > 0 && (
                              <p className="text-xs text-cream-600 -mt-2">
                                {t("sessions.pickRoundProgress", {
                                  picked: students.filter((st) => pickedIdsRef.current.has(st.id)).length,
                                  total: eligibleStudents.length,
                                })}{" "}
                                <button onClick={resetRandomPickRound} className="font-semibold text-gold hover:underline">
                                  {t("sessions.pickRoundReset")}
                                </button>
                              </p>
                            )}

                            <StudentSearchBox value={rosterQuery} onChange={setRosterQuery} shown={visibleStudents.length} total={students.length} alpha={alpha} onToggleAlpha={() => setAlpha(!alpha)} />

                            <div className="space-y-2">
                              {visibleStudents.map((st) => {
                                const currentStatus = sessionAttendanceByStudent.get(st.id)?.status;
                                const isBlocked = currentStatus === "absent" || currentStatus === "excused";
                                return (
                                  <div
                                    key={st.id}
                                    className={`flex flex-col sm:flex-row sm:items-center gap-3 rounded-lg border px-3 py-2.5 transition ${
                                      highlightedId === st.id
                                        ? "border-gold bg-gold-50 sm:scale-[1.01] shadow-sm"
                                        : "border-cream-300 bg-white"
                                    } ${isBlocked ? "opacity-50" : ""}`}
                                  >
                                    <div className="flex items-center gap-3 flex-1 min-w-0">
                                      {st.photoURL ? (
                                        <img
                                          src={st.photoURL}
                                          alt={st.name}
                                          className="h-9 w-9 rounded-full object-cover border border-gold/40 shrink-0"
                                        />
                                      ) : (
                                        <div className="h-9 w-9 shrink-0 rounded-full bg-navy text-cream-100 flex items-center justify-center text-sm font-semibold">
                                          {st.name[0]?.toUpperCase()}
                                        </div>
                                      )}
                                      <div className="flex-1 min-w-0">
                                        <p className="text-sm font-semibold text-navy truncate">{st.name}</p>
                                        <p className="text-xs text-cream-600">
                                          {st.points} {t("students.points")}
                                        </p>
                                      </div>
                                      <div className="flex items-center gap-1 shrink-0">
                                        <button
                                          onClick={() => openNoteModal(st)}
                                          disabled={isBlocked}
                                          title={t("notes.add")}
                                          className="h-7 w-7 flex items-center justify-center rounded-full border border-cream-300 text-cream-700 hover:border-navy hover:text-navy transition disabled:pointer-events-none disabled:opacity-40"
                                        >
                                          <NotebookPen size={14} />
                                        </button>
                                        <button
                                          onClick={() => openPointsModal(st, -1)}
                                          disabled={isBlocked}
                                          title={t("points.deduct")}
                                          className="h-7 w-7 flex items-center justify-center rounded-full border border-cream-300 text-cream-700 hover:border-red-400 hover:text-red-600 transition disabled:pointer-events-none disabled:opacity-40"
                                        >
                                          <Minus size={14} />
                                        </button>
                                        <button
                                          onClick={() => openPointsModal(st, 1)}
                                          disabled={isBlocked}
                                          title={t("points.award")}
                                          className="h-7 w-7 flex items-center justify-center rounded-full border border-cream-300 text-cream-700 hover:border-gold hover:text-gold transition disabled:pointer-events-none disabled:opacity-40"
                                        >
                                          <Plus size={14} />
                                        </button>
                                      </div>
                                    </div>
                                    <div className="shrink-0">
                                      {currentStatus ? (
                                        <span className={`pill border text-xs ${STATUS_STYLES[currentStatus]}`}>
                                          {t(`attendance.${currentStatus}`)}
                                        </span>
                                      ) : (
                                        <span className="pill border text-xs bg-white text-cream-500 border-cream-400">
                                          {t("attendance.notMarked")}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                              {students.length === 0 && (
                                <p className="text-center text-sm text-cream-600 py-4">
                                  {t("students.noStudents")}
                                </p>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <NamesWheelModal
        key={`wheel-${selectedClassId}`}
        open={wheelOpen}
        onClose={() => setWheelOpen(false)}
        students={students}
        eligibleIds={eligibleIds}
        onDraw={handleWheelDraw}
        onLanded={handleWheelLanded}
        onContinue={handleWheelContinue}
        notice={pickNotice}
        pickedCount={students.filter((st) => pickedIdsRef.current.has(st.id)).length}
        eligibleCount={eligibleStudents.length}
        onResetRound={resetRandomPickRound}
      />

      <NumberedHeadsModal
        key={selectedClassId}
        open={groupPickOpen}
        onClose={() => setGroupPickOpen(false)}
        students={students}
        teacherId={user?.uid || ""}
        sessionId={activeSessionId || undefined}
        excludedIds={students
          .filter((st) => {
            const status = sessionAttendanceByStudent.get(st.id)?.status;
            return status === "absent" || status === "excused";
          })
          .map((st) => st.id)}
        onMarkSaved={(amount) => setReinforcement({ id: Date.now(), amount })}
      />

      <SessionSummaryModal
        session={summarySession}
        students={students}
        teacherId={user?.uid || ""}
        onClose={() => setSummarySession(null)}
      />

      <SessionAttendanceModal
        session={attendanceReportSession}
        students={students}
        records={sessionAttendance}
        className={classes.find((c) => c.id === selectedClassId)?.name || ""}
        onClose={() => setAttendanceReportSession(null)}
      />

      <MarkReinforcement event={reinforcement} onDone={() => setReinforcement(null)} />

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={t("sessions.newSession")}>
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="label-eyebrow block mb-1.5">{t("sessions.date")}</label>
            <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className="input-field" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">
              {t("common.cancel")}
            </button>
            <button type="submit" className="btn-primary">
              {t("common.save")}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={scheduleModalOpen}
        onClose={() => setScheduleModalOpen(false)}
        title={t("sessions.fromSchedule", "Add from my schedule")}
      >
        {schedResult ? (
          <div className="space-y-4">
            <p className="text-sm font-semibold text-green-700">{schedResult}</p>
            <div className="flex justify-end">
              <button type="button" onClick={() => setScheduleModalOpen(false)} className="btn-primary">
                {t("common.close", "Close")}
              </button>
            </div>
          </div>
        ) : !schedule ? (
          <div className="space-y-4">
            <p className="text-sm text-cream-700">
              {t("sessions.fromScheduleNoTimes", "The period times aren't set yet. Set them and fill in your timetable, then come back and add your sessions in one click.")}
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setScheduleModalOpen(false)} className="btn-secondary">
                {t("common.cancel")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setScheduleModalOpen(false);
                  setTimetableOpen(true);
                }}
                className="btn-primary"
              >
                {t("sched.myTimetable", "My timetable")}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-cream-700">
              {t("sessions.fromScheduleHint", "Creates a session for every period in your timetable between the two dates, using each day's own period times. Periods that already have a session are skipped.")}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label-eyebrow block mb-1.5">{t("sessions.startDate")}</label>
                <input type="date" value={schedStart} onChange={(e) => setSchedStart(e.target.value)} className="input-field" />
              </div>
              <div>
                <label className="label-eyebrow block mb-1.5">{t("sessions.endDate")}</label>
                <input type="date" value={schedEnd} min={schedStart} onChange={(e) => setSchedEnd(e.target.value)} className="input-field" />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="flex items-center gap-2 text-sm text-navy">
                <input type="radio" name="sched-scope" checked={schedScope === "class"} onChange={() => setSchedScope("class")} />
                {t("sessions.fromScheduleThisClass", { defaultValue: "This class only: {{name}}", name: classes.find((c) => c.id === selectedClassId)?.name || "" })}
              </label>
              <label className="flex items-center gap-2 text-sm text-navy">
                <input type="radio" name="sched-scope" checked={schedScope === "all"} onChange={() => setSchedScope("all")} />
                {t("sessions.fromScheduleAllClasses", "All the classes in my timetable")}
              </label>
            </div>
            {!schedRangeOk ? (
              <p className="text-sm text-red-600">
                {t("sessions.fromScheduleRange", { defaultValue: "Choose an end date on or after the start date, within {{max}} days.", max: MAX_SCHEDULE_RANGE_DAYS })}
              </p>
            ) : schedDrafts.length === 0 ? (
              <p className="rounded-lg border border-dashed border-cream-400 px-3 py-3 text-sm text-cream-700">
                {t("sessions.fromScheduleEmpty", "Nothing in your timetable falls in these dates for this choice. Place the class in your timetable first.")}{" "}
                <button
                  type="button"
                  onClick={() => {
                    setScheduleModalOpen(false);
                    setTimetableOpen(true);
                  }}
                  className="font-bold text-gold hover:underline"
                >
                  {t("sched.myTimetable", "My timetable")}
                </button>
              </p>
            ) : (
              <p className="text-sm font-semibold text-navy">
                {t("sessions.fromSchedulePreview", { defaultValue: "{{count}} sessions fall in these dates.", count: schedDrafts.length })}
              </p>
            )}
            {schedError && <p className="text-sm text-red-600">{schedError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setScheduleModalOpen(false)} className="btn-secondary">
                {t("common.cancel")}
              </button>
              <button type="button" onClick={handleScheduleGenerate} disabled={schedBusy || schedDrafts.length === 0} className="btn-primary disabled:opacity-60">
                {schedBusy ? t("common.loading") : t("sessions.generate")}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <TimetableModal open={timetableOpen} onClose={() => setTimetableOpen(false)} classes={classes} />

      <Modal
        open={bulkModalOpen}
        onClose={() => setBulkModalOpen(false)}
        title={t("sessions.bulkGenerate")}
      >
        <form onSubmit={handleBulkGenerate} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label-eyebrow block mb-1.5">{t("sessions.startDate")}</label>
              <input
                type="date"
                required
                value={bulkStart}
                onChange={(e) => setBulkStart(e.target.value)}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-eyebrow block mb-1.5">{t("sessions.endDate")}</label>
              <input
                type="date"
                required
                value={bulkEnd}
                onChange={(e) => setBulkEnd(e.target.value)}
                className="input-field"
              />
            </div>
          </div>

          <div>
            <label className="label-eyebrow block mb-2">{t("sessions.weeklyDistribution")}</label>
            <p className="text-xs text-cream-600 mb-2">{t("sessions.weeklyDistributionHint")}</p>
            <div className="grid grid-cols-5 gap-2">
              {WEEKDAY_LABELS.map((label, index) => (
                <div key={label} className="flex flex-col items-center gap-1">
                  <span className="text-[11px] font-semibold text-navy text-center">
                    {t(`sessions.weekdays.${index}`)}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={4}
                    value={weekdayCounts[index]}
                    onChange={(e) => updateWeekdayCount(index, Number(e.target.value))}
                    className="input-field text-center px-1"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setBulkModalOpen(false)} className="btn-secondary">
              {t("common.cancel")}
            </button>
            <button type="submit" disabled={bulkSubmitting} className="btn-primary">
              {bulkSubmitting ? t("common.loading") : t("sessions.generate")}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={!!pointsModalStudent}
        onClose={() => setPointsModalStudent(null)}
        title={`${t("points.modalTitle")} — ${pointsModalStudent?.name || ""}`}
      >
        {/*
          Guards against a real bug that was silently mislabeling awards:
          the amount field is a plain <input>, and this <form> has a submit
          button, so pressing Enter right after typing the amount — a very
          natural thing to do — submitted the form immediately, before the
          teacher ever got to click a reason chip. The award still went
          through (with whatever amount was typed), just always logged
          under the still-default reason instead of the one intended. This
          stops Enter from submitting while focus is in any text/number
          field; the Save button still works as normal either by click or
          by Enter once it's focused.
        */}
        <form
          onSubmit={handleAwardPoints}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") {
              e.preventDefault();
            }
          }}
          className="space-y-4"
        >
          <div>
            <label className="label-eyebrow block mb-1.5">{t("points.amount")}</label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handlePointsAmountChange(-Math.abs(pointsAmount || 1))}
                className={`h-9 w-9 shrink-0 flex items-center justify-center rounded-full border transition ${
                  pointsAmount < 0
                    ? "border-red-400 bg-red-50 text-red-600"
                    : "border-cream-300 text-cream-600 hover:border-red-400 hover:text-red-600"
                }`}
              >
                <Minus size={16} />
              </button>
              <input
                type="number"
                value={pointsAmount}
                onChange={(e) => handlePointsAmountChange(Number(e.target.value))}
                className="input-field text-center"
              />
              <button
                type="button"
                onClick={() => handlePointsAmountChange(Math.abs(pointsAmount || 1))}
                className={`h-9 w-9 shrink-0 flex items-center justify-center rounded-full border transition ${
                  pointsAmount > 0
                    ? "border-gold bg-gold-50 text-gold"
                    : "border-cream-300 text-cream-600 hover:border-gold hover:text-gold"
                }`}
              >
                <Plus size={16} />
              </button>
            </div>
          </div>
          <div>
            <label className="label-eyebrow block mb-1.5">{t("points.reason")}</label>
            <ReasonPicker
              amount={pointsAmount}
              classId={pointsModalStudent?.classId || ""}
              reason={pointsReason}
              note={pointsNote}
              onChange={(r, n) => {
                setPointsReason(r);
                setPointsNote(n);
              }}
              remember={rememberReason}
              onRememberChange={setRememberReason}
              extraCustom={
                activeFixedReason(getReasonDefaults(profile), pointsModalStudent?.classId || "", pointsAmount >= 0, activeSessionId)?.note
              }
            />
          </div>
          {pointsModalStudent?.group && (
            <label className="flex items-start gap-2 rounded-lg border border-cream-300 bg-cream-100/60 px-3 py-2 text-sm text-navy">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={awardWholeGroup}
                onChange={(e) => setAwardWholeGroup(e.target.checked)}
              />
              <span>
                {t("points.wholeGroup", {
                  group: pointsModalStudent.group,
                  count: groupRecipients(pointsModalStudent).length,
                })}
              </span>
            </label>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPointsModalStudent(null)} className="btn-secondary">
              {t("common.cancel")}
            </button>
            <button type="submit" className="btn-primary">
              {t("common.save")}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={!!noteModalStudent}
        onClose={() => setNoteModalStudent(null)}
        title={`${t("notes.add")} — ${noteModalStudent?.name || ""}`}
      >
        <form onSubmit={handleAddNote} className="space-y-4">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setNoteSentiment("positive")}
              className={`flex-1 rounded-lg border px-3 py-2 text-sm font-semibold transition ${
                noteSentiment === "positive"
                  ? "border-green-400 bg-green-50 text-green-700"
                  : "border-cream-300 text-cream-600 hover:border-green-300"
              }`}
            >
              {t("notes.positive")}
            </button>
            <button
              type="button"
              onClick={() => setNoteSentiment("negative")}
              className={`flex-1 rounded-lg border px-3 py-2 text-sm font-semibold transition ${
                noteSentiment === "negative"
                  ? "border-red-400 bg-red-50 text-red-700"
                  : "border-cream-300 text-cream-600 hover:border-red-300"
              }`}
            >
              {t("notes.negative")}
            </button>
          </div>
          <RichTextEditor
            value={noteContent}
            onChange={setNoteContent}
            placeholder={t("notes.contentPlaceholder")}
            minHeightClass="min-h-[6rem]"
          />
          <p className="text-xs text-cream-600">{t("notes.parentOnlyHint")}</p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setNoteModalStudent(null)} className="btn-secondary">
              {t("common.cancel")}
            </button>
            <button type="submit" disabled={noteSubmitting || !noteContent} className="btn-primary">
              {t("common.save")}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
            }
