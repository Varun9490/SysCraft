import type { GuidedLab } from "@/types/challenges";

/**
 * Post-pass curveballs. Each lab pass unlocks a deterministically chosen
 * tightening of one objective; the learner must re-run the topology against
 * the *same* cost/telemetry model used by the canvas to clear it.
 */

export type CurveballKind = "cost" | "latency" | "availability";

export interface Curveball {
  id: string;
  kind: CurveballKind;
  title: string;
  instructionMarkdown: string;
  /** Relative improvement over the recorded baseline (0.2 = 20 percent). */
  requiredImprovement: number;
}

export interface ObjectiveMetrics {
  costPerHourUsd: number;
  p99Ms: number;
  availabilityPct: number;
  errorRate: number;
  achievedRps: number;
}

export interface CurveballVerdict {
  curveball: Curveball;
  passed: boolean;
  detail: string;
  improvement: number;
  baseline: ObjectiveMetrics;
  candidate: ObjectiveMetrics;
}

const KINDS: CurveballKind[] = ["cost", "latency", "availability"];

const COPY: Record<CurveballKind, { title: string; instructionMarkdown: string; requiredImprovement: number }> = {
  cost: {
    title: "Hold the SLO, cut the burn",
    instructionMarkdown:
      "Your passing design is now over budget. Keep the same achieved load and p99, then reduce hourly cost using the canvas FinOps readout. Delete idle replicas, right-size tiers, and let the cache absorb more work.",
    requiredImprovement: 0.2,
  },
  latency: {
    title: "Same budget, sharper p99",
    instructionMarkdown:
      "Re-run the load and cut tail latency without raising the hourly burn. Attack queueing, cache hit ratio, and hop count — not replica count.",
    requiredImprovement: 0.25,
  },
  availability: {
    title: "Survive a tier loss",
    instructionMarkdown:
      "Improve the derived availability of the topology: remove single-AZ tiers, add independent replicas on the critical path, and keep the error rate inside the original budget.",
    requiredImprovement: 0.05,
  },
};

/** FNV-1a — stable across processes, unlike Math.random. */
export function stableHash(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function curveballForPass(lab: GuidedLab, passIndex: number): Curveball {
  const safePass = Math.max(1, Math.floor(Number.isFinite(passIndex) ? passIndex : 1));
  const kind = KINDS[(stableHash(lab.id) + safePass - 1) % KINDS.length];
  const copy = COPY[kind];
  return {
    id: `${lab.id}-curveball-${safePass}-${kind}`,
    kind,
    title: copy.title,
    instructionMarkdown: copy.instructionMarkdown,
    requiredImprovement: copy.requiredImprovement,
  };
}

function safe(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

export function curveballImprovement(
  kind: CurveballKind,
  baseline: ObjectiveMetrics,
  candidate: ObjectiveMetrics,
): number {
  if (kind === "cost") {
    const base = Math.max(0, safe(baseline.costPerHourUsd));
    return base > 0 ? (base - safe(candidate.costPerHourUsd)) / base : 0;
  }
  if (kind === "latency") {
    const base = Math.max(0, safe(baseline.p99Ms));
    return base > 0 ? (base - safe(candidate.p99Ms)) / base : 0;
  }
  const base = Math.max(0, safe(baseline.availabilityPct));
  const headroom = Math.max(0.01, 100 - base);
  return (safe(candidate.availabilityPct) - base) / headroom;
}

/** A curveball also requires the original load and error guardrails to hold. */
export function evaluateCurveball(
  curveball: Curveball,
  baseline: ObjectiveMetrics,
  candidate: ObjectiveMetrics,
  guardrails: { minLoadFraction?: number; maxErrorRate?: number } = {},
): CurveballVerdict {
  const minLoadFraction = guardrails.minLoadFraction ?? 0.8;
  const maxErrorRate = guardrails.maxErrorRate ?? 0.05;
  const improvement = curveballImprovement(curveball.kind, baseline, candidate);
  const loadRatio = baseline.achievedRps > 0 ? candidate.achievedRps / baseline.achievedRps : 0;
  const failures: string[] = [];
  if (improvement < curveball.requiredImprovement) {
    failures.push(
      `improvement ${(improvement * 100).toFixed(1)}% < ${(curveball.requiredImprovement * 100).toFixed(0)}% required`,
    );
  }
  if (loadRatio < minLoadFraction) {
    failures.push(`achieved load fell to ${(loadRatio * 100).toFixed(0)}% of baseline`);
  }
  if (candidate.errorRate > maxErrorRate) {
    failures.push(`error ${(candidate.errorRate * 100).toFixed(2)}% > ${(maxErrorRate * 100).toFixed(1)}%`);
  }
  return {
    curveball,
    passed: failures.length === 0,
    detail: failures.length === 0 ? `Cleared: ${curveball.title}` : failures.join("; "),
    improvement,
    baseline,
    candidate,
  };
}
