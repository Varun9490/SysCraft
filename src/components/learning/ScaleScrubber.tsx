'use client';

import { useMemo, useState } from 'react';
import {
  computeScaleModel,
  dauFromSlider,
  formatScaleCount,
  MAX_DAU,
  MIN_DAU,
  normalizeScaleInput,
  SCALE_DECADES,
  sliderFromDau,
  type ScaleAssumptions,
} from './scaleMath';
import { useMotionPreferences } from '@/components/ui/interactive/useMotionPreferences';

/**
 * Reusable 100 → 100M DAU scrubber on a log10 scale. Every displayed figure
 * comes from one pure model with explicit, editable assumptions. Native inputs
 * give keyboard access; no timer or rAF loop runs — bars transition only when
 * an input changes, and reduced motion disables those transitions.
 */

export interface ScaleScrubberProps {
  /** Controlled DAU. Omit to let the component own the value. */
  dau?: number;
  onDauChange?: (dau: number) => void;
  assumptions?: Partial<ScaleAssumptions>;
  onAssumptionsChange?: (assumptions: ScaleAssumptions) => void;
}

const PRESETS = [100, 1_000, 10_000, 100_000, 1_000_000, 10_000_000, 100_000_000];

function NumberControl({
  id,
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-[10px] uppercase tracking-[0.12em] text-content-tertiary">
        {label}
      </label>
      <input
        id={id}
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-1.5 w-full rounded-lg border border-line bg-app-raised/50 px-2.5 py-1.5 text-[12px] tabular-nums text-content focus:border-brass focus:outline-none"
      />
    </div>
  );
}

