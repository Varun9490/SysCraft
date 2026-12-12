import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialEngineState, stepSimulationTick } from "@/engine/simulationCore";
import { computeTopologyRevision, sampleFrameTelemetry } from "@/engine/simulationHistory";
import { simSnapshotRef, useSimStore } from "@/store/useSimStore";
import type {
  ChaosState,
  GraphEdge,
  GraphNode,
  GraphTopology,
} from "@/types/simulation";
import type { SimulationWorkerRequest, SimulationWorkerResponse } from "@/workers/simulation.worker";

const IDLE: ChaosState = {
  active: false,
  kind: "none",
  capacityPenalty: 0,
  latencyPenaltyMs: 0,
  targetNodeIds: [],
  targetRegion: null,
  startedAtTick: 0,
};

function node(id: string, overrides: Partial<GraphNode> = {}): GraphNode {
  return {
    id,
    resourceId: "rest_service",
    position: { x: 0, y: 0 },
    clientRps: 0,
    replicationFactor: 1,
    baseThroughputRps: 5000,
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

function edge(id: string, source: string, target: string): GraphEdge {
  return { id, source, target, weight: 1, circuit: "closed", consecutiveErrorTicks: 0 };
}

const CHAIN: GraphTopology = {
  nodes: [node("svc", { clientRps: 100 }), node("db")],
  edges: [edge("svc-db", "svc", "db")],
};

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

function useFallback(): void {
  vi.stubGlobal("Worker", class {
    constructor() {
      throw new Error("restricted iframe");
    }
  });
}

function resetSim(): void {
  useSimStore.getState().stopSimulation();
  useSimStore.getState().resetEngine();
  useSimStore.getState().clearHistory();
}

describe("worker/replay epoch and cursor integration", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 0 });
    vi.spyOn(performance, "now").mockImplementation(() => Date.now());
    vi.stubGlobal("window", {});
    WorkerDouble.instances = [];
    vi.stubGlobal("Worker", WorkerDouble);
    resetSim();
  });

  afterEach(() => {
    resetSim();
    vi.clearAllTimers();
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function startWorker() {
    useSimStore.getState().startSimulation(() => CHAIN);
    const worker = WorkerDouble.instances[0];
    if (!worker) throw new Error("worker missing");
    const start = worker.postMessage.mock.calls
      .map((call) => call[0] as SimulationWorkerRequest)
      .find((message) => message.type === "start");
    if (!start || start.type !== "start") throw new Error("start message missing");
    return { worker, start };
  }

  function emit(
    worker: WorkerDouble,
    start: Extract<SimulationWorkerRequest, { type: "start" }>,
    tick: number,
    overrides: Partial<SimulationWorkerResponse> = {},
  ): void {
    const result = stepSimulationTick(CHAIN, IDLE, createInitialEngineState());
    let state = result.nextState;
    let snapshot = result.snapshot;
    for (let index = 1; index < tick; index += 1) {
      const next = stepSimulationTick(CHAIN, IDLE, state);
      state = next.nextState;
      snapshot = next.snapshot;
    }
    worker.onmessage?.({
      data: {
        type: "snapshot",
        epoch: start.epoch,
        topologyRevision: start.topologyRevision,
        sessionId: useSimStore.getState().sessionId,
        chaos: IDLE,
        scaleFactor: 1,
        snapshot,
        trace: null,
        packets: [],
        engineState: state,
        ...overrides,
      },
    } as MessageEvent);
  }

  it("does not auto-resume when ready arrives after pause or replay selection", () => {
    const { worker, start } = startWorker();
    emit(worker, start, 1);
    emit(worker, start, 2);
    useSimStore.getState().seekToTick(1);
    worker.postMessage.mockClear();
    worker.onmessage?.({ data: { type: "ready" } } as MessageEvent);
    expect(worker.postMessage).not.toHaveBeenCalled();
    expect(useSimStore.getState().running).toBe(false);
    expect(useSimStore.getState().selectedFrameIndex).toBe(0);
    expect(simSnapshotRef.current?.tick).toBe(1);
  });

  it("does not auto-resume when ready arrives after a plain pause", () => {
    const { worker } = startWorker();
    useSimStore.getState().pauseSimulation();
    worker.postMessage.mockClear();
    worker.onmessage?.({ data: { type: "ready" } } as MessageEvent);
    expect(worker.postMessage).not.toHaveBeenCalled();
    expect(useSimStore.getState().running).toBe(false);
    expect(useSimStore.getState().paused).toBe(true);
  });

  it("rejects stale epochs, revisions, duplicate ticks and replay-in-flight snapshots", () => {
    const { worker, start } = startWorker();
    emit(worker, start, 1);
    expect(simSnapshotRef.current?.tick).toBe(1);
    emit(worker, start, 2, { epoch: (start.epoch ?? 0) + 1 });
    emit(worker, start, 2, { topologyRevision: "stale-revision" });
    emit(worker, start, 1);
    expect(simSnapshotRef.current?.tick).toBe(1);
    emit(worker, start, 2);
    expect(simSnapshotRef.current?.tick).toBe(2);

    useSimStore.getState().seekToTick(1);
    const selectedPackets = useSimStore.getState().packetEvents;
    emit(worker, start, 3);
    expect(simSnapshotRef.current?.tick).toBe(1);
    expect(useSimStore.getState().packetEvents).toBe(selectedPackets);
  });

  it("steps forward/back through replay synchronously with forced trace/packet publication", () => {
    const { worker, start } = startWorker();
    emit(worker, start, 1);
    emit(worker, start, 2);
    emit(worker, start, 3);
    useSimStore.getState().seekToTick(1);
    const firstTrace = useSimStore.getState().latestTrace?.traceId;

    useSimStore.getState().stepSimulation(1);
    expect(simSnapshotRef.current?.tick).toBe(2);
    expect(useSimStore.getState().tick).toBe(2);
    expect(useSimStore.getState().replayTick).toBe(2);
    expect(useSimStore.getState().latestTrace?.traceId).not.toBe(firstTrace);
    expect(useSimStore.getState().packetEvents[0]?.traceId).toBe(useSimStore.getState().latestTrace?.traceId);

    useSimStore.getState().stepBackSimulation();
    expect(simSnapshotRef.current?.tick).toBe(1);
    expect(useSimStore.getState().replayTick).toBe(1);
    expect(useSimStore.getState().latestTrace?.traceId).toBe(firstTrace);
  });

  it("force-publishes a paused worker step even between 10Hz UI syncs", () => {
    const { worker, start } = startWorker();
    // Telemetry is throttled to 10Hz by design (UI_SYNC_MS = 100). Let the
    // first sync window elapse so tick 1 is a legitimate published baseline;
    // tick 2 then arrives inside the next window and stays HUD-throttled.
    vi.advanceTimersByTime(100);
    emit(worker, start, 1);
    emit(worker, start, 2);
    expect(useSimStore.getState().tick).toBe(1);
    useSimStore.getState().stepSimulation(1);
    const step = worker.postMessage.mock.calls
      .map((call) => call[0] as SimulationWorkerRequest)
      .find((message) => message.type === "step");
    if (!step || step.type !== "step" || !step.requestId) throw new Error("step request missing");
    emit(worker, start, 3, { requestId: step.requestId });
    expect(simSnapshotRef.current?.tick).toBe(3);
    expect(useSimStore.getState().tick).toBe(3);
    expect(useSimStore.getState().liveTick).toBe(3);
    expect(useSimStore.getState().frames.at(-1)?.tick).toBe(3);
    expect(useSimStore.getState().latestTrace?.traceId).toBe(
      useSimStore.getState().packetEvents[0]?.traceId,
    );
  });

  it("restores the exact live head in the worker on return-to-live", () => {
    const { worker, start } = startWorker();
    emit(worker, start, 1);
    emit(worker, start, 2);
    emit(worker, start, 3);
    useSimStore.getState().seekToTick(1);
    worker.postMessage.mockClear();
    useSimStore.getState().returnToLive();
    const restore = worker.postMessage.mock.calls
      .map((call) => call[0] as SimulationWorkerRequest)
      .find((message) => message.type === "restore");
    expect(restore).toMatchObject({ type: "restore", engineState: { tick: 3 } });
    expect(simSnapshotRef.current?.tick).toBe(3);
    expect(useSimStore.getState().liveTick).toBe(3);
    expect(useSimStore.getState().replayTick).toBeNull();
  });

  it("failover preserves a coherent selected replay frame and restores live state afterward", () => {
    const { worker, start } = startWorker();
    emit(worker, start, 1);
    vi.advanceTimersByTime(100);
    emit(worker, start, 2);
    vi.advanceTimersByTime(100);
    emit(worker, start, 3);
    useSimStore.getState().seekToTick(1);
    worker.onerror?.(new Event("worker-error"));
    expect(useSimStore.getState().useWorker).toBe(false);
    expect(useSimStore.getState().selectedFrameIndex).toBe(0);
    expect(useSimStore.getState().frames).toHaveLength(3);
    expect(simSnapshotRef.current?.tick).toBe(1);
    expect(useSimStore.getState().running).toBe(false);

    useSimStore.getState().returnToLive();
    vi.advanceTimersByTime(50);
    expect(simSnapshotRef.current?.tick).toBe(4);
  });

  it("failover while paused retains the live snapshot and does not start the fallback clock", () => {
    const { worker, start } = startWorker();
    emit(worker, start, 1);
    emit(worker, start, 2);
    useSimStore.getState().pauseSimulation();
    worker.onerror?.(new Event("worker-error"));
    vi.advanceTimersByTime(200);
    expect(simSnapshotRef.current?.tick).toBe(2);
    expect(useSimStore.getState().paused).toBe(true);
    useSimStore.getState().resumeSimulation();
    vi.advanceTimersByTime(50);
    expect(simSnapshotRef.current?.tick).toBe(3);
  });

  it("destructive reset clears live/replay cursors and every session surface", () => {
    const { worker, start } = startWorker();
    emit(worker, start, 1);
    emit(worker, start, 2);
    useSimStore.getState().seekToTick(1);
    useSimStore.getState().resetEngine();
    const state = useSimStore.getState();
    expect(state.started).toBe(false);
    expect(state.liveTick).toBe(0);
    expect(state.replayTick).toBeNull();
    expect(state.selectedFrameIndex).toBeNull();
    expect(state.frames).toEqual([]);
    expect(state.history).toEqual([]);
    expect(state.latestTrace).toBeNull();
    expect(state.packetEvents).toEqual([]);
    expect(simSnapshotRef.current).toBeNull();
  });
});

