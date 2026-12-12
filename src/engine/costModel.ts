import { getSeedResource } from "@/data/seedResources";
import {
  resolveResourceHourlyCostUsd,
  UNKNOWN_RESOURCE_COST_PER_HOUR_USD,
} from "@/engine/resourceDefaults";
import { getCustomResource } from "@/store/customResourceRegistry";
import type { GraphNode, GraphTopology, NodeTelemetry } from "@/types/simulation";

/**
 * One canonical, pure FinOps model.
 *
 * Every number here is sanitized to a finite value before it leaves the module:
 * hostile telemetry (NaN, Infinity, negative cost, absurd RPS) must never turn
 * into "$NaN" in a HUD, a panel, or an export. The model deliberately agrees
 * with simulationCore's `totalCostPerHourUsd` (per-replica USD × replicas), and
 * extends it with the derived views learners actually ask for: monthly burn,
 * cost per million requests, cross-AZ/region egress, and LLM token economics.
 *
 * No browser APIs and no clocks/randomness: safe in Vitest, SSR, and Workers.
 */

export const HOURS_PER_MONTH = 730;
export const SECONDS_PER_HOUR = 3600;
export const DEFAULT_BYTES_PER_REQUEST = 8 * 1024;
export const DEFAULT_CROSS_AZ_USD_PER_GB = 0.01;
export const DEFAULT_CROSS_REGION_USD_PER_GB = 0.02;
/** Fraction of same-region traffic that crosses an AZ boundary and is billed. */
export const DEFAULT_CROSS_AZ_TRAFFIC_FRACTION = 0.5;
export const DEFAULT_LLM_INPUT_USD_PER_MILLION = 3;
export const DEFAULT_LLM_OUTPUT_USD_PER_MILLION = 15;
export const DEFAULT_KV_BYTES_PER_TOKEN = 320_000;
export const DEFAULT_KV_CACHE_PCT = 0;
export const MAX_COST_USD = 1e12;
export const MAX_RATE = 1e9;
export const MAX_TOKENS = 1e12;
/** Byte ceilings are 1 EB, not the USD display ceiling (1e12). */
export const MAX_KV_BYTES = 1e18;

/** Clamp anything hostile to a finite value in [min, max]. */
export function finite(value: unknown, fallback = 0, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value === "number") {
    // Infinity is clamped to the bound, not replaced by the fallback: a
    // hostile "+Infinity RPS" becomes the largest honest rate, never a 0
    // that silently understates spend.
    if (value === Number.POSITIVE_INFINITY) return max;
    if (value === Number.NEGATIVE_INFINITY) return min;
    if (!Number.isNaN(value)) return Math.min(max, Math.max(min, value));
  }
  return finiteFallback(fallback, min, max);
}

function finiteFallback(fallback: number, min: number, max: number): number {
  if (!Number.isFinite(fallback)) return min;
  return Math.min(max, Math.max(min, fallback));
}

export function clamp01(value: unknown): number {
  return finite(value, 0, 0, 1);
}

function cap(value: number, max: number): number {
  return Math.min(max, Math.max(0, value));
}

/** Round USD for display without introducing floating-point noise. */
export function roundUsd(value: unknown): number {
  return Math.round(finite(value, 0, 0, MAX_COST_USD) * 1e6) / 1e6;
}

/** Round byte counts without the USD ceiling (which would cap 1 EB to $1 TB). */
export function roundBytes(value: unknown): number {
  return Math.round(finite(value, 0, 0, MAX_KV_BYTES));
}

function catalogUnitCostUsd(resourceId: string): number {
  const seed = getSeedResource(resourceId);
  const custom = getCustomResource(resourceId);
  // One canonical unknown-resource price, shared with the simulation core.
  return finite(
    resolveResourceHourlyCostUsd({
      seed: seed?.defaults.costPerHourUsd,
      custom: custom?.costPerHourUsd,
    }),
    UNKNOWN_RESOURCE_COST_PER_HOUR_USD,
    0,
    MAX_COST_USD,
  );
}

/**
 * Per-replica hourly price from seed catalog, custom registry, or override.
 *
 * Numeric overrides are never silently discarded: +Infinity is clamped to
 * MAX_COST_USD, -Infinity to 0, and NaN explicitly falls back to the catalog
 * price instead of leaking a NaN into every downstream multiplication.
 */
export function resolveUnitCostUsd(resourceId: string, override?: unknown): number {
  const catalog = catalogUnitCostUsd(resourceId);
  if (typeof override === "number") return finite(override, catalog, 0, MAX_COST_USD);
  return catalog;
}

export function replicasOf(node: Pick<GraphNode, "replicationFactor">): number {
  const raw = typeof node.replicationFactor === "number" && Number.isFinite(node.replicationFactor)
    ? Math.floor(node.replicationFactor)
    : 1;
  return Math.min(1024, Math.max(1, raw));
}

