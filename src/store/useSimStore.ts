import { create } from "zustand";
import {
  getCustomResource,
  getCustomResourceRegistryRevision,
  subscribeToCustomResourceRegistry,
} from "@/store/customResourceRegistry";
import {
  createInitialEngineState,
  getResourceMeta,
  invalidateResourceMetaCache,
  stepSimulationTick,
  type SimulationEngineState,
} from "@/engine/simulationCore";
import {
  cloneEngineState as cloneFrameEngineState,
  computeTopologyRevision,
  engineStateFromFrame,
  frameFromSnapshot,
  frameIndexAtTick,
  isFrameCompatible,
  packetsForFrame,
  sampleFrameTelemetry,
  traceForFrame,
} from "@/engine/simulationHistory";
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
import type {
  SimulationWorkerRequest,
  SimulationWorkerResponse,
  SimulationWorkerSnapshot,
} from "@/workers/simulation.worker";
import { saveSimRecording } from "./db";

/**
 * Live simulation telemetry + DVR store.
 *
 * The live engine/cursor and replay engine/cursor are independent. The mutable
 * snapshot ref is the only 20Hz particle surface; Zustand telemetry publishes
 * at 10Hz, except explicit seek/step operations which always publish at once.
 */

export const simSnapshotRef: { current: SimTickSnapshot | null } = { current: null };

export const UI_SYNC_MS = 100;
export const FALLBACK_TICK_MS = 50;
export const HISTORY_CAP = 600;
export const HISTORY_WINDOW_MS = 60_000;
export const FALLBACK_TRACE_EVERY_TICKS = 20;
export const SIM_SPEEDS: readonly SimSpeed[] = [0.25, 1, 2];
export type SimStepDirection = 1 | -1;

export const DEFAULT_CHAOS: ChaosState = {
  active: false,
  kind: "none",
  capacityPenalty: 0,
  latencyPenaltyMs: 0,
  targetNodeIds: [],
  targetRegion: null,
  startedAtTick: 0,
};

export function simulationStatusLabel(started: boolean, running: boolean, paused: boolean): string {
  if (!started) return "stopped";
  return running ? "live" : paused ? "paused" : "stopped";
}

function emptyMetrics() {
  return {
    tick: 0,
    nodeTelemetry: {} as Record<string, NodeTelemetry>,
    edgeFlows: {} as Record<string, EdgeFlow>,
    globalRps: 0,
    globalP99Ms: 0,
    globalErrorRate: 0,
    worstNodeP99Ms: 0,
    nodeErrorRatio: 0,
    requestRps: 0,
    requestErrorRate: 0,
    entryDemandRps: 0,
    entryAcceptedRps: 0,
    entryServedRps: 0,
    entryFailedRps: 0,
    totalCostPerHourUsd: 0,
    latestTrace: null as TraceWaterfall | null,
    packetEvents: [] as PacketEvent[],
  };
}

interface SimState {
  running: boolean;
  started: boolean;
  paused: boolean;
  useWorker: boolean;
  workerReady: boolean;
  workerError: string | null;
  /** Displayed cursor (live or replay). */
  tick: number;
  /** Independent live/replay cursors; only one is non-null at a time. */
  liveTick: number;
  replayTick: number | null;
  nodeTelemetry: Record<string, NodeTelemetry>;
  edgeFlows: Record<string, EdgeFlow>;
  history: SimTickSnapshot[];
  frames: HistoryFrame[];
  selectedFrameIndex: number | null;
  sessionId: string;
  topologyRevision: string;
  resourceMetaVersion: number;
  resourceMetaRevision: string;
  customResourcesHydrated: boolean;
  speed: SimSpeed;
  scaleFactor: number;
  chaos: ChaosState;
  globalRps: number;
  globalP99Ms: number;
  globalErrorRate: number;
  worstNodeP99Ms: number;
  nodeErrorRatio: number;
  requestRps: number;
  requestErrorRate: number;
  entryDemandRps: number;
  entryAcceptedRps: number;
  entryServedRps: number;
  entryFailedRps: number;
  totalCostPerHourUsd: number;
  latestTrace: TraceWaterfall | null;
  packetEvents: PacketEvent[];
  selectedPacketId: string | null;
  xRayArmed: boolean;
  recording: boolean;
  recordedCount: number;

