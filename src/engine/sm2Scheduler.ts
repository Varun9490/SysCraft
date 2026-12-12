/**
 * Standard SM-2 spaced-repetition scheduler.
 *
 * Pure, deterministic, and Node-safe: no browser globals at module scope, no
 * clock reads until a function is actually called, and no mutation of the cards
 * passed in. Every grade is clamped before use, so hostile input can never
 * corrupt an ease factor or produce a NaN interval.
 *
 * SM-2 progression:
 *   - ease starts at 2.5 and is floored at 1.3 on every review;
 *   - a passing grade (q >= 3) walks 1 day, then 6 days, then interval * ease;
 *   - a failing grade (q < 3) resets repetitions and the interval to 1 day and
 *     counts one lapse, so the concept resurfaces tomorrow.
 *
 * This module deliberately does NOT persist anything. Card identities and
 * scheduling data live in the two legacy FSRS stores (IndexedDB fsrsCards and
 * the localStorage learner snapshot); callers embed the small `Sm2Card` record
 * into those existing rows instead of creating a second persistence layer.
 */

/** Milliseconds in one day. */
export const SM2_DAY_MS = 86_400_000;

/** Ease factors below this value are illegal in SM-2. */
export const SM2_MIN_EASE = 1.3;
/** Default ease for a brand-new card. */
export const SM2_DEFAULT_EASE = 2.5;
/** Fixed interval after the first successful review. */
export const SM2_FIRST_INTERVAL_DAYS = 1;
/** Fixed interval after the second successful review. */
export const SM2_SECOND_INTERVAL_DAYS = 6;
/** Defensive upper bound so a long pass streak cannot overflow Date arithmetic. */
export const SM2_MAX_INTERVAL_DAYS = 36500;
/** Hard ceiling on stored ease (keeps numeric output bounded). */
export const SM2_MAX_EASE = 3.5;

/** The six SM-2 quality responses, ordered from total blackout to perfect. */
export type Sm2Grade = 0 | 1 | 2 | 3 | 4 | 5;

export interface Sm2Card {
  cardId: string;
  /** Ease factor (EF), always >= SM2_MIN_EASE. */
  ease: number;
  /** Consecutive successful repetitions; reset to 0 on a lapse. */
  repetitions: number;
  /** Current scheduling interval in whole days. */
  intervalDays: number;
  /** Number of times this card was failed and reset. */
  lapses: number;
  /** Epoch milliseconds when the card next becomes due. */
  dueAt: number;
  /** Epoch milliseconds of the last grade, or null if never reviewed. */
  lastReviewedAt: number | null;
}

/** Where a resurfaced review came from. */
export type Sm2TriggerSource = "concept" | "lab-slo" | "security-layer";

