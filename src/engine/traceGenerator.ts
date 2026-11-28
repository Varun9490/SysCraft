import { getOneWayLatencyMs } from "@/data/regionLatency";
import { MAX_PACKET_EVENTS, MAX_TRACE_SPANS } from "@/types/simulation";
import type {
  ChaosState,
  GraphTopology,
  PacketDropReason,
  PacketEvent,
  PacketStatus,
  SimTickSnapshot,
  TraceSpan,
  TraceWaterfall,
} from "@/types/simulation";

/**
 * Deterministic OpenTelemetry hop-by-hop waterfall and packet-event synthesizer.
 *
 * No Math.random: every traceId, spanId and packetId is a hash of
 * (sessionId, tick, topology identity, node/edge, hop index). Error and drop
 * sampling is likewise a hash of the stable identifiers. DVR replay therefore
 * renders bit-for-bit identical waterfalls and packets for the same frame.
 * Inter-region one-way latency is included in span start times and totals.
 */

export const DEFAULT_MAX_TRACE_SPANS = 12;
export const DEFAULT_SESSION_ID = "default";

export interface TraceGeneratorOptions {
  maxSpans?: number;
  entryNodeId?: string;
  sessionId?: string;
  /** Optional chaos context used to explain drop reasons in packets. */
  chaos?: ChaosState;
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
  // Cheap, stable identity: insertion order does not change the sample.
  const ids = topology.nodes.map((n) => n.id).sort().join(",");
  const edges = topology.edges.map((e) => e.id).sort().join(",");
  return `${topology.nodes.length}:${ids}:${edges}`;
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
  edgeId: string | null;
  sourceRegion: string;
  targetRegion: string;
  serviceMs: number;
  networkLatencyMs: number;
  errorRate: number;
  p99Ms: number;
}

interface PathResult {
  hops: Hop[];
  entryId: string | null;
}

