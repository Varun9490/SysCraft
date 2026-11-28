import { create } from "zustand";
import { getCustomResource } from "@/store/customResourceRegistry";
import {
  createInitialEngineState,
  getResourceMeta,
  invalidateResourceMetaCache,
  stepSimulationTick,
  type SimulationEngineState,
} from "@/engine/simulationCore";
import {
  computeTopologyRevision,
  engineStateFromFrame,
  frameFromSnapshot,
  frameIndexAtTick,
  lastFrame,
  packetsForFrame,
  traceForFrame,
} from "@/engine/simulationHistory";
import {
  generatePacketEvents,
  generateTraceWaterfall,
} from "@/engine/traceGenerator";
import {
  HISTORY_RING_CAPACITY,
  RESOURCE_META_SCHEMA_VERSION,
  type ChaosState,
  type EdgeFlow,
  type GraphTopology,
  type HistoryFrame,
  type NodeTelemetry,
  type PacketEvent,
  type ResourceMetadataEnvelope,
  type ResolvedResourceMeta,
  type SimSpeed,
  type SimTickSnapshot,
  type TraceWaterfall,
} from "@/types/simulation";
import type { SimulationWorkerRequest, SimulationWorkerResponse } from "@/workers/simulation.worker";
import { saveSimRecording } from "./db";

/**
 * Live simulation telemetry + DVR store (Phase 2).
 *
 * Telemetry separation contract (see AGENTS.md §3):
 * - `simSnapshotRef` (module mutable) receives EVERY 20Hz worker/fallback tick
 *   and is read directly by TrafficParticleLayer's requestAnimationFrame loop.
 * - Zustand telemetry syncs at most every 100ms (10Hz).
 * - `frames` is a typed 300-tick DVR ring. A selected frame drives snapshot,
 *   edges, particles, traces and HUDs through `simSnapshotRef`.
 *
 * Lifecycle contract:
 * - `pauseSimulation` is state-retaining: Worker keeps its queues/cache/circuits;
 *   the fallback clears only the interval. `resumeSimulation` reuses that state.
 * - `stopSimulation` is destructive teardown (used on workspace unmount).
 * - `stepSimulation`, `setSpeed`, `setScale` and `seekToTick` work while paused.
 */

export const simSnapshotRef: { current: SimTickSnapshot | null } = { current: null };

export const UI_SYNC_MS = 100;
export const FALLBACK_TICK_MS = 50;
export const HISTORY_CAP = 600;
export const HISTORY_WINDOW_MS = 60_000;
// Must match TRACE_EVERY_TICKS in simulation.worker.ts without importing that
// Worker-only module into the main-thread bundle.
export const FALLBACK_TRACE_EVERY_TICKS = 20;
export const SIM_SPEEDS: readonly SimSpeed[] = [0.25, 1, 2];

export const DEFAULT_CHAOS: ChaosState = {
  active: false,
  kind: "none",
  capacityPenalty: 0,
  latencyPenaltyMs: 0,
  targetNodeIds: [],
  targetRegion: null,
  startedAtTick: 0,
};

interface SimState {
  running: boolean;
  /** A session exists; true while running AND while state-retaining paused. */
  started: boolean;
  paused: boolean;
  useWorker: boolean;
  workerReady: boolean;
  workerError: string | null;
  tick: number;
  nodeTelemetry: Record<string, NodeTelemetry>;
  edgeFlows: Record<string, EdgeFlow>;
  /** Legacy 10Hz sparkline window (60s), kept for consumers we do not own. */
  history: SimTickSnapshot[];
  /** Typed 300-tick DVR ring: every tick carries session/revision/faults/state. */
  frames: HistoryFrame[];
  selectedFrameIndex: number | null;
  sessionId: string;
  topologyRevision: string;
  resourceMetaVersion: number;
  resourceMetaRevision: string;
  speed: SimSpeed;
  scaleFactor: number;
  chaos: ChaosState;
  globalRps: number;
  globalP99Ms: number;
  globalErrorRate: number;
  /** Honest, explicitly named aggregates. */
  worstNodeP99Ms: number;
  nodeErrorRatio: number;
  requestRps: number;
  requestErrorRate: number;
  totalCostPerHourUsd: number;
  latestTrace: TraceWaterfall | null;
  packetEvents: PacketEvent[];
  selectedPacketId: string | null;
  xRayArmed: boolean;
  recording: boolean;
  recordedCount: number;

