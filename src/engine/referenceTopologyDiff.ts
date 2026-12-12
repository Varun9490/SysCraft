import { getSeedResource } from "@/data/seedResources";
import { computeTopologyCost } from "@/engine/costModel";
import { createInitialEngineState, stepSimulationTick } from "@/engine/simulationCore";
import type { ObjectiveMetrics } from "@/engine/labCurveballs";
import type { ChaosState, GraphEdge, GraphNode, GraphTopology, SimTickSnapshot } from "@/types/simulation";

/**
 * Reference topology diffs for three lab objectives.
 *
 * Cost comes from the one canonical `computeTopologyCost` model and telemetry
 * comes from the same `stepSimulationTick` used by the worker. No second cost
 * formula is introduced here; availability is a deterministic derivation from
 * the seed catalog's published availability plus replication and AZ diversity.
 */

export type ReferenceObjective = "lowest_cost" | "lowest_p99" | "highest_availability";

export const REFERENCE_OBJECTIVES: ReferenceObjective[] = [
  "lowest_cost",
  "lowest_p99",
  "highest_availability",
];

export const REFERENCE_LABELS: Record<ReferenceObjective, string> = {
  lowest_cost: "Lowest Cost",
  lowest_p99: "Lowest p99",
  highest_availability: "Highest Availability",
};

export const IDLE_CHAOS: ChaosState = {
  active: false,
  kind: "none",
  capacityPenalty: 0,
  latencyPenaltyMs: 0,
  targetNodeIds: [],
  targetRegion: null,
  startedAtTick: 0,
};

export interface ReferenceDiff {
  objective: ReferenceObjective;
  candidate: ObjectiveMetrics;
  reference: ObjectiveMetrics;
  costDeltaUsd: number;
  p99DeltaMs: number;
  availabilityDeltaPct: number;
  meetsReference: boolean;
  summaryMarkdown: string;
}

