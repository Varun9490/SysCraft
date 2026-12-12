import { describe, expect, it } from "vitest";

import {
  SM2_DAY_MS,
  SM2_MIN_EASE,
  breachedSecurityLayerTriggers,
  clampSm2Grade,
  collectSm2Triggers,
  createSm2Card,
  daysUntilSm2Due,
  failedLabSloTriggers,
  isSm2Due,
  missedConceptTriggers,
  ratingToSm2Grade,
  reviewSm2,
  selectDueSm2Cards,
  sm2CardId,
  type Sm2Card,
} from "@/engine/sm2Scheduler";

const NOW = Date.UTC(2026, 0, 15, 12);
const DAY = SM2_DAY_MS;

function fresh(cardId = "concept-1"): Sm2Card {
  return createSm2Card(cardId, NOW);
}

describe("SM-2 deterministic scheduling", () => {
  it("creates a new card that is due immediately with the canonical defaults", () => {
    const card = fresh();
    expect(card).toEqual({
      cardId: "concept-1",
      ease: 2.5,
      repetitions: 0,
      intervalDays: 1,
      lapses: 0,
      dueAt: NOW,
      lastReviewedAt: null,
    });
    expect(isSm2Due(card, NOW)).toBe(true);
    expect(daysUntilSm2Due(card, NOW)).toBe(0);
  });

  it("walks the 1 → 6 → interval*ease progression on passing grades", () => {
    const first = reviewSm2(fresh(), 4, NOW);
    expect(first.repetitions).toBe(1);
    expect(first.intervalDays).toBe(1);
    expect(first.dueAt).toBe(NOW + DAY);
    expect(first.ease).toBeCloseTo(2.5, 10);

    const second = reviewSm2(first, 4, NOW + DAY);
    expect(second.repetitions).toBe(2);
    expect(second.intervalDays).toBe(6);
    expect(second.dueAt).toBe(NOW + DAY + 6 * DAY);

    const third = reviewSm2(second, 4, NOW + 7 * DAY);
    expect(third.repetitions).toBe(3);
    expect(third.intervalDays).toBe(15); // round(6 * 2.5)
    expect(third.ease).toBeCloseTo(2.5, 10);
  });

  it("applies the standard ease delta for each quality response", () => {
    expect(reviewSm2(fresh(), 5, NOW).ease).toBeCloseTo(2.6, 10);
    expect(reviewSm2(fresh(), 4, NOW).ease).toBeCloseTo(2.5, 10);
    expect(reviewSm2(fresh(), 3, NOW).ease).toBeCloseTo(2.36, 10);
    expect(reviewSm2(fresh(), 2, NOW).ease).toBeCloseTo(2.18, 10);
    expect(reviewSm2(fresh(), 1, NOW).ease).toBeCloseTo(1.96, 10);
    expect(reviewSm2(fresh(), 0, NOW).ease).toBeCloseTo(1.7, 10);
  });

  it("never lets ease fall below 1.3", () => {
    let card = fresh();
    for (let index = 0; index < 12; index += 1) {
      card = reviewSm2(card, 0, NOW + index * DAY);
      expect(card.ease).toBeGreaterThanOrEqual(SM2_MIN_EASE);
    }
    expect(card.ease).toBe(SM2_MIN_EASE);
  });

  it("resets repetitions and interval on a lapse and counts one lapse", () => {
    const graduated = reviewSm2(reviewSm2(fresh(), 4, NOW), 4, NOW + DAY);
    expect(graduated.repetitions).toBe(2);
    const lapsed = reviewSm2(graduated, 1, NOW + 7 * DAY);
    expect(lapsed.repetitions).toBe(0);
    expect(lapsed.intervalDays).toBe(1);
    expect(lapsed.lapses).toBe(1);
    expect(lapsed.dueAt).toBe(NOW + 7 * DAY + DAY);
    expect(lapsed.lastReviewedAt).toBe(NOW + 7 * DAY);
  });

  it("bounds hostile grading inputs", () => {
    expect(clampSm2Grade(-100)).toBe(0);
    expect(clampSm2Grade(99)).toBe(5);
    expect(clampSm2Grade(Number.NaN)).toBe(0);
    expect(clampSm2Grade(2.7)).toBe(3);
    expect(clampSm2Grade("4")).toBe(0);

    const bad = reviewSm2(fresh(), Number.NaN, Number.NaN);
    expect(Number.isFinite(bad.ease)).toBe(true);
    expect(Number.isFinite(bad.dueAt)).toBe(true);
    expect(bad.repetitions).toBe(0);
    expect(bad.intervalDays).toBe(1);
  });

  it("maps FSRS ratings onto SM-2 quality responses", () => {
    expect([1, 2, 3, 4].map(ratingToSm2Grade)).toEqual([1, 3, 4, 5]);
    expect(ratingToSm2Grade(undefined)).toBe(1);
  });

  it("treats the due boundary as inclusive and never mutates the input", () => {
    const card = fresh();
    const snapshot = JSON.stringify(card);
    expect(isSm2Due(card, card.dueAt - 1)).toBe(false);
    expect(isSm2Due(card, card.dueAt)).toBe(true);
    expect(isSm2Due(card, card.dueAt + 1)).toBe(true);
    expect(JSON.stringify(card)).toBe(snapshot);
  });
});

