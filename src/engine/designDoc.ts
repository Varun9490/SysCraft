import { getSeedResource } from "@/data/seedResources";
import { getCustomResource } from "@/store/customResourceRegistry";
import type { GraphTopology, GraphNode } from "@/types/simulation";
import { computeTopologyCost, egressNote, finite } from "./costModel";

/**
 * Deterministic design-document export.
 *
 * Every ordering is stable (sorted by id), every identifier is collision-safe,
 * every user string is escaped before it reaches Mermaid or a Markdown table,
 * and nothing reads a clock or RNG. Calling this twice on the same topology
 * produces byte-identical output, so docs diff cleanly in version control.
 *
 * Mermaid's own `parse()` needs a DOM (dompurify.addHook), so tests validate the
 * constrained syntax we emit with a strict structural checker instead.
 */

export interface DesignDocOptions {
  title?: string;
  author?: string;
  targetRps?: number;
  sloP99Ms?: number;
  errorBudget?: number;
  hourlyBudgetUsd?: number;
}

export interface DesignDocResult {
  markdown: string;
  mermaid: string;
  /** raw node id → stable Mermaid identifier, for cross-referencing. */
  stableIds: Record<string, string>;
}

const MERMAID_ENTITIES: Record<string, string> = {
  "#": "#35;",
  "&": "#38;",
  '"': "#quot;",
  "<": "#60;",
  ">": "#62;",
  "[": "#91;",
  "]": "#93;",
  "{": "#123;",
  "}": "#125;",
  "(": "#40;",
  ")": "#41;",
  "|": "#124;",
  ";": "#59;",
  ":": "#58;",
};

export function boundedText(value: unknown, max = 120, fallback = ""): string {
  if (typeof value !== "string") return fallback;
  const text = value.replace(/\s+/g, " ").trim().slice(0, max);
  return text.length > 0 ? text : fallback;
}

