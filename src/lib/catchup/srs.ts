/**
 * Pure spaced-repetition scheduling helpers for the Catch Up deck.
 *
 * Implements a compact SM-2-inspired scheduler: concepts start due
 * immediately, are graded with again / hard / good / easy, and graduate from
 * short fixed steps into ease-driven intervals. This module has no browser
 * globals and can be used from React components, Workers and Node tests alike.
 */

import type { SrsRecord, SystemDomain } from "../../types/catchup";

/** Fixed early-review steps (in days) a concept walks through before its interval is ease-driven. */
export const SRS_INTERVAL_DAYS = [1, 3, 7, 14] as const;

/** The four reviewer grades, ordered from worst to best recall. */
export type SrsGrade = "again" | "hard" | "good" | "easy";

/** Milliseconds in one day. */
const DAY_MS = 86_400_000;

/** Ease bounds: never let scheduling collapse below this, never inflate past the upper bound. */
const MIN_EASE = 1.3;
const MAX_EASE = 3.0;

/** Clamp a number into an inclusive range. */
function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Round an interval to whole days, never shorter than one day. */
function toDays(value: number): number {
  return Math.max(1, Math.round(value));
}

/**
 * Advance an interval from its current value.
 *
 * While the interval matches one of {@link SRS_INTERVAL_DAYS}, success moves to
 * a later step. Once the last step is reached (or the interval no longer
 * matches a step), growth is multiplicative via `multiplier`.
 *
 * @param current Current interval in days.
 * @param stepSkip Number of fixed steps to advance (1 = next, 2 = skip one).
 * @param multiplier Growth factor applied past the final step.
 */
function advanceInterval(current: number, stepSkip: number, multiplier: number): number {
  const index = SRS_INTERVAL_DAYS.indexOf(current as (typeof SRS_INTERVAL_DAYS)[number]);
  if (index >= 0 && index < SRS_INTERVAL_DAYS.length - 1) {
    const nextIndex = Math.min(index + stepSkip, SRS_INTERVAL_DAYS.length - 1);
    return SRS_INTERVAL_DAYS[nextIndex];
  }
  return toDays(current * multiplier);
}

/** Create a brand-new record for a concept. It is immediately due for its first review. */
export function createSrsRecord(
  concept: string,
  domain: SystemDomain,
  articleId: string,
  now = Date.now(),
): SrsRecord {
  return {
    concept,
    domain,
    articleId,
    ease: 2.5,
    intervalDays: 1,
    repetitions: 0,
    lapses: 0,
    dueAt: now,
    lastReviewedAt: now,
  };
}

/**
 * Return a NEW record scheduled after a review grade.
 *
 * - `again`: reset repetitions to 0, count a lapse, ease -0.2, interval 1 day.
 * - `hard`: ease -0.15, advance one step or multiply by 1.2.
 * - `good`: advance one step, then multiply by ease past the final step.
 * - `easy`: ease +0.15, skip a step, then multiply by ease past the final step.
 */
export function scheduleReview(record: SrsRecord, grade: SrsGrade, now = Date.now()): SrsRecord {
  const ease = clamp(
    record.ease +
      (grade === "again" ? -0.2 : grade === "hard" ? -0.15 : grade === "easy" ? 0.15 : 0),
    MIN_EASE,
    MAX_EASE,
  );

  let intervalDays: number;
  let repetitions: number;
  let lapses = record.lapses;

  switch (grade) {
    case "again":
      intervalDays = 1;
      repetitions = 0;
      lapses += 1;
      break;
    case "hard":
      intervalDays = advanceInterval(record.intervalDays, 1, 1.2);
      repetitions = record.repetitions + 1;
      break;
    case "good":
      intervalDays = advanceInterval(record.intervalDays, 1, ease);
      repetitions = record.repetitions + 1;
      break;
    case "easy":
      intervalDays = advanceInterval(record.intervalDays, 2, ease);
      repetitions = record.repetitions + 1;
      break;
  }

  return {
    ...record,
    ease,
    intervalDays,
    repetitions,
    lapses,
    dueAt: now + intervalDays * DAY_MS,
    lastReviewedAt: now,
  };
}

/** True when the record's next review is due at (or before) `now`. */
export function isDue(record: SrsRecord, now = Date.now()): boolean {
  return record.dueAt <= now;
}

/** Whole days until the next review, rounded up and floored at zero. */
export function daysUntilDue(record: SrsRecord, now = Date.now()): number {
  return Math.max(0, Math.ceil((record.dueAt - now) / DAY_MS));
}

/** A 0-100 mastery estimate from repetitions, ease and lapses. */
export function masteryPercent(record: SrsRecord): number {
  const raw = 40 + record.repetitions * 10 + (record.ease - MIN_EASE) * 20 - record.lapses * 8;
  return Math.round(clamp(raw, 0, 100));
}

/** All due records, ordered by their due timestamp (earliest first). */
export function dueRecords(
  records: Record<string, SrsRecord>,
  now = Date.now(),
): SrsRecord[] {
  return Object.values(records)
    .filter((record) => isDue(record, now))
    .sort((a, b) => a.dueAt - b.dueAt);
}
