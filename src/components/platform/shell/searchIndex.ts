'use client';

/**
 * Compact search index for the shared command palette.
 *
 * This module is intentionally dependency-free: it does NOT import
 * seedResources, securityPractices, contentManifest, or any store. The tuples
 * below mirror the ids/labels of those registries so the global shell stays
 * light. Canvas actions are derived from canvasActions.ts (also dependency-free).
 */

import {
  CANVAS_ACTIONS,
  CANVAS_ADD_PARAM,
  buildCanvasActionHref,
  type CanvasActionGroup,
} from "./canvasActions";

export type IndexedSearchGroupType = "resource" | "security" | "action";

export type IndexedSearchEntry = {
  id: string;
  type: IndexedSearchGroupType;
  label: string;
  href: string;
  hint: string;
  keywords: readonly string[];
};

export type IndexedSearchGroup = {
  type: IndexedSearchGroupType;
  heading: string;
  entries: readonly IndexedSearchEntry[];
};

/** [id, name, category, extra keywords] — 32 core + 16 Kubernetes primitives. */
type ResourceSeed = readonly [id: string, name: string, category: string, keywords: string];

const RESOURCES: readonly ResourceSeed[] = [
  ["cdn_edge", "CDN Edge (CloudFront / Fastly)", "edge", "cdn cloudfront fastly static assets tls cache edge"],
  ["dns_load_balancer", "Global DNS + L4 Load Balancer", "network", "dns load balancer l4 l7 anycast health check"],
  ["api_gateway", "API Gateway (Kong / AWS GW)", "api", "api gateway kong aws routing ingress"],
  ["rest_service", "Stateless REST Service", "compute", "single server stateless service api compute scaling"],
  ["background_worker", "Background Worker Fleet", "compute", "queue worker background job async processing"],
  ["serverless_function", "Serverless Function (Lambda)", "serverless", "lambda serverless function faas cold start"],
  ["service_mesh", "Service Mesh Sidecar (Envoy)", "network", "envoy mesh sidecar mtls east west traffic"],
  ["web_application_firewall", "WAF + DDoS Shield", "security", "waf ddos shield firewall attack edge"],
  ["identity_provider", "Identity Provider (OAuth2/OIDC)", "security", "identity oauth oidc jwt token auth sso"],
  ["secrets_manager", "Secrets Manager (KMS-backed)", "security", "secrets kms vault credentials rotation"],
  ["rate_limiter", "Distributed Rate Limiter", "api", "rate limit rate limiting throttling token bucket 429 gcra"],
  ["redis_cache", "Redis Cluster Cache", "cache", "redis cache cluster lru ttl hot key"],
  ["memcached_cluster", "Memcached Fleet", "cache", "memcached cache fleet in memory"],
  ["message_queue", "Durable Queue (SQS / RabbitMQ)", "messaging", "queue sqs rabbitmq durable job backpressure"],
  ["event_bus", "Event Bus (SNS / EventBridge)", "messaging", "event bus sns eventbridge pubsub fanout"],
  ["kafka_stream", "Kafka / Kinesis Log Stream", "streaming", "kafka kinesis stream log partition consumer lag"],
  ["stream_processor", "Stream Processor (Flink)", "streaming", "flink stream processing window aggregation"],
  ["postgres_db", "Postgres (RDS / Cloud SQL)", "database", "postgres postgresql sql rds cloud sql relational database"],
  ["cockroach_db", "Distributed SQL (CockroachDB)", "database", "cockroach distributed sql newsql consensus"],
  ["cassandra_store", "Wide-Column Store (Cassandra/Dynamo)", "database", "cassandra dynamodb wide column nosql partition"],
  ["document_store", "Document Store (MongoDB)", "database", "mongodb document store nosql bson"],
  ["blob_storage", "Object Storage (S3 / GCS)", "storage", "s3 gcs object blob storage egress"],
  ["file_storage", "Shared File Storage (EFS / Filestore)", "storage", "efs filestore shared file storage nfs"],
  ["search_cluster", "Search Cluster (OpenSearch)", "search", "search opensearch elasticsearch index inverted"],
  ["vector_database", "Vector Database (pgvector / Pinecone)", "vector_db", "vector pgvector pinecone embedding rag similarity"],
  ["llm_inference", "LLM Inference Pool (vLLM / TGI)", "ai_llm", "llm inference vllm tgi gpu serving batching tokens"],
  ["agent_orchestrator", "Agent Orchestrator (RAG + Tools)", "ai_llm", "agent rag orchestrator tools memory planning"],
  ["observability_stack", "Observability (OTel + Prometheus)", "observability", "observability otel prometheus metrics tracing slo"],
  ["k8s_cluster", "Kubernetes Control Plane", "compute", "kubernetes k8s control plane cluster"],
  ["k8s_deployment", "Kubernetes Deployment (Pods)", "compute", "kubernetes deployment pods replicas rollout"],
  ["container_registry", "Container Registry", "storage", "container registry image docker ecr"],
  ["ingress_controller", "Ingress Controller (NGINX)", "network", "ingress nginx controller l7 routing"],
  ["kube_apiserver", "Kubernetes API Server", "compute", "kubernetes api server kube apiserver rbac"],
  ["kube_etcd", "etcd (Cluster Store)", "storage", "etcd raft consensus kv cluster store"],
  ["kube_scheduler", "Kubernetes Scheduler", "compute", "scheduler kube scheduling pods bin packing"],
  ["kube_controller_manager", "Kube Controller Manager", "compute", "controller manager reconciliation loop kube"],
  ["kubelet_kubeproxy", "Kubelet + Kube-Proxy", "compute", "kubelet kubeproxy node agent iptables"],
  ["cni_overlay", "CNI Overlay (Cilium/Calico)", "network", "cni cilium calico overlay network policy"],
  ["coredns", "CoreDNS (Cluster DNS)", "network", "coredns cluster dns service discovery"],
  ["kube_ingress_gateway", "Ingress Controller (NGINX/Envoy)", "edge", "ingress gateway nginx envoy edge routing"],
  ["envoy_mesh", "Service Mesh (Envoy/Istio)", "network", "envoy istio service mesh mtls sidecar"],
  ["argocd_gitops", "Argo CD (GitOps)", "compute", "argocd gitops continuous deployment sync"],
  ["prometheus_stack", "Prometheus + Grafana Stack", "observability", "prometheus grafana metrics dashboards alerts"],
  ["otel_collector", "OpenTelemetry Collector", "observability", "opentelemetry otel collector traces spans pipeline"],
  ["loki_logs", "Loki (Log Aggregation)", "observability", "loki logs aggregation query labels"],
  ["cloudflare_tunnel", "Cloudflare Tunnel (cloudflared)", "security", "cloudflare tunnel cloudflared egress zero trust"],
  ["cloudflare_waf", "Cloudflare WAF + Rate Limiting", "security", "cloudflare waf rate limit cve virtual patch edge"],
  ["cert_manager", "cert-manager (TLS Automation)", "security", "cert manager tls certificate automation lets encrypt"],
];