/** Hourly burn of one tier: per-replica price × replica count. */
export function nodeHourlyCostUsd(node: GraphNode): number {
  return roundUsd(finite(resolveUnitCostUsd(node.resourceId, node.costPerHourUsdOverride) * replicasOf(node), 0, 0, MAX_COST_USD));
}

export interface CostLineItem {
  nodeId: string;
  resourceId: string;
  region: string;
  replicas: number;
  unitCostUsd: number;
  hourlyUsd: number;
  monthlyUsd: number;
  isCustom: boolean;
  isOverridden: boolean;
}

export interface EgressBreakdown {
  crossAzGbPerHour: number;
  crossRegionGbPerHour: number;
  crossAzUsdPerHour: number;
  crossRegionUsdPerHour: number;
  usdPerHour: number;
  usdPerMonth: number;
  /** True when at least one edge had no measured RPS and used weight fallback. */
  estimatedFromWeights: boolean;
}

/** Honest captions that distinguish inferred/absent egress from measured spend. */
export const EGRESS_ESTIMATED_NOTE = "(estimated from edge weights)";
export const EGRESS_NO_DATA_NOTE = "(no traffic telemetry)";

/**
 * Caption for an egress card or a design-doc summary line.
 *
 * `estimatedFromWeights` means telemetry never reported those edges and the
 * number was inferred from clientRps + edge.weight. A zero with no fallback
 * means there was no flow data at all — never present either as a measured $0.
 */
export function egressNote(egress: Pick<EgressBreakdown, "usdPerHour" | "estimatedFromWeights">): string {
  if (egress.estimatedFromWeights) return EGRESS_ESTIMATED_NOTE;
  if (!(egress.usdPerHour > 0)) return EGRESS_NO_DATA_NOTE;
  return "";
}

export interface TokenCostBreakdown {
  inputTokensPerHour: number;
  outputTokensPerHour: number;
  inputUsdPerHour: number;
  outputUsdPerHour: number;
  usdPerHour: number;
  usdPerMonth: number;
  blendedUsdPerMillionTokens: number;
  llmNodeCount: number;
}

export interface TopologyCost {
  hourlyUsd: number;
  monthlyUsd: number;
  requestRps: number;
  /** USD to serve one million entry requests at the current burn/throughput. */
  usdPerMillionRequests: number;
  lineItems: CostLineItem[];
  egress: EgressBreakdown;
  tokens: TokenCostBreakdown;
}

export interface TopologyCostOptions {
  /** Honest entry-request throughput. When absent it is derived from clientRps. */
  requestRps?: unknown;
  /**
   * Measured per-edge RPS from sim telemetry. Edges without a measurement are
   * estimated from the source node's client RPS + measured inbound, split
   * across its outgoing edges in proportion to `edge.weight` (documented
   * weight-based fallback), so no egress line is falsely reported as $0.
   */
  edgeRps?: Record<string, number> | null;
  bytesPerRequest?: unknown;
  crossAzUsdPerGb?: unknown;
  crossRegionUsdPerGb?: unknown;
  llmInputUsdPerMillionTokens?: unknown;
  llmOutputUsdPerMillionTokens?: unknown;
  kvBytesPerToken?: unknown;
}

/** USD per million entry requests; 0 when nothing is being served. */
export function usdPerMillionRequests(hourlyUsd: unknown, requestRps: unknown): number {
  const hourly = finite(hourlyUsd, 0, 0, MAX_COST_USD);
  const rps = finite(requestRps, 0, 0, MAX_RATE);
  if (rps <= 0) return 0;
  return roundUsd(cap((hourly / (rps * SECONDS_PER_HOUR)) * 1e6, MAX_COST_USD));
}

export function monthlyFromHourly(hourlyUsd: unknown): number {
  return roundUsd(cap(finite(hourlyUsd, 0, 0, MAX_COST_USD) * HOURS_PER_MONTH, MAX_COST_USD));
}

function derivedRequestRps(topology: GraphTopology): number {
  if (topology.nodes.length === 0) return 0;
  const targets = new Set(topology.edges.map((edge) => edge.target));
  let total = 0;
  for (const node of topology.nodes) {
    if (!targets.has(node.id)) total += finite(node.clientRps, 0, 0, MAX_RATE);
  }
  return cap(total, MAX_RATE);
}

/**
 * Resolve one RPS value per edge. Measured telemetry wins. For an edge with no
 * measurement, the source's supply — its client RPS plus *measured* inbound —
 * is split across its unmeasured outgoing edges by `edge.weight`. Using only
 * measured inbound avoids feedback loops, so a chain never amplifies traffic.
 */
