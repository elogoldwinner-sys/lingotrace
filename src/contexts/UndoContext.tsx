import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Undo2, X } from "lucide-react";

export interface UndoAction {
  /** What just happened, e.g. "+5 given to Sara". */
  label: string;
  /** Reverses it. Rejects if it could not be reversed. */
  run: () => Promise<void>;
}

interface UndoEntry extends UndoAction {
  id: number;
  at: number;
}

interface UndoApi {
  /** Registers something the teacher can take back; shows the Undo toast. */
  push: (action: UndoAction) => void;
  /** Shows an error toast without registering an undo entry — for a background save that failed. */
  notifyError: (text: string) => void;
  /** Undoes the most recent action (the Ctrl/⌘ + Z shortcut does the same). */
  undoLast: () => Promise<void>;
}

const UndoContext = createContext<UndoApi | null>(null);

/** How long the toast stays on screen. */
const TOAST_MS = 10_000;
/** The shortcut stops reaching back once an action is older than this, so a late Ctrl+Z never surprises anyone. */
const KEEP_MS = 3 * 60_000;
const MAX_ENTRIES = 15;

function isTypingTarget(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

export function UndoProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const stack = useRef<UndoEntry[]>([]);
  const counter = useRef(0);
  const busy = useRef(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [toast, setToast] = useState<{ text: string; tone: "info" | "ok" | "error"; canUndo: boolean } | null>(null);

  const show = useCallback((next: { text: string; tone: "info" | "ok" | "error"; canUndo: boolean }) => {
    setToast(next);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setToast(null), TOAST_MS);
  }, []);

  const push = useCallback(
    (action: UndoAction) => {
      const now = Date.now();
      stack.current = [...stack.current.filter((e) => now - e.at < KEEP_MS), { ...action, id: ++counter.current, at: now }].slice(-MAX_ENTRIES);
      show({ text: action.label, tone: "info", canUndo: true });
    },
    [show]
  );

  const notifyError = useCallback(
    (text: string) => show({ text, tone: "error", canUndo: false }),
    [show]
  );

  const undoLast = useCallback(async () => {
    if (busy.current) return;
    const now = Date.now();
    stack.current = stack.current.filter((e) => now - e.at < KEEP_MS);
    const entry = stack.current[stack.current.length - 1];
    if (!entry) return;
    busy.current = true;
    try {
      await entry.run();
      stack.current = stack.current.filter((e) => e.id !== entry.id);
      const more = stack.current.length > 0;
      show({ text: t("undo.done", { defaultValue: "Undone: {{what}}", what: entry.label }), tone: "ok", canUndo: more });
    } catch (err) {
      console.error("Undo failed", err);
      show({ text: t("undo.failed", "Couldn't undo that. Please try again."), tone: "error", canUndo: true });
    } finally {
      busy.current = false;
    }
  }, [show, t]);

  // Ctrl/⌘ + Z. Inside a text box the browser's own undo (for typing) wins.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "z") return;
      if (isTypingTarget(e.target)) return;
      if (stack.current.length === 0) return;
      e.preventDefault();
      void undoLast();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undoLast]);

  useEffect(() => () => clearTimeout(hideTimer.current), []);

  const api = useMemo<UndoApi>(() => ({ push, notifyError, undoLast }), [push, notifyError, undoLast]);
  const isMac = typeof navigator !== "undefined" && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);

  return (
    <UndoContext.Provider value={api}>
      {children}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-0 bottom-20 z-[80] flex justify-center px-3 sm:bottom-6 pointer-events-none"
        >
          <div
            className={`pointer-events-auto flex max-w-md items-center gap-3 rounded-xl px-4 py-3 text-sm font-semibold text-white shadow-2xl ${
              toast.tone === "error" ? "bg-red-600" : "bg-navy"
            }`}
          >
            <span className="min-w-0 break-words">{toast.text}</span>
            {toast.canUndo && (
              <button
                type="button"
                onClick={() => void undoLast()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-gold px-3 py-1.5 text-navy transition hover:bg-gold-600"
              >
                <Undo2 size={15} />
                {t("undo.button", "Undo")}
                <kbd className="hidden rounded bg-navy/10 px-1.5 py-0.5 text-[10px] font-bold sm:inline">{isMac ? "⌘Z" : "Ctrl+Z"}</kbd>
              </button>
            )}
            <button type="button" onClick={() => setToast(null)} aria-label={t("common.cancel", "Close")} className="shrink-0 text-white/70 hover:text-white">
              <X size={16} />
            </button>
          </div>
        </div>
      )}
    </UndoContext.Provider>
  );
}

const NOOP: UndoApi = { push: () => {}, notifyError: () => {}, undoLast: async () => {} };

export function useUndo(): UndoApi {
  return useContext(UndoContext) || NOOP;
}
