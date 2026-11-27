import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate } from "react-router-dom";
import { Plus, X } from "lucide-react";
import { useSchool } from "../../contexts/SchoolContext";
import { useSchoolData } from "../../components/school/SchoolDataContext";
import { normEmail, setSchoolAssets, transferPrincipalRole, updateSchool } from "../../lib/services/schoolService";
import { useAuth } from "../../contexts/AuthContext";
import { useNavigate } from "react-router-dom";
import ImageUploadField from "../../components/school/ImageUploadField";
import ScheduleEditor from "../../components/common/ScheduleEditor";
import LetterheadCard from "../../components/school/LetterheadCard";
import CertificateTemplateCard from "../../components/school/CertificateTemplateCard";
import FeatureGate from "../../components/common/FeatureGate";
import Switch from "../../components/common/Switch";
import { DEFAULT_TIMEZONE, safeTimezone } from "../../lib/schedule";
import type { SchoolAssets } from "../../types";
import { useConfirm } from "../../contexts/ConfirmContext";

/** Principal only: school identity (name, logo, signature, stamp), approved subjects, and the "compare across subjects" switch. */
export default function SchoolSettingsPage() {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const { staff, school, assets, refresh } = useSchool();
  const { audit } = useSchoolData();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [toEmail, setToEmail] = useState("");
  const [toName, setToName] = useState("");
  const [understood, setUnderstood] = useState(false);
  const [transferring, setTransferring] = useState(false);
  const [name, setName] = useState(school?.name || "");
  const [draft, setDraft] = useState("");
  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");

  if (staff?.role !== "principal" || !school) return <Navigate to="/school" replace />;
  const sch = school;

  async function run(fn: () => Promise<void>, what: string) {
    setError("");
    try {
      await fn();
      await refresh();
      audit("settings_changed", what);
      setSaved(what);
      setTimeout(() => setSaved(""), 2500);
    } catch (err) {
      console.error("Settings update failed", err);
      setError(t("sp.actionError", "That didn't work. Please try again."));
    }
  }

  const addSubject = (value: string) => {
    const v = value.trim();
    if (!v || sch.subjects.some((s) => s.toLowerCase() === v.toLowerCase())) return;
    setDraft("");
    run(() => updateSchool(sch.id, { subjects: [...sch.subjects, v] }), t("sp.subjectsList", "Subjects"));
  };

  const compareOn = sch.allowSubjectCompare !== false;
  const alertsOn = sch.autoNotifyParents === true;

  async function transfer() {
    if (!user?.email) return;
    const mail = normEmail(toEmail);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) {
      setError(t("classes.invalidEmail"));
      return;
    }
    if (mail === normEmail(user.email)) {
      setError(t("sp.transferSame", "That is your own email. Enter the new principal's Gmail."));
      return;
    }
    if (!window.confirm(t("sp.transferConfirm", { defaultValue: "Transfer the principal role to {{email}}? You will lose principal access to {{school}} immediately.", email: mail, school: sch.name }))) return;
    setTransferring(true);
    setError("");
    try {
      await transferPrincipalRole({
        school: sch,
        fromUid: user.uid,
        fromEmail: user.email,
        fromName: user.displayName || user.email,
        toEmail: mail,
        toName,
      });
      await refresh(); // this account no longer has access → the portal sends it back to the sign-in page
      navigate("/school/login", { replace: true });
    } catch (err) {
      console.error("Principal transfer failed", err);
      setError(t("sp.transferError", "Couldn't transfer the role. Check the Gmail — it may already be used for another school."));
      setTransferring(false);
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold text-navy">{t("sp.settingsTitle", "School settings")}</h1>
      {error && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {saved && <p className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">{t("sp.saved", "Saved")}: {saved}</p>}

      <section className="card space-y-4 p-4">
        <div>
          <label className="label-eyebrow mb-1.5 block">{t("sp.schoolName", "School name")}</label>
          <div className="flex gap-2">
            <input className="input-field" value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn-primary shrink-0" disabled={!name.trim() || name.trim() === sch.name} onClick={() => run(() => updateSchool(sch.id, { name: name.trim() }), t("sp.schoolName", "School name"))}>
              {t("common.save")}
            </button>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <ImageUploadField
            label={t("sp.schoolLogo", "School logo")}
            value={sch.logoURL}
            round
            folder="lingotrace/school-logos"
            onChange={(url) => run(() => updateSchool(sch.id, { logoURL: url ?? (null as unknown as undefined) }), t("sp.schoolLogo", "School logo"))}
          />
          <ImageUploadField
            label={t("sp.signature", "Principal's signature (optional)")}
            hint={t("sp.signatureHint", "Printed at the bottom of reports.")}
            value={assets.signatureURL}
            folder="lingotrace/school-signatures"
            onChange={(url) => run(() => setSchoolAssets(sch.id, { signatureURL: url }), t("sp.signature", "Signature"))}
          />
          <ImageUploadField
            label={t("sp.stamp", "School stamp (optional)")}
            hint={t("sp.stampHint", "Printed next to the signature.")}
            value={assets.stampURL}
            folder="lingotrace/school-stamps"
            onChange={(url) => run(() => setSchoolAssets(sch.id, { stampURL: url }), t("sp.stamp", "Stamp"))}
          />
        </div>
      </section>

      <section className="card space-y-3 p-4">
        <div>
          <h2 className="label-eyebrow">{t("sp.printedItems", "What to print on documents")}</h2>
          <p className="mt-1 text-xs text-cream-600">
            {t("sp.printedItemsHint", "Applies to the reports and certificates your school's teachers print or download. Switching an item off hides it without deleting the image.")}
          </p>
        </div>
        {(
          [
            { key: "showPrincipalSignature", label: t("sp.showPrincipalSignature", "Principal's signature"), has: !!assets.signatureURL },
            { key: "showStamp", label: t("sp.showStamp", "School stamp"), has: !!assets.stampURL },
            { key: "showTeacherSignature", label: t("sp.showTeacherSignature", "Subject teachers' signatures"), has: true },
          ] as const
        ).map((item) => (
          <div key={item.key} className="flex items-center justify-between gap-3 border-t border-cream-400/70 pt-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-navy">{item.label}</p>
              {!item.has && <p className="text-xs text-cream-600">{t("sp.noImageYet", "No image uploaded yet.")}</p>}
            </div>
            <Switch
              label={item.label}
              checked={assets[item.key] !== false}
              onChange={(next) => run(() => setSchoolAssets(sch.id, { [item.key]: next } as SchoolAssets), item.label)}
            />
          </div>
        ))}
      </section>

      <section className="card space-y-3 p-4">
        <h2 className="label-eyebrow">{t("sp.subjectsList", "Subjects taught at the school")}</h2>
        <p className="text-xs text-cream-600">{t("sp.subjectsHelp", "Teachers choose their subject from this list. Department heads are matched to teachers by subject, so keep the names consistent.")}</p>
        <div className="flex flex-wrap gap-2">
          {sch.subjects.map((s) => (
            <span key={s} className="inline-flex items-center gap-1 rounded-full bg-navy px-3 py-1 text-sm font-semibold text-white">
              {s}
              <button
                type="button"
                title={t("sp.remove", "Remove")}
                onClick={async () => {
                  if (await confirm({ message: t("sp.confirmRemoveSubject", { defaultValue: "Remove “{{s}}” from the list?", s }), confirmLabel: t("confirm.remove", "Remove"), warning: false })) {
                    run(() => updateSchool(sch.id, { subjects: sch.subjects.filter((x) => x !== s) }), t("sp.subjectsList", "Subjects"));
                  }
                }}
              >
                <X size={13} />
              </button>
            </span>
          ))}
        </div>
        <div className="flex gap-2">
          <input
            className="input-field"
            value={draft}
            placeholder={t("sp.addSubjectPlaceholder", "Type a subject and press Add")}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addSubject(draft);
              }
            }}
          />
          <button className="btn-secondary shrink-0" onClick={() => addSubject(draft)}>
            <Plus size={14} />
            {t("sp.add", "Add")}
          </button>
        </div>
      </section>

      <LetterheadCard
        value={sch.letterhead || null}
        onSave={async (next) => {
          await updateSchool(sch.id, { letterhead: (next ?? null) as unknown as undefined });
          await refresh();
          audit("settings_changed", t("lh.title", "School letterhead"));
        }}
      />

      <CertificateTemplateCard
        value={sch.certificateTemplate || null}
        onSave={async (next) => {
          await updateSchool(sch.id, { certificateTemplate: (next ?? null) as unknown as undefined });
          await refresh();
          audit("settings_changed", t("ct.title", "Certificate template"));
        }}
      />

      <section className="card space-y-3 p-4">
        <div>
          <h2 className="font-semibold text-navy">{t("sched.schoolTitle", "Periods and school days")}</h2>
          <p className="text-sm text-cream-600">
            {t("sched.schoolHint", "Set the school days, timezone and the time of every period. Your teachers then fill in their timetables, and each sees the current period on their dashboard.")}
          </p>
        </div>
        <ScheduleEditor
          value={sch.schedule && sch.schedule.periods?.length ? { ...sch.schedule, timezone: safeTimezone(sch.schedule.timezone) } : null}
          defaultTimezone={DEFAULT_TIMEZONE}
          onSave={async (schedule) => {
            await updateSchool(sch.id, { schedule });
            await refresh();
            audit("settings_changed", t("sched.schoolTitle", "Periods and school days"));
          }}
        />
      </section>

      <section className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold text-navy">{t("sp.compareToggleTitle", "Teachers can compare classes across subjects")}</h2>
          <p className="text-xs text-cream-600">{t("sp.compareToggleHelp", "In the teacher portal (Class statistics → Across subjects). When off, teachers no longer see other subjects' points for their class.")}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={compareOn}
          onClick={() => run(() => updateSchool(sch.id, { allowSubjectCompare: !compareOn }), t("sp.compareToggleTitle", "Cross-subject comparison"))}
          className={`relative h-7 w-12 shrink-0 rounded-full transition ${compareOn ? "bg-green-600" : "bg-cream-500"}`}
        >
          <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${compareOn ? "start-[22px]" : "start-0.5"}`} />
        </button>
      </section>

      <FeatureGate feature="parentAlerts">
        <section className="card flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold text-navy">{t("sp.alertsToggleTitle", "Automatic parent alerts")}</h2>
            <p className="text-xs text-cream-600">
              {t("sp.alertsToggleHelp", "When on, every note a teacher saves for a student (positive or negative) opens that parent's WhatsApp chat with the note ready, so it reaches the parent with one tap. Only notes marked as visible to the parent are sent.")}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={alertsOn}
            onClick={() => run(() => updateSchool(sch.id, { autoNotifyParents: !alertsOn }), t("sp.alertsToggleTitle", "Automatic parent alerts"))}
            className={`relative h-7 w-12 shrink-0 rounded-full transition ${alertsOn ? "bg-green-600" : "bg-cream-500"}`}
          >
            <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${alertsOn ? "start-[22px]" : "start-0.5"}`} />
          </button>
        </section>
      </FeatureGate>

      <section className="card space-y-3 border-red-200 p-4">
        <h2 className="font-semibold text-red-700">{t("sp.transferTitle", "Transfer the principal role")}</h2>
        <p className="text-xs text-cream-600">
          {t("sp.transferHelp", "Give this school to another Gmail. The new principal signs in with that Gmail at the School portal and gets full control. Classes, teachers, staff and logs stay as they are. Your own access is removed immediately.")}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label-eyebrow mb-1.5 block">{t("sp.newPrincipalGmail", "New principal's Gmail")}</label>
            <input type="email" dir="ltr" className="input-field" value={toEmail} onChange={(e) => setToEmail(e.target.value)} placeholder="name@gmail.com" />
          </div>
          <div>
            <label className="label-eyebrow mb-1.5 block">{t("sp.nameOptional", "Name (optional)")}</label>
            <input className="input-field" value={toName} onChange={(e) => setToName(e.target.value)} />
          </div>
        </div>
        <label className="flex items-start gap-2 text-sm font-semibold text-navy">
          <input type="checkbox" className="mt-1" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
          {t("sp.transferUnderstand", "I understand I will lose principal access and only the new principal can undo this.")}
        </label>
        <div className="flex justify-end">
          <button type="button" disabled={!understood || !toEmail.trim() || transferring} onClick={transfer} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">
            {t("sp.transferButton", "Transfer principal role")}
          </button>
        </div>
      </section>
    </div>
  );
}
