import { describe, expect, it } from "vitest";
import {
  aggregateLlmEconomics,
  aggregateNodeLlmEconomics,
  canvasTopologySignature,
  computeEgress,
  computeLlmEconomics,
  computeNodeLlmEconomics,
  computeTokenCost,
  computeTopologyCost,
  computeTopologyLlmEconomics,
  computeTriGauge,
  EGRESS_ESTIMATED_NOTE,
  EGRESS_NO_DATA_NOTE,
  egressNote,
  finite,
  isLlmResource,
  MAX_COST_USD,
  MAX_KV_BYTES,
  MAX_TOKENS,
  monthlyFromHourly,
  nodeHourlyCostUsd,
  resolveUnitCostUsd,
  TOPOLOGY_SIGNATURE_OVERRIDE_KEYS,
  usdPerMillionRequests,
} from "../costModel";
import {
  resolveResourceHourlyCostUsd,
  UNKNOWN_RESOURCE_COST_PER_HOUR_USD,
} from "../resourceDefaults";
import type { GraphNode, GraphTopology, NodeTelemetry } from "@/types/simulation";

function node(partial: Partial<GraphNode> & Pick<GraphNode, "id">): GraphNode {
  return {
    id: partial.id,
    resourceId: partial.resourceId ?? "rest_service",
    position: partial.position ?? { x: 0, y: 0 },
    clientRps: partial.clientRps ?? 0,
    replicationFactor: partial.replicationFactor ?? 1,
    baseThroughputRps: partial.baseThroughputRps ?? 1000,
    maxConcurrency: partial.maxConcurrency ?? 100,
    cacheHitRate: partial.cacheHitRate ?? 0,
    rateLimitRps: partial.rateLimitRps ?? 10000,
    writeRatio: partial.writeRatio ?? 0.2,
    vramGbPerReplica: partial.vramGbPerReplica ?? 0,
    avgPromptTokens: partial.avgPromptTokens ?? 1024,
    avgOutputTokens: partial.avgOutputTokens ?? 256,
    baseP50Ms: partial.baseP50Ms ?? 5,
    baseP95Ms: partial.baseP95Ms ?? 15,
    baseP99Ms: partial.baseP99Ms ?? 40,
    region: partial.region ?? "us-east-1",
    loadBalancer: partial.loadBalancer ?? "round_robin",
    costPerHourUsdOverride: partial.costPerHourUsdOverride,
  };
}

function topology(nodes: GraphNode[], edges: GraphTopology["edges"] = []): GraphTopology {
  return { nodes, edges };
}

