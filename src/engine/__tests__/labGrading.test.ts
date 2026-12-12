import { describe, expect, it } from "vitest";
import { gradeLabStage, type LabEvidence } from "@/engine/labGrading";
import { GUIDED_LABS } from "@/data/guidedLabs";
import type { GradingRule, LabStageKind } from "@/types/challenges";
import { TICK_INTERVAL_S, emptySnapshot, type SimTickSnapshot } from "@/types/simulation";

const TOPOLOGY = { nodes: [{ id: "n1", resourceId: "rest_service" }] };

const RULE: GradingRule = {
  id: "test-rule",
  description: "serves traffic inside the SLO",
  requiredResourceIds: ["rest_service"],
  minNodeCount: 1,
  maxP99Ms: null,
  maxErrorRate: null,
  maxCostPerHourUsd: null,
  requiresMultiAz: false,
  points: 10,
};

type Fields = Partial<
  Pick<SimTickSnapshot, "globalP99Ms" | "globalErrorRate" | "totalCostPerHourUsd" | "globalRps" | "entryAcceptedRps">
>;

function sample(tick: number, overrides: Fields = {}): SimTickSnapshot {
  const snapshot = emptySnapshot(tick * TICK_INTERVAL_S * 1000, tick * TICK_INTERVAL_S * 1000);
  snapshot.tick = tick;
  snapshot.globalP99Ms = overrides.globalP99Ms ?? 100;
  snapshot.globalErrorRate = overrides.globalErrorRate ?? 0.01;
  snapshot.totalCostPerHourUsd = overrides.totalCostPerHourUsd ?? 10;
  snapshot.globalRps = overrides.globalRps ?? 1000;
  snapshot.entryAcceptedRps = overrides.entryAcceptedRps ?? 1000;
  return snapshot;
}

function evidence(samples: SimTickSnapshot[]): LabEvidence {
  return { snapshot: null, history: samples };
}

function context(stageKind: LabStageKind = "topology", targetRps = 1000) {
  return {
    targetRps,
    sloP99Ms: 300,
    budgetUsdPerHour: 50,
    stageKind,
    chaosMultiplier: 1,
    policy: {
      minLoadFraction: 0.8,
      minSloDurationSeconds: 2,
      minEvidenceTicks: 20,
      requireTrajectory: true as const,
    },
  };
}

function goodSamples(count: number, overrides: Fields = {}): SimTickSnapshot[] {
  return Array.from({ length: count }, (_, index) => sample(index + 1, overrides));
}

/** A real breach followed by a calm, target-load recovery. */
function trajectorySamples(recoveryOverrides: Fields = {}): SimTickSnapshot[] {
  return [
    ...Array.from({ length: 10 }, (_, index) =>
      sample(index + 1, { globalP99Ms: 900, globalErrorRate: 0.2 }),
    ),
    ...Array.from({ length: 60 }, (_, index) => sample(index + 11, recoveryOverrides)),
  ];
}

