import type { FeatureMap, LimitMap } from "../lib/features";
export type UserRole = "teacher" | "admin" | "student" | "parent";

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  photoURL?: string;
  /** School logo (Cloudinary URL) shown in a circular frame in the teacher header and on printed reports. */
  schoolLogoURL?: string;
  /** The teacher's own signature image, printed as "Subject teacher" at the foot of the reports and certificates they issue. */
  signatureURL?: string;
  /** Teacher's WhatsApp contact number (with country code), shown to parents in the parent portal. */
  whatsappNumber?: string;
  /**
   * The teacher-chosen start/end (ms since epoch, inclusive) of the class-
   * champions reporting window — an explicit custom date range rather than
   * a recurring cycle. Defaults to "the last 7 days" when unset (see
   * classRankingsService.getDefaultRankingPeriod).
   */
  rankingPeriodStart?: number;
  rankingPeriodEnd?: number;
  /** Which teacher illustration (and honorific) the kid-mode dashboard shows. Unset = female. */
  gender?: TeacherGender;
  /** Whether marking attendance adds / deducts marks (default on). Set in Teacher preferences. */
  attendancePoints?: boolean;
  /** Which reasons the teacher sees when giving / deducting marks (all classes, with optional per-class overrides). */
  reasonPrefs?: ReasonPrefs;
  /** The reason pre-selected when giving / deducting marks, per class (set from the Sessions page). It is only a default — the teacher can still pick another reason for any student. */
  reasonDefaults?: ReasonDefaults;
  /** Which assessment types (quiz, exam…) the mark sheet offers this teacher. */
  assessmentKinds?: { hidden: string[]; custom: string[] };
  /** The teacher's weekly timetable: "<weekday>-<period index>" → class id (see lib/schedule.ts). */
  timetable?: Record<string, string>;
  /** Period times for a teacher who is not in a school (school teachers use the principal's schedule). */
  ownSchedule?: { timezone: string; days: number[]; periods: { start: string; end: string }[]; dayPeriods?: Record<string, { start: string; end: string }[]> };
  /** Older single list of saved custom reasons — only read as a fallback when `reasonPrefs` is absent. */
  customReasons?: CustomReasons;
  createdAt: number;
}

export interface CustomReasons {
  positive: string[];
  negative: string[];
}

/** One direction's reason list: built-in reasons the teacher switched off + their own added reasons. */
export interface ReasonList {
  hidden: string[];
  custom: string[];
}

export interface ReasonScope {
  positive: ReasonList;
  negative: ReasonList;
}

/** `all` applies to every class; a class listed in `byClass` uses its own scope instead. */
export interface ReasonPrefs {
  all: ReasonScope;
  byClass?: Record<string, ReasonScope>;
}

/** How long a default reason stays in effect: one session, one calendar day, or until the teacher changes it. */
export type FixedReasonDuration = "session" | "day" | "until";

export interface FixedReason {
  reason: PointsReason;
  /** The text of a custom reason (only when `reason` is "custom"). */
  note?: string;
  duration: FixedReasonDuration;
  /** For duration "session": the session it applies to. */
  sessionId?: string;
  /** For duration "day": the day it applies to (YYYY-MM-DD, local time). */
  date?: string;
}

/** classId → default reason for giving (positive) and for deducting (negative) marks. */
export interface ReasonDefaults {
  byClass: Record<string, { positive?: FixedReason; negative?: FixedReason }>;
}

export type TeacherGender = "male" | "female";

/**
 * A parent's portal account — links a Firebase Auth uid to one or more
 * children. `studentIds` supports a parent with multiple children across
 * one or more classes; joining another child's invite link with the same
 * Google account adds to this list instead of replacing it.
 */
export interface ParentProfile {
  uid: string;
  email: string;
  displayName: string;
  role: "parent";
  studentIds: string[];
  createdAt: number;
  /** Removed-child notices this parent dismissed: childId -> time (ms). Saved on the account so it holds across devices. */
  removedNoticeDismissed?: Record<string, number>;
}

