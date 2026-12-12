import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createInitialEngineState,
  invalidateResourceMetaCache,
  resolveResourceMeta,
  stepSimulationTick,
} from "@/engine/simulationCore";
import {
  appendFrame,
  computeTopologyRevision,
  engineStateFromFrame,
  faultMarkersFromChaos,
  frameAtTick,
  frameFromSnapshot,
  frameIndexAtTick,
} from "@/engine/simulationHistory";
import {
  FALLBACK_TICK_MS,
  resolveResourceMetadata,
  simSnapshotRef,
  useSimStore,
} from "@/store/useSimStore";
import { getCustomResource, makeCustomSpec, registerCustomResource } from "@/store/customResourceRegistry";
import { HISTORY_RING_CAPACITY, type ChaosState, type GraphTopology, type SimTickSnapshot } from "@/types/simulation";
import { MAX_SIM_VALUE } from "@/engine/queuingMath";

const IDLE_CHAOS: ChaosState = {
  active: false,
  kind: "none",
  capacityPenalty: 0,
  latencyPenaltyMs: 0,
  targetNodeIds: [],
  targetRegion: null,
  startedAtTick: 0,
};

function node(id: string, clientRps = 0) {
  return {
    id,
    resourceId: "rest_service",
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
    baseP50Ms: 5,
    baseP95Ms: 15,
    baseP99Ms: 40,
    region: "us-east-1",
    loadBalancer: "round_robin" as const,
  };
}

const SIMPLE: GraphTopology = {
  nodes: [node("svc", 100)],
  edges: [],
};

function expectFinite(snapshot: SimTickSnapshot): void {
  const records: object[] = [snapshot, ...Object.values(snapshot.nodes), ...Object.values(snapshot.edges)];
  for (const record of records) {
    for (const [key, value] of Object.entries(record)) {
      if (typeof value !== "number") continue;
      expect(Number.isFinite(value), key).toBe(true);
      expect(value, key).toBeGreaterThanOrEqual(0);
      expect(value, key).toBeLessThanOrEqual(MAX_SIM_VALUE);
    }
  }
}

class WorkerDouble {
  static instances: WorkerDouble[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onmessageerror: ((event: Event) => void) | null = null;
  postMessage = vi.fn();
  terminate = vi.fn();
  constructor() {
    WorkerDouble.instances.push(this);
  }
}

/** Run the main-thread fallback in a deterministic fake-timer environment. */
function useFallback(): void {
  vi.stubGlobal("Worker", class {
    constructor() {
      throw new Error("restricted iframe");
    }
  });
}

describe("state-retaining pause, resume, step and speed", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 0 });
    vi.spyOn(performance, "now").mockImplementation(() => Date.now());
    WorkerDouble.instances = [];
    vi.stubGlobal("window", {});
    vi.stubGlobal("Worker", WorkerDouble);
    const sim = useSimStore.getState();
    sim.stopSimulation();
    sim.resetEngine();
    sim.clearHistory();
  });

  afterEach(() => {
    useSimStore.getState().stopSimulation();
    vi.clearAllTimers();
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("retains tick and engine state across pause/resume (fallback)", () => {
    useFallback();
    useSimStore.getState().startSimulation(() => SIMPLE);
    vi.advanceTimersByTime(10 * FALLBACK_TICK_MS);
    expect(simSnapshotRef.current?.tick).toBe(10);

    useSimStore.getState().pauseSimulation();
    const retained = simSnapshotRef.current;
    vi.advanceTimersByTime(2000);
    expect(simSnapshotRef.current).toBe(retained);
    expect(useSimStore.getState().tick).toBe(10);
    expect(useSimStore.getState().paused).toBe(true);
    expect(useSimStore.getState().running).toBe(false);

    useSimStore.getState().resumeSimulation();
    vi.advanceTimersByTime(50);
    expect(simSnapshotRef.current?.tick).toBe(11);
    vi.advanceTimersByTime(100);
    expect(simSnapshotRef.current?.tick).toBe(13);
    expect(useSimStore.getState().tick).toBeGreaterThan(10);
  });

  it("steps exactly one tick while paused and does not auto-resume", () => {
    useFallback();
    useSimStore.getState().startSimulation(() => SIMPLE);
    vi.advanceTimersByTime(2 * FALLBACK_TICK_MS);
    useSimStore.getState().pauseSimulation();
    expect(simSnapshotRef.current?.tick).toBe(2);

    useSimStore.getState().stepSimulation();
    expect(simSnapshotRef.current?.tick).toBe(3);
    useSimStore.getState().stepSimulation();
    expect(simSnapshotRef.current?.tick).toBe(4);
    vi.advanceTimersByTime(1000);
    expect(simSnapshotRef.current?.tick).toBe(4);
    expect(useSimStore.getState().running).toBe(false);
  });

  it("changes the fallback cadence for 0.25x and 2x speeds", () => {
    useFallback();
    useSimStore.getState().startSimulation(() => SIMPLE);
    useSimStore.getState().setSpeed(0.25);
    vi.advanceTimersByTime(199);
    expect(simSnapshotRef.current).toBeNull();
    vi.advanceTimersByTime(1);
    expect(simSnapshotRef.current?.tick).toBe(1);

    useSimStore.getState().setSpeed(2);
    vi.advanceTimersByTime(25);
    expect(simSnapshotRef.current?.tick).toBe(2);
    vi.advanceTimersByTime(25);
    expect(simSnapshotRef.current?.tick).toBe(3);
    expect(useSimStore.getState().speed).toBe(2);
  });

  it("sends pause/step/start/speed to the worker without clearing the snapshot", () => {
    useSimStore.getState().startSimulation(() => SIMPLE);
    const worker = WorkerDouble.instances[0];
    if (!worker) throw new Error("worker was not constructed");
    const sample = stepSimulationTick(SIMPLE, IDLE_CHAOS, createInitialEngineState()).snapshot;
    worker.onmessage?.({ data: { type: "snapshot", snapshot: sample, trace: null } } as MessageEvent);
    expect(simSnapshotRef.current?.tick).toBe(1);

    useSimStore.getState().pauseSimulation();
    expect(worker.postMessage).toHaveBeenCalledWith({ type: "pause" });
    expect(simSnapshotRef.current?.tick).toBe(1);

    useSimStore.getState().stepSimulation();
    expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "step" }));
    useSimStore.getState().setSpeed(2);
    expect(worker.postMessage).toHaveBeenCalledWith({ type: "speed", speed: 2 });
    useSimStore.getState().resumeSimulation();
    expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "start" }));
  });

  it("stops destructively: worker terminated and snapshot cleared", () => {
    useSimStore.getState().startSimulation(() => SIMPLE);
    const worker = WorkerDouble.instances[0];
    if (!worker) throw new Error("worker was not constructed");
    const sample = stepSimulationTick(SIMPLE, IDLE_CHAOS, createInitialEngineState()).snapshot;
    worker.onmessage?.({ data: { type: "snapshot", snapshot: sample, trace: null } } as MessageEvent);
    useSimStore.getState().stopSimulation();
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(simSnapshotRef.current).toBeNull();
    expect(useSimStore.getState().started).toBe(false);
    expect(useSimStore.getState().paused).toBe(false);
  });
});

