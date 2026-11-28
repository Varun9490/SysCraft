import { describe, expect, it } from "vitest";
import {
  computeScaleModel,
  dauFromSlider,
  formatScaleCount,
  MAX_DAU,
  MIN_DAU,
  normalizeScaleInput,
  SCALE_COMPONENTS,
  SCALE_DECADES,
  sliderFromDau,
  stageForDau,
  type ScaleResult,
} from "../scaleMath";

function numericFields(result: ScaleResult): number[] {
  const values: number[] = [
    result.dau,
    result.sliderValue,
    result.dailyActions,
    result.averageRps,
    result.peakRps,
    ...result.components.flatMap((c) => [c.utilization]),
    ...Object.values(result.evolution).filter((v): v is number => typeof v === "number"),
  ];
  return values;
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

describe("saturation and architecture evolution", () => {
  it("reports no saturation at a small, realistic load", () => {
    const result = computeScaleModel({ dau: 100, actionsPerDauPerDay: 12, peakFactor: 10 });
    expect(result.firstSaturated).toBeNull();
    expect(result.currentStage.id).toBe("single");
  });

  it("identifies the first active component that saturates", () => {
    const result = computeScaleModel({
      dau: 100,
      actionsPerDauPerDay: 1_000,
      peakFactor: 100,
      secondsPerDay: 3_600,
    });
    expect(result.firstSaturated).not.toBeNull();
    expect(result.firstSaturated?.id).toBe("app");
    expect(result.components.find((c) => c.component.id === "app")?.utilization).toBeGreaterThan(1);
    expect(result.components.find((c) => c.component.id === "cells")?.saturated).toBe(false);
  });

  it("only considers components introduced at the current DAU", () => {
    expect(stageForDau(MIN_DAU).id).toBe("single");
    expect(stageForDau(MAX_DAU).id).toBe("cells");
    const small = computeScaleModel({ dau: 100, actionsPerDauPerDay: 12, peakFactor: 10 });
    expect(small.components.filter((c) => c.active).map((c) => c.component.id)).toEqual(["app", "db"]);
    const large = computeScaleModel({ dau: MAX_DAU, actionsPerDauPerDay: 12, peakFactor: 10 });
    expect(large.components.every((c) => c.active)).toBe(true);
    expect(SCALE_COMPONENTS.length).toBeGreaterThanOrEqual(6);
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
