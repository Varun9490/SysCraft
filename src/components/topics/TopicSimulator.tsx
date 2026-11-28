'use client';

import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { FlaskConical, RotateCcw } from '@/components/ui/icons';
import type { Topic, TopicParam } from '@/data/topics';
import { clampExperimentParams, TOPIC_EXPERIMENTS, type TopicExperiment } from '@/data/topicExperiments';
import {
  compareFanout,
  formatFanoutCount,
  nodeColor,
  simulateCacheLab,
  simulateCdn,
  simulateConsistentHashing,
  simulateFanout,
  simulateLoadBalancing,
  simulateRateLimit,
  simulateSharding,
  type FanoutComparison,
  type FanoutStrategy,
  type LBAlgorithm,
} from './simCore';
import { useMotionPreferences } from '@/components/ui/interactive/useMotionPreferences';
import { PREDICTION_SPECS, type TopicSimKind } from './predictionSpec';
import { PredictionGate } from './PredictionGate';

type ParamState = Record<string, number | string>;

const num = (s: ParamState, id: string) => Number(s[id] ?? 0);
const str = (s: ParamState, id: string) => String(s[id] ?? '');

function defaultsFor(topic: Topic): ParamState {
  return Object.fromEntries(topic.params.map((p) => [p.id, p.default]));
}

function fanoutParamsFor(state: ParamState) {
  return {
    strategy: str(state, 'strategy') as FanoutStrategy,
    authors: num(state, 'authors'),
    followers: num(state, 'followers'),
    postsPerAuthorPerDay: num(state, 'postsPerAuthorPerDay'),
    readsPerUserPerDay: num(state, 'readsPerUserPerDay'),
    celebrityShare: num(state, 'celebrityShare'),
    celebrityMultiplier: num(state, 'celebrityMultiplier'),
    hybridThreshold: num(state, 'hybridThreshold'),
  };
}

/* ------------------------------------------------------------------ */
/* Controls                                                            */
/* ------------------------------------------------------------------ */

