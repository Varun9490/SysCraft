import { describe, expect, it } from "vitest";
import { createInitialEngineState, stepSimulationTick } from "@/engine/simulationCore";
import {
  computeTopologyRevision,
  frameFromSnapshot,
  isFrameCompatible,
  packetsForFrame,
  sampleFrameTelemetry,
  traceForFrame,
} from "@/engine/simulationHistory";
import { buildPostMortemReport } from "@/engine/postmortem";
import {
  TICK_INTERVAL_S,
  type ChaosState,
  type GraphEdge,
  type GraphNode,
  type GraphTopology,
  type HistoryFrame,
  type SimTickSnapshot,
} from "@/types/simulation";

const IDLE: ChaosState = {
  active: false,
  kind: "none",
  capacityPenalty: 0,
  latencyPenaltyMs: 0,
  targetNodeIds: [],
  targetRegion: null,
  startedAtTick: 0,
};

function node(id: string, resourceId = "rest_service", overrides: Partial<GraphNode> = {}): GraphNode {
  return {
    id,
    resourceId,
    position: { x: 0, y: 0 },
    clientRps: 0,
    replicationFactor: 1,
    baseThroughputRps: 10_000,
    maxConcurrency: 500,
    cacheHitRate: 0,
    rateLimitRps: 10_000,
    writeRatio: 0.2,
    vramGbPerReplica: 0,
    avgPromptTokens: 1024,
    avgOutputTokens: 256,
    baseP50Ms: 5,
    baseP95Ms: 15,
    baseP99Ms: 40,
    region: "us-east-1",
    loadBalancer: "round_robin",
    ...overrides,
  };
}

function edge(id: string, source: string, target: string, weight = 1): GraphEdge {
  return { id, source, target, weight, circuit: "closed", consecutiveErrorTicks: 0 };
}

function run(topology: GraphTopology, chaos: ChaosState = IDLE): SimTickSnapshot {
  return stepSimulationTick(topology, chaos, createInitialEngineState()).snapshot;
}

function expectConservation(snapshot: SimTickSnapshot): void {
  for (const telemetry of Object.values(snapshot.nodes)) {
    const accounted = (telemetry.servedRps ?? 0) + telemetry.outputRps + telemetry.droppedRps;
    expect(accounted).toBeCloseTo(telemetry.arrivalRps, 6);
    expect((telemetry.serviceMs ?? 0) + (telemetry.queueMs ?? 0)).toBeCloseTo(telemetry.p50Ms, 6);
  }
  expect((snapshot.entryServedRps ?? 0) + (snapshot.entryFailedRps ?? 0)).toBeCloseTo(
    snapshot.entryDemandRps ?? 0,
    6,
  );
}

