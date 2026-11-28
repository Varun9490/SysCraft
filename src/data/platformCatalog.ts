/**
 * Lightweight, dependency-free catalog of SysCraft learning content.
 *
 * WHY THIS EXISTS
 * `src/content/platform/registry.ts` owns the full narrative content (every
 * lesson step, security practice, and quiz question) and is intentionally
 * heavy. Importing it from learner storage pulled all seven tracks and eight
 * blogs into the shared client graph. This module is the small projection used
 * by storage, the command palette, landing counters, and the paths index: ids,
 * titles, and stable hrefs only.
 *
 * It imports nothing (no stores, no browser APIs, no content registries), so it
 * is safe during Node.js prerendering and in restricted iframes. The pure tests
 * in `src/data/__tests__/platformCatalog.test.ts` compare every id, count, and
 * href here with the full registries so the projection cannot silently drift.
 */

export type TrackAccent = "emerald" | "amber" | "rose" | "indigo" | "cyan";

export type LessonSummary = {
  readonly id: string;
  readonly slug: string;
  readonly trackId: string;
  readonly title: string;
  readonly minutes: number;
  readonly href: string;
};

export type TrackSummary = {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly shortTitle: string;
  readonly summary: string;
  readonly accent: TrackAccent;
  readonly lessonIds: readonly string[];
  /** Sum of the track's lesson durations, derived from the lesson seeds. */
  readonly minutes: number;
  readonly href: string;
};

export type BlogSummary = {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly href: string;
};

export type LabSummary = {
  readonly id: string;
  readonly title: string;
  readonly href: string;
};

export type ToolSummary = {
  readonly id: string;
  readonly title: string;
  readonly href: string;
};

export type PrimitiveSummary = {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly href: string;
};

export type SecuritySummary = {
  readonly id: string;
  readonly number: number;
  readonly title: string;
  readonly href: string;
};

type LessonSeed = readonly [id: string, title: string, minutes: number];

type TrackSeed = {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly shortTitle: string;
  readonly summary: string;
  readonly accent: TrackAccent;
  readonly lessons: readonly LessonSeed[];
};

