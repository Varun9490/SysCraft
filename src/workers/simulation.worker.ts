/// <reference lib="dom" />
import type {
  ChaosState,
  EngineStateFrame,
  GraphTopology,
  ResourceMetadataEnvelope,
  SimSpeed,
  SimTickSnapshot,
  TraceWaterfall,
} from "@/types/simulation";
import {
  createInitialEngineState,
  stepSimulationTick,
  type SimulationEngineState,
} from "@/engine/simulationCore";
import { generateTraceWaterfall } from "@/engine/traceGenerator";
import { warmSimKernel } from "@/engine/wasm/simKernel";

/**
 * 20Hz discrete-event simulation Web Worker.
 *
 * Main thread protocol (all messages are plain structured-cloneable JSON):
 *   { type: "start", topology?, chaos?, resources?, scaleFactor? }
 *       — resume the loop, retaining engine queues/cache/circuits/tick
 *   { type: "pause" }    — stop ONLY the interval; engine state is retained
 *   { type: "stop" }     — destructive teardown: clear loop, reset engine
 *   { type: "step" }     — compute exactly one tick while paused
 *   { type: "tick-once" }— legacy alias for step
 *   { type: "speed", speed }        — 0.25 / 1 / 2 multiplier
 *   { type: "topology", topology, resources?, scaleFactor? }
 *   { type: "chaos", chaos }
 *   { type: "reset" }    — zero engine state, keep topology
 *
 * Outbound:
 *   { type: "ready" }
 *   { type: "snapshot", snapshot, trace, engineState }
 *
 * `engineState` travels with every snapshot so the DVR ring can store exact
 * replay state. If `new Worker(...)` construction throws (restricted iframe),
 * the main-thread `useSimStore` falls back to `stepSimulationTick` on a 50ms
 * interval with identical pause/step/speed/scale semantics.
 */

export const WORKER_TICK_MS = 50;
export const TRACE_EVERY_TICKS = 20;

export interface SimulationWorkerStart {
  type: "start";
  topology?: GraphTopology;
  chaos?: ChaosState;
  resources?: ResourceMetadataEnvelope;
  scaleFactor?: number;
}

export interface SimulationWorkerPause {
  type: "pause";
}

export interface SimulationWorkerStop {
  type: "stop";
}

export interface SimulationWorkerStep {
  type: "step" | "tick-once";
}

export interface SimulationWorkerSpeed {
  type: "speed";
  speed: SimSpeed;
}

export interface SimulationWorkerTopology {
  type: "topology";
  topology: GraphTopology;
  resources?: ResourceMetadataEnvelope;
  scaleFactor?: number;
}

export interface SimulationWorkerChaos {
  type: "chaos";
  chaos: ChaosState;
}

export interface SimulationWorkerReset {
  type: "reset";
}

/** Restore exact DVR engine state before resuming from a seek. */
export interface SimulationWorkerRestore {
  type: "restore";
  engineState: EngineStateFrame;
}

export type SimulationWorkerRequest =
  | SimulationWorkerStart
  | SimulationWorkerPause
  | SimulationWorkerStop
  | SimulationWorkerStep
  | SimulationWorkerSpeed
  | SimulationWorkerTopology
  | SimulationWorkerChaos
  | SimulationWorkerReset
  | SimulationWorkerRestore;

export interface SimulationWorkerSnapshot {
  type: "snapshot";
  snapshot: SimTickSnapshot;
  trace: TraceWaterfall | null;
  engineState?: SimulationEngineState;
}

export interface SimulationWorkerReady {
  type: "ready";
}

export type SimulationWorkerResponse = SimulationWorkerSnapshot | SimulationWorkerReady;

export function tickIntervalForSpeed(speed: SimSpeed): number {
  const safe = speed === 0.25 || speed === 2 ? speed : 1;
  return Math.max(5, Math.round(WORKER_TICK_MS / safe));
}

