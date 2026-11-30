import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { LogOut, Globe, Repeat, UserRound, Check, MessageCircle } from "lucide-react";
import StudentAvatar, { rankInAny } from "../../components/avatars/StudentAvatar";
import { useAuth } from "../../contexts/AuthContext";
import { useTheme } from "../../contexts/ThemeContext";
import KidParentPortalPage from "../../components/portal/KidParentPortalPage";
import ChildSwitcher from "../../components/portal/ChildSwitcher";
import { subscribeToStudent, getStudentOnce, setParentWhatsappForStudents } from "../../lib/services/studentsService";
import { dismissRemovedChildNotices } from "../../lib/services/parentsService";
import ParentWhatsappModal from "../../components/portal/ParentWhatsappModal";
import ParentAlertsBell from "../../components/portal/ParentAlertsBell";
import { subscribeToStudentPointsHistory } from "../../lib/services/pointsService";
import { subscribeToStudentAttendance } from "../../lib/services/attendanceService";
import { setNoteReadByParent, subscribeToVisibleParentNotes } from "../../lib/services/notesService";
import { getBadgeDefinition } from "../../lib/services/badgesService";
import { subscribeToAnnouncements, isAnnouncementVisibleTo } from "../../lib/services/announcementsService";
import { getClassRankingOnce, subscribeToClassRanking } from "../../lib/services/classRankingsService";
import {
  subscribeToClassAssignments,
  buildLinkedActivityUrl,
  subscribeToLinkedResult,
} from "../../lib/services/linkedActivityService";
import { triggerWeeklyChampionsCelebration } from "../../lib/confetti";
import { formatNoteDate } from "../../lib/timestamps";
import { whatsappLink } from "../../lib/whatsapp";
import whatsappIcon from "../../assets/whatsapp-icon.png";
import Logo from "../../components/common/Logo";
import ThemeToggle from "../../components/common/ThemeToggle";
import AnnouncementCard from "../../components/common/AnnouncementCard";
import WeeklyChampions from "../../components/common/WeeklyChampions";
import RichText from "../../components/common/RichText";
import CertificatesSection from "../../components/portal/CertificatesSection";
import { useAwardedAssignmentIds } from "../../lib/hooks/useLinkedAwards";
import type {
  PointsTransaction,
  AttendanceRecord,
  AttendanceStatus,
  NoteRecord,
  StudentRecord,
  Announcement,
  ClassRanking,
  LinkedAssignment,
  LinkedResult,
} from "../../types";
import Spinner from "../../components/common/Spinner";

const STATUS_STYLES: Record<AttendanceStatus, string> = {
  present: "bg-green-100 text-green-700",
  absent: "bg-red-100 text-red-700",
  late: "bg-gold-100 text-gold-700",
  excused: "bg-navy-100 text-navy",
};

/** One assigned exam/game's card for this child — a "Take exam"/"Play game" link, or the score once it's in. */
function LinkedActivityCard({ assignment, studentId }: { assignment: LinkedAssignment; studentId: string }) {
  const { t } = useTranslation();
  const [result, setResult] = useState<LinkedResult | null>(null);

  useEffect(() => {
    return subscribeToLinkedResult(assignment.id, studentId, setResult);
  }, [assignment.id, studentId]);

  return (
    <div className="flex items-center justify-between rounded-lg border border-cream-400 bg-cream-100 px-4 py-3">
      <span className="font-semibold text-navy">{assignment.title}</span>
      {result ? (
        <span className="rounded-full bg-teal-100 px-3 py-1 text-sm font-bold text-teal-700">
          {t("linked.scoreLabel", { score: result.score })}
        </span>
      ) : (
        <a
          href={buildLinkedActivityUrl(assignment, studentId)}
          target="_blank"
          rel="noreferrer"
          className="rounded-lg bg-navy px-4 py-1.5 text-sm font-semibold text-cream-100 hover:bg-navy-700"
        >
          {t(assignment.source === "gatway" ? "linked.takeExam" : "linked.playGame")}
        </a>
      )}
    </div>
  );
}