export function resolveEdgeRps(
  topology: GraphTopology,
  measured: Record<string, number> | null | undefined,
): Map<string, number> {
  const resolved = new Map<string, number>();
  const measuredInbound = new Map<string, number>();
  for (const edge of topology.edges) {
    const raw = measured?.[edge.id];
    if (typeof raw !== "number" || !Number.isFinite(raw)) continue;
    const rps = finite(raw, 0, 0, MAX_RATE);
    resolved.set(edge.id, rps);
    measuredInbound.set(edge.target, (measuredInbound.get(edge.target) ?? 0) + rps);
  }
  const unmeasuredBySource = new Map<string, GraphTopology["edges"]>();
  for (const edge of topology.edges) {
    if (resolved.has(edge.id)) continue;
    const bucket = unmeasuredBySource.get(edge.source) ?? [];
    bucket.push(edge);
    unmeasuredBySource.set(edge.source, bucket);
  }
  const nodeById = new Map(topology.nodes.map((node) => [node.id, node]));
  for (const [sourceId, edges] of unmeasuredBySource) {
    const node = nodeById.get(sourceId);
    if (!node) continue;
    const supply = cap(finite(node.clientRps, 0, 0, MAX_RATE) + (measuredInbound.get(sourceId) ?? 0), MAX_RATE);
    const totalWeight = edges.reduce((sum, edge) => sum + finite(edge.weight, 0, 0, 1), 0);
    if (supply <= 0 || totalWeight <= 0) continue;
    for (const edge of edges) {
      const share = finite(edge.weight, 0, 0, 1) / totalWeight;
      resolved.set(edge.id, cap(supply * share, MAX_RATE));
    }
  }
  return resolved;
}

/** Approximate the RPS arriving at a node (entry clientRps + inbound edge flow). */
function estimateNodeRps(topology: GraphTopology, nodeId: string, edgeRps: Map<string, number>): number {
  const node = topology.nodes.find((candidate) => candidate.id === nodeId);
  if (!node) return 0;
  let inbound = 0;
  for (const edge of topology.edges) {
    if (edge.target !== nodeId) continue;
    inbound += finite(edgeRps.get(edge.id), 0, 0, MAX_RATE);
  }
  return cap(finite(node.clientRps, 0, 0, MAX_RATE) + inbound, MAX_RATE);
}

export function computeEgress(topology: GraphTopology, options: TopologyCostOptions = {}): EgressBreakdown {
  const edgeRps = resolveEdgeRps(topology, options.edgeRps);
  const bytes = finite(options.bytesPerRequest, DEFAULT_BYTES_PER_REQUEST, 0, 1e9);
  const azRate = finite(options.crossAzUsdPerGb, DEFAULT_CROSS_AZ_USD_PER_GB, 0, 1000);
  const regionRate = finite(options.crossRegionUsdPerGb, DEFAULT_CROSS_REGION_USD_PER_GB, 0, 1000);
  const regionById = new Map(topology.nodes.map((node) => [node.id, node.region]));
  let crossAzGb = 0;
  let crossRegionGb = 0;
  let estimatedFromWeights = false;
  for (const edge of topology.edges) {
    const rps = finite(edgeRps.get(edge.id), 0, 0, MAX_RATE);
    if (rps <= 0) continue;
    if (options.edgeRps?.[edge.id] === undefined || !Number.isFinite(options.edgeRps[edge.id])) estimatedFromWeights = true;
    const gbPerHour = cap((rps * SECONDS_PER_HOUR * bytes) / 1e9, MAX_COST_USD);
    const from = regionById.get(edge.source) ?? "us-east-1";
    const to = regionById.get(edge.target) ?? "us-east-1";
    if (from !== to) crossRegionGb += gbPerHour;
    else crossAzGb += gbPerHour * DEFAULT_CROSS_AZ_TRAFFIC_FRACTION;
  }
  crossAzGb = cap(crossAzGb, MAX_COST_USD);
  crossRegionGb = cap(crossRegionGb, MAX_COST_USD);
  const azUsd = cap(crossAzGb * azRate, MAX_COST_USD);
  const regionUsd = cap(crossRegionGb * regionRate, MAX_COST_USD);
  const hourly = cap(azUsd + regionUsd, MAX_COST_USD);
  return {
    crossAzGbPerHour: roundUsd(crossAzGb),
    crossRegionGbPerHour: roundUsd(crossRegionGb),
    crossAzUsdPerHour: roundUsd(azUsd),
    crossRegionUsdPerHour: roundUsd(regionUsd),
    usdPerHour: roundUsd(hourly),
    usdPerMonth: monthlyFromHourly(hourly),
    estimatedFromWeights,
  };
}

/**
 * Canonical LLM classification shared by token costing and every HUD.
 * Category wins over VRAM: `agent_orchestrator` is ai_llm with zero default
 * VRAM, and custom AI primitives can likewise have no GPU memory configured.
 */
