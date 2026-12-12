import { z } from "zod";

/**
 * Guided labs, chaos scenarios, post-mortem RCA, and interview rubric
 * schemas shared by GuidedLabRunner, IncidentArena, and PostMortemModal.
 */

export const LabStageKindSchema = z.enum([
  "brief",
  "boe",
  "topology",
  "api",
  "data_model",
  "chaos",
  "review",
]);

export type LabStageKind = z.infer<typeof LabStageKindSchema>;

/**
 * Evidence policy for a graded stage.
 *
 * `structural` only checks topology shape. `full` additionally requires
 * measured load, a telemetry trajectory, and an SLO hold window, so a pile of
 * correctly-named primitives can never pass a design lab on its own. `none`
 * is reserved for self-checked prose stages and is never used by topology,
 * chaos, or review rules.
 */
export const EvidencePolicySchema = z.enum(["structural", "full", "none"]);
export type EvidencePolicy = z.infer<typeof EvidencePolicySchema>;

export const GradingRuleSchema = z.object({
  id: z.string().min(1),
  description: z.string().min(1),
  /** Minimum count of resourceIds that must appear on the canvas. */
  requiredResourceIds: z.array(z.string()).default([]),
  minNodeCount: z.number().int().min(0).default(0),
  maxP99Ms: z.number().min(0).nullable().default(null),
  maxErrorRate: z.number().min(0).max(1).nullable().default(null),
  maxCostPerHourUsd: z.number().min(0).nullable().default(null),
  requiresMultiAz: z.boolean().default(false),
  points: z.number().int().min(1).default(10),
  /** Per-rule override; otherwise inherited from the lab's grading policy. */
  evidencePolicy: EvidencePolicySchema.optional(),
  /** Fraction of the lab's targetRps that must actually be served. */
  minLoadFraction: z.number().min(0).max(1.5).optional(),
  /** Absolute achieved-load floor (used when a lab has no targetRps). */
  minAchievedRps: z.number().min(0).optional(),
  /** Contiguous seconds the topology must hold inside the rule's SLOs. */
  minSloDurationSeconds: z.number().min(0).max(3600).optional(),
  /** Distinct telemetry samples needed as proof the simulation really ran. */
  minEvidenceTicks: z.number().int().min(0).max(10000).optional(),
  /**
   * Retained for deserialising legacy rules, but no longer read: breach →
   * recovery trajectory is mandatory for every full-policy rule.
   */
  requireTrajectory: z.boolean().optional(),
});

export type GradingRule = z.infer<typeof GradingRuleSchema>;

/**
 * Lab-wide grading defaults; individual rules may tighten any axis.
 * Trajectory is mandatory for all labs (no opt-out) — a healthy steady state
 * alone can never prove a design survives and recovers from chaos.
 */
export const LabGradingPolicySchema = z.object({
  minLoadFraction: z.number().min(0).max(1.5).default(0.8),
  minSloDurationSeconds: z.number().min(0).max(3600).default(2),
  minEvidenceTicks: z.number().int().min(0).max(10000).default(20),
  requireTrajectory: z.literal(true).default(true),
});

export type LabGradingPolicy = z.infer<typeof LabGradingPolicySchema>;

/** Bounded chaos knobs shared by lab prose, the engine, and incident injectors. */
export const CHAOS_MULTIPLIER_MIN = 0.1;
export const CHAOS_MULTIPLIER_MAX = 10;
export const CHAOS_DURATION_MIN_S = 10;
export const CHAOS_DURATION_MAX_S = 3600;

export function isLabChaosConfigValid(config: {
  chaosMultiplier: number;
  chaosDurationSeconds: number;
}): boolean {
  return (
    Number.isFinite(config.chaosMultiplier) &&
    config.chaosMultiplier >= CHAOS_MULTIPLIER_MIN &&
    config.chaosMultiplier <= CHAOS_MULTIPLIER_MAX &&
    Number.isInteger(config.chaosDurationSeconds) &&
    config.chaosDurationSeconds >= CHAOS_DURATION_MIN_S &&
    config.chaosDurationSeconds <= CHAOS_DURATION_MAX_S
  );
}

export const LabStageSchema = z.object({
  id: z.string().min(1),
  kind: LabStageKindSchema,
  title: z.string().min(1),
  instructionsMarkdown: z.string().min(1),
  hints: z.array(z.string()).default([]),
  gradingRules: z.array(GradingRuleSchema).default([]),
});

export type LabStage = z.infer<typeof LabStageSchema>;

export const GuidedLabSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  company: z.string().min(1),
  difficulty: z.enum(["starter", "standard", "advanced", "staff_plus"]).default("standard"),
  estimatedMinutes: z.number().int().min(1).default(45),
  briefMarkdown: z.string().min(1),
  targetRps: z.number().min(1).default(1000),
  sloP99Ms: z.number().min(1).default(300),
  budgetUsdPerHour: z.number().min(0).default(50),
  /** Injectable chaos severity; the lab prose quotes the same multiplier. */
  chaosMultiplier: z
    .number()
    .min(CHAOS_MULTIPLIER_MIN)
    .max(CHAOS_MULTIPLIER_MAX)
    .default(1),
  /** Injectable chaos window in seconds, bounded to a sane drill length. */
  chaosDurationSeconds: z
    .number()
    .int()
    .min(CHAOS_DURATION_MIN_S)
    .max(CHAOS_DURATION_MAX_S)
    .default(180),
  gradingPolicy: LabGradingPolicySchema.default({
    minLoadFraction: 0.8,
    minSloDurationSeconds: 2,
    minEvidenceTicks: 20,
    requireTrajectory: true as const,
  }),
  stages: z.array(LabStageSchema).min(1),
  solutionMarkdown: z.string().min(1),
});