const TRACK_SEEDS: readonly TrackSeed[] = [
  {
    id: "foundations",
    slug: "foundations",
    title: "System Design Foundations",
    shortTitle: "Foundations",
    summary:
      "Build a reliable service from one machine to a coordinated system. These lessons connect requests, data, caches, queues, and live connections to the capacity limits and failure modes that appear as traffic grows.",
    accent: "emerald",
    lessons: [
      ["single-server", "Single Server to Scale", 9],
      ["networking-protocols", "Networking and Protocols", 12],
      ["load-balancing", "Load Balancing", 10],
      ["caching-eviction", "Caching and Eviction", 11],
      ["sql-modeling", "SQL Modeling and Indexing", 12],
      ["scaling-databases", "Scaling Databases", 12],
      ["rate-limiting", "Rate Limiting", 10],
      ["queues-jobs", "Queues and Background Jobs", 11],
      ["realtime", "Real-Time: Polling, SSE, WebSockets", 11],
    ],
  },
  {
    id: "distributed",
    slug: "distributed",
    title: "Distributed Systems and Storage Internals",
    shortTitle: "Distributed",
    summary:
      "Learn how independent machines agree on data, distribute load, recover from failure, and preserve useful guarantees under delay. The track connects replication and consensus to sharding, storage engines, event streams, transactions, sketches, and operational measurement.",
    accent: "indigo",
    lessons: [
      ["replication-consistency", "Replication and Consistency", 13],
      ["sharding-hot-keys", "Sharding and Hot Keys", 11],
      ["consistent-hashing", "Consistent Hashing", 10],
      ["raft-consensus", "Consensus with Raft", 13],
      ["locks-circuit-breakers", "Distributed Locks and Circuit Breakers", 11],
      ["storage-engines", "Storage Engines: B-Trees, LSM-Trees, WAL, MVCC", 14],
      ["kafka-streaming", "Event Streaming with Kafka", 12],
      ["distributed-transactions", "Distributed Transactions: 2PC, Sagas, Outbox", 13],
      ["probabilistic-sketches", "Bloom Filters and HyperLogLog", 10],
      ["observability-slos", "Observability and SLOs", 12],
    ],
  },
  {
    id: "case-studies",
    slug: "case-studies",
    title: "Real-World HLD and LLD Case Studies",
    shortTitle: "Case Studies",
    summary:
      "Twelve production-shaped design walkthroughs that move from capacity assumptions to concrete mechanisms, operational trade-offs, and defensive threat hardening.",
    accent: "amber",
    lessons: [
      ["url-shortener", "URL Shortener", 14],
      ["chat-system", "Chat at Discord Scale", 16],
      ["video-streaming", "Video Streaming", 15],
      ["news-feed", "News Feed Fan-out", 14],
      ["ride-hailing", "Ride-Hailing Geospatial", 15],
      ["search-engine", "Search Engine", 15],
      ["metrics-alerting", "Metrics and Alerting", 14],
      ["lld-lru-cache", "LLD: LRU and LFU Cache", 14],
      ["lld-rate-limiter", "LLD: Distributed Rate Limiter", 14],
      ["lld-pubsub", "LLD: Pub/Sub Broker", 14],
      ["lld-parking-lot", "LLD: Parking Lot", 14],
      ["lld-elevator", "LLD: Elevator System", 14],
    ],
  },
  {
    id: "ai-engineering",
    slug: "ai-engineering",
    title: "AI Engineering",
    shortTitle: "AI Engineering",
    summary:
      "Build reliable model-powered products by budgeting context, grounding answers, controlling agent tools, and evaluating security behavior before release.",
    accent: "cyan",
    lessons: [
      ["tokenization", "Tokenization and Context Windows", 10],
      ["embeddings-rag", "Embeddings and Hybrid RAG", 12],
      ["agent-loop", "The Agent Loop: Planning, Tools, State, Permissions", 13],
      ["memory-architectures", "Memory Architectures", 11],
      ["evals-guardrails", "Evals and Guardrails", 12],
      ["ai-security", "AI Security: Prompt Injection, Exfiltration, Tool Sandboxing", 14],
    ],
  },
  {
    id: "llm-inference",
    slug: "llm-inference",
    title: "LLM Inference Engineering and Training Systems",
    shortTitle: "LLM Inference",
    summary:
      "Reason about transformer memory, KV-cache growth, prefill and decode behavior, quantization, serving budgets, and the training stages behind a model.",
    accent: "rose",
    lessons: [
      ["transformer-bottlenecks", "Transformer Bottlenecks", 12],
      ["kv-cache-paged-attention", "KV Cache Math and PagedAttention", 13],
      ["prefill-decode-batching", "Prefill vs Decode and Continuous Batching", 12],
      ["quantization", "Quantization: FP16, FP8, INT8, INT4", 12],
      ["latency-cost-budgets", "Latency, Throughput, and Cost Budgets", 11],
      ["pretraining-posttraining", "Pre-training vs Post-training: SFT, RLHF, DPO", 14],
    ],
  },
  {
    id: "ml-math",
    slug: "ml-math",
    title: "ML Mathematics and the Paper Decoder",
    shortTitle: "ML Math",
    summary:
      "Build geometric, probabilistic, optimization, and attention intuition, then learn to unpack unfamiliar paper equations one symbol at a time.",
    accent: "indigo",
    lessons: [
      ["linear-algebra", "Linear Algebra Intuition", 11],
      ["probability-information", "Probability and Information Theory", 12],
      ["backprop-optimizers", "Backprop and Optimizers: SGD and AdamW", 13],
      ["attention-scaling-laws", "Attention and Scaling Laws", 13],
      ["notation-decoder", "Interactive Math Notation Decoder", 12],
    ],
  },
  {
    id: "backend-cloud",
    slug: "backend-cloud",
    title: "Backend, Cloud and Production Security",
    shortTitle: "Backend & Cloud",
    summary:
      "Operate concurrent services, containers, Kubernetes, and safe release systems with backpressure, isolation, autoscaling, and defense-in-depth controls.",
    accent: "emerald",
    lessons: [
      ["concurrency-event-loops", "Concurrency and Event Loops", 11],
      ["linux-docker", "Linux and Docker Internals", 12],
      ["kubernetes", "Kubernetes Architecture and Autoscaling", 13],
      ["safe-deployments", "Safe Deployments: Canary, Blue-Green, Feature Flags", 12],
      ["appsec-zero-trust", "AppSec and Multi-Tenant Zero Trust", 14],
    ],
  },
];

