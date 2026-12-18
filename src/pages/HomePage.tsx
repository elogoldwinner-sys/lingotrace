import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Building2, GraduationCap, Heart, ShieldCheck, UserRound } from "lucide-react";
import Logo from "../components/common/Logo";
import ThemeToggle from "../components/common/ThemeToggle";
import KidHome from "../components/home/KidHome";
import { useTheme } from "../contexts/ThemeContext";

export default function HomePage() {
  const { t } = useTranslation();
  const { theme } = useTheme();

  // Kid mode has its own full-scene homepage (clouds, mascot, children…).
  if (theme === "kid") return <KidHome />;

  return (
    <div className="min-h-screen bg-cream flex items-center justify-center px-4 py-12 relative overflow-hidden">
      <div className="absolute top-4 right-4 z-10">
        <ThemeToggle />
      </div>
      <div className="w-full max-w-4xl lg:max-w-none lg:px-2 xl:px-4 text-center relative z-10">
        <div className="flex items-center justify-center gap-2 mb-3">
          <Logo size={40} />
          <span className="font-serif text-2xl font-semibold text-navy">{t("app.name")}</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-semibold text-navy mb-2">
          {t("home.welcome", { appName: t("app.name") })}
        </h1>
        <p className="text-sm text-cream-600 mb-10">{t("home.subtitle")}</p>

        <div className="mx-auto grid max-w-2xl grid-cols-2 gap-3 sm:gap-4 lg:max-w-full lg:grid-cols-4 lg:gap-4 xl:gap-5">
          {[
            { to: "/teacher/login", icon: GraduationCap, tone: "bg-navy text-gold", title: t("home.teacherPortal"), desc: t("home.teacherPortalDesc") },
            { to: "/parent/login", icon: Heart, tone: "bg-gold-50 text-gold", title: t("home.parentPortal"), desc: t("home.parentPortalDesc") },
            { to: "/school/login", icon: Building2, tone: "bg-blue-50 text-blue-700", title: t("sp.schoolPortalLink", "School portal"), desc: t("sp.homeSchoolDesc", "For principals, department heads and counselors") },
            { to: "https://private.lingobite.org/", icon: UserRound, tone: "bg-emerald-100 text-emerald-800", title: t("home.privateTutorPortal"), desc: t("home.privateTutorPortalDesc"), external: true },
          ].map(({ to, icon: Icon, tone, title, desc, external }) => {
            const className = "card flex flex-col items-center gap-2 px-2 py-4 transition hover:shadow-md hover:border-gold/40 border border-transparent sm:px-5 sm:py-5 lg:min-h-[13rem] lg:justify-center xl:min-h-[15rem] xl:py-7";
            const content = <>
              <div className={`flex h-10 w-10 items-center justify-center rounded-full sm:h-12 sm:w-12 lg:h-14 lg:w-14 xl:h-16 xl:w-16 ${tone}`}><Icon size={23} aria-hidden="true" /></div>
              <h2 className="text-base font-semibold text-navy sm:text-lg xl:text-2xl">{title}</h2>
              <p className="text-xs leading-snug text-cream-600 sm:text-sm xl:text-base">{desc}</p>
            </>;
            return external ? <a key={to} href={to} className={className}>{content}</a> : <Link key={to} to={to} className={className}>{content}</Link>;
          })}
        </div>
      </div>
      {/* Discreet platform-admin entry: almost invisible until hovered / focused. Real protection is the Firestore rules. */}
      <Link
        to="/admin-login"
        aria-label={t("adm.loginTitle", "Admin portal")}
        title={t("adm.loginTitle", "Admin portal")}
        className="absolute bottom-3 start-3 z-10 rounded-full p-2 text-navy opacity-[0.08] outline-none transition hover:opacity-80 focus-visible:opacity-80"
      >
        <ShieldCheck size={16} />
      </Link>
    </div>
  );
}
