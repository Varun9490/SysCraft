import { describe, it, expect } from "vitest";
import {
  compileAll,
  compileDockerCompose,
  compileExcalidraw,
  compileKubernetes,
  compileTerraform,
  estimateMonthlyCost,
} from "../iacCompiler";
import type { GraphNode, GraphTopology } from "@/types/simulation";

const topo: GraphTopology = {
  nodes: [
    { id: "n1", resourceId: "postgres_db", position: { x: 0, y: 0 }, clientRps: 0, replicationFactor: 2, baseThroughputRps: 5000, maxConcurrency: 200, cacheHitRate: 0, rateLimitRps: 10000, writeRatio: 0.3, vramGbPerReplica: 0, avgPromptTokens: 1024, avgOutputTokens: 256, baseP50Ms: 5, baseP95Ms: 15, baseP99Ms: 40, region: "us-east-1", loadBalancer: "round_robin" },
    { id: "n2", resourceId: "redis_cache", position: { x: 100, y: 0 }, clientRps: 0, replicationFactor: 1, baseThroughputRps: 20000, maxConcurrency: 1000, cacheHitRate: 0.9, rateLimitRps: 10000, writeRatio: 0.1, vramGbPerReplica: 0, avgPromptTokens: 1024, avgOutputTokens: 256, baseP50Ms: 1, baseP95Ms: 3, baseP99Ms: 8, region: "us-east-1", loadBalancer: "round_robin" },
  ],
  edges: [{ id: "e1", source: "n2", target: "n1", weight: 1, circuit: "closed", consecutiveErrorTicks: 0 }],
};

describe("iacCompiler", () => {
  it("compiles all formats without throwing", () => {
    const out = compileAll(topo);
    expect(Object.keys(out)).toEqual(["terraform", "docker", "kubernetes", "mermaid", "rfc", "excalidraw"]);
    for (const k of Object.keys(out)) expect(out[k as keyof typeof out].length).toBeGreaterThan(0);
  });
  it("estimateMonthlyCost is positive", () => {
    expect(estimateMonthlyCost(topo)).toBeGreaterThan(0);
  });
  it("respects costPerHourUsdOverride", () => {
    const t2: GraphTopology = { ...topo, nodes: topo.nodes.map((n) => ({ ...n, costPerHourUsdOverride: 99 })) };
    expect(estimateMonthlyCost(t2)).toBeGreaterThan(estimateMonthlyCost(topo));
  });
  it("rfc uses provided date", () => {
    const out = compileAll(topo, { date: "2025-01-01" });
    expect(out.rfc).toContain("Date: 2025-01-01");
  });
});

describe("iacCompiler — Terraform identifier and string safety", () => {
  it("gives colliding slug names distinct Terraform identifiers", () => {
    const collide: GraphTopology = {
      nodes: [
        { ...topo.nodes[0]!, id: "a-b", resourceId: "rest_service" },
        { ...topo.nodes[0]!, id: "a_b", resourceId: "rest_service" },
        { ...topo.nodes[0]!, id: "a.b", resourceId: "rest_service" },
      ],
      edges: [],
    };
    const terraform = compileTerraform(collide);
    const names = [...terraform.matchAll(/resource "aws_ecs_service" "([^"]+)"/g)].map((match) => match[1]);
    expect(names).toHaveLength(3);
    expect(new Set(names).size).toBe(3);
    expect(names.every((name) => /^[a-z0-9_]+$/.test(name ?? ""))).toBe(true);
  });

  it("JSON-escapes region strings and neutralises HCL interpolation", () => {
    const region = 'us-"east"-1\\a${var.evil}';
    const hostile: GraphTopology = {
      nodes: [{ ...topo.nodes[0]!, region }],
      edges: [],
    };
    const terraform = compileTerraform(hostile);
    expect(terraform).toContain(JSON.stringify(region).replace(/\$\{/g, "$${"));
    expect(terraform).not.toContain('Region = "us-"east"-1');
    expect(terraform).not.toContain('Value = "us-"east"-1');
    expect(terraform).not.toContain('"${var.evil}"');
  });
});

function graphNode(id: string, resourceId: string, overrides: Partial<GraphNode> = {}): GraphNode {
  return {
    id,
    resourceId,
    position: overrides.position ?? { x: 0, y: 0 },
    clientRps: 0,
    replicationFactor: overrides.replicationFactor ?? 1,
    baseThroughputRps: overrides.baseThroughputRps ?? 1000,
    maxConcurrency: 500,
    cacheHitRate: 0,
    rateLimitRps: 10000,
    writeRatio: 0.2,
    vramGbPerReplica: 0,
    avgPromptTokens: 1024,
    avgOutputTokens: 256,
    baseP50Ms: 5,
    baseP95Ms: 15,
    baseP99Ms: 40,
    region: overrides.region ?? "us-east-1",
    loadBalancer: "round_robin",
  };
}

interface K8sDoc {
  kind: string;
  name: string;
  text: string;
}

function kubernetesDocs(text: string): K8sDoc[] {
  return text
    .split(/^---$/m)
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.length > 0 && /^kind: /m.test(chunk))
    .map((chunk) => ({
      kind: /^kind: (\w+)$/m.exec(chunk)?.[1] ?? "",
      name: /^  name: (.+)$/m.exec(chunk)?.[1] ?? "",
      text: chunk,
    }));
}