export const TRACK_SUMMARIES: readonly TrackSummary[] = TRACK_SEEDS.map((seed) => ({
  id: seed.id,
  slug: seed.slug,
  title: seed.title,
  shortTitle: seed.shortTitle,
  summary: seed.summary,
  accent: seed.accent,
  lessonIds: seed.lessons.map(([id]) => id),
  minutes: seed.lessons.reduce((total, [, , minutes]) => total + minutes, 0),
  href: `/paths/${seed.slug}`,
}));

export const LESSON_SUMMARIES: readonly LessonSummary[] = TRACK_SEEDS.flatMap((track) =>
  track.lessons.map(([id, title, minutes]) => ({
    id,
    slug: id,
    trackId: track.id,
    title,
    minutes,
    href: `/paths/${track.slug}/${id}`,
  })),
);

const BLOG_SEEDS: readonly (readonly [id: string, title: string])[] = [
  ["database-melts-at-10k-rps", "Why Your Database Melts at 10,000 RPS (And How to Fix It)"],
  ["discord-trillions-of-messages", "How Discord Stores Trillions of Messages"],
  ["securing-agents-against-indirect-injection", "Securing AI Agents Against Indirect Prompt Injection"],
  ["what-happens-during-token-generation", "What Actually Happens During an LLM Token Generation"],
  ["zero-downtime-schema-migrations", "Zero-Downtime Schema Migrations Explained Visually"],
  ["consistent-hashing-in-production", "Consistent Hashing in Production"],
  ["kafka-consumer-lag", "The Anatomy of Kafka Consumer Lag"],
  ["error-budgets-that-engineers-trust", "Error Budgets Engineers Actually Trust"],
];

export const BLOG_SUMMARIES: readonly BlogSummary[] = BLOG_SEEDS.map(([id, title]) => ({
  id,
  slug: id,
  title,
  href: `/blogs/${id}`,
}));

const LAB_SEEDS: readonly (readonly [id: string, title: string])[] = [
  ["bitly-url-shortener", "URL Shortener (Bitly)"],
  ["pastebin-service", "Pastebin & Expiring Shares"],
  ["youtube-upload-playback", "YouTube Upload & Playback"],
  ["whatsapp-chat", "WhatsApp 1:1 & Groups"],
  ["twitter-timeline", "X Timeline (Fan-out)"],
  ["instagram-feed", "Instagram Feed & Stories"],
  ["bookmyshow-ticketing", "BookMyShow Seat Booking"],
  ["razorpay-payments", "Razorpay Payment Ledger"],
  ["uber-matching", "Uber Rider-Driver Match"],
  ["netflix-streaming", "Netflix Open Connect"],
  ["search-autocomplete", "Search Autocomplete (Typeahead)"],
  ["dynamodb-from-scratch", "DynamoDB: KV from Scratch"],
  ["notification-platform", "Notification Platform (SMS/Push)"],
  ["dropbox-file-sync", "Dropbox Sync & Sharing"],
  ["distributed-rate-limiter", "Stripe-Grade Rate Limiter"],
  ["agentic-rag-support", "Agentic RAG Support Copilot"],
];

export const LAB_SUMMARIES: readonly LabSummary[] = LAB_SEEDS.map(([id, title]) => ({
  id,
  title,
  href: `/labs/${id}`,
}));

