import { describe, expect, it } from "vitest";
import {
  activeComponentsAt,
  computeScaleModel,
  dauFromSlider,
  DEFAULT_SCALE_ASSUMPTIONS,
  firstSaturatedAt,
  formatScaleCount,
  isComponentActive,
  MAX_DAU,
  MIN_DAU,
  normalizeScaleInput,
  SCALE_COMPONENTS,
  SCALE_DECADES,
  sliderFromDau,
  tightestActiveAt,
  type ScaleResult,
} from "../scaleMath";

const SATURATING = {
  actionsPerDauPerDay: 1_000,
  peakFactor: 100,
  secondsPerDay: 3_600,
};

function numericFields(result: ScaleResult): number[] {
  return [
    result.dau,
    result.sliderValue,
    result.dailyActions,
    result.averageRps,
    result.peakRps,
    ...result.components.flatMap((c) => [c.utilization]),
    ...Object.values(result.evolution).filter((v): v is number => typeof v === "number"),
  ];
}

function activeIds(result: ScaleResult): string[] {
  return result.components.filter((c) => c.active).map((c) => c.component.id);
}

describe("log-scale DAU mapping", () => {
  it("maps the slider endpoints to exactly 100 and 100M", () => {
    expect(dauFromSlider(0)).toBe(MIN_DAU);
    expect(dauFromSlider(SCALE_DECADES)).toBe(MAX_DAU);
    expect(sliderFromDau(MIN_DAU)).toBe(0);
    expect(sliderFromDau(MAX_DAU)).toBeCloseTo(SCALE_DECADES, 10);
  });

  it("clamps out-of-range slider positions and round-trips values", () => {
    expect(dauFromSlider(-4)).toBe(MIN_DAU);
    expect(dauFromSlider(99)).toBe(MAX_DAU);
    for (const dau of [100, 999, 10_000, 250_000, 1_000_000, 12_345_678, 100_000_000]) {
      expect(dauFromSlider(sliderFromDau(dau))).toBeCloseTo(dau, -2);
    }
  });
});

describe("arrival rate math", () => {
  it("computes daily actions, average RPS, and peak RPS from transparent assumptions", () => {
    const result = computeScaleModel({
      dau: 86_400,
      actionsPerDauPerDay: 1,
      peakFactor: 10,
      secondsPerDay: 86_400,
    });
    expect(result.dailyActions).toBe(86_400);
    expect(result.averageRps).toBeCloseTo(1, 10);
    expect(result.peakRps).toBeCloseTo(10, 10);
    expect(DEFAULT_SCALE_ASSUMPTIONS.actionsPerDauPerDay).toBe(120);
  });

  it("is monotonic in DAU, actions per user, and peak factor", () => {
    const base = computeScaleModel({ dau: 10_000, actionsPerDauPerDay: 12, peakFactor: 10 });
    expect(computeScaleModel({ ...base, dau: 100_000 }).peakRps).toBeGreaterThan(base.peakRps);
    expect(computeScaleModel({ ...base, actionsPerDauPerDay: 24 }).peakRps).toBeGreaterThan(base.peakRps);
    expect(computeScaleModel({ ...base, peakFactor: 20 }).peakRps).toBeGreaterThan(base.peakRps);
  });

  it("is deterministic", () => {
    const input = { dau: 1_250_000, actionsPerDauPerDay: 18, peakFactor: 8 };
    expect(computeScaleModel(input)).toEqual(computeScaleModel(input));
  });
});