describe("SM-2 due queue", () => {
  it("returns only due cards, ordered by due time then stable card id", () => {
    const cards: Record<string, Sm2Card> = {
      late: { ...fresh("late"), dueAt: NOW + 2 * DAY },
      first: { ...fresh("first"), dueAt: NOW - DAY },
      second: { ...fresh("second"), dueAt: NOW - DAY },
      future: { ...fresh("future"), dueAt: NOW + DAY },
    };
    expect(selectDueSm2Cards(cards, 10, NOW).map((card) => card.cardId)).toEqual([
      "first",
      "second",
    ]);
    expect(selectDueSm2Cards(Object.values(cards), 1, NOW).map((card) => card.cardId)).toEqual([
      "first",
    ]);
    expect(selectDueSm2Cards(cards, 0, NOW)).toEqual([]);
  });

  it("selects a card exactly at the due boundary", () => {
    const card = { ...fresh("boundary"), dueAt: NOW };
    expect(selectDueSm2Cards([card], 5, NOW).map((entry) => entry.cardId)).toEqual(["boundary"]);
  });
});

describe("SM-2 resurfacing triggers", () => {
  it("maps missed concepts to one deduplicated, immediately actionable trigger each", () => {
    const triggers = missedConceptTriggers([
      { topicId: "cache", questionId: "q1", correct: false },
      { topicId: "cache", questionId: "q1", correct: false },
      { topicId: "raft", questionId: "q2", correct: false },
      { topicId: "dns", questionId: "q3", correct: true },
    ]);
    expect(triggers).toHaveLength(2);
    expect(triggers.map((entry) => entry.cardId)).toEqual([
      sm2CardId("concept", "cache:q1"),
      sm2CardId("concept", "raft:q2"),
    ]);
    expect(triggers.every((entry) => entry.source === "concept" && entry.grade === 1)).toBe(true);
  });

  it("maps only lab scores below the SLO pass threshold", () => {
    const triggers = failedLabSloTriggers([
      { labId: "flash-sale", bestScore: 69 },
      { labId: "hot-shard", bestScore: 70 },
      { labId: "bitly", bestScore: 42 },
    ]);
    expect(triggers.map((entry) => entry.sourceId)).toEqual(["bitly", "flash-sale"]);
    expect(failedLabSloTriggers([{ labId: "flash-sale", bestScore: 85 }])).toEqual([]);
  });

  it("maps only compromised security layers and deduplicates across profiles", () => {
    const triggers = breachedSecurityLayerTriggers([
      {
        profileId: "ddos",
        layers: [
          { layerId: "dns-edge", status: "compromised" },
          { layerId: "waf-perimeter", status: "blocked" },
        ],
      },
      {
        profileId: "token-theft",
        layers: [{ layerId: "dns-edge", status: "compromised" }, { layerId: "auth-mesh", status: "compromised" }],
      },
    ]);
    expect(triggers.map((entry) => entry.sourceId)).toEqual(["auth-mesh", "dns-edge"]);
    expect(triggers.every((entry) => entry.source === "security-layer")).toBe(true);
  });

  it("combines all three trigger sources without losing identities", () => {
    const combined = collectSm2Triggers({
      quizHistory: [{ topicId: "cache", questionId: "q1", correct: false }],
      labProgress: [{ labId: "bitly", bestScore: 30 }],
      attackResults: [{ profileId: "ddos", layers: [{ layerId: "dns-edge", status: "compromised" }] }],
    });
    expect(combined.map((entry) => entry.source)).toEqual([
      "concept",
      "lab-slo",
      "security-layer",
    ]);
    expect(new Set(combined.map((entry) => entry.cardId)).size).toBe(3);
  });
});
