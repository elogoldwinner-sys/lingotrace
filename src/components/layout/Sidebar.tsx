import { NavLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Logo from "../common/Logo";
import AnimatedLogo, { AnimatedName, useLogoAnimation } from "../common/AnimatedLogo";
import { useTheme } from "../../contexts/ThemeContext";
import { useAuth } from "../../contexts/AuthContext";
import { isAdminEmail } from "../../lib/admin";
import { useFeature } from "../../contexts/SchoolContext";
import sidebarOwl from "../../assets/kid-dashboard/sidebar-owl.webp";
import {
  LayoutDashboard,
  BookOpen,
  Users,
  CalendarCheck,
  NotebookPen,
  ClipboardList,
  SlidersHorizontal,
  Archive,
  FolderCheck,
  GraduationCap,
  Lock,
  ChevronsLeft,
  ChevronsRight,
} from "lucide-react";

export const navItems = [
  { to: "/teacher/dashboard", key: "dashboard", icon: LayoutDashboard },
  { to: "/teacher/preferences", key: "preferences", icon: SlidersHorizontal },
  { to: "/teacher/classes", key: "classes", icon: BookOpen },
  { to: "/teacher/students", key: "students", icon: Users },
  { to: "/teacher/attendance", key: "attendance", icon: CalendarCheck },
  { to: "/teacher/sessions", key: "sessions", icon: ClipboardList },
  { to: "/teacher/archive", key: "archive", icon: Archive },
  { to: "/teacher/notes", key: "notes", icon: NotebookPen },
  { to: "/teacher/projects", key: "projects", icon: FolderCheck },
  { to: "/teacher/linked-activities", key: "linkedActivities", icon: GraduationCap },
];

// Owner-only entry for the private review. The separate workspace verifies
// Google identity and its own server-side entitlement before granting access.
export function usePrivateTutorOwnerEntry() {
  const { user, profile } = useAuth();
  const { i18n } = useTranslation();
  if (!profile || !user?.emailVerified || !isAdminEmail(user.email)) return null;
  return {
    href: "https://private.lingobite.org/",
    label: i18n.language.toLowerCase().startsWith("ar") ? "المعلّم الخاص" : "Private Tutor",
  };
}

interface SidebarProps {
  /** md+ only: docked-and-pushes-content collapse state (persisted — see AppLayout). */
  collapsed: boolean;
  /** below md only: overlay-drawer open state (session-only — see AppLayout). */
  mobileOpen: boolean;
  onToggle: () => void;
  /** Closes the mobile drawer after a nav pick, so it doesn't stay open over the new page. */
  onNavigate: () => void;
}

/**
 * Below md, this is always visible as a narrow icon-only rail — there was
 * previously no navigation at all on phone-width screens, so this is a
 * genuine upgrade, not just a resize of what existed — and the toggle arrow
 * expands it into a full overlay drawer with labels that floats over the
 * page instead of pushing it (there's no horizontal room to spare on a
 * phone). At md+, it's docked and the same toggle instead collapses it in
 * place to an icon rail to reclaim horizontal space, matching AppLayout's
 * content padding.
 *
 * Both label text and the toggle icon's direction need to differ by
 * breakpoint independently (mobile cares about `mobileOpen`, desktop cares
 * about `collapsed`) — done by rendering both variants and showing only
 * one per breakpoint via Tailwind's `md:` classes, rather than trying to
 * pick a single JS value that can't know the current viewport width.
 */
export default function Sidebar({ collapsed, mobileOpen, onToggle, onNavigate }: SidebarProps) {
  const { t, i18n } = useTranslation();
  const logoAnim = useLogoAnimation();
  const { theme } = useTheme();
  const isKid = theme === "kid";
  const examsOn = useFeature("examsGames");
  const privateTutor = usePrivateTutorOwnerEntry();

  return (
    <>
      {/* Only ever rendered while the mobile drawer is open, to dim/close the page behind it; md:hidden keeps it from ever appearing at desktop widths even if mobileOpen were somehow still true there. */}
      {mobileOpen && (
        <div onClick={onToggle} className="fixed inset-0 z-30 bg-navy/40 md:hidden" aria-hidden="true" />
      )}

      <aside
        className={`fixed inset-y-0 z-40 flex flex-col text-cream-200 transition-all duration-200 ${
          isKid ? "bg-[#36207C] shadow-[6px_0_24px_-8px_rgba(54,32,124,0.45)]" : "bg-navy"
        } ${mobileOpen ? "w-64 shadow-2xl" : "w-14"} ${collapsed ? "md:w-16" : "md:w-64"}`}
      >
        {isKid ? (
          // Kid theme: big animated mascot with the name underneath. The logo shrinks back to a
          // small icon whenever the sidebar is the narrow rail (collapsed / phone width).
          <div className="flex flex-col items-center gap-1 px-2 py-6 md:px-4">
            <AnimatedLogo
              variant={logoAnim.variant}
              onLoop={logoAnim.nextVariant}
              className={`${mobileOpen ? "h-32 w-32" : "h-9 w-9"} ${collapsed ? "md:h-10 md:w-10" : "md:h-32 md:w-32"} transition-all duration-200`}
            />
            <span
              className={`font-serif text-center text-[1.75rem] font-bold leading-tight text-white ${
                mobileOpen ? "block" : "hidden"
              } ${collapsed ? "md:hidden" : "md:block"}`}
            >
              <AnimatedName
                text={t("app.name")}
                style={logoAnim.nameStyle}
                isArabic={i18n.language === "ar"}
                onLoop={logoAnim.nextNameStyle}
              />
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-2 px-3 py-6 md:px-6">
            <Logo size={28} className="shrink-0" />
            <span
              className={`font-serif truncate text-xl font-semibold tracking-wide ${
                mobileOpen ? "inline" : "hidden"
              } ${collapsed ? "md:hidden" : "md:inline"}`}
            >
              {t("app.name")}
            </span>
          </div>
        )}
        {!isKid && <div className="h-px bg-gold/30 mx-3 md:mx-6" />}
        <nav className={`sidebar-scroll flex-1 px-2 space-y-1 md:px-3 overflow-y-auto ${isKid ? "py-2 md:px-4" : "py-6"}`}>
          {navItems.map(({ to, key, icon: Icon }) =>
            key === "linkedActivities" && !examsOn ? (
              // Not included in the school's plan: still listed, but faded and not clickable.
              <div
                key={to}
                aria-disabled="true"
                title={t("feat.lockedTeacher", "Not enabled for your school. Ask your principal to request it.")}
                className={`flex cursor-not-allowed items-center gap-3 py-1.5 opacity-45 ${
                  isKid ? "rounded-full text-base font-bold text-white/85" : "rounded-lg text-sm font-medium text-cream-200/80"
                } ${mobileOpen ? `justify-start ${isKid ? "px-4" : "px-3"}` : "justify-center px-0"} ${
                  collapsed ? "md:justify-center md:px-0" : `md:justify-start ${isKid ? "md:px-4" : "md:px-3"}`
                }`}
              >
                <Icon size={isKid ? 20 : 17} strokeWidth={2.2} className="shrink-0" />
                <span className={`truncate ${mobileOpen ? "inline" : "hidden"} ${collapsed ? "md:hidden" : "md:inline"}`}>{t(`nav.${key}`)}</span>
                <Lock size={12} className={`ms-auto shrink-0 ${mobileOpen ? "inline" : "hidden"} ${collapsed ? "md:hidden" : "md:inline"}`} />
              </div>
            ) : (
            <NavLink
              key={to}
              to={to}
              onClick={onNavigate}
              title={t(`nav.${key}`)}
              className={({ isActive }) =>
                isKid
                  ? `flex items-center gap-3.5 rounded-full py-2 text-base font-bold transition-all ease-bouncy duration-150 ${
                      mobileOpen ? "justify-start px-4" : "justify-center px-0"
                    } ${collapsed ? "md:justify-center md:px-0" : "md:justify-start md:px-4"} ${
                      isActive
                        ? "bg-gradient-to-b from-[#FFCB45] to-[#FFB020] text-navy-800 shadow-[0_4px_0_#C98A0B]"
                        : "text-white/85 hover:bg-white/10 hover:text-white hover:translate-x-0.5"
                    }`
                  : `flex items-center gap-3 rounded-lg py-1.5 text-sm font-medium transition-colors ${
                      mobileOpen ? "justify-start px-3" : "justify-center px-0"
                    } ${collapsed ? "md:justify-center md:px-0" : "md:justify-start md:px-3"} ${
                      isActive
                        ? "bg-gold/15 text-gold"
                        : "text-cream-200/80 hover:bg-white/5 hover:text-cream-100"
                    }`
              }
            >
              <Icon size={isKid ? 20 : 17} strokeWidth={2.2} className="shrink-0" />
              <span
                className={`truncate ${mobileOpen ? "inline" : "hidden"} ${collapsed ? "md:hidden" : "md:inline"}`}
              >
                {t(`nav.${key}`)}
              </span>
            </NavLink>
            )
          )}
          {privateTutor && (
            <a
              href={privateTutor.href}
              onClick={onNavigate}
              referrerPolicy="no-referrer"
              aria-label={privateTutor.label}
              title={privateTutor.label}
              className={`flex items-center gap-3 rounded-lg py-1.5 text-sm font-medium transition-colors ${
                isKid ? "text-white/85 hover:bg-white/10 hover:text-white" : "text-cream-200/80 hover:bg-white/5 hover:text-cream-100"
              } ${mobileOpen ? "justify-start px-3" : "justify-center px-0"} ${collapsed ? "md:justify-center md:px-0" : "md:justify-start md:px-3"}`}
            >
              <GraduationCap size={isKid ? 20 : 17} strokeWidth={2.2} className="shrink-0" aria-hidden />
              <span className={`truncate ${mobileOpen ? "inline" : "hidden"} ${collapsed ? "md:hidden" : "md:inline"}`}>{privateTutor.label}</span>
            </a>
          )}
        </nav>
        {isKid && (
          // Owl on a stack of books with purple clouds; fades into the sidebar colour at the top.
          <div
            aria-hidden="true"
            className={`pointer-events-none shrink-0 ${mobileOpen ? "block" : "hidden"} ${
              collapsed ? "md:hidden" : "md:block"
            } [@media(max-height:719px)]:hidden`}
          >
            <img src={sidebarOwl} alt="" className="block w-full" />
          </div>
        )}

        <button
          type="button"
          onClick={onToggle}
          title={t("nav.toggleSidebar")}
          className="absolute top-7 -end-3 h-6 w-6 flex items-center justify-center rounded-full bg-gold text-navy border-2 border-cream shadow-md hover:scale-110 transition-transform"
        >
          <span className="md:hidden">{mobileOpen ? <ChevronsLeft size={13} /> : <ChevronsRight size={13} />}</span>
          <span className="hidden md:inline-flex">
            {collapsed ? <ChevronsRight size={13} /> : <ChevronsLeft size={13} />}
          </span>
        </button>
      </aside>
    </>
  );
}
