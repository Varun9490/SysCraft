/**
 * STRIDE threat-model engine for SysCraft canvases.
 *
 * Operates on the structural topology (nodes + edges) and produces a list of
 * findings with severity, category, and remediation. Runs entirely client-side
 * so it works in the static export. Resource ids are normalized to canonical
 * seed-resource primitive ids; the legacy canvas ids ("waf", "database", …)
 * remain accepted so older saved scenes keep producing the same findings.
 */

export type StrideCategory =
  | "Spoofing"
  | "Tampering"
  | "Repudiation"
  | "InformationDisclosure"
  | "DenialOfService"
  | "ElevationOfPrivilege";

export type Severity = "critical" | "high" | "medium" | "low" | "info";

export interface ThreatFinding {
  id: string;
  category: StrideCategory;
  severity: Severity;
  title: string;
  detail: string;
  remediation: string;
  nodeId?: string;
  edgeId?: string;
}

export interface ThreatModelReport {
  findings: ThreatFinding[];
  score: number; // 0-100, higher is better
  generatedAt: string;
}

/**
 * Typed security metadata carried by a React Flow edge. The first four fields
 * are the historical canvas contract; the rest are optional so older scenes
 * remain valid. `toThreatTopology` only emits fields that were supplied.
 */
export interface EdgeSecurityMetadata {
  protocol?: string;
  auth?: "none" | "mtls" | "jwt" | "oauth" | "api-key" | (string & {});
  pii?: boolean;
  async?: boolean;
  /** Explicit transport/data-at-rest classification for the hop. */
  encryption?: "tls" | "mtls" | "at-rest" | "none" | (string & {});
  /** Whether the edge is signed / integrity-protected end to end. */
  signed?: boolean;
  /** False marks a hop that crosses a trust boundary without a checked gate. */
  trustedBoundary?: boolean;
}

interface NodeLike {
  id: string;
  resourceId: string;
  position: { x: number; y: number };
}

interface EdgeLike {
  id: string;
  source: string;
  target: string;
  data?: EdgeSecurityMetadata;
}

interface TopologyLike {
  nodes: NodeLike[];
  edges: EdgeLike[];
}

/** Deprecated primitive ids mapped onto canonical SEED_RESOURCES ids. */
const RESOURCE_ALIASES: Readonly<Record<string, string>> = {
  cdn: "cdn_edge",
  "load-balancer": "dns_load_balancer",
  "api-gateway": "api_gateway",
  "auth-service": "identity_provider",
  waf: "web_application_firewall",
  firewall: "web_application_firewall",
  "vpn-gateway": "service_mesh",
  compute: "rest_service",
  lambda: "serverless_function",
  kubernetes: "k8s_cluster",
  cache: "redis_cache",
  queue: "message_queue",
  storage: "blob_storage",
  search: "search_cluster",
  database: "postgres_db",
};

/** Canonical labels for the primitives the STRIDE rules reason about. */
const CANONICAL_LABELS: Readonly<Record<string, string>> = {
  api_gateway: "API Gateway",
  dns_load_balancer: "Load Balancer",
  cdn_edge: "CDN",
  web_application_firewall: "WAF",
  identity_provider: "Auth Service",
  postgres_db: "Database",
  cockroach_db: "Database",
  cassandra_store: "Database",
  document_store: "Database",
  redis_cache: "Cache",
  memcached_cluster: "Cache",
  message_queue: "Message Queue",
  event_bus: "Message Queue",
  kafka_stream: "Message Queue",
  blob_storage: "Object Storage",
  file_storage: "Object Storage",
  rest_service: "Compute",
  serverless_function: "Serverless Function",
  k8s_cluster: "Kubernetes Cluster",
  service_mesh: "Service Mesh",
};

const WAF_PRIMITIVES = new Set(["web_application_firewall", "cloudflare_waf"]);
const ENTRY_PRIMITIVES = new Set([
  "api_gateway",
  "dns_load_balancer",
  "ingress_controller",
  "kube_ingress_gateway",
]);
const DATABASE_PRIMITIVES = new Set([
  "postgres_db",
  "cockroach_db",
  "cassandra_store",
  "document_store",
  "search_cluster",
  "vector_database",
]);
const AUTH_PRIMITIVES = new Set([
  "identity_provider",
  "service_mesh",
  "envoy_mesh",
  "cert_manager",
]);
const QUEUE_PRIMITIVES = new Set(["message_queue", "event_bus", "kafka_stream"]);
const STORAGE_PRIMITIVES = new Set(["blob_storage", "file_storage", "secrets_manager"]);

/** Public bridge for callers that need canonical ids from legacy scenes. */
export function canonicalThreatResourceId(resourceId: string): string {
  return RESOURCE_ALIASES[resourceId] ?? resourceId;
}