export function isLlmResource(resourceId: string, vramGbPerReplica: unknown = 0): boolean {
  if (finite(vramGbPerReplica, 0, 0, 1e9) > 0) return true;
  const seed = getSeedResource(resourceId);
  if (seed?.category === "ai_llm") return true;
  return getCustomResource(resourceId)?.category === "ai_llm";
}

function isLlmNode(node: GraphNode): boolean {
  return isLlmResource(node.resourceId, node.vramGbPerReplica);
}

/** Overrides that change simulation physics, cost, or token/KV economics. */
export const TOPOLOGY_SIGNATURE_OVERRIDE_KEYS = [
  "replicationFactor",
  "baseThroughputRps",
  "maxConcurrency",
  "vcpu",
  "memoryGb",
  "cacheHitRate",
  "rateLimitRps",
  "writeRatio",
  "vramGbPerReplica",
  "avgPromptTokens",
  "avgOutputTokens",
  "region",
  "multiAz",
  "clientRps",
  "costPerHourUsd",
] as const;

export interface SignatureNodeLike {
  id: string;
  resourceId: unknown;
  overrides?: unknown;
}

export interface SignatureEdgeLike {
  id: string;
  source: string;
  target: string;
}

/**
 * Structural cache key for canvas-derived cost/telemetry views. Deliberately
 * excludes positions (60fps drags) and includes every simulation/cost/token
 * override so inspector edits can never leave a stale topology cached.
 */
export function canvasTopologySignature(
  nodes: readonly SignatureNodeLike[],
  edges: readonly SignatureEdgeLike[],
): string {
  const nodeKeys = nodes.map((node) => {
    const overrides = typeof node.overrides === "object" && node.overrides !== null
      ? node.overrides as Record<string, unknown>
      : {};
    const parts = TOPOLOGY_SIGNATURE_OVERRIDE_KEYS.map((key) => {
      const value = overrides[key];
      return typeof value === "object" && value !== null ? "" : String(value ?? "");
    });
    return `${node.id}:${String(node.resourceId)}:${parts.join(",")}`;
  });
  const edgeKeys = edges.map((edge) => `${edge.id}:${edge.source}>${edge.target}`);
  return `${nodeKeys.join("|")}#${edgeKeys.join("|")}`;
}

export function computeTokenCost(topology: GraphTopology, options: TopologyCostOptions = {}): TokenCostBreakdown {
  const edgeRps = resolveEdgeRps(topology, options.edgeRps);
  const inputPrice = finite(options.llmInputUsdPerMillionTokens, DEFAULT_LLM_INPUT_USD_PER_MILLION, 0, 1e6);
  const outputPrice = finite(options.llmOutputUsdPerMillionTokens, DEFAULT_LLM_OUTPUT_USD_PER_MILLION, 0, 1e6);
  let inputTokens = 0;
  let outputTokens = 0;
  let llmNodeCount = 0;
  for (const node of topology.nodes) {
    if (!isLlmNode(node)) continue;
    llmNodeCount += 1;
    const rps = estimateNodeRps(topology, node.id, edgeRps);
    const prompt = finite(node.avgPromptTokens, 1024, 1, MAX_TOKENS);
    const output = finite(node.avgOutputTokens, 256, 1, MAX_TOKENS);
    // `rps` is already fleet-wide (aggregate client + inbound flow). Multiplying
    // by replicas again would double-count the same requests and overstate both
    // token volume and spend. Replica count still affects hourly infrastructure
    // cost through nodeHourlyCostUsd / line items.
    inputTokens += cap(rps * prompt * SECONDS_PER_HOUR, MAX_TOKENS);
    outputTokens += cap(rps * output * SECONDS_PER_HOUR, MAX_TOKENS);
  }
  inputTokens = cap(inputTokens, MAX_TOKENS);
  outputTokens = cap(outputTokens, MAX_TOKENS);
  const inputUsd = cap((inputTokens / 1e6) * inputPrice, MAX_COST_USD);
  const outputUsd = cap((outputTokens / 1e6) * outputPrice, MAX_COST_USD);
  const hourly = cap(inputUsd + outputUsd, MAX_COST_USD);
  const totalTokens = inputTokens + outputTokens;
  const blended = totalTokens > 0
    ? cap(((inputTokens * inputPrice) + (outputTokens * outputPrice)) / totalTokens, 1e6)
    : cap((inputPrice + outputPrice) / 2, 1e6);
  return {
    inputTokensPerHour: roundUsd(inputTokens),
    outputTokensPerHour: roundUsd(outputTokens),
    inputUsdPerHour: roundUsd(inputUsd),
    outputUsdPerHour: roundUsd(outputUsd),
    usdPerHour: roundUsd(hourly),
    usdPerMonth: monthlyFromHourly(hourly),
    blendedUsdPerMillionTokens: roundUsd(blended),
    llmNodeCount,
  };
}

