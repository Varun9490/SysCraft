/**
 * Shared, content-independent geometry for the loading skeleton and live hero.
 * Keeping these classes in one module prevents the dynamic import swap from
 * changing the shell, wrapping, scrollbars, or control-row heights.
 */
export const HERO_CANVAS_LAYOUT = {
  shell:
    "rounded-2xl border border-line/70 bg-app/50 p-4 sm:p-5 @container",
  header:
    "mb-4 flex h-[52px] items-start justify-between gap-3 overflow-hidden",
  headerCopy: "min-w-0 flex-1",
  headerStatus:
    "truncate font-mono text-[10px] uppercase tracking-[0.16em] text-content-secondary",
  headerDetail: "mt-1 truncate text-[11px] leading-relaxed text-content-tertiary",
  headerDisclosure:
    "shrink-0 max-w-[45%] text-right font-mono text-[9px] uppercase leading-relaxed tracking-[0.16em] text-brass",
  steps: "mb-4 grid h-[52px] grid-cols-4 gap-1.5",
  step:
    "h-[52px] overflow-hidden rounded-lg border border-line/60 bg-ink/30 px-2 py-2",
  diagram:
    "relative aspect-[580/264] w-full overflow-hidden rounded-xl border border-line/60 bg-ink/50",
  telemetry: "mt-3 grid grid-cols-2 gap-2 lg:grid-cols-4",
  telemetryCard:
    "h-[78px] overflow-hidden rounded-lg border border-line/60 bg-ink/30 p-2.5",
  stats:
    "mt-3 grid h-[47px] grid-cols-2 gap-3 overflow-hidden border-t border-line/60 pt-3 sm:grid-cols-4",
  statLabel:
    "truncate font-mono text-[9px] uppercase tracking-[0.14em] text-content-tertiary",
  statValue: "mt-1 truncate font-mono text-[11px] tabular-nums",
  shield:
    "mt-3 grid h-[46px] grid-cols-[4rem_minmax(0,1fr)_5rem] items-center gap-x-2 overflow-hidden rounded-lg border border-line/60 bg-app-raised/40 px-3 py-2.5",
  shieldLabel:
    "truncate font-mono text-[9px] uppercase tracking-[0.14em] text-content-tertiary",
  shieldControl: "inline-flex min-w-0 items-center gap-2 text-[11px]",
  shieldControlText: "truncate",
  shieldVerdict:
    "min-w-0 truncate text-right font-mono text-[10px] tabular-nums text-content-tertiary",
  defenses:
    "mt-2 flex h-[46px] items-center gap-2 overflow-x-auto whitespace-nowrap rounded-lg border border-line/60 bg-ink/30 px-3 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
  defenseLabel:
    "shrink-0 font-mono text-[9px] uppercase tracking-[0.14em] text-content-tertiary",
  defenseChip:
    "shrink-0 rounded-full border px-2 py-1 font-mono text-[9px] tabular-nums",
  defenseChipWidths: ["w-[92px]", "w-[108px]", "w-[108px]"] as const,
  evidence:
    "mt-2 h-[16px] truncate font-mono text-[9px] tabular-nums text-content-tertiary",
  controls: "mt-4 space-y-2",
  faults: "grid grid-cols-1 gap-2 @md:grid-cols-3",
  faultButton: "h-[38px] w-full",
  actions:
    "grid grid-cols-2 gap-2 border-t border-line/50 pt-3 @lg:grid-cols-[5rem_8rem_7rem_minmax(0,1fr)]",
  actionButton: "h-[38px] w-full",
  resetAction: "h-[38px] w-auto justify-self-end",
  disclosure: "mt-3 rounded-lg border border-line/60 bg-ink/30",
  disclosureSummary:
    "h-[34px] truncate px-3 py-2 font-mono text-[10px] uppercase leading-[18px] tracking-[0.14em] text-content-tertiary",
} as const;