/**
 * A shareable join link for a class. `id` is the random token used in the
 * `/join/:token` URL. Anyone with the link can read this document (by exact
 * id only — the collection is never listable) to discover which class/role
 * it grants before they've signed in.
 */
export interface InviteRecord {
  id: string;
  classId: string;
  className: string;
  role: "student" | "parent";
  createdBy: string;
  createdAt: number;
  /**
   * Public "pick your child" list for the join page (id + name ONLY — never
   * contact details). Kept in sync by the class's teacher; see
   * `syncInviteRoster` in invitesService.
   */
  roster?: { id: string; name: string }[];
  rosterUpdatedAt?: number;
}

export interface ClassRecord {
  id: string;
  name: string;
  description?: string;
  /** Auth uid of the teacher who runs this class. Empty ("") on a subject that was added for a co-teacher who hasn't signed in yet. */
  teacherId: string;
  color?: string;
  studentIds: string[];
  /**
   * Subject classes: the classroom teacher (owner of the main class) can add
   * other teachers by Gmail. Each one gets their own ClassRecord for the same
   * students — separate student records, points, attendance, sessions — so
   * every other page works on it exactly like a normal class.
   */
  subject?: string;
  /** The main class this subject belongs to. */
  parentClassId?: string;
  /** Auth uid of the classroom teacher who added this subject teacher. */
  ownerId?: string;
  ownerName?: string;
  /** Lower-cased Gmail the co-teacher signs in with; claimed on their first sign-in. */
  teacherEmail?: string;
  /** Set when the principal handed this class to a new teacher: the uid of the teacher it was taken from. */
  replacedFrom?: string;
  /** Which avatar collection this class's students choose from. Set once (at creation, or one time for older classes) and then locked. */
  avatarGender?: "boys" | "girls" | "mixed";
  /** School this class belongs to (set once the teacher's membership is approved). */
  schoolId?: string;
  /** Grade number (e.g. 5) and section letter (e.g. "A"); `classKey` is "5-A". */
  grade?: number;
  section?: string;
  classKey?: string;
  createdAt: number;
}

/** Teaching groups a teacher can sort students into from the Students page. */
export type StudentGroup = "A" | "B" | "C" | "D" | "E" | "F" | "G";
export const STUDENT_GROUPS: StudentGroup[] = ["A", "B", "C", "D", "E", "F", "G"];

export interface StudentRecord {
  id: string;
  /** Comes directly from the student's Google account displayName at join time. */
  name: string;
  /** Optional Arabic and/or English spelling of the same student's name (set by the teacher). Printed on the numbered cards; `name` stays the main display name. */
  nameAr?: string;
  nameEn?: string;
  classId: string;
  parentName?: string;
  parentEmail?: string;
  /** The parent's WhatsApp number in international format (e.g. 00966501234567), added by the parent in the parent portal. Lets teachers contact the parent / send reports from the student's profile. */
  parentWhatsapp?: string;
  /**
   * Auth uid(s) of parent portal account(s) linked to this student, recorded
   * at join time (see `recordParentJoin`) so the teacher can later revoke a
   * specific parent's portal access (see `removeChildFromParent`) without
   * needing read access to the `parents` collection itself — the teacher
   * already has full read/write on their own students. Links formed before
   * this field existed won't have an entry here, so they can't be revoked
   * this way.
   */
  parentUids?: string[];
  /** Comes from Google at join time; the student can replace it with their own upload afterward. */
  photoURL?: string;
  points: number;
  badgeIds: string[];
  /** Denormalized copy of the teacher's WhatsApp number, kept in sync whenever the teacher updates it, so the parent portal can show a "Contact via WhatsApp" button without extra permissions. */
  teacherWhatsapp?: string;
  /** Copy of the class's `avatarGender`, so the student portal (which can't read class docs) knows which avatars to offer. */
  avatarGender?: "boys" | "girls" | "mixed";
  /** True once the student chose their own avatar in the student portal — they can do that only one time. */
  avatarPicked?: boolean;
  /** Denormalized copy of the teacher's school logo (same idea as `teacherWhatsapp`), so the parent portal can show it without reading the teacher's profile. */
  schoolLogoURL?: string;
  /** Firebase Auth uid of the student's own portal account, once claimed via an invite link. */
  authUid?: string;
  /** Subject name, set on students in a subject class (copied from the class so parents — who can't read class docs — can tell the records apart). */
  subject?: string;
  /** Teaching group (A–E) chosen by the teacher on the Students page; unset = no group. */
  group?: StudentGroup;
  createdAt: number;
}