describe("typed 300-tick DVR ring", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 0 });
    vi.spyOn(performance, "now").mockImplementation(() => Date.now());
    vi.stubGlobal("window", {});
    useFallback();
    useSimStore.getState().stopSimulation();
    useSimStore.getState().resetEngine();
    useSimStore.getState().clearHistory();
  });

  afterEach(() => {
    useSimStore.getState().stopSimulation();
    vi.clearAllTimers();
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("wraps at 300 frames and seeks by tick through simSnapshotRef", () => {
    useSimStore.getState().startSimulation(() => SIMPLE);
    vi.advanceTimersByTime(310 * FALLBACK_TICK_MS);
    const frames = useSimStore.getState().frames;
    expect(frames).toHaveLength(HISTORY_RING_CAPACITY);
    expect(frames[0]?.tick).toBe(11);
    expect(frames[frames.length - 1]?.tick).toBe(310);
    expect(frames[0]?.sessionId).toBe(useSimStore.getState().sessionId);
    expect(frames[0]?.topologyRevision).toBeTruthy();
    expect(frames[0]?.engineState).not.toBeNull();

    useSimStore.getState().seekToTick(100);
    expect(useSimStore.getState().selectedFrameIndex).toBe(89);
    expect(simSnapshotRef.current?.tick).toBe(100);
    expect(useSimStore.getState().tick).toBe(100);
    expect(useSimStore.getState().nodeTelemetry["svc"]?.arrivalRps).toBe(100);

    useSimStore.getState().seekToTick(9999);
    expect(simSnapshotRef.current?.tick).toBe(310);

    useSimStore.getState().returnToLive();
    expect(useSimStore.getState().selectedFrameIndex).toBeNull();
    expect(useSimStore.getState().running).toBe(true);
    vi.advanceTimersByTime(100);
    expect(simSnapshotRef.current?.tick).toBeGreaterThan(310);
  });

  it("records fault markers at chaos onset and restores exact engine state from a frame", () => {
    const chaos: ChaosState = { ...IDLE_CHAOS, active: true, kind: "traffic_surge", startedAtTick: 2 };
    const marker = faultMarkersFromChaos(chaos, 5);
    expect(marker[0]?.kind).toBe("traffic_surge");
    expect(marker[0]?.startedAtTick).toBe(2);

    useSimStore.getState().startSimulation(() => SIMPLE);
    vi.advanceTimersByTime(100);
    useSimStore.getState().setChaos(chaos);
    vi.advanceTimersByTime(400);
    const frames = useSimStore.getState().frames;
    const marked = frames.filter((f) => f.faultMarkers.length > 0);
    expect(marked.length).toBeGreaterThan(0);
    expect(marked[0]?.faultMarkers[0]?.label).toBe("traffic surge");
    expect(marked[0]?.faultMarkers[0]?.startedAtTick).toBe(2);

    const restored = engineStateFromFrame(marked[0]!, SIMPLE);
    expect(restored.tick).toBe(marked[0]!.tick);
    expect(restored.queueDepths).toEqual(marked[0]!.engineState?.queueDepths ?? {});
  });

  it("binary-searches frames and bounds pure appends", () => {
    let frames = [] as ReturnType<typeof frameFromSnapshot>[];
    for (let tick = 1; tick <= 305; tick += 1) {
      const snap = stepSimulationTick(SIMPLE, IDLE_CHAOS, createInitialEngineState()).snapshot;
      frames = appendFrame(frames, frameFromSnapshot({
        snapshot: { ...snap, tick },
        sessionId: "session-test",
        topologyRevision: "topo-test",
        topology: SIMPLE,
        chaos: IDLE_CHAOS,
      }));
    }
    expect(frames).toHaveLength(HISTORY_RING_CAPACITY);
    expect(frames[0]?.tick).toBe(6);
    expect(frameIndexAtTick(frames, 100)).toBe(94);
    expect(frameAtTick(frames, 100)?.tick).toBe(100);
    expect(frameAtTick(frames, 4)).toBeNull();
    expect(frameAtTick(frames, 999)?.tick).toBe(305);
  });
});

