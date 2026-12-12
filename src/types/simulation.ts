import { z } from "zod";
import { ResourceCategorySchema, StorageEngineSchema } from "@/types/resource";

/**
 * Discrete-event simulation tick state, M/M/c/K queue metrics,
 * OpenTelemetry span types, topology envelopes, DVR frames, packet events,
 * and chaos state. Produced by simulationCore.ts at 20Hz inside the Web Worker
 * and consumed by useSimStore (10Hz UI badges) + TrafficParticleLayer (60fps ref).
 *
 * Metric naming contract (Phase 2):
 * - `globalRps` / `globalP99Ms` are intentionally kept for compatibility with
 *   existing lab grading and HUDs, but they are NOT end-to-end request metrics:
 *   `globalP99Ms` is the worst node p99 and `globalErrorRate` is an arrival-
 *   weighted aggregate node error ratio. The honest, explicitly named fields
 *   `worstNodeP99Ms`, `nodeErrorRatio`, `requestRps` and `requestErrorRate`
 *   are emitted alongside them. `requestRps` is a compatibility alias for
 *   entryAcceptedRps; new UI labels the explicit demand/accepted/served/failed
 *   entry SLIs instead of calling it end-to-end throughput.
 */

export const TICK_INTERVAL_S = 0.05;
export const UI_SYNC_INTERVAL_S = 0.1;
export const HISTORY_RING_CAPACITY = 300; // typed DVR ring, 300 ticks at 20Hz = 15s
/** Bump when authoritative frame inputs or replay semantics change. */
export const DVR_INPUT_SCHEMA_VERSION = 1;
export const MAX_GAUSS_SEIDEL_PASSES = 8;
export const CYCLE_DAMPING_BASE = 0.85;
export const LEGACY_HISTORY_CAPACITY = 600; // 10Hz sparkline window, 60s

/** Hard ceilings for bounded telemetry surfaces. */
export const MAX_TRACE_SPANS = 64;
export const MAX_PACKET_EVENTS = 24;
export const MAX_TOTAL_PARTICLES = 320;
export const MAX_PARTICLES_PER_EDGE = 40;

/** Bumped whenever the shape of resolved resource metadata changes. */
export const RESOURCE_META_SCHEMA_VERSION = 2;

export const LoadBalancerAlgorithmSchema = z.enum([
  "round_robin",
  "least_connections",
  "consistent_hashing",
]);

export type LoadBalancerAlgorithm = z.infer<typeof LoadBalancerAlgorithmSchema>;

export const CircuitStateSchema = z.enum(["closed", "half_open", "open"]);

export type CircuitState = z.infer<typeof CircuitStateSchema>;

export const ChaosKindSchema = z.enum([
  "none",
  "zone_outage",
  "latency_spike",
  "packet_loss",
  "cpu_hog",
  "traffic_surge",
  "dependency_down",
  "dns_failure",
  "cache_flush",
]);

export type ChaosKind = z.infer<typeof ChaosKindSchema>;

/** LRU/entry re-warming horizon after a full cache flush (seconds). */
export const CACHE_FLUSH_WARMUP_S = 25;

export const ChaosStateSchema = z.object({
  active: z.boolean().default(false),
  kind: ChaosKindSchema.default("none"),
  /** 0-1 fraction of capacity removed while chaos is active. */
  capacityPenalty: z.number().min(0).max(0.99).default(0),
  /** Extra latency injected in ms. */
  latencyPenaltyMs: z.number().min(0).default(0),
  targetNodeIds: z.array(z.string()).default([]),
  targetRegion: z.string().nullable().default(null),
  startedAtTick: z.number().int().min(0).default(0),
});

export type ChaosState = z.infer<typeof ChaosStateSchema>;

/**
 * Versioned, structured-cloneable resource physics. The main thread resolves
 * these from the seed catalog + custom-resource registry and sends them with
 * every topology message, so the Worker never needs IndexedDB or the registry.
 */
export const ResolvedResourceMetaSchema = z.object({
  id: z.string().min(1),
  name: z.string().default(""),
  category: ResourceCategorySchema,
  storageEngine: StorageEngineSchema,
  costPerHourUsd: z.number().min(0).default(0),
  /** Schema version of this record (RESOURCE_META_SCHEMA_VERSION). */
  version: z.number().int().min(0).default(RESOURCE_META_SCHEMA_VERSION),
});