export type GuidedLab = z.infer<typeof GuidedLabSchema>;

export const LabProgressSchema = z.object({
  labId: z.string().min(1),
  currentStage: z.number().int().min(0).default(0),
  completedStages: z.array(z.string()).default([]),
  bestScore: z.number().min(0).max(100).default(0),
  bestCostUsd: z.number().min(0).nullable().default(null),
  updatedAt: z.string().default(new Date(0).toISOString()),
});

export type LabProgress = z.infer<typeof LabProgressSchema>;

export const ChaosScenarioSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  narrativeMarkdown: z.string().min(1),
  durationSeconds: z.number().int().min(10).default(180),
  budgetUsd: z.number().min(0).default(100),
  sloP99Ms: z.number().min(1).default(500),
  maxErrorRate: z.number().min(0).max(1).default(0.05),
  chaosKind: z.enum([
    "zone_outage",
    "latency_spike",
    "packet_loss",
    "cpu_hog",
    "traffic_surge",
    "dependency_down",
    "dns_failure",
    "cache_flush",
  ]),
  targetHint: z.string().default(""),
  successCriteria: z.array(z.string()).default([]),
});

export type ChaosScenario = z.infer<typeof ChaosScenarioSchema>;

export const IncidentScoreSchema = z.object({
  scenarioId: z.string().min(1),
  score: z.number().min(0).max(100),
  mttrSeconds: z.number().min(0),
  peakErrorRate: z.number().min(0).max(1),
  peakP99Ms: z.number().min(0),
  budgetSpentUsd: z.number().min(0),
  won: z.boolean().default(false),
});

export type IncidentScore = z.infer<typeof IncidentScoreSchema>;

export const PostMortemSectionSchema = z.object({
  heading: z.string().min(1),
  bodyMarkdown: z.string().min(1),
});

export type PostMortemSection = z.infer<typeof PostMortemSectionSchema>;

export const PostMortemReportSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  incidentDate: z.string().min(1),
  severity: z.enum(["sev1", "sev2", "sev3", "sev4"]).default("sev2"),
  sections: z.array(PostMortemSectionSchema).default([]),
  actionItems: z.array(z.string()).default([]),
  generatedAt: z.string().default(new Date(0).toISOString()),
});

export type PostMortemReport = z.infer<typeof PostMortemReportSchema>;

/* ------------------------------------------------------------------ */
/* War Room incidents: deterministic, bounded, and schema-validated.   */
/* ------------------------------------------------------------------ */

export const MAX_INCIDENT_MITIGATIONS = 4;

export const IncidentMitigationActionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  detail: z.string().min(1),
  /** Fraction of the scenario's chaos penalty removed when applied. */
  relief: z.number().min(0).max(1),
  costUsd: z.number().min(0).max(10000),
  required: z.boolean().default(false),
});

export type IncidentMitigationAction = z.infer<typeof IncidentMitigationActionSchema>;

export const WarRoomIncidentSchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(1),
  title: z.string().min(1),
  severity: z.enum(["sev1", "sev2", "sev3", "sev4"]).default("sev2"),
  narrativeMarkdown: z.string().min(1),
  chaosKind: z.enum([
    "zone_outage",
    "latency_spike",
    "packet_loss",
    "cpu_hog",
    "traffic_surge",
    "dependency_down",
    "dns_failure",
    "cache_flush",
  ]),
  chaosMultiplier: z
    .number()
    .min(CHAOS_MULTIPLIER_MIN)
    .max(CHAOS_MULTIPLIER_MAX),
  chaosDurationSeconds: z
    .number()
    .int()
    .min(CHAOS_DURATION_MIN_S)
    .max(CHAOS_DURATION_MAX_S),
  durationSeconds: z.number().int().min(30).max(3600),
  sloP99Ms: z.number().min(1),
  maxErrorRate: z.number().min(0).max(1),
  /** Fraction of the drill window allowed to burn in error. */
  errorBudget: z.number().min(0).max(1),
  budgetUsd: z.number().min(0),
  targetRps: z.number().min(1),
  actions: z.array(IncidentMitigationActionSchema).min(1).max(MAX_INCIDENT_MITIGATIONS),
  verify: z.object({
    maxP99Ms: z.number().min(1),
    maxErrorRate: z.number().min(0).max(1),
    minAchievedRps: z.number().min(0),
    sustainSeconds: z.number().min(1).max(600),
  }),
  successCriteria: z.array(z.string()).min(1),
  targetHint: z.string().default(""),
  postmortemCards: z.array(PostMortemSectionSchema).min(1),
});

export type WarRoomIncident = z.infer<typeof WarRoomIncidentSchema>;
