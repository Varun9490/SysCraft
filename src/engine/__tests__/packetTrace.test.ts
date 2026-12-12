import { afterEach, describe, expect, it, vi } from "vitest";
import { createInitialEngineState, stepSimulationTick } from "@/engine/simulationCore";
import {
  classifyDrop,
  generateFrameTelemetry,
  generatePacketEvents,
  generateTraceBatch,
  generateTraceWaterfall,
  hashHex,
  traceIdFor,
} from "@/engine/traceGenerator";
import { frameFromSnapshot, packetsForFrame, traceForFrame } from "@/engine/simulationHistory";
import {
  MAX_PACKET_EVENTS,
  type ChaosState,
  type GraphTopology,
  type SimTickSnapshot,
} from "@/types/simulation";

const CHAOS: ChaosState = {
  active: false,
  kind: "none",
  capacityPenalty: 0,
  latencyPenaltyMs: 0,
  targetNodeIds: [],
  targetRegion: null,
  startedAtTick: 0,
};

function node(id: string, resourceId: string, region: string, clientRps = 0) {
  return {
    id,
    resourceId,
    position: { x: 0, y: 0 },
    clientRps,
    replicationFactor: 2,
    baseThroughputRps: 5000,
    maxConcurrency: 500,
    cacheHitRate: 0,
    rateLimitRps: 10000,
    writeRatio: 0.2,
    vramGbPerReplica: 0,
    avgPromptTokens: 1024,
    avgOutputTokens: 256,
    baseP50Ms: 25,
    baseP95Ms: 60,
    baseP99Ms: 120,
    region,
    loadBalancer: "round_robin" as const,
  };
}

const CROSS_REGION: GraphTopology = {
  nodes: [
    node("gw", "api_gateway", "us-east-1", 1200),
    node("svc", "rest_service", "eu-west-1"),
    node("db", "postgres_db", "eu-west-1"),
  ],
  edges: [
    { id: "e1", source: "gw", target: "svc", weight: 1, circuit: "closed", consecutiveErrorTicks: 0 },
    { id: "e2", source: "svc", target: "db", weight: 1, circuit: "closed", consecutiveErrorTicks: 0 },
  ],
};