export type ResolvedResourceMeta = z.infer<typeof ResolvedResourceMetaSchema>;

export const ResourceMetadataEnvelopeSchema = z.object({
  version: z.number().int().min(0).default(RESOURCE_META_SCHEMA_VERSION),
  /** Monotonic revision; changes whenever the registry or resolved set changes. */
  revision: z.string().default("meta-0"),
  resources: z.array(ResolvedResourceMetaSchema).default([]),
});

export type ResourceMetadataEnvelope = z.infer<typeof ResourceMetadataEnvelopeSchema>;

export const GraphNodeSchema = z.object({
  id: z.string().min(1),
  resourceId: z.string().min(1),
  position: z.object({ x: z.number(), y: z.number() }),
  clientRps: z.number().min(0).default(0),
  replicationFactor: z.number().int().min(1).default(1),
  baseThroughputRps: z.number().min(1).default(1000),
  maxConcurrency: z.number().int().min(1).default(500),
  cacheHitRate: z.number().min(0).max(1).default(0),
  rateLimitRps: z.number().min(1).default(10000),
  writeRatio: z.number().min(0).max(1).default(0.2),
  vramGbPerReplica: z.number().min(0).default(0),
  avgPromptTokens: z.number().int().min(1).default(1024),
  avgOutputTokens: z.number().int().min(1).default(256),
  baseP50Ms: z.number().min(0).default(5),
  baseP95Ms: z.number().min(0).default(15),
  baseP99Ms: z.number().min(0).default(40),
  region: z.string().default("us-east-1"),
  loadBalancer: LoadBalancerAlgorithmSchema.default("round_robin"),
  /** User-decided per-replica hourly cost; overrides the primitive default. */
  costPerHourUsdOverride: z.number().min(0).optional(),
});

export type GraphNode = z.infer<typeof GraphNodeSchema>;

export const GraphEdgeSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  /** Fraction of source output routed down this edge (LB weights sum ~1). */
  weight: z.number().min(0).max(1).default(1),
  circuit: CircuitStateSchema.default("closed"),
  consecutiveErrorTicks: z.number().int().min(0).default(0),
});

export type GraphEdge = z.infer<typeof GraphEdgeSchema>;

export const GraphTopologySchema = z.object({
  nodes: z.array(GraphNodeSchema),
  edges: z.array(GraphEdgeSchema),
  /**
   * Global load multiplier. Carried as topology metadata — never written into
   * React Flow nodes at slider rate. Defaults to 1.
   */
  scaleFactor: z.number().min(0).max(1_000_000).optional(),
  /** Optional resolved metadata for custom/seed resources. */
  resourceMetadata: ResourceMetadataEnvelopeSchema.optional(),
});

export type GraphTopology = z.infer<typeof GraphTopologySchema>;

export const NodeTelemetrySchema = z.object({
  nodeId: z.string(),
  arrivalRps: z.number().min(0),
  outputRps: z.number().min(0),
  capacityRps: z.number().min(0),
  utilization: z.number().min(0),
  p50Ms: z.number().min(0),
  p95Ms: z.number().min(0),
  p99Ms: z.number().min(0),
  queueDepth: z.number().min(0),
  /** Little's-Law in-service estimate: served RPS x p50 service time (concurrency slots busy). */
  concurrentInFlight: z.number().min(0).default(0),
  /** Local failure/drop fraction; downstream failures are not charged to this tier. */
  errorRate: z.number().min(0).max(1),
  cpuPct: z.number().min(0).max(100),
  cacheHitPct: z.number().min(0).max(100),
  ttftMs: z.number().min(0).default(0),
  kvCachePct: z.number().min(0).max(100).default(0),
  droppedRps: z.number().min(0).default(0),
  /** Admitted work before chaos errors, throttling, or downstream routing. */
  acceptedRps: z.number().min(0).optional(),
  /** Successful responses completed here (terminal work or nonterminal cache hits). */
  servedRps: z.number().min(0).optional(),
  /** Cache hits are successful flow even when they do not continue downstream. */
  cacheHitRps: z.number().min(0).optional(),
  /** Service time excludes queue wait; p50Ms = serviceMs + queueMs. */
  serviceMs: z.number().min(0).optional(),
  queueMs: z.number().min(0).optional(),
});