/** Walk the hottest downstream path, annotating each hop with wire latency. */
function walkHottestPath(
  snapshot: SimTickSnapshot,
  topology: GraphTopology,
  hint: string | undefined,
  maxSpans: number,
): PathResult {
  const entryId = pickEntryNode(snapshot, topology, hint);
  if (!entryId) return { hops: [], entryId: null };

  const outgoing = new Map<string, string[]>();
  const regionById = new Map<string, string>();
  for (const node of topology.nodes) {
    outgoing.set(node.id, []);
    regionById.set(node.id, node.region);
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
    hops.push({
      nodeId,
      edgeId: incomingEdgeId,
      sourceRegion,
      targetRegion,
      serviceMs: Math.max(0.1, tele?.p50Ms ?? 1),
      networkLatencyMs: incomingEdgeId
        ? Math.max(0, getOneWayLatencyMs(sourceRegion, targetRegion))
        : 0,
      errorRate: Math.min(1, Math.max(0, tele?.errorRate ?? 0)),
      p99Ms: Math.max(0, tele?.p99Ms ?? 0),
    });

    const candidates: Array<{ id: string; target: string }> = [];
    for (const edgeId of outgoing.get(nodeId) ?? []) {
      const edge = edgeById.get(edgeId);
      if (edge && !visited.has(edge.target)) candidates.push({ id: edge.id, target: edge.target });
    }
    if (candidates.length === 0) break;
    candidates.sort((a, b) => (snapshot.edges[b.id]?.rps ?? 0) - (snapshot.edges[a.id]?.rps ?? 0));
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
  if (params.draw >= params.errorRate || params.errorRate <= 0) {
    return { status: "ok", httpStatus: 200, reason: "none" };
  }
  const resource = (params.resourceId ?? "").toLowerCase();
  const throttleLike = params.chaos?.kind === "traffic_surge" || resource.includes("gateway") || resource.includes("rate");
  if (throttleLike && params.draw < params.errorRate * 0.6) {
    return { status: "rate_limited", httpStatus: 429, reason: "rate_limit" };
  }
  if (params.circuitOpen || params.chaos?.kind === "dependency_down") {
    return { status: "unavailable", httpStatus: 503, reason: "circuit_open" };
  }
  if (params.p99Ms > 1000 || params.chaos?.kind === "latency_spike") {
    return { status: "timeout", httpStatus: 504, reason: "timeout" };
  }
  if (params.chaos?.kind === "packet_loss" || params.chaos?.kind === "dns_failure") {
    return { status: "unavailable", httpStatus: 503, reason: "dependency_down" };
  }
  return { status: "unavailable", httpStatus: 503, reason: "overload" };
}

/**
 * Generate one OpenTelemetry waterfall starting at the highest-RPS entry
 * node and following the hottest downstream edge at each hop.
 */
export function generateTraceWaterfall(
  snapshot: SimTickSnapshot,
  topology: GraphTopology,
  options: TraceGeneratorOptions = {},
): TraceWaterfall {
  const maxSpans = Math.max(1, Math.min(MAX_TRACE_SPANS, Math.floor(options.maxSpans ?? DEFAULT_MAX_TRACE_SPANS)));
  const sessionId = options.sessionId ?? DEFAULT_SESSION_ID;
  const { hops, entryId } = walkHottestPath(snapshot, topology, options.entryNodeId, maxSpans);
  if (!entryId || hops.length === 0) {
    return {
      traceId: traceIdFor(sessionId, snapshot.tick, "empty", topology, options.salt ?? 0),
      rootService: "empty-canvas",
      totalDurationMs: 0,
      spans: [],
      sampledAtTick: snapshot.tick,
      sessionId,
    };
  }

  const traceId = traceIdFor(sessionId, snapshot.tick, entryId, topology, options.salt ?? 0);
  const spans: TraceSpan[] = [];
  let cursorMs = 0;
  let parentSpanId: string | null = null;

  hops.forEach((hop, hopIndex) => {
    const spanId = spanIdFor(traceId, hop.nodeId, hopIndex);
    const draw = hashToUnitInterval(`${traceId}:${hop.nodeId}:span`);
    const outcome = classifyDrop({
      draw,
      errorRate: hop.errorRate,
      p99Ms: hop.p99Ms,
      chaos: options.chaos,
    });
    const failed = outcome.status !== "ok";
    cursorMs += hop.networkLatencyMs;
    const startTimeMs = cursorMs;
    cursorMs += hop.serviceMs;
    spans.push({
      traceId,
      spanId,
      parentSpanId,
      nodeId: hop.nodeId,
      serviceName: serviceNameForNode(hop.nodeId),
      operationName: `POST /${serviceNameForNode(hop.nodeId)}`,
      startTimeMs,
      durationMs: hop.serviceMs,
      networkLatencyMs: hop.networkLatencyMs,
      status: failed ? "error" : "ok",
      httpStatus: outcome.httpStatus,
      attributes: {
        "syscraft.node_id": hop.nodeId,
        "syscraft.p99_ms": String(hop.p99Ms),
        "syscraft.utilization": String(snapshot.nodes[hop.nodeId]?.utilization ?? 0),
        "syscraft.queue_depth": String(snapshot.nodes[hop.nodeId]?.queueDepth ?? 0),
        "syscraft.network_latency_ms": String(hop.networkLatencyMs),
        "syscraft.drop_reason": outcome.reason,
      },
    });
    parentSpanId = spanId;
  });

  return {
    traceId,
    rootService: serviceNameForNode(hops[0]?.nodeId ?? entryId),
    totalDurationMs: cursorMs,
    spans,
    sampledAtTick: snapshot.tick,
    sessionId,
  };
}

/**
 * Deterministic packet records for the X-Ray drawer. At most MAX_PACKET_EVENTS
 * are emitted; every record is reproducible from the frame identity, and each
 * includes a hop waterfall path, network latency, status and drop reason.
 */
export function generatePacketEvents(
  snapshot: SimTickSnapshot,
  topology: GraphTopology,
  options: TraceGeneratorOptions = {},
): PacketEvent[] {
  const sessionId = options.sessionId ?? DEFAULT_SESSION_ID;
  const { hops, entryId } = walkHottestPath(snapshot, topology, options.entryNodeId, MAX_TRACE_SPANS);
  if (!entryId || hops.length === 0) return [];

  const traceId = traceIdFor(sessionId, snapshot.tick, entryId, topology, options.salt ?? 0);
  const resourceById = new Map(topology.nodes.map((n) => [n.id, n.resourceId] as const));
  const pathNodeIds = hops.map((h) => h.nodeId);
  const events: PacketEvent[] = [];
  let cursorMs = 0;

  for (const [hopIndex, hop] of hops.entries()) {
    if (events.length >= MAX_PACKET_EVENTS) break;
    if (!hop.edgeId) continue;
    cursorMs += hop.networkLatencyMs;
    const edge = topology.edges.find((e) => e.id === hop.edgeId);
    const flow = snapshot.edges[hop.edgeId];
    const draw = hashToUnitInterval(`${traceId}:${hop.edgeId}:packet`);
    const outcome = classifyDrop({
      draw,
      errorRate: Math.max(hop.errorRate, flow?.errorRate ?? 0),
      p99Ms: hop.p99Ms,
      chaos: options.chaos,
      resourceId: resourceById.get(hop.nodeId),
      circuitOpen: edge?.circuit === "open",
    });
    const spanId = spanIdFor(traceId, hop.nodeId, hopIndex);
    events.push({
      packetId: packetIdFor(traceId, hop.edgeId, hopIndex),
      traceId,
      spanId,
      sessionId,
      tick: snapshot.tick,
      edgeId: hop.edgeId,
      sourceNodeId: edge?.source ?? pathNodeIds[Math.max(0, hopIndex - 1)] ?? hop.nodeId,
      targetNodeId: edge?.target ?? hop.nodeId,
      serviceName: serviceNameForNode(hop.nodeId),
      operationName: `POST /${serviceNameForNode(hop.nodeId)}`,
      hopIndex,
      pathNodeIds: [...pathNodeIds],
      emittedAtMs: cursorMs,
      serviceMs: hop.serviceMs,
      networkLatencyMs: hop.networkLatencyMs,
      status: outcome.status,
      httpStatus: outcome.httpStatus,
      dropReason: outcome.reason,
      attributes: {
        "syscraft.node_id": hop.nodeId,
        "syscraft.edge_rps": String(flow?.rps ?? 0),
        "syscraft.p99_ms": String(hop.p99Ms),
        "syscraft.network_latency_ms": String(hop.networkLatencyMs),
        "syscraft.drop_reason": outcome.reason,
      },
    });
    cursorMs += hop.serviceMs;
  }
  return events;
}

/** Generate a batch of waterfalls for the trace explorer (distinct, deterministic IDs). */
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
