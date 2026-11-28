'use client';

import Link from "next/link";
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { findSkillTriageOption, SKILL_TRIAGE_OPTIONS } from "@/data/skillTriage";
import { SKILL_TRIAGE_STORAGE_KEY, useSkillTriageStore } from "@/store/useSkillTriageStore";

const VISIBLE_MS = 30_000;

/**
 * Escape is a shared key: the topmost open layer owns it. Triage is the lowest
 * layer (z-[55]), so it must yield to the palette, the utility popover, nav
 * popovers, the mobile menu, and any modal dialog. These DOM signals are
 * checked in the window *capture* phase, which runs before every layer's own
 * Escape handler — so an overlay is still visibly open when triage decides
 * whether the key belongs to it (no dependence on React state flush order).
 *
 * The utility popover's `role="dialog"` is excluded here because framer-motion
 * keeps it mounted through its exit animation after close; its launcher's
 * `aria-expanded` flips immediately and is the authoritative open signal.
 */
const OPEN_OVERLAY_SELECTOR = [
  "[cmdk-dialog]", // CommandPalette portal (mounted only while open)
  '[data-utility-launcher][aria-expanded="true"]', // UtilityDock popover
  '[data-nav-popover-open="true"]', // Labs/Explore dropdowns
  '[aria-controls="site-menu-panel"][aria-expanded="true"]', // mobile menu
  '[role="dialog"]:not([id="platform-utility-popover"])', // other modal dialogs
  '[role="alertdialog"]',
].join(", ");

function overlayOwnsEscape(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(document.querySelector(OPEN_OVERLAY_SELECTOR));
}

/**
 * A quiet, non-modal first-visit nudge. It never gates content: choosing a
 * starting point only highlights an existing path, and dismissing it is final.
 * Mounted once from PlatformRuntime so it appears across the whole platform.
 */
export default function SkillTriage() {
  const hydrated = useSkillTriageStore((s) => s.hydrated);
  const dismissed = useSkillTriageStore((s) => s.dismissed);
  const selection = useSkillTriageStore((s) => s.selection);
  const hydrate = useSkillTriageStore((s) => s.hydrate);
  const choose = useSkillTriageStore((s) => s.choose);
  const dismiss = useSkillTriageStore((s) => s.dismiss);
  const sync = useSkillTriageStore((s) => s.sync);
  // Hovering or keyboard focus pauses the countdown so the choice can be read.
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onStorage = (event: StorageEvent) => {
      if (event.key === SKILL_TRIAGE_STORAGE_KEY) sync();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [sync]);

  const visible = hydrated && !dismissed;

  useEffect(() => {
    if (!visible || selection || paused || typeof window === "undefined") return;
    const timer = window.setTimeout(() => dismiss(), VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [visible, selection, paused, dismiss]);

  useEffect(() => {
    if (!visible || typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || overlayOwnsEscape()) return;
      dismiss();
    };
    // Capture runs before every layer's own handler: triage sees all overlays
    // still open and yields; the overlays then close themselves as before.
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [visible, dismiss]);

  if (!visible) return null;

  const selected = selection ? findSkillTriageOption(selection) : null;

  // The card floats 80px above the bottom edge at every breakpoint. At 390×844
  // its lower edge is y=764, clear of the bottom-left utility launcher
  // (y=784–828) and the bottom-right War Room exit (y≈794–828), in both the
  // choice and selected states. Its stacking order is below the shell's z-60
  // overlays and the z-70 exit, so an open utility popover is never covered.
  // It stays non-modal: no backdrop, no focus trap, no gated content.
  return (
    <aside
      role="status"
      aria-live="polite"
      aria-label="Choose a starting point"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(false);
      }}
      className="platform-card fixed bottom-20 right-4 z-[55] max-h-[calc(100dvh-6rem)] w-[min(22rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl p-4 text-content shadow-lift"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-brass">
            {selected ? "Your starting point" : "Find your way in"}
          </p>
          <h2 className="mt-1 text-[14px] font-semibold leading-snug text-content">
            {selected ? selected.trackTitle : "Where are you starting?"}
          </h2>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss suggestions"
          title="Dismiss"
          className="-mr-1.5 -mt-1.5 min-h-7 min-w-7 rounded-lg p-1.5 text-content-tertiary transition hover:bg-app-overlay hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brass/70"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {selected ? (
        <div className="mt-2">
          <p className="text-[12px] leading-relaxed text-content-secondary">{selected.blurb}</p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Link
              href={selected.href}
              className="inline-flex items-center gap-1.5 rounded-lg border border-brass/40 bg-brass/10 px-3 py-1.5 text-[12px] font-semibold text-brass-bright transition hover:border-brass/70 hover:bg-brass/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brass/70"
            >
              {selected.cta}
              <span aria-hidden="true">→</span>
            </Link>
            {selected.secondary ? (
              <Link
                href={selected.secondary.href}
                className="text-[12px] text-content-secondary underline decoration-line-strong underline-offset-4 transition hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brass/70"
              >
                {selected.secondary.label}
              </Link>
            ) : null}
          </div>
          <p className="mt-3 text-[11px] text-content-tertiary">
            Nothing is locked — every path stays open.
          </p>
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-1.5" aria-describedby="skill-triage-hint">
          {SKILL_TRIAGE_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => choose(option.id)}
              className="rounded-lg border border-line/70 bg-app/60 px-2.5 py-2 text-left text-[12px] font-medium text-content transition hover:border-line-strong hover:bg-app-overlay hover:text-brass-bright focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brass/70"
            >
              {option.label}
            </button>
          ))}
          <p id="skill-triage-hint" className="col-span-2 mt-1 text-[11px] leading-relaxed text-content-tertiary">
            Pick one to see a recommended path. This fades on its own in 30 seconds; nothing is
            locked.
          </p>
        </div>
      )}
    </aside>
  );
}