function snapshotFor(topology: GraphTopology = CROSS_REGION): SimTickSnapshot {
  return stepSimulationTick(topology, CHAOS, createInitialEngineState()).snapshot;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("deterministic traces and packet events", () => {
  it("never calls Math.random and produces identical waterfalls for the same frame", () => {
    const random = vi.spyOn(Math, "random").mockImplementation(() => {
      throw new Error("Math.random is forbidden in the DVR pipeline");
    });
    const snapshot = snapshotFor();
    const a = generateTraceWaterfall(snapshot, CROSS_REGION, { sessionId: "session-42" });
    const b = generateTraceWaterfall(snapshot, CROSS_REGION, { sessionId: "session-42" });
    expect(a).toEqual(b);
    expect(a.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(a.spans.length).toBeGreaterThan(1);
    expect(a.spans.every((s) => /^[0-9a-f]{16}$/.test(s.spanId))).toBe(true);
    expect(a.sessionId).toBe("session-42");
    expect(random).not.toHaveBeenCalled();
  });

  it("changes trace IDs by session, tick and salt but stays stable across calls", () => {
    const snapshot = snapshotFor();
    const first = generateTraceWaterfall(snapshot, CROSS_REGION, { sessionId: "a" });
    const otherSession = generateTraceWaterfall(snapshot, CROSS_REGION, { sessionId: "b" });
    const later = generateTraceWaterfall({ ...snapshot, tick: snapshot.tick + 1 }, CROSS_REGION, { sessionId: "a" });
    expect(first.traceId).not.toBe(otherSession.traceId);
    expect(first.traceId).not.toBe(later.traceId);
    expect(traceIdFor("a", 7, "gw", CROSS_REGION)).toBe(traceIdFor("a", 7, "gw", CROSS_REGION));
    const batch = generateTraceBatch(snapshot, CROSS_REGION, 3, { sessionId: "a" });
    expect(new Set(batch.map((t) => t.traceId)).size).toBe(3);
    expect(hashHex("same", 32)).toBe(hashHex("same", 32));
  });

  it("includes one-way network latency in cross-region spans and the total", () => {
    const snapshot = snapshotFor();
    const trace = generateTraceWaterfall(snapshot, CROSS_REGION, { sessionId: "latency" });
    const wire = trace.spans[1]?.networkLatencyMs ?? 0;
    expect(wire).toBeGreaterThan(0);
    expect(trace.spans[0]?.networkLatencyMs).toBe(0);
    expect(trace.totalDurationMs).toBeCloseTo(
      trace.spans.reduce((sum, s) => sum + s.durationMs + s.networkLatencyMs, 0),
      4,
    );
    expect(trace.spans[1]?.attributes["syscraft.network_latency_ms"]).toBe(String(wire));
  });

  it("emits bounded deterministic packets with paths, latency and drop reasons", () => {
    const random = vi.spyOn(Math, "random").mockImplementation(() => 0.5);
    const snapshot = snapshotFor();
    const packets = generatePacketEvents(snapshot, CROSS_REGION, { sessionId: "pkts" });
    const again = generatePacketEvents(snapshot, CROSS_REGION, { sessionId: "pkts" });
    expect(packets).toEqual(again);
    expect(packets.length).toBeGreaterThan(0);
    expect(packets.length).toBeLessThanOrEqual(MAX_PACKET_EVENTS);
    expect(packets.every((p) => /^[0-9a-f]{16}$/.test(p.packetId))).toBe(true);
    expect(new Set(packets.map((p) => p.packetId)).size).toBe(packets.length);
    const trace = generateTraceWaterfall(snapshot, CROSS_REGION, { sessionId: "pkts" });
    expect(packets.every((p) => p.traceId === trace.traceId)).toBe(true);
    expect(packets[0]?.pathNodeIds).toContain("gw");
    expect(packets[0]?.pathNodeIds).toContain("svc");
    expect(packets.reduce((sum, p) => sum + p.networkLatencyMs, 0)).toBeGreaterThan(0);
    expect(random).not.toHaveBeenCalled();
  });

  it("derives packets and traces from a HistoryFrame deterministically", () => {
    const snapshot = snapshotFor();
    const frame = frameFromSnapshot({
      snapshot,
      sessionId: "frame-session",
      topologyRevision: "topo-1",
      topology: CROSS_REGION,
      chaos: CHAOS,
      engineState: createInitialEngineState(),
    });
    expect(packetsForFrame(frame)).toEqual(packetsForFrame(frame));
    expect(traceForFrame(frame)).toEqual(traceForFrame(frame));
    expect(traceForFrame(frame)?.sessionId).toBe("frame-session");
  });
});

describe("status and drop reason classification", () => {
  const base = { draw: 0.01, errorRate: 0.2, p99Ms: 30 };

  it("reports 429 for throttling, 503 for circuit/dependency/overload and 504 for timeouts", () => {
    expect(classifyDrop({ ...base, resourceId: "api_gateway", chaos: { ...CHAOS, kind: "traffic_surge" } })).toMatchObject({
      status: "rate_limited", httpStatus: 429, reason: "rate_limit",
    });
    expect(classifyDrop({ ...base, circuitOpen: true })).toMatchObject({
      status: "unavailable", httpStatus: 503, reason: "circuit_open",
    });
    expect(classifyDrop({ ...base, p99Ms: 2000 })).toMatchObject({
      status: "timeout", httpStatus: 504, reason: "timeout",
    });
    expect(classifyDrop({ ...base, chaos: { ...CHAOS, kind: "packet_loss" } })).toMatchObject({
      status: "unavailable", httpStatus: 503, reason: "packet_loss",
    });
    expect(classifyDrop(base)).toMatchObject({ status: "unavailable", httpStatus: 503, reason: "overload" });
  });

  it("keeps sampled successes clean and never invents a drop at zero error rate", () => {
    expect(classifyDrop({ ...base, draw: 0.5 })).toMatchObject({ status: "ok", httpStatus: 200, reason: "none" });
    expect(classifyDrop({ draw: 0.0001, errorRate: 0, p99Ms: 10 })).toMatchObject({
      status: "ok", httpStatus: 200, reason: "none",
    });
  });

  it("produces a finite empty-canvas trace instead of throwing", () => {
    const trace = generateTraceWaterfall(
      { ...snapshotFor(), nodes: {}, edges: {} },
      { nodes: [], edges: [] },
      { sessionId: "empty" },
    );
    expect(trace.spans).toHaveLength(0);
    expect(trace.totalDurationMs).toBe(0);
    expect(Number.isFinite(trace.totalDurationMs)).toBe(true);
    expect(trace.traceId).toMatch(/^[0-9a-f]{32}$/);
  });

  it("breaks span duration into explicit queue and service time", () => {
    const snapshot = snapshotFor();
    snapshot.nodes.gw = {
      ...snapshot.nodes.gw!,
      p50Ms: 30,
      serviceMs: 20,
      queueMs: 10,
    };
    const trace = generateTraceWaterfall(snapshot, CROSS_REGION, { sessionId: "breakdown" });
    expect(trace.spans[0]).toMatchObject({ serviceMs: 20, queueMs: 10, durationMs: 30 });
    expect(trace.spans[0]?.attributes["syscraft.queue_ms"]).toBe("10");
    expect(trace.spans[0]?.attributes["syscraft.service_ms"]).toBe("20");
  });

  it("includes root service in packet emission and complete timeline offsets", () => {
    const snapshot = snapshotFor();
    const trace = generateTraceWaterfall(snapshot, CROSS_REGION, { sessionId: "offsets" });
    const packets = generatePacketEvents(snapshot, CROSS_REGION, { sessionId: "offsets" });
    const root = trace.spans[0]!;
    const target = trace.spans[1]!;
    const packet = packets.find((candidate) => candidate.spanId === target.spanId);
    expect(target.startTimeMs).toBeCloseTo(root.durationMs + target.networkLatencyMs);
    expect(packet?.emittedAtMs).toBe(target.startTimeMs);
    expect(trace.spans[0]?.startTimeMs).toBe(0);
    expect(trace.totalDurationMs).toBeGreaterThan(packet?.emittedAtMs ?? 0);
  });

  it("uses one circuit-aware outcome for both the trace span and packet", () => {
    const snapshot = snapshotFor();
    const sampled = generateFrameTelemetry(snapshot, CROSS_REGION, {
      sessionId: "circuit",
      chaos: CHAOS,
      circuits: {
        e1: { state: "open", consecutiveErrorTicks: 0, openTicks: 10, halfOpenCalmTicks: 0 },
      },
    });
    const packet = sampled.packets.find((candidate) => candidate.edgeId === "e1");
    const span = sampled.trace.spans.find((candidate) => candidate.spanId === packet?.spanId);
    expect(packet).toMatchObject({ status: "unavailable", httpStatus: 503, dropReason: "circuit_open" });
    expect(span).toMatchObject({ status: "error", httpStatus: 503 });
    expect(span?.attributes["syscraft.circuit_state"]).toBe("open");
    expect(span?.attributes["syscraft.drop_reason"]).toBe(packet?.dropReason);
  });

  it("replays packet-loss evidence from frame chaos instead of current defaults", () => {
    const snapshot = snapshotFor();
    snapshot.nodes.svc = { ...snapshot.nodes.svc!, errorRate: 0.5 };
    const chaos: ChaosState = { ...CHAOS, active: true, kind: "packet_loss", targetNodeIds: ["svc"] };
    const circuits = {
      e1: { state: "closed" as const, consecutiveErrorTicks: 0, openTicks: 0, halfOpenCalmTicks: 0 },
      e2: { state: "closed" as const, consecutiveErrorTicks: 0, openTicks: 0, halfOpenCalmTicks: 0 },
    };
    const expected = generatePacketEvents(snapshot, CROSS_REGION, { sessionId: "replay-chaos", chaos, circuits });
    const frame = frameFromSnapshot({
      snapshot,
      sessionId: "replay-chaos",
      topologyRevision: "topo-chaos",
      topology: CROSS_REGION,
      chaos,
      circuits,
      packets: expected,
    });
    const regenerated = frameFromSnapshot({
      snapshot,
      sessionId: "replay-chaos",
      topologyRevision: "topo-chaos",
      topology: CROSS_REGION,
      chaos,
      circuits,
    });
    expect(packetsForFrame(frame)).toEqual(expected);
    expect(packetsForFrame(regenerated)).toEqual(expected);
    expect(packetsForFrame(frame).some((packet) => packet.dropReason === "packet_loss")).toBe(true);
    expect(packetsForFrame(frame).every((packet) => packet.attributes["syscraft.chaos_kind"] === "packet_loss")).toBe(true);
  });
});
