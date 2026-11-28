'use client';

export type SparklineTone = 'accent' | 'success' | 'warning' | 'danger' | 'info';

export interface SparklineProps {
  label: string;
  displayValue: string;
  values: readonly number[];
  min?: number;
  max: number;
  threshold?: number;
  sloLabel?: string;
  tone?: SparklineTone;
  /** Explicit SLO verdict from the owner; used for a11y and styling hooks. */
  withinSlo?: boolean;
}

const WIDTH = 120;
const HEIGHT = 32;
const INSET = 2;

const TONE_CLASS: Record<SparklineTone, string> = {
  accent: 'text-brass',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  info: 'text-info',
};

function finite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

/**
 * A pure, reserved-size SVG sparkline. Data is sampled by its owner; this
 * component never creates timers, animation frames, or browser globals.
 */
export function Sparkline({
  label,
  displayValue,
  values,
  min = 0,
  max,
  threshold,
  sloLabel,
  tone = 'accent',
  withinSlo,
}: SparklineProps) {
  const safeMin = finite(min, 0);
  const safeMax = Math.max(safeMin + 1, finite(max, safeMin + 1));
  const range = safeMax - safeMin;
  const samples = values.length > 0 ? values : [safeMin];
  const denominator = Math.max(1, samples.length - 1);

  const points = samples.map((value, index) => {
    const safeValue = Math.min(safeMax, Math.max(safeMin, finite(value, safeMin)));
    return {
      x: INSET + (index / denominator) * (WIDTH - INSET * 2),
      y: INSET + (1 - (safeValue - safeMin) / range) * (HEIGHT - INSET * 2),
    };
  });

  const linePath = points
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join(' ');
  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(2)} ${HEIGHT - INSET} L ${points[0].x.toFixed(2)} ${HEIGHT - INSET} Z`;
  const safeThreshold =
    threshold === undefined
      ? null
      : INSET + (1 - (Math.min(safeMax, Math.max(safeMin, finite(threshold, safeMin))) - safeMin) / range) * (HEIGHT - INSET * 2);
  const lastPoint = points[points.length - 1];
  const sloVerdict = withinSlo === undefined ? '' : withinSlo ? ' Within SLO.' : ' Outside SLO.';
  const accessibleDescription = `${label}: ${displayValue}${sloLabel ? `. ${sloLabel}` : ''}${sloVerdict} ${samples.length} recent samples.`;

  return (
    <div className="min-w-0" data-tone={tone} data-within-slo={withinSlo}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate font-mono text-[9px] uppercase tracking-[0.14em] text-content-tertiary">
          {label}
        </span>
        <span className={`shrink-0 font-mono text-[12px] tabular-nums ${TONE_CLASS[tone]}`}>
          {displayValue}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="mt-1.5 block h-8 w-full overflow-visible"
        preserveAspectRatio="none"
        role="img"
        aria-label={accessibleDescription}
        focusable="false"
      >
        <title>{accessibleDescription}</title>
        <path
          d={`M ${INSET} ${HEIGHT - INSET} H ${WIDTH - INSET}`}
          fill="none"
          stroke="rgb(var(--line))"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />
        {safeThreshold !== null && (
          <path
            d={`M ${INSET} ${safeThreshold.toFixed(2)} H ${WIDTH - INSET}`}
            fill="none"
            stroke="rgb(var(--content-tertiary))"
            strokeOpacity="0.55"
            strokeWidth="1"
            strokeDasharray="3 3"
            vectorEffect="non-scaling-stroke"
          />
        )}
        <path d={areaPath} fill="currentColor" fillOpacity="0.08" />
        <path
          d={linePath}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
        <circle
          cx={lastPoint.x}
          cy={lastPoint.y}
          r="1.8"
          fill="currentColor"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </div>
  );
}