describe("global scale and hostile inputs", () => {
  it("scales ingress through topology metadata without mutating nodes", () => {
    const base = stepSimulationTick(SIMPLE, IDLE_CHAOS, createInitialEngineState());
    const scaled = stepSimulationTick(
      { ...SIMPLE, scaleFactor: 3 },
      IDLE_CHAOS,
      createInitialEngineState(),
    );
    expect(scaled.snapshot.nodes["svc"]?.arrivalRps).toBeCloseTo(3 * (base.snapshot.nodes["svc"]?.arrivalRps ?? 0), 4);
    expect(scaled.snapshot.scaleFactor).toBe(3);
    expect(SIMPLE.nodes[0]?.clientRps).toBe(100);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -5, 0, Number.MAX_VALUE])(
    "keeps telemetry finite for scale factor %s",
    (value) => {
      const result = stepSimulationTick({ ...SIMPLE, scaleFactor: value }, IDLE_CHAOS, createInitialEngineState(), {
        scaleFactor: value,
      });
      expectFinite(result.snapshot);
      expect(Number.isFinite(result.nextState.elapsedSeconds)).toBe(true);
    },
  );

  it("computes a stable topology revision and ignores stale resource envelopes", () => {
    const a = computeTopologyRevision(SIMPLE);
    const b = computeTopologyRevision({ nodes: [...SIMPLE.nodes].reverse(), edges: [] });
    expect(a).toBe(b);
    expect(computeTopologyRevision({ ...SIMPLE, scaleFactor: 4 })).not.toBe(a);

    invalidateResourceMetaCache();
    const envelope = resolveResourceMetadata(SIMPLE);
    expect(envelope.resources).toHaveLength(1);
    expect(resolveResourceMeta("rest_service", envelope).category).toBe(resolveResourceMeta("rest_service").category);
    expect(resolveResourceMeta("rest_service", { ...envelope, version: 0 }).category).toBe("compute");
  });

  it("resolves custom-resource physics identically with a versioned envelope", () => {
    const id = "dvr_custom_cache";
    registerCustomResource(makeCustomSpec({
      id,
      name: "Custom Cache",
      category: "cache",
      baseThroughputRps: 5000,
      baseP50Ms: 5,
    }));
    expect(getCustomResource(id)?.category).toBe("cache");
    const topology: GraphTopology = {
      nodes: [
        node("svc", 2000),
        { ...node("cache"), resourceId: id, cacheHitRate: 0.9 },
      ],
      edges: [{ id: "e1", source: "svc", target: "cache", weight: 1, circuit: "closed", consecutiveErrorTicks: 0 }],
    };
    const envelope = resolveResourceMetadata(topology);
    expect(envelope.resources.find((r) => r.id === id)?.category).toBe("cache");

    const withEnvelope = stepSimulationTick(topology, IDLE_CHAOS, createInitialEngineState(), { resourceMetadata: envelope });
    const withRegistry = stepSimulationTick(topology, IDLE_CHAOS, createInitialEngineState());
    expect(withEnvelope.snapshot.nodes["cache"]?.cacheHitPct).toBeCloseTo(withRegistry.snapshot.nodes["cache"]?.cacheHitPct ?? 0, 6);
    expect(withEnvelope.snapshot.nodes["cache"]?.cacheHitPct ?? 0).toBeGreaterThan(0);
    // Cache hits are absorbed locally: arrival stays 2000, forwarded output drops.
    expect(withEnvelope.snapshot.nodes["cache"]?.outputRps ?? 0).toBeLessThan(2000);
  });
});