/** [id, number, title, extra keywords] — mirrors SECURITY_PRACTICES. */
type SecuritySeed = readonly [id: string, number: number, title: string, keywords: string];

const SECURITY_PRACTICES: readonly SecuritySeed[] = [
  ["check_caller", 1, "Check who is calling before you do any work", "jwt oidc token identity authentication auth verify edge iam caller"],
  ["least_privilege", 2, "Allow the smallest action, not logged in = can do everything", "least privilege rbac authorization permission mtls zero trust"],
  ["encrypt_wire_disk", 3, "Encrypt on the wire and on disk", "tls encryption kms secrets vault at rest in transit"],
  ["default_deny_network", 4, "Default-deny the network", "network policy default deny firewall security groups cni egress"],
  ["rate_limit_public", 5, "Put a limit on every public door", "rate limit rate limiting token bucket 429 throttling public endpoint waf"],
  ["zero_trust_inside", 6, "Do not trust the inside of the VPC", "zero trust vpc east west mtls service mesh identity"],
  ["lease_secrets", 7, "Lease secrets for minutes", "secrets imdsv2 sts temporary credentials rotation iam"],
  ["patch_edge_first", 8, "Patch at the edge first", "cve patch waf virtual patch edge exploit incident"],
  ["audit_log", 9, "Write down who changed what", "audit log cloudtrail who changed what tamper evident compliance"],
  ["blast_radius", 10, "Assume one box is already owned", "blast radius egress deny segmentation subnets break glass resilience"],
];

const ACTION_GROUP_HEADINGS: Record<CanvasActionGroup, string> = {
  Canvas: "Canvas commands",
  Simulation: "Simulation",
  Chaos: "Chaos drills",
  Panels: "Workspace panels",
  Export: "Share & export",
  Review: "Review & access",
};

const ACTION_GROUPS: readonly IndexedSearchGroup[] = (
  Object.keys(ACTION_GROUP_HEADINGS) as CanvasActionGroup[]
).map((group) => ({
  type: "action",
  heading: ACTION_GROUP_HEADINGS[group],
  entries: CANVAS_ACTIONS.filter((action) => action.group === group).map((action) => ({
    id: `action:${action.id}`,
    type: "action",
    label: action.label,
    href: buildCanvasActionHref(action.id),
    hint: group === "Panels" ? "Panel" : "Action",
    keywords: [action.label, action.description, ...action.keywords],
  })),
}));

export const SEARCH_INDEX_GROUPS: readonly IndexedSearchGroup[] = [
  {
    type: "resource",
    heading: "Canvas primitives",
    entries: RESOURCES.map(([id, name, category, keywords]) => ({
      id: `resource:${id}`,
      type: "resource",
      label: name,
      href: `/canvas?${CANVAS_ADD_PARAM}=${encodeURIComponent(id)}`,
      hint: category,
      keywords: [id, name, category, keywords],
    })),
  },
  {
    type: "security",
    heading: "Security practices",
    entries: SECURITY_PRACTICES.map(([id, number, title, keywords]) => ({
      id: `security:${id}`,
      type: "security",
      label: title,
      href: "/security",
      hint: `Practice ${number}`,
      keywords: [id, title, keywords],
    })),
  },
  ...ACTION_GROUPS,
];
