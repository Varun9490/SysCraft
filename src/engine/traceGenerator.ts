import { getOneWayLatencyMs } from "@/data/regionLatency";
import { MAX_PACKET_EVENTS, MAX_TRACE_SPANS } from "@/types/simulation";
import type {
  ChaosState,
  EngineCircuitFrame,
  GraphTopology,
  PacketDropReason,
  PacketEvent,
  PacketStatus,
  SimTickSnapshot,
  TraceSpan,
  TraceWaterfall,
} from "@/types/simulation";

/**
 * Deterministic synthetic OpenTelemetry waterfalls and packet records.
 *
 * Trace and packet generation share one path walk and one classified outcome
 * per hop. No Math.random is used, so worker, fallback and DVR replay produce
 * identical session/trace/span/HTTP evidence for the same authoritative frame.
 */

export const DEFAULT_MAX_TRACE_SPANS = 12;
export const DEFAULT_SESSION_ID = "default";

export interface TraceGeneratorOptions {
  maxSpans?: number;
  entryNodeId?: string;
  sessionId?: string;
  chaos?: ChaosState;
  /** Authoritative engine circuits; canvas edge placeholders are only a legacy fallback. */
  circuits?: Record<string, EngineCircuitFrame>;
  /** Distinguishes multiple synthetic traces sampled from the same tick. */
  salt?: number;
}

/** FNV-1a folded to a fixed-width lowercase hex string (deterministic, no RNG). */
export function hashHex(input: string, length: number): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  let out = (hash >>> 0).toString(16).padStart(8, "0");
  let round = 0;
  while (out.length < length) {
    hash = Math.imul(hash ^ (round + 0x9e3779b9), 16777619);
    out += (hash >>> 0).toString(16).padStart(8, "0");
    round += 1;
  }
  return out.slice(0, length);
}

function hashToUnitInterval(input: string): number {
  return parseInt(hashHex(input, 8), 16) / 0xffffffff;
}

function topologyIdentity(topology: GraphTopology): string {
  const nodes = [...topology.nodes]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((node) => `${node.id}:${node.resourceId}:${node.clientRps}`)
    .join(",");
  const edges = [...topology.edges]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((edge) => `${edge.id}:${edge.source}>${edge.target}:${edge.weight}`)
    .join(",");
  return `${topology.scaleFactor ?? 1}:${topology.nodes.length}:${nodes}:${edges}`;
}

export function traceIdFor(
  sessionId: string,
  tick: number,
  entryId: string,
  topology: GraphTopology,
  salt = 0,
): string {
  return hashHex(
    `${sessionId}|${tick}|${entryId}|${topologyIdentity(topology)}|${salt}`,
    32,
  );
}

function spanIdFor(traceId: string, nodeId: string, hop: number): string {
  return hashHex(`${traceId}|${nodeId}|${hop}`, 16);
}

function packetIdFor(traceId: string, edgeId: string, index: number): string {
  return hashHex(`${traceId}|${edgeId}|${index}`, 16);
}

function serviceNameForNode(nodeId: string): string {
  return nodeId
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "service";
}