  startSimulation: (getTopology: () => GraphTopology) => void;
  /** State-retaining pause/resume (never clears queues/cache/circuits). */
  pauseSimulation: () => void;
  resumeSimulation: () => void;
  /** Compute exactly one tick while paused. */
  stepSimulation: () => void;
  setSpeed: (speed: SimSpeed) => void;
  setScale: (scaleFactor: number) => void;
  /** Seek by simulation tick; lands on the newest frame at or before it. */
  seekToTick: (tick: number) => void;
  selectFrameIndex: (index: number | null) => void;
  returnToLive: () => void;
  setSelectedPacket: (packetId: string | null) => void;
  armXRay: (armed: boolean) => void;
  refreshPackets: () => void;
  stopSimulation: () => void;
  syncTopology: () => void;
  setChaos: (partial: Partial<ChaosState>) => void;
  clearChaos: () => void;
  generateTrace: (topology: GraphTopology) => void;
  resetEngine: () => void;
  clearHistory: () => void;
  startRecording: () => void;
  stopRecordingAndSave: (name: string) => Promise<boolean>;
}

type TopologyProvider = () => GraphTopology;

let worker: Worker | null = null;
let fallbackTimer: ReturnType<typeof setInterval> | null = null;
let fallbackOwner: object | null = null;
let topologyProvider: TopologyProvider | null = null;
let engineState: SimulationEngineState = createInitialEngineState();
let lastUiSyncMs = 0;
let recordedTicks: SimTickSnapshot[] = [];
let currentChaos: ChaosState = { ...DEFAULT_CHAOS };
/** Invalidated on every start, stop, and failover to reject stale callbacks. */
let sessionGeneration = 0;
let sessionId = "session-0";
let topologyRevision = "topo-0";
let resourceEnvelope: ResourceMetadataEnvelope | undefined;
let resourceMetaRevision = "meta-0";
let speed: SimSpeed = 1;
let scaleFactor = 1;
/** Frames are buffered at 20Hz but published with the 10Hz UI sync. */
let framesBuffer: HistoryFrame[] = [];
/** True between pause and resume/step; used to avoid publishing stale ticks. */
let paused = false;

function createWorker(): Worker | null {
  if (typeof window === "undefined") return null;
  try {
    return new Worker(
      new URL("../workers/simulation.worker.ts", import.meta.url),
      { type: "module" },
    );
  } catch {
    return null;
  }
}

function detachWorker(candidate: Worker | null): void {
  if (!candidate) return;
  if (worker === candidate) worker = null;
  candidate.onmessage = null;
  candidate.onerror = null;
  candidate.onmessageerror = null;
  try {
    candidate.terminate();
  } catch {
    /* already torn down */
  }
}

function currentTopology(): GraphTopology {
  if (topologyProvider) {
    try {
      return topologyProvider();
    } catch {
      return { nodes: [], edges: [] };
    }
  }
  return { nodes: [], edges: [] };
}

/**
 * Resolve versioned physics for every resourceId on the main thread. The
 * Worker receives this envelope instead of consulting the browser registry.
 * A changed revision invalidates the engine's metadata cache.
 */