export type NodeTelemetry = z.infer<typeof NodeTelemetrySchema>;

export const EdgeFlowSchema = z.object({
  edgeId: z.string(),
  rps: z.number().min(0),
  latencyMs: z.number().min(0),
  errorRate: z.number().min(0).max(1),
});

export type EdgeFlow = z.infer<typeof EdgeFlowSchema>;

export const SimTickSnapshotSchema = z.object({
  tick: z.number().int().min(0),
  timestampMs: z.number().min(0),
  nodes: z.record(z.string(), NodeTelemetrySchema),
  edges: z.record(z.string(), EdgeFlowSchema),
  /** Compatibility alias for accepted entry RPS, not end-to-end served throughput. */
  globalRps: z.number().min(0),
  /** Worst-node p99, NOT an end-to-end request p99. */
  globalP99Ms: z.number().min(0),
  /** Aggregate arrival-weighted node error ratio, NOT an e2e request error rate. */
  globalErrorRate: z.number().min(0).max(1),
  totalCostPerHourUsd: z.number().min(0),
  worstNodeP99Ms: z.number().min(0).default(0),
  nodeErrorRatio: z.number().min(0).max(1).default(0),
  /** Compatibility alias for entryAcceptedRps. */
  requestRps: z.number().min(0).default(0),
  /** Unique entry/path failure fraction: entryFailedRps / entryDemandRps. */
  requestErrorRate: z.number().min(0).max(1).default(0),
  /** External demand before admission, independent of internal fan-out. */
  entryDemandRps: z.number().min(0).optional(),
  /** External demand admitted by entry tiers before downstream outcomes. */
  entryAcceptedRps: z.number().min(0).optional(),
  /** Unique external demand that reaches any terminal or cache-hit response. */
  entryServedRps: z.number().min(0).optional(),
  /** Unique external failures: entryDemandRps - entryServedRps. */
  entryFailedRps: z.number().min(0).optional(),
  scaleFactor: z.number().min(0).default(1),
  resourceMetaVersion: z.number().int().min(0).default(0),
});

export type SimTickSnapshot = z.infer<typeof SimTickSnapshotSchema>;

/** OpenTelemetry-compatible span emitted by traceGenerator.ts. */
export const TraceSpanSchema = z.object({
  traceId: z.string().min(1),
  spanId: z.string().min(1),
  parentSpanId: z.string().nullable().default(null),
  nodeId: z.string().min(1),
  serviceName: z.string().min(1),
  operationName: z.string().min(1),
  startTimeMs: z.number().min(0),
  durationMs: z.number().min(0),
  /** Time spent on the wire before this span begins (0 for the root). */
  networkLatencyMs: z.number().min(0).default(0),
  /** Explicit timing breakdown; durationMs = network-excluded queue + service. */
  serviceMs: z.number().min(0).optional(),
  queueMs: z.number().min(0).optional(),
  status: z.enum(["ok", "error", "unset"]).default("unset"),
  httpStatus: z.number().int().min(100).max(599).default(200),
  attributes: z.record(z.string(), z.string()).default({}),
});

export type TraceSpan = z.infer<typeof TraceSpanSchema>;

export const TraceWaterfallSchema = z.object({
  traceId: z.string().min(1),
  rootService: z.string().min(1),
  totalDurationMs: z.number().min(0),
  spans: z.array(TraceSpanSchema),
  sampledAtTick: z.number().int().min(0),
  sessionId: z.string().default("default"),
});

export type TraceWaterfall = z.infer<typeof TraceWaterfallSchema>;

/**
 * Deterministic packet record for the X-Ray drawer. Every field is derived
 * from (sessionId, tick, edgeId, hop) so replay and particle selection are
 * bit-for-bit reproducible — no Math.random anywhere in the pipeline.
 */
export const PacketStatusSchema = z.enum(["ok", "rate_limited", "unavailable", "timeout"]);
export type PacketStatus = z.infer<typeof PacketStatusSchema>;

export const PacketDropReasonSchema = z.enum([
  "none",
  "rate_limit",
  "overload",
  "circuit_open",
  "timeout",
  "dependency_down",
  "packet_loss",
]);
export type PacketDropReason = z.infer<typeof PacketDropReasonSchema>;