export type AttendanceStatus = "present" | "absent" | "late" | "excused";

export interface AttendanceRecord {
  id: string;
  classId: string;
  studentId: string;
  date: string; // YYYY-MM-DD
  status: AttendanceStatus;
  note?: string;
  /** Set when attendance was taken from within a specific session (a day can have more than one). */
  sessionId?: string;
  /** Points already granted to the student for this record's current status, so re-marking (e.g. present → absent) adjusts the student's total instead of double-counting. */
  pointsAwarded?: number;
  recordedAt: number;
}

export interface SessionRecord {
  id: string;
  classId: string;
  title: string;
  date: string; // YYYY-MM-DD
  topic?: string;
  objectives?: string;
  /** Set when the session was opened from the timetable: which period of the day it is (1-based). */
  period?: number;
  createdAt: number;
}

/** A project assignment the teacher creates for a class, with a submission deadline. */
export interface ProjectRecord {
  id: string;
  classId: string;
  teacherId: string;
  title: string;
  description?: string;
  deadline: string; // YYYY-MM-DD, end of day in the deadline's own date
  createdAt: number;
}

/**
 * A single student's submission for a project. `id` is always
 * `${projectId}_${studentId}` (see submissionsService), so a student
 * submitting twice updates the same doc instead of creating duplicates.
 * `awardedMark` is unset until the teacher grades it; once set, the
 * submission is locked from further student edits.
 */
export interface SubmissionRecord {
  id: string;
  projectId: string;
  classId: string;
  studentId: string;
  link: string;
  note?: string;
  submittedAt: number;
  awardedMark?: number;
  /** Teacher's feedback on the graded submission — shown to the student on their submission page, and to both the student and parent via the resulting points-transaction note. */
  teacherNote?: string;
  gradedAt?: number;
}

export type NoteSentiment = "positive" | "negative";

export interface NoteRecord {
  id: string;
  studentId: string;
  classId: string;
  authorId: string;
  /** Plain-text version of the note (always present; used by the parent report e-mail). */
  content: string;
  /** Formatted (sanitized HTML) version, when the note was written with the formatting toolbar. */
  contentHtml?: string;
  sentiment: NoteSentiment;
  visibleToParent: boolean;
  /** Set when the note was added from inside a specific session's roster. */
  sessionId?: string;
  /** Set by the parent from the portal ("mark as read"). */
  readByParent?: boolean;
  readAt?: number;
  createdAt: number;
}

export type PointsReason =
  // Legacy positive reasons — kept only so historical transactions still
  // display correctly; no longer offered when awarding new points (see
  // POSITIVE_POINTS_REASONS in lib/pointsReasons.ts for the current set).
  | "participation"
  | "homework"
  | "behavior"
  | "attendance"
  | "assignment"
  | "project"
  | "manual"
  | "other"
  // Current positive (award) reasons.
  | "homeworkMaster"
  | "teamPlayer"
  | "participationStar"
  | "learningChampion"
  | "classroomLeader"
  | "effortHero"
  | "classroomHelper"
  | "responsibilityStar"
  | "improvementHero"
  | "superLearner"
  | "dictationStar"
  | "disciplineHero"
  // Deduction-only reasons (shown when the amount is negative).
  | "misbehavior"
  | "sideTalkNoise"
  | "nonParticipation"
  | "missingHomework"
  | "incompleteWork"
  | "missingTools"
  // Shared by both directions — pairs with a free-text detail box.
  | "custom";

