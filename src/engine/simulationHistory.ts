import type { SimulationEngineState } from "@/engine/simulationCore";
import { generatePacketEvents, generateTraceWaterfall } from "@/engine/traceGenerator";
import {
  HISTORY_RING_CAPACITY,
  type ChaosState,
  type FaultMarker,
  type GraphTopology,
  type HistoryFrame,
  type PacketEvent,
  type SimTickSnapshot,
  type TraceWaterfall,
} from "@/types/simulation";

/**
 * Pure, typed DVR ring helpers. No browser globals and no React state: the
 * store owns a HistoryFrame[] and these functions create, bound, search and
 * restore from it. A seek is exact when the frame carries engineState, and a
 * documented approximation (closed circuits, queue depths from telemetry)
 * for legacy frames captured without it.
 */

export function computeTopologyRevision(topology: GraphTopology): string {
  const nodeIds = topology.nodes.map((n) => n.id).sort();
  const edges = topology.edges
    .map((e) => `${e.source}>${e.target}:${e.weight}`)
    .sort();
  const payload = `${nodeIds.join(",")}|${edges.join(",")}|${topology.scaleFactor ?? 1}`;
  let hash = 2166136261;
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `topo-${(hash >>> 0).toString(16).padStart(8, "0")}-${nodeIds.length}-${edges.length}`;
}

export function faultMarkersFromChaos(chaos: ChaosState, tick: number): FaultMarker[] {
  if (!chaos.active || chaos.kind === "none") return [];
  return [{
    kind: chaos.kind,
    label: chaos.kind.replace(/_/g, " "),
    startedAtTick: Math.min(tick, Math.max(0, Math.floor(chaos.startedAtTick))),
    nodeIds: [...chaos.targetNodeIds],
    region: chaos.targetRegion,
  }];
}

export interface FrameInput {
  snapshot: SimTickSnapshot;
  sessionId: string;
  topologyRevision: string;
  chaos: ChaosState;
  engineState?: SimulationEngineState | null;
  trace?: TraceWaterfall | null;
}

export function frameFromSnapshot(input: FrameInput): HistoryFrame {
  return {
    tick: input.snapshot.tick,
    simulationTimeMs: input.snapshot.timestampMs,
    sessionId: input.sessionId,
    topologyRevision: input.topologyRevision,
    snapshot: input.snapshot,
    faultMarkers: faultMarkersFromChaos(input.chaos, input.snapshot.tick),
    trace: input.trace ?? null,
    engineState: input.engineState ?? null,
  };
}

/** Append and bound to the most recent HISTORY_RING_CAPACITY frames. */
export function appendFrame(frames: readonly HistoryFrame[], frame: HistoryFrame): HistoryFrame[] {
  const next = [...frames, frame];
  if (next.length <= HISTORY_RING_CAPACITY) return next;
  return next.slice(next.length - HISTORY_RING_CAPACITY);
}

export function lastFrame(frames: readonly HistoryFrame[]): HistoryFrame | null {
  return frames.length > 0 ? frames[frames.length - 1] ?? null : null;
}

/** Exact tick match, else the newest frame at or before the requested tick. */
export function frameIndexAtTick(frames: readonly HistoryFrame[], tick: number): number {
  if (frames.length === 0) return -1;
  const target = Number.isFinite(tick) ? Math.floor(tick) : frames[frames.length - 1]!.tick;
  let lo = 0;
  let hi = frames.length - 1;
  let answer = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid]!.tick <= target) {
      answer = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return answer;
}

export function frameAtTick(frames: readonly HistoryFrame[], tick: number): HistoryFrame | null {
  const index = frameIndexAtTick(frames, tick);
  return index >= 0 ? frames[index] ?? null : null;
}

/** Clone an engine state so replay cannot mutate a stored frame. */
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

/** Restore exact engine state from a frame, or reconstruct a safe approximation. */
export function engineStateFromFrame(
  frame: HistoryFrame,
  topology: GraphTopology,
): SimulationEngineState {
  if (frame.engineState) return cloneEngineState(frame.engineState);
  const queueDepths: Record<string, number> = {};
  for (const [nodeId, tele] of Object.entries(frame.snapshot.nodes)) {
    queueDepths[nodeId] = Number.isFinite(tele.queueDepth) ? Math.max(0, tele.queueDepth) : 0;
  }
  const edgeCircuits: SimulationEngineState["edgeCircuits"] = {};
  for (const edge of topology.edges) {
    const flow = frame.snapshot.edges[edge.id];
    const degraded = (flow?.errorRate ?? 0) > 0.5;
    edgeCircuits[edge.id] = {
      state: degraded ? "half_open" : "closed",
      consecutiveErrorTicks: degraded ? 1 : 0,
      openTicks: 0,
      halfOpenCalmTicks: 0,
    };
  }
  const cacheEffectiveHit: Record<string, number> = {};
  for (const [nodeId, tele] of Object.entries(frame.snapshot.nodes)) {
    if (tele.cacheHitPct > 0) cacheEffectiveHit[nodeId] = tele.cacheHitPct / 100;
  }
  return {
    tick: frame.tick,
    elapsedSeconds: frame.simulationTimeMs / 1000,
    queueDepths,
    edgeCircuits,
    cacheEffectiveHit,
  };
}

/** Deterministic trace for a DVR frame (reuses the frame's session id). */
export function traceForFrame(frame: HistoryFrame, topology: GraphTopology): TraceWaterfall | null {
  if (frame.trace) return frame.trace;
  if (frame.snapshot.nodes && Object.keys(frame.snapshot.nodes).length === 0 && topology.nodes.length === 0) return null;
  const chaos: ChaosState = frame.faultMarkers.length > 0
    ? {
        active: true,
        kind: frame.faultMarkers[0]!.kind,
        capacityPenalty: 0,
        latencyPenaltyMs: 0,
        targetNodeIds: [...(frame.faultMarkers[0]!.nodeIds ?? [])],
        targetRegion: frame.faultMarkers[0]?.region ?? null,
        startedAtTick: frame.faultMarkers[0]!.startedAtTick,
      }
    : {
        active: false,
        kind: "none",
        capacityPenalty: 0,
        latencyPenaltyMs: 0,
        targetNodeIds: [],
        targetRegion: null,
        startedAtTick: 0,
      };
  return generateTraceWaterfall(frame.snapshot, topology, { sessionId: frame.sessionId, chaos });
}

/** Deterministic packet set for a frame; bounded by traceGenerator's cap. */
export function packetsForFrame(frame: HistoryFrame, topology: GraphTopology): PacketEvent[] {
  return generatePacketEvents(frame.snapshot, topology, { sessionId: frame.sessionId });
}
