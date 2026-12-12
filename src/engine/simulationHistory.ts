import type { SimulationEngineState } from "@/engine/simulationCore";
import { generateFrameTelemetry } from "@/engine/traceGenerator";
import {
  DVR_INPUT_SCHEMA_VERSION,
  HISTORY_RING_CAPACITY,
  type ChaosState,
  type EngineCircuitFrame,
  type FaultMarker,
  type GraphTopology,
  type HistoryFrame,
  type PacketEvent,
  type SimTickSnapshot,
  type TraceWaterfall,
} from "@/types/simulation";

/**
 * Pure, typed DVR ring helpers. Every captured frame owns the exact topology,
 * scale, chaos, circuit and telemetry context that produced it. Replay never
 * consults the mutable canvas for historical physics or packet classification.
 */

export interface FrameTelemetryContext {
  sessionId: string;
  chaos: ChaosState;
  circuits?: Record<string, EngineCircuitFrame>;
  salt?: number;
}

/** One deterministic sampling call for traces and packets. */
export function sampleFrameTelemetry(
  snapshot: SimTickSnapshot,
  topology: GraphTopology,
  context: FrameTelemetryContext,
): { trace: TraceWaterfall; packets: PacketEvent[] } {
  const options = {
    sessionId: context.sessionId,
    chaos: context.chaos,
    circuits: context.circuits,
    ...(context.salt === undefined ? {} : { salt: context.salt }),
  };
  return generateFrameTelemetry(snapshot, topology, options);
}

function cloneTopology(topology: GraphTopology): GraphTopology {
  return {
    nodes: topology.nodes.map((node) => ({
      ...node,
      position: { ...node.position },
    })),
    edges: topology.edges.map((edge) => ({ ...edge })),
    ...(topology.scaleFactor === undefined ? {} : { scaleFactor: topology.scaleFactor }),
    ...(topology.resourceMetadata
      ? {
          resourceMetadata: {
            ...topology.resourceMetadata,
            resources: topology.resourceMetadata.resources.map((resource) => ({ ...resource })),
          },
        }
      : {}),
  };
}

/**
 * Hash every simulation-relevant input. Canvas position is deliberately absent
 * because it cannot change physics; resource identity/configuration, resolved
 * metadata, edge identity/circuit placeholders and scale are all included.
 */
export function computeTopologyRevision(
  topology: GraphTopology,
  resourceMetaRevision = topology.resourceMetadata?.revision ?? "meta-0",
): string {
  const metadata = topology.resourceMetadata;
  const normalized = {
    schema: DVR_INPUT_SCHEMA_VERSION,
    nodes: [...topology.nodes]
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((node) => ({
        id: node.id,
        resourceId: node.resourceId,
        clientRps: node.clientRps,
        replicationFactor: node.replicationFactor,
        baseThroughputRps: node.baseThroughputRps,
        maxConcurrency: node.maxConcurrency,
        cacheHitRate: node.cacheHitRate,
        rateLimitRps: node.rateLimitRps,
        writeRatio: node.writeRatio,
        vramGbPerReplica: node.vramGbPerReplica,
        avgPromptTokens: node.avgPromptTokens,
        avgOutputTokens: node.avgOutputTokens,
        baseP50Ms: node.baseP50Ms,
        baseP95Ms: node.baseP95Ms,
        baseP99Ms: node.baseP99Ms,
        region: node.region,
        loadBalancer: node.loadBalancer,
        costPerHourUsdOverride: node.costPerHourUsdOverride ?? null,
      })),
    edges: [...topology.edges]
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        weight: edge.weight,
        circuit: edge.circuit,
        consecutiveErrorTicks: edge.consecutiveErrorTicks,
      })),
    scaleFactor: topology.scaleFactor ?? 1,
    resourceMetaRevision: metadata?.revision ?? resourceMetaRevision,
    resourceMetadata: metadata
      ? {
          version: metadata.version,
          revision: metadata.revision,
          resources: [...metadata.resources]
            .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
            .map((resource) => ({ ...resource })),
        }
      : null,
  };
  const payload = JSON.stringify(normalized);
  let hash = 2166136261;
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `topo-${(hash >>> 0).toString(16).padStart(8, "0")}`;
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
  topology: GraphTopology;
  scaleFactor?: number;
  chaos: ChaosState;
  circuits?: Record<string, EngineCircuitFrame>;
  engineState?: SimulationEngineState | null;
  trace?: TraceWaterfall | null;
  packets?: PacketEvent[];
}