function label(id: string): string {
  const canonical = canonicalThreatResourceId(id);
  return CANONICAL_LABELS[canonical] ?? canonical ?? id;
}

function resourceIdOf(nodes: NodeLike[], id: string): string {
  return canonicalThreatResourceId(nodes.find((n) => n.id === id)?.resourceId ?? "");
}

function hasPrimitive(nodes: NodeLike[], candidates: ReadonlySet<string>): boolean {
  return nodes.some((node) => candidates.has(canonicalThreatResourceId(node.resourceId)));
}

export function toThreatTopology(nodesInput: unknown, edgesInput: unknown): TopologyLike {
  const nodes = Array.isArray(nodesInput) ? nodesInput : [];
  const edges = Array.isArray(edgesInput) ? edgesInput : [];
  return {
    nodes: nodes.map((raw) => {
      const n = (raw ?? {}) as {
        id?: unknown;
        position?: { x?: unknown; y?: unknown };
        resourceId?: unknown;
        data?: { resourceId?: unknown };
      };
      return {
        id: String(n.id ?? ""),
        resourceId: String(n.resourceId ?? n.data?.resourceId ?? ""),
        position: { x: Number(n.position?.x ?? 0), y: Number(n.position?.y ?? 0) },
      };
    }),
    edges: edges.map((raw) => {
      const e = (raw ?? {}) as {
        id?: unknown;
        source?: unknown;
        target?: unknown;
        data?: Partial<EdgeSecurityMetadata> & { resourceId?: unknown };
      };
      const d = e.data ?? {};
      const data: EdgeSecurityMetadata = {
        protocol: d.protocol as string | undefined,
        auth: d.auth as EdgeSecurityMetadata["auth"],
        pii: d.pii as boolean | undefined,
        async: d.async as boolean | undefined,
      };
      // Preserve typed security metadata only when the canvas actually set it,
      // keeping the historical four-key shape untouched for older scenes.
      if (d.encryption !== undefined) data.encryption = d.encryption;
      if (d.signed !== undefined) data.signed = Boolean(d.signed);
      if (d.trustedBoundary !== undefined) data.trustedBoundary = Boolean(d.trustedBoundary);
      return {
        id: String(e.id ?? ""),
        source: String(e.source ?? ""),
        target: String(e.target ?? ""),
        data,
      };
    }),
  };
}