/** The single entry point used by the HUD, panel, and every export estimate. */
export function computeTopologyCost(topology: GraphTopology, options: TopologyCostOptions = {}): TopologyCost {
  const lineItems: CostLineItem[] = topology.nodes.map((node) => {
    const unit = resolveUnitCostUsd(node.resourceId, node.costPerHourUsdOverride);
    const replicas = replicasOf(node);
    const hourly = roundUsd(cap(unit * replicas, MAX_COST_USD));
    return {
      nodeId: node.id,
      resourceId: node.resourceId,
      region: typeof node.region === "string" && node.region.length > 0 ? node.region : "us-east-1",
      replicas,
      unitCostUsd: roundUsd(unit),
      hourlyUsd: hourly,
      monthlyUsd: monthlyFromHourly(hourly),
      isCustom: !getSeedResource(node.resourceId) && Boolean(getCustomResource(node.resourceId)),
      isOverridden: typeof node.costPerHourUsdOverride === "number",
    };
  });
  const hourlyUsd = roundUsd(cap(lineItems.reduce((sum, item) => sum + item.hourlyUsd, 0), MAX_COST_USD));
  const requestRps = options.requestRps === undefined
    ? derivedRequestRps(topology)
    : finite(options.requestRps, 0, 0, MAX_RATE);
  return {
    hourlyUsd,
    monthlyUsd: monthlyFromHourly(hourlyUsd),
    requestRps,
    usdPerMillionRequests: usdPerMillionRequests(hourlyUsd, requestRps),
    lineItems,
    egress: computeEgress(topology, options),
    tokens: computeTokenCost(topology, options),
  };
}

export interface LlmEconomicsInput {
  ttftMs?: unknown;
  p50Ms?: unknown;
  p95Ms?: unknown;
  p99Ms?: unknown;
  outputTokens?: unknown;
  promptTokens?: unknown;
  arrivalRps?: unknown;
  vramGbPerReplica?: unknown;
  replicas?: unknown;
  kvCachePct?: unknown;
  concurrentRequests?: unknown;
  kvBytesPerToken?: unknown;
  inputUsdPerMillionTokens?: unknown;
  outputUsdPerMillionTokens?: unknown;
}

export interface LlmEconomics {
  ttftMs: number;
  tpotMs: number;
  outputTokensPerSecond: number;
  tokensPerRequest: number;
  blendedUsdPerMillionTokens: number;
  kvPressurePct: number;
  kvHeadroomPct: number;
  estimatedKvBytes: number;
  kvCapacityBytes: number;
  preempted: boolean;
}

/** Turn one LLM node's telemetry into honest, finite serving economics. */
export function computeLlmEconomics(input: LlmEconomicsInput = {}): LlmEconomics {
  const ttft = finite(input.ttftMs, 0, 0, 600_000);
  const p50 = finite(input.p50Ms, 0, 0, 600_000);
  const output = Math.max(1, Math.floor(finite(input.outputTokens, 256, 1, MAX_TOKENS)));
  const prompt = Math.max(1, Math.floor(finite(input.promptTokens, 1024, 1, MAX_TOKENS)));
  const rps = finite(input.arrivalRps, 0, 0, MAX_RATE);
  const replicas = replicasOf({ replicationFactor: input.replicas } as GraphNode);
  // TPOT is the post-first-token service time divided by generated tokens.
  // If telemetry has not reported TTFT yet, p50 is the conservative upper bound.
  const postFirstMs = Math.max(0, (ttft > 0 ? p50 : p50) - Math.min(p50, ttft));
  const tpot = cap(postFirstMs / output, 600_000);
  const tokensPerSecond = cap(rps * output, MAX_RATE * 1000);
  const inputPrice = finite(input.inputUsdPerMillionTokens, DEFAULT_LLM_INPUT_USD_PER_MILLION, 0, 1e6);
  const outputPrice = finite(input.outputUsdPerMillionTokens, DEFAULT_LLM_OUTPUT_USD_PER_MILLION, 0, 1e6);
  const blended = cap(((prompt * inputPrice) + (output * outputPrice)) / (prompt + output), 1e6);
  const bytesPerToken = finite(input.kvBytesPerToken, DEFAULT_KV_BYTES_PER_TOKEN, 0, 1e12);
  const vramGb = finite(input.vramGbPerReplica, 0, 0, 1e9);
  // Capacity and estimate share ONE byte ceiling and byte-only rounding. Using
  // roundUsd here previously clamped every value above 1 TB to 1e12 while the
  // pressure ratio still used the real value, so >1 TB tiers disagreed.
  const kvCapacityBytes = cap(vramGb * replicas * 1e9, MAX_KV_BYTES);
  const concurrent = finite(
    input.concurrentRequests,
    cap(rps * (p50 / 1000), MAX_RATE),
    0,
    MAX_RATE,
  );
  const estimatedKvBytes = cap(concurrent * (prompt + output) * bytesPerToken, MAX_KV_BYTES);
  const derivedPct = kvCapacityBytes > 0 ? cap((estimatedKvBytes / kvCapacityBytes) * 100, 100) : 0;
  const reportedPct = finite(input.kvCachePct, derivedPct, 0, 100);
  const kvPressurePct = cap(input.kvCachePct === undefined ? derivedPct : reportedPct, 100);
  return {
    ttftMs: roundUsd(ttft),
    tpotMs: roundUsd(tpot),
    outputTokensPerSecond: roundUsd(tokensPerSecond),
    tokensPerRequest: prompt + output,
    blendedUsdPerMillionTokens: roundUsd(blended),
    kvPressurePct: roundUsd(kvPressurePct),
    kvHeadroomPct: roundUsd(100 - kvPressurePct),
    estimatedKvBytes: roundBytes(estimatedKvBytes),
    kvCapacityBytes: roundBytes(kvCapacityBytes),
    preempted: kvPressurePct >= 95,
  };
}