describe("costModel — canonical formulas", () => {
  it("computes hourly, monthly, and per-million from one source", () => {
    const topo = topology([
      node({ id: "a", costPerHourUsdOverride: 0.1, replicationFactor: 3 }),
      node({ id: "b", costPerHourUsdOverride: 0.2, replicationFactor: 2 }),
    ]);
    const cost = computeTopologyCost(topo, { requestRps: 100 });
    expect(cost.hourlyUsd).toBeCloseTo(0.7, 6);
    expect(cost.monthlyUsd).toBeCloseTo(511, 6);
    expect(cost.usdPerMillionRequests).toBeCloseTo((0.7 / (100 * 3600)) * 1e6, 4);
    expect(usdPerMillionRequests(0.7, 0)).toBe(0);
    expect(monthlyFromHourly(1)).toBe(730);
    expect(nodeHourlyCostUsd(topo.nodes[0]!)).toBeCloseTo(0.3, 6);
  });

  it("uses seed and custom defaults without an override", () => {
    expect(resolveUnitCostUsd("postgres_db")).toBeGreaterThan(0);
    expect(resolveUnitCostUsd("never-seen-primitive")).toBe(0.12);
    expect(resolveUnitCostUsd("postgres_db", 0)).toBe(0);
  });

  it("separates cross-AZ and cross-region egress by region pair", () => {
    const crossRegion = topology(
      [node({ id: "a", region: "us-east-1" }), node({ id: "b", region: "eu-west-1" })],
      [{ id: "e", source: "a", target: "b", weight: 1, circuit: "closed", consecutiveErrorTicks: 0 }],
    );
    const regionEgress = computeEgress(crossRegion, {
      edgeRps: { e: 100 },
      bytesPerRequest: 1000,
    });
    expect(regionEgress.crossRegionGbPerHour).toBeCloseTo(0.36, 6);
    expect(regionEgress.crossAzGbPerHour).toBe(0);
    expect(regionEgress.usdPerHour).toBeCloseTo(0.36 * 0.02, 6);

    const sameRegion = topology(
      [node({ id: "a" }), node({ id: "b" })],
      [{ id: "e", source: "a", target: "b", weight: 1, circuit: "closed", consecutiveErrorTicks: 0 }],
    );
    const azEgress = computeEgress(sameRegion, { edgeRps: { e: 100 }, bytesPerRequest: 1000 });
    expect(azEgress.crossAzGbPerHour).toBeCloseTo(0.18, 6);
    expect(azEgress.usdPerHour).toBeCloseTo(0.18 * 0.01, 6);
  });

  it("prices input and output tokens independently for LLM tiers", () => {
    const topo = topology([
      node({
        id: "llm",
        resourceId: "llm_inference",
        clientRps: 10,
        avgPromptTokens: 1000,
        avgOutputTokens: 100,
        vramGbPerReplica: 40,
      }),
    ]);
    const cost = computeTopologyCost(topo);
    expect(cost.tokens.llmNodeCount).toBe(1);
    expect(cost.tokens.inputTokensPerHour).toBeCloseTo(36_000_000, 3);
    expect(cost.tokens.outputTokensPerHour).toBeCloseTo(3_600_000, 3);
    expect(cost.tokens.usdPerHour).toBeCloseTo(108 + 54, 3);
    expect(cost.tokens.usdPerMonth).toBeCloseTo((108 + 54) * 730, 0);
    expect(cost.tokens.blendedUsdPerMillionTokens).toBeGreaterThan(0);
  });

  it("derives TTFT/TPOT/throughput/KV pressure with finite bounds", () => {
    const llm = computeLlmEconomics({
      ttftMs: 150,
      p50Ms: 300,
      outputTokens: 100,
      promptTokens: 1000,
      arrivalRps: 20,
      concurrentRequests: 20,
      vramGbPerReplica: 40,
      replicas: 1,
      kvBytesPerToken: 320_000,
    });
    expect(llm.ttftMs).toBe(150);
    expect(llm.tpotMs).toBeCloseTo(1.5, 6);
    expect(llm.outputTokensPerSecond).toBe(2000);
    expect(llm.kvPressurePct).toBeCloseTo(17.6, 3);
    expect(llm.kvHeadroomPct).toBeCloseTo(82.4, 3);
    expect(llm.preempted).toBe(false);
  });

  it("respects reported KV saturation and flags preemption", () => {
    const llm = computeLlmEconomics({ kvCachePct: 99.4, ttftMs: 900, p50Ms: 1200 });
    expect(llm.kvPressurePct).toBe(99.4);
    expect(llm.preempted).toBe(true);
    expect(llm.kvHeadroomPct).toBeCloseTo(0.6, 3);
  });

  it("keeps gauge axes finite and in [0,100]", () => {
    const gauge = computeTriGauge({
      p99Ms: 400,
      sloP99Ms: 200,
      errorRate: 0.005,
      errorBudget: 0.01,
      hourlyUsd: 0.5,
      hourlyBudgetUsd: 1,
    });
    expect(gauge.latency.score).toBe(0);
    expect(gauge.resilience.score).toBe(50);
    expect(gauge.cost.score).toBe(50);
    expect(gauge.overall).toBe(30);
    for (const axis of [gauge.latency, gauge.resilience, gauge.cost]) {
      expect(Number.isFinite(axis.score)).toBe(true);
      expect(axis.score).toBeGreaterThanOrEqual(0);
      expect(axis.score).toBeLessThanOrEqual(100);
    }
  });
});

