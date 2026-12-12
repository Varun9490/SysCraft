/**
 * Shared type contract for the Catch Up system-design learning app.
 *
 * Everything under src/**\/catchup imports from this single module so the
 * content pipeline, the AI adapters, the stores and the UI agree on one shape.
 * No browser globals are referenced here — this module is safe to import from
 * server components and from Node-based unit tests.
 */

export const SYSTEM_DOMAINS = [
  "Distributed Caching",
  "Consensus & Coordination",
  "Sharding & Partitioning",
  "Event Streaming",
  "Rate Limiting",
  "Storage Engines",
  "Observability",
  "Microservices",
  "Search & Indexing",
  "CDN & Edge",
  "Queues & Backpressure",
  "Data Replication",
] as const;

export type SystemDomain = (typeof SYSTEM_DOMAINS)[number];

export const DIFFICULTIES = ["Foundational", "Intermediate", "Advanced"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export interface ArchitecturePattern {
  id: string;
  label: string;
  description: string;
}

export type DiagramNodeKind =
  | "client"
  | "gateway"
  | "service"
  | "cache"
  | "database"
  | "queue"
  | "stream"
  | "storage"
  | "edge"
  | "worker"
  | "coordinator";

export interface DiagramNodeData extends Record<string, unknown> {
  label: string;
  kind: DiagramNodeKind;
  /** What this component does in *this* architecture. */
  role: string;
  /** The concrete scaling limit / ceiling for this component. */
  scalingLimit: string;
  /** Why the team chose it over the obvious alternative. */
  rationale: string;
  /** Optional headline metric, e.g. "~40k QPS". */
  metric?: string;
}

export interface DiagramEdgeData {
  id: string;
  from: string;
  to: string;
  label?: string;
  protocol?: string;
  /** Marks this hop as a known bottleneck in the architecture. */
  bottleneck?: boolean;
}

export interface FlowStep {
  id: string;
  title: string;
  narration: string;
  edgeIds: string[];
  nodeIds: string[];
}

export interface ArchitectureDiagram {
  nodes: Array<{
    id: string;
    position: { x: number; y: number };
    data: DiagramNodeData;
  }>;
  edges: DiagramEdgeData[];
  steps: FlowStep[];
}

export interface ScaleMetric {
  label: string;
  value: string;
}

export interface ArticleSection {
  id: string;
  title: string;
  /** One paragraph per string. Supports `**bold**` and `inline code`. */
  body: string[];
  bullets?: string[];
}

export interface QuizOption {
  id: string;
  text: string;
}

export interface QuizQuestion {
  id: string;
  articleId: string;
  concept: string;
  domain: SystemDomain;
  /** A concrete engineering scenario, never trivia. */
  scenario: string;
  options: QuizOption[];
  correctOptionId: string;
  /** Why the winning choice works. */
  explanation: string;
  /** id -> why that distractor fails. */
  wrongExplanations: Record<string, string>;
}

export interface Article {
  id: string;
  sourceId: string;
  sourceName: string;
  title: string;
  url: string;
  publishedAt: string;
  domain: SystemDomain;
  difficulty: Difficulty;
  patterns: ArchitecturePattern[];
  /** 2–3 sentence architectural hook: what broke or what was solved. */
  hook: string;
  primaryPattern: string;
  readMinutes: number;
  scaleContext: {
    summary: string;
    metrics: ScaleMetric[];
    failureContext: string;
  };
  diagram: ArchitectureDiagram;
  sections: ArticleSection[];
  quizzes: QuizQuestion[];
  tags: string[];
}

export type CardStatus = "unseen" | "learned" | "saved";

export interface CardRecord {
  articleId: string;
  status: CardStatus;
  updatedAt: number;
  notes: string;
  reviewCount: number;
}

export interface QuizAttempt {
  id: string;
  questionId: string;
  articleId: string;
  concept: string;
  domain: SystemDomain;
  chosenOptionId: string;
  correct: boolean;
  confidence: "shaky" | "solid";
  at: number;
}

export interface SrsRecord {
  concept: string;
  domain: SystemDomain;
  articleId: string;
  ease: number;
  intervalDays: number;
  repetitions: number;
  lapses: number;
  dueAt: number;
  lastReviewedAt: number;
}

export type AiProviderId = "gemini" | "cloudflare";

export interface AiSettings {
  provider: AiProviderId;
  geminiApiKey: string;
  geminiModel: string;
  cloudflareAccountId: string;
  cloudflareApiToken: string;
  cloudflareModel: string;
  /** Required for browser/WebView use: the Cloudflare REST API sends no CORS headers. */
  cloudflareProxyUrl?: string;
  /** Optional shared secret checked by the proxy Worker. */
  cloudflareProxySecret?: string;
}

export interface ReminderSettings {
  dailyEnabled: boolean;
  dailyTime: string;
  srsNudgesEnabled: boolean;
}

export interface FeedSource {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  builtin: boolean;
}

export interface StreakState {
  count: number;
  lastStudyDay: string | null;
}

export interface AppSettings {
  theme: "dark" | "light" | "system";
  ai: AiSettings;
  reminders: ReminderSettings;
  feeds: FeedSource[];
  streak: StreakState;
}

export interface MasteryDomainStat {
  domain: SystemDomain;
  total: number;
  correct: number;
  mastery: number;
  due: number;
}

export interface ClassificationResult {
  domain: SystemDomain;
  difficulty: Difficulty;
  patterns: string[];
  tags: string[];
  confidence: number;
}

export interface RawFeedPost {
  id: string;
  title: string;
  link: string;
  source: string;
  publishedAt: string;
  summary: string;
  content?: string;
}

export interface HealthResult {
  ok: boolean;
  message: string;
  latencyMs?: number;
}
