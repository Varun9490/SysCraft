import { SEED_RESOURCES } from "@/data/seedResources";
import type { GraphTopology } from "@/types/simulation";
import { computeTopologyCost, finite } from "./costModel";
import {
  buildDesignDocMermaid,
  escapeMarkdownCell,
  escapeMarkdownText,
} from "./designDoc";

/**
 * Infrastructure-as-Code compilers (Milestone 7).
 * Pure functions: canvas GraphTopology → Terraform HCL, Docker Compose YAML,
 * Kubernetes manifests, Mermaid diagrams, and RFC Markdown. All output is
 * deterministic (sorted by node id) so exports diff cleanly in version
 * control. Costs reuse the seed catalog FinOps rates.
 */

const seedById = new Map(SEED_RESOURCES.map((r) => [r.id, r]));

export type IacFormat = "terraform" | "docker" | "kubernetes" | "mermaid" | "rfc" | "excalidraw";

function slug(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 40) || "node"
  );
}

function sortedNodes(topology: GraphTopology) {
  return [...topology.nodes].sort((a, b) => a.id.localeCompare(b.id));
}

/** Clamp a hostile replica count to a finite integer in [1, 1024]. */
function replicaCount(value: number): number {
  return Math.max(1, Math.floor(finite(value, 1, 1, 1024)));
}

/** JSON strings are valid YAML double-quoted scalars, including escaped newlines. */
function yamlString(value: unknown): string {
  return JSON.stringify(String(value ?? ""));
}

/** DNS-1123 subdomain token: lowercase alphanumeric, '-' and '.'. */
function dnsToken(input: string, max: number): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned.slice(0, max).replace(/-+$/g, "") || "resource";
}

/** Unique Kubernetes object names (Deployment and Service may share one name). */
function kubernetesNames(nodes: GraphTopology["nodes"]): string[] {
  const used = new Set<string>();
  return nodes.map((node) => {
    const base = dnsToken(`${slug(node.resourceId)}-${slug(node.id)}`, 45);
    let candidate = base;
    let suffix = 2;
    while (used.has(candidate)) {
      candidate = `${base.slice(0, 44).replace(/-+$/g, "")}-${suffix}`;
      suffix += 1;
    }
    used.add(candidate);
    return candidate;
  });
}

/**
 * IANA_SVC_NAME port name: lowercase alphanumeric or '-', starts and ends
 * alphanumeric, contains at least one letter, and fits the caller's limit.
 */
function ianaName(label: string | undefined, fallback: string, max: number, used: Set<string>): string {
  const raw = (label ?? fallback)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  const withLetter = /[a-z]/.test(raw) ? raw : `p-${raw || fallback}`;
  const base = withLetter.slice(0, max).replace(/-+$/g, "") || "http";
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate)) {
    const tail = `-${suffix}`;
    candidate = `${base.slice(0, Math.max(1, max - tail.length)).replace(/-+$/g, "")}${tail}`;
    suffix += 1;
  }
  used.add(candidate);
  return candidate;
}

/** Unique Compose service keys even when two node ids slug alike. */
function dockerServiceNames(nodes: GraphTopology["nodes"]): string[] {
  const used = new Set<string>();
  return nodes.map((node) => {
    const base = `${slug(node.resourceId)}_${slug(node.id)}`.slice(0, 60) || "service";
    let candidate = base;
    let suffix = 2;
    while (used.has(candidate)) {
      candidate = `${base.slice(0, 56)}_${suffix}`;
      suffix += 1;
    }
    used.add(candidate);
    return candidate;
  });
}