/** Anchors are the stable destinations used by the tools studio and palette. */
const TOOL_SEEDS: readonly (readonly [id: string, title: string, href: string])[] = [
  ["capacity", "Capacity Estimate", "/tools#capacity-title"],
  ["kv-cache", "KV Cache and VRAM", "/tools#kv-title"],
  ["error-budget", "Error Budget", "/tools#sla-title"],
  ["notation", "Notation Decoder", "/tools#notation"],
  ["security-checklist", "Security Checklist", "/tools#security-tool-title"],
];

export const TOOL_SUMMARIES: readonly ToolSummary[] = TOOL_SEEDS.map(([id, title, href]) => ({
  id,
  title,
  href,
}));

/** [id, name, category] mirrors the 32 core + 16 Kubernetes canvas primitives. */
const PRIMITIVE_SEEDS: readonly (readonly [id: string, name: string, category: string])[] = [
  ["cdn_edge", "CDN Edge (CloudFront / Fastly)", "edge"],
  ["dns_load_balancer", "Global DNS + L4 Load Balancer", "network"],
  ["api_gateway", "API Gateway (Kong / AWS GW)", "api"],
  ["rest_service", "Stateless REST Service", "compute"],
  ["background_worker", "Background Worker Fleet", "compute"],
  ["serverless_function", "Serverless Function (Lambda)", "serverless"],
  ["service_mesh", "Service Mesh Sidecar (Envoy)", "network"],
  ["web_application_firewall", "WAF + DDoS Shield", "security"],
  ["identity_provider", "Identity Provider (OAuth2/OIDC)", "security"],
  ["secrets_manager", "Secrets Manager (KMS-backed)", "security"],
  ["rate_limiter", "Distributed Rate Limiter", "api"],
  ["redis_cache", "Redis Cluster Cache", "cache"],
  ["memcached_cluster", "Memcached Fleet", "cache"],
  ["message_queue", "Durable Queue (SQS / RabbitMQ)", "messaging"],
  ["event_bus", "Event Bus (SNS / EventBridge)", "messaging"],
  ["kafka_stream", "Kafka / Kinesis Log Stream", "streaming"],
  ["stream_processor", "Stream Processor (Flink)", "streaming"],
  ["postgres_db", "Postgres (RDS / Cloud SQL)", "database"],
  ["cockroach_db", "Distributed SQL (CockroachDB)", "database"],
  ["cassandra_store", "Wide-Column Store (Cassandra/Dynamo)", "database"],
  ["document_store", "Document Store (MongoDB)", "database"],
  ["blob_storage", "Object Storage (S3 / GCS)", "storage"],
  ["file_storage", "Shared File Storage (EFS / Filestore)", "storage"],
  ["search_cluster", "Search Cluster (OpenSearch)", "search"],
  ["vector_database", "Vector Database (pgvector / Pinecone)", "vector_db"],
  ["llm_inference", "LLM Inference Pool (vLLM / TGI)", "ai_llm"],
  ["agent_orchestrator", "Agent Orchestrator (RAG + Tools)", "ai_llm"],
  ["observability_stack", "Observability (OTel + Prometheus)", "observability"],
  ["k8s_cluster", "Kubernetes Control Plane", "compute"],
  ["k8s_deployment", "Kubernetes Deployment (Pods)", "compute"],
  ["container_registry", "Container Registry", "storage"],
  ["ingress_controller", "Ingress Controller (NGINX)", "network"],
  ["kube_apiserver", "Kubernetes API Server", "compute"],
  ["kube_etcd", "etcd (Cluster Store)", "storage"],
  ["kube_scheduler", "Kubernetes Scheduler", "compute"],
  ["kube_controller_manager", "Kube Controller Manager", "compute"],
  ["kubelet_kubeproxy", "Kubelet + Kube-Proxy", "compute"],
  ["cni_overlay", "CNI Overlay (Cilium/Calico)", "network"],
  ["coredns", "CoreDNS (Cluster DNS)", "network"],
  ["kube_ingress_gateway", "Ingress Controller (NGINX/Envoy)", "edge"],
  ["envoy_mesh", "Service Mesh (Envoy/Istio)", "network"],
  ["argocd_gitops", "Argo CD (GitOps)", "compute"],
  ["prometheus_stack", "Prometheus + Grafana Stack", "observability"],
  ["otel_collector", "OpenTelemetry Collector", "observability"],
  ["loki_logs", "Loki (Log Aggregation)", "observability"],
  ["cloudflare_tunnel", "Cloudflare Tunnel (cloudflared)", "security"],
  ["cloudflare_waf", "Cloudflare WAF + Rate Limiting", "security"],
  ["cert_manager", "cert-manager (TLS Automation)", "security"],
];

