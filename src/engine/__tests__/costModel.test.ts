import { describe, expect, it } from "vitest";
import {
  aggregateLlmEconomics,
  computeEgress,
  computeLlmEconomics,
  computeTopologyCost,
  computeTriGauge,
  finite,
  monthlyFromHourly,
  nodeHourlyCostUsd,
  resolveUnitCostUsd,
  usdPerMillionRequests,
} from "../costModel";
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
    expect(gauge.latency.score).toBe(50);
    expect(gauge.resilience.score).toBe(50);
    expect(gauge.cost.score).toBe(100);
    expect(gauge.overall).toBe(65);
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
