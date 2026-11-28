'use client';

import { useEffect } from "react";
import { applyAccentTheme, useCanvasPrefsStore } from "@/store/useCanvasPrefsStore";

/**
 * Client-only theme applier mounted once in the root layout. Hydrates the
 * persisted canvas preferences (which include the accent theme) and mirrors the
 * active accent onto the document root CSS variables. Every later change to the
 * theme re-applies automatically.
 *
 * The light/dark shell class is toggled by a sibling runtime effect, so it can
 * land after (or change without) an accent preference update. We watch the root
 * class list and re-apply the accent with the correct light/dark triple whenever
 * `theme-light` flips — otherwise inline accent variables would keep a dark
 * triple on the paper surface and break CTA/text contrast.
 */
export function ThemeBridge() {
  const theme = useCanvasPrefsStore((s) => s.theme);
  const hydratePrefs = useCanvasPrefsStore((s) => s.hydratePrefs);

  useEffect(() => {
    hydratePrefs();
  }, [hydratePrefs]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    let light = root.classList.contains("theme-light");

    // Always apply on mount / accent change; the observer only reacts to flips.
    applyAccentTheme(theme, light);

    if (typeof MutationObserver === "undefined") return;
    const observer = new MutationObserver(() => {
      const next = root.classList.contains("theme-light");
      if (next === light) return;
      light = next;
      applyAccentTheme(theme, next);
    });
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, [theme]);

  return null;
}