const DNS_1123 = /^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$/;
const IANA_SVC = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;

describe("iacCompiler — Kubernetes validity", () => {
  it("emits unique DNS-1123 metadata names for colliding and truncated ids", () => {
    const ids = ["a-b", "a_b", "a.b", "node with space", 'quote"id', "üñïçødé", `${"x".repeat(80)}a`, `${"x".repeat(80)}b`];
    const topology: GraphTopology = { nodes: ids.map((id) => graphNode(id, "rest_service")), edges: [] };
    const docs = kubernetesDocs(compileKubernetes(topology));
    expect(docs).toHaveLength(ids.length * 2);
    for (const doc of docs) {
      expect(doc.name).toMatch(DNS_1123);
      expect(doc.name.length).toBeLessThanOrEqual(253);
    }
    for (const kind of ["Deployment", "Service"]) {
      const names = docs.filter((doc) => doc.kind === kind).map((doc) => doc.name);
      expect(names).toHaveLength(ids.length);
      expect(new Set(names).size).toBe(names.length);
    }
  });

  it("emits IANA-safe, unique port names within the length limits", () => {
    const topology: GraphTopology = {
      nodes: [graphNode("edge", "cdn_edge"), graphNode("obs", "observability_stack"), graphNode("kube", "kube_apiserver")],
      edges: [],
    };
    const docs = kubernetesDocs(compileKubernetes(topology));
    const portNames = (text: string): string[] => {
      const lines = text.split("\n");
      const names: string[] = [];
      for (let i = 0; i < lines.length; i += 1) {
        const header = /^(\s*)ports:$/.exec(lines[i]!);
        if (!header) continue;
        const portsIndent = header[1]!.length;
        for (let j = i + 1; j < lines.length; j += 1) {
          const line = lines[j]!;
          if (line.trim().length === 0) continue;
          const indent = /^\s*/.exec(line)![0].length;
          if (indent <= portsIndent) break;
          const match = /^\s*- name: (.+)$/.exec(line);
          if (match) names.push(match[1]!);
        }
      }
      return names;
    };
    for (const doc of docs) {
      const names = portNames(doc.text);
      expect(names.length).toBeGreaterThan(0);
      expect(new Set(names).size).toBe(names.length);
      for (const name of names) {
        expect(name).toMatch(IANA_SVC);
        expect(/[a-z]/.test(name)).toBe(true);
        expect(name.length).toBeLessThanOrEqual(doc.kind === "Deployment" ? 15 : 63);
      }
    }
  });

  it("clamps hostile replica counts to finite integers", () => {
    const cases: Array<[number, string]> = [
      [Number.POSITIVE_INFINITY, "1024"],
      [Number.NaN, "1"],
      [0, "1"],
    ];
    for (const [replicationFactor, expected] of cases) {
      const topology: GraphTopology = { nodes: [graphNode("db-1", "postgres_db", { replicationFactor })], edges: [] };
      expect(compileKubernetes(topology)).toContain(`replicas: ${expected}`);
    }
  });
});