export function analyzeThreats(topology: TopologyLike): ThreatModelReport {
  const findings: ThreatFinding[] = [];
  let nextId = 1;
  const push = (f: Omit<ThreatFinding, "id">) => {
    findings.push({ id: `T${nextId++}`, ...f });
  };

  const nodes = topology.nodes;
  const edges = topology.edges;

  // 1. Internet-facing entry without WAF
  const hasWaf = hasPrimitive(nodes, WAF_PRIMITIVES);
  const entryNodes = nodes.filter((n) =>
    ENTRY_PRIMITIVES.has(canonicalThreatResourceId(n.resourceId)),
  );
  if (entryNodes.length > 0 && !hasWaf) {
    for (const n of entryNodes) {
      push({
        category: "InformationDisclosure",
        severity: "high",
        title: `No WAF in front of ${label(n.resourceId)}`,
        detail: `${label(n.resourceId)} is reachable without a Web Application Firewall. Direct exposure increases injection and bot risk.`,
        remediation: "Add a WAF primitive in front of the ingress and enable OWASP core rules.",
        nodeId: n.id,
      });
    }
  }

  // 2. Database without auth on inbound edge
  const dbNodes = nodes.filter((n) =>
    DATABASE_PRIMITIVES.has(canonicalThreatResourceId(n.resourceId)),
  );
  for (const db of dbNodes) {
    const inbound = edges.filter((e) => e.target === db.id);
    for (const e of inbound) {
      const auth = e.data?.auth ?? "";
      if (!auth || auth === "none") {
        push({
          category: "ElevationOfPrivilege",
          severity: "critical",
          title: `Database ${db.id} reachable without auth`,
          detail: `Edge ${e.source} → ${db.id} carries no authentication. Any compromised upstream can read/write the database.`,
          remediation: "Enforce mTLS or service-account auth on the edge and rotate credentials.",
          edgeId: e.id,
          nodeId: db.id,
        });
      }
    }
  }

  // 3. PII crossing a hop without transport or at-rest encryption
  for (const e of edges) {
    const protocol = e.data?.protocol ?? "";
    const encryption = e.data?.encryption;
    const unencryptedProtocol = Boolean(protocol) && !protocol.includes("tls") && !protocol.includes("https");
    const explicitlyUnencrypted = encryption === "none";
    if (e.data?.pii && (unencryptedProtocol || explicitlyUnencrypted)) {
      push({
        category: "InformationDisclosure",
        severity: "high",
        title: `PII on unencrypted edge ${e.source} → ${e.target}`,
        detail: "Edge is marked as carrying PII but the protocol or encryption metadata is not TLS/HTTPS.",
        remediation: "Switch the edge protocol to HTTPS or mTLS and enable field-level encryption.",
        edgeId: e.id,
      });
    }
    if (e.data?.pii && e.data?.signed === false) {
      push({
        category: "Tampering",
        severity: "medium",
        title: `PII on unsigned edge ${e.source} → ${e.target}`,
        detail: "Edge carries PII but is explicitly marked as lacking an integrity signature.",
        remediation: "Sign the payload or enable mTLS so a downstream consumer can verify the sender.",
        edgeId: e.id,
      });
    }
    if (e.data?.trustedBoundary === false) {
      push({
        category: "Spoofing",
        severity: "medium",
        title: `Unchecked trust boundary ${e.source} → ${e.target}`,
        detail: "Edge metadata marks this hop as crossing a trust boundary without a checked gate.",
        remediation: "Route through identity_provider and enforce mTLS before trusting the caller.",
        edgeId: e.id,
      });
    }
  }

  // 4. Storage without encryption at rest flag (heuristic: storage node present)
  const storageNodes = nodes.filter((n) =>
    STORAGE_PRIMITIVES.has(canonicalThreatResourceId(n.resourceId)),
  );
  for (const s of storageNodes) {
    push({
      category: "InformationDisclosure",
      severity: "medium",
      title: `Object storage ${s.id} — verify encryption at rest`,
      detail: "Confirm server-side encryption (SSE-KMS) and bucket policy are enabled.",
      remediation: "Enable SSE-KMS, block public access, and add a bucket policy denying unencrypted uploads.",
      nodeId: s.id,
    });
  }

  // 5. Single point of failure: a node with no replica and high in-degree
  for (const n of nodes) {
    const inDeg = edges.filter((e) => e.target === n.id).length;
    const canonical = canonicalThreatResourceId(n.resourceId);
    if (inDeg >= 3 && canonical !== "dns_load_balancer" && canonical !== "api_gateway") {
      push({
        category: "DenialOfService",
        severity: "medium",
        title: `${label(n.resourceId)} ${n.id} is a single point of failure`,
        detail: `${inDeg} upstreams depend on one instance. Failure cascades to all callers.`,
        remediation: "Add a replica or place behind a load balancer; define an SLO and circuit breaker.",
        nodeId: n.id,
      });
    }
  }

  // 6. Async edges without DLQ (queue targets)
  const queueNodes = nodes.filter((n) =>
    QUEUE_PRIMITIVES.has(canonicalThreatResourceId(n.resourceId)),
  );
  for (const q of queueNodes) {
    const hasDlq = queueNodes.some(
      (n) => n.id !== q.id && n.id.toLowerCase().includes("dlq"),
    );
    if (!hasDlq) {
      push({
        category: "Repudiation",
        severity: "low",
        title: `Queue ${q.id} has no dead-letter queue`,
        detail: "Failed messages are retried forever or dropped silently.",
        remediation: "Add a DLQ primitive and route poison messages after N retries.",
        nodeId: q.id,
      });
    }
  }

  // 7. Missing auth service when API gateway present
  const hasApiGw = hasPrimitive(nodes, ENTRY_PRIMITIVES);
  const hasAuth = hasPrimitive(nodes, AUTH_PRIMITIVES);
  if (hasApiGw && !hasAuth) {
    push({
      category: "Spoofing",
      severity: "high",
      title: "API gateway without an auth service",
      detail: "Ingress exists but no auth primitive is modeled. Tokens are not validated anywhere in the diagram.",
      remediation: "Add an auth service (JWT/OIDC) behind the gateway and enforce on every route.",
    });
  }

  // 8. Sync chatty edges between databases (latency / coupling risk)
  for (const e of edges) {
    const src = resourceIdOf(nodes, e.source);
    const tgt = resourceIdOf(nodes, e.target);
    if (DATABASE_PRIMITIVES.has(src) && DATABASE_PRIMITIVES.has(tgt)) {
      push({
        category: "Tampering",
        severity: "low",
        title: "Direct DB-to-DB edge",
        detail: "Two databases talk directly. Schema coupling makes migrations and access control hard.",
        remediation: "Introduce a service boundary; databases should not call each other directly.",
        edgeId: e.id,
      });
    }
  }

  // Score: start 100, deduct by severity
  const weights: Record<Severity, number> = { critical: 25, high: 15, medium: 8, low: 3, info: 1 };
  let score = 100;
  for (const f of findings) score -= weights[f.severity];
  score = Math.max(0, Math.min(100, score));

  return {
    findings,
    score,
    generatedAt: new Date().toISOString(),
  };
}
