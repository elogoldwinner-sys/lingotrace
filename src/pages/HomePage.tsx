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
      <div className="w-full max-w-4xl text-center relative z-10">
        <div className="flex items-center justify-center gap-2 mb-3">
          <Logo size={40} />
          <span className="font-serif text-2xl font-semibold text-navy">{t("app.name")}</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-semibold text-navy mb-2">
          {t("home.welcome", { appName: t("app.name") })}
        </h1>
        <p className="text-sm text-cream-600 mb-10">{t("home.subtitle")}</p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Link
            to="/teacher/login"
            className="card p-8 flex flex-col items-center gap-3 hover:shadow-md hover:border-gold/40 border border-transparent transition"
          >
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-navy text-gold">
              <GraduationCap size={30} />
            </div>
            <h2 className="text-lg font-semibold text-navy">{t("home.teacherPortal")}</h2>
            <p className="text-sm text-cream-600">{t("home.teacherPortalDesc")}</p>
          </Link>

          <a
            href="https://private.lingobite.org/"
            className="card p-8 flex flex-col items-center gap-3 hover:shadow-md hover:border-gold/40 border border-transparent transition"
          >
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-800">
              <UserRound size={30} aria-hidden="true" />
            </div>
            <h2 className="text-lg font-semibold text-navy">{t("home.privateTutorPortal")}</h2>
            <p className="text-sm text-cream-600">{t("home.privateTutorPortalDesc")}</p>
          </a>

          <Link
            to="/parent/login"
            className="card p-8 flex flex-col items-center gap-3 hover:shadow-md hover:border-gold/40 border border-transparent transition"
          >
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-gold-50 text-gold">
              <Heart size={30} />
            </div>
            <h2 className="text-lg font-semibold text-navy">{t("home.parentPortal")}</h2>
            <p className="text-sm text-cream-600">{t("home.parentPortalDesc")}</p>
          </Link>
        </div>
        <Link
          to="/school/login"
          className="card mt-6 flex items-center justify-center gap-3 p-5 hover:shadow-md hover:border-gold/40 border border-transparent transition"
        >
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-navy text-gold">
            <Building2 size={22} />
          </div>
          <div className="text-start">
            <h2 className="text-base font-semibold text-navy">{t("sp.schoolPortalLink", "School portal")}</h2>
            <p className="text-xs text-cream-600">{t("sp.homeSchoolDesc", "For principals, department heads and counselors")}</p>
          </div>
        </Link>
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
