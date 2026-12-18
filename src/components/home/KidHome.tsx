import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { ArrowRight, Building2, ShieldCheck, UserRound } from "lucide-react";
import Logo from "../common/Logo";
import ThemeToggle from "../common/ThemeToggle";
import {
  CapIcon,
  CardBlob,
  CloudFloor,
  CloudLeft,
  CloudRight,
  HeartRibbonIcon,
  KID_SKY_BACKGROUND,
  PurpleHill,
  Sparks,
  Star,
} from "./KidHomeArt";
import owl from "../../assets/kid-home/owl.webp";
import boy from "../../assets/kid-home/boy.webp";
import girl from "../../assets/kid-home/girl.webp";
import balloon from "../../assets/kid-home/balloon.webp";
import rocket from "../../assets/kid-home/rocket.webp";
import books from "../../assets/kid-home/books.webp";
import globe from "../../assets/kid-home/globe.webp";

/**
 * Kid-mode homepage: a lavender sky with clouds, the owl mascot, the app name,
 * "Welcome to …" and the sign-in cards (Teacher / Private Tutor / Parent). Balloon, rocket,
 * stars, the two children, the book stack and the globe are decoration only.
 *
 * Art is positioned with physical left/right utilities on purpose: the scene
 * looks the same in Arabic (RTL) as in English.
 */
type Tone = "teacher" | "parent" | "privateTutor" | "school";

const TONES: Record<
  Tone,
  { card: string; blob: string; disc: string; arrow: string; ring: string }
> = {
  teacher: {
    card: "border-[#E4D5FD] border-b-[#B98BF1] bg-gradient-to-b from-white to-[#F5F0FF] shadow-[0_22px_36px_-20px_rgba(101,58,205,0.55)]",
    blob: "text-[#E8DCFF]/80",
    disc: "bg-gradient-to-b from-[#6C41CE] to-[#4522A6] shadow-[0_12px_20px_-10px_rgba(69,34,166,0.8)]",
    arrow: "bg-gradient-to-b from-[#6C41CE] to-[#4522A6] shadow-[0_8px_14px_-6px_rgba(69,34,166,0.7)]",
    ring: "focus-visible:ring-navy-300",
  },
  school: {
    card: "border-[#D5E8FF] border-b-[#91B8EC] bg-gradient-to-b from-white to-[#EEF5FF] shadow-[0_16px_24px_-18px_rgba(46,103,168,0.5)]",
    blob: "text-[#D6E8FF]/80",
    disc: "bg-gradient-to-b from-[#5B91D9] to-[#32649D] shadow-[0_8px_12px_-6px_rgba(46,103,168,0.6)]",
    arrow: "bg-gradient-to-b from-[#5B91D9] to-[#32649D]",
    ring: "focus-visible:ring-navy-300",
  },
  privateTutor: {
    card: "border-[#CAEBE4] border-b-[#74BCAB] bg-gradient-to-b from-white to-[#ECFBF7] shadow-[0_22px_36px_-20px_rgba(31,125,108,0.55)]",
    blob: "text-[#CBEFE5]/80",
    disc: "bg-gradient-to-b from-[#319A84] to-[#226857] shadow-[0_12px_20px_-10px_rgba(31,125,108,0.8)]",
    arrow: "bg-gradient-to-b from-[#319A84] to-[#226857] shadow-[0_8px_14px_-6px_rgba(31,125,108,0.7)]",
    ring: "focus-visible:ring-navy-300",
  },
  parent: {
    card: "border-[#FFE6AE] border-b-[#FFB020] bg-gradient-to-b from-[#FFFDF7] to-[#FFF8E7] shadow-[0_22px_36px_-20px_rgba(255,152,0,0.6)]",
    blob: "text-[#FFE7A6]/80",
    disc: "bg-gradient-to-b from-[#FFF1C7] to-[#FFDD86]",
    arrow: "bg-gradient-to-b from-[#FFBE3D] to-[#FF9A00] shadow-[0_8px_14px_-6px_rgba(255,152,0,0.75)]",
    ring: "focus-visible:ring-gold-300",
  },
};

