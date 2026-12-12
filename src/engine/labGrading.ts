import { getSeedResource } from "@/data/seedResources";
import { TICK_INTERVAL_S, type GraphNode, type SimTickSnapshot } from "@/types/simulation";
import {
  type EvidencePolicy,
  type GradingRule,
  type LabGradingPolicy,
  type LabStageKind,
} from "@/types/challenges";

/**
 * Pure, deterministic grading core for guided labs.
 *
 * The old grader only compared primitive names and one snapshot, so a learner
 * could pass by dropping correctly-labelled boxes on an idle canvas. This core
 * additionally requires measured load, a real telemetry trajectory, and a
 * contiguous SLO hold window. It reads no browser globals and no Zustand
 * state, so Vitest can exercise every rule in Node.
 */

export const DEFAULT_MIN_LOAD_FRACTION = 0.8;
export const DEFAULT_MIN_SLO_DURATION_SECONDS = 2;
export const DEFAULT_MIN_EVIDENCE_TICKS = 20;
export const DEFAULT_ERROR_RATE_LIMIT = 0.05;
/** A chaos multiplier at or below one still has to produce a visible excursion. */
export const MIN_TRAJECTORY_EXCURSION = 1.2;

export interface LabEvidence {
  snapshot: SimTickSnapshot | null;
  history?: readonly SimTickSnapshot[];
  /** Seconds represented by one telemetry sample; defaults to the 20Hz tick. */
  secondsPerTick?: number;
}

export interface LabGradingContext {
  targetRps: number;
  sloP99Ms: number;
  budgetUsdPerHour: number;
  stageKind?: LabStageKind;
  chaosMultiplier?: number;
  chaosDurationSeconds?: number;
  policy?: Partial<LabGradingPolicy>;
  /** Canvas overrides keyed by node id; preserves override-off multi-AZ grading. */
  multiAzById?: Record<string, boolean>;
}

export interface LabGradingMetrics {
  achievedRps: number;
  requiredRps: number;
  loadHoldSeconds: number;
  sloHoldSeconds: number;
  evidenceTicks: number;
  trajectoryVerified: boolean;
  peakP99Ms: number;
  peakErrorRate: number;
  peakCostPerHourUsd: number;
}

export interface LabRuleVerdict {
  rule: GradingRule;
  passed: boolean;
  detail: string;
  metrics: LabGradingMetrics;
}

export interface LabGradingResult {
  verdicts: LabRuleVerdict[];
  score: number;
  metrics: LabGradingMetrics;
}

