import { useEffect } from "react";
import { create } from "zustand";
import {
  createNewCard,
  dueCards,
  reviewCard,
  type FsrsCardMemory,
  type FsrsRating,
  type FsrsReviewLog,
} from "@/engine/fsrsScheduler";
import type { Flashcard } from "@/types/encyclopedia";
import type { LabProgress } from "@/types/challenges";
import {
  breachedSecurityLayerTriggers,
  createSm2Card,
  failedLabSloTriggers,
  isSm2Due,
  reviewSm2,
  selectDueSm2Cards,
  type Sm2Card,
  type Sm2ReviewTrigger,
} from "@/engine/sm2Scheduler";
import { isSm2Card } from "@/learning/platform/types";
import { loadFsrsCards, loadLabProgress, putFsrsCards, putLabProgress } from "./db";
import type { FsrsCardRecord } from "./db";

/**
 * Learning store: FSRS flashcard memory, lab progress, and the unlocked
 * skill-constellation DAG (Milestone 3).
 *
 * Card memory persists to IndexedDB (`fsrsCards`) and hydrates lazily on
 * first Almanac mount; every helper guards non-browser runtimes so Vitest
 * can import the pure review path without IndexedDB.
 */

const REVIEW_LOG_CAP = 200;
/** Rows in the existing `fsrsCards` table that carry SM-2 resurfacing cards. */
const SM2_MODULE_ID = "sm2";
/** A lab stage below this score is treated as a failed SLO and resurfaced. */
export const LAB_SLO_PASSING_SCORE = 70;

/** Existing FSRS rows are never rewritten; SM-2 data rides in the same table. */
type FsrsRow = FsrsCardRecord & { sm2?: Sm2Card };

interface LearningState {
  cards: Record<string, FsrsCardMemory>;
  cardModule: Record<string, string>;
  reviewLog: FsrsReviewLog[];
  labProgress: Record<string, LabProgress>;
  unlockedSkills: string[];
  hydrated: boolean;
  /** Resurfaced failure cards, persisted as sm2 rows in the fsrsCards table. */
  sm2Cards: Record<string, Sm2Card>;

  ensureCard: (cardId: string, moduleId?: string) => void;
  loadFlashcardsForModule: (moduleId: string, flashcards: Flashcard[]) => void;
  review: (cardId: string, rating: FsrsRating, now?: Date) => FsrsReviewLog | null;
  dueCards: (now?: Date) => FsrsCardMemory[];
  dueCount: (now?: Date) => number;
  setLabProgress: (progress: LabProgress) => void;
  completeLabStage: (labId: string, stageId: string, score: number, costUsd?: number) => void;
  unlockSkill: (skillId: string) => void;
  resetProgress: () => void;
  hydrateFromDb: () => Promise<void>;
  persistToDb: () => Promise<boolean>;

  reviewSm2Card: (cardId: string, grade: number, now?: Date) => Sm2Card;
  resurfaceTriggers: (triggers: readonly Sm2ReviewTrigger[], now?: Date) => void;
  recordLabFailures: (
    progress: readonly { labId: string; bestScore: number }[],
    now?: Date,
  ) => void;
  recordSecurityBreaches: (
    results: readonly {
      profileId: string;
      layers: readonly { layerId: string; status: string }[];
    }[],
    now?: Date,
  ) => void;
  dueSm2Cards: (now?: Date) => Sm2Card[];
}

function labTimestamp(): string {
  return new Date().toISOString();
}

