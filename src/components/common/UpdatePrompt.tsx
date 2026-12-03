import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { RefreshCw } from "lucide-react";

/**
 * "New version available" prompt. The service worker serves pages network-first, so a deploy only
 * reaches a device on its next load — a problem for phones that keep the app open for days. Every
 * few minutes while the app is visible (and each time it returns to the foreground) this fetches
 * index.html and compares its build asset with the one currently running; a difference means a
 * newer build is deployed, and a banner offers a one-tap reload. The check fetch uses
 * cache: "no-cache", which revalidates against the server AND stores the fresh copy in the HTTP
 * cache — so the reload that follows really does load the new version (the service worker's
 * network-first navigation does the rest, and the hashed asset URLs are unique per build).
 */
const CHECK_MS = 5 * 60 * 1000;

/** The build asset this running code was loaded from (the Vite entry script tag stays in the DOM). */
function loadedBuildSrc(): string | null {
  const el = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/"]');
  return el?.src ?? null;
}

/** The build asset a freshly fetched index.html points at. */
function buildSrcFromHtml(html: string): string | null {
  const match =
    html.match(/<script[^>]+type="module"[^>]+src="([^"]*\/assets\/[^"]+)"/) ||
    html.match(/<script[^>]+src="([^"]*\/assets\/[^"]+)"[^>]+type="module"/);
  return match ? match[1] : null;
}

export default function UpdatePrompt() {
  const { t } = useTranslation();
  const [updateReady, setUpdateReady] = useState(false);
  const busy = useRef(false);

  const check = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const current = loadedBuildSrc();
      if (!current) return;
      const res = await fetch(`${window.location.origin}${import.meta.env.BASE_URL}`, { cache: "no-cache" });
      if (!res.ok) return;
      const served = buildSrcFromHtml(await res.text());
      if (!served) return;
      if (new URL(served, window.location.origin).href !== current) setUpdateReady(true);
    } catch {
      /* offline or a transient failure — the next check retries */
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    if (!import.meta.env.PROD) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    const timer = window.setInterval(onVisible, CHECK_MS);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [check]);

  if (!updateReady) return null;
  return (
    <div className="fixed inset-x-0 top-28 z-[120] flex justify-center px-3 lg:top-20">
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="flex max-w-md items-center gap-2.5 rounded-xl bg-gold px-4 py-3 text-sm font-bold text-navy shadow-2xl transition hover:bg-gold-600"
      >
        <RefreshCw size={16} />
        {t("update.available", "A new version is available. Tap to update.")}
      </button>
    </div>
  );
}