function PortalCard({
  to,
  tone,
  icon,
  title,
  desc,
}: {
  to: string;
  tone: Tone;
  icon: ReactNode;
  title: string;
  desc: string;
}) {
  const s = TONES[tone];
  const linkClass = `group relative flex flex-col items-center overflow-hidden rounded-[1.45rem] border-x-2 border-t-2 border-b-[5px] px-2 pb-3 pt-3 sm:px-4 sm:pb-4 sm:pt-4 lg:min-h-[15rem] lg:px-3 lg:pb-5 lg:pt-5 xl:min-h-[16.75rem] xl:px-5 xl:pb-6 xl:pt-6 text-center outline-none transition-transform duration-200 ease-bouncy hover:-translate-y-1.5 focus-visible:ring-4 motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${s.card} ${s.ring}`;
  const content = (<>
      <CardBlob className={`pointer-events-none absolute left-0 top-0 h-20 w-20 ${tone !== "parent" ? "" : "hidden"} ${s.blob}`} />
      <CardBlob className={`pointer-events-none absolute right-0 top-0 h-20 w-20 rotate-90 ${tone === "parent" ? "" : "hidden"} ${s.blob}`} />
      <CardBlob className={`pointer-events-none absolute bottom-0 left-0 h-24 w-24 -rotate-90 ${s.blob}`} />
      <CardBlob className={`pointer-events-none absolute bottom-0 right-0 h-28 w-28 rotate-180 ${s.blob}`} />

      <div className="relative z-10 flex h-full w-full flex-col items-center">
        <div className="relative">
          <div className={`flex h-11 w-11 items-center justify-center rounded-full sm:h-14 sm:w-14 lg:h-16 lg:w-16 xl:h-20 xl:w-20 ${s.disc}`}>
            {icon}
          </div>
          <Sparks className="absolute -left-5 top-1/2 h-5 -translate-y-1/2" />
          <Sparks flip className="absolute -right-5 top-1/2 h-5 -translate-y-1/2" />
        </div>

        <h2 className="mt-2 text-base font-extrabold leading-tight text-navy-700 sm:text-[1.3rem] lg:mt-3 lg:text-[1.43rem] xl:text-[1.6rem]">
          {title}
        </h2>
        <p className="mb-1.5 mt-1 max-w-[14rem] text-xs font-semibold leading-snug text-cream-600 sm:text-sm lg:mb-2 lg:max-w-[18rem] lg:text-[0.95rem] xl:text-base">{desc}</p>

        <span
          className={`mt-auto flex h-7 w-7 lg:h-9 lg:w-9 items-center justify-center rounded-full text-white transition-transform duration-200 group-hover:translate-x-1 rtl:group-hover:-translate-x-1 motion-reduce:transition-none ${s.arrow}`}
        >
          <ArrowRight size={15} strokeWidth={3} className="rtl:-scale-x-100" aria-hidden="true" />
        </span>
      </div>
    </>);
  return tone === "privateTutor" ? <a href={to} className={linkClass}>{content}</a> : <Link to={to} className={linkClass}>{content}</Link>;
}