/** Escape a single label: one pass so generated `#..;` entities are never re-escaped. */
export function escapeMermaidText(value: unknown, max = 120): string {
  const text = boundedText(value, max, "");
  return text.replace(/[#&"<>[\]{}()|;:]/g, (char) => MERMAID_ENTITIES[char] ?? char);
}

/**
 * Escape a Markdown table cell so user text cannot inject columns or HTML.
 * Backslashes must be escaped BEFORE pipes: an input of `\|` would otherwise
 * become `\\|` (a literal backslash followed by an unescaped delimiter),
 * letting the text break out of its cell. Order: backslash → pipe → markup.
 */
export function escapeMarkdownCell(value: unknown, max = 120): string {
  return boundedText(value, max, "-")
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/`/g, "'")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Escape a user-controlled Markdown field outside a table cell: headings and
 * the author line are raw Markdown/HTML injection points. Whitespace is
 * collapsed first, so no injected newline can create a new block. Backslashes
 * are escaped before all other markup so entities stay literal.
 */
export function escapeMarkdownText(value: unknown, max = 120, fallback = ""): string {
  return boundedText(value, max, fallback)
    .replace(/\\/g, "\\\\")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/([`*_[\]()#+|~!])/g, "\\$1");
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "node";
}

/** Stable, unique, Mermaid-safe identifier; collisions get a deterministic suffix. */
export function stableMermaidId(rawId: string, used: Set<string>, prefix = "n"): string {
  const base = `${prefix}_${slug(rawId)}`;
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = `${base}_${suffix}`;
    suffix += 1;
  }
  used.add(candidate);
  return candidate;
}

function sortedNodes(topology: GraphTopology): GraphNode[] {
  // id is unique in a well-formed topology; the tie-breakers make even a
  // malformed duplicate-id payload produce byte-identical output.
  return [...topology.nodes].sort((a, b) =>
    a.id.localeCompare(b.id) ||
    a.resourceId.localeCompare(b.resourceId) ||
    a.region.localeCompare(b.region),
  );
}

function categoryOf(resourceId: string): string {
  return getSeedResource(resourceId)?.category ?? getCustomResource(resourceId)?.category ?? "compute";
}

/** Escaped, collision-safe flowchart with deterministic region grouping. */
export function buildDesignDocMermaid(topology: GraphTopology): string {
  const nodes = sortedNodes(topology);
  const usedIds = new Set<string>();
  const idByNode = new Map<string, string>();
  for (const node of nodes) {
    if (!idByNode.has(node.id)) idByNode.set(node.id, stableMermaidId(node.id, usedIds));
  }

  const lines = ["flowchart LR"];
  const emitted = new Set<string>();
  const byRegion = new Map<string, GraphNode[]>();
  for (const node of nodes) {
    const region = typeof node.region === "string" && node.region.length > 0 ? node.region : "us-east-1";
    const bucket = byRegion.get(region) ?? [];
    bucket.push(node);
    byRegion.set(region, bucket);
  }
  const usedRegions = new Set<string>();
  for (const region of [...byRegion.keys()].sort((a, b) => a.localeCompare(b))) {
    const subgraph = stableMermaidId(region, usedRegions, "r");
    lines.push(`  subgraph ${subgraph}["${escapeMermaidText(region, 80)}"]`);
    for (const node of byRegion.get(region) ?? []) {
      const id = idByNode.get(node.id) ?? stableMermaidId(node.id, usedIds);
      // Malformed payloads can repeat a raw id; a Mermaid node may only be
      // declared once, so the first (deterministically sorted) writer wins.
      if (emitted.has(id)) continue;
      emitted.add(id);
      const label = `${escapeMermaidText(node.id, 40)}<br/>${escapeMermaidText(node.resourceId, 60)}<br/>c=${Math.max(1, Math.floor(finite(node.replicationFactor, 1, 1, 1024)))}`;
      lines.push(`    ${id}["${label}"]`);
    }
    lines.push("  end");
  }

  const edges = [...topology.edges]
    .filter((edge) => idByNode.has(edge.source) && idByNode.has(edge.target) && edge.source !== edge.target)
    .sort((a, b) =>
      `${a.source}>${a.target}#${a.id}`.localeCompare(`${b.source}>${b.target}#${b.id}`),
    );
  for (const edge of edges) {
    lines.push(`  ${idByNode.get(edge.source)} --> ${idByNode.get(edge.target)}`);
  }
  return `${lines.join("\n")}\n`;
}

function checklist(rows: Array<{ done: boolean; text: string }>): string[] {
  return rows.map((row) => `- [${row.done ? "x" : " "}] ${row.text}`);
}

export function buildDesignDoc(topology: GraphTopology, options: DesignDocOptions = {}): DesignDocResult {
  const nodes = sortedNodes(topology);
  const mermaid = buildDesignDocMermaid(topology);
  // Cost line items are derived from the same sorted view, so even a malformed
  // payload with duplicate ids produces byte-identical Markdown.
  const sortedTopology: GraphTopology = {
    nodes,
    edges: [...topology.edges].sort((a, b) => `${a.id}|${a.source}|${a.target}`.localeCompare(`${b.id}|${b.source}|${b.target}`)),
  };
  const cost = computeTopologyCost(sortedTopology, {
    requestRps: options.targetRps === undefined ? undefined : finite(options.targetRps, 0, 0, 1e9),
  });
  // Never present inferred or absent egress as a measured number in the doc.
  const egressCaption = egressNote(cost.egress);
  const targetIds = new Set(topology.edges.map((edge) => edge.target));
  const entries = nodes.filter((node) => !targetIds.has(node.id));
  const regions = [...new Set(nodes.map((node) => typeof node.region === "string" && node.region.length > 0 ? node.region : "us-east-1"))].sort((a, b) => a.localeCompare(b));
  const replicas = nodes.reduce((sum, node) => sum + Math.max(1, Math.floor(finite(node.replicationFactor, 1, 1, 1024))), 0);
  const stableIds: Record<string, string> = {};
  const used = new Set<string>();
  for (const node of nodes) stableIds[node.id] = stableMermaidId(node.id, used);

  const title = escapeMarkdownText(options.title, 100, "Untitled system");
  const author = escapeMarkdownText(options.author, 100, "SysCraft workbench");
  const slo = finite(options.sloP99Ms, 0, 0, 600_000);
  const errorBudget = finite(options.errorBudget, 0, 0, 1);
  const hourlyBudget = finite(options.hourlyBudgetUsd, 0, 0, 1e12);

  const hasCache = nodes.some((node) => finite(node.cacheHitRate, 0, 0, 1) > 0 || categoryOf(node.resourceId) === "cache");
  const hasEdge = nodes.some((node) => categoryOf(node.resourceId) === "edge");
  const hasSecurity = nodes.some((node) => categoryOf(node.resourceId) === "security");
  const hasObservability = nodes.some((node) => categoryOf(node.resourceId) === "observability");
  const hasQueue = nodes.some((node) => ["messaging", "streaming"].includes(categoryOf(node.resourceId)));
  const hasRateLimit = nodes.some((node) => finite(node.rateLimitRps, 0, 0, 1e9) > 0);
  const databases = nodes.filter((node) => categoryOf(node.resourceId) === "database");
  const resilientEntries = entries.length > 0 && entries.every((node) => Math.max(1, Math.floor(finite(node.replicationFactor, 1, 1, 1024))) >= 3);
  const crossRegionEdges = topology.edges.filter((edge) => {
    const from = nodes.find((node) => node.id === edge.source)?.region ?? "us-east-1";
    const to = nodes.find((node) => node.id === edge.target)?.region ?? "us-east-1";
    return from !== to;
  });

  const lines: string[] = [
    `# Design document: ${title}`,
    ``,
    `Author: ${author}`,
    ``,
    `## 1. Summary`,
    ``,
    `- Components: ${nodes.length}`,
    `- Links: ${topology.edges.length}`,
    `- Replicas: ${replicas}`,
    `- Regions: ${regions.length > 0 ? regions.map((region) => escapeMarkdownCell(region, 80)).join(", ") : "none"}`,
    `- Entry throughput: ${Math.round(cost.requestRps).toLocaleString("en-US")} rps`,
    `- Compute burn: $${cost.hourlyUsd.toFixed(2)}/hour · $${cost.monthlyUsd.toFixed(2)}/month · $${cost.usdPerMillionRequests.toFixed(2)} per million requests`,
    `- Egress: $${cost.egress.usdPerHour.toFixed(2)}/hour (cross-AZ $${cost.egress.crossAzUsdPerHour.toFixed(2)}, cross-region $${cost.egress.crossRegionUsdPerHour.toFixed(2)})${egressCaption ? ` ${egressCaption}` : ""}`,
    `- LLM tokens: $${cost.tokens.usdPerHour.toFixed(2)}/hour across ${cost.tokens.llmNodeCount} model tier${cost.tokens.llmNodeCount === 1 ? "" : "s"}`,
    ``,
    `## 2. Architecture`,
    ``,
    "```mermaid",
    mermaid.trimEnd(),
    "```",
    ``,
    `## 3. Capacity and cost`,
    ``,
    `| Stable ID | Source ID | Primitive | Replicas | Region | USD/hour |`,
    `| --- | --- | --- | --- | --- | --- |`,
    ...nodes.map((node) => {
      const id = stableIds[node.id] ?? "n_node";
      const unit = finite(node.costPerHourUsdOverride, 0, 0, 1e12);
      const line = cost.lineItems.find((item) => item.nodeId === node.id);
      return `| ${id} | ${escapeMarkdownCell(node.id, 64)} | ${escapeMarkdownCell(node.resourceId, 128)} | ${Math.max(1, Math.floor(finite(node.replicationFactor, 1, 1, 1024)))} | ${escapeMarkdownCell(node.region, 80)} | $${(line?.hourlyUsd ?? unit).toFixed(2)} |`;
    }),
    ``,
    `## 4. Service-level checklist`,
    ``,
    ...checklist([
      { done: slo > 0, text: slo > 0 ? `p99 SLO declared at ${Math.round(slo)} ms.` : "Declare a p99 SLO before sign-off." },
      { done: errorBudget > 0, text: errorBudget > 0 ? `Error budget declared at ${(errorBudget * 100).toFixed(2)}%.` : "Declare an error budget (suggest 1%)." },
      { done: resilientEntries, text: resilientEntries ? "Entry tiers run at least three replicas." : "Run entry tiers at three or more replicas." },
      { done: regions.length >= 2, text: regions.length >= 2 ? `Blast radius split across ${regions.length} regions.` : "Deploy across at least two regions." },
      { done: hasCache, text: hasCache ? "Caching tier present to absorb read heat." : "Add a cache tier in front of the durable store." },
      { done: hasQueue, text: hasQueue ? "Queue/stream buffer present between tiers." : "Buffer writes through a queue or log." },
      { done: hasRateLimit, text: hasRateLimit ? "Rate limits configured on at least one tier." : "Configure an ingress rate limit." },
      { done: hourlyBudget > 0, text: hourlyBudget > 0 ? `Hourly budget declared at $${hourlyBudget.toFixed(2)}.` : "Declare an hourly spend budget." },
    ]),
    ``,
    `## 5. Security checklist`,
    ``,
    ...checklist([
      { done: hasEdge, text: hasEdge ? "TLS-terminating edge present." : "Terminate TLS at a managed edge." },
      { done: hasSecurity, text: hasSecurity ? "WAF/auth control present." : "Add a WAF or authentication gateway." },
      { done: databases.length > 0 && databases.every((node) => Math.max(1, Math.floor(finite(node.replicationFactor, 1, 1, 1024))) >= 2), text: databases.length === 0 ? "No database tier to harden." : databases.every((node) => Math.max(1, Math.floor(finite(node.replicationFactor, 1, 1, 1024))) >= 2) ? "No single-replica database remains." : "Promote single-replica databases to replicas across AZs." },
      { done: hasObservability, text: hasObservability ? "Observability/audit tier present." : "Add structured logging, metrics, and tracing." },
      { done: crossRegionEdges.length > 0, text: `${crossRegionEdges.length} cross-region link${crossRegionEdges.length === 1 ? "" : "s"} enumerated; confirm each is encrypted and authorized.` },
    ]),
    ``,
    `## 6. Cross-region links`,
    ``,
    ...(crossRegionEdges.length > 0
      ? crossRegionEdges.map((edge) => `- ${escapeMarkdownCell(edge.source, 64)} → ${escapeMarkdownCell(edge.target, 64)} (${escapeMarkdownCell(nodes.find((node) => node.id === edge.source)?.region ?? "us-east-1", 80)} → ${escapeMarkdownCell(nodes.find((node) => node.id === edge.target)?.region ?? "us-east-1", 80)})`).sort((a, b) => a.localeCompare(b))
      : ["- None: every link stays inside one region."]),
    ``,
  ];
  return { markdown: `${lines.join("\n")}\n`, mermaid, stableIds };
}