describe("revision partitioning", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 0 });
    vi.spyOn(performance, "now").mockImplementation(() => Date.now());
    vi.stubGlobal("window", {});
    useFallback();
    resetSim();
  });

  afterEach(() => {
    resetSim();
    vi.clearAllTimers();
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("publishes trace and packet IDs from the same frame between sample ticks", () => {
    useSimStore.getState().startSimulation(() => CHAIN);
    vi.advanceTimersByTime(21 * 50);
    expect(simSnapshotRef.current?.tick).toBe(21);
    expect(useSimStore.getState().latestTrace?.sampledAtTick).toBe(20);
    expect(useSimStore.getState().packetEvents.every((packet) => packet.tick === 20)).toBe(true);
    expect(useSimStore.getState().packetEvents[0]?.traceId).toBe(
      useSimStore.getState().latestTrace?.traceId,
    );
    useSimStore.getState().pauseSimulation();
    useSimStore.getState().stepSimulation(1);
    expect(useSimStore.getState().latestTrace?.sampledAtTick).toBe(22);
    expect(useSimStore.getState().packetEvents.every((packet) => packet.tick === 22)).toBe(true);
  });

  it("steps backward and forward on the fallback with synchronized ref/store cursors", () => {
    useSimStore.getState().startSimulation(() => CHAIN);
    vi.advanceTimersByTime(150);
    useSimStore.getState().pauseSimulation();
    useSimStore.getState().stepBackSimulation();
    expect(simSnapshotRef.current?.tick).toBe(2);
    expect(useSimStore.getState().tick).toBe(2);
    expect(useSimStore.getState().liveTick).toBe(3);
    expect(useSimStore.getState().replayTick).toBe(2);
    useSimStore.getState().stepSimulation(1);
    expect(simSnapshotRef.current?.tick).toBe(3);
    expect(useSimStore.getState().selectedFrameIndex).not.toBeNull();
    expect(useSimStore.getState().latestTrace?.traceId).toBe(
      useSimStore.getState().packetEvents[0]?.traceId,
    );
  });

  it.each(["clientRps", "resourceId", "latency"] as const)(
    "splits the ring and resets cursors when %s changes",
    (field) => {
      let topology: GraphTopology = { nodes: [node("svc", { clientRps: 100 })], edges: [] };
      useSimStore.getState().startSimulation(() => topology);
      vi.advanceTimersByTime(150);
      const previousRevision = useSimStore.getState().topologyRevision;
      expect(useSimStore.getState().frames.length).toBeGreaterThan(0);
      if (field === "clientRps") topology = { nodes: [node("svc", { clientRps: 200 })], edges: [] };
      if (field === "resourceId") topology = { nodes: [node("svc", { resourceId: "api_gateway", clientRps: 100 })], edges: [] };
      if (field === "latency") topology = { nodes: [node("svc", { clientRps: 100, baseP50Ms: 50 })], edges: [] };
      useSimStore.getState().syncTopology();
      expect(useSimStore.getState().topologyRevision).not.toBe(previousRevision);
      expect(useSimStore.getState().frames).toEqual([]);
      expect(useSimStore.getState().history).toEqual([]);
      expect(useSimStore.getState().liveTick).toBe(0);
      expect(simSnapshotRef.current).toBeNull();
      vi.advanceTimersByTime(50);
      expect(simSnapshotRef.current?.tick).toBe(1);
    },
  );

  it("partitions on global scale changes instead of appending incompatible frames", () => {
    useSimStore.getState().startSimulation(() => CHAIN);
    vi.advanceTimersByTime(100);
    useSimStore.getState().setScale(2);
    expect(useSimStore.getState().frames).toEqual([]);
    expect(useSimStore.getState().scaleFactor).toBe(2);
    vi.advanceTimersByTime(50);
    expect(simSnapshotRef.current?.tick).toBe(1);
    expect(simSnapshotRef.current?.scaleFactor).toBe(2);
  });
});