  startSimulation: (getTopology: () => GraphTopology) => void;
  pauseSimulation: () => void;
  resumeSimulation: () => void;
  stepSimulation: (direction?: SimStepDirection) => void;
  stepBackSimulation: () => void;
  setSpeed: (speed: SimSpeed) => void;
  setScale: (scaleFactor: number) => void;
  seekToTick: (tick: number) => void;
  selectFrameIndex: (index: number | null) => void;
  returnToLive: () => void;
  setSelectedPacket: (packetId: string | null) => void;
  armXRay: (armed: boolean) => void;
  refreshPackets: () => void;
  setCustomResourcesHydrated: (hydrated: boolean) => void;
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

interface PendingWorkerStep {
  requestId: string;
  epoch: number;
  topologyRevision: string;
  baseTick: number;
}

let worker: Worker | null = null;
let fallbackTimer: ReturnType<typeof setInterval> | null = null;
let fallbackOwner: object | null = null;
let topologyProvider: TopologyProvider | null = null;
let engineState: SimulationEngineState = createInitialEngineState();
let liveEngineStateRef: SimulationEngineState | null = null;
let replayEngineState: SimulationEngineState | null = null;
/** Read-only debug hook: engine state retained for the selected replay frame. */
export function peekReplayEngineState(): SimulationEngineState | null {
  return replayEngineState;
}
let liveFrameRef: HistoryFrame | null = null;
let activeTopologyRef: GraphTopology = { nodes: [], edges: [] };
let lastUiSyncMs = 0;
let recordedTicks: SimTickSnapshot[] = [];
let currentChaos: ChaosState = { ...DEFAULT_CHAOS };
let sessionGeneration = 0;
let sessionId = "session-0";
let workerEpoch = 0;
let operationSequence = 0;
let lastAcceptedLiveTick = 0;
let liveTickRef = 0;
let topologyRevision = "topo-0";
let resourceEnvelope: ResourceMetadataEnvelope | undefined;
let resourceMetaRevision = "meta-0";
let observedRegistryRevision = -1;
let speed: SimSpeed = 1;
let scaleFactor = 1;
let framesBuffer: HistoryFrame[] = [];
let paused = false;
let pendingWorkerStep: PendingWorkerStep | null = null;
let resumeAfterReplay = false;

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
  if (!topologyProvider) return { nodes: [], edges: [] };
  try {
    return topologyProvider();
  } catch {
    return { nodes: [], edges: [] };
  }
}

