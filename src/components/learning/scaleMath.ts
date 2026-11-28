/**
 * Pure log-scale traffic math behind ScaleScrubber. No DOM, no timers.
 *
 * Assumptions are explicit and editable in the UI; the capacities below are
 * illustrative planning ceilings, not hardware guarantees. Components are
 * introduced at increasing DAU tiers, so "first saturated component" means the
 * first component of the *active* architecture that cannot carry peak load.
 * Every function sanitises inputs so the scrubber never renders NaN, Infinity,
 * or overflow — including at the 100 DAU and 100M DAU endpoints.
 */

export const MIN_DAU = 100;
export const MAX_DAU = 100_000_000;
export const SCALE_DECADES = 6; // log10(100M) - log10(100)

export interface ScaleAssumptions {
  /** User actions (requests) per daily active user per day. */
  actionsPerDauPerDay: number;
  /** Peak-to-average multiplier applied to the daily mean. */
  peakFactor: number;
  /** Seconds in the window used to turn daily actions into RPS. */
  secondsPerDay: number;
}

export interface ScaleInput extends ScaleAssumptions {
  dau: number;
}

export interface ScaleComponent {
  id: string;
  name: string;
  /** DAU at which this component first appears in the architecture. */
  introducedAtDau: number;
  capacityRps: number;
  bottleneck: string;
  mitigation: string;
}

export interface ComponentLoad {
  component: ScaleComponent;
  active: boolean;
  utilization: number;
  saturated: boolean;
}

export interface ScaleStage {
  id: string;
  label: string;
  minDau: number;
  summary: string;
}

export interface ScaleEvolution {
  currentDau: number;
  nextDau: number;
  currentPeakRps: number;
  nextPeakRps: number;
  currentStage: string;
  nextStage: string;
  action: string;
  nextBottleneck: string;
}

export interface ScaleResult {
  dau: number;
  sliderValue: number;
  assumptions: ScaleAssumptions;
  dailyActions: number;
  averageRps: number;
  peakRps: number;
  components: ComponentLoad[];
  firstSaturated: ScaleComponent | null;
  currentStage: ScaleStage;
  evolution: ScaleEvolution;
}

export const DEFAULT_SCALE_ASSUMPTIONS: ScaleAssumptions = {
  actionsPerDauPerDay: 12,
  peakFactor: 10,
  secondsPerDay: 86_400,
};

/** Ordered by introduction tier, then by capacity within a tier. */
export const SCALE_COMPONENTS: ScaleComponent[] = [
  {
    id: "app",
    name: "Single app server",
    introducedAtDau: 100,
    capacityRps: 200,
    bottleneck: "One process runs out of threads and one connection pool queues every request.",
    mitigation: "Put a load balancer in front and add stateless app replicas; move sessions to Redis.",
  },
  {
    id: "db",
    name: "Single DB primary",
    introducedAtDau: 100,
    capacityRps: 1_000,
    bottleneck: "The only writer is one database primary; index scans and lock waits pile up.",
    mitigation: "Add read replicas and cache the hot read paths before the primary.",
  },
  {
    id: "cache",
    name: "Cache tier",
    introducedAtDau: 1_000,
    capacityRps: 10_000,
    bottleneck: "Misses fall through to the database and a cold restart triggers a thundering herd.",
    mitigation: "Warm the cache, add nodes, and use jittered TTLs with single-flight fills.",
  },
  {
    id: "fleet",
    name: "Balanced app fleet",
    introducedAtDau: 10_000,
    capacityRps: 50_000,
    bottleneck: "The fleet scales but cross-service calls and shared state hit one database.",
    mitigation: "Shard the database by a high-cardinality key and split hot paths into independent services.",
  },
  {
    id: "shards",
    name: "Sharded database",
    introducedAtDau: 100_000,
    capacityRps: 150_000,
    bottleneck: "Cross-shard coordination and a single region's bandwidth become the ceiling.",
    mitigation: "Add regional read models, a message bus, and CDN offload for cacheable reads.",
  },
  {
    id: "bus",
    name: "Message bus",
    introducedAtDau: 1_000_000,
    capacityRps: 500_000,
    bottleneck: "One topic partition set cannot keep up with producers; consumer lag grows without bound.",
    mitigation: "Partition topics further, add consumer groups, and bound every queue.",
  },
  {
    id: "edge",
    name: "CDN / edge",
    introducedAtDau: 10_000_000,
    capacityRps: 2_000_000,
    bottleneck: "Origin fetches and dynamic per-user responses still cross an ocean.",
    mitigation: "Push cacheable reads and compute to the edge; keep origin calls rare.",
  },
  {
    id: "cells",
    name: "Cell fabric",
    introducedAtDau: 50_000_000,
    capacityRps: 10_000_000,
    bottleneck: "No single component saturates in this model; coordination and cost dominate.",
    mitigation: "Add independent cells with local ownership and automate placement and failover.",
  },
];

export const SCALE_STAGES: ScaleStage[] = [
  { id: "single", label: "Single box", minDau: 100, summary: "One app server and one database." },
  {
    id: "replicas",
    label: "Cache + replicas",
    minDau: 1_000,
    summary: "Read replicas and a cache tier shield the primary.",
  },
  {
    id: "fleet",
    label: "Service fleet",
    minDau: 10_000,
    summary: "A load-balanced, stateless fleet with sessions externalised.",
  },
  {
    id: "sharded",
    label: "Sharded core",
    minDau: 100_000,
    summary: "A sharded database with a queue for write-heavy paths.",
  },
  {
    id: "multiregion",
    label: "Multi-region",
    minDau: 1_000_000,
    summary: "Regional read models, a message bus, and CDN offload.",
  },
  {
    id: "cells",
    label: "Cell-based global",
    minDau: 10_000_000,
    summary: "Independent cells with local data and no cross-cell writes.",
  },
];