export interface Sm2ReviewTrigger {
  cardId: string;
  source: Sm2TriggerSource;
  sourceId: string;
  grade: Sm2Grade;
  reason: string;
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** Clamp any input to a legal SM-2 grade. Non-finite / fractional values are coerced. */
export function clampSm2Grade(input: unknown): Sm2Grade {
  const rounded = Math.round(finiteOr(input, 0));
  if (rounded <= 0) return 0;
  if (rounded >= 5) return 5;
  return rounded as Sm2Grade;
}

/**
 * Map the product's four FSRS ratings to SM-2 quality responses.
 * Again is a lapse, Hard is a difficult pass, Good is a clean pass, Easy is perfect.
 */
export function ratingToSm2Grade(rating: unknown): Sm2Grade {
  const bounded = clampSm2Grade(rating);
  switch (bounded) {
    case 0:
      return 1; // Invalid input is treated conservatively as a lapse.
    case 1:
      return 1;
    case 2:
      return 3;
    case 3:
      return 4;
    default:
      return 5;
  }
}

/** Round ease to two decimals so repeated reviews stay deterministic across engines. */
function normalizeEase(value: number): number {
  const bounded = Math.min(SM2_MAX_EASE, Math.max(SM2_MIN_EASE, finiteOr(value, SM2_DEFAULT_EASE)));
  return Math.round(bounded * 100) / 100;
}

/** Create a brand-new card. New cards are immediately due for their first review. */
export function createSm2Card(cardId: string, nowMs = Date.now()): Sm2Card {
  const now = finiteOr(nowMs, Date.now());
  return {
    cardId: String(cardId),
    ease: SM2_DEFAULT_EASE,
    repetitions: 0,
    intervalDays: SM2_FIRST_INTERVAL_DAYS,
    lapses: 0,
    dueAt: now,
    lastReviewedAt: null,
  };
}

/**
 * Advance one SM-2 review. Returns a NEW card; the input is never mutated.
 *
 * Standard ease update:
 *   EF' = EF + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))
 * A failing response (q < 3) resets repetitions and interval to one day.
 */
export function reviewSm2(card: Sm2Card, gradeInput: unknown, nowMs = Date.now()): Sm2Card {
  const q = clampSm2Grade(gradeInput);
  const now = finiteOr(nowMs, Date.now());
  const delta = 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02);
  const ease = normalizeEase(finiteOr(card?.ease, SM2_DEFAULT_EASE) + delta);

  const previousRepetitions = Math.max(0, Math.floor(finiteOr(card?.repetitions, 0)));
  const previousInterval = Math.max(1, Math.floor(finiteOr(card?.intervalDays, SM2_FIRST_INTERVAL_DAYS)));
  const previousLapses = Math.max(0, Math.floor(finiteOr(card?.lapses, 0)));

  let repetitions: number;
  let intervalDays: number;
  let lapses = previousLapses;

  if (q < 3) {
    // Lapse: the concept resurfaces tomorrow from the first step again.
    repetitions = 0;
    intervalDays = SM2_FIRST_INTERVAL_DAYS;
    lapses += 1;
  } else {
    repetitions = previousRepetitions + 1;
    if (repetitions === 1) intervalDays = SM2_FIRST_INTERVAL_DAYS;
    else if (repetitions === 2) intervalDays = SM2_SECOND_INTERVAL_DAYS;
    else {
      const grown = previousInterval * ease;
      intervalDays = Math.min(SM2_MAX_INTERVAL_DAYS, Math.max(1, Math.round(grown)));
    }
  }

  return {
    cardId: String(card?.cardId ?? ""),
    ease,
    repetitions,
    intervalDays,
    lapses,
    dueAt: now + intervalDays * SM2_DAY_MS,
    lastReviewedAt: now,
  };
}

/** True once the due timestamp has been reached (inclusive boundary). */
export function isSm2Due(card: Sm2Card, nowMs = Date.now()): boolean {
  return finiteOr(card?.dueAt, Number.POSITIVE_INFINITY) <= finiteOr(nowMs, Date.now());
}

/** Whole days until due, floored at zero and rounded up. */
export function daysUntilSm2Due(card: Sm2Card, nowMs = Date.now()): number {
  return Math.max(0, Math.ceil((finiteOr(card?.dueAt, 0) - finiteOr(nowMs, Date.now())) / SM2_DAY_MS));
}

function compareByDue(a: Sm2Card, b: Sm2Card): number {
  return a.dueAt - b.dueAt || a.cardId.localeCompare(b.cardId);
}

/**
 * Due-queue selector. Accepts either a keyed record (the store shape) or a
 * flat list, returns a bounded, deterministically ordered slice of due cards.
 */
export function selectDueSm2Cards(
  cards: Record<string, Sm2Card> | readonly Sm2Card[],
  limit = Number.POSITIVE_INFINITY,
  nowMs = Date.now(),
): Sm2Card[] {
  const values = Array.isArray(cards) ? cards : Object.values(cards ?? {});
  if (Number.isNaN(limit) || limit <= 0) return [];
  const bounded = Number.isFinite(limit) ? Math.floor(limit) : values.length;
  return values
    .filter((card): card is Sm2Card => Boolean(card) && isSm2Due(card, nowMs))
    .sort(compareByDue)
    .slice(0, bounded);
}