export interface LlmNodeInput extends LlmEconomicsInput {
  nodeId: string;
}

export interface LlmNodeEconomics extends LlmEconomics {
  nodeId: string;
  /** Node-local arrival RPS is already fleet-wide; never multiply by replicas. */
  arrivalRps: number;
  promptTokensPerRequest: number;
  outputTokensPerRequest: number;
  replicas: number;
  vramGbPerReplica: number;
  inputTokensPerHour: number;
  outputTokensPerHour: number;
  usdPerHour: number;
}

/**
 * One tier's economics using ONLY that tier's own shape. Replicas are used for
 * KV capacity (physical memory), not for request/token volume: simulation RPS
 * is already fleet-wide, so multiplying it by replicas double-counts traffic.
 */
export function computeNodeLlmEconomics(input: LlmNodeInput): LlmNodeEconomics {
  const base = computeLlmEconomics(input);
  const rps = finite(input.arrivalRps, 0, 0, MAX_RATE);
  const prompt = Math.max(1, Math.floor(finite(input.promptTokens, 1024, 1, MAX_TOKENS)));
  const output = Math.max(1, Math.floor(finite(input.outputTokens, 256, 1, MAX_TOKENS)));
  const inputPrice = finite(input.inputUsdPerMillionTokens, DEFAULT_LLM_INPUT_USD_PER_MILLION, 0, 1e6);
  const outputPrice = finite(input.outputUsdPerMillionTokens, DEFAULT_LLM_OUTPUT_USD_PER_MILLION, 0, 1e6);
  const inputTokensPerHour = cap(rps * prompt * SECONDS_PER_HOUR, MAX_TOKENS);
  const outputTokensPerHour = cap(rps * output * SECONDS_PER_HOUR, MAX_TOKENS);
  const inputUsd = cap((inputTokensPerHour / 1e6) * inputPrice, MAX_COST_USD);
  const outputUsd = cap((outputTokensPerHour / 1e6) * outputPrice, MAX_COST_USD);
  return {
    ...base,
    nodeId: input.nodeId,
    arrivalRps: roundUsd(rps),
    promptTokensPerRequest: prompt,
    outputTokensPerRequest: output,
    replicas: replicasOf({ replicationFactor: input.replicas } as GraphNode),
    vramGbPerReplica: finite(input.vramGbPerReplica, 0, 0, 1e9),
    inputTokensPerHour: roundUsd(inputTokensPerHour),
    outputTokensPerHour: roundUsd(outputTokensPerHour),
    usdPerHour: roundUsd(cap(inputUsd + outputUsd, MAX_COST_USD)),
  };
}

export interface LlmFleetEconomics extends LlmEconomics {
  nodeCount: number;
  inputTokensPerHour: number;
  outputTokensPerHour: number;
  usdPerHour: number;
  preemptedNodeCount: number;
  /** Preserved per-node results so UIs never have to re-average the fleet. */
  nodes: LlmNodeEconomics[];
}

function emptyFleetEconomics(): LlmFleetEconomics {
  return {
    ttftMs: 0,
    tpotMs: 0,
    outputTokensPerSecond: 0,
    tokensPerRequest: 0,
    blendedUsdPerMillionTokens: 0,
    kvPressurePct: 0,
    kvHeadroomPct: 100,
    estimatedKvBytes: 0,
    kvCapacityBytes: 0,
    preempted: false,
    nodeCount: 0,
    inputTokensPerHour: 0,
    outputTokensPerHour: 0,
    usdPerHour: 0,
    preemptedNodeCount: 0,
    nodes: [],
  };
}

/**
 * Aggregate already-computed per-node economics. Throughput and token volumes
 * are summed; TTFT/TPOT are weighted by each tier's own output throughput; KV
 * pressure is capacity-weighted. No incompatible node shapes are averaged.
 */