export interface PointsTransaction {
  id: string;
  studentId: string;
  classId: string;
  amount: number; // can be negative
  reason: PointsReason;
  note?: string;
  awardedBy: string;
  /** Set when the mark was given from inside a session (used by the Session Summary). */
  sessionId?: string;
  /** Set for marks from the mark sheet (quiz, exam, spelling exam, project…): reports list these apart from the detailed points. */
  assessmentKind?: string;
  /** The teacher's own type name, when `assessmentKind` is "custom". */
  assessmentLabel?: string;
  /** What the teacher called this assessment, e.g. "Quiz 3 – Fractions". */
  assessmentName?: string;
  createdAt: number;
}

export interface BadgeDefinition {
  id: string;
  name: string;
  description: string;
  icon: string; // emoji or icon key
  criteria: {
    type: "points_threshold" | "attendance_streak" | "manual";
    value?: number;
  };
}

export interface StudentBadge {
  id: string;
  studentId: string;
  badgeId: string;
  awardedAt: number;
}

/**
 * A clickable icon shown inside an announcement: an image the teacher
 * uploaded (`iconUrl`, hosted on Cloudinary) that opens `url` in a new tab
 * when tapped. `label` is optional — it's shown under the icon and used as
 * its accessible name.
 */
export interface AnnouncementLink {
  iconUrl: string;
  url: string;
  label?: string;
}

/**
 * An announcement posted by a teacher. Several can be live at once (one doc
 * each in `announcements/{id}`), newest first.
 *
 * Audience: `classIds` lists the classes that should see it. Absent or empty
 * means everyone signed in (teachers, students, and parents of every class) —
 * which is also how the original single school-wide announcement, stored at
 * announcements/current before targeting existed, is treated.
 *
 * Note: targeting is enforced by what each portal chooses to show, not by
 * Firestore rules — see the note on /announcements in firestore.rules.
 */
export interface Announcement {
  /** Firestore doc id (filled in by announcementsService when reading). */
  id: string;
  /** Plain-text version of the announcement (always present). */
  text: string;
  /** Formatted (sanitized HTML) version, when written with the formatting toolbar. */
  textHtml?: string;
  imageUrl?: string;
  videoUrl?: string;
  /** Clickable icons, shown in order. */
  links?: AnnouncementLink[];
  /** Classes that can see this announcement; absent/empty = everyone. */
  classIds?: string[];
  /** Auth uid of the teacher who posted it (absent on the pre-targeting announcement). */
  authorId?: string;
  postedByName: string;
  updatedAt: number;
}

/**
 * A linked activity (a GATway exam or a LingoBite Play content set) a
 * teacher assigned to a class by pasting its share/game link — shown as a
 * button in that class's parent/student portals. No account linking is
 * involved: the button opens `url` with a `?ref=` token unique to (this
 * assignment, that student), and the source app reports the score back
 * into `linkedResults/{ref}` once the student finishes.
 */
export interface LinkedAssignment {
  id: string;
  classId: string;
  teacherId: string;
  title: string;
  /** The GATway exam share link, or the Play content-set link (picker mode). */
  url: string;
  source: "gatway" | "play";
  createdAt: number;
}

/** Written by GATway's or Play's own backend (never by a LingoTrace client) once a guest attempt is scored. */
export interface LinkedResult {
  /** Doc id === the ref token, e.g. "{assignmentId}_{studentId}". */
  id: string;
  source: "gatway" | "play";
  title: string;
  score: number;
  completedAt: number;
}

/**
 * Marks that a teacher has already turned into points for one student's
 * result on one linked exam/game. Doc id === the linked result's id
 * (`${assignmentId}_${studentId}`), so a mark can only ever be added once
 * — the "Add marks" button disappears as soon as this doc exists. Written
 * only by the LingoTrace teacher client; never touches `linkedResults`
 * (which GATway/Play own).
 */
