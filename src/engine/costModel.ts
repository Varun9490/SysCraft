import { getSeedResource } from "@/data/seedResources";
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

/** Per-replica hourly price from seed catalog, custom registry, or override. */
export function resolveUnitCostUsd(resourceId: string, override?: unknown): number {
  if (typeof override === "number" && Number.isFinite(override)) return finite(override, 0, 0, MAX_COST_USD);
  const seed = getSeedResource(resourceId);
  if (seed) return finite(seed.defaults.costPerHourUsd, 0, 0, MAX_COST_USD);
  const custom = getCustomResource(resourceId);
  return finite(custom?.costPerHourUsd, 0.12, 0, MAX_COST_USD);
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
  /** Measured per-edge RPS from sim telemetry; falls back to static flow weights. */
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

/** Approximate the RPS arriving at a node (entry clientRps + inbound edge flow). */
function estimateNodeRps(topology: GraphTopology, nodeId: string, edgeRps: Record<string, number>): number {
  const node = topology.nodes.find((candidate) => candidate.id === nodeId);
  if (!node) return 0;
  let inbound = 0;
  for (const edge of topology.edges) {
    if (edge.target !== nodeId) continue;
    const measured = edgeRps[edge.id];
    inbound += finite(measured, 0, 0, MAX_RATE);
  }
  return cap(finite(node.clientRps, 0, 0, MAX_RATE) + inbound, MAX_RATE);
}

export function computeEgress(topology: GraphTopology, options: TopologyCostOptions = {}): EgressBreakdown {
  const edgeRps = options.edgeRps ?? {};
  const bytes = finite(options.bytesPerRequest, DEFAULT_BYTES_PER_REQUEST, 0, 1e9);
  const azRate = finite(options.crossAzUsdPerGb, DEFAULT_CROSS_AZ_USD_PER_GB, 0, 1000);
  const regionRate = finite(options.crossRegionUsdPerGb, DEFAULT_CROSS_REGION_USD_PER_GB, 0, 1000);
  const regionById = new Map(topology.nodes.map((node) => [node.id, node.region]));
  let crossAzGb = 0;
  let crossRegionGb = 0;
  for (const edge of topology.edges) {
    const rps = finite(edgeRps[edge.id] ?? 0, 0, 0, MAX_RATE);
    if (rps <= 0) continue;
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
  };
}

function isLlmNode(node: GraphNode): boolean {
  if (node.vramGbPerReplica > 0) return true;
  const seed = getSeedResource(node.resourceId);
  if (seed?.category === "ai_llm") return true;
  return getCustomResource(node.resourceId)?.category === "ai_llm";
}

export function computeTokenCost(topology: GraphTopology, options: TopologyCostOptions = {}): TokenCostBreakdown {
  const edgeRps = options.edgeRps ?? {};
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
    inputTokens += cap(rps * prompt * SECONDS_PER_HOUR * replicasOf(node), MAX_TOKENS);
    outputTokens += cap(rps * output * SECONDS_PER_HOUR * replicasOf(node), MAX_TOKENS);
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
  const kvCapacityBytes = cap(vramGb * replicas * 1e9, 1e18);
  const concurrent = finite(
    input.concurrentRequests,
    cap(rps * (p50 / 1000), MAX_RATE),
    0,
    MAX_RATE,
  );
  const estimatedKvBytes = cap(concurrent * (prompt + output) * bytesPerToken, 1e18);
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
    estimatedKvBytes: roundUsd(estimatedKvBytes),
    kvCapacityBytes: roundUsd(kvCapacityBytes),
    preempted: kvPressurePct >= 95,
  };
}

/** Aggregate LLM economics across a telemetry dictionary (finite even when empty). */
export function aggregateLlmEconomics(
  telemetry: Record<string, NodeTelemetry> | null | undefined,
  llmNodeIds: readonly string[] = [],
  defaults: LlmEconomicsInput = {},
): LlmEconomics {
  const rows = llmNodeIds
    .map((id) => telemetry?.[id])
    .filter((row): row is NodeTelemetry => Boolean(row));
  if (rows.length === 0) return computeLlmEconomics(defaults);
  let ttft = 0;
  let p50 = 0;
  let output = 0;
  let prompt = 0;
  let rps = 0;
  let kv = 0;
  for (const row of rows) {
    ttft += finite(row.ttftMs, 0, 0, 600_000);
    p50 += finite(row.p50Ms, 0, 0, 600_000);
    output += finite(defaults.outputTokens, 256, 1, MAX_TOKENS);
    prompt += finite(defaults.promptTokens, 1024, 1, MAX_TOKENS);
    rps += finite(row.arrivalRps, 0, 0, MAX_RATE);
    kv += finite(row.kvCachePct, 0, 0, 100);
  }
  return computeLlmEconomics({
    ...defaults,
    ttftMs: ttft / rows.length,
    p50Ms: p50 / rows.length,
    outputTokens: output / rows.length,
    promptTokens: prompt / rows.length,
    arrivalRps: rps,
    kvCachePct: kv / rows.length,
  });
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
}

export interface TriGauge {
  latency: GaugeAxis;
  resilience: GaugeAxis;
  cost: GaugeAxis;
  overall: number;
}

function axis(score: number, label: string): GaugeAxis {
  const safe = Math.round(cap(score, 100));
  return {
    score: safe,
    tone: safe >= 75 ? "good" : safe >= 45 ? "warn" : "bad",
    label,
  };
}

/** Latency / Resilience / Cost, each finite in [0, 100]. No budget = neutral 100. */
export function computeTriGauge(input: GaugeInput = {}): TriGauge {
  const p99 = finite(input.p99Ms, 0, 0, 600_000);
  const slo = finite(input.sloP99Ms, 0, 0, 600_000);
  const latencyScore = slo > 0 ? cap((slo / Math.max(1, p99)) * 100, 100) : 100;
  const errorRate = clamp01(input.errorRate);
  const budget = clamp01(input.errorBudget === undefined ? 0.01 : input.errorBudget);
  const resilienceScore = budget > 0 ? cap((1 - errorRate / budget) * 100, 100) : 100;
  const hourly = finite(input.hourlyUsd, 0, 0, MAX_COST_USD);
  const hourlyBudget = finite(input.hourlyBudgetUsd, 0, 0, MAX_COST_USD);
  let costScore = hourlyBudget > 0 ? cap((hourlyBudget / Math.max(1e-9, hourly)) * 100, 100) : 100;
  const cacheBonus = finite(input.cacheHitPct, 0, 0, 100) * 0.05;
  costScore = cap(costScore + (hourlyBudget > 0 ? cacheBonus : 0), 100);
  const overall = Math.round((latencyScore * 0.4 + resilienceScore * 0.3 + costScore * 0.3));
  return {
    latency: axis(latencyScore, slo > 0 ? `p99 ${Math.round(p99)}ms / SLO ${Math.round(slo)}ms` : "p99 · no SLO set"),
    resilience: axis(resilienceScore, `${(errorRate * 100).toFixed(2)}% errors / ${(budget * 100).toFixed(2)}% budget`),
    cost: axis(costScore, hourlyBudget > 0 ? `$${hourly.toFixed(2)}/h of $${hourlyBudget.toFixed(2)}/h` : `$${hourly.toFixed(2)}/h · no budget set`),
    overall: cap(overall, 100),
  };
}
