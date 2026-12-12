import { beforeEach, describe, expect, it, vi } from "vitest";

type MockFsrsRow = Record<string, unknown> & { cardId: string; moduleId: string };

const loadLabProgress = vi.fn(async () => [
  {
    labId: "bitly-url-shortener",
    currentStage: 2,
    completedStages: ["bitly-s1", "bitly-s2"],
    bestScore: 80,
    bestCostUsd: 11,
    updatedAt: "2026-01-02T00:00:00.000Z",
  },
]);
const loadFsrsCards = vi.fn(async (): Promise<MockFsrsRow[]> => []);
const putLabProgress = vi.fn(async (progress: unknown) => {
  void progress;
  return true;
});
const putFsrsCards = vi.fn(async (cards: unknown[]) => {
  void cards;
  return true;
});

vi.mock("@/store/db", () => ({
  loadLabProgress: () => loadLabProgress(),
  loadFsrsCards: () => loadFsrsCards(),
  putLabProgress: (progress: unknown) => putLabProgress(progress),
  putFsrsCards: (cards: unknown[]) => putFsrsCards(cards),
}));

import { LAB_SLO_PASSING_SCORE, labProgressForVisit, useLearningStore } from "@/store/useLearningStore";
import { SM2_DAY_MS } from "@/engine/sm2Scheduler";

const LAB_ID = "bitly-url-shortener";

beforeEach(() => {
  loadFsrsCards.mockResolvedValue([]);
  loadLabProgress.mockResolvedValue([]);
  putFsrsCards.mockClear();
  putLabProgress.mockClear();
  useLearningStore.setState({
    hydrated: false,
    labProgress: {},
    cards: {},
    cardModule: {},
    reviewLog: [],
    unlockedSkills: ["foundations"],
    sm2Cards: {},
  });
});

describe("lab hydration before direct visits", () => {
  beforeEach(() => {
    loadLabProgress.mockClear();
    loadLabProgress.mockResolvedValue([
      {
        labId: "bitly-url-shortener",
        currentStage: 2,
        completedStages: ["bitly-s1", "bitly-s2"],
        bestScore: 80,
        bestCostUsd: 11,
        updatedAt: "2026-01-02T00:00:00.000Z",
      },
    ]);
    loadFsrsCards.mockClear();
    loadFsrsCards.mockResolvedValue([]);
    putLabProgress.mockClear();
    putFsrsCards.mockClear();
    useLearningStore.setState({
      hydrated: false,
      labProgress: {},
      cards: {},
      cardModule: {},
      reviewLog: [],
      unlockedSkills: ["foundations"],
      sm2Cards: {},
    });
  });

  it("keeps progress invisible until hydration resolves", async () => {
    expect(labProgressForVisit(useLearningStore.getState(), LAB_ID)).toBeUndefined();
    await useLearningStore.getState().hydrateFromDb();
    const visible = labProgressForVisit(useLearningStore.getState(), LAB_ID);
    expect(visible?.currentStage).toBe(2);
    expect(visible?.bestScore).toBe(80);
    expect(useLearningStore.getState().hydrated).toBe(true);
  });

  it("is idempotent across index and brief visits", async () => {
    await useLearningStore.getState().hydrateFromDb();
    await useLearningStore.getState().hydrateFromDb();
    expect(loadLabProgress).toHaveBeenCalledTimes(1);
    expect(useLearningStore.getState().labProgress[LAB_ID]?.completedStages).toEqual([
      "bitly-s1",
      "bitly-s2",
    ]);
  });

  it("never overwrites newer in-session progress with an older persisted row", async () => {
    useLearningStore.setState({
      labProgress: {
        [LAB_ID]: {
          labId: LAB_ID,
          currentStage: 4,
          completedStages: ["bitly-s1", "bitly-s2", "bitly-s3"],
          bestScore: 95,
          bestCostUsd: 9,
          updatedAt: "2026-02-01T00:00:00.000Z",
        },
      },
    });
    await useLearningStore.getState().hydrateFromDb();
    expect(useLearningStore.getState().labProgress[LAB_ID].bestScore).toBe(95);
    expect(useLearningStore.getState().labProgress[LAB_ID].currentStage).toBe(4);
  });

  it("preserves the FSRS card surface while hydrating labs", async () => {
    await useLearningStore.getState().hydrateFromDb();
    expect(useLearningStore.getState().cards).toEqual({});
    expect(loadFsrsCards).toHaveBeenCalledTimes(1);
  });
});