describe("iacCompiler — Docker Compose validity", () => {
  it("dedupes service keys and resolves every depends_on target", () => {
    const topology: GraphTopology = {
      nodes: [graphNode("a-b", "rest_service"), graphNode("a_b", "rest_service"), graphNode("a.b", "rest_service")],
      edges: [{ id: "e1", source: "a-b", target: "a_b", weight: 1, circuit: "closed", consecutiveErrorTicks: 0 }],
    };
    const compose = compileDockerCompose(topology);
    const keys = [...compose.matchAll(/^  ([A-Za-z0-9_.-]+):$/gm)].map((match) => match[1]!);
    expect(keys).toHaveLength(3);
    expect(new Set(keys).size).toBe(3);
    const deps = [...compose.matchAll(/^      - ([a-z0-9_]+)$/gm)].map((match) => match[1]!);
    expect(deps.length).toBeGreaterThan(0);
    for (const dep of deps) expect(keys).toContain(dep);
  });

  it("emits services: {} for an empty canvas", () => {
    const compose = compileDockerCompose({ nodes: [], edges: [] });
    expect(compose).toContain("services: {}");
  });

  it("skips dangling edge sources instead of emitting undefined depends_on", () => {
    const topology: GraphTopology = {
      nodes: [graphNode("db-1", "postgres_db")],
      edges: [{ id: "e1", source: "ghost", target: "db-1", weight: 1, circuit: "closed", consecutiveErrorTicks: 0 }],
    };
    expect(compileDockerCompose(topology)).not.toContain("ghost");
  });

  it("allocates unique host ports when the same primitive repeats", () => {
    const topology: GraphTopology = { nodes: [graphNode("edge-a", "cdn_edge"), graphNode("edge-b", "cdn_edge")], edges: [] };
    const hostPorts = [...compileDockerCompose(topology).matchAll(/- "(\d+):\d+"/g)].map((match) => match[1]!);
    expect(hostPorts).toHaveLength(6);
    expect(new Set(hostPorts).size).toBe(hostPorts.length);
  });

  it("YAML-quotes hostile region strings in Compose and Kubernetes", () => {
    const region = 'us: east-1\ninjected "region"';
    const topology: GraphTopology = { nodes: [graphNode("db-1", "postgres_db", { region })], edges: [] };
    const escaped = JSON.stringify(region);
    expect(compileDockerCompose(topology)).toContain(`REGION: ${escaped}`);
    expect(compileKubernetes(topology)).toContain(`value: ${escaped}`);
  });
});

describe("iacCompiler — Terraform hardening", () => {
  it("emits an encrypted, access-logged S3 bucket pair", () => {
    const terraform = compileTerraform({ nodes: [graphNode("assets", "blob_storage")], edges: [] });
    expect(terraform.match(/resource "aws_s3_bucket"/g)).toHaveLength(2);
    expect(terraform).toContain("server_side_encryption_configuration");
    expect(terraform).toContain("logging {");
    expect(terraform).toContain("target_bucket = aws_s3_bucket.blob_storage_assets_logs.id");
  });

  it("does not double-scale ECS services with both count and desired_count", () => {
    const terraform = compileTerraform({ nodes: [graphNode("svc", "rest_service", { replicationFactor: 3 })], edges: [] });
    expect(terraform).toContain("desired_count   = 3");
    const ecsBlock = terraform.split('resource "aws_ecs_service"')[1] ?? "";
    expect(ecsBlock).not.toContain("count =");
  });

  it("emits sagemaker tags as a map, not a list of objects", () => {
    const terraform = compileTerraform({ nodes: [graphNode("llm", "llm_inference")], edges: [] });
    expect(terraform).toContain('tags = { Region = "us-east-1" }');
    expect(terraform).not.toContain("tags = [{");
  });
});

describe("iacCompiler — Excalidraw determinism", () => {
  it("is byte-identical under shuffled edge order and parses as JSON", () => {
    const base: GraphTopology = {
      nodes: [graphNode("a", "api_gateway"), graphNode("b", "postgres_db"), graphNode("c", "redis_cache")],
      edges: [
        { id: "e1", source: "a", target: "b", weight: 1, circuit: "closed", consecutiveErrorTicks: 0 },
        { id: "e2", source: "a", target: "c", weight: 1, circuit: "closed", consecutiveErrorTicks: 0 },
      ],
    };
    const forward = compileExcalidraw(base);
    expect(compileExcalidraw({ ...base, edges: [...base.edges].reverse() })).toBe(forward);
    const doc = JSON.parse(forward) as { type: string; elements: Array<{ id: string }> };
    expect(doc.type).toBe("excalidraw");
    expect(doc.elements).toHaveLength(base.nodes.length + base.edges.length);
  });
});