describe("worker/fallback trace and packet parity", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 0 });
    vi.spyOn(performance, "now").mockImplementation(() => Date.now());
    vi.stubGlobal("window", {});
    resetSim();
  });

  afterEach(() => {
    resetSim();
    vi.clearAllTimers();
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("matches snapshot, session, trace, span and HTTP outcome for the same 20 ticks", async () => {
    const topology: GraphTopology = {
      nodes: [
        node("svc", { clientRps: 1000, baseThroughputRps: 5000 }),
        node("db", { resourceId: "postgres_db" }),
      ],
      edges: [edge("svc-db", "svc", "db")],
    };
    const chaos: ChaosState = {
      ...IDLE,
      active: true,
      kind: "packet_loss",
      targetNodeIds: ["svc"],
      startedAtTick: 0,
    };

    useFallback();
    useSimStore.getState().startSimulation(() => topology);
    useSimStore.getState().setChaos(chaos);
    vi.advanceTimersByTime(20 * 50);
    const fallbackSnapshot = simSnapshotRef.current;
    const fallbackTrace = useSimStore.getState().latestTrace;
    const fallbackPackets = useSimStore.getState().packetEvents;
    const fallbackSession = useSimStore.getState().sessionId;
    expect(fallbackSnapshot?.tick).toBe(20);
    expect(fallbackPackets.length).toBeGreaterThan(0);
    useSimStore.getState().stopSimulation();

    const posted: SimulationWorkerResponse[] = [];
    const scope = {
      postMessage: (message: SimulationWorkerResponse) => posted.push(message),
      onmessage: null as ((event: MessageEvent<SimulationWorkerRequest>) => void) | null,
    };
    vi.stubGlobal("self", scope);
    vi.resetModules();
    await import("@/workers/simulation.worker");
    const send = (message: SimulationWorkerRequest) => scope.onmessage?.({ data: message } as MessageEvent<SimulationWorkerRequest>);
    send({
      type: "start",
      epoch: 9,
      topologyRevision: computeTopologyRevision(topology),
      topology,
      chaos,
      sessionId: fallbackSession,
      scaleFactor: 1,
    });
    send({ type: "pause" });
    const snapshotsBeforeStale = posted.filter((message) => message.type === "snapshot").length;
    send({ type: "step", epoch: 8, topologyRevision: computeTopologyRevision(topology), requestId: "stale-epoch" });
    send({ type: "step", epoch: 9, topologyRevision: "stale-revision", requestId: "stale-revision" });
    expect(posted.filter((message) => message.type === "snapshot")).toHaveLength(snapshotsBeforeStale);
    for (let tick = 1; tick <= 20; tick += 1) {
      send({ type: "step", epoch: 9, topologyRevision: computeTopologyRevision(topology), requestId: `parity-${tick}` });
    }
    const workerSnapshot = posted
      .filter((message): message is Extract<SimulationWorkerResponse, { type: "snapshot" }> => message.type === "snapshot")
      .at(-1);
    if (!workerSnapshot) throw new Error("worker snapshot missing");
    expect(workerSnapshot.snapshot).toEqual(fallbackSnapshot);
    expect(workerSnapshot.sessionId).toBe(fallbackSession);
    expect(workerSnapshot.trace).toEqual(fallbackTrace);
    expect(workerSnapshot.packets).toEqual(fallbackPackets);
    for (const packet of workerSnapshot.packets) {
      const span = workerSnapshot.trace?.spans.find((candidate) => candidate.spanId === packet.spanId);
      expect(span).toBeDefined();
      expect(span?.httpStatus).toBe(packet.httpStatus);
      expect(span?.status).toBe(packet.status === "ok" ? "ok" : "error");
      expect(span?.attributes["syscraft.drop_reason"]).toBe(packet.dropReason);
    }

    const expected = sampleFrameTelemetry(workerSnapshot.snapshot, topology, {
      sessionId: fallbackSession,
      chaos,
      circuits: workerSnapshot.engineState?.edgeCircuits,
    });
    expect(workerSnapshot.trace).toEqual(expected.trace);
    expect(workerSnapshot.packets).toEqual(expected.packets);
  });
});