export const PacketEventSchema = z.object({
  packetId: z.string().min(1),
  traceId: z.string().min(1),
  spanId: z.string().min(1),
  sessionId: z.string(),
  tick: z.number().int().min(0),
  edgeId: z.string().min(1),
  sourceNodeId: z.string().min(1),
  targetNodeId: z.string().min(1),
  serviceName: z.string().min(1),
  operationName: z.string().min(1),
  hopIndex: z.number().int().min(0),
  pathNodeIds: z.array(z.string()).default([]),
  emittedAtMs: z.number().min(0),
  serviceMs: z.number().min(0),
  queueMs: z.number().min(0).optional(),
  networkLatencyMs: z.number().min(0),
  status: PacketStatusSchema,
  httpStatus: z.number().int().min(100).max(599),
  dropReason: PacketDropReasonSchema,
  attributes: z.record(z.string(), z.string()).default({}),
});

export type PacketEvent = z.infer<typeof PacketEventSchema>;

/** Circuit state captured verbatim so DVR seek can restore exact engine state. */
export const EngineCircuitFrameSchema = z.object({
  state: CircuitStateSchema,
  consecutiveErrorTicks: z.number().int().min(0),
  openTicks: z.number().int().min(0),
  halfOpenCalmTicks: z.number().int().min(0),
});

export type EngineCircuitFrame = z.infer<typeof EngineCircuitFrameSchema>;

export const EngineStateFrameSchema = z.object({
  tick: z.number().int().min(0),
  elapsedSeconds: z.number().min(0),
  queueDepths: z.record(z.string(), z.number()),
  edgeCircuits: z.record(z.string(), EngineCircuitFrameSchema),
  cacheEffectiveHit: z.record(z.string(), z.number()),
});

export type EngineStateFrame = z.infer<typeof EngineStateFrameSchema>;

export const FaultMarkerSchema = z.object({
  kind: ChaosKindSchema,
  label: z.string(),
  startedAtTick: z.number().int().min(0),
  nodeIds: z.array(z.string()).default([]),
  region: z.string().nullable().default(null),
});

export type FaultMarker = z.infer<typeof FaultMarkerSchema>;

/** One immutable DVR frame. The ring keeps at most HISTORY_RING_CAPACITY of these. */
export const HistoryFrameSchema = z.object({
  tick: z.number().int().min(0),
  simulationTimeMs: z.number().min(0),
  sessionId: z.string().min(1),
  topologyRevision: z.string().min(1),
  snapshot: SimTickSnapshotSchema,
  /** Authoritative immutable inputs used to produce this frame. */
  topology: GraphTopologySchema,
  scaleFactor: z.number().min(0).default(1),
  /** Full chaos context captured at capture time so replay reproduces status codes. */
  chaos: ChaosStateSchema,
  /** Circuit state captured independently of the canvas edge placeholders. */
  circuits: z.record(z.string(), EngineCircuitFrameSchema).default({}),
  faultMarkers: z.array(FaultMarkerSchema).default([]),
  trace: TraceWaterfallSchema.nullable().default(null),
  /** Replay-faithful sampled packets, including failed/dropped outcomes. */
  packets: z.array(PacketEventSchema).default([]),
  /** Exact engine state for deterministic resume after seek. Null on legacy frames. */
  engineState: EngineStateFrameSchema.nullable().default(null),
});

export type HistoryFrame = z.infer<typeof HistoryFrameSchema>;

export const SimSpeedSchema = z.union([z.literal(0.25), z.literal(1), z.literal(2)]);
export type SimSpeed = z.infer<typeof SimSpeedSchema>;

export function emptySnapshot(tick: number, timestampMs: number): SimTickSnapshot {
  return {
    tick,
    timestampMs,
    nodes: {},
    edges: {},
    globalRps: 0,
    globalP99Ms: 0,
    globalErrorRate: 0,
    totalCostPerHourUsd: 0,
    worstNodeP99Ms: 0,
    nodeErrorRatio: 0,
    requestRps: 0,
    requestErrorRate: 0,
    entryDemandRps: 0,
    entryAcceptedRps: 0,
    entryServedRps: 0,
    entryFailedRps: 0,
    scaleFactor: 1,
    resourceMetaVersion: RESOURCE_META_SCHEMA_VERSION,
  };
}
