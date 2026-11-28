import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  emptyLearnerState,
  getMasteryDepth,
  isMasteryDepth,
  LEARNER_STORAGE_KEY,
  type LearnerStateV1,
} from "@/learning/platform/types";
import {
  exportLearnerJson,
  importLearnerJson,
  normalizeLearnerState,
  setMasteryDepth,
} from "@/learning/platform/storage";

class MemoryStorage implements Storage {
  readonly entries = new Map<string, string>();

  get length(): number {
    return this.entries.size;
  }

  clear(): void {
    this.entries.clear();
  }

  getItem(key: string): string | null {
    return this.entries.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.entries.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.entries.delete(key);
  }

  setItem(key: string, value: string): void {
    this.entries.set(key, value);
  }
}

function fsrsState(): LearnerStateV1 {
  const base = emptyLearnerState();
  return {
    ...base,
    completedLessons: ["single-server", "caching-eviction"],
    quizHistory: [
      {
        questionId: "single-server-scenario",
        topicId: "single-server",
        correct: true,
        at: "2026-01-15T12:00:00.000Z",
      },
    ],
    notes: { "single-server": "Keep this note." },
    mastery: {
      "single-server": {
        correct: 2,
        incorrect: 1,
        lastReviewedAt: "2026-01-15T12:00:00.000Z",
        fsrsCardId: "single-server",
        fsrs: {
          cardId: "single-server",
          due: "2026-02-15T12:00:00.000Z",
          stability: 12.5,
          difficulty: 5.2,
          elapsedDays: 3,
          scheduledDays: 9,
          reps: 3,
          lapses: 1,
          state: "review",
          lastReview: "2026-01-15T12:00:00.000Z",
        },
      },
    },
  };
}

describe("mastery depth preference schema", () => {
  it("recognizes exactly the four named depths and defaults safely", () => {
    expect(["noob", "builder", "senior", "pro"].every(isMasteryDepth)).toBe(true);
    expect(isMasteryDepth("wizard")).toBe(false);
    expect(isMasteryDepth(42)).toBe(false);
    expect(isMasteryDepth(null)).toBe(false);
    expect(getMasteryDepth(null)).toBe("builder");
    expect(getMasteryDepth({ depth: "wizard" as never })).toBe("builder");
    expect(getMasteryDepth({ depth: "pro" })).toBe("pro");
  });

  it("treats a missing depth as legacy rather than invalidating the preference", () => {
    const legacy = emptyLearnerState();
    expect(legacy.prefs.depth).toBeUndefined();
    expect(getMasteryDepth(legacy.prefs)).toBe("builder");
  });

  it("salvages a corrupt depth without discarding unrelated progress", () => {
    const state: LearnerStateV1 = {
      ...fsrsState(),
      prefs: { ...emptyLearnerState().prefs, mode: "story", depth: "wizard" as never },
    };
    const normalized = normalizeLearnerState(state);

    expect(normalized.prefs.depth).toBeUndefined();
    expect(getMasteryDepth(normalized.prefs)).toBe("builder");
    expect(normalized.prefs.mode).toBe("story");
    expect(normalized.completedLessons).toEqual(state.completedLessons);
    expect(normalized.notes).toEqual(state.notes);
    expect(normalized.quizHistory).toEqual(state.quizHistory);
    expect(normalized.mastery["single-server"].fsrs?.stability).toBe(12.5);
  });

  it("round-trips a valid depth through export and import", () => {
    const state: LearnerStateV1 = {
      ...fsrsState(),
      prefs: { ...emptyLearnerState().prefs, depth: "senior" },
    };
    const imported = importLearnerJson(exportLearnerJson(state));

    expect(imported.prefs.depth).toBe("senior");
    expect(imported.mastery["single-server"].fsrs).toEqual(state.mastery["single-server"].fsrs);
  });

  it("coerces an invalid imported depth to the default instead of rejecting the file", () => {
    const raw = JSON.stringify({
      ...fsrsState(),
      prefs: { ...emptyLearnerState().prefs, depth: { nested: true } },
    });

    const imported = importLearnerJson(raw);
    expect(getMasteryDepth(imported.prefs)).toBe("builder");
    expect(imported.completedLessons).toEqual(["single-server", "caching-eviction"]);
    expect(imported.mastery["single-server"].fsrs?.reps).toBe(3);
  });
});

describe("mastery depth persistence", () => {
  let storage: MemoryStorage;

  beforeEach(() => {
    storage = new MemoryStorage();
    vi.stubGlobal("window", {
      localStorage: storage,
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => true,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it("migrates a legacy learner by adding depth without touching progress or legacy keys", () => {
    const legacy = fsrsState();
    storage.setItem(LEARNER_STORAGE_KEY, JSON.stringify(legacy));
    storage.setItem("syscraft.completedLessons.v1", JSON.stringify(legacy.completedLessons));

    const result = setMasteryDepth("pro");
    expect(result.status).toBe("saved");

    const persisted = JSON.parse(storage.getItem(LEARNER_STORAGE_KEY) ?? "null") as LearnerStateV1;
    expect(persisted.prefs.depth).toBe("pro");
    expect(persisted.prefs.mode).toBe(legacy.prefs.mode);
    expect(persisted.completedLessons).toEqual(legacy.completedLessons);
    expect(persisted.notes).toEqual(legacy.notes);
    expect(persisted.quizHistory).toEqual(legacy.quizHistory);
    expect(persisted.mastery["single-server"].fsrs).toEqual(legacy.mastery["single-server"].fsrs);
    expect(storage.getItem("syscraft.completedLessons.v1")).not.toBeNull();
  });

  it("is idempotent and lets invalid input fall back without corrupting saved depth", () => {
    expect(setMasteryDepth("senior").status).toBe("saved");
    expect(setMasteryDepth("wizard" as never).status).toBe("saved");

    const persisted = JSON.parse(storage.getItem(LEARNER_STORAGE_KEY) ?? "null") as LearnerStateV1;
    expect(persisted.prefs.depth).toBe("builder");

    expect(setMasteryDepth("noob").status).toBe("saved");
    const again = JSON.parse(storage.getItem(LEARNER_STORAGE_KEY) ?? "null") as LearnerStateV1;
    expect(again.prefs.depth).toBe("noob");
    expect(again.version).toBe(1);
  });
});
