import { describe, expect, it } from "vitest";
import {
  allocateParticles,
  applyEdgeCondition,
  packetIdsByEdge,
  particleClockDelta,
  particleCountForRps,
  particlePhase,
} from "./TrafficParticleLayer";
import { MAX_TOTAL_PARTICLES, type PacketEvent } from "@/types/simulation";

function packet(packetId: string, edgeId: string, status: PacketEvent["status"]): PacketEvent {
  return {
    packetId,
    traceId: "trace",
    spanId: `span-${packetId}`,
    sessionId: "session",
    tick: 1,
    edgeId,
    sourceNodeId: "source",
    targetNodeId: "target",
    serviceName: "service",
    operationName: "POST /service",
    hopIndex: 1,
    pathNodeIds: ["source", "target"],
    emittedAtMs: 10,
    serviceMs: 5,
    networkLatencyMs: 5,
    status,
    httpStatus: status === "ok" ? 200 : status === "rate_limited" ? 429 : status === "timeout" ? 504 : 503,
    dropReason: status === "ok" ? "none" : status === "rate_limited" ? "rate_limit" : status === "timeout" ? "timeout" : "packet_loss",
    attributes: {},
  };
}

describe("traffic particle condition scaling", () => {
  it("treats engine errorRate as a 0-1 fraction instead of a percentage", () => {
    const errorRps = applyEdgeCondition(1_000, "error", { errorRate: 0.25 });
    expect(errorRps).toBe(250);
    expect(particleCountForRps(errorRps, 1)).toBe(2);
  });

  it("keeps non-error branches on their existing traffic fractions", () => {
    expect(applyEdgeCondition(1_000, "cache_hit", { cacheHitPct: 80 })).toBe(800);
    expect(applyEdgeCondition(1_000, "cache_miss", { cacheHitPct: 80 })).toBeCloseTo(200);
    expect(applyEdgeCondition(1_000, "write", {}, 0.3)).toBe(300);
    expect(applyEdgeCondition(1_000, "rate_limited", { droppedRps: 12 })).toBe(12);
  });
});

describe("frozen replay particles and speed", () => {
  it("uses simulation time for static frames and rAF time only while live", () => {
    expect(particlePhase(false, 12.5, 2000)).toBe(2);
    expect(particlePhase(true, 12.5, 2000)).toBe(12.5);
    expect(particlePhase(false, 0, Number.NaN)).toBe(0);
  });

  it("advances only live at the selected speed", () => {
    expect(particleClockDelta(false, 0.1, 2)).toBe(0);
    expect(particleClockDelta(true, 0.1, 0.25)).toBeCloseTo(0.025);
    expect(particleClockDelta(true, 0.1, 2)).toBeCloseTo(0.2);
  });

  it("attaches pick IDs to failed as well as successful packet statuses", () => {
    const ids = packetIdsByEdge([
      packet("ok", "edge-ok", "ok"),
      packet("limited", "edge-limited", "rate_limited"),
      packet("lost", "edge-lost", "unavailable"),
      packet("timeout", "edge-timeout", "timeout"),
    ]);
    expect(ids.get("edge-ok")).toBe("ok");
    expect(ids.get("edge-limited")).toBe("limited");
    expect(ids.get("edge-lost")).toBe("lost");
    expect(ids.get("edge-timeout")).toBe("timeout");
  });
});

describe("integer global particle cap", () => {
  it("caps 400 minimum-one edges to the 320 hottest edges deterministically", () => {
    const demands = Array.from({ length: 400 }, (_, index) => ({
      edgeId: `edge-${index}`,
      rps: index + 1,
      requested: 1,
    }));
    const allocation = allocateParticles(demands);
    expect(allocation.size).toBe(320);
    expect([...allocation.values()].reduce((sum, count) => sum + count, 0)).toBe(MAX_TOTAL_PARTICLES);
    expect(allocation.has("edge-0")).toBe(false);
    expect(allocation.has("edge-399")).toBe(true);
    expect(allocateParticles(demands)).toEqual(allocation);
  });

  it("fills hot edges first and assigns zero to colder edges", () => {
    const allocation = allocateParticles([
      { edgeId: "hot", rps: 1000, requested: 40 },
      { edgeId: "warm", rps: 500, requested: 40 },
      { edgeId: "cold", rps: 10, requested: 40 },
    ], 60);
    expect(allocation.get("hot")).toBe(40);
    expect(allocation.get("warm")).toBe(20);
    expect(allocation.get("cold") ?? 0).toBe(0);
    expect([...allocation.values()].reduce((sum, count) => sum + count, 0)).toBe(60);
  });

  it("handles zero, fractional and hostile caps/requests without exceeding budget", () => {
    expect(allocateParticles([{ edgeId: "edge", rps: 1, requested: 1 }], 0).size).toBe(0);
    expect(allocateParticles([
      { edgeId: "a", rps: 2, requested: 2.9 },
      { edgeId: "b", rps: 1, requested: 2 },
    ], 2.9)).toEqual(new Map([["a", 2]]));
    const hostile = allocateParticles([
      { edgeId: "nan", rps: 3, requested: Number.NaN },
      { edgeId: "infinite", rps: 2, requested: Number.POSITIVE_INFINITY },
      { edgeId: "valid", rps: 1, requested: 1 },
    ], 3);
    expect([...hostile.values()].reduce((sum, count) => sum + count, 0)).toBe(1);
    expect(allocateParticles([{ edgeId: "edge", rps: 1, requested: 1 }], Number.NaN).size).toBe(0);
  });
});