describe("entry/path SLIs and flow conservation", () => {
  it("counts nonterminal cache hits as served while forwarding only misses", () => {
    const topology: GraphTopology = {
      nodes: [
        node("svc", "rest_service", { clientRps: 1000 }),
        node("cache", "redis_cache", { cacheHitRate: 0.8 }),
        node("db", "postgres_db"),
      ],
      edges: [edge("svc-cache", "svc", "cache"), edge("cache-db", "cache", "db")],
    };
    const snapshot = run(topology);
    expect(snapshot.nodes.cache?.servedRps).toBeCloseTo(800);
    expect(snapshot.nodes.cache?.outputRps).toBeCloseTo(200);
    expect(snapshot.nodes.cache?.droppedRps).toBeCloseTo(0);
    expect(snapshot.nodes.db?.arrivalRps).toBeCloseTo(200);
    expect(snapshot.entryDemandRps).toBeCloseTo(1000);
    expect(snapshot.entryAcceptedRps).toBeCloseTo(1000);
    expect(snapshot.entryServedRps).toBeCloseTo(1000);
    expect(snapshot.entryFailedRps).toBeCloseTo(0);
    expectConservation(snapshot);
  });

  it("subtracts packet-loss failures from forwarded output and unique entry service", () => {
    const topology: GraphTopology = {
      nodes: [node("svc", "rest_service", { clientRps: 1000 }), node("db", "postgres_db")],
      edges: [edge("svc-db", "svc", "db")],
    };
    const chaos: ChaosState = {
      ...IDLE,
      active: true,
      kind: "packet_loss",
      targetNodeIds: ["svc"],
      startedAtTick: 0,
    };
    const snapshot = run(topology, chaos);
    expect(snapshot.nodes.svc?.outputRps).toBeCloseTo(920);
    expect(snapshot.nodes.svc?.droppedRps).toBeCloseTo(80);
    expect(snapshot.nodes.db?.arrivalRps).toBeCloseTo(920);
    expect(snapshot.entryServedRps).toBeCloseTo(920);
    expect(snapshot.entryFailedRps).toBeCloseTo(80);
    expect(snapshot.requestErrorRate).toBeCloseTo(0.08);
    expectConservation(snapshot);
  });

  it("keeps entry acceptance distinct from throttle rejects and served throughput", () => {
    const topology: GraphTopology = {
      nodes: [
        node("gw", "api_gateway", { clientRps: 1000, rateLimitRps: 300 }),
        node("svc", "rest_service"),
      ],
      edges: [edge("gw-svc", "gw", "svc")],
    };
    const snapshot = run(topology);
    expect(snapshot.entryDemandRps).toBeCloseTo(1000);
    expect(snapshot.entryAcceptedRps).toBeCloseTo(1000);
    expect(snapshot.requestRps).toBeCloseTo(1000);
    expect(snapshot.nodes.gw?.outputRps).toBeCloseTo(300);
    expect(snapshot.nodes.gw?.droppedRps).toBeCloseTo(700);
    expect(snapshot.entryServedRps).toBeCloseTo(300);
    expect(snapshot.entryFailedRps).toBeCloseTo(700);
    expectConservation(snapshot);
  });

  it("conserves successful branch flow without multiplying entry demand", () => {
    const topology: GraphTopology = {
      nodes: [
        node("root", "rest_service", { clientRps: 1000 }),
        node("left", "postgres_db"),
        node("right", "postgres_db"),
      ],
      edges: [edge("root-left", "root", "left", 0.5), edge("root-right", "root", "right", 0.5)],
    };
    const snapshot = run(topology);
    expect(snapshot.nodes.left?.arrivalRps).toBeCloseTo(500);
    expect(snapshot.nodes.right?.arrivalRps).toBeCloseTo(500);
    expect(snapshot.entryServedRps).toBeCloseTo(1000);
    expect(snapshot.entryFailedRps).toBeCloseTo(0);
    expectConservation(snapshot);
  });

  it("bounds cyclic recirculation and reports one unique entry failure rate", () => {
    const topology: GraphTopology = {
      nodes: [
        node("a", "rest_service", { clientRps: 100 }),
        node("b", "rest_service"),
        node("db", "postgres_db"),
      ],
      edges: [edge("a-b", "a", "b"), edge("b-a", "b", "a"), edge("b-db", "b", "db")],
    };
    const snapshot = run(topology);
    for (const telemetry of Object.values(snapshot.nodes)) {
      expect(Number.isFinite(telemetry.arrivalRps)).toBe(true);
      expect(telemetry.arrivalRps).toBeLessThan(5000);
    }
    expect(snapshot.entryServedRps).toBeGreaterThanOrEqual(0);
    expect(snapshot.entryServedRps).toBeLessThanOrEqual(100);
    expect(snapshot.entryFailedRps).toBeCloseTo(100 - (snapshot.entryServedRps ?? 0));
    expectConservation(snapshot);
  });

  it("does not sum per-tier failures as unique entry failures", () => {
    const topology: GraphTopology = {
      nodes: [
        node("entry", "rest_service", { clientRps: 1000, baseThroughputRps: 100 }),
        node("downstream", "rest_service", { baseThroughputRps: 50 }),
      ],
      edges: [edge("entry-downstream", "entry", "downstream"), edge("downstream-entry", "downstream", "entry")],
    };
    const snapshot = run(topology);
    const summedNodeDrops = Object.values(snapshot.nodes).reduce((sum, telemetry) => sum + telemetry.droppedRps, 0);
    expect(snapshot.entryFailedRps).toBeCloseTo(1000 - (snapshot.entryServedRps ?? 0));
    expect(snapshot.entryFailedRps).toBeLessThan(summedNodeDrops);
    expectConservation(snapshot);
  });
});