export function resolveResourceMetadata(topology: GraphTopology): ResourceMetadataEnvelope {
  const ids = [...new Set(topology.nodes.map((node) => String(node.resourceId)))].sort();
  const resources: ResolvedResourceMeta[] = ids.map((id) => {
    const meta = getResourceMeta(id);
    return {
      id,
      name: getCustomResource(id)?.name ?? id,
      category: meta.category,
      storageEngine: meta.storageEngine,
      costPerHourUsd: meta.costPerHourUsd,
      version: RESOURCE_META_SCHEMA_VERSION,
    };
  });
  const serialized = resources.map((r) => `${r.id}:${r.category}:${r.storageEngine}:${r.costPerHourUsd}`).join("|");
  let hash = 2166136261;
  for (let i = 0; i < serialized.length; i += 1) {
    hash ^= serialized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const revision = `meta-${RESOURCE_META_SCHEMA_VERSION}-${(hash >>> 0).toString(16)}`;
  if (revision !== resourceMetaRevision) {
    resourceMetaRevision = revision;
    invalidateResourceMetaCache();
  }
  resourceEnvelope = { version: RESOURCE_META_SCHEMA_VERSION, revision, resources };
  return resourceEnvelope;
}

export function fallbackTickIntervalForSpeed(value: SimSpeed): number {
  const safe = value === 0.25 || value === 2 ? value : 1;
  return Math.max(5, Math.round(FALLBACK_TICK_MS / safe));
}

function cloneEngineState(state: SimulationEngineState): SimulationEngineState {
  return {
    tick: state.tick,
    elapsedSeconds: state.elapsedSeconds,
    queueDepths: { ...state.queueDepths },
    edgeCircuits: Object.fromEntries(
      Object.entries(state.edgeCircuits).map(([id, circuit]) => [id, { ...circuit }]),
    ),
    cacheEffectiveHit: { ...state.cacheEffectiveHit },
  };
}

export const useSimStore = create<SimState>()((set, get) => {
  function publishFrameState(frame: HistoryFrame | null, topology: GraphTopology): void {
    if (!frame) return;
    const snap = frame.snapshot;
    const packets = packetsForFrame(frame, topology);
    set({
      tick: snap.tick,
      nodeTelemetry: snap.nodes,
      edgeFlows: snap.edges,
      globalRps: snap.globalRps,
      globalP99Ms: snap.globalP99Ms,
      globalErrorRate: snap.globalErrorRate,
      worstNodeP99Ms: snap.worstNodeP99Ms,
      nodeErrorRatio: snap.nodeErrorRatio,
      requestRps: snap.requestRps,
      requestErrorRate: snap.requestErrorRate,
      totalCostPerHourUsd: snap.totalCostPerHourUsd,
      latestTrace: traceForFrame(frame, topology) ?? get().latestTrace,
      packetEvents: packets,
    });
  }

  function handleSnapshot(
    snapshot: SimTickSnapshot,
    trace: TraceWaterfall | null,
    generation: number,
    engineFrame?: SimulationEngineState | null,
  ): void {
    if (generation !== sessionGeneration || !get().started) return;
    simSnapshotRef.current = snapshot;
    if (get().recording) {
      recordedTicks.push(snapshot);
      if (recordedTicks.length > 3600) recordedTicks.shift();
    }

    // Replay owns every surface while a frame is selected.
    if (get().selectedFrameIndex !== null) return;

    const topology = currentTopology();
    const frame = frameFromSnapshot({
      snapshot,
      sessionId,
      topologyRevision,
      chaos: currentChaos,
      engineState: engineFrame ?? cloneEngineState(engineState),
      trace: trace ?? null,
    });
    framesBuffer = [...framesBuffer, frame];
    if (framesBuffer.length > HISTORY_RING_CAPACITY) {
      framesBuffer = framesBuffer.slice(framesBuffer.length - HISTORY_RING_CAPACITY);
    }

    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (!trace && now - lastUiSyncMs < UI_SYNC_MS) return;
    lastUiSyncMs = now;

    const state = get();
    const nextHistory = [...state.history, snapshot];
    if (nextHistory.length > HISTORY_CAP) {
      nextHistory.splice(0, nextHistory.length - HISTORY_CAP);
    }
    set({
      tick: snapshot.tick,
      nodeTelemetry: snapshot.nodes,
      edgeFlows: snapshot.edges,
      history: nextHistory,
      frames: framesBuffer,
      globalRps: snapshot.globalRps,
      globalP99Ms: snapshot.globalP99Ms,
      globalErrorRate: snapshot.globalErrorRate,
      worstNodeP99Ms: snapshot.worstNodeP99Ms,
      nodeErrorRatio: snapshot.nodeErrorRatio,
      requestRps: snapshot.requestRps,
      requestErrorRate: snapshot.requestErrorRate,
      totalCostPerHourUsd: snapshot.totalCostPerHourUsd,
      latestTrace: trace ?? state.latestTrace,
      packetEvents: trace
        ? generatePacketEvents(snapshot, topology, { sessionId, chaos: currentChaos })
        : state.packetEvents,
      recordedCount: recordedTicks.length,
    });
  }

  function stopFallbackLoop(): void {
    fallbackOwner = null;
    if (fallbackTimer !== null) {
      clearInterval(fallbackTimer);
      fallbackTimer = null;
    }
  }

  function startFallbackLoop(): void {
    if (fallbackTimer !== null || !get().started || get().useWorker || paused) return;
    const generation = sessionGeneration;
    const owner = {};
    fallbackOwner = owner;
    fallbackTimer = setInterval(() => {
      if (
        fallbackOwner !== owner ||
        generation !== sessionGeneration ||
        !get().started ||
        get().useWorker ||
        paused
      ) {
        return;
      }
      const topology = currentTopology();
      const envelope = resolveResourceMetadata(topology);
      const result = stepSimulationTick(topology, currentChaos, engineState, {
        scaleFactor,
        resourceMetadata: envelope,
      });
      engineState = result.nextState;
      const trace = result.snapshot.tick % FALLBACK_TRACE_EVERY_TICKS === 0
        ? generateTraceWaterfall(result.snapshot, topology, { sessionId, chaos: currentChaos })
        : null;
      handleSnapshot(result.snapshot, trace, generation, engineState);
    }, fallbackTickIntervalForSpeed(speed));
  }

  function failoverWorker(candidate: Worker): void {
    if (worker !== candidate || !get().started || !get().useWorker) return;
    sessionGeneration += 1;
    detachWorker(candidate);
    stopFallbackLoop();
    // The worker's private engine state cannot be cloned. Reset explicitly so
    // fallback queues/cache/circuits never inherit an unknown tick state.
    engineState = createInitialEngineState();
    simSnapshotRef.current = null;
    framesBuffer = [];
    lastUiSyncMs = 0;
    set({
      useWorker: false,
      workerReady: false,
      frames: [],
      workerError: "Simulation worker failed; running on main-thread fallback.",
    });
    startFallbackLoop();
  }

  function postToWorker(message: SimulationWorkerRequest, candidate: Worker | null = worker): boolean {
    if (!candidate) return false;
    try {
      candidate.postMessage(message);
      return true;
    } catch {
      if (candidate === worker) failoverWorker(candidate);
      return false;
    }
  }

  /** State-retaining pause — no engine reset, no snapshot clearing. */
  function pauseEngine(): void {
    paused = true;
    if (worker && get().useWorker) postToWorker({ type: "pause" });
    else stopFallbackLoop();
  }

  function topologyWithMetadata(): GraphTopology {
    const topology = currentTopology();
    const envelope = resolveResourceMetadata(topology);
    return { ...topology, scaleFactor, resourceMetadata: envelope };
  }

  return {
    running: false,
    started: false,
    paused: false,
    useWorker: false,
    workerReady: false,
    workerError: null,
    tick: 0,
    nodeTelemetry: {},
    edgeFlows: {},
    history: [],
    frames: [],
    selectedFrameIndex: null,
    sessionId,
    topologyRevision,
    resourceMetaVersion: RESOURCE_META_SCHEMA_VERSION,
    resourceMetaRevision,
    speed: 1,
    scaleFactor: 1,
    chaos: { ...DEFAULT_CHAOS },
    globalRps: 0,
    globalP99Ms: 0,
    globalErrorRate: 0,
    worstNodeP99Ms: 0,
    nodeErrorRatio: 0,
    requestRps: 0,
    requestErrorRate: 0,
    totalCostPerHourUsd: 0,
    latestTrace: null,
    packetEvents: [],
    selectedPacketId: null,
    xRayArmed: false,
    recording: false,
    recordedCount: 0,

    startSimulation: (getTopology) => {
      topologyProvider = getTopology;

      // A live or paused session is idempotent: resume messages retain state.
      if (get().started) {
        if (get().running) {
          if (worker && get().useWorker) postToWorker({ type: "start" });
          return;
        }
        get().resumeSimulation();
        return;
      }

      lastUiSyncMs = 0;
      const generation = ++sessionGeneration;
      sessionId = `session-${generation}`;
      stopFallbackLoop();
      detachWorker(worker);
      engineState = createInitialEngineState();
      simSnapshotRef.current = null;
      framesBuffer = [];
      paused = false;
      currentChaos = { ...currentChaos, startedAtTick: 0 };
      topologyRevision = computeTopologyRevision(currentTopology());
      const envelope = resolveResourceMetadata(currentTopology());
      set({
        running: true,
        started: true,
        paused: false,
        workerError: null,
        workerReady: false,
        sessionId,
        topologyRevision,
        frames: [],
        resourceMetaVersion: envelope.version,
        resourceMetaRevision,
        chaos: { ...currentChaos },
      });

      const candidate = createWorker();
      if (!candidate) {
        set({ useWorker: false });
        startFallbackLoop();
        return;
      }

      worker = candidate;
      set({ useWorker: true });
      candidate.onmessage = (event: MessageEvent<SimulationWorkerResponse>) => {
        if (worker !== candidate || generation !== sessionGeneration || !get().started) return;
        const message = event.data;
        if (message.type === "ready") {
          set({ workerReady: true, useWorker: true });
          postToWorker({
            type: "start",
            topology: topologyWithMetadata(),
            chaos: { ...currentChaos },
            scaleFactor,
          }, candidate);
          return;
        }
        if (message.type === "snapshot") {
          handleSnapshot(message.snapshot, message.trace, generation, message.engineState);
        }
      };
      candidate.onerror = () => failoverWorker(candidate);
      candidate.onmessageerror = () => failoverWorker(candidate);
      postToWorker({
        type: "start",
        topology: topologyWithMetadata(),
        chaos: { ...currentChaos },
        scaleFactor,
      }, candidate);
    },

    pauseSimulation: () => {
      if (!get().started || !get().running) return;
      pauseEngine();
      set({ running: false, paused: true });
    },

    resumeSimulation: () => {
      if (!get().started) {
        if (topologyProvider) get().startSimulation(topologyProvider);
        return;
      }
      if (get().running && get().selectedFrameIndex === null) return;
      const replayFrame = get().selectedFrameIndex === null
        ? null
        : framesBuffer[get().selectedFrameIndex!] ?? null;
      if (replayFrame?.engineState && worker && get().useWorker) {
        postToWorker({ type: "restore", engineState: replayFrame.engineState });
      }
      paused = false;
      if (worker && get().useWorker) {
        postToWorker({
          type: "start",
          topology: topologyWithMetadata(),
          chaos: { ...currentChaos },
          scaleFactor,
        });
      } else {
        startFallbackLoop();
      }
      set({ running: true, paused: false, selectedFrameIndex: null });
    },

    stepSimulation: () => {
      if (!get().started) return;
      if (get().running) pauseEngine();
      const generation = sessionGeneration;
      const replayFrame = get().selectedFrameIndex === null
        ? null
        : framesBuffer[get().selectedFrameIndex!] ?? null;
      if (replayFrame?.engineState && worker && get().useWorker) {
        postToWorker({ type: "restore", engineState: replayFrame.engineState });
      }
      if (worker && get().useWorker) {
        postToWorker({ type: "step" });
      } else {
        const topology = currentTopology();
        const envelope = resolveResourceMetadata(topology);
        const result = stepSimulationTick(topology, currentChaos, engineState, {
          scaleFactor,
          resourceMetadata: envelope,
        });
        engineState = result.nextState;
        const trace = result.snapshot.tick % FALLBACK_TRACE_EVERY_TICKS === 0
          ? generateTraceWaterfall(result.snapshot, topology, { sessionId, chaos: currentChaos })
          : null;
        handleSnapshot(result.snapshot, trace, generation, engineState);
      }
      set({ running: false, paused: true });
    },

    setSpeed: (value) => {
      const safe = value === 0.25 || value === 2 ? value : 1;
      speed = safe;
      set({ speed: safe });
      if (worker && get().useWorker) postToWorker({ type: "speed", speed: safe });
      if (!get().useWorker && get().running && !paused) {
        stopFallbackLoop();
        startFallbackLoop();
      }
    },

    setScale: (value) => {
      const safe = Number.isFinite(value) ? Math.min(1_000_000, Math.max(0, value)) : 1;
      scaleFactor = safe;
      set({ scaleFactor: safe });
      if (worker && get().useWorker) {
        postToWorker({ type: "topology", topology: topologyWithMetadata(), scaleFactor: safe });
      }
    },

    seekToTick: (tick) => {
      const index = frameIndexAtTick(framesBuffer, tick);
      if (index >= 0) get().selectFrameIndex(index);
    },

    selectFrameIndex: (index) => {
      const frames = framesBuffer;
      if (index === null) {
        get().returnToLive();
        return;
      }
      if (!get().started || frames.length === 0) return;
      const safeIndex = Math.max(0, Math.min(Math.floor(index), frames.length - 1));
      const frame = frames[safeIndex];
      if (!frame) return;
      if (get().running) pauseEngine();
      paused = true;
      const topology = currentTopology();
      engineState = engineStateFromFrame(frame, topology);
      simSnapshotRef.current = frame.snapshot;
      set({ running: false, paused: true, started: true, selectedFrameIndex: safeIndex });
      publishFrameState(frame, topology);
    },

    returnToLive: () => {
      if (get().selectedFrameIndex === null) return;
      const live = lastFrame(framesBuffer);
      if (live) {
        simSnapshotRef.current = live.snapshot;
        publishFrameState(live, currentTopology());
      }
      set({ selectedFrameIndex: null });
      get().resumeSimulation();
    },

    setSelectedPacket: (packetId) => {
      set({ selectedPacketId: packetId, xRayArmed: false });
    },

    armXRay: (armed) => set({ xRayArmed: armed }),

    refreshPackets: () => {
      const frame = get().selectedFrameIndex !== null
        ? framesBuffer[get().selectedFrameIndex!] ?? lastFrame(framesBuffer)
        : lastFrame(framesBuffer);
      if (!frame) return;
      set({ packetEvents: packetsForFrame(frame, currentTopology()) });
    },

    stopSimulation: () => {
      sessionGeneration += 1;
      if (worker) postToWorker({ type: "stop" });
      detachWorker(worker);
      stopFallbackLoop();
      engineState = createInitialEngineState();
      simSnapshotRef.current = null;
      topologyProvider = null;
      lastUiSyncMs = 0;
      paused = false;
      // Destructive stop restores the same defaults the Worker applies.
      speed = 1;
      scaleFactor = 1;
      set({
        running: false,
        started: false,
        paused: false,
        useWorker: false,
        workerReady: false,
        workerError: null,
        speed: 1,
        scaleFactor: 1,
        selectedFrameIndex: null,
        selectedPacketId: null,
        xRayArmed: false,
      });
    },

    syncTopology: () => {
      topologyRevision = computeTopologyRevision(currentTopology());
      const envelope = resolveResourceMetadata(currentTopology());
      set({ topologyRevision, resourceMetaVersion: envelope.version, resourceMetaRevision });
      postToWorker({
        type: "topology",
        topology: topologyWithMetadata(),
        resources: envelope,
        scaleFactor,
      });
    },

    setChaos: (partial) => {
      currentChaos = {
        ...currentChaos,
        ...partial,
        targetNodeIds: partial.targetNodeIds ?? currentChaos.targetNodeIds,
      };
      set({ chaos: { ...currentChaos } });
      postToWorker({ type: "chaos", chaos: { ...currentChaos } });
    },

    clearChaos: () => {
      currentChaos = { ...DEFAULT_CHAOS };
      set({ chaos: { ...DEFAULT_CHAOS } });
      postToWorker({ type: "chaos", chaos: { ...currentChaos } });
    },

    generateTrace: (topology) => {
      const selected = get().selectedFrameIndex !== null
        ? framesBuffer[get().selectedFrameIndex!] ?? null
        : null;
      if (selected) {
        set({ latestTrace: traceForFrame(selected, topology) ?? get().latestTrace });
        return;
      }
      const snapshot = simSnapshotRef.current;
      if (!snapshot) return;
      set({ latestTrace: generateTraceWaterfall(snapshot, topology, { sessionId, chaos: currentChaos }) });
    },

    resetEngine: () => {
      engineState = createInitialEngineState();
      postToWorker({ type: "reset" });
      simSnapshotRef.current = null;
      framesBuffer = [];
      lastUiSyncMs = 0;
      paused = false;
      set({
        tick: 0,
        nodeTelemetry: {},
        edgeFlows: {},
        history: [],
        frames: [],
        selectedFrameIndex: null,
        packetEvents: [],
        selectedPacketId: null,
        globalRps: 0,
        globalP99Ms: 0,
        globalErrorRate: 0,
        worstNodeP99Ms: 0,
        nodeErrorRatio: 0,
        requestRps: 0,
        requestErrorRate: 0,
        totalCostPerHourUsd: 0,
        latestTrace: null,
      });
    },

    clearHistory: () => {
      framesBuffer = [];
      set({ history: [], frames: [], selectedFrameIndex: null, packetEvents: [] });
    },

    startRecording: () => {
      recordedTicks = [];
      set({ recording: true, recordedCount: 0 });
    },

    stopRecordingAndSave: async (name) => {
      const ticks = [...recordedTicks];
      const payload = JSON.stringify({ version: 1, ticks });
      const ok = await saveSimRecording(name, payload, ticks.length);
      recordedTicks = [];
      set({ recording: false, recordedCount: 0 });
      return ok;
    },
  };
});