export interface LinkedMarkAward {
  id: string;
  assignmentId: string;
  studentId: string;
  classId: string;
  /** Points actually granted (score ÷ 10, rounded). */
  points: number;
  score: number;
  awardedBy: string;
  createdAt: number;
}

/** One student's placement in a class ranking for a given reporting period. */
export interface RankingEntry {
  studentId: string;
  name: string;
  /** Points earned within the ranking period only (summed from pointsTransactions in range) — not the student's all-time total. */
  points: number;
}

/**
 * One podium spot (1st, 2nd, or 3rd place) in a class's champions board.
 * `entries` holds more than one student whenever they're tied on points —
 * a tie always shares the same spot rather than spilling into the next
 * one, so a class can show e.g. two students at 2nd place and nobody at
 * 3rd for that period.
 */
export interface RankingPosition {
  rank: 1 | 2 | 3;
  /** Points earned within the ranking period only (not the student's all-time total) — shared by every tied entry at this spot. */
  points: number;
  entries: RankingEntry[];
}

/**
 * The current top-3 board for a class, for one teacher-chosen start/end
 * date range. Doc id = classId (one "current" ranking per class,
 * overwritten whenever the period is recomputed — not a history log).
 * `periodId` is a cheap "is this still the board for the currently
 * configured period, or stale and due for recompute" check (derived from
 * `periodStart`/`periodEnd`). Computed client-side by the teacher (see
 * classRankingsService) since this app has no backend to run a schedule —
 * recomputed lazily the next time the teacher opens the dashboard or
 * students tab.
 *
 * `className` is denormalized at compute time (only the owning teacher's
 * client can read the `classes` collection) so the parent portal's
 * school-wide view can label each class's board without needing extra
 * read access.
 */
export interface ClassRanking {
  classId: string;
  className: string;
  periodId: string; // derived from periodStart/periodEnd, for change detection
  periodStart: number;
  periodEnd: number;
  /** Up to 3 podium spots, highest points first. Empty when nobody earned points this period. */
  positions: RankingPosition[];
  computedAt: number;
}

/**
 * An electronic "Certificate of Appreciation" a teacher issued to one student.
 * Shown in that student's parent/student portal, where it can be downloaded as a
 * PDF. The stats are a snapshot taken when it was issued, so the certificate
 * never changes afterwards.
 */
/** A certificate design the school made itself (A4 picture or the first page of a PDF). LingoTrace fills in the data. */
export interface CertificateTemplate {
  /** Missing means the original layout. Version 3 follows the latest landscape guide. */
  layoutVersion?: 2 | 3;
  /** The page as an image, ready to draw (made from the uploaded PNG / JPG / PDF). */
  imageUrl: string;
  /** What was uploaded, kept so the principal can open it. */
  sourceUrl?: string;
  orientation: "landscape" | "portrait";
  /** The principal can switch it off without deleting it. */
  enabled: boolean;
  /** Language of the labels LingoTrace prints on it (points, rank, badges, roles). */
  labelLang: "ar" | "en";
  /** Colour of the name, reason and signature captions — pick one that reads well on the design. */
  textColor: string;
}

/**
 * What a certificate made on the school's template needs besides the student's own details. Copied onto the
 * certificate when it is issued, because the student / parent who downloads it later can't read the school's or the
 * teacher's documents. A signature or stamp the principal had switched off at that moment is not drawn (its `show…`
 * flag is false); a switched-on signature without an uploaded image prints as a blank line to sign by hand.
 */
export interface TemplateCertificateInfo {
  /** Saved at issue time; absent for legacy certificates. */
  layoutVersion?: CertificateTemplate["layoutVersion"];
  templateURL: string;
  orientation: "landscape" | "portrait";
  labelLang: "ar" | "en";
  textColor: string;
  /** Stored for record-keeping; the renderer never prints staff names (school request, Dec 2026). */
  principalName: string;
  /** Stored for record-keeping; the renderer never prints staff names (school request, Dec 2026). */
  teacherName: string;
  showPrincipalSignature: boolean;
  showStamp: boolean;
  showTeacherSignature: boolean;
  principalSignatureURL?: string;
  stampURL?: string;
  teacherSignatureURL?: string;
}

