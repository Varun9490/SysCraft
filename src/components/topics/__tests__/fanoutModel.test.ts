import { describe, expect, it } from "vitest";
import {
  computeFanoutFor,
  compareFanout,
  normalizeFanoutParams,
  simulateFanout,
  type FanoutResult,
  type FanoutParams,
  type FanoutStrategy,
} from "../fanoutModel";
import { PREDICTION_SPECS, resolveCorrectChoice, resolvedChoiceId } from "../predictionSpec";
import { getTopic } from "@/data/topics";
import { clampExperimentParams, TOPIC_EXPERIMENTS } from "@/data/topicExperiments";

const BASE: FanoutParams = {
  authors: 100_000,
  followers: 200,
  postsPerAuthorPerDay: 2,
  readsPerUserPerDay: 30,
  celebrityShare: 0.01,
  celebrityMultiplier: 1_000,
  hybridThreshold: 2_000,
  strategy: "hybrid",
};

function numericFields(result: FanoutResult): number[] {
  return Object.values(result).filter((value): value is number => typeof value === "number");
}

describe("fanout kernel determinism", () => {
  it("returns identical comparisons for identical inputs", () => {
    expect(compareFanout(BASE)).toEqual(compareFanout(BASE));
    expect(simulateFanout(BASE)).toEqual(simulateFanout(BASE));
  });

  it("falls back to sane defaults for invalid strategies and values", () => {
    const normalized = normalizeFanoutParams({
      authors: Number.NaN,
      followers: Number.POSITIVE_INFINITY,
      celebrityShare: -3,
      strategy: "bogus" as FanoutParams["strategy"],
    });
    expect(normalized.strategy).toBe("hybrid");
    expect(Number.isFinite(normalized.authors)).toBe(true);
    expect(Number.isFinite(normalized.followers)).toBe(true);
    expect(normalized.celebrityShare).toBeGreaterThanOrEqual(0);
  });
});

describe("fanout formulas", () => {
  const normalized = normalizeFanoutParams(BASE);
  const write = computeFanoutFor(normalized, "write");
  const read = computeFanoutFor(normalized, "read");
  const hybrid = computeFanoutFor(normalized, "hybrid");

  it("write strategy amplifies by the average follower count", () => {
    const expected = BASE.followers * (1 - BASE.celebrityShare + BASE.celebrityShare * BASE.celebrityMultiplier);
    expect(write.writesPerPost).toBeCloseTo(expected, 6);
    expect(write.storageCopiesPerPost).toBeCloseTo(expected + 1, 6);
    expect(write.inboxWritesPerDay).toBeCloseTo(BASE.authors * BASE.postsPerAuthorPerDay * expected, 4);
    expect(write.readFanIn).toBe(1);
  });

  it("read strategy stores once and merges every followee on read", () => {
    expect(read.writesPerPost).toBe(0);
    expect(read.storageCopiesPerPost).toBe(1);
    expect(read.readFanIn).toBeCloseTo(
      (1 - BASE.celebrityShare) * BASE.followers + BASE.celebrityShare * BASE.celebrityMultiplier * BASE.followers,
      6,
    );
  });

  it("hybrid keeps celebrity writes on the read path", () => {
    // ordinary followers (200) are under the 2,000 threshold; celebrity
    // followers (200,000) are over it, so only ordinary posts are pushed.
    expect(hybrid.writesPerPost).toBeCloseTo((1 - BASE.celebrityShare) * BASE.followers, 6);
    expect(hybrid.writesPerPost).toBeLessThan(write.writesPerPost / 10);
    expect(hybrid.celebrityPostsShare).toBeCloseTo(BASE.celebrityShare, 6);
    expect(hybrid.celebrityFollowerShare).toBeGreaterThan(0.9);
    expect(hybrid.readFanIn).toBeCloseTo(
      BASE.celebrityShare * BASE.celebrityMultiplier * BASE.followers,
      6,
    );
    expect(hybrid.readFanIn).toBeLessThan(read.readFanIn);
  });

  it("threshold extremes collapse hybrid into pure write or pure read", () => {
    const allPush = computeFanoutFor({ ...BASE, hybridThreshold: BASE.followers * BASE.celebrityMultiplier }, "hybrid");
    expect(allPush.writesPerPost).toBeCloseTo(write.writesPerPost, 6);
    expect(allPush.readFanIn).toBeCloseTo(write.readFanIn, 6);

    const allRead = computeFanoutFor({ ...BASE, hybridThreshold: 1 }, "hybrid");
    expect(allRead.writesPerPost).toBe(0);
    expect(allRead.readFanIn).toBeCloseTo(read.readFanIn, 6);
  });

  it("is monotonic in followers, post rate, and read rate", () => {
    const small = computeFanoutFor({ ...BASE, followers: 100 }, "write");
    const large = computeFanoutFor({ ...BASE, followers: 1_000 }, "write");
    expect(large.writesPerPost).toBeGreaterThan(small.writesPerPost);
    expect(large.storageCopiesPerPost).toBeGreaterThan(small.storageCopiesPerPost);

    const morePosts = computeFanoutFor({ ...BASE, postsPerAuthorPerDay: 20 }, "write");
    expect(morePosts.inboxWritesPerDay).toBeGreaterThan(write.inboxWritesPerDay);

    const moreReads = computeFanoutFor({ ...BASE, readsPerUserPerDay: 200 }, "write");
    expect(moreReads.readsPerDay).toBeGreaterThan(write.readsPerDay);
    expect(moreReads.writesPerPost).toBeCloseTo(write.writesPerPost, 6);
  });

  it("celebrity share increases write amplification on write and read fan-in on read", () => {
    const light = computeFanoutFor({ ...BASE, celebrityShare: 0 }, "write");
    const heavy = computeFanoutFor({ ...BASE, celebrityShare: 0.1 }, "write");
    expect(heavy.writesPerPost).toBeGreaterThan(light.writesPerPost);
    const readLight = computeFanoutFor({ ...BASE, celebrityShare: 0 }, "read");
    const readHeavy = computeFanoutFor({ ...BASE, celebrityShare: 0.1 }, "read");
    expect(readHeavy.readFanIn).toBeGreaterThan(readLight.readFanIn);
  });
});