function clonePackets(packets: readonly PacketEvent[]): PacketEvent[] {
  return packets.map((packet) => ({
    ...packet,
    pathNodeIds: [...packet.pathNodeIds],
    attributes: { ...packet.attributes },
  }));
}

function cloneSnapshot(snapshot: SimTickSnapshot): SimTickSnapshot {
  return {
    ...snapshot,
    nodes: Object.fromEntries(
      Object.entries(snapshot.nodes).map(([nodeId, telemetry]) => [nodeId, { ...telemetry }]),
    ),
    edges: Object.fromEntries(
      Object.entries(snapshot.edges).map(([edgeId, flow]) => [edgeId, { ...flow }]),
    ),
  };
}

function cloneTrace(trace: TraceWaterfall | null): TraceWaterfall | null {
  if (!trace) return null;
  return {
    ...trace,
    spans: trace.spans.map((span) => ({ ...span, attributes: { ...span.attributes } })),
  };
}

export function frameFromSnapshot(input: FrameInput): HistoryFrame {
  const engineState = input.engineState ? cloneEngineState(input.engineState) : null;
  return {
    tick: input.snapshot.tick,
    simulationTimeMs: input.snapshot.timestampMs,
    sessionId: input.sessionId,
    topologyRevision: input.topologyRevision,
    topology: cloneTopology(input.topology),
    scaleFactor: input.scaleFactor ?? input.snapshot.scaleFactor ?? 1,
    snapshot: cloneSnapshot(input.snapshot),
    chaos: {
      ...input.chaos,
      targetNodeIds: [...input.chaos.targetNodeIds],
    },
    circuits: Object.fromEntries(
      Object.entries(input.circuits ?? engineState?.edgeCircuits ?? {})
        .map(([id, circuit]) => [id, { ...circuit }]),
    ),
    faultMarkers: faultMarkersFromChaos(input.chaos, input.snapshot.tick),
    trace: cloneTrace(input.trace ?? null),
    packets: clonePackets(input.packets ?? []),
    engineState,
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
export function cloneEngineState(state: SimulationEngineState): SimulationEngineState {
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

/** Restore exact engine state from a frame, or reconstruct a legacy approximation. */
export function engineStateFromFrame(
  frame: HistoryFrame,
  topology: GraphTopology = frame.topology,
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

/** A frame can only be selected/resumed in the session/revision that created it. */
export function isFrameCompatible(
  frame: HistoryFrame,
  sessionId: string,
  topologyRevision: string,
): boolean {
  return frame.sessionId === sessionId && frame.topologyRevision === topologyRevision;
}

/** Deterministic trace for a DVR frame, using only authoritative frame inputs. */
export function traceForFrame(frame: HistoryFrame): TraceWaterfall | null {
  if (frame.trace) return frame.trace;
  if (Object.keys(frame.snapshot.nodes).length === 0 && frame.topology.nodes.length === 0) return null;
  return sampleFrameTelemetry(frame.snapshot, frame.topology, {
    sessionId: frame.sessionId,
    chaos: frame.chaos,
    circuits: frame.circuits,
  }).trace;
}

/** Replay-faithful packet set; legacy frames are sampled from their own context. */
export function packetsForFrame(frame: HistoryFrame): PacketEvent[] {
  if (frame.packets.length > 0) return clonePackets(frame.packets);
  return sampleFrameTelemetry(frame.snapshot, frame.topology, {
    sessionId: frame.sessionId,
    chaos: frame.chaos,
    circuits: frame.circuits,
  }).packets;
}