function finite(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function achievedLoad(sample: SimTickSnapshot): number {
  const explicit = finite(sample.entryAcceptedRps, Number.NaN);
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  return Math.max(finite(sample.requestRps), finite(sample.globalRps));
}

/** De-duplicate the live snapshot from the tail of the DVR history by tick. */
export function evidenceSamples(evidence: LabEvidence): SimTickSnapshot[] {
  const samples: SimTickSnapshot[] = [];
  const seen = new Set<number>();
  for (const sample of evidence.history ?? []) {
    if (!sample || seen.has(sample.tick)) continue;
    seen.add(sample.tick);
    samples.push(sample);
  }
  if (evidence.snapshot && !seen.has(evidence.snapshot.tick)) {
    samples.push(evidence.snapshot);
  }
  return samples.sort((a, b) => a.tick - b.tick);
}

/** Longest run of consecutive samples satisfying `predicate`, in seconds. */
export function longestHoldSeconds(
  samples: readonly SimTickSnapshot[],
  secondsPerTick: number,
  predicate: (sample: SimTickSnapshot) => boolean,
): number {
  let best = 0;
  let run = 0;
  for (const sample of samples) {
    if (predicate(sample)) {
      run += secondsPerTick;
      best = Math.max(best, run);
    } else {
      run = 0;
    }
  }
  return best;
}

function effectivePolicy(context: LabGradingContext): Required<LabGradingPolicy> {
  return {
    minLoadFraction: finite(
      context.policy?.minLoadFraction,
      DEFAULT_MIN_LOAD_FRACTION,
    ),
    minSloDurationSeconds: finite(
      context.policy?.minSloDurationSeconds,
      DEFAULT_MIN_SLO_DURATION_SECONDS,
    ),
    minEvidenceTicks: Math.max(
      0,
      Math.floor(finite(context.policy?.minEvidenceTicks, DEFAULT_MIN_EVIDENCE_TICKS)),
    ),
    requireTrajectory: context.policy?.requireTrajectory ?? true,
  };
}

function policyFor(rule: GradingRule, context: LabGradingContext): EvidencePolicy {
  if (rule.evidencePolicy) return rule.evidencePolicy;
  const kind = context.stageKind;
  if (kind === "topology" || kind === "chaos" || kind === "review") return "full";
  return "structural";
}

function thresholdsFor(rule: GradingRule, context: LabGradingContext) {
  return {
    p99Ms: finite(rule.maxP99Ms, finite(context.sloP99Ms, 300)),
    errorRate: finite(rule.maxErrorRate, DEFAULT_ERROR_RATE_LIMIT),
    costUsd: finite(rule.maxCostPerHourUsd, finite(context.budgetUsdPerHour, 50)),
  };
}

function inSlo(sample: SimTickSnapshot, limits: { p99Ms: number; errorRate: number; costUsd: number }): boolean {
  return (
    finite(sample.globalP99Ms) <= limits.p99Ms &&
    finite(sample.globalErrorRate) <= limits.errorRate &&
    finite(sample.totalCostPerHourUsd) <= limits.costUsd
  );
}

/**
 * A genuine chaos trajectory has an excursion above the relaxed rule SLO and a
 * later recovered sample that is still serving the required load. The multiplier
 * widens what counts as an excursion so a harsher configured drill cannot be
 * "proved" by ordinary jitter, and the load condition stops an empty-but-calm
 * topology from passing on a fake recovery.
 */
function trajectoryVerified(
  samples: readonly SimTickSnapshot[],
  limits: { p99Ms: number; errorRate: number },
  multiplier: number,
  requiredRps: number,
): boolean {
  const excursion = Math.max(MIN_TRAJECTORY_EXCURSION, Math.max(0, multiplier));
  let sawExcursion = false;
  for (const sample of samples) {
    if (
      finite(sample.globalP99Ms) > limits.p99Ms * excursion ||
      finite(sample.globalErrorRate) > limits.errorRate * excursion
    ) {
      sawExcursion = true;
      continue;
    }
    if (
      sawExcursion &&
      inSlo(sample, { ...limits, costUsd: Number.POSITIVE_INFINITY }) &&
      achievedLoad(sample) >= requiredRps
    ) {
      return true;
    }
  }
  return false;
}

function emptyMetrics(): LabGradingMetrics {
  return {
    achievedRps: 0,
    requiredRps: 0,
    loadHoldSeconds: 0,
    sloHoldSeconds: 0,
    evidenceTicks: 0,
    trajectoryVerified: false,
    peakP99Ms: 0,
    peakErrorRate: 0,
    peakCostPerHourUsd: 0,
  };
}

export function gradeLabStage(
  rules: readonly GradingRule[],
  topology: { nodes: readonly Pick<GraphNode, "id" | "resourceId">[] },
  evidence: LabEvidence,
  context: LabGradingContext,
): LabGradingResult {
  const samples = evidenceSamples(evidence);
  const secondsPerTick = Math.max(0.001, finite(evidence.secondsPerTick, TICK_INTERVAL_S));
  const policy = effectivePolicy(context);
  const multiplier = Math.max(0, finite(context.chaosMultiplier, 1));
  const resourceIds = new Set(topology.nodes.map((node) => String(node.resourceId)));

  const verdicts = rules.map((rule): LabRuleVerdict => {
    const failures: string[] = [];
    for (const required of rule.requiredResourceIds) {
      if (!resourceIds.has(required)) failures.push(`missing ${required}`);
    }
    if (topology.nodes.length < rule.minNodeCount) {
      failures.push(`needs ${rule.minNodeCount} nodes (has ${topology.nodes.length})`);
    }
    if (rule.requiresMultiAz) {
      const singleAz = topology.nodes.filter((node) => {
        const seed = getSeedResource(String(node.resourceId));
        const override = context.multiAzById?.[node.id];
        return !(override ?? seed?.defaults.multiAz ?? false);
      });
      if (singleAz.length > 0) failures.push(`${singleAz.length} node(s) not multi-AZ`);
    }

    const limits = thresholdsFor(rule, context);
    const requiredRps = Math.max(
      finite(rule.minAchievedRps),
      finite(rule.minLoadFraction, policy.minLoadFraction) * Math.max(0, finite(context.targetRps)),
    );
    const achievedRps = samples.reduce((max, sample) => Math.max(max, achievedLoad(sample)), 0);
    const loadHoldSeconds = longestHoldSeconds(
      samples,
      secondsPerTick,
      (sample) => achievedLoad(sample) >= requiredRps,
    );
    const sloHoldSeconds = longestHoldSeconds(samples, secondsPerTick, (sample) => inSlo(sample, limits));
    // Single coherent policy: every full-policy rule — topology, review, or
    // chaos — must show a breach followed by a recovery. There is no opt-out.
    const needsTrajectory = policyFor(rule, context) === "full";
    const hasTrajectory = trajectoryVerified(samples, limits, multiplier, requiredRps);
    const peakP99Ms = samples.reduce((max, sample) => Math.max(max, finite(sample.globalP99Ms)), 0);
    const peakErrorRate = samples.reduce((max, sample) => Math.max(max, finite(sample.globalErrorRate)), 0);
    const peakCostPerHourUsd = samples.reduce(
      (max, sample) => Math.max(max, finite(sample.totalCostPerHourUsd)),
      0,
    );
    const metrics: LabGradingMetrics = {
      achievedRps,
      requiredRps,
      loadHoldSeconds,
      sloHoldSeconds,
      evidenceTicks: samples.length,
      trajectoryVerified: hasTrajectory,
      peakP99Ms,
      peakErrorRate,
      peakCostPerHourUsd,
    };

    if (policyFor(rule, context) === "full") {
      const minTicks = Math.max(0, Math.floor(finite(rule.minEvidenceTicks, policy.minEvidenceTicks)));
      if (samples.length < minTicks) failures.push(`needs ${minTicks} telemetry samples (has ${samples.length})`);
      if (samples.length === 0) {
        failures.push("run the simulation to produce evidence");
      } else {
        if (achievedRps < requiredRps) {
          failures.push(`achieved ${Math.round(achievedRps)} RPS < ${Math.round(requiredRps)} required`);
        }
        const minHold = Math.max(
          finite(rule.minSloDurationSeconds, policy.minSloDurationSeconds),
          0,
        );
        if (sloHoldSeconds < minHold) {
          failures.push(`held SLO ${sloHoldSeconds.toFixed(1)}s < ${minHold.toFixed(1)}s required`);
        }
        if (loadHoldSeconds < minHold) {
          failures.push(`held target load ${loadHoldSeconds.toFixed(1)}s < ${minHold.toFixed(1)}s required`);
        }
        if (needsTrajectory && !hasTrajectory) {
          failures.push("chaos trajectory missing: show a breach then a recovery");
        }
      }
    }

    // Explicit rule ceilings are always enforced, even for structural stages.
    if (rule.maxP99Ms !== null && rule.maxP99Ms !== undefined) {
      if (samples.length === 0) failures.push("run the simulation to measure p99");
      else if (finite(snapshotP99(samples)) > rule.maxP99Ms) {
        failures.push(`p99 ${snapshotP99(samples).toFixed(0)}ms > budget ${rule.maxP99Ms}ms`);
      }
    }
    if (rule.maxErrorRate !== null && rule.maxErrorRate !== undefined) {
      if (samples.length === 0) failures.push("run the simulation to measure errors");
      else if (peakErrorRate > rule.maxErrorRate) {
        failures.push(`error ${(peakErrorRate * 100).toFixed(2)}% > ${(rule.maxErrorRate * 100).toFixed(2)}%`);
      }
    }
    if (rule.maxCostPerHourUsd !== null && rule.maxCostPerHourUsd !== undefined) {
      if (samples.length === 0) failures.push("run the simulation to price the topology");
      else if (peakCostPerHourUsd > rule.maxCostPerHourUsd) {
        failures.push(`$${peakCostPerHourUsd.toFixed(2)}/h > $${rule.maxCostPerHourUsd}/h`);
      }
    }

    return {
      rule,
      passed: failures.length === 0,
      detail: failures.length === 0 ? `+${rule.points} pts — ${rule.description}` : failures.join("; "),
      metrics,
    };
  });

  const total = rules.reduce((sum, rule) => sum + rule.points, 0);
  const earned = verdicts.filter((verdict) => verdict.passed).reduce((sum, verdict) => sum + verdict.rule.points, 0);
  const aggregate = rules.length > 0
    ? verdicts[0].metrics
    : emptyMetrics();
  return {
    verdicts,
    score: total > 0 ? Math.round((earned / total) * 100) : 100,
    metrics: aggregate,
  };
}

function snapshotP99(samples: readonly SimTickSnapshot[]): number {
  const last = samples[samples.length - 1];
  return last ? finite(last.globalP99Ms) : 0;
}