describe("learner storage migration preserves both legacy FSRS stores", () => {
  const legacyCard = {
    cardId: "quiz-legacy-1",
    due: "2026-02-01T00:00:00.000Z",
    stability: 12.5,
    difficulty: 6.2,
    elapsedDays: 3,
    scheduledDays: 9,
    reps: 4,
    lapses: 1,
    state: "review" as const,
    lastReview: "2026-01-23T00:00:00.000Z",
    moduleId: "caching",
  };

  it("hydrates IndexedDB FSRS rows without changing card identity or memory", async () => {
    loadFsrsCards.mockResolvedValue([legacyCard]);
    await useLearningStore.getState().hydrateFromDb();
    const state = useLearningStore.getState();
    expect(state.cards["quiz-legacy-1"]).toEqual({
      cardId: legacyCard.cardId,
      due: legacyCard.due,
      stability: legacyCard.stability,
      difficulty: legacyCard.difficulty,
      elapsedDays: legacyCard.elapsedDays,
      scheduledDays: legacyCard.scheduledDays,
      reps: legacyCard.reps,
      lapses: legacyCard.lapses,
      state: legacyCard.state,
      lastReview: legacyCard.lastReview,
    });
    expect(state.cardModule["quiz-legacy-1"]).toBe("caching");
    expect(state.sm2Cards).toEqual({});
  });

  it("routes sm2 rows into the SM-2 dictionary without polluting FSRS cards", async () => {
    const sm2 = {
      cardId: "sm2:lab-slo:bitly",
      ease: 2.5,
      repetitions: 0,
      intervalDays: 1,
      lapses: 0,
      dueAt: Date.UTC(2026, 0, 1),
      lastReviewedAt: null,
    };
    loadFsrsCards.mockResolvedValue([
      legacyCard,
      {
        cardId: sm2.cardId,
        due: "1970-01-01T00:00:00.000Z",
        stability: 1,
        difficulty: 5,
        elapsedDays: 0,
        scheduledDays: 0,
        reps: 0,
        lapses: 0,
        state: "new" as const,
        lastReview: null,
        moduleId: "sm2",
        sm2,
      },
    ]);
    await useLearningStore.getState().hydrateFromDb();
    const state = useLearningStore.getState();
    expect(Object.keys(state.cards)).toEqual(["quiz-legacy-1"]);
    expect(state.sm2Cards[sm2.cardId]).toEqual(sm2);
  });

  it("never lets an older persisted SM-2 row overwrite newer in-session progress", async () => {
    const now = Date.UTC(2026, 0, 20);
    const inSession = {
      cardId: "sm2:concept:cache:q1",
      ease: 2.6,
      repetitions: 2,
      intervalDays: 6,
      lapses: 0,
      dueAt: now + 6 * SM2_DAY_MS,
      lastReviewedAt: now,
    };
    useLearningStore.setState({ sm2Cards: { [inSession.cardId]: inSession } });
    loadFsrsCards.mockResolvedValue([
      {
        cardId: inSession.cardId,
        due: "1970-01-01T00:00:00.000Z",
        stability: 1,
        difficulty: 5,
        elapsedDays: 0,
        scheduledDays: 0,
        reps: 0,
        lapses: 0,
        state: "new" as const,
        lastReview: null,
        moduleId: "sm2",
        sm2: { ...inSession, ease: 2.5, repetitions: 0, lastReviewedAt: now - SM2_DAY_MS },
      },
    ]);
    await useLearningStore.getState().hydrateFromDb();
    expect(useLearningStore.getState().sm2Cards[inSession.cardId]).toEqual(inSession);
  });

  it("persists SM-2 cards into the existing fsrsCards table without rewriting legacy rows", async () => {
    const legacy = { ...legacyCard };
    useLearningStore.setState({
      cards: { [legacy.cardId]: { ...legacy } },
      cardModule: { [legacy.cardId]: legacy.moduleId },
      sm2Cards: {
        "sm2:security-layer:dns-edge": {
          cardId: "sm2:security-layer:dns-edge",
          ease: 2.5,
          repetitions: 0,
          intervalDays: 1,
          lapses: 0,
          dueAt: 1,
          lastReviewedAt: null,
        },
      },
    });
    await useLearningStore.getState().persistToDb();
    const rows = putFsrsCards.mock.calls[0]![0] as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ cardId: legacy.cardId, moduleId: "caching", stability: 12.5 });
    expect(rows[0].sm2).toBeUndefined();
    expect(rows[1]).toMatchObject({
      cardId: "sm2:security-layer:dns-edge",
      moduleId: "sm2",
    });
    expect(rows[1].sm2).toMatchObject({ cardId: "sm2:security-layer:dns-edge" });
  });
});

