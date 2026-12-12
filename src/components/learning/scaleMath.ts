/**
 * Pure log-scale traffic math behind ScaleScrubber. No DOM, no timers.
 *
 * Assumptions are explicit and editable in the UI; the capacities below are
 * illustrative planning ceilings, not hardware guarantees. Components have an
 * explicit lifetime: each is introduced at a DAU tier and retired when a later
 * tier replaces it. "First saturated component" and the next bottleneck scan
 * only the architecture active at the load being evaluated, so superseded
 * components can never masquerade as the current bottleneck.
 *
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
  /** DAU at which this component first appears (inclusive). */
  introducedAtDau: number;
  /** DAU at which a later component replaces it (exclusive); null = still active. */
  retiredAtDau: number | null;
  /** What took over when this component retired; empty while still active. */
  supersededBy: string;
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
  /** Component ids this stage retires as it replaces them. */
  retires: string[];
}

export interface ScaleEvolution {
  currentDau: number;
  nextDau: number;
  currentPeakRps: number;
  nextPeakRps: number;
  currentStage: string;
  nextStage: string;
  action: string;
  /** The component that constrains the next jump — saturated or tightest active headroom. */
  nextBottleneck: string;
  nextBottleneckSaturated: boolean;
  nextBottleneckUtilization: number;
}

export interface ScaleResult {
  dau: number;
  sliderValue: number;
  assumptions: ScaleAssumptions;
  dailyActions: number;
  averageRps: number;
  peakRps: number;
  components: ComponentLoad[];
  retiredComponents: ScaleComponent[];
  firstSaturated: ScaleComponent | null;
  currentStage: ScaleStage;
  evolution: ScaleEvolution;
}

export const DEFAULT_SCALE_ASSUMPTIONS: ScaleAssumptions = {
  actionsPerDauPerDay: 120,
  peakFactor: 10,
  secondsPerDay: 86_400,
};

/**
 * Ordered by capacity ascending so the first saturated component is the
 * tightest one. Lifetimes overlap where a component genuinely persists (the
 * CDN, for example), and every superseded component has a retirement tier.
 */
export const SCALE_COMPONENTS: ScaleComponent[] = [
  {
    id: "app",
    name: "Single app server",
    introducedAtDau: 100,
    retiredAtDau: 1_000,
    supersededBy: "Small app fleet",
    capacityRps: 200,
    bottleneck: "One process runs out of threads and one connection pool queues every request.",
    mitigation: "Put a load balancer in front and add stateless app replicas; move sessions to Redis.",
  },
  {
    id: "db",
    name: "Single DB primary",
    introducedAtDau: 100,
    retiredAtDau: 1_000,
    supersededBy: "Read replicas",
    capacityRps: 1_000,
    bottleneck: "The only writer is one database primary; index scans and lock waits pile up.",
    mitigation: "Add read replicas and cache the hot read paths before the primary.",
  },
  {
    id: "replicas",
    name: "Read replicas",
    introducedAtDau: 1_000,
    retiredAtDau: 10_000,
    supersededBy: "Managed DB cluster",
    capacityRps: 1_000,
    bottleneck: "Replica lag grows and every read still lands on a small fixed pool of replicas.",
    mitigation: "Add a cache tier and replace the fixed replica pool with a managed database cluster.",
  },
  {
    id: "small-fleet",
    name: "Small app fleet",
    introducedAtDau: 1_000,
    retiredAtDau: 10_000,
    supersededBy: "Balanced app fleet",
    capacityRps: 2_000,
    bottleneck: "A handful of stateless instances still share one upstream connection pool.",
    mitigation: "Put an autoscaling load balancer in front and externalise sessions to Redis.",
  },
  {
    id: "cache",
    name: "Cache tier",
    introducedAtDau: 1_000,
    retiredAtDau: 10_000,
    supersededBy: "Managed DB cluster",
    capacityRps: 5_000,
    bottleneck: "Misses fall through to the database and a cold restart triggers a thundering herd.",
    mitigation: "Warm the cache, add nodes, and use jittered TTLs with single-flight fills.",
  },
  {
    id: "db-cluster",
    name: "Managed DB cluster",
    introducedAtDau: 10_000,
    retiredAtDau: 100_000,
    supersededBy: "Sharded database",
    capacityRps: 10_000,
    bottleneck: "One managed cluster still has a single write leader and a finite connection ceiling.",
    mitigation: "Shard writes by a high-cardinality key and split hot paths into independent services.",
  },
  {
    id: "fleet",
    name: "Balanced app fleet",
    introducedAtDau: 10_000,
    retiredAtDau: 1_000_000,
    supersededBy: "Regional services and cell fabric",
    capacityRps: 50_000,
    bottleneck: "The shared fleet's cross-service calls and global state become the ceiling.",
    mitigation: "Move to regional services, a message bus, and a sharded data path.",
  },
  {
    id: "shards",
    name: "Sharded database",
    introducedAtDau: 100_000,
    retiredAtDau: 10_000_000,
    supersededBy: "Cell fabric",
    capacityRps: 100_000,
    bottleneck: "Cross-shard coordination and a single region's bandwidth become the ceiling.",
    mitigation: "Add regional read models, a message bus, and CDN offload for cacheable reads.",
  },
  {
    id: "bus",
    name: "Message bus",
    introducedAtDau: 1_000_000,
    retiredAtDau: 10_000_000,
    supersededBy: "Cell fabric",
    capacityRps: 200_000,
    bottleneck: "One topic partition set cannot keep up with producers; consumer lag grows without bound.",
    mitigation: "Partition topics further, add consumer groups, and bound every queue.",
  },
  {
    id: "edge",
    name: "CDN / edge",
    introducedAtDau: 1_000_000,
    retiredAtDau: null,
    supersededBy: "",
    capacityRps: 500_000,
    bottleneck: "Origin fetches and dynamic per-user responses still cross an ocean.",
    mitigation: "Push cacheable reads and compute to the edge; keep origin calls rare.",
  },
  {
    id: "cells",
    name: "Cell fabric",
    introducedAtDau: 10_000_000,
    retiredAtDau: null,
    supersededBy: "",
    capacityRps: 1_000_000,
    bottleneck: "A single global cell's coordination and cost dominate before any component saturates.",
    mitigation: "Add independent cells with local ownership and automate placement and failover.",
  },
];