function Control({
  param,
  value,
  onChange,
}: {
  param: TopicParam;
  value: number | string;
  onChange: (value: number | string) => void;
}) {
  if (param.kind === 'choice') {
    return (
      <div>
        <p className="mb-2 text-[11px] uppercase tracking-[0.14em] text-content-tertiary">{param.label}</p>
        <div className="flex flex-wrap gap-1.5">
          {param.choices?.map((choice) => (
            <button
              key={choice.value}
              type="button"
              onClick={() => onChange(choice.value)}
              className={`rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-colors ${
                activeChoice(choice.value, value)
                  ? 'border-brass/60 bg-brass/15 text-content'
                  : 'border-line bg-app-raised/50 text-content-secondary hover:border-line-strong hover:text-content'
              }`}
            >
              {choice.label}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <p className="text-[11px] uppercase tracking-[0.14em] text-content-tertiary">{param.label}</p>
        <p className="text-[13px] font-semibold tabular-nums text-content">
          {typeof value === 'number' && !Number.isInteger(value) ? value.toFixed(2) : value}
          {param.unit ? <span className="ml-0.5 text-content-tertiary">{param.unit}</span> : null}
        </p>
      </div>
      <input
        type="range"
        min={param.min}
        max={param.max}
        step={param.step}
        value={Number(value)}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-line accent-brass"
        aria-label={param.label}
      />
    </div>
  );
}

function activeChoice(choiceValue: string, current: number | string): boolean {
  return String(current) === String(choiceValue);
}

function Metric({ label, value, tone = 'default' }: { label: string; value: string; tone?: 'default' | 'good' | 'warn' }) {
  const toneClass = tone === 'good' ? 'text-success' : tone === 'warn' ? 'text-danger' : 'text-content';
  return (
    <div className="rounded-xl border border-line bg-app-raised/40 px-3 py-2.5">
      <p className="text-[10px] uppercase tracking-[0.14em] text-content-tertiary">{label}</p>
      <p className={`mt-0.5 text-lg font-semibold tabular-nums ${toneClass}`}>{value}</p>
    </div>
  );
}

function paramsDisplayFor(topic: Topic, state: ParamState): string {
  return topic.params
    .map((param) => {
      const raw = state[param.id];
      let text: string;
      if (param.kind === 'choice') {
        text = param.choices?.find((c) => c.value === raw)?.label ?? String(raw);
      } else {
        text = `${typeof raw === 'number' && !Number.isInteger(raw) ? raw.toFixed(2) : raw}${param.unit ? ` ${param.unit}` : ''}`;
      }
      return `${param.label}: ${text}`;
    })
    .join(' · ');
}

/* ------------------------------------------------------------------ */
/* Visuals                                                            */
/* ------------------------------------------------------------------ */

function HashRingView({ result }: { result: ReturnType<typeof simulateConsistentHashing> }) {
  const cx = 170;
  const cy = 170;
  const r = 124;
  const polar = (angle: number, radius: number) => {
    const theta = angle * Math.PI * 2 - Math.PI / 2;
    return [cx + radius * Math.cos(theta), cy + radius * Math.sin(theta)] as const;
  };
  const nodeAngles = result.counts.map((_, i) => {
    const angles = result.vnodes.filter((v) => v.node === i).map((v) => v.angle);
    if (!angles.length) return 0;
    return angles.reduce((a, b) => a + b, 0) / angles.length;
  });

  return (
    <svg viewBox="0 0 340 340" className="h-full w-full">
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgb(var(--line-strong))" strokeWidth={1} />
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgb(var(--accent) / 0.22)" strokeWidth={6} />
      {result.vnodes.map((v, i) => {
        const [x, y] = polar(v.angle, r);
        return <circle key={i} cx={x} cy={y} r={3.4} fill={nodeColor(v.node)} />;
      })}
      {result.keys.map((k, i) => {
        const [x, y] = polar(k.angle, r - 22);
        return (
          <motion.circle
            key={i}
            cx={x}
            cy={y}
            r={2.6}
            fill={nodeColor(k.node)}
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.9 }}
            transition={{ delay: (i % 24) * 0.02, duration: 0.3 }}
          />
        );
      })}
      {nodeAngles.map((angle, i) => {
        const [x, y] = polar(angle, r + 20);
        return (
          <text
            key={i}
            x={x}
            y={y}
            fill={nodeColor(i)}
            fontSize="11"
            fontFamily="ui-monospace, monospace"
            textAnchor="middle"
            dominantBaseline="middle"
          >
            {result.counts[i]}
          </text>
        );
      })}
    </svg>
  );
}

function LBView({ result }: { result: ReturnType<typeof simulateLoadBalancing> }) {
  const max = Math.max(...result.served, 1);
  const barW = 34;
  const gap = 14;
  const width = result.served.length * (barW + gap);
  return (
    <svg viewBox={`0 0 ${Math.max(width, 260)} 260`} className="h-full w-full">
      <line x1={0} y1={210} x2="100%" y2={210} stroke="rgb(var(--line-strong))" strokeWidth={1} />
      {result.served.map((value, i) => {
        const h = (value / max) * 180;
        const x = i * (barW + gap) + gap / 2;
        return (
          <g key={i}>
            <motion.rect
              x={x}
              y={210 - 180}
              width={barW}
              height={180}
              rx={4}
              fill={nodeColor(i)}
              fillOpacity={0.85}
              initial={false}
              style={{ transformOrigin: '50% 100%', transformBox: 'fill-box' }}
              animate={{ scaleY: Math.max(0.02, h / 180) }}
              transition={{ type: 'spring', stiffness: 160, damping: 22 }}
            />
            <text x={x + barW / 2} y={230} fill="rgb(var(--content-tertiary))" fontSize="10" textAnchor="middle" fontFamily="ui-monospace, monospace">
              {i + 1}
            </text>
            <text x={x + barW / 2} y={246} fill="rgb(var(--content-secondary))" fontSize="10" textAnchor="middle" fontFamily="ui-monospace, monospace">
              {value}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function CacheView({ result }: { result: ReturnType<typeof simulateCacheLab> }) {
  const pct = Math.round(result.hitRatio * 100);
  const circumference = 2 * Math.PI * 54;
  const points = result.series.length
    ? result.series.map((v, i) => `${(i / Math.max(1, result.series.length - 1)) * 300},${120 - v * 100}`).join(' ')
    : '';
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 sm:flex-row">
      <svg viewBox="0 0 140 140" className="h-40 w-40 shrink-0">
        <circle cx="70" cy="70" r="54" fill="none" stroke="rgb(var(--line-strong))" strokeWidth={12} />
        <motion.circle
          cx="70"
          cy="70"
          r="54"
          fill="none"
          stroke="rgb(var(--accent))"
          strokeWidth={12}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={false}
          animate={{ strokeDashoffset: circumference * (1 - result.hitRatio) }}
          transition={{ type: 'spring', stiffness: 120, damping: 20 }}
          transform="rotate(-90 70 70)"
        />
        <text x="70" y="66" fill="rgb(var(--content))" fontSize="26" fontWeight="600" textAnchor="middle" fontFamily="var(--font-outfit), sans-serif">
          {pct}%
        </text>
        <text x="70" y="86" fill="rgb(var(--content-tertiary))" fontSize="10" textAnchor="middle" fontFamily="ui-monospace, monospace">
          HIT RATE
        </text>
      </svg>
      <svg viewBox="0 0 300 140" className="h-36 w-full min-w-0 flex-1">
        <line x1="0" y1="120" x2="300" y2="120" stroke="rgb(var(--line))" strokeWidth={1} />
        <polyline points={points} fill="none" stroke="rgb(var(--accent))" strokeWidth={2} />
        <text x="4" y="16" fill="rgb(var(--content-tertiary))" fontSize="10" fontFamily="ui-monospace, monospace">
          hit rate over time
        </text>
      </svg>
    </div>
  );
}

function RateLimitView({ result }: { result: ReturnType<typeof simulateRateLimit> }) {
  const maxTokens = Math.max(...result.series.map((s) => s.tokens), 1);
  const points = result.series
    .map((s, i) => `${(i / Math.max(1, result.series.length - 1)) * 300},${120 - (s.tokens / maxTokens) * 100}`)
    .join(' ');
  const total = result.allowed + result.rejected || 1;
  const allowedPct = (result.allowed / total) * 100;
  return (
    <div className="flex h-full flex-col gap-5 py-2">
      <svg viewBox="0 0 300 140" className="w-full">
        <line x1="0" y1="120" x2="300" y2="120" stroke="rgb(var(--line))" strokeWidth={1} />
        <polyline points={points} fill="none" stroke="rgb(var(--accent))" strokeWidth={2} />
        <text x="4" y="16" fill="rgb(var(--content-tertiary))" fontSize="10" fontFamily="ui-monospace, monospace">
          bucket level over time
        </text>
      </svg>
      <div className="flex h-4 w-full overflow-hidden rounded-full">
        <motion.div className="h-full w-full origin-left bg-success" initial={false} animate={{ scaleX: Math.min(1, Math.max(0, allowedPct / 100)) }} transition={{ type: 'spring', stiffness: 140, damping: 22 }} />
        <div className="h-full flex-1 bg-danger/70" />
      </div>
      <div className="flex justify-between text-[11px] font-medium">
        <span className="text-success">admitted {result.allowed}</span>
        <span className="text-danger">shed {result.rejected}</span>
      </div>
    </div>
  );
}

function ShardView({ result }: { result: ReturnType<typeof simulateSharding> }) {
  const max = Math.max(...result.counts, 1);
  return (
    <div className="flex h-full flex-col justify-center gap-3">
      {result.counts.map((value, i) => {
        const hot = i === result.hotIndex;
        return (
          <div key={i} className="flex items-center gap-3">
            <span className="w-14 shrink-0 text-[11px] font-medium text-content-tertiary">shard {i + 1}</span>
            <div className="h-5 flex-1 overflow-hidden rounded-md border border-line bg-app-raised/40">
              <motion.div
                className="h-full w-full origin-left rounded-md"
                style={{ background: hot ? 'rgb(var(--danger))' : nodeColor(i) }}
                initial={false}
                animate={{ scaleX: Math.min(1, Math.max(0, value / Math.max(1e-6, max))) }}
                transition={{ type: 'spring', stiffness: 150, damping: 22 }}
              />
            </div>
            <span className="w-10 shrink-0 text-right text-[11px] tabular-nums text-content-secondary">{value}</span>
          </div>
        );
      })}
    </div>
  );
}

function CdnView({ result, edges }: { result: ReturnType<typeof simulateCdn>; edges: number }) {
  const max = Math.max(result.origin, result.edge, 1);
  const bar = (value: number, label: string, color: string) => (
    <div className="flex items-center gap-3">
      <span className="w-16 shrink-0 text-[11px] text-content-tertiary">{label}</span>
      <div className="h-5 flex-1 overflow-hidden rounded-md border border-line bg-app-raised/40">
        <motion.div className="h-full w-full origin-left rounded-md" style={{ background: color }} initial={false} animate={{ scaleX: Math.min(1, Math.max(0, value / Math.max(1e-6, max))) }} transition={{ type: 'spring', stiffness: 150, damping: 22 }} />
      </div>
      <span className="w-14 shrink-0 text-right text-[11px] tabular-nums text-content-secondary">{Math.round(value)}ms</span>
    </div>
  );
  return (
    <div className="flex h-full flex-col justify-center gap-5">
      <div className="flex items-baseline gap-3">
        <span className="text-4xl font-semibold tabular-nums text-brass">{Math.round(result.effective)}ms</span>
        <span className="text-[12px] text-content-tertiary">blended latency</span>
      </div>
      <div className="space-y-3">
        {bar(result.edge, 'Edge hit', 'rgb(var(--accent))')}
        {bar(result.origin, 'Origin miss', 'rgb(var(--info))')}
      </div>
      <div className="flex gap-3">
        {Array.from({ length: Math.max(edges, 1) }).map((_, i) => (
          <span key={i} className="flex items-center gap-1.5 text-[11px] text-content-secondary">
            <span className="h-2 w-2 rounded-full bg-brass" /> edge {i + 1}
          </span>
        ))}
      </div>
    </div>
  );
}

const FANOUT_COLORS: Record<FanoutStrategy, string> = {
  write: 'rgb(var(--accent))',
  read: 'rgb(var(--info))',
  hybrid: 'rgb(var(--success))',
};

function FanoutView({ comparison, strategy }: { comparison: FanoutComparison; strategy: FanoutStrategy }) {
  const { reducedMotion } = useMotionPreferences();
  const transition = reducedMotion ? undefined : 'width 220ms ease-out, background-color 220ms ease-out';
  const order: FanoutStrategy[] = ['write', 'read', 'hybrid'];
  const maxWrites = Math.max(1, ...order.map((s) => comparison.byStrategy[s].writesPerPost));
  const maxFanIn = Math.max(1, ...order.map((s) => comparison.byStrategy[s].readFanIn));
  const maxLatency = Math.max(1, ...order.map((s) => comparison.byStrategy[s].readLatencyMs));
  const logWidth = (value: number, max: number) =>
    `${Math.max(3, Math.min(100, (Math.log10(1 + value) / Math.log10(1 + max)) * 100))}%`;
  const linearWidth = (value: number, max: number) => `${Math.max(3, Math.min(100, (value / max) * 100))}%`;

  const row = (
    id: FanoutStrategy,
    label: string,
    value: number,
    max: number,
    width: (v: number, m: number) => string,
    suffix: string,
  ) => {
    const active = id === strategy;
    return (
      <div
        key={id}
        className={`flex items-center gap-3 rounded-lg px-2 py-1.5 ${active ? 'bg-brass/10' : ''}`}
      >
        <span className={`w-16 shrink-0 text-[11px] font-semibold ${active ? 'text-brass' : 'text-content-tertiary'}`}>
          {label}
        </span>
        <div className="h-4 flex-1 overflow-hidden rounded-full border border-line bg-app/60">
          <div
            className="h-full rounded-full"
            style={{ width: width(value, max), background: FANOUT_COLORS[id], transition }}
          />
        </div>
        <span className="w-20 shrink-0 text-right text-[11px] tabular-nums text-content-secondary">
          {formatFanoutCount(value)}{suffix}
        </span>
      </div>
    );
  };

  return (
    <div
      className="flex h-full flex-col justify-center gap-4"
      role="img"
      aria-label="Comparison of write, read, and hybrid fan-out strategies"
    >
      <p className="text-[11px] uppercase tracking-[0.14em] text-content-tertiary">Same workload · three strategies</p>
      <div className="space-y-1">
        <p className="text-[10px] uppercase tracking-[0.12em] text-content-tertiary">Inbox writes per post</p>
        {order.map((id) => row(id, id === 'write' ? 'Write' : id === 'read' ? 'Read' : 'Hybrid', comparison.byStrategy[id].writesPerPost, maxWrites, logWidth, '×'))}
      </div>
      <div className="space-y-1">
        <p className="text-[10px] uppercase tracking-[0.12em] text-content-tertiary">Sources merged per read</p>
        {order.map((id) => row(id, id === 'write' ? 'Write' : id === 'read' ? 'Read' : 'Hybrid', comparison.byStrategy[id].readFanIn, maxFanIn, logWidth, ''))}
      </div>
      <div className="space-y-1">
        <p className="text-[10px] uppercase tracking-[0.12em] text-content-tertiary">Read latency</p>
        {order.map((id) => row(id, id === 'write' ? 'Write' : id === 'read' ? 'Read' : 'Hybrid', comparison.byStrategy[id].readLatencyMs, maxLatency, linearWidth, 'ms'))}
      </div>
      <p className="rounded-lg border border-line bg-app/40 px-3 py-2 text-[11px] leading-relaxed text-content-tertiary">
        Celebrities are {formatFanoutCount(comparison.hybrid.celebrityPostsShare * 100)}% of authors but{' '}
        {formatFanoutCount(comparison.hybrid.celebrityFollowerShare * 100)}% of follow edges. Hybrid reads merge{' '}
        {formatFanoutCount(comparison.hybrid.celebrityFolloweesPerReader)} celebrity sources per reader.
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

export function TopicSimulator({ topic }: { topic: Topic }) {
  const experiments = TOPIC_EXPERIMENTS[topic.slug] ?? [];
  const spec = topic.kind ? PREDICTION_SPECS[topic.kind as keyof typeof PREDICTION_SPECS] : null;
  const simKind = (topic.kind ?? null) as TopicSimKind | null;
  // Caching and fan-out topics run the predict-first gate by default; their
  // guided scenarios hide the trace until the prediction is committed.
  const guidedByDefault = topic.kind === 'cache' || topic.kind === 'fanout';
  const [scenarioMode, setScenarioMode] = useState<boolean>(guidedByDefault);
  const [activeScenarioId, setActiveScenarioId] = useState<string | null>(
    guidedByDefault && experiments[0] ? experiments[0].id : null,
  );
  const [armedExperimentId, setArmedExperimentId] = useState<string | null>(null);
  const [state, setState] = useState<ParamState>(() =>
    guidedByDefault && experiments[0]
      ? ({
          ...defaultsFor(topic),
          ...clampExperimentParams(topic, experiments[0].params),
        } as ParamState)
      : defaultsFor(topic),
  );

  const applyParams = (overrides: Record<string, number | string>) => {
    setState((s) => ({ ...s, ...clampExperimentParams(topic, overrides) }));
  };

  const changeParam = (id: string, value: number | string) => {
    setState((s) => ({ ...s, [id]: value }));
    if (scenarioMode) setScenarioMode(false);
    setArmedExperimentId(null);
  };

  const loadExperiment = (experiment: TopicExperiment) => {
    applyParams(experiment.params);
    setActiveScenarioId(null);
    setArmedExperimentId(experiment.id);
  };

  const runScenario = (experiment: TopicExperiment) => {
    applyParams(experiment.params);
    setActiveScenarioId(experiment.id);
    setArmedExperimentId(null);
    setScenarioMode(true);
  };

  const reset = () => {
    setState(defaultsFor(topic));
    setScenarioMode(guidedByDefault);
    setActiveScenarioId(guidedByDefault && experiments[0] ? experiments[0].id : null);
    setArmedExperimentId(null);
  };

  const fanoutComparison = useMemo(
    () => (topic.kind === 'fanout' ? compareFanout(fanoutParamsFor(state)) : null),
    [topic.kind, state],
  );

  const sim = useMemo(() => {
    if (!topic.kind) return null;
    switch (topic.kind) {
      case 'consistent-hashing':
        return { kind: topic.kind, data: simulateConsistentHashing(num(state, 'nodes'), num(state, 'keys'), num(state, 'replicas')) };
      case 'load-balancing':
        return { kind: topic.kind, data: simulateLoadBalancing(num(state, 'servers'), num(state, 'rps'), str(state, 'algorithm') as LBAlgorithm) };
      case 'cache':
        return {
          kind: topic.kind,
          data: simulateCacheLab(num(state, 'cacheSize'), num(state, 'keySpace'), num(state, 'skew'), num(state, 'requests'), num(state, 'ttlFlushEvery')),
        };
      case 'rate-limit':
        return { kind: topic.kind, data: simulateRateLimit(num(state, 'rate'), num(state, 'burst'), num(state, 'requestRps'), num(state, 'seconds')) };
      case 'sharding':
        return { kind: topic.kind, data: simulateSharding(num(state, 'shards'), num(state, 'keys'), str(state, 'strategy') as 'hash' | 'range', num(state, 'skew')) };
      case 'cdn':
        return { kind: topic.kind, data: simulateCdn(num(state, 'edges'), num(state, 'hitRatio') / 100, num(state, 'originLatency'), num(state, 'edgeLatency')) };
      case 'fanout':
        return {
          kind: topic.kind,
          data: fanoutComparison
            ? fanoutComparison.byStrategy[str(state, 'strategy') as FanoutStrategy]
            : simulateFanout(fanoutParamsFor(state)),
        };
    }
  }, [topic.kind, state, fanoutComparison]);

  const activeScenario = scenarioMode && activeScenarioId ? experiments.find((e) => e.id === activeScenarioId) ?? null : null;
  const armedExperiment = armedExperimentId ? experiments.find((e) => e.id === armedExperimentId) ?? null : null;

  const gateExperiment = activeScenario ?? armedExperiment;
  const gateOpen = Boolean(simKind && spec && gateExperiment);

  const metrics = useMemo(() => {
    if (!sim) return [];
    switch (sim.kind) {
      case 'consistent-hashing': {
        const d = sim.data;
        return [
          { label: 'Max shard / avg', value: `${Math.round(d.max)} vs ${d.avg.toFixed(1)}` },
          { label: 'Imbalance', value: `${Math.round(d.imbalance)}%`, tone: d.imbalance > 40 ? ('warn' as const) : ('good' as const) },
          { label: 'Virtual nodes', value: `${d.vnodes.length}` },
        ];
      }
      case 'load-balancing': {
        const d = sim.data;
        return [
          { label: 'Peak server / avg', value: `${d.max} vs ${Math.round(d.avg)}` },
          { label: 'Skew', value: `${Math.round(d.skew)}%`, tone: d.skew > 30 ? ('warn' as const) : ('good' as const) },
          { label: 'Backends', value: `${d.served.length}` },
        ];
      }
      case 'cache': {
        const d = sim.data;
        return [
          { label: 'Hit rate', value: `${Math.round(d.hitRatio * 100)}%`, tone: d.hitRatio > 0.7 ? ('good' as const) : ('warn' as const) },
          { label: 'Hits / misses', value: `${d.hits} / ${d.misses}` },
          { label: 'Evictions', value: `${d.evictions}` },
        ];
      }
      case 'rate-limit': {
        const d = sim.data;
        return [
          { label: 'Admitted', value: `${d.allowed}`, tone: 'good' as const },
          { label: 'Shed', value: `${d.rejected}`, tone: d.rejectRate > 0.2 ? ('warn' as const) : ('default' as const) },
          { label: 'Shed rate', value: `${Math.round(d.rejectRate * 100)}%` },
        ];
      }
      case 'sharding': {
        const d = sim.data;
        return [
          { label: 'Hottest shard', value: `${d.max} keys` },
          { label: 'Coldest shard', value: `${d.min} keys` },
          { label: 'Imbalance', value: `${Math.round(d.imbalance)}%`, tone: d.imbalance > 50 ? ('warn' as const) : ('good' as const) },
        ];
      }
      case 'cdn': {
        const d = sim.data;
        return [
          { label: 'Offloaded from origin', value: `${Math.round(d.offload)}%`, tone: 'good' as const },
          { label: 'Blended latency', value: `${Math.round(d.effective)}ms` },
          { label: 'Origin miss latency', value: `${Math.round(d.origin)}ms` },
        ];
      }
      case 'fanout': {
        const d = sim.data;
        return [
          {
            label: 'Inbox writes / post',
            value: `${formatFanoutCount(d.writesPerPost)}×`,
            tone: d.writesPerPost > 10_000 ? ('warn' as const) : ('good' as const),
          },
          { label: 'Sources merged / read', value: formatFanoutCount(d.readFanIn) },
          {
            label: 'Read latency',
            value: `${Math.round(d.readLatencyMs)}ms`,
            tone: d.readLatencyMs > 200 ? ('warn' as const) : ('good' as const),
          },
        ];
      }
    }
  }, [sim]);

  if (!sim || !simKind || !spec) {
    return null;
  }

  const visual = (
    <>
      {sim.kind === 'consistent-hashing' && <HashRingView result={sim.data} />}
      {sim.kind === 'load-balancing' && <LBView result={sim.data} />}
      {sim.kind === 'cache' && <CacheView result={sim.data} />}
      {sim.kind === 'rate-limit' && <RateLimitView result={sim.data} />}
      {sim.kind === 'sharding' && <ShardView result={sim.data} />}
      {sim.kind === 'cdn' && <CdnView result={sim.data} edges={num(state, 'edges')} />}
      {sim.kind === 'fanout' && fanoutComparison && (
        <FanoutView comparison={fanoutComparison} strategy={str(state, 'strategy') as FanoutStrategy} />
      )}
    </>
  );

  return (
    <div className="rounded-2xl border border-line bg-app/50 p-4 shadow-card sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[11px] uppercase tracking-[0.18em] text-content-tertiary">Live sandbox</p>
        <div className="flex items-center gap-2">
          {guidedByDefault && (
            <div className="flex overflow-hidden rounded-lg border border-line">
              <button
                type="button"
                onClick={() => setScenarioMode(true)}
                className={`px-3 py-1.5 text-[11px] font-medium transition-colors ${
                  scenarioMode ? 'bg-brass/15 text-content' : 'bg-app-raised/40 text-content-tertiary hover:text-content'
                }`}
              >
                Scenarios
              </button>
              <button
                type="button"
                onClick={() => setScenarioMode(false)}
                className={`px-3 py-1.5 text-[11px] font-medium transition-colors ${
                  !scenarioMode ? 'bg-brass/15 text-content' : 'bg-app-raised/40 text-content-tertiary hover:text-content'
                }`}
              >
                Free tune
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={reset}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-app-raised/50 px-2.5 py-1.5 text-[11px] font-medium text-content-secondary transition-colors hover:border-line-strong hover:text-content"
          >
            <RotateCcw size={12} /> Reset
          </button>
        </div>
      </div>

      {scenarioMode && guidedByDefault && (
        <div className="mb-4 flex flex-wrap gap-1.5">
          {experiments.map((experiment) => {
            const letterLabel = experiment.title.split(' ').slice(0, 2).join(' ');
            const active = activeScenarioId === experiment.id;
            return (
              <button
                key={experiment.id}
                type="button"
                onClick={() => runScenario(experiment)}
                className={`rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-colors ${
                  active
                    ? 'border-brass/60 bg-brass/15 text-content'
                    : 'border-line bg-app-raised/50 text-content-secondary hover:border-line-strong hover:text-content'
                }`}
              >
                {letterLabel}
              </button>
            );
          })}
        </div>
      )}

      {gateOpen && (
        <div className="mb-5">
          <PredictionGate
            surfaceId={`topic:${topic.slug}`}
            questionId={gateExperiment!.id}
            scenarioTitle={gateExperiment!.title}
            situation={gateExperiment!.situation}
            watchFor={gateExperiment!.watchFor}
            spec={spec}
            kind={simKind}
            data={sim.data}
            paramsDisplay={paramsDisplayFor(topic, state)}
          />
        </div>
      )}

      {/* Scenario mode hides the trace until the prediction is committed —
          the point of the gate is that you estimate before seeing. Applies to
          both caching and fan-out scenarios. */}
      {(!gateOpen || (sim.kind !== 'cache' && sim.kind !== 'fanout') || !activeScenario) && (
        <div className="grid gap-6 lg:grid-cols-5">
          <div className="flex min-h-[300px] items-center justify-center rounded-xl border border-line bg-app-raised/30 p-3 lg:col-span-3">
            {visual}
          </div>

          <div className="space-y-5 lg:col-span-2">
            <div className="grid grid-cols-3 gap-2">
              {metrics.map((m) => (
                <Metric key={m.label} label={m.label} value={m.value} tone={m.tone} />
              ))}
            </div>
            {!gateOpen || !activeScenario ? (
              <div className="space-y-4">
                {topic.params.map((param) => (
                  <Control
                    key={param.id}
                    param={param}
                    value={state[param.id]}
                    onChange={(v) => changeParam(param.id, v)}
                  />
                ))}
              </div>
            ) : (
              <p className="rounded-xl border border-line bg-app/40 px-3 py-2.5 text-[12px] leading-relaxed text-content-tertiary">
                Scenario lock: switch to Free tune to pull the knobs manually.
              </p>
            )}
          </div>
        </div>
      )}

      {experiments.length > 0 && !(scenarioMode && guidedByDefault) && (
        <div className="mt-6 border-t border-line/70 pt-5">
          <p className="flex items-center gap-2 text-[11px] uppercase tracking-[0.16em] text-content-tertiary">
            <FlaskConical size={13} className="text-brass" /> Guided experiments
          </p>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {experiments.map((experiment) => {
              const armed = armedExperimentId === experiment.id;
              return (
                <div key={experiment.id} className="rounded-xl border border-line bg-app/40 p-4">
                  <p className="text-[13px] font-medium text-content">{experiment.title}</p>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-content-secondary">{experiment.situation}</p>
                  <p className="mt-2 text-[12px] leading-relaxed text-content-tertiary">Watch for: {experiment.watchFor}</p>
                  <button
                    type="button"
                    onClick={() => loadExperiment(experiment)}
                    className={`mt-3 rounded-full px-4 py-2 text-[12px] font-semibold transition-colors ${
                      armed
                        ? 'border border-brass/50 bg-brass/15 text-brass'
                        : 'bg-brass/90 text-ink hover:bg-brass'
                    }`}
                  >
                    {armed ? 'Armed — predict above' : 'Run experiment'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
