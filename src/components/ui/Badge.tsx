'use client';

import { BrainCircuit, Flame, Sparkles, Zap } from "@/components/ui/icons";

export type LabDifficulty = "starter" | "standard" | "advanced" | "staff_plus";

const DIFFICULTY_META: Record<
  LabDifficulty,
  { label: string; className: string; Icon: typeof Zap }
> = {
  starter: {
    label: "Starter",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
    Icon: Zap,
  },
  standard: {
    label: "Standard",
    className: "border-sky-500/30 bg-sky-500/10 text-sky-300",
    Icon: Sparkles,
  },
  advanced: {
    label: "Advanced",
    className: "border-amber-500/30 bg-amber-500/10 text-amber-300",
    Icon: Flame,
  },
  staff_plus: {
    label: "Staff+",
    className: "border-rose-500/30 bg-rose-500/10 text-rose-300",
    Icon: BrainCircuit,
  },
};

export function DifficultyBadge({ difficulty }: { difficulty: LabDifficulty }) {
  const meta = DIFFICULTY_META[difficulty] ?? DIFFICULTY_META.standard;
  const { Icon } = meta;
  return (
    <span
      className={`inline-flex items-center gap-1.5 border border-l-2 px-2 py-0.5 font-mono text-[9px] font-medium uppercase tracking-[0.14em] ${meta.className}`}
    >
      <Icon size={11} />
      {meta.label}
    </span>
  );
}

export function CompanyBadge({ name, color }: { name: string; color: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 border border-line/80 bg-app/60 px-2 py-0.5 font-mono text-[9px] font-medium uppercase tracking-[0.14em] text-content-secondary">
      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color }} />
      {name}
    </span>
  );
}

export function StatPill({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col items-center border border-line/80 bg-app/40 px-4 py-2.5">
      <span className="font-mono text-sm font-medium tabular-nums text-content">{value}</span>
      <span className="mt-0.5 font-mono text-[9px] uppercase tracking-[0.16em] text-content-tertiary">
        {label}
      </span>
    </div>
  );
}