/** JSON-string escaping is valid HCL string escaping; neutralise HCL `${...}`. */
function hclString(value: unknown): string {
  return JSON.stringify(typeof value === "string" ? value : String(value ?? "")).replace(/\$\{/g, "$${");
}

/** Terraform identifiers must be unique even when two node ids slug alike. */
function terraformNames(nodes: GraphTopology["nodes"]): string[] {
  const used = new Set<string>();
  return nodes.map((node) => {
    const base = `${slug(node.resourceId)}_${slug(node.id)}`.slice(0, 48) || "resource";
    let candidate = base;
    let suffix = 2;
    while (used.has(candidate)) {
      candidate = `${base.slice(0, 44)}_${suffix}`;
      suffix += 1;
    }
    used.add(candidate);
    return candidate;
  });
}

/** Monthly burn from the one canonical FinOps model (Σ hourly × 730). */
export function estimateMonthlyCost(topology: GraphTopology): number {
  return computeTopologyCost(topology).monthlyUsd;
}

function terraformResourceFor(
  resourceId: string,
  name: string,
  replicas: number,
  region: string,
  logBucketName?: string,
): string {
  const seed = seedById.get(resourceId);
  const category = seed?.category ?? "compute";
  const safeReplicas = replicaCount(replicas);
  const count = `  count = ${safeReplicas}\n`;
  const id = hclString(name);
  const regionTag = `tags = { Region = ${hclString(region)} }`;
  const originId = hclString(`${name}-origin`);
  switch (category) {
    case "edge":
      return `resource "aws_cloudfront_distribution" ${id} {\n  enabled = true\n  origin {\n    domain_name = ${hclString(`${name}.origin.internal`)}\n    origin_id   = ${originId}\n  }\n  default_cache_behavior {\n    target_origin_id = ${originId}\n    viewer_protocol_policy = "redirect-to-https"\n  }\n  ${regionTag}\n}\n`;
    case "database":
      return `resource "aws_db_instance" ${id} {\n${count}  engine               = "postgres"\n  instance_class       = "db.r6g.large"\n  allocated_storage    = 500\n  multi_az             = true\n  deletion_protection  = true\n  ${regionTag}\n}\n`;
    case "cache":
      return `resource "aws_elasticache_cluster" ${id} {\n${count}  engine         = "redis"\n  node_type      = "cache.r6g.large"\n  num_cache_nodes = 1\n  ${regionTag}\n}\n`;
    case "messaging":
    case "streaming":
      return `resource "aws_sqs_queue" ${id} {\n  name                      = ${id}\n  visibility_timeout_seconds = 60\n  ${regionTag}\n}\n`;
    case "storage": {
      const logBucket = logBucketName ?? `${name}_logs`;
      const encryption = `  server_side_encryption_configuration {\n    rule {\n      apply_server_side_encryption_by_default {\n        sse_algorithm = "AES256"\n      }\n    }\n  }\n`;
      return `resource "aws_s3_bucket" ${id} {\n  bucket = ${hclString(`${name}-data`)}\n  ${regionTag}\n${encryption}  logging {\n    target_bucket = aws_s3_bucket.${logBucket}.id\n  }\n}\n\nresource "aws_s3_bucket" ${hclString(logBucket)} {\n  bucket = ${hclString(`${name}-access-logs`)}\n  ${regionTag}\n${encryption}}\n`;
    }
    case "security":
      return `resource "aws_wafv2_web_acl" ${id} {\n  name  = ${id}\n  scope = "CLOUDFRONT"\n  default_action {\n    allow {}\n  }\n  visibility_config {\n    cloudwatch_metrics_enabled = true\n    metric_name                = ${id}\n    sampled_requests_enabled   = true\n  }\n  ${regionTag}\n}\n`;
    case "network":
    case "api":
      return `resource "aws_lb" ${id} {\n  name               = ${id}\n  load_balancer_type = "application"\n  ${regionTag}\n}\n`;
    case "search":
      return `resource "aws_opensearch_domain" ${id} {\n  domain_name = ${id}\n  cluster_config {\n    instance_type  = "r6g.large.search"\n    instance_count = ${Math.max(2, safeReplicas)}\n  }\n  ${regionTag}\n}\n`;
    case "ai_llm":
      return `resource "aws_sagemaker_endpoint" ${id} {\n  name                 = ${id}\n  endpoint_config_name = ${hclString(`${name}-config`)}\n  tags = { Region = ${hclString(region)} }\n}\n`;
    case "vector_db":
      return `resource "aws_opensearchserverless_collection" ${id} {\n  name = ${id}\n  type = "VECTORSEARCH"\n}\n`;
    case "observability":
      return `resource "aws_cloudwatch_log_group" ${id} {\n  name              = ${hclString(`/syscraft/${name}`)}\n  retention_in_days = 90\n  ${regionTag}\n}\n`;
    default:
      return `resource "aws_ecs_service" ${id} {\n  name            = ${id}\n  desired_count   = ${safeReplicas}\n  launch_type     = "FARGATE"\n  ${regionTag}\n}\n`;
  }
}

export function compileTerraform(topology: GraphTopology): string {
  const nodes = sortedNodes(topology);
  const monthly = estimateMonthlyCost(topology);
  const header = [
    `# SysCraft export — ${nodes.length} resources, ${topology.edges.length} links`,
    `# Estimated burn: $${monthly.toFixed(2)}/mo (seed catalog rates, us-east-1)`,
    `terraform {`,
    `  required_version = ">= 1.6"`,
    `  required_providers {`,
    `    aws = { source = "hashicorp/aws", version = "~> 5.0" }`,
    `  }`,
    `}`,
    ``,
    `variable "region" {`,
    `  type    = string`,
    `  default = "us-east-1"`,
    `}`,
    ``,
    `provider "aws" {`,
    `  region = var.region`,
    `}`,
    ``,
  ].join("\n");
  const names = terraformNames(nodes);
  const usedNames = new Set(names);
  const logBucketNames = new Map<string, string>();
  nodes.forEach((node, index) => {
    const category = seedById.get(node.resourceId)?.category ?? "compute";
    if (category !== "storage") return;
    const base = `${names[index]!}_logs`.slice(0, 48);
    let candidate = base;
    let suffix = 2;
    while (usedNames.has(candidate)) {
      candidate = `${base.slice(0, 44)}_${suffix}`;
      suffix += 1;
    }
    usedNames.add(candidate);
    logBucketNames.set(names[index]!, candidate);
  });
  const bodies = nodes.map((n, index) =>
    terraformResourceFor(n.resourceId, names[index]!, n.replicationFactor, n.region, logBucketNames.get(names[index]!)),
  );
  const outputs = nodes.length > 0
    ? `\noutput "resource_count" {\n  value = ${nodes.length}\n}\n`
    : "";
  return `${header}${bodies.join("\n")}${outputs}`;
}

const DOCKER_IMAGES: Record<string, string> = {
  postgres_db: "postgres:16",
  cockroach_db: "cockroachdb/cockroach:v23.2",
  cassandra_store: "cassandra:4.1",
  document_store: "mongo:7",
  redis_cache: "redis:7",
  memcached_cluster: "memcached:1.6",
  message_queue: "rabbitmq:3-management",
  kafka_stream: "bitnami/kafka:3.7",
  event_bus: "bitnami/kafka:3.7",
  api_gateway: "nginx:1.25",
  cdn_edge: "nginx:1.25",
  search_cluster: "opensearchproject/opensearch:2.12",
  vector_database: "qdrant/qdrant:v1.9",
  rest_service: "node:20-slim",
  background_worker: "node:20-slim",
};

function dockerImageFor(resourceId: string, category: string): string {
  return DOCKER_IMAGES[resourceId] ?? (category === "database" ? "postgres:16" : category === "cache" ? "redis:7" : "node:20-slim");
}

export function compileDockerCompose(topology: GraphTopology): string {
  const nodes = sortedNodes(topology);
  const serviceNames = dockerServiceNames(nodes);
  const nameById = new Map<string, string>();
  nodes.forEach((node, index) => {
    if (!nameById.has(node.id)) nameById.set(node.id, serviceNames[index]!);
  });
  const deps = new Map<string, string[]>();
  for (const n of nodes) deps.set(n.id, []);
  for (const e of topology.edges) {
    const targetDeps = deps.get(e.target);
    const sourceName = nameById.get(e.source);
    if (!targetDeps || !sourceName) continue;
    if (!targetDeps.includes(sourceName)) targetDeps.push(sourceName);
  }
  const lines: string[] = [
    `# SysCraft export — ${nodes.length} services`,
    `name: syscraft`,
  ];
  if (nodes.length === 0) {
    lines.push(`services: {}`);
    return `${lines.join("\n")}\n`;
  }
  lines.push(`services:`);
  const usedHostPorts = new Set<number>();
  const allocateHostPort = (preferred: number | undefined, fallback: number): number => {
    let port = Math.floor(finite(preferred, fallback, 1, 65535));
    while (usedHostPorts.has(port)) port = port >= 65535 ? 1024 : port + 1;
    usedHostPorts.add(port);
    return port;
  };
  nodes.forEach((n, i) => {
    const seed = seedById.get(n.resourceId);
    const name = serviceNames[i]!;
    const primaryPort = seed?.servicePorts?.[0];
    const hostPort = allocateHostPort(primaryPort?.port, 8000 + i);
    const containerPort = primaryPort?.containerPort ?? primaryPort?.port ?? 80;
    const needs = deps.get(n.id) ?? [];
    lines.push(`  ${name}:`);
    lines.push(`    image: ${dockerImageFor(n.resourceId, seed?.category ?? "compute")}`);
    lines.push(`    restart: unless-stopped`);
    lines.push(`    environment:`);
    lines.push(`      REGION: ${yamlString(n.region)}`);
    lines.push(`      REPLICAS: ${yamlString(String(replicaCount(n.replicationFactor)))}`);
    lines.push(`    ports:`);
    lines.push(`      - "${hostPort}:${containerPort}"`);
    for (const extra of (seed?.servicePorts ?? []).slice(1)) {
      const extraHost = allocateHostPort(extra.port, extra.port);
      lines.push(`      - "${extraHost}:${extra.containerPort ?? extra.port}" # ${extra.label}`);
    }
    if (needs.length > 0) {
      lines.push(`    depends_on:`);
      for (const d of needs) lines.push(`      - ${d}`);
    }
    if (seed?.category === "database" || seed?.category === "cache") {
      lines.push(`    volumes:`);
      lines.push(`      - ${name}-data:/data`);
    }
  });
  const volumes = nodes
    .map((n, index) => ({ node: n, name: serviceNames[index]! }))
    .filter(({ node }) => {
      const c = seedById.get(node.resourceId)?.category;
      return c === "database" || c === "cache";
    });
  if (volumes.length > 0) {
    lines.push(`volumes:`);
    for (const { name } of volumes) lines.push(`  ${name}-data:`);
  }
  return `${lines.join("\n")}\n`;
}

export function compileKubernetes(topology: GraphTopology): string {
  const nodes = sortedNodes(topology);
  const names = kubernetesNames(nodes);
  const docs: string[] = [`# SysCraft export — ${nodes.length} workloads (namespace: syscraft)`];
  nodes.forEach((n, i) => {
    const seed = seedById.get(n.resourceId);
    const name = names[i]!;
    const replicas = replicaCount(n.replicationFactor);
    const cpu = n.baseThroughputRps > 10000 ? "2000m" : "500m";
    const servicePorts = seed?.servicePorts ?? [];
    const primaryPort = servicePorts[0];
    const containerPort = primaryPort?.containerPort ?? primaryPort?.port ?? 8000 + i;
    const expose = primaryPort?.expose ?? "cluster";
    const containerPortName = ianaName(primaryPort?.label, "http", 15, new Set<string>());
    docs.push(`---`);
    docs.push(`apiVersion: apps/v1`);
    docs.push(`kind: Deployment`);
    docs.push(`metadata:`);
    docs.push(`  name: ${name}`);
    docs.push(`  namespace: syscraft`);
    docs.push(`spec:`);
    docs.push(`  replicas: ${replicas}`);
    docs.push(`  selector:`);
    docs.push(`    matchLabels:`);
    docs.push(`      app: ${name}`);
    docs.push(`  template:`);
    docs.push(`    metadata:`);
    docs.push(`      labels:`);
    docs.push(`        app: ${name}`);
    docs.push(`    spec:`);
    docs.push(`      containers:`);
    docs.push(`        - name: ${name}`);
    docs.push(`          image: ${dockerImageFor(n.resourceId, seed?.category ?? "compute")}`);
    docs.push(`          ports:`);
    docs.push(`            - name: ${containerPortName}`);
    docs.push(`              protocol: ${(primaryPort?.protocol === "udp" ? "UDP" : "TCP")}`);
    docs.push(`              containerPort: ${containerPort}`);
    docs.push(`          env:`);
    docs.push(`            - name: REGION`);
    docs.push(`              value: ${yamlString(n.region)}`);
    docs.push(`          resources:`);
    docs.push(`            requests:`);
    docs.push(`              cpu: ${cpu}`);
    docs.push(`              memory: 512Mi`);
    docs.push(`            limits:`);
    docs.push(`              cpu: ${cpu}`);
    docs.push(`              memory: 1Gi`);
    docs.push(`---`);
    docs.push(`apiVersion: v1`);
    docs.push(`kind: Service`);
    docs.push(`metadata:`);
    docs.push(`  name: ${name}`);
    docs.push(`  namespace: syscraft`);
    docs.push(`spec:`);
    docs.push(`  selector:`);
    docs.push(`    app: ${name}`);
    docs.push(`  ports:`);
    const servicePortNames = new Set<string>();
    for (const port of servicePorts.length > 0
      ? servicePorts
      : [{ label: "http", port: 80 as number, containerPort: 8000 + i, protocol: undefined as string | undefined }]) {
      docs.push(`    - name: ${ianaName(port.label, "port", 63, servicePortNames)}`);
      docs.push(`      port: ${port.port}`);
      docs.push(`      targetPort: ${port.containerPort ?? port.port}`);
      if (("protocol" in port ? port.protocol : undefined) === "udp") docs.push(`      protocol: UDP`);
    }
    if (expose === "internet" || expose === "loadbalancer") {
      docs.push(`  type: LoadBalancer`);
    } else if (expose === "node") {
      docs.push(`  type: NodePort`);
    } else {
      docs.push(`  type: ClusterIP`);
    }
  });
  return `${docs.join("\n")}\n`;
}

/** Escaped, collision-safe, deterministically ordered Mermaid (see designDoc). */
export function compileMermaid(topology: GraphTopology): string {
  return buildDesignDocMermaid(topology);
}

export interface RfcOptions {
  title?: string;
  author?: string;
  targetRps?: number;
  sloP99Ms?: number;
  /** ISO date (YYYY-MM-DD) for the RFC header; defaults to today. */
  date?: string;
}

export function compileRfc(topology: GraphTopology, options: RfcOptions = {}): string {
  const nodes = sortedNodes(topology);
  const monthly = estimateMonthlyCost(topology);
  const risks = nodes
    .filter((n) => Math.floor(n.replicationFactor) <= 1)
    .map((n) => `- **${escapeMarkdownText(n.resourceId, 128)}** (${escapeMarkdownText(n.id, 64)}): single replica — promote to 3 across AZs.`);
  const title = escapeMarkdownText(options.title, 100, "Untitled system");
  const author = escapeMarkdownText(options.author, 100, "SysCraft workbench");
  const date = escapeMarkdownText(options.date, 40, "");
  const lines = [
    `# RFC: ${title}`,
    ``,
    `Author: ${author}${date ? ` · Date: ${date}` : ""}`,
    ``,
    `## 1. Overview`,
    ``,
    `${nodes.length} services, ${topology.edges.length} links${options.targetRps ? `, targeting ${options.targetRps.toLocaleString("en-US")} RPS` : ""}${options.sloP99Ms ? ` at p99 ≤ ${options.sloP99Ms}ms` : ""}. Estimated burn $${monthly.toFixed(2)}/mo.`,
    ``,
    `## 2. Topology`,
    ``,
    "```mermaid",
    compileMermaid(topology).trimEnd(),
    "```",
    ``,
    `## 3. Capacity`,
    ``,
    `| Service | Type | Replicas | Per-replica RPS | Region |`,
    `| --- | --- | --- | --- | --- |`,
    ...nodes.map((n) => `| ${escapeMarkdownCell(n.id, 64)} | ${escapeMarkdownCell(n.resourceId, 128)} | ${Math.max(1, Math.floor(finite(n.replicationFactor, 1, 1, 1024)))} | ${finite(n.baseThroughputRps, 0, 0, 1e12)} | ${escapeMarkdownCell(n.region, 80)} |`),
    ``,
    `## 4. Risks & mitigations`,
    ``,
    ...(risks.length > 0 ? risks : ["- No single-replica services detected. Validate with a `zone_outage` chaos drill before sign-off."]),
    ``,
    `## 5. Operations`,
    ``,
    `- Alert on p99, error burn, and queue depth per service (see telemetry drawer).`,
    `- Game-day quarterly: traffic_surge + dependency_down with the Incident Arena rubric.`,
    `- Blameless post-mortem template ships with every drill (PostMortemModal).`,
    ``,
  ];
  return lines.join("\n");
}

export function compileExcalidraw(topology: GraphTopology): string {
  const nodes = sortedNodes(topology);
  const elements: Array<Record<string, unknown>> = [];
  const seedById2 = seedById;
  nodes.forEach((n, i) => {
    const seed = seedById2.get(n.resourceId);
    const x = n.position.x;
    const y = n.position.y;
    const w = 200;
    const h = 80;
    elements.push({
      id: n.id,
      type: "rectangle",
      x,
      y,
      width: w,
      height: h,
      angle: 0,
      strokeColor: seed?.strokeColor ?? "#CDA86A",
      backgroundColor: "transparent",
      fillStyle: seed?.fillStyle ?? "hachure",
      strokeWidth: 1.5,
      strokeStyle: "solid",
      roughness: 1,
      opacity: 100,
      groupIds: [],
      frameId: null,
      roundness: { type: 3 },
      seed: i + 1,
      version: 1,
      versionNonce: i + 100,
      isDeleted: false,
      boundElements: null,
      updated: 0,
      link: null,
      locked: false,
      text: n.resourceId,
    });
  });
  const edges = [...topology.edges].sort((a, b) =>
    `${a.source}>${a.target}#${a.id}`.localeCompare(`${b.source}>${b.target}#${b.id}`),
  );
  for (const e of edges) {
    const src = nodes.find((n) => n.id === e.source);
    const tgt = nodes.find((n) => n.id === e.target);
    if (!src || !tgt) continue;
    elements.push({
      id: `arrow_${e.id}`,
      type: "arrow",
      x: src.position.x + 200,
      y: src.position.y + 40,
      width: tgt.position.x - src.position.x - 200,
      height: tgt.position.y - src.position.y,
      angle: 0,
      strokeColor: "#94a3b8",
      backgroundColor: "transparent",
      fillStyle: "solid",
      strokeWidth: 1.5,
      strokeStyle: "solid",
      roughness: 1,
      opacity: 100,
      groupIds: [],
      frameId: null,
      roundness: null,
      seed: elements.length + 1,
      version: 1,
      versionNonce: elements.length + 100,
      isDeleted: false,
      boundElements: null,
      updated: 0,
      link: null,
      locked: false,
      points: [[0, 0], [tgt.position.x - src.position.x - 200, tgt.position.y - src.position.y]],
      lastCommittedPoint: null,
      startBinding: null,
      endBinding: null,
      startArrowhead: null,
      endArrowhead: "arrow",
    });
  }
  const doc = {
    type: "excalidraw",
    version: 2,
    source: "https://sys-craft.vercel.app",
    elements,
    appState: { gridSize: null, viewBackgroundColor: "#0a0a0a" },
    files: {},
  };
  return JSON.stringify(doc, null, 2);
}

export function compileAll(topology: GraphTopology, rfcOptions: RfcOptions = {}): Record<IacFormat, string> {
  return {
    terraform: compileTerraform(topology),
    docker: compileDockerCompose(topology),
    kubernetes: compileKubernetes(topology),
    mermaid: compileMermaid(topology),
    rfc: compileRfc(topology, rfcOptions),
    excalidraw: compileExcalidraw(topology),
  };
}
