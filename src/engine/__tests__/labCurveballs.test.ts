import { describe, expect, it } from "vitest";
import { GUIDED_LABS } from "@/data/guidedLabs";
import {
  curveballForPass,
  curveballImprovement,
  evaluateCurveball,
  stableHash,
  type ObjectiveMetrics,
} from "@/engine/labCurveballs";

function metrics(overrides: Partial<ObjectiveMetrics> = {}): ObjectiveMetrics {
  return {
    costPerHourUsd: 100,
    p99Ms: 300,
    availabilityPct: 99,
    errorRate: 0.01,
    achievedRps: 1000,
    ...overrides,
  };
}

describe("post-pass curveballs", () => {
  it("are deterministic and unique per pass", () => {
    const lab = GUIDED_LABS[0];
    const first = curveballForPass(lab, 1);
    expect(curveballForPass(lab, 1)).toEqual(first);
    expect(curveballForPass(lab, 2).id).not.toBe(first.id);
    expect(stableHash(lab.id)).toBe(stableHash(lab.id));
    for (const candidate of GUIDED_LABS) {
      expect(curveballForPass(candidate, 1).id).toContain(candidate.id);
    }
  });

  it("requires a real cost improvement without dropping load or raising errors", () => {
    const curveball = {
      id: "test-cost",
      kind: "cost" as const,
      title: "Cost",
      instructionMarkdown: "Cut cost",
      requiredImprovement: 0.2,
    };
    const baseline = metrics();
    const weak = evaluateCurveball(curveball, baseline, metrics({ costPerHourUsd: 85 }));
    expect(weak.passed).toBe(false);
    expect(weak.detail).toContain("improvement");

    const strong = evaluateCurveball(curveball, baseline, metrics({ costPerHourUsd: 70 }));
    expect(strong.passed).toBe(true);

    const droppedLoad = evaluateCurveball(
      curveball,
      baseline,
      metrics({ costPerHourUsd: 70, achievedRps: 400 }),
    );
    expect(droppedLoad.passed).toBe(false);
    expect(droppedLoad.detail).toContain("achieved load");

    const brokenErrors = evaluateCurveball(
      curveball,
      baseline,
      metrics({ costPerHourUsd: 70, errorRate: 0.2 }),
    );
    expect(brokenErrors.passed).toBe(false);
  });

  it("computes latency and availability improvements from the same metrics shape", () => {
    const baseline = metrics();
    expect(curveballImprovement("latency", baseline, metrics({ p99Ms: 150 }))).toBeCloseTo(0.5, 5);
    expect(curveballImprovement("availability", baseline, metrics({ availabilityPct: 99.5 }))).toBeGreaterThan(0);
    expect(curveballImprovement("cost", metrics({ costPerHourUsd: 0 }), metrics())).toBe(0);
  });
});
