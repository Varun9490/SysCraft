'use client';

import { useMemo, useState } from 'react';
import {
  compareFanout,
  formatFanoutCount,
  normalizeFanoutParams,
  type FanoutParams,
  type FanoutStrategy,
} from '@/components/topics/fanoutModel';
import { useMotionPreferences } from '@/components/ui/interactive/useMotionPreferences';

/**
 * Deep-dive explorer for one fan-out strategy. Every number is derived from
 * the same deterministic kernel as the topic simulator; controls are native
 * inputs so keyboard and screen-reader users get the full experience. There is
 * no timer or animation loop — visuals only react to the current input state.
 */

export interface ConceptFanoutProps {
  initialParams?: Partial<FanoutParams>;
  /** Controlled strategy. When omitted the component manages its own. */
  strategy?: FanoutStrategy;
  onStrategyChange?: (strategy: FanoutStrategy) => void;
}

const STRATEGIES: { id: FanoutStrategy; label: string; blurb: string }[] = [
  {
    id: 'write',
    label: 'Write',
    blurb: 'Copy the post into every follower’s inbox now. Reads are one fetch; the author pays for popularity.',
  },
  {
    id: 'read',
    label: 'Read',
    blurb: 'Store the post once. Every timeline merges its followees on demand; the reader pays for popularity.',
  },
  {
    id: 'hybrid',
    label: 'Hybrid',
    blurb: 'Push ordinary authors on write, assemble big accounts on read. The threshold decides which side pays.',
  },
];

const COLOR: Record<FanoutStrategy, string> = {
  write: 'rgb(var(--accent))',
  read: 'rgb(var(--info))',
  hybrid: 'rgb(var(--success))',
};

const DEFAULT_PARAMS: Partial<FanoutParams> = {
  authors: 100_000,
  followers: 500,
  postsPerAuthorPerDay: 2,
  readsPerUserPerDay: 30,
  celebrityShare: 0.02,
  celebrityMultiplier: 10_000,
  hybridThreshold: 5_000,
  strategy: 'hybrid',
};

function RangeControl({
  id,
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (value: number) => void;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-[11px] uppercase tracking-[0.12em] text-content-tertiary">
          {label}
        </label>
        <span className="text-[12px] font-semibold tabular-nums text-content">{display}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
        aria-valuetext={display}
        className="mt-2 h-1.5 w-full cursor-pointer appearance-none rounded-full bg-line accent-brass"
      />
    </div>
  );
}