const scope = self as unknown as {
  postMessage(message: SimulationWorkerResponse): void;
  onmessage: ((event: MessageEvent<SimulationWorkerRequest>) => void) | null;
};

let topology: GraphTopology = { nodes: [], edges: [] };
let chaos: ChaosState = {
  active: false,
  kind: "none",
  capacityPenalty: 0,
  latencyPenaltyMs: 0,
  targetNodeIds: [],
  targetRegion: null,
  startedAtTick: 0,
};
let resources: ResourceMetadataEnvelope | undefined;
let scaleFactor = 1;
let speed: SimSpeed = 1;
let engineState: SimulationEngineState = createInitialEngineState();
let timer: ReturnType<typeof setInterval> | null = null;
let lastSnapshot: SimTickSnapshot | null = null;

function postSnapshot(attachTrace: boolean): void {
  if (!lastSnapshot) return;
  scope.postMessage({
    type: "snapshot",
    snapshot: lastSnapshot,
    trace: attachTrace ? generateTraceWaterfall(lastSnapshot, topology) : null,
    engineState,
  });
}

function doTick(): void {
  const result = stepSimulationTick(topology, chaos, engineState, { scaleFactor, resourceMetadata: resources });
  engineState = result.nextState;
  lastSnapshot = result.snapshot;
  postSnapshot(result.snapshot.tick % TRACE_EVERY_TICKS === 0);
}

/** Start/resume: deliberately does NOT touch engineState. */
function startLoop(): void {
  if (timer !== null) return;
  timer = setInterval(doTick, tickIntervalForSpeed(speed));
}

/** Pause: clear only the interval. Queues, cache, circuits and tick survive. */
function pauseLoop(): void {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
}

/** Destructive stop: terminate the loop AND the session state. */
function stopLoop(): void {
  pauseLoop();
  engineState = createInitialEngineState();
  lastSnapshot = null;
  resources = undefined;
  scaleFactor = 1;
  speed = 1;
}

function applyTopology(next: GraphTopology, meta?: ResourceMetadataEnvelope, nextScale?: number): void {
  topology = next;
  if (meta) resources = meta;
  if (typeof nextScale === "number" && Number.isFinite(nextScale) && nextScale >= 0) {
    scaleFactor = nextScale;
  }
}

scope.onmessage = (event: MessageEvent<SimulationWorkerRequest>): void => {
  const message = event.data;
  switch (message.type) {
    case "start":
      if (message.topology) applyTopology(message.topology, message.resources, message.scaleFactor);
      else if (message.resources) resources = message.resources;
      if (message.chaos) chaos = message.chaos;
      startLoop();
      break;
    case "pause":
      pauseLoop();
      break;
    case "stop":
      stopLoop();
      break;
    case "step":
    case "tick-once":
      doTick();
      break;
    case "speed":
      speed = message.speed === 0.25 || message.speed === 2 ? message.speed : 1;
      if (timer !== null) {
        pauseLoop();
        startLoop();
      }
      break;
    case "topology":
      applyTopology(message.topology, message.resources, message.scaleFactor);
      break;
    case "chaos":
      chaos = message.chaos;
      break;
    case "reset":
      engineState = createInitialEngineState();
      lastSnapshot = null;
      break;
    case "restore":
      engineState = {
        tick: message.engineState.tick,
        elapsedSeconds: message.engineState.elapsedSeconds,
        queueDepths: { ...message.engineState.queueDepths },
        edgeCircuits: Object.fromEntries(
          Object.entries(message.engineState.edgeCircuits).map(([id, circuit]) => [id, { ...circuit }]),
        ),
        cacheEffectiveHit: { ...message.engineState.cacheEffectiveHit },
      };
      lastSnapshot = null;
      break;
    default:
      break;
  }
};

// Instantiate before announcing readiness so the first 50 ms tick does not pay
// the validation/compilation cost. Failure silently keeps the JS fallback.
warmSimKernel();
scope.postMessage({ type: "ready" });