export default function KidHome() {
  const { t } = useTranslation();

  return (
    <div className="relative min-h-screen overflow-hidden" style={{ background: KID_SKY_BACKGROUND }}>
      {/* ───────────── scenery (decorative, behind the content) ───────────── */}
      <div className="pointer-events-none absolute inset-0 select-none" aria-hidden="true">
        <CloudFloor className="absolute inset-x-0 bottom-0 h-auto w-full" />

        {/* balloon (top-left) and rocket (top-right, beside the mode switch) */}
        <img
          src={balloon}
          alt=""
          className="absolute left-3 top-3 w-9 sm:w-12 lg:left-[1.5vw] lg:top-[3.5%] lg:w-[clamp(84px,9.3vw,172px)]"
        />
        <img
          src={rocket}
          alt=""
          className="absolute right-[9.75rem] top-3 w-9 sm:right-[11rem] sm:w-11 lg:right-[16vw] lg:top-[6.5%] lg:w-[clamp(64px,7.6vw,141px)]"
        />

        {/* stars */}
        <Star className="absolute left-[21.5vw] top-[7%] hidden w-[clamp(18px,2.1vw,40px)] lg:block" />
        <Star className="absolute left-[65.5vw] top-[13%] hidden w-[clamp(26px,3.3vw,62px)] lg:block" />
        <Star className="absolute left-[2vw] top-[38%] hidden w-[clamp(22px,2.6vw,48px)] lg:block" />
        <Star className="absolute left-[13.2vw] top-[67%] hidden w-[clamp(28px,3.6vw,68px)] lg:block" />
        <Star className="absolute left-[82vw] top-[72%] hidden w-[clamp(24px,3.1vw,58px)] lg:block" />
        <Star className="absolute -right-[0.4vw] top-[35%] hidden w-[clamp(20px,2.3vw,42px)] lg:block" />

        {/* boy peeking over a cloud (left) */}
        <div className="absolute left-[1vw] top-16 w-[27vw] max-w-[150px] lg:left-[5.6vw] lg:top-[17%] lg:w-[clamp(200px,19.5vw,362px)] lg:max-w-none">
          <img src={boy} alt="" className="block w-full" />
          <CloudLeft className="absolute -bottom-[26%] -left-[12%] w-[128%] max-w-none [mask-image:linear-gradient(to_bottom,#000_62%,transparent_96%)]" />
        </div>

        {/* girl waving over a cloud (right) */}
        <div className="absolute right-[1vw] top-16 w-[27vw] max-w-[150px] lg:right-[2.8vw] lg:top-[22%] lg:w-[clamp(210px,20.8vw,387px)] lg:max-w-none">
          <img src={girl} alt="" className="block w-full" />
          <CloudRight className="absolute -bottom-[26%] -right-[12%] w-[128%] max-w-none [mask-image:linear-gradient(to_bottom,#000_62%,transparent_96%)]" />
        </div>

        {/* purple hill + globe (bottom-right) */}
        <PurpleHill className="absolute bottom-0 right-0 hidden h-auto w-[clamp(200px,22vw,420px)] [mask-image:linear-gradient(to_bottom,#000_70%,transparent_100%)] lg:block" />
        <img
          src={globe}
          alt=""
          className="absolute bottom-0 right-0 w-[26vw] max-w-[140px] lg:w-[clamp(180px,17.6vw,327px)] lg:max-w-none"
        />

        {/* books, pencils and plants (bottom-left) */}
        <img
          src={books}
          alt=""
          className="absolute bottom-0 left-0 w-[24vw] max-w-[130px] lg:w-[clamp(200px,18.8vw,350px)] lg:max-w-none"
        />
      </div>

      {/* mode switch (top-right) */}
      <div className="absolute right-3 top-3 z-20 sm:right-4 sm:top-4 lg:right-[1.6vw] lg:top-[2.6vw]">
        <ThemeToggle variant="pill" />
      </div>

      {/* ───────────── content ───────────── */}
      <main className="relative z-10 mx-auto flex min-h-screen w-full max-w-[34rem] flex-col items-center justify-center px-3 pb-16 pt-16 text-center sm:max-w-[42rem] lg:max-w-none lg:px-6 lg:pb-12 2xl:px-9 lg:pt-12">
        <div className="relative">
          <img src={owl} alt="" className="block w-[clamp(57px,7vw,100px)]" />
          <Sparks className="absolute -left-7 top-[46%] h-11 -translate-y-1/2 lg:-left-10 lg:h-14" />
          <Sparks flip className="absolute -right-7 top-[46%] h-11 -translate-y-1/2 lg:-right-10 lg:h-14" />
        </div>

        <div className="mt-2 flex items-center justify-center gap-2">
          <Logo size={41} />
          <span className="font-serif text-[clamp(1.75rem,2.6vw,2.6rem)] font-extrabold text-navy-700">
            {t("app.name")}
          </span>
        </div>

        <div className="relative mt-1 inline-block max-w-full px-12 sm:px-16">
          <Sparks className="absolute left-0 top-1/2 h-10 -translate-y-1/2 sm:h-12" />
          <h1 className="text-[clamp(1.85rem,3.7vw,3.6rem)] font-extrabold leading-[1.1] text-navy-700 [text-shadow:0_3px_0_rgba(255,255,255,0.9)]">
            {t("home.welcome", { appName: t("app.name") })}
          </h1>
          <Sparks flip className="absolute right-0 top-1/2 h-10 -translate-y-1/2 sm:h-12" />
        </div>

        <p className="mt-3 text-[clamp(1rem,1.5vw,1.4rem)] font-semibold text-cream-600">
          {t("home.subtitle")}
        </p>

        <div className="mt-5 grid w-full max-w-[32rem] grid-cols-2 gap-3 sm:gap-4 lg:max-w-none lg:grid-cols-4 lg:gap-4 xl:gap-5">
          <PortalCard
            to="/teacher/login"
            tone="teacher"
            icon={<CapIcon className="h-7 w-7 sm:h-9 sm:w-9 lg:h-10 lg:w-10 xl:h-11 xl:w-11" />}
            title={t("home.teacherPortal")}
            desc={t("home.teacherPortalDesc")}
          />
          <PortalCard
            to="/parent/login"
            tone="parent"
            icon={<HeartRibbonIcon className="h-7 w-7 sm:h-9 sm:w-9 lg:h-10 lg:w-10 xl:h-11 xl:w-11" />}
            title={t("home.parentPortal")}
            desc={t("home.parentPortalDesc")}
          />
          <PortalCard
            to="/school/login"
            tone="school"
            icon={<Building2 className="h-6 w-6 text-white sm:h-8 sm:w-8 lg:h-10 lg:w-10 xl:h-11 xl:w-11" aria-hidden="true" />}
            title={t("sp.schoolPortalLink", "School portal")}
            desc={t("sp.homeSchoolDesc", "For principals, department heads and counselors")}
          />
          <PortalCard
            to="https://private.lingobite.org/"
            tone="privateTutor"
            icon={<UserRound className="h-6 w-6 text-white sm:h-8 sm:w-8 lg:h-10 lg:w-10 xl:h-11 xl:w-11" aria-hidden="true" />}
            title={t("home.privateTutorPortal")}
            desc={t("home.privateTutorPortalDesc")}
          />
        </div>
      </main>
      {/* Discreet platform-admin entry: almost invisible until hovered / focused. Real protection is the Firestore rules. */}
      <Link
        to="/admin-login"
        aria-label={t("adm.loginTitle", "Admin portal")}
        title={t("adm.loginTitle", "Admin portal")}
        className="absolute bottom-3 start-3 z-20 rounded-full p-2 text-navy-700 opacity-[0.08] outline-none transition hover:opacity-80 focus-visible:opacity-80"
      >
        <ShieldCheck size={16} />
      </Link>
    </div>
  );
}