export interface CertificateRecord {
  id: string;
  studentId: string;
  classId: string;
  studentName: string;
  reason: string;
  /** The student's total points on the platform when issued. */
  points: number;
  /** Position in the class since the start of the school year (1 = top); null if it couldn't be worked out. */
  rank: number | null;
  classSize: number | null;
  badgeIds: string[];
  /** Auth uid of the issuing teacher. */
  issuedBy: string;
  /** Which design it was issued on. Unset = the original playful design. */
  style?: "playful" | "template";
  /** Present when `style` is "template" (the school's own design). */
  template?: TemplateCertificateInfo;
  /** Copied at issue time (record-keeping). Certificates no longer print staff names (school request, Dec 2026). */
  teacherName?: string;
  principalName?: string;
  createdAt: number;
}

/* ───────────────────────── Schools & staff portals ───────────────────────── */

/** Who can sign in to the school portal. A teacher is NOT a staff role — teachers use the normal portal. */
export type StaffRole = "principal" | "departmentHead" | "counselor" | "supervisor" | "coordinator";

/** Roles a department head can hand out (they see only their own subject). */
export const HEAD_ADDED_ROLES: StaffRole[] = ["supervisor", "coordinator"];

export interface School {
  /** Doc id === the principal's auth uid (one school per principal). */
  id: string;
  name: string;
  logoURL?: string;
  principalUid: string;
  principalName: string;
  principalEmail: string;
  /** Subjects the principal approved; teachers pick from this list. */
  subjects: string[];
  /** When false, teachers of this school cannot use "compare across subjects" in Class statistics. Default true. */
  allowSubjectCompare?: boolean;
  /** Principal switch: notes teachers write are sent to the parent's WhatsApp automatically. Needs the "parentAlerts" feature. Default off. */
  autoNotifyParents?: boolean;
  /** A letterhead the principal uploaded (PDF). Printed reports are placed on its first page. Needs the "letterhead" feature. */
  letterhead?: SchoolLetterhead;
  /** The school's own certificate design; certificates teachers issue are drawn on it when it is switched on. */
  certificateTemplate?: CertificateTemplate;
  /** Period times, school days and timezone, set by the principal; teachers build their timetables on it. */
  schedule?: { timezone: string; days: number[]; periods: { start: string; end: string }[]; dayPeriods?: Record<string, { start: string; end: string }[]> };
  createdAt: number;
}

export interface SchoolLetterhead {
  /** The uploaded PDF (kept so the principal can open it). */
  pdfUrl: string;
  /** The PDF's first page as an image — what printed reports are placed on. */
  imageUrl: string;
  /** Blank space left for the letterhead's own header / footer / sides, in millimetres. */
  topMm: number;
  bottomMm: number;
  sideMm: number;
  /** The principal can switch it off without deleting it. */
  enabled: boolean;
}

/** Signature / stamp images, kept apart from the (publicly listable) school doc. */
export interface SchoolAssets {
  signatureURL?: string;
  stampURL?: string;
  /**
   * Principal switches for what the school's printed documents carry. Unset = on, so the images can be switched off
   * without deleting them.
   */
  showPrincipalSignature?: boolean;
  showStamp?: boolean;
  /** Whether subject teachers' own signatures are printed on the documents they issue. */
  showTeacherSignature?: boolean;
}

/**
 * What a signed-in account may see in the school portal. Doc id is the
 * person's lower-cased Gmail (so the security rules can find it from the
 * sign-in token), which means one school role per Gmail.
 *
 * Scope: principal = whole school; departmentHead = every class of their
 * `subject`; counselor = the chosen grades / classes (all subjects);
 * supervisor & coordinator (added by a department head) = the head's subject
 * limited to the chosen grades / classes.
 */