export const PRIMITIVE_SUMMARIES: readonly PrimitiveSummary[] = PRIMITIVE_SEEDS.map(
  ([id, name, category]) => ({
    id,
    name,
    category,
    href: `/canvas?add=${encodeURIComponent(id)}`,
  }),
);

const SECURITY_SEEDS: readonly (readonly [id: string, number: number, title: string])[] = [
  ["check_caller", 1, "Check who is calling before you do any work"],
  ["least_privilege", 2, "Allow the smallest action, not logged in = can do everything"],
  ["encrypt_wire_disk", 3, "Encrypt on the wire and on disk"],
  ["default_deny_network", 4, "Default-deny the network"],
  ["rate_limit_public", 5, "Put a limit on every public door"],
  ["zero_trust_inside", 6, "Do not trust the inside of the VPC"],
  ["lease_secrets", 7, "Lease secrets for minutes"],
  ["patch_edge_first", 8, "Patch at the edge first"],
  ["audit_log", 9, "Write down who changed what"],
  ["blast_radius", 10, "Assume one box is already owned"],
];

export const SECURITY_SUMMARIES: readonly SecuritySummary[] = SECURITY_SEEDS.map(
  ([id, number, title]) => ({ id, number, title, href: "/security" }),
);

/** Counts are derived so UI copy never has to restate a content total. */
export const CATALOG_COUNTS = {
  tracks: TRACK_SUMMARIES.length,
  lessons: LESSON_SUMMARIES.length,
  blogs: BLOG_SUMMARIES.length,
  labs: LAB_SUMMARIES.length,
  tools: TOOL_SUMMARIES.length,
  primitives: PRIMITIVE_SUMMARIES.length,
  securityPractices: SECURITY_SUMMARIES.length,
} as const;

const LESSON_BY_ID = new Map(LESSON_SUMMARIES.map((lesson) => [lesson.id, lesson]));
const TRACK_BY_SLUG = new Map(TRACK_SUMMARIES.map((track) => [track.slug, track]));
const BLOG_BY_ID = new Map(BLOG_SUMMARIES.map((blog) => [blog.id, blog]));

/** Canonical lesson lookup used by storage migration, resume, and landing UI. */
export function findLessonSummaryById(id: string): LessonSummary | undefined {
  return LESSON_BY_ID.get(id);
}

export function findTrackSummaryBySlug(slug: string): TrackSummary | undefined {
  return TRACK_BY_SLUG.get(slug);
}

export function findBlogSummaryById(id: string): BlogSummary | undefined {
  return BLOG_BY_ID.get(id);
}

/** Parse `?resume=<lesson id>` without touching browser globals. */
export function parseResumeLessonId(search: string): string | null {
  if (typeof search !== "string" || !search) return null;
  try {
    const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
    const raw = params.get("resume");
    return typeof raw === "string" && raw.length > 0 && raw.length <= 256 ? raw : null;
  } catch {
    return null;
  }
}

/** Resolve a saved lesson id from a query string to its canonical href. */
export function resolveResumeHref(search: string): string | null {
  const id = parseResumeLessonId(search);
  if (id === null) return null;
  return LESSON_BY_ID.get(id)?.href ?? null;
}