/* ------------------------------------------------------------------ */
/* Resurfacing triggers                                                 */
/* ------------------------------------------------------------------ */

/** Stable, namespaced card identity for each resurfaced failure. */
export function sm2CardId(source: Sm2TriggerSource, sourceId: string): string {
  return `sm2:${source}:${sourceId}`;
}

function trigger(source: Sm2TriggerSource, sourceId: string, reason: string): Sm2ReviewTrigger {
  return { cardId: sm2CardId(source, sourceId), source, sourceId, grade: 1, reason };
}

function uniqueTriggers(triggers: Sm2ReviewTrigger[]): Sm2ReviewTrigger[] {
  const seen = new Set<string>();
  const result: Sm2ReviewTrigger[] = [];
  for (const entry of triggers) {
    if (seen.has(entry.cardId)) continue;
    seen.add(entry.cardId);
    result.push(entry);
  }
  return result.sort((a, b) => a.cardId.localeCompare(b.cardId));
}

/** Missed quiz concepts (a wrong answer in the shared quiz history). */
export function missedConceptTriggers(
  history: readonly { topicId: string; questionId: string; correct: boolean }[],
): Sm2ReviewTrigger[] {
  const missed = (history ?? []).filter((entry) => entry && entry.correct === false);
  return uniqueTriggers(
    missed.map((entry) =>
      trigger(
        "concept",
        `${entry.topicId}:${entry.questionId}`,
        `Missed concept: ${entry.topicId}/${entry.questionId}`,
      ),
    ),
  );
}

/** Lab stages whose best score never cleared the SLO pass threshold. */
export function failedLabSloTriggers(
  progress: readonly { labId: string; bestScore: number }[],
  options: { passingScore?: number } = {},
): Sm2ReviewTrigger[] {
  const passing = finiteOr(options.passingScore, 70);
  const failed = (progress ?? []).filter(
    (entry) => entry && finiteOr(entry.bestScore, 0) < passing,
  );
  return uniqueTriggers(
    failed.map((entry) =>
      trigger("lab-slo", entry.labId, `Failed lab SLO: ${entry.labId} (best ${Math.round(finiteOr(entry.bestScore, 0))})`),
    ),
  );
}

/** Security layers reported as compromised by a path-aware attack playback. */
export function breachedSecurityLayerTriggers(
  results: readonly {
    profileId: string;
    layers: readonly { layerId: string; status: string }[];
  }[],
): Sm2ReviewTrigger[] {
  const triggers: Sm2ReviewTrigger[] = [];
  for (const result of results ?? []) {
    if (!result) continue;
    for (const layer of result.layers ?? []) {
      if (!layer || layer.status !== "compromised") continue;
      triggers.push(
        trigger("security-layer", layer.layerId, `Breached security layer: ${layer.layerId} (${result.profileId})`),
      );
    }
  }
  return uniqueTriggers(triggers);
}

/** Combine every trigger source into one deduplicated review list. */
export function collectSm2Triggers(inputs: {
  quizHistory?: readonly { topicId: string; questionId: string; correct: boolean }[];
  labProgress?: readonly { labId: string; bestScore: number }[];
  attackResults?: readonly {
    profileId: string;
    layers: readonly { layerId: string; status: string }[];
  }[];
  passingScore?: number;
}): Sm2ReviewTrigger[] {
  return uniqueTriggers([
    ...missedConceptTriggers(inputs.quizHistory ?? []),
    ...failedLabSloTriggers(inputs.labProgress ?? [], { passingScore: inputs.passingScore }),
    ...breachedSecurityLayerTriggers(inputs.attackResults ?? []),
  ]);
}