export interface StaffAccess {
  id: string;
  email: string;
  schoolId: string;
  role: StaffRole;
  /** Free job title shown to the person (e.g. "Grade 5 coordinator"). */
  jobTitle?: string;
  displayName?: string;
  subject?: string;
  /** True = no grade/class limit (counselor / supervisor / coordinator only). */
  allClasses?: boolean;
  grades?: number[];
  classKeys?: string[];
  addedByUid: string;
  addedByRole: StaffRole;
  createdAt: number;
}

export type TeacherMembershipStatus = "pending" | "approved" | "rejected";

/** A teacher's request to belong to a school (doc id = teacher uid). Only the principal can approve it. */
export interface SchoolTeacher {
  id: string;
  uid: string;
  schoolId: string;
  name: string;
  email: string;
  whatsapp?: string;
  subject: string;
  status: TeacherMembershipStatus;
  /** The teacher's existing classes and the grade/section they chose for each — applied once approved. */
  classMap?: Record<string, { grade: number; section: string }>;
  createdAt: number;
}

/** A principal's pending hand-over of a teacher's classes to a new Gmail (doc id = the new Gmail, lower-cased). Deleted once the new teacher signs in. */
export interface TeacherReplacement {
  id: string;
  email: string;
  schoolId: string;
  subject: string;
  oldUid: string;
  oldName: string;
  oldEmail: string;
  newName?: string;
  classCount: number;
  createdByUid: string;
  createdAt: number;
}

export type AuditAction = "report_opened" | "report_printed" | "feedback_sent" | "teacher_approved" | "teacher_rejected" | "teacher_removed" | "teacher_replaced" | "settings_changed";

export interface AuditEntry {
  id: string;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  actorRole: StaffRole;
  action: AuditAction;
  /** Human-readable target, e.g. "Class 5-A · English" or "Student: Omar (5-A)". */
  target: string;
  /** Period of the report, when relevant. */
  period?: string;
  createdAt: number;
}

export interface FeedbackLogEntry {
  id: string;
  authorUid: string;
  authorName: string;
  authorRole: StaffRole;
  channel: "email" | "whatsapp";
  /** What the feedback is about, e.g. "Grade 5", "Class 5-A", "2 students (5-A)". */
  targetLabel: string;
  recipientType: "teachers" | "parents";
  recipients: string[];
  message: string;
  createdAt: number;
}

/* ───────────────────────── Platform admin: plans, tickets ───────────────────────── */

export type SchoolPlan = "free" | "paid";

/**
 * What the platform admin has switched on for a school (doc id = schoolId). Lives in its OWN collection because a
 * principal may edit the school document itself — only the admin can write this one. Missing doc / missing key = off.
 */
export interface SchoolEntitlements {
  schoolId: string;
  plan: SchoolPlan;
  features: FeatureMap;
  /** Numeric caps; null = unlimited. */
  limits: LimitMap;
  updatedAt?: number;
  updatedBy?: string;
}

export type TicketStatus = "open" | "in_progress" | "resolved" | "closed";
export type TicketCategory = "complaint" | "feature_request" | "technical" | "billing" | "other";

/** A support ticket issued by a school principal; the admin answers it in the admin portal (doc id = auto). */
export interface Ticket {
  id: string;
  schoolId: string;
  schoolName: string;
  createdByUid: string;
  createdByName: string;
  createdByEmail: string;
  category: TicketCategory;
  subject: string;
  /** Set when the ticket was started from a locked feature ("Request access"). */
  featureKey?: string;
  status: TicketStatus;
  unreadByAdmin: boolean;
  unreadByPrincipal: boolean;
  createdAt: number;
  lastMessageAt: number;
  messageCount: number;
}

export interface TicketMessage {
  id: string;
  authorUid: string;
  authorName: string;
  authorRole: "principal" | "admin";
  text: string;
  createdAt: number;
}

export interface AdminLogEntry {
  id: string;
  schoolId: string;
  schoolName: string;
  action: string;
  detail: string;
  createdAt: number;
}