export const SCALE_STAGES: ScaleStage[] = [
  { id: "single", label: "Single box", minDau: 100, summary: "One app server and one database.", retires: [] },
  {
    id: "replicas",
    label: "Cache + replicas",
    minDau: 1_000,
    summary: "Read replicas and a cache tier replace the single box.",
    retires: ["app", "db"],
  },
  {
    id: "fleet",
    label: "Service fleet",
    minDau: 10_000,
    summary: "An autoscaled stateless fleet replaces the small fleet and fixed cache tier.",
    retires: ["replicas", "small-fleet", "cache"],
  },
  {
    id: "sharded",
    label: "Sharded core",
    minDau: 100_000,
    summary: "A sharded database replaces the single managed cluster; a queue absorbs writes.",
    retires: ["db-cluster"],
  },
  {
    id: "multiregion",
    label: "Multi-region",
    minDau: 1_000_000,
    summary: "Regional services, a message bus, and CDN offload replace the shared fleet.",
    retires: ["fleet"],
  },
  {
    id: "cells",
    label: "Cell-based global",
    minDau: 10_000_000,
    summary: "Independent cells replace the shared shards and bus; no cross-cell writes.",
    retires: ["shards", "bus"],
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

/** A component is active inside its lifetime: introduced inclusively, retired exclusively. */
export function isComponentActive(component: ScaleComponent, dau: number): boolean {
  const v = clamp(finite(dau, MIN_DAU), MIN_DAU, MAX_DAU);
  return component.introducedAtDau <= v && (component.retiredAtDau === null || v < component.retiredAtDau);
}

export function activeComponentsAt(dau: number): ScaleComponent[] {
  return SCALE_COMPONENTS.filter((component) => isComponentActive(component, dau));
}

/** First saturated component, scanning only the active architecture at this DAU. */
export function firstSaturatedAt(peakRps: number, dau: number): ScaleComponent | null {
  const safeRps = clamp(peakRps, 0, MAX);
  for (const component of SCALE_COMPONENTS) {
    if (!isComponentActive(component, dau)) continue;
    if (safeRps > component.capacityRps) return component;
  }
  return null;
}

/** Lowest-capacity active component; honest "tightest headroom" when nothing is saturated. */
export function tightestActiveAt(dau: number): ScaleComponent | null {
  const active = activeComponentsAt(dau);
  return active.length > 0 ? active[0] : null;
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
    const active = isComponentActive(component, p.dau);
    const utilization = clamp(peakRps / component.capacityRps, 0, MAX);
    return { component, active, utilization, saturated: active && utilization > 1 };
  });
  const retiredComponents = SCALE_COMPONENTS.filter(
    (component) => component.retiredAtDau !== null && component.retiredAtDau <= p.dau,
  );
  const saturated = firstSaturatedAt(peakRps, p.dau);
  const currentStage = stageForDau(p.dau);

  const nextDau = clamp(Math.round(mul(p.dau, 10)), MIN_DAU, MAX_DAU);
  const nextPeakRps = peakRpsFor(nextDau, p);
  const nextStage = stageForDau(nextDau);
  const nextSaturated = firstSaturatedAt(nextPeakRps, nextDau);
  const nextConstraint = nextSaturated ?? tightestActiveAt(nextDau);
  const crossedStage = nextStage.id !== currentStage.id;

  let action: string;
  if (nextSaturated && (!saturated || nextSaturated.id !== saturated.id)) {
    action = nextSaturated.mitigation;
  } else if (crossedStage) {
    const retiredNames = nextStage.retires
      .map((id) => SCALE_COMPONENTS.find((component) => component.id === id)?.name)
      .filter((name): name is string => Boolean(name))
      .join(", ");
    action = retiredNames
      ? `${nextStage.summary} Retires: ${retiredNames}.`
      : nextStage.summary;
  } else if (saturated) {
    action = saturated.mitigation;
  } else if (nextConstraint) {
    action = `Tightest active headroom is ${nextConstraint.name}; ${nextConstraint.mitigation}`;
  } else {
    action = "No active component constrains the next jump in this model.";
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
    retiredComponents,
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
      nextBottleneck: nextConstraint ? nextConstraint.name : "none in this model",
      nextBottleneckSaturated: Boolean(nextSaturated),
      nextBottleneckUtilization: nextConstraint
        ? clamp(nextPeakRps / nextConstraint.capacityRps, 0, MAX)
        : 0,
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