describe("component lifecycle and retirement", () => {
  it("uses inclusive introduction and exclusive retirement bounds", () => {
    const app = SCALE_COMPONENTS.find((c) => c.id === "app")!;
    expect(app.retiredAtDau).toBe(1_000);
    expect(app.supersededBy).toBe("Small app fleet");
    expect(isComponentActive(app, 999)).toBe(true);
    expect(isComponentActive(app, 1_000)).toBe(false);

    const cells = SCALE_COMPONENTS.find((c) => c.id === "cells")!;
    expect(cells.retiredAtDau).toBeNull();
    expect(isComponentActive(cells, 10_000_000)).toBe(true);
    expect(isComponentActive(cells, MAX_DAU)).toBe(true);
  });

  it("retires superseded components instead of keeping every historical component active", () => {
    const small = computeScaleModel({ dau: 100, actionsPerDauPerDay: 12, peakFactor: 10 });
    expect(activeIds(small)).toEqual(["app", "db"]);
    expect(small.retiredComponents).toEqual([]);

    const mid = computeScaleModel({ dau: 1_000, actionsPerDauPerDay: 12, peakFactor: 10 });
    expect(activeIds(mid)).toEqual(["replicas", "small-fleet", "cache"]);
    expect(mid.retiredComponents.map((c) => c.id)).toEqual(["app", "db"]);

    const large = computeScaleModel({ dau: MAX_DAU, actionsPerDauPerDay: 12, peakFactor: 10 });
    expect(activeIds(large)).toEqual(["edge", "cells"]);
    expect(large.retiredComponents.map((c) => c.id)).toEqual(
      expect.arrayContaining(["app", "db", "replicas", "small-fleet", "cache", "db-cluster", "fleet", "shards", "bus"]),
    );
    expect(large.retiredComponents.map((c) => c.id)).not.toContain("edge");
    expect(large.retiredComponents.map((c) => c.id)).not.toContain("cells");
    expect(SCALE_COMPONENTS.length).toBeGreaterThanOrEqual(6);
  });

  it("active-component helpers agree with the computed model at each stage", () => {
    for (const dau of [100, 1_000, 10_000, 100_000, 1_000_000, 10_000_000, MAX_DAU]) {
      const computed = computeScaleModel({ dau, actionsPerDauPerDay: 12, peakFactor: 10 });
      expect(activeIds(computed)).toEqual(activeComponentsAt(dau).map((c) => c.id));
      expect(computed.firstSaturated?.id ?? null).toBe(
        firstSaturatedAt(computed.peakRps, dau)?.id ?? null,
      );
      expect(tightestActiveAt(dau)?.id).toBe(activeComponentsAt(dau)[0]?.id);
    }
  });

  it("never marks a retired component as saturated", () => {
    const result = computeScaleModel({ dau: MAX_DAU, ...SATURATING });
    const app = result.components.find((c) => c.component.id === "app")!;
    expect(app.active).toBe(false);
    expect(app.saturated).toBe(false);
    expect(result.firstSaturated?.id).toBe("edge");
    expect(result.evolution.nextBottleneck).not.toBe("Single app server");
    expect(
      result.components.filter((c) => c.active).every((c) => c.saturated === (c.utilization > 1)),
    ).toBe(true);
  });
});