/**
 * Live view of ONE child, used for whichever tab (studentId) is currently
 * selected. Kept as a separate component so switching tabs cleanly tears
 * down and re-subscribes listeners for just that child, instead of the
 * page juggling parallel listener sets for every child at once.
 *
 * `onRemoved` fires once, the moment we get a confirmed "this student
 * document no longer exists" (as opposed to "still loading") — e.g. the
 * teacher deleted the student. Before this, that case looked identical to
 * still-loading (both had `child === null`), so the panel just spun
 * forever instead of ever telling the parent what happened.
 */
function ChildPanel({
  studentId,
  onRemoved,
  rankings,
}: {
  studentId: string;
  onRemoved: (studentId: string) => void;
  rankings?: ClassRanking[];
}) {
  const { t, i18n } = useTranslation();
  const [child, setChild] = useState<StudentRecord | null>(null);
  const [pointsHistory, setPointsHistory] = useState<PointsTransaction[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [notes, setNotes] = useState<NoteRecord[]>([]);
  const [linkedAssignments, setLinkedAssignments] = useState<LinkedAssignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [pointsPage, setPointsPage] = useState(0);

  useEffect(() => {
    setLoading(true);
    setPointsPage(0);
    const unsubChild = subscribeToStudent(studentId, (data) => {
      setChild(data);
      setLoading(false);
    });
    const unsubPoints = subscribeToStudentPointsHistory(studentId, setPointsHistory);
    const unsubAttendance = subscribeToStudentAttendance(studentId, setAttendance);
    const unsubNotes = subscribeToVisibleParentNotes(studentId, setNotes);
    return () => {
      unsubChild();
      unsubPoints();
      unsubAttendance();
      unsubNotes();
    };
  }, [studentId]);

  useEffect(() => {
    if (!loading && !child) {
      onRemoved(studentId);
    }
  }, [loading, child, studentId, onRemoved]);

  useEffect(() => {
    if (!child) {
      setLinkedAssignments([]);
      return;
    }
    return subscribeToClassAssignments(child.classId, setLinkedAssignments, (error) => {
      console.error("Failed to load linked assignments for", child.classId, error);
    });
  }, [child]);

  // Exams/games whose mark was already added to the points are hidden here (the points stay in the record).
  const { awardedIds, ready: awardsReady } = useAwardedAssignmentIds(
    linkedAssignments.map((a) => a.id),
    studentId
  );
  const visibleAssignments = awardsReady ? linkedAssignments.filter((a) => !awardedIds.has(a.id)) : [];

  // "Legend" a parent asked for: totals per point reason across the child's
  // whole history (not just the current page), so strengths (top, green)
  // and weak spots (bottom, red) are visible at a glance instead of having
  // to scroll and mentally tally the raw transaction feed below.
  //
  // Must run before the loading/removed early returns below — React
  // requires every hook to run on every render, in the same order, so a
  // hook placed after a conditional `return` fires on some renders (once
  // loaded) but not others (while loading), which is exactly what threw
  // the "Rendered more hooks than during the previous render" (#310)
  // error a teacher hit after deploying this.
  const pointsBreakdown = useMemo(() => {
    const totals = new Map<string, { total: number; count: number }>();
    for (const txn of pointsHistory) {
      const entry = totals.get(txn.reason) || { total: 0, count: 0 };
      entry.total += txn.amount;
      entry.count += 1;
      totals.set(txn.reason, entry);
    }
    return Array.from(totals.entries())
      .map(([reason, { total, count }]) => ({ reason, total, count }))
      .sort((a, b) => b.total - a.total);
  }, [pointsHistory]);

  if (loading) {
    return (
      <div className="py-16 flex items-center justify-center">
        <Spinner />
      </div>
    );
  }

  // Confirmed gone (not just still loading) — render nothing here; the
  // parent page's onRemoved handler pops the alert and drops this tab.
  if (!child) return null;

  const POINTS_PAGE_SIZE = 10;
  const pointsPageCount = Math.max(1, Math.ceil(pointsHistory.length / POINTS_PAGE_SIZE));
  const pagedPoints = pointsHistory.slice(pointsPage * POINTS_PAGE_SIZE, (pointsPage + 1) * POINTS_PAGE_SIZE);

  return (
    <div className="space-y-6">
      <div className="card flex items-start gap-4 p-6">
        <StudentAvatar
          photoURL={child.photoURL}
          name={child.name}
          size={64}
          rank={rankInAny(rankings, child.id)}
          fallback={<UserRound size={26} className="text-gold" />}
        />
        <div className="min-w-0 flex-1">
          <p className="label-eyebrow mb-1">{t("portal.parentWelcome")}</p>
          <h1 className="text-2xl font-semibold text-navy">{child.name}</h1>
          {child.subject && <p className="text-sm font-semibold text-gold">{child.subject}</p>}
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-3">
              <span className="text-3xl font-bold text-gold">{child.points}</span>
              <span className="text-sm text-cream-600">{t("students.points")}</span>
            </div>
          </div>
        </div>
        {child.schoolLogoURL && (
          <img
            src={child.schoolLogoURL}
            alt={t("school.logoAlt")}
            className="h-14 w-14 shrink-0 rounded-full border-2 border-gold/50 bg-white object-cover shadow-sm"
          />
        )}
      </div>

      <CertificatesSection studentId={studentId} logoUrl={child.schoolLogoURL} />

      {visibleAssignments.length > 0 && (
        <div className="card p-6">
          <h2 className="mb-3 text-lg font-semibold text-navy">{t("linked.title")}</h2>
          <div className="flex flex-col gap-2">
            {visibleAssignments.map((a) => (
              <LinkedActivityCard key={a.id} assignment={a} studentId={studentId} />
            ))}
          </div>
        </div>
      )}

      <div className="card p-6">
        <h2 className="text-lg font-semibold text-navy mb-4">{t("students.badges")}</h2>
        {child.badgeIds.length === 0 ? (
          <p className="text-sm text-cream-600">{t("portal.noBadgesYet")}</p>
        ) : (
          <div className="flex flex-wrap gap-3">
            {child.badgeIds.map((badgeId) => {
              const badge = getBadgeDefinition(badgeId);
              if (!badge) return null;
              return (
                <div
                  key={badgeId}
                  className="flex items-center gap-2 rounded-lg border border-gold/30 bg-gold-50 px-3 py-2"
                  title={badge.description}
                >
                  <span className="text-xl">{badge.icon}</span>
                  <span className="text-sm font-medium text-navy">{badge.name}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {notes.length > 0 && (
        <div className="card p-6">
          <h2 className="text-lg font-semibold text-navy mb-4">{t("notes.title")}</h2>
          <div className="space-y-2">
            {notes.map((note) => (
              <div
                key={note.id}
                className={`rounded-lg border px-3 py-2.5 ${
                  note.sentiment === "positive"
                    ? "border-green-300 bg-green-50 text-green-800"
                    : "border-red-300 bg-red-50 text-red-800"
                }`}
              >
                <RichText html={note.contentHtml} text={note.content} className="text-sm" />
                {note.createdAt && (
                  <p className="text-xs mt-1 opacity-70">{formatNoteDate(note.createdAt, i18n.language)}</p>
                )}
                <button
                  type="button"
                  onClick={() => setNoteReadByParent(note.id, !note.readByParent)}
                  className={`mt-2 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition ${
                    note.readByParent ? "border-green-300 bg-green-100 text-green-700" : "border-current bg-white/70"
                  }`}
                >
                  <Check size={13} />
                  {note.readByParent ? t("notes.markedRead") : t("notes.markRead")}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card p-6">
        <h2 className="text-lg font-semibold text-navy mb-1">{t("portal.pointsBreakdown")}</h2>
        <p className="text-xs text-cream-600 mb-4">{t("portal.pointsBreakdownHint")}</p>
        {pointsBreakdown.length === 0 ? (
          <p className="text-sm text-cream-600">{t("portal.noPointsYet")}</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {pointsBreakdown.map(({ reason, total, count }) => (
              <div
                key={reason}
                className={`flex items-center gap-2 rounded-lg border px-3 py-2 ${
                  total >= 0 ? "border-green-300 bg-green-50" : "border-red-300 bg-red-50"
                }`}
              >
                <span className="text-sm font-medium text-navy">{t(`points.reasons.${reason}`)}</span>
                <span className="text-xs text-cream-500">×{count}</span>
                <span className={`text-sm font-bold ${total >= 0 ? "text-green-700" : "text-red-700"}`}>
                  {total >= 0 ? "+" : ""}
                  {total}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card p-6">
        <h2 className="text-lg font-semibold text-navy mb-4">{t("portal.recentPoints")}</h2>
        {pointsHistory.length === 0 ? (
          <p className="text-sm text-cream-600">{t("portal.noPointsYet")}</p>
        ) : (
          <>
            <div className="divide-y divide-cream-400">
              {pagedPoints.map((txn) => (
                <div key={txn.id} className="flex items-center justify-between py-3">
                  <div>
                    <p className="text-sm font-medium text-navy">{t(`points.reasons.${txn.reason}`)}</p>
                    {txn.note && <p className="text-xs text-cream-600">{txn.note}</p>}
                    {txn.createdAt && (
                      <p className="text-xs text-cream-500 mt-0.5">{formatNoteDate(txn.createdAt, i18n.language)}</p>
                    )}
                  </div>
                  <span className={`font-semibold ${txn.amount >= 0 ? "text-green-700" : "text-red-700"}`}>
                    {txn.amount >= 0 ? "+" : ""}
                    {txn.amount}
                  </span>
                </div>
              ))}
            </div>
            {pointsPageCount > 1 && (
              <div className="flex flex-wrap gap-1.5 justify-center mt-4">
                {Array.from({ length: pointsPageCount }, (_, i) => i).map((page) => (
                  <button
                    key={page}
                    onClick={() => setPointsPage(page)}
                    className={`h-8 w-8 rounded-lg text-sm font-semibold transition ${
                      pointsPage === page
                        ? "bg-gold text-navy"
                        : "text-cream-600 hover:bg-cream-300"
                    }`}
                  >
                    {page + 1}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <div className="card p-6">
        <h2 className="text-lg font-semibold text-navy mb-4">{t("attendance.title")}</h2>
        {attendance.length === 0 ? (
          <p className="text-sm text-cream-600">{t("portal.noAttendanceYet")}</p>
        ) : (
          <div className="divide-y divide-cream-400">
            {attendance.slice(0, 10).map((record) => (
              <div key={record.id} className="flex items-center justify-between py-3">
                <span className="text-sm text-navy">{record.date}</span>
                <span className={`pill ${STATUS_STYLES[record.status]}`}>
                  {t(`attendance.${record.status}`)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Remembers (per parent account, in this browser) which removed children the
 * "record has been removed" notice has already been shown for, so the pop-up
 * appears exactly once per child instead of on every login. Wrapped in
 * try/catch because storage can be unavailable (private mode, blocked
 * cookies) — in that case we fall back to once per session, which is what
 * the in-memory ref in ParentPortalPage already gives us.
 */
const REMOVAL_NOTICE_KEY = "lingotrace.removedChildNoticeSeen";

function readSeenRemovalNotices(parentUid: string): string[] {
  try {
    const raw = window.localStorage.getItem(`${REMOVAL_NOTICE_KEY}.${parentUid}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

/**
 * v2 of the removed-child notice: an in-page banner (not a window.alert).
 * Stored per parent account, in this browser: { [studentId]: { firstShown, dismissed } }.
 * The banner stops showing once dismissed, or REMOVAL_NOTICE_TTL_MS after it
 * was first shown. Old "seen" ids from the alert version count as already shown.
 */
const REMOVAL_NOTICE_V2_KEY = "lingotrace.removedChildNoticeV2";
const REMOVAL_NOTICE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

type RemovalNoticeRecord = Record<string, { firstShown: number; dismissed?: boolean }>;

function readRemovalNoticeRecord(parentUid: string): RemovalNoticeRecord {
  try {
    const raw = window.localStorage.getItem(`${REMOVAL_NOTICE_V2_KEY}.${parentUid}`);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeRemovalNoticeRecord(parentUid: string, record: RemovalNoticeRecord) {
  try {
    window.localStorage.setItem(`${REMOVAL_NOTICE_V2_KEY}.${parentUid}`, JSON.stringify(record));
  } catch {
    // Storage unavailable: the banner may show again next visit.
  }
}

/** Remembers (per parent account, in this browser) that the parent skipped the WhatsApp pop-up, so it isn't shown again. */
const WHATSAPP_PROMPT_KEY = "lingotrace.parentWhatsappPromptDismissed";

function isWhatsappPromptDismissed(parentUid: string): boolean {
  try {
    return window.localStorage.getItem(`${WHATSAPP_PROMPT_KEY}.${parentUid}`) === "1";
  } catch {
    return false;
  }
}

function dismissWhatsappPrompt(parentUid: string) {
  try {
    window.localStorage.setItem(`${WHATSAPP_PROMPT_KEY}.${parentUid}`, "1");
  } catch {
    // Storage unavailable — the pop-up may show again next visit; nothing else to do.
  }
}

/**
 * Tiny standalone piece just for a tab's label (child's name), kept live so
 * a name edit reflects immediately. Also independently watches for that
 * child being removed — same undefined (still loading) vs null (confirmed
 * gone) distinction ChildPanel uses — so a removal is caught and the tab
 * dropped even when that child ISN'T the currently active tab, instead of
 * only ever being detected once the parent happens to click into it.
 */
export function ChildTabLabel({
  studentId,
  onRemoved,
}: {
  studentId: string;
  onRemoved: (studentId: string) => void;
}) {
  const [child, setChild] = useState<StudentRecord | null | undefined>(undefined);
  useEffect(() => {
    setChild(undefined);
    const unsub = subscribeToStudent(studentId, setChild);
    return unsub;
  }, [studentId]);
  useEffect(() => {
    if (child === null) onRemoved(studentId);
  }, [child, studentId, onRemoved]);
  if (child === null) return null;
  return <>{child ? (child.subject ? `${child.name} · ${child.subject}` : child.name) : "…"}</>;
}

export default function ParentPortalPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { profile, portalParent, signOut } = useAuth();
  // Same Google account may also be a teacher — offer a one-click switch
  // instead of a separate login (see AuthContext.resolveRole).
  const canSwitchToTeacher = !!profile;
  function handleSwitchToTeacher() {
    navigate("/teacher/dashboard");
  }
  const { theme } = useTheme();
  const [activeStudentId, setActiveStudentId] = useState("");
  const [allAnnouncements, setAllAnnouncements] = useState<Announcement[]>([]);
  const [ownClassIds, setOwnClassIds] = useState<string[]>([]);
  // Which class each linked student record belongs to — lets the champions board follow the selected subject tab.
  const [classByStudent, setClassByStudent] = useState<Record<string, string>>({});
  const [ownRankings, setOwnRankings] = useState<Record<string, ClassRanking>>({});
  const [removedStudentIds, setRemovedStudentIds] = useState<string[]>([]);
  const [removalNoticeIds, setRemovalNoticeIds] = useState<string[]>([]);
  const alertedRemovalsRef = useRef<Set<string>>(new Set());
  const [whatsappByStudent, setWhatsappByStudent] = useState<Record<string, string | undefined>>({});
  // The parent's own WhatsApp number (saved on each linked child) — drives the pop-up and the header button.
  const [parentWhatsappByStudent, setParentWhatsappByStudent] = useState<Record<string, string | undefined>>({});
  const [whatsappModalOpen, setWhatsappModalOpen] = useState(false);
  const [whatsappModalFirstTime, setWhatsappModalFirstTime] = useState(false);
  const whatsappPromptHandledRef = useRef(false);

  const studentIds = (portalParent?.studentIds || []).filter((id) => !removedStudentIds.includes(id));

  // Fires once per child per session, the moment ChildPanel/ChildTabLabel
  // confirms that student's record no longer exists (e.g. the teacher
  // deleted it). The tab is always dropped right away instead of spinning
  // forever, but the pop-up notice itself is shown only the very first time
  // — after that it's remembered (per parent, in this browser) so a parent
  // whose account still lists the deleted child isn't told again on every
  // login. (The teacher's deletion also detaches the parent from the
  // student — see studentsService.deleteStudent — but that can't clean up
  // accounts orphaned before it existed, which is why this is remembered.)
  function handleChildRemoved(studentId: string) {
    if (alertedRemovalsRef.current.has(studentId)) return;
    alertedRemovalsRef.current.add(studentId);
    const parentUid = portalParent?.uid;
    if (parentUid) {
      const record = readRemovalNoticeRecord(parentUid);
      const entry = record[studentId];
      const now = Date.now();
      const legacySeen = !entry && readSeenRemovalNotices(parentUid).includes(studentId);
      const expired = !!entry && now - entry.firstShown > REMOVAL_NOTICE_TTL_MS;
      const savedDismissed = !!portalParent?.removedNoticeDismissed?.[studentId];
      if (!legacySeen && !expired && !entry?.dismissed && !savedDismissed) {
        if (!entry) writeRemovalNoticeRecord(parentUid, { ...record, [studentId]: { firstShown: now } });
        setRemovalNoticeIds((prev) => (prev.includes(studentId) ? prev : [...prev, studentId]));
      }
    } else {
      setRemovalNoticeIds((prev) => (prev.includes(studentId) ? prev : [...prev, studentId]));
    }
    setRemovedStudentIds((prev) => [...prev, studentId]);
  }

  function dismissRemovalNotice() {
    const parentUid = portalParent?.uid;
    if (parentUid) {
      const record = readRemovalNoticeRecord(parentUid);
      for (const id of removalNoticeIds) {
        record[id] = { firstShown: record[id]?.firstShown ?? Date.now(), dismissed: true };
      }
      writeRemovalNoticeRecord(parentUid, record);
      // Also save on the parent's account so it holds on other devices. If the
      // write is refused (e.g. rules not updated yet) the browser memory above still applies.
      dismissRemovedChildNotices(parentUid, removalNoticeIds).catch(() => {});
    }
    setRemovalNoticeIds([]);
  }

  const removalBanner =
    removalNoticeIds.length > 0 ? (
      <div
        role="status"
        className="fixed top-3 inset-x-3 z-50 mx-auto max-w-md flex items-center gap-3 rounded-xl border-2 border-navy-500 bg-navy-50 px-4 py-3 text-sm font-semibold text-navy-800 shadow-lg"
      >
        <span className="flex-1">{t("portal.childRemoved")}</span>
        <button
          type="button"
          onClick={dismissRemovalNotice}
          className="shrink-0 rounded-lg bg-red-600 px-3 py-1.5 font-bold text-white hover:bg-red-700"
        >
          {t("portal.childRemovedDismiss")}
        </button>
      </div>
    ) : null;

  useEffect(() => {
    const unsubscribe = subscribeToAnnouncements(setAllAnnouncements, console.error);
    return unsubscribe;
  }, []);

  // Shown once above the child tabs: everything for everyone, plus anything
  // targeted at a class one of this parent's children is in.
  const announcements = useMemo(
    () => allAnnouncements.filter((a) => isAnnouncementVisibleTo(a, ownClassIds)),
    [allAnnouncements, ownClassIds]
  );

  // Live per-child WhatsApp numbers for ALL linked children at once (not
  // just whichever tab is active) — this is what lets the floating contact
  // button below stay put across every tab instead of disappearing/
  // reappearing depending on which single child ChildPanel currently has
  // mounted.
  useEffect(() => {
    if (studentIds.length === 0) {
      setWhatsappByStudent({});
      setParentWhatsappByStudent({});
      return;
    }
    const unsubscribes = studentIds.map((sid) =>
      subscribeToStudent(sid, (data) => {
        setWhatsappByStudent((prev) => ({ ...prev, [sid]: data?.teacherWhatsapp }));
        setParentWhatsappByStudent((prev) => ({ ...prev, [sid]: data?.parentWhatsapp || "" }));
      })
    );
    return () => unsubscribes.forEach((unsub) => unsub());
  }, [studentIds.join(",")]);

  const parentWhatsapp = studentIds.map((sid) => parentWhatsappByStudent[sid]).find(Boolean) || "";
  const parentWhatsappLoaded = studentIds.length > 0 && studentIds.every((sid) => parentWhatsappByStudent[sid] !== undefined);

  // Once the children's records have loaded, ask for the parent's WhatsApp number — a single time per
  // visit, and never again after they skip it or save a number (they can still add it from the header).
  useEffect(() => {
    if (whatsappPromptHandledRef.current || !portalParent || !parentWhatsappLoaded) return;
    whatsappPromptHandledRef.current = true;
    if (parentWhatsapp || isWhatsappPromptDismissed(portalParent.uid)) return;
    setWhatsappModalFirstTime(true);
    setWhatsappModalOpen(true);
  }, [portalParent, parentWhatsappLoaded, parentWhatsapp]);

  function openWhatsappModal() {
    setWhatsappModalFirstTime(false);
    setWhatsappModalOpen(true);
  }

  function closeWhatsappModal() {
    if (portalParent) dismissWhatsappPrompt(portalParent.uid);
    setWhatsappModalOpen(false);
  }

  async function saveParentWhatsapp(number: string | null) {
    await setParentWhatsappForStudents(studentIds, number);
  }

  // Only the classes this parent's own children actually belong to — not
  // every class in the school. Also triggers the celebration confetti once
  // per portal visit if any of those classes currently has a board.
  useEffect(() => {
    if (studentIds.length === 0) {
      setOwnClassIds([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const children = await Promise.all(studentIds.map((sid) => getStudentOnce(sid)));
      const classIds = Array.from(
        new Set(children.filter((c): c is StudentRecord => !!c).map((c) => c.classId))
      );
      if (cancelled) return;
      const byStudent: Record<string, string> = {};
      studentIds.forEach((sid, i) => {
        const child = children[i];
        if (child) byStudent[sid] = child.classId;
      });
      setClassByStudent(byStudent);
      setOwnClassIds(classIds);
      const rankings = await Promise.all(classIds.map((cid) => getClassRankingOnce(cid)));
      if (!cancelled && rankings.some((r) => r && (r.positions || []).length > 0)) {
        triggerWeeklyChampionsCelebration();
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studentIds.join(",")]);

  // Live-subscribe to each of those classes' boards so a teacher awarding
  // points or revealing a new week updates the portal without a refresh.
  useEffect(() => {
    if (ownClassIds.length === 0) {
      setOwnRankings({});
      return;
    }
    const unsubscribes = ownClassIds.map((classId) =>
      subscribeToClassRanking(classId, (ranking) => {
        setOwnRankings((prev) => {
          const next = { ...prev };
          if (ranking) next[classId] = ranking;
          else delete next[classId];
          return next;
        });
      })
    );
    return () => unsubscribes.forEach((unsub) => unsub());
  }, [ownClassIds.join(",")]);

  useEffect(() => {
    if (studentIds.length > 0 && !studentIds.includes(activeStudentId)) {
      setActiveStudentId(studentIds[0]);
    } else if (studentIds.length === 0 && activeStudentId) {
      setActiveStudentId("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [portalParent, removedStudentIds, studentIds.join(",")]);

  async function handleSignOut() {
    await signOut();
    navigate("/parent/login");
  }

  function toggleLanguage() {
    i18n.changeLanguage(i18n.language === "ar" ? "en" : "ar");
  }

  if (!portalParent) {
    return (
      <div className="min-h-screen bg-cream flex items-center justify-center">
        <Spinner />
      </div>
    );
  }

  // Falls back to the first remaining child instead of waiting a render
  // cycle for the effect above to catch up (e.g. right after a removal) —
  // avoids a one-frame flash of the empty state.
  const currentStudentId = studentIds.includes(activeStudentId) ? activeStudentId : studentIds[0] || "";

  // Prefer the active tab's own teacher number; if that particular child
  // doesn't have one set, fall back to any linked sibling that does — this
  // is what makes the floating button show up on every tab instead of only
  // whichever child happens to have the field populated.
  const contactNumber =
    whatsappByStudent[currentStudentId] || studentIds.map((sid) => whatsappByStudent[sid]).find(Boolean);
  const contactHref = contactNumber ? whatsappLink(contactNumber) : null;

  // The champions board of the class the selected tab (child + subject) belongs to.
  const currentRanking = ownRankings[classByStudent[currentStudentId]];
  const visibleRankings = currentRanking && (currentRanking.positions || []).length > 0 ? [currentRanking] : [];

  const whatsappModalNode = (
    <ParentWhatsappModal
      open={whatsappModalOpen}
      current={parentWhatsapp}
      firstTime={whatsappModalFirstTime}
      onSave={saveParentWhatsapp}
      onClose={closeWhatsappModal}
    />
  );

  if (theme === "kid") {
    return (
      <>
      {removalBanner}
      <KidParentPortalPage
        studentIds={studentIds}
        currentStudentId={currentStudentId}
        onSelectStudent={setActiveStudentId}
        onChildRemoved={handleChildRemoved}
        announcements={announcements}
        rankings={visibleRankings}
        contactHref={contactHref}
        language={i18n.language}
        onToggleLanguage={toggleLanguage}
        onSignOut={handleSignOut}
        canSwitchToTeacher={canSwitchToTeacher}
        onSwitchToTeacher={handleSwitchToTeacher}
        hasParentWhatsapp={!!parentWhatsapp}
        onEditWhatsapp={openWhatsappModal}
        whatsappModal={whatsappModalNode}
        alertsBell={<ParentAlertsBell parentUid={portalParent.uid} studentIds={studentIds} variant="kid" />}
      />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-cream">
      {removalBanner}
      <div className="sticky top-0 z-30">
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-cream-400 bg-cream-100/95 px-3 py-3 backdrop-blur sm:px-6 sm:py-4">
        <div className="flex items-center gap-2">
          <Logo size={28} />
          <span className="font-serif text-xl font-semibold text-navy">{t("app.name")}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <ThemeToggle />
          <button
            onClick={toggleLanguage}
            className="flex items-center gap-1.5 rounded-lg border border-gold/40 px-3 py-1.5 text-xs font-semibold text-navy hover:bg-gold-50"
          >
            <Globe size={14} />
            {i18n.language === "ar" ? "EN" : "AR"}
          </button>
          {canSwitchToTeacher && (
            <button
              onClick={handleSwitchToTeacher}
              className="flex items-center gap-1.5 rounded-lg border border-gold/40 px-3 py-1.5 text-xs font-semibold text-navy hover:bg-gold-50"
              title={t("nav.switchToTeacher")}
            >
              <Repeat size={14} />
              {t("nav.switchToTeacher")}
            </button>
          )}
          <ParentAlertsBell parentUid={portalParent.uid} studentIds={studentIds} />
          <button
            onClick={openWhatsappModal}
            className="flex items-center gap-1.5 rounded-lg border border-green-300 px-3 py-1.5 text-xs font-semibold text-green-700 hover:bg-green-50"
            title={t("portal.waButtonTitle")}
          >
            <MessageCircle size={14} />
            {parentWhatsapp ? t("portal.waButtonEdit") : t("portal.waButtonAdd")}
          </button>
          <button
            onClick={handleSignOut}
            className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-navy/70 hover:bg-cream-400/60"
          >
            <LogOut size={14} />
            {t("nav.signOut")}
          </button>
        </div>
      </header>
      <ChildSwitcher
        studentIds={studentIds}
        currentStudentId={currentStudentId}
        onSelect={setActiveStudentId}
        onRemoved={handleChildRemoved}
        variant="classic"
        bar
      />
      </div>

      <main className="max-w-3xl mx-auto px-4 py-8 space-y-6">
        {announcements.map((a) => (
          <AnnouncementCard key={a.id} announcement={a} />
        ))}

        {visibleRankings.map((r) => (
          <WeeklyChampions key={r.classId} ranking={r} classLabel={r.className} />
        ))}

        {currentStudentId ? (
          <ChildPanel key={currentStudentId} studentId={currentStudentId} onRemoved={handleChildRemoved} rankings={visibleRankings} />
        ) : (
          <div className="card p-6 text-center text-sm text-cream-600">{t("portal.noChildrenLinked")}</div>
        )}
      </main>

      {/*
        Floating WhatsApp action button — lives at the page level (not
        inside ChildPanel) and is fixed to the viewport corner, so it stays
        put across every tab switch and reflects ANY of the parent's linked
        children's teacher number, not just whichever single child panel
        happens to be mounted.
      */}
      {contactHref && (
        <a
          href={contactHref}
          target="_blank"
          rel="noopener noreferrer"
          title={t("portal.contactWhatsapp")}
          aria-label={t("portal.contactWhatsapp")}
          className="fixed bottom-6 end-6 z-50 flex h-14 w-14 items-center justify-center rounded-full shadow-lg transition hover:scale-105 hover:shadow-xl"
        >
          <img src={whatsappIcon} alt="" className="h-full w-full rounded-full" />
        </a>
      )}
      {whatsappModalNode}
    </div>
  );
}