export function aggregateNodeLlmEconomics(rows: readonly LlmNodeEconomics[]): LlmFleetEconomics {
  if (rows.length === 0) return emptyFleetEconomics();
  let ttftWeighted = 0;
  let tpotWeighted = 0;
  let throughput = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let usd = 0;
  let kvBytes = 0;
  let kvCapacity = 0;
  let requestRps = 0;
  let tokensPerRequestWeighted = 0;
  let preemptedNodeCount = 0;
  for (const row of rows) {
    const weight = finite(row.outputTokensPerSecond, 0, 0, MAX_RATE * 1000);
    ttftWeighted += finite(row.ttftMs, 0, 0, 600_000) * weight;
    tpotWeighted += finite(row.tpotMs, 0, 0, 600_000) * weight;
    throughput += weight;
    inputTokens += finite(row.inputTokensPerHour, 0, 0, MAX_TOKENS);
    outputTokens += finite(row.outputTokensPerHour, 0, 0, MAX_TOKENS);
    usd += finite(row.usdPerHour, 0, 0, MAX_COST_USD);
    kvBytes += finite(row.estimatedKvBytes, 0, 0, MAX_KV_BYTES);
    kvCapacity += finite(row.kvCapacityBytes, 0, 0, MAX_KV_BYTES);
    const rps = finite(row.arrivalRps, 0, 0, MAX_RATE);
    requestRps += rps;
    tokensPerRequestWeighted += finite(row.tokensPerRequest, 0, 0, MAX_TOKENS) * rps;
    if (row.preempted) preemptedNodeCount += 1;
  }
  throughput = cap(throughput, MAX_RATE * 1000);
  inputTokens = cap(inputTokens, MAX_TOKENS);
  outputTokens = cap(outputTokens, MAX_TOKENS);
  usd = cap(usd, MAX_COST_USD);
  kvBytes = cap(kvBytes, MAX_KV_BYTES);
  kvCapacity = cap(kvCapacity, MAX_KV_BYTES);
  const totalTokens = inputTokens + outputTokens;
  const pressure = kvCapacity > 0 ? cap((kvBytes / kvCapacity) * 100, 100) : 0;
  return {
    ttftMs: roundUsd(throughput > 0 ? ttftWeighted / throughput : 0),
    tpotMs: roundUsd(throughput > 0 ? tpotWeighted / throughput : 0),
    outputTokensPerSecond: roundUsd(throughput),
    tokensPerRequest: roundUsd(requestRps > 0 ? tokensPerRequestWeighted / requestRps : 0),
    blendedUsdPerMillionTokens: roundUsd(totalTokens > 0 ? (usd / totalTokens) * 1e6 : 0),
    kvPressurePct: roundUsd(pressure),
    kvHeadroomPct: roundUsd(100 - pressure),
    estimatedKvBytes: roundBytes(kvBytes),
    kvCapacityBytes: roundBytes(kvCapacity),
    preempted: preemptedNodeCount > 0,
    nodeCount: rows.length,
    inputTokensPerHour: roundUsd(inputTokens),
    outputTokensPerHour: roundUsd(outputTokens),
    usdPerHour: roundUsd(usd),
    preemptedNodeCount,
    nodes: [...rows],
  };
}

export interface TopologyLlmOptions {
  kvBytesPerToken?: unknown;
  inputUsdPerMillionTokens?: unknown;
  outputUsdPerMillionTokens?: unknown;
}

/**
 * Canonical entry point for a live HUD: classify every LLM tier with
 * `isLlmResource`, compute each with its own shape + telemetry, then aggregate.
 */
export function computeTopologyLlmEconomics(
  topology: GraphTopology,
  telemetry: Record<string, NodeTelemetry> | null | undefined,
  options: TopologyLlmOptions = {},
): LlmFleetEconomics {
  const rows = topology.nodes
    .filter((node) => isLlmNode(node))
    .map((node) => {
      const row = telemetry?.[node.id];
      return computeNodeLlmEconomics({
        nodeId: node.id,
        arrivalRps: row?.arrivalRps ?? 0,
        promptTokens: node.avgPromptTokens,
        outputTokens: node.avgOutputTokens,
        replicas: node.replicationFactor,
        vramGbPerReplica: node.vramGbPerReplica,
        ttftMs: row?.ttftMs ?? 0,
        p50Ms: row?.p50Ms ?? 0,
        kvCachePct: row?.kvCachePct,
        ...options,
      });
    });
  return aggregateNodeLlmEconomics(rows);
}

/**
 * Backward-compatible helper for telemetry-only callers. Each id is still
 * evaluated as its own node; supplied defaults are per-node shapes, not a
 * fleet-wide average applied to unrelated tiers.
 */
