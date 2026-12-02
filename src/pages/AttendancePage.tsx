import StudentSearchBox from "../components/common/StudentSearchBox";
import { filterStudentsByQuery } from "../lib/searchStudents";
import { sortByName, useRosterSort } from "../lib/rosterSort";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { Send, Check, ChevronDown, BarChart3, Printer, Play } from "lucide-react";
import { startOfWeek, addDays, format as formatDate, parseISO } from "date-fns";
import { useAuth } from "../contexts/AuthContext";
import { subscribeToClasses } from "../lib/services/classesService";
import { subscribeToStudents } from "../lib/services/studentsService";
import {
  subscribeToAttendanceByClass,
  setAttendanceStatusWithPoints,
} from "../lib/services/attendanceService";
import { subscribeToSessions } from "../lib/services/sessionsService";
import { sendPeriodReportToParent } from "../lib/services/reportService";
import type { ClassRecord, StudentRecord, AttendanceRecord, AttendanceStatus, SessionRecord } from "../types";
import Spinner from "../components/common/Spinner";
import EmptyState from "../components/common/EmptyState";
import ClassSelector from "../components/common/ClassSelector";
import AttendanceReportModal from "../components/reports/AttendanceReportModal";

const STATUS_STYLES: Record<AttendanceStatus, string> = {
  present: "bg-green-100 text-green-700 border-green-300",
  absent: "bg-red-100 text-red-700 border-red-300",
  late: "bg-gold-100 text-gold-700 border-gold-300",
  excused: "bg-navy-100 text-navy border-navy-200",
};

const STATUS_ABBR: Record<AttendanceStatus, string> = {
  present: "P",
  absent: "A",
  late: "L",
  excused: "E",
};

const ATTENDANCE_STATUSES: AttendanceStatus[] = ["present", "absent", "late", "excused"];

// Points auto-granted the instant a status is marked. Showing up (present/late)
// earns the default point; absent/excused earn none. Re-marking a student to a
// different status only awards/deducts the difference (see handleSetStatus).
const ATTENDANCE_POINTS: Record<AttendanceStatus, number> = {
  present: 1,
  late: 1,
  absent: 0,
  excused: 0,
};

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function daysAgoISO(days: number) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

/**
 * This is now the ONLY place attendance is recorded (moved off the Sessions
 * page, which just displays the resulting status read-only). Marking a
 * status here also grants/adjusts the student's points instantly (same
 * plain-write + increment() approach used everywhere else, so there's no
 * transaction round-trip delay). The session list below "Record attendance"
 * is pulled straight from the live `sessions` collection — the same one
 * Sessions page and bulk-generate both write to — so the number of entries
 * here always exactly matches the number of sessions, automatically,
 * including right after a bulk-generate.
 */
/**
 * `archived` lists only the weeks older than last week (they move there automatically), with the
 * same marking features; the normal page keeps the current and previous week plus the report.
 */