function pickEntryNode(snapshot: SimTickSnapshot, topology: GraphTopology, hint?: string): string | null {
  if (hint && snapshot.nodes[hint]) return hint;
  const indegree = new Map<string, number>();
  for (const node of topology.nodes) indegree.set(node.id, 0);
  for (const edge of topology.edges) {
    if (indegree.has(edge.target)) indegree.set(edge.target, (indegree.get(edge.target) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestRps = -1;
  for (const node of topology.nodes) {
    if ((indegree.get(node.id) ?? 0) !== 0) continue;
    const tele = snapshot.nodes[node.id];
    const rps = tele ? tele.arrivalRps : node.clientRps;
    if (rps > bestRps) {
      bestRps = rps;
      best = node.id;
    }
  }
  if (best) return best;
  let fallback: string | null = null;
  let fallbackRps = -1;
  for (const [nodeId, tele] of Object.entries(snapshot.nodes)) {
    if (tele.arrivalRps > fallbackRps) {
      fallbackRps = tele.arrivalRps;
      fallback = nodeId;
    }
  }
  return fallback ?? topology.nodes[0]?.id ?? null;
}

interface Hop {
  nodeId: string;
  resourceId: string;
  edgeId: string | null;
  sourceRegion: string;
  targetRegion: string;
  serviceMs: number;
  queueMs: number;
  networkLatencyMs: number;
  errorRate: number;
  droppedRps: number;
  p99Ms: number;
  circuitState: EngineCircuitFrame["state"];
}

interface PathResult {
  hops: Hop[];
  entryId: string | null;
}

function finiteNonNegative(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : 0;
}

/** Walk the hottest downstream path, annotating each hop with explicit timing. */
function walkHottestPath(
  snapshot: SimTickSnapshot,
  topology: GraphTopology,
  options: TraceGeneratorOptions,
  maxSpans: number,
): PathResult {
  const entryId = pickEntryNode(snapshot, topology, options.entryNodeId);
  if (!entryId) return { hops: [], entryId: null };

  const outgoing = new Map<string, string[]>();
  const regionById = new Map<string, string>();
  const resourceById = new Map<string, string>();
  for (const node of topology.nodes) {
    outgoing.set(node.id, []);
    regionById.set(node.id, node.region);
    resourceById.set(node.id, node.resourceId);
  }
  for (const edge of topology.edges) {
    if (outgoing.has(edge.source)) outgoing.get(edge.source)?.push(edge.id);
  }
  const edgeById = new Map(topology.edges.map((edge) => [edge.id, edge]));

  const hops: Hop[] = [];
  const visited = new Set<string>();
  let current: string | null = entryId;
  let incomingEdgeId: string | null = null;
  for (let hop = 0; hop < maxSpans && current && !visited.has(current); hop += 1) {
    visited.add(current);
    const nodeId = current;
    const tele = snapshot.nodes[nodeId];
    const sourceRegion = incomingEdgeId
      ? (regionById.get(edgeById.get(incomingEdgeId)?.source ?? "") ?? regionById.get(nodeId) ?? "us-east-1")
      : (regionById.get(nodeId) ?? "us-east-1");
    const targetRegion = regionById.get(nodeId) ?? "us-east-1";
    const p50 = finiteNonNegative(tele?.p50Ms);
    const queueMs = finiteNonNegative(tele?.queueMs);
    const serviceMs = finiteNonNegative(tele?.serviceMs ?? (p50 - queueMs));
    const edge = incomingEdgeId ? edgeById.get(incomingEdgeId) : undefined;
    hops.push({
      nodeId,
      resourceId: resourceById.get(nodeId) ?? "unknown",
      edgeId: incomingEdgeId,
      sourceRegion,
      targetRegion,
      serviceMs,
      queueMs,
      networkLatencyMs: incomingEdgeId
        ? Math.max(0, getOneWayLatencyMs(sourceRegion, targetRegion))
        : 0,
      errorRate: Math.min(1, finiteNonNegative(tele?.errorRate)),
      droppedRps: finiteNonNegative(tele?.droppedRps),
      p99Ms: finiteNonNegative(tele?.p99Ms),
      circuitState: incomingEdgeId
        ? options.circuits?.[incomingEdgeId]?.state ?? edge?.circuit ?? "closed"
        : "closed",
    });

    const candidates: Array<{ id: string; target: string }> = [];
    for (const edgeId of outgoing.get(nodeId) ?? []) {
      const edge = edgeById.get(edgeId);
      if (edge && !visited.has(edge.target)) candidates.push({ id: edge.id, target: edge.target });
    }
    if (candidates.length === 0) break;
    candidates.sort((a, b) =>
      (snapshot.edges[b.id]?.rps ?? 0) - (snapshot.edges[a.id]?.rps ?? 0) || a.id.localeCompare(b.id),
    );
    incomingEdgeId = candidates[0]?.id ?? null;
    current = candidates[0]?.target ?? null;
  }
  return { hops, entryId };
}

/** Classify a sampled failure into an honest HTTP status and drop reason. */
export function classifyDrop(params: {
  draw: number;
  errorRate: number;
  p99Ms: number;
  chaos?: ChaosState;
  resourceId?: string;
  circuitOpen?: boolean;
}): { status: PacketStatus; httpStatus: number; reason: PacketDropReason } {
  if (params.circuitOpen) {
    return { status: "unavailable", httpStatus: 503, reason: "circuit_open" };
  }
  if (params.draw >= params.errorRate || params.errorRate <= 0) {
    return { status: "ok", httpStatus: 200, reason: "none" };
  }
  const resource = (params.resourceId ?? "").toLowerCase();
  const throttleLike = params.chaos?.kind === "traffic_surge" || resource.includes("gateway") || resource.includes("rate");
  if (throttleLike && params.draw < params.errorRate * 0.6) {
    return { status: "rate_limited", httpStatus: 429, reason: "rate_limit" };
  }
  if (params.chaos?.kind === "dependency_down") {
    return { status: "unavailable", httpStatus: 503, reason: "dependency_down" };
  }
  if (params.p99Ms > 1000 || params.chaos?.kind === "latency_spike") {
    return { status: "timeout", httpStatus: 504, reason: "timeout" };
  }
  if (params.chaos?.kind === "packet_loss") {
    return { status: "unavailable", httpStatus: 503, reason: "packet_loss" };
  }
  if (params.chaos?.kind === "dns_failure") {
    return { status: "unavailable", httpStatus: 503, reason: "dependency_down" };
  }
  return { status: "unavailable", httpStatus: 503, reason: "overload" };
}

interface SampledHop {
  hop: Hop;
  hopIndex: number;
  startTimeMs: number;
  durationMs: number;
  outcome: ReturnType<typeof classifyDrop>;
  draw: number;
}

/** Generate trace and packets together so each hop has exactly one outcome. */
export function generateFrameTelemetry(
  snapshot: SimTickSnapshot,
  topology: GraphTopology,
  options: TraceGeneratorOptions = {},
): { trace: TraceWaterfall; packets: PacketEvent[] } {
  const requestedSpans = Number.isFinite(options.maxSpans)
    ? Math.floor(options.maxSpans ?? DEFAULT_MAX_TRACE_SPANS)
    : DEFAULT_MAX_TRACE_SPANS;
  const maxSpans = Math.max(1, Math.min(MAX_TRACE_SPANS, requestedSpans));
  const sessionId = options.sessionId ?? DEFAULT_SESSION_ID;
  const { hops, entryId } = walkHottestPath(snapshot, topology, options, maxSpans);
  if (!entryId || hops.length === 0) {
    return {
      trace: {
        traceId: traceIdFor(sessionId, snapshot.tick, "empty", topology, options.salt ?? 0),
        rootService: "empty-canvas",
        totalDurationMs: 0,
        spans: [],
        sampledAtTick: snapshot.tick,
        sessionId,
      },
      packets: [],
    };
  }

  const traceId = traceIdFor(sessionId, snapshot.tick, entryId, topology, options.salt ?? 0);
  const sampled: SampledHop[] = [];
  let cursorMs = 0;
  hops.forEach((hop, hopIndex) => {
    cursorMs += hop.networkLatencyMs;
    const startTimeMs = cursorMs;
    const durationMs = hop.queueMs + hop.serviceMs;
    const draw = hashToUnitInterval(`${traceId}:${hopIndex}:outcome`);
    const outcome = classifyDrop({
      draw,
      errorRate: hop.errorRate,
      p99Ms: hop.p99Ms,
      chaos: options.chaos,
      resourceId: hop.resourceId,
      circuitOpen: hop.circuitState === "open",
    });
    sampled.push({ hop, hopIndex, startTimeMs, durationMs, outcome, draw });
    cursorMs += durationMs;
  });

  let parentSpanId: string | null = null;
  const spans: TraceSpan[] = sampled.map(({ hop, hopIndex, startTimeMs, durationMs, outcome, draw }) => {
    const spanId = spanIdFor(traceId, hop.nodeId, hopIndex);
    const span: TraceSpan = {
      traceId,
      spanId,
      parentSpanId,
      nodeId: hop.nodeId,
      serviceName: serviceNameForNode(hop.nodeId),
      operationName: `POST /${serviceNameForNode(hop.nodeId)}`,
      startTimeMs,
      durationMs,
      networkLatencyMs: hop.networkLatencyMs,
      serviceMs: hop.serviceMs,
      queueMs: hop.queueMs,
      status: outcome.status === "ok" ? "ok" : "error",
      httpStatus: outcome.httpStatus,
      attributes: {
        "syscraft.node_id": hop.nodeId,
        "syscraft.p99_ms": String(hop.p99Ms),
        "syscraft.utilization": String(snapshot.nodes[hop.nodeId]?.utilization ?? 0),
        "syscraft.queue_depth": String(snapshot.nodes[hop.nodeId]?.queueDepth ?? 0),
        "syscraft.network_latency_ms": String(hop.networkLatencyMs),
        "syscraft.queue_ms": String(hop.queueMs),
        "syscraft.service_ms": String(hop.serviceMs),
        "syscraft.dropped_rps": String(hop.droppedRps),
        "syscraft.sampled_error_rate": String(hop.errorRate),
        "syscraft.drop_draw": String(draw),
        "syscraft.chaos_kind": options.chaos?.active ? options.chaos.kind : "none",
        "syscraft.circuit_state": hop.circuitState,
        "syscraft.drop_reason": outcome.reason,
      },
    };
    parentSpanId = spanId;
    return span;
  });

  const pathNodeIds = hops.map((hop) => hop.nodeId);
  const edgeById = new Map(topology.edges.map((edge) => [edge.id, edge]));
  const packets: PacketEvent[] = [];
  for (const { hop, hopIndex, startTimeMs, outcome, draw } of sampled) {
    if (packets.length >= MAX_PACKET_EVENTS) break;
    if (!hop.edgeId) continue;
    const edge = edgeById.get(hop.edgeId);
    const flow = snapshot.edges[hop.edgeId];
    packets.push({
      packetId: packetIdFor(traceId, hop.edgeId, hopIndex),
      traceId,
      spanId: spanIdFor(traceId, hop.nodeId, hopIndex),
      sessionId,
      tick: snapshot.tick,
      edgeId: hop.edgeId,
      sourceNodeId: edge?.source ?? pathNodeIds[Math.max(0, hopIndex - 1)] ?? hop.nodeId,
      targetNodeId: edge?.target ?? hop.nodeId,
      serviceName: serviceNameForNode(hop.nodeId),
      operationName: `POST /${serviceNameForNode(hop.nodeId)}`,
      hopIndex,
      pathNodeIds: [...pathNodeIds],
      emittedAtMs: startTimeMs,
      serviceMs: hop.serviceMs,
      queueMs: hop.queueMs,
      networkLatencyMs: hop.networkLatencyMs,
      status: outcome.status,
      httpStatus: outcome.httpStatus,
      dropReason: outcome.reason,
      attributes: {
        "syscraft.node_id": hop.nodeId,
        "syscraft.edge_rps": String(flow?.rps ?? 0),
        "syscraft.p99_ms": String(hop.p99Ms),
        "syscraft.network_latency_ms": String(hop.networkLatencyMs),
        "syscraft.queue_ms": String(hop.queueMs),
        "syscraft.service_ms": String(hop.serviceMs),
        "syscraft.dropped_rps": String(hop.droppedRps),
        "syscraft.sampled_error_rate": String(hop.errorRate),
        "syscraft.drop_draw": String(draw),
        "syscraft.chaos_kind": options.chaos?.active ? options.chaos.kind : "none",
        "syscraft.circuit_state": hop.circuitState,
        "syscraft.drop_reason": outcome.reason,
      },
    });
  }

  return {
    trace: {
      traceId,
      rootService: serviceNameForNode(hops[0]?.nodeId ?? entryId),
      totalDurationMs: cursorMs,
      spans,
      sampledAtTick: snapshot.tick,
      sessionId,
    },
    packets,
  };
}

export function generateTraceWaterfall(
  snapshot: SimTickSnapshot,
  topology: GraphTopology,
  options: TraceGeneratorOptions = {},
): TraceWaterfall {
  return generateFrameTelemetry(snapshot, topology, options).trace;
}

export function generatePacketEvents(
  snapshot: SimTickSnapshot,
  topology: GraphTopology,
  options: TraceGeneratorOptions = {},
): PacketEvent[] {
  return generateFrameTelemetry(snapshot, topology, options).packets;
}

/** Generate a batch of distinct deterministic synthetic waterfalls. */
export function generateTraceBatch(
  snapshot: SimTickSnapshot,
  topology: GraphTopology,
  count: number,
  options: TraceGeneratorOptions = {},
): TraceWaterfall[] {
  const safeCount = Math.max(0, Math.min(25, Math.floor(count)));
  const batch: TraceWaterfall[] = [];
  for (let i = 0; i < safeCount; i += 1) {
    batch.push(generateTraceWaterfall(snapshot, topology, { ...options, salt: i }));
  }
  return batch;
}
