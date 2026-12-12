import { describe, expect, it } from "vitest";
import {
  buildDesignDoc,
  buildDesignDocMermaid,
  escapeMarkdownCell,
  escapeMarkdownText,
  escapeMermaidText,
  stableMermaidId,
} from "../designDoc";
import { compileAll, compileMermaid, compileRfc, estimateMonthlyCost } from "../iacCompiler";
import type { GraphTopology, GraphNode } from "@/types/simulation";

function node(id: string, overrides: Partial<GraphNode> = {}): GraphNode {
  return {
    id,
    resourceId: overrides.resourceId ?? "rest_service",
    position: overrides.position ?? { x: 0, y: 0 },
    clientRps: overrides.clientRps ?? 0,
    replicationFactor: overrides.replicationFactor ?? 1,
    baseThroughputRps: overrides.baseThroughputRps ?? 1000,
    maxConcurrency: overrides.maxConcurrency ?? 100,
    cacheHitRate: overrides.cacheHitRate ?? 0,
    rateLimitRps: overrides.rateLimitRps ?? 10000,
    writeRatio: overrides.writeRatio ?? 0.2,
    vramGbPerReplica: overrides.vramGbPerReplica ?? 0,
    avgPromptTokens: overrides.avgPromptTokens ?? 1024,
    avgOutputTokens: overrides.avgOutputTokens ?? 256,
    baseP50Ms: overrides.baseP50Ms ?? 5,
    baseP95Ms: overrides.baseP95Ms ?? 15,
    baseP99Ms: overrides.baseP99Ms ?? 40,
    region: overrides.region ?? "us-east-1",
    loadBalancer: overrides.loadBalancer ?? "round_robin",
    costPerHourUsdOverride: overrides.costPerHourUsdOverride,
  };
}

const hostileTopology: GraphTopology = {
  nodes: [
    node('a[b]', { resourceId: 'api_gateway', region: 'us-"east"-1', replicationFactor: 3 }),
    node('a]b', { resourceId: 'redis_cache', region: 'eu-west-1' }),
    node('pipe|node', { resourceId: 'postgres_db', region: 'eu-west-1', replicationFactor: 2 }),
    node('x<script>alert(1)</script>', { resourceId: 'llm_inference', region: 'us-"east"-1', vramGbPerReplica: 40 }),
  ],
  edges: [
    { id: "e_b", source: "a]b", target: "pipe|node", weight: 1, circuit: "closed", consecutiveErrorTicks: 0 },
    { id: "e_a", source: "a[b]", target: "x<script>alert(1)</script>", weight: 1, circuit: "closed", consecutiveErrorTicks: 0 },
  ],
};

/** Strict structural check of the constrained Mermaid subset we emit.
 * mermaid.parse() itself needs a DOM (dompurify.addHook), which is absent in
 * the Node test environment, so we validate the emitted grammar directly. */