function finite(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function makeNode(
  id: string,
  resourceId: string,
  index: number,
  overrides: Partial<GraphNode> = {},
): GraphNode {
  const seed = getSeedResource(resourceId);
  const defaults = seed?.defaults;
  return {
    id,
    resourceId,
    position: { x: index * 220, y: 0 },
    clientRps: 0,
    replicationFactor: defaults?.replicationFactor ?? 1,
    baseThroughputRps: defaults?.baseThroughputRps ?? 1000,
    maxConcurrency: defaults?.maxConcurrency ?? 500,
    cacheHitRate: defaults?.cacheHitRate ?? 0,
    rateLimitRps: defaults?.rateLimitRps ?? 10000,
    writeRatio: defaults?.writeRatio ?? 0.2,
    vramGbPerReplica: defaults?.vramGbPerReplica ?? 0,
    avgPromptTokens: defaults?.avgPromptTokens ?? 1024,
    avgOutputTokens: defaults?.avgOutputTokens ?? 256,
    baseP50Ms: defaults?.baseP50Ms ?? 5,
    baseP95Ms: defaults?.baseP95Ms ?? 15,
    baseP99Ms: defaults?.baseP99Ms ?? 40,
    region: defaults?.region ?? "us-east-1",
    loadBalancer: "round_robin",
    ...overrides,
  };
}

function chain(ids: string[]): GraphEdge[] {
  return ids.slice(0, -1).map((id, index) => ({
    id: `${id}->${ids[index + 1]}`,
    source: id,
    target: ids[index + 1],
    weight: 1,
    circuit: "closed" as const,
    consecutiveErrorTicks: 0,
  }));
}

function buildTopology(nodes: GraphNode[], entryId: string, entryRps = 1000): GraphTopology {
  return {
    nodes: nodes.map((node) =>
      node.id === entryId ? { ...node, clientRps: entryRps } : node,
    ),
    edges: chain(nodes.map((node) => node.id)),
  };
}

/** Deterministic, catalogue-priced reference designs for each objective. */
export function referenceTopology(objective: ReferenceObjective): GraphTopology {
  if (objective === "lowest_cost") {
    return buildTopology(
      [
        makeNode("cost-gw", "api_gateway", 0, { replicationFactor: 1, region: "us-east-1" }),
        makeNode("cost-app", "rest_service", 1, { replicationFactor: 1, region: "us-east-1" }),
        makeNode("cost-db", "postgres_db", 2, { replicationFactor: 1, region: "us-east-1" }),
      ],
      "cost-gw",
    );
  }
  if (objective === "lowest_p99") {
    return buildTopology(
      [
        makeNode("fast-edge", "cdn_edge", 0, { replicationFactor: 3, cacheHitRate: 0.94 }),
        makeNode("fast-gw", "api_gateway", 1, { replicationFactor: 2 }),
        makeNode("fast-cache", "redis_cache", 2, { replicationFactor: 3, cacheHitRate: 0.92 }),
        makeNode("fast-app", "rest_service", 3, { replicationFactor: 3 }),
        makeNode("fast-db", "postgres_db", 4, { replicationFactor: 2 }),
      ],
      "fast-edge",
    );
  }
  return buildTopology(
    [
      makeNode("ha-dns", "dns_load_balancer", 0, { replicationFactor: 3, region: "us-east-1" }),
      makeNode("ha-gw", "api_gateway", 1, { replicationFactor: 3, region: "us-west-2" }),
      makeNode("ha-cache", "redis_cache", 2, { replicationFactor: 3, region: "us-east-1" }),
      makeNode("ha-app", "rest_service", 3, { replicationFactor: 3, region: "us-west-2" }),
      makeNode("ha-db", "postgres_db", 4, { replicationFactor: 3, region: "us-east-1" }),
    ],
    "ha-dns",
  );
}

export const REFERENCE_TOPOLOGIES: Record<ReferenceObjective, GraphTopology> = {
  lowest_cost: referenceTopology("lowest_cost"),
  lowest_p99: referenceTopology("lowest_p99"),
  highest_availability: referenceTopology("highest_availability"),
};

/** Run the canonical engine long enough to reach steady state. */
export function simulateTopology(topology: GraphTopology, ticks = 120, chaos: ChaosState = IDLE_CHAOS): SimTickSnapshot[] {
  let state = createInitialEngineState();
  const samples: SimTickSnapshot[] = [];
  const bounded = Math.max(1, Math.min(600, Math.floor(ticks)));
  for (let tick = 1; tick <= bounded; tick += 1) {
    const result = stepSimulationTick(topology, chaos, state);
    state = result.nextState;
    samples.push(result.snapshot);
  }
  return samples;
}

function tailAverage(samples: readonly SimTickSnapshot[], pick: (sample: SimTickSnapshot) => number): number {
  if (samples.length === 0) return 0;
  const tail = samples.slice(Math.max(0, samples.length - 20));
  return tail.reduce((sum, sample) => sum + finite(pick(sample)), 0) / tail.length;
}

/** Steady-state availability derived from published per-tier availability. */
export function topologyAvailabilityPct(topology: GraphTopology, errorRate: number): number {
  if (topology.nodes.length === 0) return 0;
  let fleet = 1;
  for (const node of topology.nodes) {
    const seed = getSeedResource(node.resourceId);
    const base = Math.max(0, Math.min(1, finite(seed?.defaults.availability, 0.99)));
    const replicas = Math.max(1, Math.floor(finite(node.replicationFactor, 1)));
    const azFactor = seed?.defaults.multiAz ? 2 : 1;
    const unavailability = Math.max(0, 1 - base) / (replicas * azFactor);
    fleet *= Math.max(0, 1 - unavailability);
  }
  return Math.max(0, Math.min(100, fleet * 100 * (1 - Math.max(0, Math.min(1, errorRate)))));
}

/** One measurement path shared by candidate and reference topologies. */
export function measureTopology(
  topology: GraphTopology,
  options: { ticks?: number; chaos?: ChaosState; samples?: readonly SimTickSnapshot[] } = {},
): ObjectiveMetrics {
  const samples = options.samples ?? simulateTopology(topology, options.ticks ?? 120, options.chaos ?? IDLE_CHAOS);
  const last = samples[samples.length - 1];
  const p99Ms = tailAverage(samples, (sample) => sample.globalP99Ms);
  const errorRate = tailAverage(samples, (sample) => sample.globalErrorRate);
  const achievedRps = tailAverage(samples, (sample) =>
    finite(sample.entryAcceptedRps, sample.entryAcceptedRps === undefined ? finite(sample.globalRps) : 0),
  );
  const cost = computeTopologyCost(topology, { requestRps: achievedRps });
  return {
    costPerHourUsd: finite(cost.hourlyUsd),
    p99Ms,
    availabilityPct: topologyAvailabilityPct(topology, Math.max(errorRate, finite(last?.globalErrorRate))),
    errorRate,
    achievedRps,
  };
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function computeReferenceDiff(
  topology: GraphTopology,
  objective: ReferenceObjective,
  options: { ticks?: number; chaos?: ChaosState } = {},
): ReferenceDiff {
  const candidate = measureTopology(topology, options);
  const reference = measureTopology(REFERENCE_TOPOLOGIES[objective], options);
  const costDeltaUsd = round(candidate.costPerHourUsd - reference.costPerHourUsd);
  const p99DeltaMs = round(candidate.p99Ms - reference.p99Ms);
  const availabilityDeltaPct = round(candidate.availabilityPct - reference.availabilityPct);
  const meetsReference =
    objective === "lowest_cost"
      ? costDeltaUsd <= 0
      : objective === "lowest_p99"
        ? p99DeltaMs <= 0
        : availabilityDeltaPct >= 0;
  const label = REFERENCE_LABELS[objective];
  return {
    objective,
    candidate,
    reference,
    costDeltaUsd,
    p99DeltaMs,
    availabilityDeltaPct,
    meetsReference,
    summaryMarkdown: [
      `### ${label}`,
      `Your design: $${candidate.costPerHourUsd.toFixed(2)}/h · p99 ${candidate.p99Ms.toFixed(0)}ms · availability ${candidate.availabilityPct.toFixed(3)}%.`,
      `Reference: $${reference.costPerHourUsd.toFixed(2)}/h · p99 ${reference.p99Ms.toFixed(0)}ms · availability ${reference.availabilityPct.toFixed(3)}%.`,
      meetsReference
        ? `You match or beat the reference on ${label.toLowerCase()}.`
        : `Reference wins on ${label.toLowerCase()}: ${objective === "lowest_cost" ? `$${costDeltaUsd.toFixed(2)}/h more` : objective === "lowest_p99" ? `${p99DeltaMs.toFixed(0)}ms slower` : `${Math.abs(availabilityDeltaPct).toFixed(3)}% less available`}.`,
    ].join("\n"),
  };
}