export function aggregateLlmEconomics(
  telemetry: Record<string, NodeTelemetry> | null | undefined,
  llmNodeIds: readonly string[] = [],
  defaults: LlmEconomicsInput = {},
): LlmFleetEconomics {
  const rows = llmNodeIds
    .map((id) => telemetry?.[id])
    .filter((row): row is NodeTelemetry => Boolean(row))
    .map((row) =>
      computeNodeLlmEconomics({
        ...defaults,
        nodeId: row.nodeId,
        arrivalRps: row.arrivalRps,
        promptTokens: defaults.promptTokens ?? 1024,
        outputTokens: defaults.outputTokens ?? 256,
        replicas: defaults.replicas ?? 1,
        vramGbPerReplica: defaults.vramGbPerReplica ?? 0,
        ttftMs: row.ttftMs,
        p50Ms: row.p50Ms,
        kvCachePct: row.kvCachePct,
      }),
    );
  return aggregateNodeLlmEconomics(rows);
}

export interface GaugeInput {
  p99Ms?: unknown;
  sloP99Ms?: unknown;
  errorRate?: unknown;
  errorBudget?: unknown;
  hourlyUsd?: unknown;
  hourlyBudgetUsd?: unknown;
  cacheHitPct?: unknown;
}

export interface GaugeAxis {
  score: number;
  tone: "good" | "warn" | "bad";
  label: string;
  /** True when no target was declared: the 100 is neutral, not a passing grade. */
  notScored: boolean;
}

export interface TriGauge {
  latency: GaugeAxis;
  resilience: GaugeAxis;
  cost: GaugeAxis;
  overall: number;
}

function axis(score: number, label: string, notScored = false): GaugeAxis {
  const safe = Math.round(cap(score, 100));
  return {
    score: safe,
    tone: notScored ? "warn" : safe >= 75 ? "good" : safe >= 45 ? "warn" : "bad",
    label,
    notScored,
  };
}

/**
 * One linear scale for all three axes: `100 × (1 − usage / target)`, clamped to
 * [0, 100]. Zero usage scores 100; hitting the target scores 0; overshoot stays
 * at 0. A missing target is NOT a pass: the axis is marked `notScored` (neutral
 * 100, excluded from the weighted overall) and its label says "no budget set"
 * or "no SLO set". This replaces the old mixed ratio/binary-100 behaviour.
 */
function utilizationScore(usage: number, target: number): number {
  if (!(target > 0)) return 100;
  return cap(100 * (1 - Math.max(0, usage) / target), 100);
}

export function computeTriGauge(input: GaugeInput = {}): TriGauge {
  const p99 = finite(input.p99Ms, 0, 0, 600_000);
  const slo = finite(input.sloP99Ms, 0, 0, 600_000);
  const latencyScored = slo > 0;
  const latencyScore = utilizationScore(p99, slo);
  const errorRate = clamp01(input.errorRate);
  // No implicit error budget: the caller must declare one for a real grade.
  const budget = input.errorBudget === undefined ? 0 : clamp01(input.errorBudget);
  const resilienceScored = budget > 0;
  const resilienceScore = utilizationScore(errorRate, budget);
  const hourly = finite(input.hourlyUsd, 0, 0, MAX_COST_USD);
  const hourlyBudget = finite(input.hourlyBudgetUsd, 0, 0, MAX_COST_USD);
  const costScored = hourlyBudget > 0;
  let costScore = utilizationScore(hourly, hourlyBudget);
  const cacheBonus = finite(input.cacheHitPct, 0, 0, 100) * 0.05;
  if (costScored) costScore = cap(costScore + cacheBonus, 100);

  const weights = [
    { score: latencyScore, weight: 0.4, scored: latencyScored },
    { score: resilienceScore, weight: 0.3, scored: resilienceScored },
    { score: costScore, weight: 0.3, scored: costScored },
  ];
  const totalWeight = weights.reduce((sum, axisRow) => sum + (axisRow.scored ? axisRow.weight : 0), 0);
  const overall = totalWeight > 0
    ? Math.round(weights.reduce((sum, axisRow) => sum + (axisRow.scored ? axisRow.score * axisRow.weight : 0), 0) / totalWeight)
    : 0;

  return {
    latency: axis(
      latencyScore,
      latencyScored ? `p99 ${Math.round(p99)}ms / SLO ${Math.round(slo)}ms` : `p99 ${Math.round(p99)}ms · no SLO set (not scored)`,
      !latencyScored,
    ),
    resilience: axis(
      resilienceScore,
      resilienceScored
        ? `${(errorRate * 100).toFixed(2)}% errors / ${(budget * 100).toFixed(2)}% budget`
        : `${(errorRate * 100).toFixed(2)}% errors · no budget set (not scored)`,
      !resilienceScored,
    ),
    cost: axis(
      costScore,
      costScored
        ? `$${hourly.toFixed(2)}/h of $${hourlyBudget.toFixed(2)}/h`
        : `$${hourly.toFixed(2)}/h · no budget set (not scored)`,
      !costScored,
    ),
    overall: cap(overall, 100),
  };
}