function assertValidMermaid(text: string): void {
  const lines = text.trimEnd().split("\n");
  expect(lines[0]).toBe("flowchart LR");
  let depth = 0;
  const declared = new Set<string>();
  const edgeLines: string[] = [];
  for (const line of lines.slice(1)) {
    if (line.startsWith("  subgraph ")) {
      depth += 1;
      expect(line).toMatch(/^  subgraph r_[A-Za-z0-9_]+\["[^"<>[\]&]*"\]$/);
      continue;
    }
    if (line === "  end") {
      depth -= 1;
      expect(depth).toBeGreaterThanOrEqual(0);
      continue;
    }
    const declaredNode = line.match(/^    (n_[A-Za-z0-9_]+)\["([^"]*)"\]$/);
    if (declaredNode) {
      expect(declared.has(declaredNode[1]!)).toBe(false);
      declared.add(declaredNode[1]!);
      const label = declaredNode[2]!.replace(/<br\/>/g, "");
      expect(label).not.toMatch(/["<>[\]&]/);
      continue;
    }
    expect(line).toMatch(/^  n_[A-Za-z0-9_]+ --> n_[A-Za-z0-9_]+$/);
    edgeLines.push(line);
  }
  expect(depth).toBe(0);
  for (const line of edgeLines) {
    const [, from, to] = line.match(/^  (n_[A-Za-z0-9_]+) --> (n_[A-Za-z0-9_]+)$/)!;
    expect(declared.has(from!)).toBe(true);
    expect(declared.has(to!)).toBe(true);
  }
  expect([...edgeLines]).toEqual([...edgeLines].sort((a, b) => a.localeCompare(b)));
}

describe("designDoc escaping and stability", () => {
  it("escapes every structurally significant Mermaid character in one pass", () => {
    const escaped = escapeMermaidText('He said "hi" <b>[x] & #42; (y) {z} | :');
    expect(escaped).not.toMatch(/["<>[\]&]/);
    expect(escaped).toContain("#quot;");
    expect(escaped).toContain("#60;");
    expect(escaped).toContain("#91;");
    expect(escaped).toContain("#35;");
    expect(escaped).not.toContain("#3835;"); // generated entities are never re-escaped
  });

  it("escapes a backslash before a pipe so Markdown cells cannot be broken out of", () => {
    expect(escapeMarkdownCell("\\|injected")).toBe("\\\\\\|injected");
    expect(escapeMarkdownCell("a\\\\|b")).toBe("a\\\\\\\\\\|b");
    expect(escapeMarkdownCell("plain|cell")).toBe("plain\\|cell");
    const doc = buildDesignDoc({
      nodes: [node("pipe|node", { region: "\\|region" })],
      edges: [],
    });
    // Every table row still has exactly six cells after escaping.
    for (const line of doc.markdown.split("\n").filter((row) => row.startsWith("|"))) {
      const cells = line.split(/(?<!\\)\|/).slice(1, -1);
      expect(cells).toHaveLength(6);
    }
    expect(doc.markdown).toContain("\\\\\\|region");
  });

  it("makes colliding ids stable and unique", () => {
    const used = new Set<string>();
    expect(stableMermaidId("a[b]", used)).toBe("n_a_b");
    expect(stableMermaidId("a]b", used)).toBe("n_a_b_2");
    expect(stableMermaidId("a[b]", new Set())).toBe("n_a_b");
  });

  it("emits valid, escaped, collision-safe Mermaid", () => {
    const mermaid = buildDesignDocMermaid(hostileTopology);
    assertValidMermaid(mermaid);
    expect(mermaid).toContain('["us-#quot;east#quot;-1"]');
    expect(compileMermaid(hostileTopology)).toBe(mermaid);
  });

  it("is byte-identical across repeated builds and shuffled inputs", () => {
    const first = buildDesignDoc(hostileTopology, { title: 'Quote "design"', targetRps: 1000 });
    expect(buildDesignDoc(hostileTopology, { title: 'Quote "design"', targetRps: 1000 }).markdown).toBe(first.markdown);
    const shuffled: GraphTopology = {
      nodes: [...hostileTopology.nodes].reverse(),
      edges: [...hostileTopology.edges].reverse(),
    };
    expect(buildDesignDoc(shuffled, { title: 'Quote "design"', targetRps: 1000 }).markdown).toBe(first.markdown);
    assertValidMermaid(first.mermaid);
  });

  it("includes SLO/security checklists, topology summary, and finite costs", () => {
    const doc = buildDesignDoc(hostileTopology, {
      title: "Checkout",
      sloP99Ms: 200,
      errorBudget: 0.01,
      hourlyBudgetUsd: 20,
    });
    expect(doc.markdown).toContain("# Design document: Checkout");
    expect(doc.markdown).toContain("## 1. Summary");
    expect(doc.markdown).toContain("## 4. Service-level checklist");
    expect(doc.markdown).toContain("## 5. Security checklist");
    expect(doc.markdown).toContain("- [x]");
    expect(doc.markdown).toContain("- [ ]");
    expect(doc.markdown).toContain("per million requests");
    expect(doc.markdown).not.toMatch(/\b20\d{2}-\d{2}-\d{2}\b/);
    expect(doc.markdown).not.toContain("Date:");
    expect(doc.markdown).toContain("pipe\\|node"); // Markdown cell escaping
    expect(Object.keys(doc.stableIds)).toHaveLength(4);
    expect(new Set(Object.values(doc.stableIds)).size).toBe(4);
  });

  it("reports non-zero cross-region egress in the export without live telemetry", () => {
    const topo: GraphTopology = {
      nodes: [node("a", { region: "us-east-1", clientRps: 100 }), node("b", { region: "eu-west-1" })],
      edges: [{ id: "e", source: "a", target: "b", weight: 1, circuit: "closed", consecutiveErrorTicks: 0 }],
    };
    const markdown = buildDesignDoc(topo).markdown;
    const egress = markdown.match(/Egress: \$([\d.]+)\/hour/);
    expect(egress).not.toBeNull();
    expect(Number(egress![1])).toBeGreaterThan(0);
    expect(markdown).toContain("cross-region $0.06");
    // Behavioral assertion: inferred egress is never presented as measured.
    expect(markdown).toContain(
      "- Egress: $0.06/hour (cross-AZ $0.00, cross-region $0.06) (estimated from edge weights)",
    );
  });

  it("labels zero egress with no flow data instead of implying a measured $0", () => {
    const topo: GraphTopology = {
      nodes: [node("a", { region: "us-east-1" }), node("b", { region: "eu-west-1" })],
      edges: [{ id: "e", source: "a", target: "b", weight: 1, circuit: "closed", consecutiveErrorTicks: 0 }],
    };
    const markdown = buildDesignDoc(topo).markdown;
    expect(markdown).toContain("- Egress: $0.00/hour (cross-AZ $0.00, cross-region $0.00) (no traffic telemetry)");
    expect(markdown).not.toContain("(estimated from edge weights)");
  });

  it("compiles exports deterministically now that clocks are gone", () => {
    expect(compileAll(hostileTopology).excalidraw).toBe(compileAll(hostileTopology).excalidraw);
    expect(estimateMonthlyCost(hostileTopology)).toBeGreaterThan(0);
  });
});

describe("FO-04 — hostile Markdown/HTML fields are escaped", () => {
  const hostileTitle = '<script>alert(1)</script> & **bold** [link](https://evil.invalid) `code`';
  const hostileAuthor = '"><img src=x onerror=alert(1)> | #tag _italic_';

  it("escapes design-doc title and author outside table cells", () => {
    const doc = buildDesignDoc(hostileTopology, { title: hostileTitle, author: hostileAuthor });
    expect(doc.markdown).not.toContain("<script>");
    expect(doc.markdown).not.toContain("<img");
    expect(doc.markdown).not.toContain("**bold**");
    expect(doc.markdown).not.toContain("[link](https://evil.invalid)");
    expect(doc.markdown).toContain("&lt;script&gt;");
    expect(doc.markdown).toContain("&lt;img");
    expect(doc.markdown).toContain("&amp;");
    expect(doc.markdown).toContain("\\*\\*bold\\*\\*");
    expect(doc.markdown).toContain("\\[link\\]\\(https://evil.invalid\\)");
    expect(doc.markdown).toContain("\\|");
    expect(doc.markdown).toContain("\\#tag");
    expect(escapeMarkdownText("a\\b|c&<d>")).toBe("a\\\\b\\|c&amp;&lt;d&gt;");
  });

  it("escapes RFC title/author/date and user-controlled table cells", () => {
    const rfc = compileRfc(hostileTopology, {
      title: hostileTitle,
      author: hostileAuthor,
      date: "<b>2025-01-01</b>",
    });
    expect(rfc).not.toContain("<script>");
    expect(rfc).not.toContain("<img");
    expect(rfc).not.toContain("<b>2025-01-01</b>");
    expect(rfc).toContain("&lt;script&gt;");
    expect(rfc).toContain("&lt;b&gt;2025-01-01&lt;/b&gt;");
    expect(rfc).toContain("\\*\\*bold\\*\\*");
    // Node ids/resource ids in the capacity table and risk list are escaped too.
    expect(rfc).not.toContain("| x<script>alert(1)</script> |");
  });

  it("escapes ampersands in table cells without breaking existing escapes", () => {
    expect(escapeMarkdownCell("a & b <c> | d")).toBe("a &amp; b &lt;c&gt; \\| d");
    expect(escapeMarkdownCell("pipe\\|node")).toBe("pipe\\\\\\|node");
  });
});