describe("saturation and architecture evolution", () => {
  it("reports no saturation at a small, realistic load", () => {
    const result = computeScaleModel({ dau: 100, actionsPerDauPerDay: 12, peakFactor: 10 });
    expect(result.firstSaturated).toBeNull();
    expect(result.currentStage.id).toBe("single");
  });

  it("identifies the first active component that saturates", () => {
    const result = computeScaleModel({ dau: 100, ...SATURATING });
    expect(result.firstSaturated).not.toBeNull();
    expect(result.firstSaturated?.id).toBe("app");
    expect(result.components.find((c) => c.component.id === "app")?.utilization).toBeGreaterThan(1);
    expect(result.components.find((c) => c.component.id === "cells")?.saturated).toBe(false);
  });

  it("changes the bottleneck across the 100 → 100M DAU sweep", () => {
    const daus = [100, 1_000, 10_000, 100_000, 1_000_000, 10_000_000, MAX_DAU];
    const names = daus.map((dau) => {
      const result = computeScaleModel({ dau, ...SATURATING });
      expect(result.firstSaturated).not.toBeNull();
      return result.firstSaturated!.name;
    });
    expect(names).toEqual([
      "Single app server",
      "Read replicas",
      "Managed DB cluster",
      "Balanced app fleet",
      "Sharded database",
      "CDN / edge",
      "CDN / edge",
    ]);
    expect(new Set(names).size).toBeGreaterThanOrEqual(5);
    expect(names[names.length - 1]).not.toBe("Single app server");
  });

  it("scans only the next stage's active architecture for the next bottleneck", () => {
    const at1k = computeScaleModel({ dau: 1_000, ...SATURATING });
    expect(at1k.firstSaturated?.id).toBe("replicas");
    expect(at1k.evolution.nextDau).toBe(10_000);
    expect(at1k.evolution.nextBottleneck).toBe("Managed DB cluster");
    expect(at1k.evolution.nextBottleneckSaturated).toBe(true);

    const at100k = computeScaleModel({ dau: 100_000, ...SATURATING });
    expect(at100k.evolution.nextDau).toBe(1_000_000);
    expect(at100k.evolution.nextBottleneck).toBe("Sharded database");
  });

  it("reports the saturated edge at 100M DAU under default assumptions", () => {
    const result = computeScaleModel({ dau: MAX_DAU });
    expect(result.peakRps).toBeGreaterThan(1_000_000);
    expect(result.firstSaturated?.id).toBe("edge");
    expect(result.evolution.nextBottleneck).toBe("CDN / edge");
    expect(result.evolution.nextBottleneckSaturated).toBe(true);
    expect(result.evolution.action).toContain("edge");
  });

  it("uses tightest active headroom when nothing is saturated at the next jump", () => {
    const result = computeScaleModel({ dau: 100, actionsPerDauPerDay: 12, peakFactor: 10 });
    expect(result.evolution.nextBottleneckSaturated).toBe(false);
    expect(tightestActiveAt(result.evolution.nextDau)?.name).toBe(result.evolution.nextBottleneck);
    expect(result.evolution.nextBottleneck).toBe("Read replicas");
  });

  it("shows the next 10x jump, capped at 100M DAU", () => {
    const result = computeScaleModel({ dau: 10_000_000, actionsPerDauPerDay: 12, peakFactor: 10 });
    expect(result.evolution.nextDau).toBe(MAX_DAU);
    expect(result.evolution.currentDau).toBe(10_000_000);
    expect(result.evolution.nextStage).toBeTruthy();
    expect(result.evolution.action.length).toBeGreaterThan(0);

    const maxed = computeScaleModel({ dau: MAX_DAU, actionsPerDauPerDay: 12, peakFactor: 10 });
    expect(maxed.evolution.nextDau).toBe(MAX_DAU);
    expect(maxed.evolution.nextPeakRps).toBeCloseTo(maxed.peakRps, 6);
  });
});

describe("scale bounds", () => {
  it("never emits NaN or Infinity at hostile inputs", () => {
    const hostile = [
      {},
      { dau: Number.NaN, actionsPerDauPerDay: Number.NaN, peakFactor: Number.NaN },
      { dau: Number.POSITIVE_INFINITY, actionsPerDauPerDay: Number.POSITIVE_INFINITY },
      { dau: Number.NEGATIVE_INFINITY, peakFactor: -5, secondsPerDay: -1 },
      { dau: 1e308, actionsPerDauPerDay: 1e308, peakFactor: 1e308, secondsPerDay: 0 },
      { dau: MIN_DAU, actionsPerDauPerDay: 0.01, peakFactor: 1, secondsPerDay: 86_400 },
      { dau: MAX_DAU, actionsPerDauPerDay: 1_000, peakFactor: 100, secondsPerDay: 3_600 },
    ];
    for (const input of hostile) {
      const result = computeScaleModel(input);
      for (const value of numericFields(result)) {
        expect(Number.isFinite(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
      }
      expect(result.dau).toBeGreaterThanOrEqual(MIN_DAU);
      expect(result.dau).toBeLessThanOrEqual(MAX_DAU);
      expect(result.sliderValue).toBeGreaterThanOrEqual(0);
      expect(result.sliderValue).toBeLessThanOrEqual(SCALE_DECADES);
      expect(result.evolution.action).not.toContain("NaN");
      expect(result.evolution.nextBottleneckUtilization).toBeGreaterThanOrEqual(0);
    }
  });

  it("sanitises assumptions and formats hostile numbers safely", () => {
    const normalized = normalizeScaleInput({ actionsPerDauPerDay: -1, peakFactor: 0, secondsPerDay: 0 });
    expect(normalized.actionsPerDauPerDay).toBeGreaterThan(0);
    expect(normalized.peakFactor).toBeGreaterThanOrEqual(1);
    expect(normalized.secondsPerDay).toBeGreaterThan(0);
    expect(formatScaleCount(Number.NaN)).toBe("0");
    expect(formatScaleCount(Number.POSITIVE_INFINITY)).toBe("0");
    expect(formatScaleCount(1_250_000)).toBe("1.3M");
  });
});
