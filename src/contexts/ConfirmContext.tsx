import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { AlertTriangle } from "lucide-react";

export interface ConfirmOptions {
  /** Heading of the dialog. Defaults to "Are you sure?". */
  title?: string;
  /** What is about to happen, e.g. `Delete the class "Grade 5A"?`. */
  message: ReactNode;
  /** Label of the red button. Defaults to "Delete". */
  confirmLabel?: string;
  /**
   * Shows the "this can't be undone" warning under the message. On by default — pass `false` for actions that can be
   * reversed (e.g. removing someone who can simply be invited again) or whose message already explains the effect.
   */
  warning?: boolean;
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

interface Pending extends ConfirmOptions {
  resolve: (ok: boolean) => void;
}

/**
 * One styled confirmation dialog for the whole app, used before anything is deleted or reset.
 * `const confirm = useConfirm(); if (!(await confirm({ message: "…" }))) return;`
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [pending, setPending] = useState<Pending | null>(null);
  const pendingRef = useRef<Pending | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  const close = useCallback((ok: boolean) => {
    const current = pendingRef.current;
    pendingRef.current = null;
    setPending(null);
    current?.resolve(ok);
  }, []);

  const confirm = useCallback<ConfirmFn>((options) => {
    // A second request while one is open cancels the first, so nothing is ever confirmed by accident.
    pendingRef.current?.resolve(false);
    return new Promise<boolean>((resolve) => {
      const next = { ...options, resolve };
      pendingRef.current = next;
      setPending(next);
    });
  }, []);

  useEffect(() => {
    if (!pending) return;
    // Focus lands on Cancel, so pressing Enter or Space by reflex never deletes anything.
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [pending, close]);

  const value = useMemo(() => confirm, [confirm]);

  return (
    <ConfirmContext.Provider value={value}>
      {children}
      {pending &&
        createPortal(
          <div
            className="fixed inset-0 z-[90] flex items-center justify-center bg-navy/50 px-3 backdrop-blur-sm"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) close(false);
            }}
          >
            <div role="alertdialog" aria-modal="true" className="card w-full max-w-sm p-5 sm:p-6">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-red-100 text-red-600">
                  <AlertTriangle size={20} />
                </span>
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-navy">{pending.title || t("confirm.title", "Are you sure?")}</h2>
                  <div className="mt-1.5 text-sm text-navy/80 break-words">{pending.message}</div>
                </div>
              </div>
              {pending.warning !== false && (
                <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                  {t("confirm.cannotUndo", "This can't be undone — it can't be recovered afterwards.")}
                </p>
              )}
              <div className="mt-5 flex justify-end gap-2">
                <button ref={cancelRef} type="button" onClick={() => close(false)} className="btn-secondary">
                  {t("common.cancel", "Cancel")}
                </button>
                <button
                  type="button"
                  onClick={() => close(true)}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white transition-all hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-2"
                >
                  {pending.confirmLabel || t("common.delete", "Delete")}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </ConfirmContext.Provider>
  );
}

/** Falls back to the browser's own confirm box if used outside the provider, so a delete is never unguarded. */
export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);
  return useMemo<ConfirmFn>(
    () =>
      ctx ||
      (async ({ message }) => window.confirm(typeof message === "string" ? message : "Are you sure? This can't be undone.")),
    [ctx]
  );
}