function CopyDiagram({
  writesPerPost,
  readFanIn,
  strategy,
  transition,
}: {
  writesPerPost: number;
  readFanIn: number;
  strategy: FanoutStrategy;
  transition?: string;
}) {
  // A bounded visual sample: the counters carry the real numbers, the dots
  // carry the intuition. The cap keeps DOM work constant at extreme inputs.
  const copies = Math.max(1, Math.min(12, Math.round(Math.log10(1 + writesPerPost) * 3)));
  const sources = Math.max(1, Math.min(12, Math.round(Math.log10(1 + readFanIn) * 3)));

  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_auto_1fr_auto_1fr] sm:items-center">
      <div className="rounded-xl border border-line bg-app/50 p-3 text-center">
        <p className="text-[10px] uppercase tracking-[0.14em] text-content-tertiary">Author</p>
        <p className="mt-1 text-[13px] font-semibold text-content">1 post</p>
      </div>
      <div className="flex flex-col items-center px-1 text-center" style={{ color: COLOR[strategy] }}>
        <span aria-hidden="true" className="text-lg leading-none">→</span>
        <span className="mt-1 whitespace-nowrap text-[10px] tabular-nums">
          {formatFanoutCount(writesPerPost)} copies
        </span>
      </div>
      <div className="rounded-xl border border-line bg-app/50 p-3">
        <p className="mb-2 text-center text-[10px] uppercase tracking-[0.14em] text-content-tertiary">Inboxes</p>
        <div className="flex flex-wrap justify-center gap-1">
          {Array.from({ length: copies }).map((_, i) => (
            <span
              key={i}
              className="h-2.5 w-2.5 rounded-sm"
              style={{ background: COLOR[strategy], opacity: 0.35 + (i / copies) * 0.6, transition }}
            />
          ))}
        </div>
      </div>
      <div className="flex flex-col items-center px-1 text-center" style={{ color: COLOR[strategy] }}>
        <span aria-hidden="true" className="text-lg leading-none">→</span>
        <span className="mt-1 whitespace-nowrap text-[10px] tabular-nums">
          {formatFanoutCount(readFanIn)} sources
        </span>
      </div>
      <div className="rounded-xl border border-line bg-app/50 p-3">
        <p className="mb-2 text-center text-[10px] uppercase tracking-[0.14em] text-content-tertiary">Timeline read</p>
        <div className="flex flex-wrap justify-center gap-1">
          {Array.from({ length: sources }).map((_, i) => (
            <span
              key={i}
              className="h-2.5 w-2.5 rounded-full border"
              style={{ borderColor: COLOR[strategy], opacity: 0.4 + (i / sources) * 0.6, transition }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

export function ConceptFanout({
  initialParams,
  strategy: controlledStrategy,
  onStrategyChange,
}: ConceptFanoutProps) {
  const { reducedMotion } = useMotionPreferences();
  const transition = reducedMotion ? undefined : 'opacity 200ms ease-out';
  const [params, setParams] = useState<FanoutParams>(() =>
    normalizeFanoutParams({ ...DEFAULT_PARAMS, ...initialParams }),
  );
  const [localStrategy, setLocalStrategy] = useState<FanoutStrategy>(
    controlledStrategy ?? initialParams?.strategy ?? 'hybrid',
  );
  const strategy = controlledStrategy ?? localStrategy;

  const comparison = useMemo(
    () => compareFanout({ ...params, strategy }),
    [params, strategy],
  );
  const result = comparison.byStrategy[strategy];
  const blurb = STRATEGIES.find((s) => s.id === strategy)?.blurb ?? '';

  const choose = (next: FanoutStrategy) => {
    if (controlledStrategy === undefined) setLocalStrategy(next);
    onStrategyChange?.(next);
  };

  const update = (patch: Partial<FanoutParams>) => setParams((p) => normalizeFanoutParams({ ...p, ...patch }));

  return (
    <section className="rounded-2xl border border-line bg-app/50 p-4 shadow-card sm:p-6" aria-label="Fan-out concept explorer">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.18em] text-content-tertiary">Concept explorer</p>
          <h2 className="mt-1 text-[18px] font-semibold text-content">Where does the copying happen?</h2>
        </div>
        <div className="flex overflow-hidden rounded-lg border border-line" role="group" aria-label="Fan-out strategy">
          {STRATEGIES.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={strategy === option.id}
              onClick={() => choose(option.id)}
              className={`px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                strategy === option.id
                  ? 'bg-brass/15 text-content'
                  : 'bg-app-raised/40 text-content-tertiary hover:text-content'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <p className="mt-3 max-w-2xl text-[13px] leading-relaxed text-content-secondary">{blurb}</p>

      <div className="mt-5 rounded-xl border border-line bg-app-raised/30 p-4">
        <CopyDiagram
          writesPerPost={result.writesPerPost}
          readFanIn={result.readFanIn}
          strategy={strategy}
          transition={transition}
        />
      </div>

      <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Metric label="Write amplification" value={`${formatFanoutCount(result.writesPerPost)}×`} />
        <Metric label="Storage copies / post" value={formatFanoutCount(result.storageCopiesPerPost)} />
        <Metric label="Read fan-in" value={formatFanoutCount(result.readFanIn)} />
        <Metric label="Read latency" value={`${Math.round(result.readLatencyMs)}ms`} />
      </div>

      <div className="mt-6 grid gap-5 sm:grid-cols-2">
        <RangeControl
          id="cf-followers"
          label="Followers per author"
          value={params.followers}
          min={1}
          max={1_000_000}
          step={10}
          display={formatFanoutCount(params.followers)}
          onChange={(followers) => update({ followers })}
        />
        <RangeControl
          id="cf-celebrity-share"
          label="Celebrity author share"
          value={params.celebrityShare}
          min={0}
          max={0.2}
          step={0.005}
          display={`${(params.celebrityShare * 100).toFixed(1)}%`}
          onChange={(celebrityShare) => update({ celebrityShare })}
        />
        <RangeControl
          id="cf-celebrity-multiplier"
          label="Celebrity follower multiplier"
          value={params.celebrityMultiplier}
          min={1}
          max={100_000}
          step={100}
          display={`${formatFanoutCount(params.celebrityMultiplier)}×`}
          onChange={(celebrityMultiplier) => update({ celebrityMultiplier })}
        />
        <RangeControl
          id="cf-threshold"
          label="Hybrid push threshold"
          value={params.hybridThreshold}
          min={1}
          max={1_000_000}
          step={10}
          display={formatFanoutCount(params.hybridThreshold)}
          onChange={(hybridThreshold) => update({ hybridThreshold })}
        />
      </div>

      <p className="mt-5 text-[12px] leading-relaxed text-content-tertiary" aria-live="polite">
        Celebrities are {formatFanoutCount(comparison.hybrid.celebrityPostsShare * 100)}% of authors but own{' '}
        {formatFanoutCount(comparison.hybrid.celebrityFollowerShare * 100)}% of follow edges. Fan-out-on-write pushes{' '}
        {formatFanoutCount(comparison.write.writesPerPost)} copies per post; hybrid pushes{' '}
        {formatFanoutCount(comparison.hybrid.writesPerPost)} and merges{' '}
        {formatFanoutCount(comparison.hybrid.celebrityFolloweesPerReader)} celebrity sources on read.
      </p>
    </section>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-app-raised/40 px-3 py-2.5">
      <p className="text-[10px] uppercase tracking-[0.12em] text-content-tertiary">{label}</p>
      <p className="mt-0.5 text-[17px] font-semibold tabular-nums text-content">{value}</p>
    </div>
  );
}
