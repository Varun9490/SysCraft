'use client';

import { useMemo, useState } from 'react';
import {
  compareFanout,
  formatFanoutCount,
  type FanoutParams,
  type FanoutResult,
  type FanoutStrategy,
} from '@/components/topics/fanoutModel';
import { useMotionPreferences } from '@/components/ui/interactive/useMotionPreferences';

/**
 * Side-by-side, deterministic comparison of write / read / hybrid fan-out.
 * The table is the accessible source of truth; the bars are a visual echo of
 * the same numbers. No independent animation loop — widths are pure functions
 * of the current inputs and transition only when those inputs change.
 */

export interface FanoutCompareProps {
  params?: Partial<FanoutParams>;
  highlight?: FanoutStrategy;
  onHighlightChange?: (strategy: FanoutStrategy) => void;
}

const ORDER: FanoutStrategy[] = ['write', 'read', 'hybrid'];
const LABEL: Record<FanoutStrategy, string> = { write: 'Write', read: 'Read', hybrid: 'Hybrid' };
const COLOR: Record<FanoutStrategy, string> = {
  write: 'rgb(var(--accent))',
  read: 'rgb(var(--info))',
  hybrid: 'rgb(var(--success))',
};

const DEFAULT_PARAMS: Partial<FanoutParams> = {
  authors: 1_000_000,
  followers: 200,
  postsPerAuthorPerDay: 2,
  readsPerUserPerDay: 30,
  celebrityShare: 0.02,
  celebrityMultiplier: 10_000,
  hybridThreshold: 2_000,
  strategy: 'hybrid',
};

type Row = {
  key: string;
  label: string;
  value: (r: FanoutResult) => number;
  format: (r: FanoutResult) => string;
  scale: 'log' | 'linear';
};

const ROWS: Row[] = [
  {
    key: 'writes',
    label: 'Inbox writes / post',
    value: (r) => r.writesPerPost,
    format: (r) => `${formatFanoutCount(r.writesPerPost)}×`,
    scale: 'log',
  },
  {
    key: 'storage',
    label: 'Storage copies / post',
    value: (r) => r.storageCopiesPerPost,
    format: (r) => `${formatFanoutCount(r.storageCopiesPerPost)}×`,
    scale: 'log',
  },
  {
    key: 'fanin',
    label: 'Sources merged / read',
    value: (r) => r.readFanIn,
    format: (r) => formatFanoutCount(r.readFanIn),
    scale: 'log',
  },
  {
    key: 'latency',
    label: 'Read latency',
    value: (r) => r.readLatencyMs,
    format: (r) => `${Math.round(r.readLatencyMs)}ms`,
    scale: 'linear',
  },
  {
    key: 'rps',
    label: 'Inbox write RPS',
    value: (r) => r.inboxWriteRps,
    format: (r) => formatFanoutCount(r.inboxWriteRps),
    scale: 'log',
  },
];

function widthFor(value: number, max: number, scale: 'log' | 'linear'): string {
  if (scale === 'log') {
    const ratio = Math.log10(1 + value) / Math.max(1e-9, Math.log10(1 + max));
    return `${Math.max(3, Math.min(100, ratio * 100))}%`;
  }
  return `${Math.max(3, Math.min(100, (value / Math.max(1, max)) * 100))}%`;
}

export function FanoutCompare({ params, highlight, onHighlightChange }: FanoutCompareProps) {
  const { reducedMotion } = useMotionPreferences();
  const transition = reducedMotion ? undefined : 'width 220ms ease-out, background-color 220ms ease-out';
  const [localHighlight, setLocalHighlight] = useState<FanoutStrategy>(highlight ?? 'hybrid');
  const active = highlight ?? localHighlight;
  const comparison = useMemo(() => compareFanout({ ...DEFAULT_PARAMS, ...params }), [params]);

  const pick = (id: FanoutStrategy) => {
    if (highlight === undefined) setLocalHighlight(id);
    onHighlightChange?.(id);
  };

  const pickStrategy = (order: FanoutStrategy, metric: (r: FanoutResult) => number) =>
    ORDER.reduce((best, candidate) =>
      metric(comparison.byStrategy[candidate]) < metric(comparison.byStrategy[best]) ? candidate : best,
    );

  const cheapestWrites = pickStrategy('write', (r) => r.writesPerPost);
  const cheapestReads = pickStrategy('write', (r) => r.readLatencyMs);
  const hybrid = comparison.hybrid;

  return (
    <section className="rounded-2xl border border-line bg-app/50 p-4 shadow-card sm:p-6" aria-label="Fan-out strategy comparison">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.18em] text-content-tertiary">Same workload · three designs</p>
          <h2 className="mt-1 text-[18px] font-semibold text-content">Fan-out comparison</h2>
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Highlight strategy">
          {ORDER.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={active === id}
              onClick={() => pick(id)}
              className={`rounded-full border px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                active === id
                  ? 'border-brass/60 bg-brass/15 text-content'
                  : 'border-line bg-app-raised/40 text-content-tertiary hover:text-content'
              }`}
            >
              {LABEL[id]}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-5 overflow-x-auto">
        <table className="w-full min-w-[520px] border-collapse text-left">
          <caption className="sr-only">
            Deterministic comparison of write, read, and hybrid fan-out strategies
          </caption>
          <thead>
            <tr>
              <th scope="col" className="pb-3 text-[10px] uppercase tracking-[0.14em] text-content-tertiary">
                Metric
              </th>
              {ORDER.map((id) => (
                <th
                  key={id}
                  scope="col"
                  className={`pb-3 text-[11px] font-semibold ${active === id ? 'text-brass' : 'text-content-secondary'}`}
                >
                  {LABEL[id]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => {
              const max = Math.max(
                1e-9,
                ...ORDER.map((id) => row.value(comparison.byStrategy[id])),
              );
              return (
                <tr key={row.key} className="border-t border-line/70">
                  <th scope="row" className="py-3 pr-3 text-[12px] font-medium text-content-secondary">
                    {row.label}
                  </th>
                  {ORDER.map((id) => {
                    const result = comparison.byStrategy[id];
                    return (
                      <td key={id} className="py-3 pr-3 align-middle">
                        <div className="flex items-center gap-2">
                          <div
                            className="h-2 w-full max-w-[120px] overflow-hidden rounded-full bg-app-raised"
                            role="img"
                            aria-label={`${LABEL[id]}: ${row.format(result)} for ${row.label}`}
                          >
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: widthFor(row.value(result), max, row.scale),
                                background: COLOR[id],
                                transition,
                              }}
                            />
                          </div>
                          <span className="whitespace-nowrap text-[11px] tabular-nums text-content-secondary">
                            {row.format(result)}
                          </span>
                        </div>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-3" aria-live="polite">
        <Note title="Cheapest writes" body={`${LABEL[cheapestWrites]} pushes the fewest inbox copies per post.`} />
        <Note title="Cheapest reads" body={`${LABEL[cheapestReads]} gives the lowest read latency in this workload.`} />
        <Note
          title="Celebrity handling"
          body={`Hybrid writes ${formatFanoutCount(hybrid.writesPerPost)} copies but still merges ${formatFanoutCount(
            hybrid.celebrityFolloweesPerReader,
          )} celebrity sources per read.`}
        />
      </div>
    </section>
  );
}

function Note({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-xl border border-line bg-app-raised/40 px-3 py-2.5">
      <p className="text-[10px] uppercase tracking-[0.12em] text-content-tertiary">{title}</p>
      <p className="mt-1 text-[12px] leading-relaxed text-content-secondary">{body}</p>
    </div>
  );
}