/** Resolve versioned physics and invalidate stale registry fallbacks first. */
export function resolveResourceMetadata(topology: GraphTopology): ResourceMetadataEnvelope {
  const registryRevision = getCustomResourceRegistryRevision();
  if (registryRevision !== observedRegistryRevision) {
    observedRegistryRevision = registryRevision;
    invalidateResourceMetaCache();
  }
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
  const serialized = `${registryRevision}|${resources
    .map((resource) => `${resource.id}:${resource.category}:${resource.storageEngine}:${resource.costPerHourUsd}:${resource.name}`)
    .join("|")}`;
  let hash = 2166136261;
  for (let i = 0; i < serialized.length; i += 1) {
    hash ^= serialized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const revision = `meta-${RESOURCE_META_SCHEMA_VERSION}-r${registryRevision}-${(hash >>> 0).toString(16)}`;
  resourceMetaRevision = revision;
  resourceEnvelope = { version: RESOURCE_META_SCHEMA_VERSION, revision, resources };
  return resourceEnvelope;
}

export function fallbackTickIntervalForSpeed(value: SimSpeed): number {
  const safe = value === 0.25 || value === 2 ? value : 1;
  return Math.max(5, Math.round(FALLBACK_TICK_MS / safe));
}

export function cloneEngineState(state: SimulationEngineState): SimulationEngineState {
  return cloneFrameEngineState(state);
}

export const useSimStore = create<SimState>()((set, get) => {
  function snapshotMetrics(snapshot: SimTickSnapshot) {
    return {
      tick: snapshot.tick,
      nodeTelemetry: snapshot.nodes,
      edgeFlows: snapshot.edges,
      globalRps: snapshot.globalRps,
      globalP99Ms: snapshot.globalP99Ms,
      globalErrorRate: snapshot.globalErrorRate,
      worstNodeP99Ms: snapshot.worstNodeP99Ms,
      nodeErrorRatio: snapshot.nodeErrorRatio,
      requestRps: snapshot.requestRps,
      requestErrorRate: snapshot.requestErrorRate,
      entryDemandRps: snapshot.entryDemandRps ?? 0,
      entryAcceptedRps: snapshot.entryAcceptedRps ?? 0,
      entryServedRps: snapshot.entryServedRps ?? 0,
      entryFailedRps: snapshot.entryFailedRps ?? 0,
      totalCostPerHourUsd: snapshot.totalCostPerHourUsd,
    };
  }

  /** Replay/live frame publication is synchronous and always forced. */
  function publishFrameState(frame: HistoryFrame, replay: boolean): void {
    simSnapshotRef.current = frame.snapshot;
    set({
      ...snapshotMetrics(frame.snapshot),
      liveTick: replay ? liveTickRef : frame.tick,
      replayTick: replay ? frame.tick : null,
      latestTrace: traceForFrame(frame) ?? get().latestTrace,
      packetEvents: packetsForFrame(frame),
    });
  }

  function handleSnapshot(
    snapshot: SimTickSnapshot,
    trace: TraceWaterfall | null,
    generation: number,
    engineFrame?: SimulationEngineState | null,
    metadata: Partial<Pick<SimulationWorkerSnapshot, "epoch" | "topologyRevision" | "requestId" | "chaos" | "sessionId" | "scaleFactor">> = {},
    forcePublish = false,
  ): void {
    if (generation !== sessionGeneration || !get().started) return;
    // Replay owns every surface. No in-flight live snapshot may replace it.
    if (get().selectedFrameIndex !== null) return;
    if (typeof metadata.epoch === "number" && metadata.epoch !== workerEpoch) return;
    if (metadata.topologyRevision && metadata.topologyRevision !== topologyRevision) return;
    if (metadata.sessionId && metadata.sessionId !== sessionId) return;
    if (typeof metadata.scaleFactor === "number" && metadata.scaleFactor !== scaleFactor) return;
    if (pendingWorkerStep) {
      if (metadata.requestId !== pendingWorkerStep.requestId) return;
      if (snapshot.tick !== pendingWorkerStep.baseTick + 1) return;
    } else if (metadata.requestId) {
      return;
    }
    if (snapshot.tick <= lastAcceptedLiveTick) return;
    if (engineFrame && engineFrame.tick !== snapshot.tick) return;

    const nextEngine = engineFrame
      ? cloneEngineState(engineFrame)
      : {
          ...cloneEngineState(engineState),
          tick: snapshot.tick,
          elapsedSeconds: snapshot.timestampMs / 1000,
        };
    engineState = nextEngine;
    liveEngineStateRef = cloneEngineState(nextEngine);
    lastAcceptedLiveTick = snapshot.tick;
    liveTickRef = snapshot.tick;
    simSnapshotRef.current = snapshot;

    if (pendingWorkerStep && metadata.requestId === pendingWorkerStep.requestId) {
      pendingWorkerStep = null;
    }
    if (get().recording) {
      recordedTicks.push(snapshot);
      if (recordedTicks.length > 3600) recordedTicks.shift();
    }

    const frameChaos = metadata.chaos ?? currentChaos;
    const traceTick = snapshot.tick % FALLBACK_TRACE_EVERY_TICKS === 0;
    const publishTelemetry = forcePublish || traceTick || Boolean(trace);
    const frameTelemetry = publishTelemetry
      ? sampleFrameTelemetry(snapshot, activeTopologyRef, {
          sessionId,
          chaos: frameChaos,
          circuits: nextEngine.edgeCircuits,
        })
      : null;
    const frame = frameFromSnapshot({
      snapshot,
      sessionId,
      topologyRevision,
      topology: activeTopologyRef,
      scaleFactor,
      chaos: frameChaos,
      circuits: nextEngine.edgeCircuits,
      packets: frameTelemetry?.packets ?? [],
      engineState: nextEngine,
      trace: frameTelemetry?.trace ?? null,
    });
    liveFrameRef = frame;
    framesBuffer = appendBounded(framesBuffer, frame);

    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (!publishTelemetry && now - lastUiSyncMs < UI_SYNC_MS) return;
    lastUiSyncMs = now;

    const state = get();
    const nextHistory = [...state.history, snapshot];
    if (nextHistory.length > HISTORY_CAP) nextHistory.splice(0, nextHistory.length - HISTORY_CAP);
    set({
      ...snapshotMetrics(snapshot),
      liveTick: snapshot.tick,
      replayTick: null,
      history: nextHistory,
      frames: framesBuffer,
      // Trace and packets publish as one pair so X-Ray identities/outcomes can
      // never come from different frames. Every DVR frame owns its sample inputs.
      latestTrace: publishTelemetry ? frameTelemetry?.trace ?? state.latestTrace : state.latestTrace,
      packetEvents: publishTelemetry ? frameTelemetry?.packets ?? state.packetEvents : state.packetEvents,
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
      ) return;
      const envelope = activeTopologyRef.resourceMetadata ?? resolveResourceMetadata(activeTopologyRef);
      const result = stepSimulationTick(activeTopologyRef, currentChaos, engineState, {
        scaleFactor,
        resourceMetadata: envelope,
      });
      engineState = result.nextState;
      handleSnapshot(result.snapshot, null, generation, result.nextState, {}, false);
    }, fallbackTickIntervalForSpeed(speed));
  }

  function topologyWithMetadata(): GraphTopology {
    const topology = currentTopology();
    const envelope = resolveResourceMetadata(topology);
    const authoritative = { ...topology, scaleFactor, resourceMetadata: envelope };
    activeTopologyRef = authoritative;
    return authoritative;
  }

  function workerIdentity() {
    return { epoch: workerEpoch, topologyRevision };
  }

  function workerStartMessage(): SimulationWorkerRequest {
    return {
      type: "start",
      ...workerIdentity(),
      topology: topologyWithMetadata(),
      chaos: { ...currentChaos, targetNodeIds: [...currentChaos.targetNodeIds] },
      scaleFactor,
      sessionId,
    };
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

  function pauseEngine(): void {
    paused = true;
    pendingWorkerStep = null;
    if (worker && get().useWorker) postToWorker({ type: "pause" });
    else stopFallbackLoop();
  }

  function clearReplayState(): void {
    replayEngineState = null;
    pendingWorkerStep = null;
    resumeAfterReplay = false;
  }

  function resetForRevision(nextTopology: GraphTopology, nextRevision: string): void {
    activeTopologyRef = nextTopology;
    topologyRevision = nextRevision;
    engineState = createInitialEngineState();
    liveEngineStateRef = null;
    liveFrameRef = null;
    framesBuffer = [];
    lastAcceptedLiveTick = 0;
    liveTickRef = 0;
    lastUiSyncMs = 0;
    recordedTicks = [];
    clearReplayState();
    simSnapshotRef.current = null;
    if (currentChaos.active) currentChaos = { ...currentChaos, startedAtTick: 0 };
    set({
      ...emptyMetrics(),
      liveTick: 0,
      replayTick: null,
      frames: [],
      history: [],
      selectedFrameIndex: null,
      selectedPacketId: null,
      xRayArmed: false,
      chaos: { ...currentChaos, targetNodeIds: [...currentChaos.targetNodeIds] },
      recording: false,
      recordedCount: 0,
    });
  }

  function failoverWorker(candidate: Worker): void {
    if (worker !== candidate || !get().started || !get().useWorker) return;
    workerEpoch += 1;
    pendingWorkerStep = null;
    detachWorker(candidate);
    stopFallbackLoop();
    engineState = cloneEngineState(liveEngineStateRef ?? engineState);
    liveTickRef = engineState.tick;
    lastUiSyncMs = 0;
    const replaying = get().selectedFrameIndex !== null;
    if (!replaying) {
      simSnapshotRef.current = liveFrameRef?.snapshot ?? simSnapshotRef.current;
      if (liveFrameRef) publishFrameState(liveFrameRef, false);
    }
    set({
      useWorker: false,
      workerReady: false,
      frames: framesBuffer,
      workerError: "Simulation worker failed; continuing on main-thread fallback.",
      running: replaying ? false : get().running,
      paused: replaying ? true : get().paused,
    });
    if (!replaying && get().running && !paused) startFallbackLoop();
  }

  subscribeToCustomResourceRegistry(() => {
    if (get().started) get().syncTopology();
  });

  return {
    running: false,
    started: false,
    paused: false,
    useWorker: false,
    workerReady: false,
    workerError: null,
    ...emptyMetrics(),
    liveTick: 0,
    replayTick: null,
    history: [],
    frames: [],
    selectedFrameIndex: null,
    sessionId,
    topologyRevision,
    resourceMetaVersion: RESOURCE_META_SCHEMA_VERSION,
    resourceMetaRevision,
    customResourcesHydrated: false,
    speed: 1,
    scaleFactor: 1,
    chaos: { ...DEFAULT_CHAOS },
    selectedPacketId: null,
    xRayArmed: false,
    recording: false,
    recordedCount: 0,

    startSimulation: (getTopology) => {
      topologyProvider = getTopology;
      if (get().started) {
        if (get().running) return;
        get().resumeSimulation();
        return;
      }

      lastUiSyncMs = 0;
      const generation = ++sessionGeneration;
      workerEpoch += 1;
      sessionId = `session-${generation}`;
      stopFallbackLoop();
      detachWorker(worker);
      engineState = createInitialEngineState();
      liveEngineStateRef = null;
      liveFrameRef = null;
      clearReplayState();
      simSnapshotRef.current = null;
      framesBuffer = [];
      lastAcceptedLiveTick = 0;
      liveTickRef = 0;
      paused = false;
      recordedTicks = [];
      currentChaos = { ...currentChaos, startedAtTick: 0 };
      const authoritative = topologyWithMetadata();
      topologyRevision = computeTopologyRevision(authoritative);
      set({
        ...emptyMetrics(),
        running: true,
        started: true,
        paused: false,
        workerError: null,
        workerReady: false,
        liveTick: 0,
        replayTick: null,
        sessionId,
        topologyRevision,
        frames: [],
        history: [],
        resourceMetaVersion: authoritative.resourceMetadata?.version ?? RESOURCE_META_SCHEMA_VERSION,
        resourceMetaRevision: authoritative.resourceMetadata?.revision ?? resourceMetaRevision,
        chaos: { ...currentChaos },
        selectedPacketId: null,
        xRayArmed: false,
        recording: false,
        recordedCount: 0,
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
          // Start was already queued at construction. Ready must never resume a
          // session that the user paused or sought while the worker booted.
          set({ workerReady: true, useWorker: true });
          return;
        }
        handleSnapshot(
          message.snapshot,
          message.trace,
          generation,
          message.engineState,
          message,
          Boolean(message.requestId),
        );
      };
      candidate.onerror = () => failoverWorker(candidate);
      candidate.onmessageerror = () => failoverWorker(candidate);
      postToWorker(workerStartMessage(), candidate);
    },

    pauseSimulation: () => {
      if (!get().started || !get().running || get().selectedFrameIndex !== null) return;
      pauseEngine();
      set({ running: false, paused: true });
    },

    resumeSimulation: () => {
      if (!get().started) {
        if (topologyProvider) get().startSimulation(topologyProvider);
        return;
      }
      if (get().selectedFrameIndex !== null) {
        resumeAfterReplay = true;
        get().returnToLive();
        return;
      }
      if (get().running) return;
      get().syncTopology();
      paused = false;
      if (worker && get().useWorker) postToWorker(workerStartMessage());
      else startFallbackLoop();
      set({ running: true, paused: false, selectedFrameIndex: null, replayTick: null });
    },

    stepSimulation: (direction = 1) => {
      if (!get().started || direction === -1) {
        if (direction === -1) get().stepBackSimulation();
        return;
      }
      if (get().running) pauseEngine();
      const generation = sessionGeneration;
      const selectedIndex = get().selectedFrameIndex;

      if (selectedIndex !== null) {
        const nextIndex = selectedIndex + 1;
        const next = framesBuffer[nextIndex];
        const current = framesBuffer[selectedIndex];
        if (!next || !current || next.tick !== current.tick + 1) return;
        if (!isFrameCompatible(next, sessionId, topologyRevision)) return;
        replayEngineState = engineStateFromFrame(next);
        simSnapshotRef.current = next.snapshot;
        set({ running: false, paused: true, selectedFrameIndex: nextIndex, replayTick: next.tick });
        publishFrameState(next, true);
        return;
      }

      if (worker && get().useWorker) {
        const requestId = `step-${++operationSequence}`;
        pendingWorkerStep = {
          requestId,
          epoch: workerEpoch,
          topologyRevision,
          baseTick: engineState.tick,
        };
        postToWorker({ type: "step", ...workerIdentity(), requestId });
      } else {
        const envelope = activeTopologyRef.resourceMetadata ?? resolveResourceMetadata(activeTopologyRef);
        const result = stepSimulationTick(activeTopologyRef, currentChaos, engineState, {
          scaleFactor,
          resourceMetadata: envelope,
        });
        handleSnapshot(result.snapshot, null, generation, result.nextState, {}, true);
      }
      set({ running: false, paused: true });
    },

    stepBackSimulation: () => {
      if (!get().started) return;
      if (get().running) pauseEngine();
      const selected = get().selectedFrameIndex;
      const index = selected === null ? framesBuffer.length - 2 : selected - 1;
      if (index >= 0) get().selectFrameIndex(index);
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
      if (get().started) get().syncTopology();
    },

    seekToTick: (tick) => {
      const index = frameIndexAtTick(framesBuffer, tick);
      if (index >= 0) get().selectFrameIndex(index);
    },

    selectFrameIndex: (index) => {
      if (index === null) {
        get().returnToLive();
        return;
      }
      if (!get().started || framesBuffer.length === 0) return;
      const safeIndex = Math.max(0, Math.min(Math.floor(index), framesBuffer.length - 1));
      const frame = framesBuffer[safeIndex];
      if (!frame || !isFrameCompatible(frame, sessionId, topologyRevision)) return;
      if (get().selectedFrameIndex === null) resumeAfterReplay = get().running;
      if (get().running) pauseEngine();
      paused = true;
      pendingWorkerStep = null;
      set({ running: false, paused: true, started: true, selectedFrameIndex: safeIndex });
      publishFrameState(frame, true);
    },

    returnToLive: () => {
      if (get().selectedFrameIndex === null) return;
      const live = liveFrameRef;
      const restored = liveEngineStateRef
        ? cloneEngineState(liveEngineStateRef)
        : live
          ? engineStateFromFrame(live)
          : createInitialEngineState();
      engineState = restored;
      liveEngineStateRef = cloneEngineState(restored);
      replayEngineState = null;
      pendingWorkerStep = null;
      if (worker && get().useWorker) {
        postToWorker({ type: "restore", ...workerIdentity(), engineState: restored });
      }
      if (live) publishFrameState(live, false);
      const shouldResume = resumeAfterReplay;
      resumeAfterReplay = false;
      set({ selectedFrameIndex: null, replayTick: null, tick: live?.tick ?? engineState.tick });
      if (shouldResume) get().resumeSimulation();
      else set({ running: false, paused: true });
    },

    setSelectedPacket: (packetId) => set({ selectedPacketId: packetId, xRayArmed: false }),
    armXRay: (armed) => set({ xRayArmed: armed }),

    refreshPackets: () => {
      const frame = get().selectedFrameIndex !== null
        ? framesBuffer[get().selectedFrameIndex!] ?? null
        : liveFrameRef;
      if (frame) set({ latestTrace: traceForFrame(frame) ?? get().latestTrace, packetEvents: packetsForFrame(frame) });
    },

    setCustomResourcesHydrated: (hydrated) => {
      if (hydrated) {
        observedRegistryRevision = -1;
        invalidateResourceMetaCache();
        if (get().started) get().syncTopology();
      }
      set({ customResourcesHydrated: hydrated });
    },

    stopSimulation: () => {
      sessionGeneration += 1;
      workerEpoch += 1;
      if (worker) postToWorker({ type: "stop" });
      detachWorker(worker);
      stopFallbackLoop();
      engineState = createInitialEngineState();
      liveEngineStateRef = null;
      liveFrameRef = null;
      activeTopologyRef = { nodes: [], edges: [] };
      framesBuffer = [];
      resourceEnvelope = undefined;
      replayEngineState = null;
      pendingWorkerStep = null;
      resumeAfterReplay = false;
      simSnapshotRef.current = null;
      topologyProvider = null;
      lastUiSyncMs = 0;
      lastAcceptedLiveTick = 0;
      liveTickRef = 0;
      paused = false;
      recordedTicks = [];
      speed = 1;
      scaleFactor = 1;
      currentChaos = { ...DEFAULT_CHAOS };
      sessionId = `session-${sessionGeneration}`;
      topologyRevision = "topo-0";
      resourceMetaRevision = "meta-0";
      set({
        ...emptyMetrics(),
        running: false,
        started: false,
        paused: false,
        useWorker: false,
        workerReady: false,
        workerError: null,
        sessionId,
        topologyRevision,
        resourceMetaVersion: RESOURCE_META_SCHEMA_VERSION,
        resourceMetaRevision,
        liveTick: 0,
        replayTick: null,
        speed: 1,
        scaleFactor: 1,
        history: [],
        frames: [],
        selectedFrameIndex: null,
        selectedPacketId: null,
        xRayArmed: false,
        chaos: { ...DEFAULT_CHAOS },
        recording: false,
        recordedCount: 0,
      });
    },

    syncTopology: () => {
      const topology = currentTopology();
      const envelope = resolveResourceMetadata(topology);
      const authoritative = { ...topology, scaleFactor, resourceMetadata: envelope };
      const nextRevision = computeTopologyRevision(authoritative);
      const changed = nextRevision !== topologyRevision;
      if (changed && get().started) resetForRevision(authoritative, nextRevision);
      else {
        activeTopologyRef = authoritative;
        topologyRevision = nextRevision;
      }
      set({
        topologyRevision: nextRevision,
        resourceMetaVersion: envelope.version,
        resourceMetaRevision: envelope.revision,
      });
      if (worker && get().useWorker && get().started) {
        postToWorker({
          type: "topology",
          ...workerIdentity(),
          topology: authoritative,
          resources: envelope,
          scaleFactor,
        });
        if (changed) postToWorker({ type: "chaos", chaos: { ...currentChaos } });
      }
    },

    setChaos: (partial) => {
      currentChaos = {
        ...currentChaos,
        ...partial,
        targetNodeIds: [...(partial.targetNodeIds ?? currentChaos.targetNodeIds)],
      };
      set({ chaos: { ...currentChaos, targetNodeIds: [...currentChaos.targetNodeIds] } });
      postToWorker({ type: "chaos", chaos: { ...currentChaos, targetNodeIds: [...currentChaos.targetNodeIds] } });
    },

    clearChaos: () => {
      currentChaos = { ...DEFAULT_CHAOS };
      set({ chaos: { ...DEFAULT_CHAOS } });
      postToWorker({ type: "chaos", chaos: { ...DEFAULT_CHAOS } });
    },

    generateTrace: (topology) => {
      // Frame-owned topology is authoritative; the argument is kept for the
      // existing action signature used by the trace modal.
      void topology;
      const selected = get().selectedFrameIndex !== null
        ? framesBuffer[get().selectedFrameIndex!] ?? null
        : null;
      if (selected) {
        set({ latestTrace: traceForFrame(selected) ?? get().latestTrace });
        return;
      }
      const frame = liveFrameRef;
      if (!frame) return;
      set({
        latestTrace: sampleFrameTelemetry(frame.snapshot, frame.topology, {
          sessionId: frame.sessionId,
          chaos: frame.chaos,
          circuits: frame.circuits,
          salt: 0,
        }).trace,
      });
    },

    resetEngine: () => {
      get().stopSimulation();
    },

    clearHistory: () => {
      if (get().selectedFrameIndex !== null) get().returnToLive();
      framesBuffer = [];
      liveFrameRef = null;
      replayEngineState = null;
      pendingWorkerStep = null;
      set({ history: [], frames: [], selectedFrameIndex: null, replayTick: null, packetEvents: [] });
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

function appendBounded(frames: readonly HistoryFrame[], frame: HistoryFrame): HistoryFrame[] {
  const next = [...frames, frame];
  if (next.length <= HISTORY_RING_CAPACITY) return next;
  return next.slice(next.length - HISTORY_RING_CAPACITY);
}