describe("costModel — hostile values", () => {
  const hostile = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -99, 1e308];

  it("never emits NaN or Infinity for hostile topology inputs", () => {
    for (const bad of hostile) {
      const topo = topology([
        node({ id: "a", replicationFactor: bad, costPerHourUsdOverride: bad, clientRps: bad }),
        node({ id: "b", resourceId: "llm_inference", vramGbPerReplica: bad, avgPromptTokens: bad }),
      ], [
        { id: "e", source: "a", target: "b", weight: 1, circuit: "closed", consecutiveErrorTicks: 0 },
      ]);
      const cost = computeTopologyCost(topo, { requestRps: bad, edgeRps: { e: bad } });
      for (const value of [
        cost.hourlyUsd,
        cost.monthlyUsd,
        cost.usdPerMillionRequests,
        cost.egress.usdPerHour,
        cost.tokens.usdPerHour,
        ...Object.values(cost.lineItems).flatMap((item) => [item.hourlyUsd, item.unitCostUsd]),
      ]) {
        expect(Number.isFinite(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("sanitizes hostile telemetry and empty aggregations", () => {
    expect(finite(Number.NaN, 7)).toBe(7);
    expect(finite(Number.POSITIVE_INFINITY, 0, 0, 10)).toBe(10);
    const telemetry: Record<string, NodeTelemetry> = {
      llm: {
        nodeId: "llm",
        arrivalRps: Number.NaN,
        outputRps: 0,
        capacityRps: 0,
        utilization: 0,
        p50Ms: Number.POSITIVE_INFINITY,
        p95Ms: 0,
        p99Ms: 0,
        queueDepth: 0,
        concurrentInFlight: 0,
        errorRate: 0,
        cpuPct: 0,
        cacheHitPct: 0,
        ttftMs: Number.NaN,
        kvCachePct: Number.NEGATIVE_INFINITY,
        droppedRps: 0,
      },
    };
    const llm = aggregateLlmEconomics(telemetry, ["llm"]);
    for (const value of Object.values(llm)) {
      if (typeof value === "number") expect(Number.isFinite(value)).toBe(true);
    }
    const empty = aggregateLlmEconomics(null, []);
    expect(Number.isFinite(empty.ttftMs)).toBe(true);
    expect(empty.kvPressurePct).toBe(0);
    const gauge = computeTriGauge({ p99Ms: Number.NaN, errorRate: Number.NaN, hourlyUsd: Number.NaN });
    expect(Number.isFinite(gauge.overall)).toBe(true);
  });
});

describe("costModel — egress captions", () => {
  it("distinguishes inferred, absent, and measured egress", () => {
    expect(EGRESS_ESTIMATED_NOTE).toBe("(estimated from edge weights)");
    expect(EGRESS_NO_DATA_NOTE).toBe("(no traffic telemetry)");
    expect(egressNote({ usdPerHour: 0.06, estimatedFromWeights: true })).toBe(EGRESS_ESTIMATED_NOTE);
    expect(egressNote({ usdPerHour: 0, estimatedFromWeights: false })).toBe(EGRESS_NO_DATA_NOTE);
    expect(egressNote({ usdPerHour: 0.42, estimatedFromWeights: false })).toBe("");

    const topo = topology(
      [node({ id: "a", clientRps: 100 }), node({ id: "b", region: "eu-west-1" })],
      [{ id: "e", source: "a", target: "b", weight: 1, circuit: "closed", consecutiveErrorTicks: 0 }],
    );
    expect(egressNote(computeEgress(topo))).toBe(EGRESS_ESTIMATED_NOTE);
    expect(egressNote(computeEgress(topo, { edgeRps: { e: 100 } }))).toBe("");
    const idle = topology([node({ id: "a" }), node({ id: "b" })], [
      { id: "e", source: "a", target: "b", weight: 1, circuit: "closed", consecutiveErrorTicks: 0 },
    ]);
    expect(egressNote(computeEgress(idle))).toBe(EGRESS_NO_DATA_NOTE);
  });
});

describe("costModel — token volume, fallback egress, and KV consistency", () => {
  it("does not multiply aggregate LLM RPS by replica count", () => {
    const build = (replicationFactor: number) => topology([
      node({
        id: "llm",
        resourceId: "llm_inference",
        clientRps: 10,
        replicationFactor,
        avgPromptTokens: 1000,
        avgOutputTokens: 100,
      }),
    ]);
    const one = computeTokenCost(build(1), { edgeRps: {} });
    const three = computeTokenCost(build(3), { edgeRps: {} });
    expect(three.inputTokensPerHour).toBe(one.inputTokensPerHour);
    expect(three.outputTokensPerHour).toBe(one.outputTokensPerHour);
    expect(three.usdPerHour).toBe(one.usdPerHour);
    expect(one.inputTokensPerHour).toBeCloseTo(36_000_000, 3);
    expect(one.outputTokensPerHour).toBeCloseTo(3_600_000, 3);
  });

  it("estimates unmeasured cross-region egress from edge weights", () => {
    const topo = topology(
      [node({ id: "a", clientRps: 100, region: "us-east-1" }), node({ id: "b", region: "eu-west-1" })],
      [{ id: "e", source: "a", target: "b", weight: 1, circuit: "closed", consecutiveErrorTicks: 0 }],
    );
    const fallback = computeEgress(topo, { bytesPerRequest: 1000 });
    expect(fallback.estimatedFromWeights).toBe(true);
    expect(fallback.crossRegionGbPerHour).toBeCloseTo(0.36, 6);
    expect(fallback.usdPerHour).toBeCloseTo(0.36 * 0.02, 6);

    const measured = computeEgress(topo, { bytesPerRequest: 1000, edgeRps: { e: 200 } });
    expect(measured.estimatedFromWeights).toBe(false);
    expect(measured.crossRegionGbPerHour).toBeCloseTo(0.72, 6);

    const split = topology(
      [
        node({ id: "a", clientRps: 100, region: "us-east-1" }),
        node({ id: "b", region: "eu-west-1" }),
        node({ id: "c", region: "us-east-1" }),
      ],
      [
        { id: "ab", source: "a", target: "b", weight: 0.25, circuit: "closed", consecutiveErrorTicks: 0 },
        { id: "ac", source: "a", target: "c", weight: 0.75, circuit: "closed", consecutiveErrorTicks: 0 },
      ],
    );
    const weighted = computeEgress(split, { bytesPerRequest: 1000 });
    expect(weighted.crossRegionGbPerHour).toBeCloseTo(0.09, 6);
    expect(weighted.crossAzGbPerHour).toBeCloseTo(0.75 * 0.36 * 0.5, 6);
  });

  it("keeps KV capacity, estimate and pressure consistent above 1 TB", () => {
    const llm = computeLlmEconomics({
      vramGbPerReplica: 4096,
      replicas: 4,
      concurrentRequests: 5_000,
      promptTokens: 4096,
      outputTokens: 1024,
      kvBytesPerToken: 320_000,
    });
    expect(llm.kvCapacityBytes).toBe(4 * 4096 * 1e9);
    expect(llm.kvCapacityBytes).toBeGreaterThan(1e12);
    expect(llm.estimatedKvBytes).toBeGreaterThan(1e12);
    expect(Number.isFinite(llm.estimatedKvBytes)).toBe(true);
    expect(llm.kvPressurePct).toBeCloseTo((llm.estimatedKvBytes / llm.kvCapacityBytes) * 100, 6);
    expect(llm.kvHeadroomPct).toBeCloseTo(100 - llm.kvPressurePct, 6);

    const huge = computeLlmEconomics({
      vramGbPerReplica: Number.POSITIVE_INFINITY,
      replicas: Number.POSITIVE_INFINITY,
      concurrentRequests: 1e9,
      promptTokens: MAX_TOKENS,
      outputTokens: MAX_TOKENS,
      kvBytesPerToken: 1e12,
    });
    expect(huge.kvCapacityBytes).toBe(MAX_KV_BYTES);
    expect(huge.estimatedKvBytes).toBe(MAX_KV_BYTES);
    expect(huge.kvPressurePct).toBe(100);
    expect(Number.isFinite(huge.kvHeadroomPct)).toBe(true);
  });
});

describe("costModel — gauges and hostile overrides", () => {
  it("scores all axes on one linear scale and marks missing targets as not scored", () => {
    const scored = computeTriGauge({
      p99Ms: 400,
      sloP99Ms: 200,
      errorRate: 0.005,
      errorBudget: 0.01,
      hourlyUsd: 0.5,
      hourlyBudgetUsd: 1,
    });
    expect(scored.latency.score).toBe(0);
    expect(scored.resilience.score).toBe(50);
    expect(scored.cost.score).toBe(50);
    expect(scored.overall).toBe(30);
    for (const axis of [scored.latency, scored.resilience, scored.cost]) expect(axis.notScored).toBe(false);

    const unscored = computeTriGauge({ p99Ms: 400, errorRate: 0.005, hourlyUsd: 0.5 });
    expect(unscored.latency.notScored).toBe(true);
    expect(unscored.resilience.notScored).toBe(true);
    expect(unscored.cost.notScored).toBe(true);
    expect(unscored.latency.label).toContain("no SLO set");
    expect(unscored.resilience.label).toContain("no budget set");
    expect(unscored.cost.label).toContain("no budget set");
    expect(unscored.overall).toBe(0);

    const onlyCost = computeTriGauge({ hourlyUsd: 0.5, hourlyBudgetUsd: 1 });
    expect(onlyCost.overall).toBe(50);
    expect(onlyCost.cost.notScored).toBe(false);
  });

  it("clamps infinite cost overrides and handles NaN explicitly", () => {
    const catalog = resolveUnitCostUsd("postgres_db");
    expect(resolveUnitCostUsd("postgres_db", Number.POSITIVE_INFINITY)).toBe(MAX_COST_USD);
    expect(resolveUnitCostUsd("postgres_db", Number.NEGATIVE_INFINITY)).toBe(0);
    expect(resolveUnitCostUsd("postgres_db", Number.NaN)).toBe(catalog);
    expect(resolveUnitCostUsd("postgres_db", 0)).toBe(0);

    const topo = topology([
      node({ id: "a", replicationFactor: 3, costPerHourUsdOverride: Number.POSITIVE_INFINITY }),
    ]);
    expect(nodeHourlyCostUsd(topo.nodes[0]!)).toBe(MAX_COST_USD);
    expect(computeTopologyCost(topo).hourlyUsd).toBe(MAX_COST_USD);
  });
});

describe("FO-03 — one canonical unknown-resource price", () => {
  it("uses the shared resolver and fallback rather than a local 0.12", () => {
    expect(UNKNOWN_RESOURCE_COST_PER_HOUR_USD).toBe(0.12);
    expect(resolveUnitCostUsd("never-seen-primitive")).toBe(UNKNOWN_RESOURCE_COST_PER_HOUR_USD);
    expect(resolveUnitCostUsd("never-seen-primitive")).toBe(resolveResourceHourlyCostUsd({}));
    expect(resolveUnitCostUsd("unknown", Number.NaN)).toBe(UNKNOWN_RESOURCE_COST_PER_HOUR_USD);
    // Unregistered custom ids stay on the shared fallback (still positive).
    expect(resolveUnitCostUsd("custom-priced-in-registry")).toBe(UNKNOWN_RESOURCE_COST_PER_HOUR_USD);
  });
});

describe("FO-01 — per-node token/KV economics", () => {
  it("never multiplies fleet RPS by replicas; replicas only expand KV capacity", () => {
    const one = computeNodeLlmEconomics({
      nodeId: "one",
      arrivalRps: 10,
      promptTokens: 1000,
      outputTokens: 100,
      replicas: 1,
      vramGbPerReplica: 40,
    });
    const many = computeNodeLlmEconomics({
      nodeId: "many",
      arrivalRps: 10,
      promptTokens: 1000,
      outputTokens: 100,
      replicas: 4,
      vramGbPerReplica: 40,
    });
    expect(many.inputTokensPerHour).toBe(one.inputTokensPerHour);
    expect(many.outputTokensPerHour).toBe(one.outputTokensPerHour);
    expect(many.usdPerHour).toBe(one.usdPerHour);
    expect(many.kvCapacityBytes).toBeCloseTo(4 * one.kvCapacityBytes, 2);
  });

  it("aggregates heterogeneous tiers without averaging incompatible shapes", () => {
    const topo = topology([
      node({
        id: "chat",
        resourceId: "llm_inference",
        clientRps: 10,
        replicationFactor: 1,
        vramGbPerReplica: 40,
        avgPromptTokens: 1000,
        avgOutputTokens: 100,
      }),
      node({
        id: "agent",
        resourceId: "agent_orchestrator",
        clientRps: 2,
        replicationFactor: 2,
        vramGbPerReplica: 0,
        avgPromptTokens: 8000,
        avgOutputTokens: 500,
      }),
    ]);
    const telemetry: Record<string, NodeTelemetry> = {
      chat: {
        nodeId: "chat", arrivalRps: 10, outputRps: 10, capacityRps: 100, utilization: 0.1,
        p50Ms: 300, p95Ms: 500, p99Ms: 800, queueDepth: 0, concurrentInFlight: 3,
        errorRate: 0, cpuPct: 10, cacheHitPct: 0, ttftMs: 150, kvCachePct: 20, droppedRps: 0,
      },
      agent: {
        nodeId: "agent", arrivalRps: 2, outputRps: 2, capacityRps: 20, utilization: 0.1,
        p50Ms: 900, p95Ms: 2000, p99Ms: 4000, queueDepth: 0, concurrentInFlight: 2,
        errorRate: 0, cpuPct: 10, cacheHitPct: 0, ttftMs: 600, kvCachePct: 99, droppedRps: 0,
      },
    };
    const fleet = computeTopologyLlmEconomics(topo, telemetry);
    expect(fleet.nodeCount).toBe(2);
    expect(fleet.nodes.map((row) => row.nodeId)).toEqual(["chat", "agent"]);
    // Fleet throughput is the SUM of per-node throughput, never an average.
    expect(fleet.outputTokensPerSecond).toBeCloseTo(10 * 100 + 2 * 500, 2);
    // Agent's own shape is preserved, not replaced by a synthetic average.
    expect(fleet.nodes[1]!.promptTokensPerRequest).toBe(8000);
    expect(fleet.nodes[1]!.outputTokensPerRequest).toBe(500);
    expect(fleet.nodes[1]!.inputTokensPerHour).toBeCloseTo(2 * 8000 * 3600, 2);
    expect(fleet.nodes[0]!.inputTokensPerHour).toBeCloseTo(10 * 1000 * 3600, 2);
    // KV pressure is derived from summed bytes / summed capacity, never the
    // naive mean of incompatible per-node percentages (20 and 99 → 59.5).
    expect(fleet.kvCapacityBytes).toBeCloseTo(40 * 1e9, 2);
    expect(fleet.kvPressurePct).toBeGreaterThan(0);
    expect(fleet.kvPressurePct).toBeLessThan(20);
    expect(fleet.kvPressurePct).not.toBeCloseTo(59.5, 1);
    expect(fleet.preemptedNodeCount).toBe(1);
    expect(fleet.preempted).toBe(true);
    // Throughput-weighted TTFT sits between the two node values.
    expect(fleet.ttftMs).toBeGreaterThan(150);
    expect(fleet.ttftMs).toBeLessThan(600);
    expect(aggregateNodeLlmEconomics([]).nodeCount).toBe(0);
  });
});

describe("FO-02 — topology signature and canonical LLM classification", () => {
  it("includes every simulation/cost/token override in the cache key", () => {
    const base = { id: "n1", resourceId: "llm_inference", overrides: {} };
    const reference = canvasTopologySignature([base], [{ id: "e1", source: "n1", target: "n2" }]);
    for (const key of TOPOLOGY_SIGNATURE_OVERRIDE_KEYS) {
      const changed = canvasTopologySignature(
        [{ ...base, overrides: { [key]: 7 } }],
        [{ id: "e1", source: "n1", target: "n2" }],
      );
      expect(changed, `${key} must change the signature`).not.toBe(reference);
    }
    // Positions are deliberately absent from the helper inputs.
    const withPosition = canvasTopologySignature(
      [{ ...base, ...{ position: { x: 99, y: 99 } } }],
      [{ id: "e1", source: "n1", target: "n2" }],
    );
    expect(withPosition).toBe(reference);
    const edgeChanged = canvasTopologySignature([base], [{ id: "e2", source: "n1", target: "n2" }]);
    expect(edgeChanged).not.toBe(reference);
  });

  it("classifies agent_orchestrator as LLM with zero default VRAM", () => {
    expect(isLlmResource("agent_orchestrator", 0)).toBe(true);
    expect(isLlmResource("rest_service", 0)).toBe(false);
    expect(isLlmResource("rest_service", 8)).toBe(true);
    const topo = topology([node({ id: "agent", resourceId: "agent_orchestrator", clientRps: 3 })]);
    const fleet = computeTopologyLlmEconomics(topo, {});
    expect(fleet.nodeCount).toBe(1);
    expect(fleet.nodes[0]!.vramGbPerReplica).toBe(0);
    expect(Number.isFinite(fleet.outputTokensPerSecond)).toBe(true);
  });
});