describe("lab grading enforces evidence, not primitive presence", () => {
  it("fails a correct-looking topology with no telemetry", () => {
    const result = gradeLabStage([RULE], TOPOLOGY, evidence([]), context());
    expect(result.verdicts[0].passed).toBe(false);
    expect(result.verdicts[0].detail).toContain("telemetry");
    expect(result.score).toBe(0);
  });

  it("rejects a low-traffic false pass even when the SLO looks healthy", () => {
    const samples = trajectorySamples({ globalRps: 100, entryAcceptedRps: 100 });
    for (let tick = 1; tick <= 10; tick += 1) {
      samples[tick - 1] = sample(tick, {
        globalP99Ms: 900,
        globalErrorRate: 0.2,
        globalRps: 100,
        entryAcceptedRps: 100,
      });
    }
    const result = gradeLabStage([RULE], TOPOLOGY, evidence(samples), context());
    expect(result.verdicts[0].passed).toBe(false);
    expect(result.verdicts[0].detail).toContain("achieved");
    expect(result.metrics.achievedRps).toBeLessThan(result.metrics.requiredRps);
    expect(result.metrics.sloHoldSeconds).toBeGreaterThanOrEqual(2);
  });

  it("fails when achieved load is far below targetRps", () => {
    const samples = goodSamples(40, { globalRps: 100, entryAcceptedRps: 100 });
    const result = gradeLabStage([RULE], TOPOLOGY, evidence(samples), context());
    expect(result.verdicts[0].detail).toContain("achieved");
    expect(result.metrics.achievedRps).toBe(100);
    expect(result.metrics.requiredRps).toBe(800);
  });

  it("enforces the lab's targetRps for a high-throughput lab", () => {
    const lab = GUIDED_LABS.find((entry) => entry.id === "youtube-upload-playback");
    expect(lab).toBeDefined();
    const ctx = context("chaos", lab!.targetRps);
    const halfLoad = trajectorySamples({
      globalRps: lab!.targetRps * 0.5,
      entryAcceptedRps: lab!.targetRps * 0.5,
    });
    expect(
      gradeLabStage([RULE], TOPOLOGY, evidence(halfLoad), ctx).verdicts[0].passed,
    ).toBe(false);
    const fullLoad = trajectorySamples({
      globalRps: lab!.targetRps,
      entryAcceptedRps: lab!.targetRps,
      globalP99Ms: 100,
      globalErrorRate: 0.01,
      totalCostPerHourUsd: 10,
    });
    expect(
      gradeLabStage([RULE], TOPOLOGY, evidence(fullLoad), ctx).verdicts[0].passed,
    ).toBe(true);
  });

  it("fails when too few telemetry samples exist", () => {
    const result = gradeLabStage([RULE], TOPOLOGY, evidence(goodSamples(5)), context());
    expect(result.verdicts[0].detail).toContain("telemetry samples");
  });

  it("fails when the SLO is held for less than the required duration", () => {
    const samples = [
      ...trajectorySamples().slice(0, 10),
      ...Array.from({ length: 20 }, (_, index) => sample(index + 11)),
    ];
    const result = gradeLabStage([RULE], TOPOLOGY, evidence(samples), context());
    expect(result.verdicts[0].detail).toContain("held SLO");
    expect(result.metrics.sloHoldSeconds).toBeCloseTo(1, 5);
  });

  it("requires load to be held, not just observed once", () => {
    const samples = trajectorySamples();
    samples[0] = sample(1, { globalRps: 5000, entryAcceptedRps: 5000 });
    for (let index = 10; index < samples.length; index += 1) {
      samples[index] = sample(index + 1, { globalRps: 100, entryAcceptedRps: 100 });
    }
    const result = gradeLabStage([RULE], TOPOLOGY, evidence(samples), context());
    expect(result.verdicts[0].detail).toContain("held target load");
  });

  it("requires a breach followed by a recovery for every stage kind, not just chaos", () => {
    for (const stageKind of ["topology", "chaos", "review"] as LabStageKind[]) {
      const pass = gradeLabStage([RULE], TOPOLOGY, evidence(trajectorySamples()), context(stageKind));
      expect(pass.verdicts[0].passed, stageKind).toBe(true);
      expect(pass.metrics.trajectoryVerified, stageKind).toBe(true);

      const steadyOnly = gradeLabStage([RULE], TOPOLOGY, evidence(goodSamples(70)), context(stageKind));
      expect(steadyOnly.verdicts[0].passed, stageKind).toBe(false);
      expect(steadyOnly.verdicts[0].detail, stageKind).toContain("chaos trajectory");
    }
  });

  it("accepts recovery evidence only when load is also restored", () => {
    const recoveredButEmpty = trajectorySamples({ globalRps: 50, entryAcceptedRps: 50 });
    const result = gradeLabStage([RULE], TOPOLOGY, evidence(recoveredButEmpty), context("review"));
    expect(result.metrics.trajectoryVerified).toBe(false);
    expect(result.verdicts[0].detail).toContain("chaos trajectory");
  });

  it("recognises a configurable chaos multiplier in the breach threshold", () => {
    const mildExcursion = [
      ...Array.from({ length: 10 }, (_, index) => sample(index + 1, { globalP99Ms: 320 })),
      ...Array.from({ length: 60 }, (_, index) => sample(index + 11)),
    ];
    const ctx = { ...context("topology"), chaosMultiplier: 3 };
    expect(
      gradeLabStage([RULE], TOPOLOGY, evidence(mildExcursion), ctx).verdicts[0].passed,
    ).toBe(false);
    expect(
      gradeLabStage([RULE], TOPOLOGY, evidence(trajectorySamples()), ctx).verdicts[0].passed,
    ).toBe(true);
  });

  it("still enforces explicit rule ceilings", () => {
    const strict: GradingRule = { ...RULE, maxP99Ms: 100 };
    const samples = trajectorySamples().map((snapshot) =>
      sample(snapshot.tick, {
        globalP99Ms: snapshot.tick <= 10 ? 900 : 150,
        globalErrorRate: snapshot.tick <= 10 ? 0.2 : 0.01,
      }),
    );
    const result = gradeLabStage([strict], TOPOLOGY, evidence(samples), context());
    expect(result.verdicts[0].detail).toContain("p99");
  });

  it("scores proportionally when one of two rules fails", () => {
    const second: GradingRule = { ...RULE, id: "second", requiredResourceIds: ["missing_primitive"] };
    const result = gradeLabStage([RULE, second], TOPOLOGY, evidence(trajectorySamples()), context());
    expect(result.score).toBe(50);
  });
});