const MAX = Number.MAX_SAFE_INTEGER;

function finite(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, finite(value, min)));
}

function mul(a: number, b: number): number {
  const product = finite(a, 0) * finite(b, 0);
  if (!Number.isFinite(product)) return MAX;
  return clamp(product, 0, MAX);
}

export function normalizeScaleInput(input: Partial<ScaleInput> = {}): ScaleInput {
  const d = DEFAULT_SCALE_ASSUMPTIONS;
  return {
    dau: clamp(Math.round(finite(input.dau, MIN_DAU)), MIN_DAU, MAX_DAU),
    actionsPerDauPerDay: clamp(finite(input.actionsPerDauPerDay, d.actionsPerDauPerDay), 0.01, 1_000),
    peakFactor: clamp(finite(input.peakFactor, d.peakFactor), 1, 100),
    secondsPerDay: clamp(finite(input.secondsPerDay, d.secondsPerDay), 3_600, 86_400),
  };
}

/** Slider position 0..6 maps to 100..100M DAU on a log10 scale. */
export function dauFromSlider(sliderValue: number): number {
  const t = clamp(finite(sliderValue, 0), 0, SCALE_DECADES);
  return clamp(Math.round(Math.pow(10, 2 + t)), MIN_DAU, MAX_DAU);
}

export function sliderFromDau(dau: number): number {
  const v = clamp(finite(dau, MIN_DAU), MIN_DAU, MAX_DAU);
  return clamp(Math.log10(v) - 2, 0, SCALE_DECADES);
}

export function stageForDau(dau: number): ScaleStage {
  const v = clamp(finite(dau, MIN_DAU), MIN_DAU, MAX_DAU);
  let stage = SCALE_STAGES[0];
  for (const candidate of SCALE_STAGES) {
    if (candidate.minDau <= v) stage = candidate;
  }
  return stage;
}

function firstSaturated(peakRps: number, dau: number): ScaleComponent | null {
  for (const component of SCALE_COMPONENTS) {
    if (component.introducedAtDau > dau) continue;
    if (peakRps > component.capacityRps) return component;
  }
  return null;
}

function peakRpsFor(dau: number, p: ScaleInput): number {
  const dailyActions = mul(dau, p.actionsPerDauPerDay);
  return clamp(mul(dailyActions / p.secondsPerDay, p.peakFactor), 0, MAX);
}

export function computeScaleModel(input: Partial<ScaleInput> = {}): ScaleResult {
  const p = normalizeScaleInput(input);
  const dailyActions = mul(p.dau, p.actionsPerDauPerDay);
  const averageRps = clamp(dailyActions / p.secondsPerDay, 0, MAX);
  const peakRps = clamp(mul(averageRps, p.peakFactor), 0, MAX);
  const components = SCALE_COMPONENTS.map((component) => {
    const active = component.introducedAtDau <= p.dau;
    const utilization = clamp(peakRps / component.capacityRps, 0, MAX);
    return { component, active, utilization, saturated: active && utilization > 1 };
  });
  const saturated = firstSaturated(peakRps, p.dau);
  const currentStage = stageForDau(p.dau);

  const nextDau = clamp(Math.round(mul(p.dau, 10)), MIN_DAU, MAX_DAU);
  const nextPeakRps = peakRpsFor(nextDau, p);
  const nextStage = stageForDau(nextDau);
  const nextSaturated = firstSaturated(nextPeakRps, nextDau);
  const newlySaturated =
    nextSaturated && (!saturated || nextSaturated.id !== saturated.id) ? nextSaturated : null;
  const crossedStage = nextStage.id !== currentStage.id;

  let action: string;
  if (newlySaturated) {
    action = newlySaturated.mitigation;
  } else if (crossedStage) {
    action = nextStage.summary;
  } else if (saturated) {
    action = saturated.mitigation;
  } else {
    action = "No new ceiling at the next jump — keep watching utilisation and error budget.";
  }

  return {
    dau: p.dau,
    sliderValue: sliderFromDau(p.dau),
    assumptions: {
      actionsPerDauPerDay: p.actionsPerDauPerDay,
      peakFactor: p.peakFactor,
      secondsPerDay: p.secondsPerDay,
    },
    dailyActions,
    averageRps,
    peakRps,
    components,
    firstSaturated: saturated,
    currentStage,
    evolution: {
      currentDau: p.dau,
      nextDau,
      currentPeakRps: peakRps,
      nextPeakRps,
      currentStage: currentStage.label,
      nextStage: nextStage.label,
      action,
      nextBottleneck: nextSaturated ? nextSaturated.name : "none in this model",
    },
  };
}

/** Readable compact numbers for labels and aria-valuetext. */
export function formatScaleCount(value: number): string {
  const v = finite(value, 0);
  if (!Number.isFinite(v) || v < 0) return "0";
  if (v < 10) return v.toFixed(v < 1 && v > 0 ? 1 : 0);
  if (v < 1_000) return Math.round(v).toLocaleString("en-US");
  if (v < 1_000_000) return `${(v / 1_000).toFixed(v < 10_000 ? 1 : 0)}K`;
  if (v < 1_000_000_000) return `${(v / 1_000_000).toFixed(v < 10_000_000 ? 1 : 0)}M`;
  return `${(v / 1_000_000_000).toFixed(v < 10_000_000_000 ? 1 : 0)}B`;
}