export const useLearningStore = create<LearningState>()((set, get) => ({
  cards: {},
  cardModule: {},
  reviewLog: [],
  labProgress: {},
  unlockedSkills: ["foundations"],
  hydrated: false,
  sm2Cards: {},

  ensureCard: (cardId, moduleId = "general") => {
    const { cards, cardModule } = get();
    if (cards[cardId]) return;
    set({
      cards: { ...cards, [cardId]: createNewCard(cardId) },
      cardModule: { ...cardModule, [cardId]: moduleId },
    });
  },

  loadFlashcardsForModule: (moduleId, flashcards) => {
    const { cards, cardModule } = get();
    const nextCards = { ...cards };
    const nextModule = { ...cardModule };
    for (const card of flashcards) {
      if (!nextCards[card.cardId]) {
        nextCards[card.cardId] = createNewCard(card.cardId);
      }
      nextModule[card.cardId] = moduleId;
    }
    set({ cards: nextCards, cardModule: nextModule });
  },

  review: (cardId, rating, now = new Date()) => {
    const { cards } = get();
    const memory = cards[cardId] ?? createNewCard(cardId);
    const { card, log } = reviewCard(memory, rating, now);
    const reviewLog = [log, ...get().reviewLog].slice(0, REVIEW_LOG_CAP);
    set({ cards: { ...cards, [cardId]: card }, reviewLog });
    void get().persistToDb();
    return log;
  },

  dueCards: (now = new Date()) => dueCards(Object.values(get().cards), now),

  dueCount: (now = new Date()) => dueCards(Object.values(get().cards), now).length,

  setLabProgress: (progress) => {
    const stamped: LabProgress = { ...progress, updatedAt: labTimestamp() };
    set((state) => ({ labProgress: { ...state.labProgress, [progress.labId]: stamped } }));
    void putLabProgress({ ...stamped, updatedAt: stamped.updatedAt });
    if (progress.bestScore < LAB_SLO_PASSING_SCORE) {
      get().recordLabFailures([{ labId: progress.labId, bestScore: progress.bestScore }]);
    }
  },

  completeLabStage: (labId, stageId, score, costUsd) => {
    const prev = get().labProgress[labId];
    const completedStages = prev && prev.completedStages.includes(stageId)
      ? prev.completedStages
      : [...(prev?.completedStages ?? []), stageId];
    const stamped: LabProgress = {
      labId,
      currentStage: (prev?.currentStage ?? 0) + 1,
      completedStages,
      bestScore: Math.max(prev?.bestScore ?? 0, Math.max(0, Math.min(100, score))),
      bestCostUsd: typeof costUsd === "number" ? costUsd : (prev?.bestCostUsd ?? null),
      updatedAt: new Date().toISOString(),
    };
    set((state) => ({ labProgress: { ...state.labProgress, [labId]: stamped } }));
    void putLabProgress({ ...stamped, updatedAt: stamped.updatedAt });
    if (score < LAB_SLO_PASSING_SCORE) {
      get().recordLabFailures([{ labId, bestScore: score }]);
    }
  },

  unlockSkill: (skillId) => {
    const { unlockedSkills } = get();
    if (unlockedSkills.includes(skillId)) return;
    set({ unlockedSkills: [...unlockedSkills, skillId] });
  },

  resetProgress: () => {
    set({
      cards: {},
      cardModule: {},
      reviewLog: [],
      labProgress: {},
      unlockedSkills: ["foundations"],
      sm2Cards: {},
    });
  },

  hydrateFromDb: async () => {
    if (get().hydrated) return;
    try {
      const [cardRows, labRows] = await Promise.all([loadFsrsCards(), loadLabProgress()]);
      if (cardRows.length > 0 || labRows.length > 0) {
        const cards: Record<string, FsrsCardMemory> = {};
        const cardModule: Record<string, string> = {};
        const hydratedSm2: Record<string, Sm2Card> = {};
        for (const row of cardRows as FsrsRow[]) {
          // SM-2 rows live in the same table but never enter the legacy FSRS
          // card surface. A persisted row never overwrites a newer in-session
          // resurfacing (compared by lastReviewedAt).
          if (row.moduleId === SM2_MODULE_ID && isSm2Card(row.sm2)) {
            const sm2 = row.sm2;
            const previous = hydratedSm2[sm2.cardId];
            if (!previous || String(sm2.lastReviewedAt ?? 0) >= String(previous.lastReviewedAt ?? 0)) {
              hydratedSm2[sm2.cardId] = sm2;
            }
            continue;
          }
          const { moduleId } = row;
          // Copy only the legacy FSRS fields; the additive sm2 field never
          // enters the legacy card surface or its identity.
          const memory: FsrsCardMemory = {
            cardId: row.cardId,
            due: row.due,
            stability: row.stability,
            difficulty: row.difficulty,
            elapsedDays: row.elapsedDays,
            scheduledDays: row.scheduledDays,
            reps: row.reps,
            lapses: row.lapses,
            state: row.state,
            lastReview: row.lastReview,
          };
          cards[memory.cardId] = memory;
          cardModule[memory.cardId] = moduleId;
        }
        const labProgress: Record<string, LabProgress> = { ...get().labProgress };
        for (const row of labRows) {
          const next: LabProgress = {
            labId: row.labId,
            currentStage: row.currentStage,
            completedStages: row.completedStages,
            bestScore: row.bestScore,
            bestCostUsd: row.bestCostUsd,
            updatedAt: row.updatedAt,
          };
          // Local-first: never let an older persisted row overwrite progress
          // the learner just made in this session.
          const previous = labProgress[row.labId];
          if (!previous || String(row.updatedAt) >= String(previous.updatedAt)) {
            labProgress[row.labId] = next;
          }
        }
        const currentSm2 = get().sm2Cards;
        const mergedSm2: Record<string, Sm2Card> = { ...currentSm2 };
        for (const [cardId, sm2] of Object.entries(hydratedSm2)) {
          const previous = mergedSm2[cardId];
          if (!previous || String(sm2.lastReviewedAt ?? 0) >= String(previous.lastReviewedAt ?? 0)) {
            mergedSm2[cardId] = sm2;
          }
        }
        set({
          cards: { ...get().cards, ...cards },
          cardModule: { ...get().cardModule, ...cardModule },
          labProgress,
          sm2Cards: mergedSm2,
        });
      }
    } catch {
      /* offline or fresh profile; memory state remains authoritative */
    } finally {
      set({ hydrated: true });
    }
  },

  persistToDb: async () => {
    const { cards, cardModule, sm2Cards } = get();
    const rows: FsrsRow[] = Object.values(cards).map((card) => ({
      ...card,
      moduleId: cardModule[card.cardId] ?? "general",
    }));
    // Resurfaced cards reuse the fsrsCards table (no second database, no new
    // localStorage key). Their neutral FSRS shell is never hydrated as a card.
    for (const sm2 of Object.values(sm2Cards)) {
      rows.push({
        ...createNewCard(sm2.cardId),
        moduleId: SM2_MODULE_ID,
        sm2,
      });
    }
    return putFsrsCards(rows);
  },

  reviewSm2Card: (cardId, grade, now = new Date()) => {
    const nowMs = Number.isFinite(now.getTime()) ? now.getTime() : Date.now();
    const current = get().sm2Cards;
    const card = current[cardId] ?? createSm2Card(cardId, nowMs);
    const reviewed = reviewSm2(card, grade, nowMs);
    set({ sm2Cards: { ...current, [cardId]: reviewed } });
    void get().persistToDb();
    return reviewed;
  },

  /**
   * Resurface failures as immediately-due SM-2 cards. An already-due card is
   * left untouched so repeated reports cannot reset an in-progress review.
   */
  resurfaceTriggers: (triggers, now = new Date()) => {
    if (triggers.length === 0) return;
    const nowMs = Number.isFinite(now.getTime()) ? now.getTime() : Date.now();
    const current = get().sm2Cards;
    const next: Record<string, Sm2Card> = { ...current };
    for (const entry of triggers) {
      const existing = next[entry.cardId];
      if (existing && isSm2Due(existing, nowMs)) continue;
      next[entry.cardId] = {
        ...createSm2Card(entry.cardId, nowMs),
        lapses: (existing?.lapses ?? 0) + (existing ? 1 : 0),
      };
    }
    set({ sm2Cards: next });
    void get().persistToDb();
  },

  recordLabFailures: (progress, now = new Date()) => {
    get().resurfaceTriggers(
      failedLabSloTriggers(progress, { passingScore: LAB_SLO_PASSING_SCORE }),
      now,
    );
  },

  recordSecurityBreaches: (results, now = new Date()) => {
    get().resurfaceTriggers(breachedSecurityLayerTriggers(results), now);
  },

  dueSm2Cards: (now = new Date()) => {
    const nowMs = Number.isFinite(now.getTime()) ? now.getTime() : Date.now();
    return selectDueSm2Cards(get().sm2Cards, Number.POSITIVE_INFINITY, nowMs);
  },
}));

/**
 * Direct `/labs` and `/labs/[id]` visits must hydrate before they read progress.
 * The guard is inside the deferred callback so module evaluation (SSR/Vitest)
 * never touches a browser global.
 */
if (typeof window !== "undefined" && typeof document !== "undefined") {
  void Promise.resolve().then(() => {
    void useLearningStore.getState().hydrateFromDb();
  });
}

export function useHydratedLearning(): boolean {
  const hydrated = useLearningStore((state) => state.hydrated);
  useEffect(() => {
    void useLearningStore.getState().hydrateFromDb();
  }, []);
  return hydrated;
}

/** Pure view helper: progress is invisible until IndexedDB hydration resolves. */
export function labProgressForVisit(
  state: Pick<LearningState, "hydrated" | "labProgress">,
  labId: string,
): LabProgress | undefined {
  return state.hydrated ? state.labProgress[labId] : undefined;
}