export function ScaleScrubber({
  dau: controlledDau,
  onDauChange,
  assumptions: controlledAssumptions,
  onAssumptionsChange,
}: ScaleScrubberProps) {
  const { reducedMotion } = useMotionPreferences();
  const transition = reducedMotion ? undefined : 'width 220ms ease-out, background-color 220ms ease-out';

  const [internalDau, setInternalDau] = useState(() =>
    normalizeScaleInput({ dau: controlledDau }).dau,
  );
  const [internalAssumptions, setInternalAssumptions] = useState<ScaleAssumptions>(() =>
    normalizeScaleInput(controlledAssumptions ?? {}),
  );

  const assumptions = useMemo<ScaleAssumptions>(() => {
    const normalized = normalizeScaleInput({ ...internalAssumptions, ...controlledAssumptions });
    return {
      actionsPerDauPerDay: normalized.actionsPerDauPerDay,
      peakFactor: normalized.peakFactor,
      secondsPerDay: normalized.secondsPerDay,
    };
  }, [internalAssumptions, controlledAssumptions]);
  const dau = typeof controlledDau === 'number' ? normalizeScaleInput({ dau: controlledDau }).dau : internalDau;
  const model = useMemo(() => computeScaleModel({ dau, ...assumptions }), [dau, assumptions]);

  const setDau = (next: number) => {
    const normalized = normalizeScaleInput({ dau: next }).dau;
    if (controlledDau === undefined) setInternalDau(normalized);
    onDauChange?.(normalized);
  };

  const updateAssumption = (key: keyof ScaleAssumptions, value: number) => {
    const next = normalizeScaleInput({ ...assumptions, [key]: value });
    const clean: ScaleAssumptions = {
      actionsPerDauPerDay: next.actionsPerDauPerDay,
      peakFactor: next.peakFactor,
      secondsPerDay: next.secondsPerDay,
    };
    setInternalAssumptions(clean);
    onAssumptionsChange?.(clean);
  };

  const saturated = model.firstSaturated;
  const activeComponents = model.components.filter((c) => c.active);
  const sliderValue = sliderFromDau(dau);

  return (
    <section className="rounded-2xl border border-line bg-app/50 p-4 shadow-card sm:p-6" aria-label="Scale scrubber">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.18em] text-content-tertiary">Scale explorer</p>
          <h2 className="mt-1 text-[18px] font-semibold text-content">From 100 to 100M daily users</h2>
        </div>
        <p className="text-right">
          <span className="text-3xl font-semibold tabular-nums text-brass">{formatScaleCount(dau)}</span>
          <span className="ml-1.5 text-[12px] text-content-tertiary">DAU</span>
        </p>
      </div>

      <div className="mt-6">
        <label htmlFor="scale-dau" className="sr-only">
          Daily active users on a logarithmic scale
        </label>
        <input
          id="scale-dau"
          type="range"
          min={0}
          max={SCALE_DECADES}
          step={0.01}
          value={sliderValue}
          onChange={(e) => setDau(dauFromSlider(Number(e.target.value)))}
          aria-valuetext={`${formatScaleCount(dau)} daily active users`}
          className="h-2 w-full cursor-pointer appearance-none rounded-full bg-line accent-brass"
        />
        <div className="mt-2 flex justify-between text-[10px] tabular-nums text-content-tertiary" aria-hidden="true">
          <span>100</span>
          <span>1K</span>
          <span>10K</span>
          <span>100K</span>
          <span>1M</span>
          <span>10M</span>
          <span>100M</span>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="DAU presets">
          {PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              aria-pressed={dau === preset}
              onClick={() => setDau(preset)}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-medium tabular-nums transition-colors ${
                dau === preset
                  ? 'border-brass/60 bg-brass/15 text-content'
                  : 'border-line bg-app-raised/40 text-content-tertiary hover:text-content'
              }`}
            >
              {formatScaleCount(preset)}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-6 rounded-xl border border-line bg-app-raised/30 p-4">
        <p className="text-[10px] uppercase tracking-[0.14em] text-content-tertiary">Transparent assumptions</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <NumberControl
            id="scale-actions"
            label="Actions / DAU / day"
            value={assumptions.actionsPerDauPerDay}
            min={0.01}
            max={1000}
            step={0.5}
            onChange={(value) => updateAssumption('actionsPerDauPerDay', value)}
          />
          <NumberControl
            id="scale-peak"
            label="Peak factor"
            value={assumptions.peakFactor}
            min={1}
            max={100}
            step={1}
            onChange={(value) => updateAssumption('peakFactor', value)}
          />
          <NumberControl
            id="scale-seconds"
            label="Seconds / day"
            value={assumptions.secondsPerDay}
            min={3600}
            max={86400}
            step={3600}
            onChange={(value) => updateAssumption('secondsPerDay', value)}
          />
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-content-tertiary">
          Daily actions = DAU × actions per user. Average RPS = daily actions ÷ seconds per day. Peak RPS = average ×
          peak factor. Capacities are illustrative planning ceilings, not guarantees.
        </p>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3" aria-live="polite">
        <Stat label="Daily actions" value={formatScaleCount(model.dailyActions)} />
        <Stat label="Average RPS" value={formatScaleCount(model.averageRps)} />
        <Stat label="Peak RPS" value={`${formatScaleCount(model.peakRps)} rps`} />
      </div>

      <div className="mt-5 rounded-xl border border-line bg-app-raised/30 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[10px] uppercase tracking-[0.14em] text-content-tertiary">First saturated component</p>
          <span className="text-[11px] text-content-secondary">{model.currentStage.label} architecture</span>
        </div>
        {saturated ? (
          <div className="mt-3">
            <p className="text-[14px] font-semibold text-danger">{saturated.name}</p>
            <p className="mt-1 text-[12px] leading-relaxed text-content-secondary">{saturated.bottleneck}</p>
            <p className="mt-2 text-[12px] leading-relaxed text-content">{saturated.mitigation}</p>
          </div>
        ) : (
          <p className="mt-3 text-[13px] font-medium text-success">
            No active component is saturated at {formatScaleCount(model.peakRps)} peak RPS.
          </p>
        )}
        <div className="mt-4 space-y-2">
          {activeComponents.map(({ component, utilization }) => (
            <div key={component.id} className="flex items-center gap-3">
              <span className="w-32 shrink-0 truncate text-[11px] text-content-tertiary">{component.name}</span>
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-app/60">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.max(2, Math.min(100, utilization * 100))}%`,
                    background: utilization > 1 ? 'rgb(var(--danger))' : 'rgb(var(--accent))',
                    transition,
                  }}
                />
              </div>
              <span className="w-12 shrink-0 text-right text-[11px] tabular-nums text-content-secondary">
                {Math.round(utilization * 100)}%
              </span>
            </div>
          ))}
        </div>
        {model.retiredComponents.length > 0 && (
          <p className="mt-3 border-t border-line/70 pt-3 text-[11px] leading-relaxed text-content-tertiary">
            Retired at this stage:{' '}
            {model.retiredComponents
              .map((component) =>
                component.supersededBy
                  ? `${component.name} → ${component.supersededBy}`
                  : component.name,
              )
              .join(' · ')}
            .
          </p>
        )}
      </div>

      <div className="mt-5 rounded-xl border border-brass/25 bg-brass/[0.05] p-4" aria-live="polite">
        <p className="text-[10px] uppercase tracking-[0.14em] text-brass">Next 10× jump</p>
        <p className="mt-2 text-[13px] leading-relaxed text-content">
          {formatScaleCount(model.evolution.currentDau)} → {formatScaleCount(model.evolution.nextDau)} DAU ·{' '}
          {formatScaleCount(model.evolution.currentPeakRps)} → {formatScaleCount(model.evolution.nextPeakRps)} peak RPS.
          Architecture: {model.evolution.currentStage} → {model.evolution.nextStage}.
        </p>
        <p className="mt-2 text-[12px] leading-relaxed text-content-secondary">{model.evolution.action}</p>
        <p className="mt-2 text-[11px] leading-relaxed text-content-tertiary">
          Next bottleneck: {model.evolution.nextBottleneck} (
          {model.evolution.nextBottleneckSaturated ? 'saturated at the next jump' : 'tightest active headroom'},{' '}
          {Math.round(model.evolution.nextBottleneckUtilization * 100)}% of ceiling).
        </p>
      </div>

      <p className="sr-only" aria-live="polite">
        {`${formatScaleCount(dau)} daily active users, peak ${formatScaleCount(model.peakRps)} requests per second. ${
          saturated ? `First saturated component: ${saturated.name}.` : 'No component saturated.'
        } Next jump to ${formatScaleCount(model.evolution.nextDau)} daily active users; next bottleneck: ${
          model.evolution.nextBottleneck
        }.`}
      </p>
      <span className="sr-only">Range spans {MIN_DAU} to {MAX_DAU} daily active users.</span>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-app-raised/40 px-3 py-2.5">
      <p className="text-[10px] uppercase tracking-[0.12em] text-content-tertiary">{label}</p>
      <p className="mt-0.5 text-[16px] font-semibold tabular-nums text-content">{value}</p>
    </div>
  );
}