export default function AttendancePage({ archived = false }: { archived?: boolean }) {
  const { t, i18n } = useTranslation();
  const { user, profile } = useAuth();
  // Teacher preference: when off, marking attendance never adds or deducts marks.
  const attendanceMarksOn = profile?.attendancePoints !== false;
  const [reportOpen, setReportOpen] = useState(false);
  const [reportStudentId, setReportStudentId] = useState<string | undefined>(undefined);
  const [classes, setClasses] = useState<ClassRecord[]>([]);
  const [selectedClassId, setSelectedClassId] = useState("");
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
  const [rosterQuery, setRosterQuery] = useState("");
  // Deep link from the dashboard's "current period" card: ?classId=…&sessionId=… opens that session's sheet.
  const [searchParams] = useSearchParams();
  const focusClass = searchParams.get("classId");
  const focusSession = searchParams.get("sessionId");
  const focusedRef = useRef<string | null>(null);

  // Students ticked in the open session's roster, for marking several at
  // once. Cleared whenever the open session or class changes.
  const [selectedStudentIds, setSelectedStudentIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkError, setBulkError] = useState(false);

  // Which week groups are expanded in the "Record attendance" list below,
  // mirroring the Sessions page: keyed by that week's Sunday (yyyy-MM-dd).
  const [expandedWeeks, setExpandedWeeks] = useState<Set<string>>(new Set());
  const defaultedClassRef = useRef<string | null>(null);

  const [startDate, setStartDate] = useState(daysAgoISO(30));
  const [endDate, setEndDate] = useState(todayISO());

  const [sendingId, setSendingId] = useState<string | null>(null);
  const [sentId, setSentId] = useState<string | null>(null);
  const [errorId, setErrorId] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    const unsubscribe = subscribeToClasses(user.uid, (data) => {
      setClasses(data);
      if (!selectedClassId && data.length > 0) {
        // Arriving from the "current period" indicator: open that class straight away.
        setSelectedClassId(focusClass && data.some((c) => c.id === focusClass) ? focusClass : data[0].id);
      }
    });
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  useEffect(() => {
    if (!selectedClassId) return;
    setLoading(true);
    setExpandedSessionId(null);
    const unsubStudents = subscribeToStudents(selectedClassId, setStudents);
    const unsubSessions = subscribeToSessions(selectedClassId, setSessions);
    const unsubAttendance = subscribeToAttendanceByClass(
      selectedClassId,
      (data) => {
        setRecords(data);
        setLoading(false);
      },
      () => setLoading(false)
    );
    return () => {
      unsubStudents();
      unsubSessions();
      unsubAttendance();
    };
  }, [selectedClassId]);

  useEffect(() => {
    setSelectedStudentIds(new Set());
    setBulkError(false);
  }, [expandedSessionId, selectedClassId]);

  const sessionsInRange = useMemo(
    () =>
      [...sessions]
        .filter((s) => s.date >= startDate && s.date <= endDate)
        .sort((a, b) => (a.date < b.date ? -1 : 1)),
    [sessions, startDate, endDate]
  );

  // Group the "Record attendance" session list into its Sunday-first school
  // week, same as the Sessions page: bucket, number weeks chronologically
  // (Week 1 = earliest), then list most-recent-first so the latest week —
  // the one open by default — is the one teachers see without scrolling.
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

  // Same display rules as the Sessions page: current and previous week stay; anything older is
  // archived, and weeks after the current one stay hidden behind a "Show upcoming weeks" toggle
  // instead of listing the whole term at once.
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

  // Open the linked session once its class's sessions have loaded: expand its week and the session, and scroll to it.
  useEffect(() => {
    if (!focusSession || focusedRef.current === focusSession) return;
    const target = sessions.find((s) => s.id === focusSession);
    if (!target || target.classId !== selectedClassId) return;
    focusedRef.current = focusSession;
    const weekKey = formatDate(startOfWeek(parseISO(target.date), { weekStartsOn: 0 }), "yyyy-MM-dd");
    if (weekKey > currentWeekKey) setShowUpcoming(true); // a linked session in a later week must be visible
    setExpandedWeeks((prev) => new Set(prev).add(weekKey));
    setExpandedSessionId(target.id);
    window.setTimeout(() => document.getElementById(`att-session-${target.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
  }, [sessions, focusSession, selectedClassId, currentWeekKey]);

  function toggleWeek(key: string) {
    setExpandedWeeks((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const recordsInRange = useMemo(
    () => records.filter((r) => r.date >= startDate && r.date <= endDate),
    [records, startDate, endDate]
  );

  // studentId -> sessionId -> status (report table, date-range limited)
  const matrixByStudent = useMemo(() => {
    const map = new Map<string, Map<string, AttendanceStatus>>();
    recordsInRange.forEach((r) => {
      if (!r.sessionId) return;
      if (!map.has(r.studentId)) map.set(r.studentId, new Map());
      map.get(r.studentId)!.set(r.sessionId, r.status);
    });
    return map;
  }, [recordsInRange]);

  // studentId -> sessionId -> record (marking accordion, NOT date-range limited)
  const recordByStudentAndSession = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    records.forEach((r) => {
      if (!r.sessionId) return;
      map.set(`${r.studentId}:${r.sessionId}`, r);
    });
    return map;
  }, [records]);

  const countsByStudent = useMemo(() => {
    const map = new Map<string, Record<AttendanceStatus, number>>();
    students.forEach((s) => map.set(s.id, { present: 0, absent: 0, late: 0, excused: 0 }));
    recordsInRange.forEach((r) => {
      const counts = map.get(r.studentId);
      if (counts) counts[r.status] += 1;
    });
    return map;
  }, [recordsInRange, students]);

  async function handleSetStatus(student: StudentRecord, session: SessionRecord, status: AttendanceStatus) {
    if (!user) return;
    const existing = recordByStudentAndSession.get(`${student.id}:${session.id}`);
    const previousPoints = existing?.pointsAwarded || 0;
    // Marks switched off: keep whatever was already granted, change nothing.
    const newPoints = attendanceMarksOn ? ATTENDANCE_POINTS[status] : previousPoints;

    // Plain writes with a local optimistic echo — no transaction round-trip,
    // so the badge and the student's score both update the instant this fires.
    await setAttendanceStatusWithPoints({
      attendanceId: existing?.id,
      classId: session.classId,
      studentId: student.id,
      date: session.date,
      sessionId: session.id,
      status,
      newPoints,
      previousPoints,
      awardedBy: user.uid,
    });
  }

  // Only counts students still on the roster (one may have been removed
  // while ticked).
  const selectedStudents = students.filter((st) => selectedStudentIds.has(st.id));
  // Search-by-name: "select all" and the list follow what the search shows; the selection itself still counts everyone ticked.
  const { alpha, setAlpha } = useRosterSort();
  const visibleStudents = useMemo(() => {
    const found = filterStudentsByQuery(students, rosterQuery);
    return alpha ? sortByName(found, i18n.language) : found;
  }, [students, rosterQuery, alpha, i18n.language]);
  useEffect(() => setRosterQuery(""), [expandedSessionId, selectedClassId]);
  const allSelected = visibleStudents.length > 0 && visibleStudents.every((st) => selectedStudentIds.has(st.id));

  function toggleStudentSelected(studentId: string) {
    setSelectedStudentIds((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) next.delete(studentId);
      else next.add(studentId);
      return next;
    });
  }

  function toggleSelectAll() {
    setSelectedStudentIds((prev) => {
      const next = new Set(prev);
      visibleStudents.forEach((st) => (allSelected ? next.delete(st.id) : next.add(st.id)));
      return next;
    });
  }

  // Applies one status to every ticked student via the same per-student path
  // as tapping a status button, so points are granted/adjusted identically.
  // Students already at that status are skipped (nothing to change).
  async function handleBulkSetStatus(session: SessionRecord, status: AttendanceStatus) {
    const targets = selectedStudents.filter(
      (st) => recordByStudentAndSession.get(`${st.id}:${session.id}`)?.status !== status
    );
    if (targets.length === 0) {
      setSelectedStudentIds(new Set());
      return;
    }
    setBulkBusy(true);
    setBulkError(false);
    try {
      await Promise.all(targets.map((st) => handleSetStatus(st, session, status)));
      setSelectedStudentIds(new Set());
    } catch {
      setBulkError(true);
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleSendReport(student: StudentRecord) {
    const className = classes.find((c) => c.id === selectedClassId)?.name || "";
    setSendingId(student.id);
    setErrorId(null);
    setSentId(null);
    try {
      await sendPeriodReportToParent({
        studentId: student.id,
        className,
        startDate,
        endDate,
      });
      setSentId(student.id);
      setTimeout(() => setSentId(null), 3000);
    } catch {
      setErrorId(student.id);
    } finally {
      setSendingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold text-navy">{t(archived ? "attendance.archiveTitle" : "attendance.title")}</h1>

      <ClassSelector classes={classes} selectedClassId={selectedClassId} onSelect={setSelectedClassId} />

      {loading ? (
        <Spinner />
      ) : students.length === 0 ? (
        <EmptyState message={t("students.noStudents")} icon="📊" />
      ) : (
        <div className="space-y-8">
          <div>
            <h2 className="text-lg font-semibold text-navy mb-1">{t("attendance.recordTitle")}</h2>
            <p className="text-xs text-cream-600 mb-3">{t("attendance.recordHint")}</p>

            {sessions.length === 0 ? (
              <EmptyState message={t("sessions.noSessions")} icon="📝" />
            ) : visibleWeeks.length === 0 && upcomingWeeks.length === 0 ? (
              <EmptyState message={t(archived ? "sessions.archiveEmpty" : "sessions.allArchived")} icon={archived ? "🗄️" : "📝"} />
            ) : (
              <div className="space-y-3">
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
                            <div key={s.id} id={`att-session-${s.id}`}>
                              <button
                                onClick={() => setExpandedSessionId(expandedSessionId === s.id ? null : s.id)}
                                className={`w-full text-left flex items-start justify-between px-5 py-4 transition-colors ${
                                  expandedSessionId === s.id ? "bg-gold-50" : "hover:bg-cream-300/40"
                                }`}
                              >
                                <div>
                                  <p className="font-semibold text-navy">{s.title}</p>
                                  <p className="text-xs text-cream-600">{s.date}</p>
                                </div>
                              </button>

                              {expandedSessionId === s.id && (
                                <div className="px-5 pb-5 space-y-2 bg-cream-100/60 pt-2">
                                  <div className="flex justify-end">
                                    <Link to={`/teacher/sessions?classId=${encodeURIComponent(s.classId)}&sessionId=${encodeURIComponent(s.id)}`} className="btn-gold py-1.5 px-3 text-sm">
                                      <Play size={15} />
                                      {t("sched.goToSession", "Go to this session")}
                                    </Link>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-cream-300 bg-white px-3 py-2.5">
                                    <label className="flex items-center gap-3 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={allSelected}
                                        ref={(el) => {
                                          if (el) el.indeterminate = !allSelected && visibleStudents.some((st) => selectedStudentIds.has(st.id));
                                        }}
                                        onChange={toggleSelectAll}
                                        className="h-4 w-4 shrink-0 accent-gold"
                                      />
                                      <span className="text-sm font-semibold text-navy">{t("attendance.selectAll")}</span>
                                    </label>

                                    {selectedStudents.length > 0 && (
                                      <>
                                        <span className="text-xs text-cream-600">
                                          {t("attendance.selectedCount", { count: selectedStudents.length })}
                                        </span>
                                        <div className="flex flex-wrap items-center gap-1.5 sm:ms-auto">
                                          <span className="text-xs text-cream-600">{t("attendance.markSelectedAs")}</span>
                                          {ATTENDANCE_STATUSES.map((status) => (
                                            <button
                                              key={status}
                                              onClick={() => handleBulkSetStatus(s, status)}
                                              disabled={bulkBusy}
                                              className={`pill border text-xs disabled:opacity-50 ${STATUS_STYLES[status]}`}
                                            >
                                              {t(`attendance.${status}`)}
                                            </button>
                                          ))}
                                          <button
                                            onClick={() => setSelectedStudentIds(new Set())}
                                            disabled={bulkBusy}
                                            className="text-xs font-semibold text-cream-600 hover:text-navy px-1"
                                          >
                                            {t("attendance.clearSelection")}
                                          </button>
                                        </div>
                                      </>
                                    )}
                                  </div>
                                  {bulkError && <p className="text-xs text-red-600">{t("attendance.bulkError")}</p>}

                                  <StudentSearchBox value={rosterQuery} onChange={setRosterQuery} shown={visibleStudents.length} total={students.length} alpha={alpha} onToggleAlpha={() => setAlpha(!alpha)} />

                                  {visibleStudents.map((st) => {
                                    const currentStatus = recordByStudentAndSession.get(
                                      `${st.id}:${s.id}`
                                    )?.status;
                                    return (
                                      <div
                                        key={st.id}
                                        className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-lg border border-cream-300 bg-white px-3 py-2.5"
                                      >
                                        <div className="flex items-center gap-3 flex-1 min-w-0">
                                          <input
                                            type="checkbox"
                                            checked={selectedStudentIds.has(st.id)}
                                            onChange={() => toggleStudentSelected(st.id)}
                                            aria-label={st.name}
                                            className="h-4 w-4 shrink-0 accent-gold"
                                          />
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
                                          <p className="text-sm font-semibold text-navy truncate">{st.name}</p>
                                        </div>
                                        <div className="flex gap-1.5 shrink-0">
                                          {ATTENDANCE_STATUSES.map((status) => (
                                            <button
                                              key={status}
                                              onClick={() => handleSetStatus(st, s, status)}
                                              className={`pill border text-xs ${
                                                currentStatus === status
                                                  ? STATUS_STYLES[status]
                                                  : "bg-white text-cream-600 border-cream-400"
                                              }`}
                                            >
                                              {t(`attendance.${status}`)}
                                            </button>
                                          ))}
                                        </div>
                                      </div>
                                    );
                                  })}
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
          </div>

          {!archived && (
          <div>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-3">
              <h2 className="text-lg font-semibold text-navy">{t("attendance.report")}</h2>
              <div className="flex flex-wrap items-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setReportStudentId(undefined);
                    setReportOpen(true);
                  }}
                  className="btn-primary py-2 px-3 text-sm"
                >
                  <BarChart3 size={16} />
                  {t("attendanceReport.open")}
                </button>
                <div>
                  <label className="label-eyebrow block mb-1 text-[10px]">{t("sessions.startDate")}</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="input-field w-auto"
                  />
                </div>
                <div>
                  <label className="label-eyebrow block mb-1 text-[10px]">{t("sessions.endDate")}</label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="input-field w-auto"
                  />
                </div>
              </div>
            </div>

            <div className="card p-5 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-cream-600">
                    <th className="py-2 pr-4">{t("students.title")}</th>
                    {sessionsInRange.map((s) => (
                      <th key={s.id} className="py-2 px-2 text-center whitespace-nowrap font-medium">
                        {s.date}
                      </th>
                    ))}
                    <th className="py-2 px-2 text-center">{t("attendance.present")}</th>
                    <th className="py-2 px-2 text-center">{t("attendance.late")}</th>
                    <th className="py-2 px-2 text-center">{t("attendance.absent")}</th>
                    <th className="py-2 px-2 text-center">{t("attendance.excused")}</th>
                    <th className="py-2 pl-2 text-right">{t("attendance.report")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-400">
                  {students.map((st) => {
                    const counts = countsByStudent.get(st.id) || {
                      present: 0,
                      absent: 0,
                      late: 0,
                      excused: 0,
                    };
                    const perSession = matrixByStudent.get(st.id);
                    return (
                      <tr key={st.id}>
                        <td className="py-2 pr-4 font-medium text-navy whitespace-nowrap">{st.name}</td>
                        {sessionsInRange.map((s) => {
                          const status = perSession?.get(s.id);
                          return (
                            <td key={s.id} className="py-2 px-2 text-center">
                              {status ? (
                                <span className={`pill border text-xs ${STATUS_STYLES[status]}`}>
                                  {STATUS_ABBR[status]}
                                </span>
                              ) : (
                                <span className="text-cream-400">—</span>
                              )}
                            </td>
                          );
                        })}
                        <td className="py-2 px-2 text-center text-green-700 font-semibold">{counts.present}</td>
                        <td className="py-2 px-2 text-center text-gold-700 font-semibold">{counts.late}</td>
                        <td className="py-2 px-2 text-center text-red-700 font-semibold">{counts.absent}</td>
                        <td className="py-2 px-2 text-center text-navy font-semibold">{counts.excused}</td>
                        <td className="py-2 pl-2 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setReportStudentId(st.id);
                              setReportOpen(true);
                            }}
                            title={t("attendanceReport.studentReport")}
                            className="btn-secondary me-2 py-1.5 px-3 text-xs"
                          >
                            <Printer size={14} />
                            {t("attendanceReport.studentReport")}
                          </button>
                          <button
                            onClick={() => handleSendReport(st)}
                            disabled={sendingId === st.id || !st.parentEmail}
                            title={!st.parentEmail ? t("attendance.noParentEmail") : t("attendance.sendReport")}
                            className="btn-secondary py-1.5 px-3 text-xs disabled:opacity-50"
                          >
                            {sentId === st.id ? (
                              <Check size={14} />
                            ) : (
                              <Send size={14} />
                            )}
                            {sendingId === st.id
                              ? t("common.loading")
                              : sentId === st.id
                                ? t("attendance.sent")
                                : t("attendance.sendReport")}
                          </button>
                          {errorId === st.id && (
                            <p className="text-xs text-red-600 mt-1">{t("attendance.sendError")}</p>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          )}
        </div>
      )}

      <AttendanceReportModal
        key={`${reportOpen}-${reportStudentId || "class"}`}
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        className={classes.find((c) => c.id === selectedClassId)?.name || ""}
        students={students}
        records={records}
        startDate={startDate}
        endDate={endDate}
        initialStudentId={reportStudentId}
      />
    </div>
  );
}