describe("authoritative DVR inputs and compatibility", () => {
  it("hashes client RPS, resource identity, scale and resolved metadata", () => {
    const base: GraphTopology = { nodes: [node("svc", "rest_service", { clientRps: 100 })], edges: [] };
    const revision = computeTopologyRevision(base);
    expect(computeTopologyRevision({ ...base, nodes: [{ ...base.nodes[0]!, clientRps: 101 }] })).not.toBe(revision);
    expect(computeTopologyRevision({ ...base, nodes: [{ ...base.nodes[0]!, resourceId: "api_gateway" }] })).not.toBe(revision);
    expect(computeTopologyRevision({ ...base, scaleFactor: 2 })).not.toBe(revision);
    expect(computeTopologyRevision({
      ...base,
      resourceMetadata: {
        version: 2,
        revision: "meta-a",
        resources: [{ id: "rest_service", name: "Service", category: "compute", storageEngine: "none", costPerHourUsd: 1, version: 2 }],
      },
    })).not.toBe(computeTopologyRevision({
      ...base,
      resourceMetadata: {
        version: 2,
        revision: "meta-b",
        resources: [{ id: "rest_service", name: "Service", category: "compute", storageEngine: "none", costPerHourUsd: 1, version: 2 }],
      },
    }));
    expect(computeTopologyRevision({ ...base, nodes: [{ ...base.nodes[0]!, position: { x: 99, y: 99 } }] })).toBe(revision);
  });

  it("stores immutable topology, scale, chaos, circuits and replay packets", () => {
    const topology: GraphTopology = {
      nodes: [node("svc", "rest_service", { clientRps: 100 }), node("db", "postgres_db")],
      edges: [edge("svc-db", "svc", "db")],
      scaleFactor: 2,
    };
    const chaos: ChaosState = { ...IDLE, active: true, kind: "packet_loss", targetNodeIds: ["svc"] };
    const result = stepSimulationTick(topology, chaos, createInitialEngineState());
    const sampled = sampleFrameTelemetry(result.snapshot, topology, {
      sessionId: "session-fixed",
      chaos,
      circuits: result.nextState.edgeCircuits,
    });
    const frame = frameFromSnapshot({
      snapshot: result.snapshot,
      sessionId: "session-fixed",
      topologyRevision: computeTopologyRevision(topology),
      topology,
      scaleFactor: 2,
      chaos,
      circuits: result.nextState.edgeCircuits,
      engineState: result.nextState,
      trace: sampled.trace,
      packets: sampled.packets,
    });

    topology.nodes[0]!.clientRps = 999;
    result.snapshot.nodes.svc!.arrivalRps = 999;
    chaos.targetNodeIds.push("db");
    result.nextState.edgeCircuits["svc-db"]!.state = "open";
    expect(frame.topology.nodes[0]?.clientRps).toBe(100);
    expect(frame.snapshot.nodes.svc?.arrivalRps).toBe(200);
    expect(frame.scaleFactor).toBe(2);
    expect(frame.chaos.targetNodeIds).toEqual(["svc"]);
    expect(frame.circuits["svc-db"]?.state).not.toBe("open");
    expect(packetsForFrame(frame)).toEqual(sampled.packets);
    expect(traceForFrame(frame)).toEqual(sampled.trace);
  });

  it("rejects seek/resume across session or topology revision boundaries", () => {
    const topology: GraphTopology = { nodes: [node("svc")], edges: [] };
    const snapshot = run(topology);
    const frame = frameFromSnapshot({
      snapshot,
      sessionId: "session-a",
      topologyRevision: "topo-a",
      topology,
      chaos: IDLE,
    });
    expect(isFrameCompatible(frame, "session-a", "topo-a")).toBe(true);
    expect(isFrameCompatible(frame, "session-b", "topo-a")).toBe(false);
    expect(isFrameCompatible(frame, "session-a", "topo-b")).toBe(false);
  });
});

describe("synthetic postmortem aggregation", () => {
  function frame(tick: number, revision: string, entryFailedRps: number, droppedRps: number): HistoryFrame {
    const topology: GraphTopology = { nodes: [node("svc")], edges: [] };
    const snapshot = run(topology);
    return frameFromSnapshot({
      snapshot: {
        ...snapshot,
        tick,
        timestampMs: tick * TICK_INTERVAL_S * 1000,
        entryDemandRps: 1000,
        entryAcceptedRps: 1000,
        entryServedRps: 1000 - entryFailedRps,
        entryFailedRps,
        requestRps: 1000,
        requestErrorRate: entryFailedRps / 1000,
        nodes: {
          svc: { ...snapshot.nodes.svc!, droppedRps },
          db: { ...snapshot.nodes.svc!, nodeId: "db", droppedRps },
        },
      },
      sessionId: "session-report",
      topologyRevision: revision,
      topology,
      chaos: IDLE,
    });
  }

  it("integrates unique entry failures once and groups topology revisions", () => {
    const frames = [
      frame(1, "topo-a", 100, 1000),
      frame(2, "topo-a", 200, 1000),
      frame(1, "topo-b", 50, 500),
    ];
    const report = buildPostMortemReport(frames, new Map([["svc", "Service"]]));
    expect(report?.revisionCount).toBe(2);
    expect(report?.markdown).toContain("## Topology revision topo-a");
    expect(report?.markdown).toContain("## Topology revision topo-b");
    expect(report?.markdown).toContain("~15.0");
    expect(report?.markdown).toContain("~2.5");
    expect(report?.markdown).toContain("200.0 RPS-seconds");
    expect(report?.markdown).toContain("100.0 node-drop RPS-seconds");
    expect(report?.markdown).not.toContain("cumulative dropped requests");
  });

  it("labels the report as synthetic and not a benchmark", () => {
    const report = buildPostMortemReport([frame(1, "topo-a", 0, 0)], new Map());
    expect(report?.markdown).toContain("Demo model, not a benchmark");
    expect(report?.markdown).toContain("synthetic simulation telemetry");
    expect(report?.markdown).toContain("not a unique-request count");
  });
});