describe("fanout bounds", () => {
  it("never emits NaN, Infinity, or negative values at hostile bounds", () => {
    const hostile: Partial<FanoutParams>[] = [
      {},
      { authors: Number.NaN, followers: Number.NaN, celebrityShare: Number.NaN },
      { authors: Number.POSITIVE_INFINITY, followers: Number.POSITIVE_INFINITY },
      { authors: Number.NEGATIVE_INFINITY, followers: -100, postsPerAuthorPerDay: -5 },
      { authors: 1e308, followers: 1e308, celebrityMultiplier: 1e308, celebrityShare: 0.2 },
      { authors: 1, followers: 1, postsPerAuthorPerDay: 0, readsPerUserPerDay: 0, celebrityMultiplier: 1 },
    ];
    for (const input of hostile) {
      const comparison = compareFanout(input);
      for (const strategy of ["write", "read", "hybrid"] as const) {
        for (const value of numericFields(comparison.byStrategy[strategy])) {
          expect(Number.isFinite(value)).toBe(true);
          expect(value).toBeGreaterThanOrEqual(0);
        }
        expect(comparison.byStrategy[strategy].readLatencyMs).toBeLessThanOrEqual(60_000);
        expect(comparison.byStrategy[strategy].writeFanoutLatencyMs).toBeLessThanOrEqual(60_000);
        expect(comparison.byStrategy[strategy].storageCopiesPerPost).toBeGreaterThanOrEqual(1);
      }
    }
  });
});

describe("prediction and topic integration", () => {
  it("grades fan-out amplification into distinct buckets", () => {
    const huge = simulateFanout({ ...BASE, strategy: "write", followers: 1_000_000, celebrityMultiplier: 1_000 });
    const none = simulateFanout({ ...BASE, strategy: "read" });
    expect(resolvedChoiceId("fanout", huge)).toBe("b4");
    expect(resolvedChoiceId("fanout", none)).toBe("b1");
    expect(resolveCorrectChoice("fanout", huge).label).toBeTruthy();
    expect(PREDICTION_SPECS.fanout.metric(huge)).toBeGreaterThan(PREDICTION_SPECS.fanout.metric(none));
  });

  it("exposes a complete fan-out topic with in-range guided experiments", () => {
    const topic = getTopic("fanout-strategies");
    expect(topic).toBeDefined();
    expect(topic?.kind).toBe("fanout");

    const experiments = TOPIC_EXPERIMENTS["fanout-strategies"] ?? [];
    expect(experiments.length).toBeGreaterThanOrEqual(4);
    for (const experiment of experiments) {
      const clamped = clampExperimentParams(topic!, experiment.params);
      expect(Object.keys(clamped).length).toBe(Object.keys(experiment.params).length);
      expect(["write", "read", "hybrid"]).toContain(clamped.strategy);
      for (const param of topic!.params) {
        if (experiment.params[param.id] === undefined) continue;
        const value = clamped[param.id];
        expect(typeof value).toBe(param.kind === "choice" ? "string" : "number");
        if (param.kind === "range") {
          expect(value as number).toBeGreaterThanOrEqual(param.min!);
          expect(value as number).toBeLessThanOrEqual(param.max!);
        }
      }
      // Every preset must produce a finite, gradeable simulation.
      const result = simulateFanout({
        strategy: clamped.strategy as FanoutStrategy,
        authors: clamped.authors as number,
        followers: clamped.followers as number,
        postsPerAuthorPerDay: clamped.postsPerAuthorPerDay as number,
        readsPerUserPerDay: clamped.readsPerUserPerDay as number,
        celebrityShare: clamped.celebrityShare as number,
        celebrityMultiplier: clamped.celebrityMultiplier as number,
        hybridThreshold: clamped.hybridThreshold as number,
      });
      expect(numericFields(result).every(Number.isFinite)).toBe(true);
      expect(resolveCorrectChoice("fanout", result).id).toMatch(/^b[1-4]$/);
    }
  });
});