describe("SM-2 resurfacing linkage", () => {
  it("resurfaces a failed lab SLO as an immediately due card", async () => {
    await useLearningStore.getState().hydrateFromDb();
    const now = new Date(Date.UTC(2026, 0, 15));
    useLearningStore.getState().recordLabFailures([{ labId: "bitly", bestScore: LAB_SLO_PASSING_SCORE - 1 }], now);
    const card = useLearningStore.getState().sm2Cards["sm2:lab-slo:bitly"];
    expect(card).toBeDefined();
    expect(card.dueAt).toBe(now.getTime());
    expect(useLearningStore.getState().dueSm2Cards(now).map((entry) => entry.cardId)).toContain(
      "sm2:lab-slo:bitly",
    );
  });

  it("does not resurface a lab that met its SLO", async () => {
    await useLearningStore.getState().hydrateFromDb();
    const now = new Date(Date.UTC(2026, 0, 15));
    useLearningStore.getState().recordLabFailures([{ labId: "bitly", bestScore: LAB_SLO_PASSING_SCORE }], now);
    expect(useLearningStore.getState().sm2Cards).toEqual({});
  });

  it("resurfaces compromised security layers through the store", async () => {
    await useLearningStore.getState().hydrateFromDb();
    const now = new Date(Date.UTC(2026, 0, 15));
    useLearningStore.getState().recordSecurityBreaches(
      [
        {
          profileId: "ddos",
          layers: [
            { layerId: "dns-edge", status: "compromised" },
            { layerId: "waf-perimeter", status: "blocked" },
          ],
        },
      ],
      now,
    );
    expect(Object.keys(useLearningStore.getState().sm2Cards)).toEqual(["sm2:security-layer:dns-edge"]);
    expect(useLearningStore.getState().dueSm2Cards(now)).toHaveLength(1);
  });

  it("resurfaces a low lab grade from completeLabStage and graduates it on review", async () => {
    await useLearningStore.getState().hydrateFromDb();
    const now = new Date();
    useLearningStore.getState().completeLabStage("flash-sale", "topology", 55, 12);
    const triggerId = "sm2:lab-slo:flash-sale";
    expect(useLearningStore.getState().sm2Cards[triggerId]?.dueAt).toBeLessThanOrEqual(now.getTime() + 5000);
    const reviewed = useLearningStore.getState().reviewSm2Card(triggerId, 4, now);
    expect(reviewed.repetitions).toBe(1);
    expect(reviewed.dueAt).toBe(now.getTime() + SM2_DAY_MS);
    expect(useLearningStore.getState().dueSm2Cards(now)).toHaveLength(0);
  });
});
