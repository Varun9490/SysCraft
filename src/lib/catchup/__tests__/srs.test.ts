import { describe, expect, it } from "vitest";
import {
  SRS_INTERVAL_DAYS,
  createSrsRecord,
  daysUntilDue,
  dueRecords,
  isDue,
  masteryPercent,
  scheduleReview,
  type SrsGrade,
} from "@/lib/catchup/srs";
import type { SrsRecord } from "@/types/catchup";

const NOW = 1_700_000_000_000;
const DAY_MS = 86_400_000;
const DOMAIN = "Distributed Caching" as const;

function fresh(): SrsRecord {
  return createSrsRecord("Consistent hashing", DOMAIN, "article-1", NOW);
}

describe("createSrsRecord", () => {
  it("creates a brand-new record that is due immediately with default scheduling values", () => {
    const record = fresh();

    expect(record).toEqual({
      concept: "Consistent hashing",
      domain: DOMAIN,
      articleId: "article-1",
      ease: 2.5,
      intervalDays: 1,
      repetitions: 0,
      lapses: 0,
      dueAt: NOW,
      lastReviewedAt: NOW,
    });
    expect(isDue(record, NOW)).toBe(true);
    expect(daysUntilDue(record, NOW)).toBe(0);
  });
});

describe("scheduleReview", () => {
  it("resets repetitions and increases lapses on 'again'", () => {
    const reviewed = scheduleReview(fresh(), "good", NOW);
    expect(reviewed.repetitions).toBe(1);

    const failed = scheduleReview(reviewed, "again", NOW + DAY_MS);
    expect(failed.repetitions).toBe(0);
    expect(failed.lapses).toBe(reviewed.lapses + 1);
    expect(failed.intervalDays).toBe(1);
    expect(failed.ease).toBeCloseTo(reviewed.ease - 0.2);
    expect(failed.dueAt).toBe(NOW + DAY_MS + DAY_MS);
    expect(failed.lastReviewedAt).toBe(NOW + DAY_MS);
  });

  it("increases both the interval and the ease on 'easy'", () => {
    const original = fresh();
    const easier = scheduleReview(original, "easy", NOW);

    expect(easier.intervalDays).toBeGreaterThan(1);
    expect(easier.intervalDays).toBe(SRS_INTERVAL_DAYS[2]);
    expect(easier.ease).toBeGreaterThan(original.ease);
    expect(easier.ease).toBeCloseTo(2.65);
    expect(easier.repetitions).toBe(original.repetitions + 1);

    const graduated = [0, 1, 2].reduce(
      (record) => scheduleReview(record, "good", NOW),
      original,
    );
    expect(graduated.intervalDays).toBe(SRS_INTERVAL_DAYS[3]);
    const veryEasy = scheduleReview(graduated, "easy", NOW);
    expect(veryEasy.intervalDays).toBeGreaterThan(graduated.intervalDays);
    expect(veryEasy.ease).toBeGreaterThan(graduated.ease);
  });

  it("walks the fixed SRS_INTERVAL_DAYS steps on 'good' before multiplying", () => {
    let record = fresh();
    const walked: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      record = scheduleReview(record, "good", NOW + i * DAY_MS);
      walked.push(record.intervalDays);
    }

    expect(walked).toEqual([...SRS_INTERVAL_DAYS.slice(1)]);
    expect(record.ease).toBe(2.5);

    const pastSteps = scheduleReview(record, "good", NOW + 3 * DAY_MS);
    expect(pastSteps.intervalDays).toBe(Math.round(SRS_INTERVAL_DAYS[3] * record.ease));
    expect(pastSteps.intervalDays).toBeGreaterThan(SRS_INTERVAL_DAYS[3]);
  });

  it("distinguishes grades at the same starting point", () => {
    const original = fresh();
    const hard = scheduleReview(original, "hard", NOW);
    const good = scheduleReview(original, "good", NOW);
    const easy = scheduleReview(original, "easy", NOW);

    expect(hard.intervalDays).toBe(SRS_INTERVAL_DAYS[1]);
    expect(good.intervalDays).toBe(SRS_INTERVAL_DAYS[1]);
    expect(easy.intervalDays).toBe(SRS_INTERVAL_DAYS[2]);

    expect(hard.ease).toBeCloseTo(2.35);
    expect(good.ease).toBe(original.ease);
    expect(easy.ease).toBeCloseTo(2.65);
    expect(hard.lapses).toBe(0);
    expect(good.lapses).toBe(0);
    expect(easy.lapses).toBe(0);
  });

  it("advances one step on 'hard' and multiplies once past the final step", () => {
    let record = fresh();
    for (let i = 0; i < 3; i += 1) {
      record = scheduleReview(record, "good", NOW + i * DAY_MS);
    }
    expect(record.intervalDays).toBe(SRS_INTERVAL_DAYS[3]);

    const hard = scheduleReview(record, "hard", NOW + 3 * DAY_MS);
    expect(hard.intervalDays).toBe(Math.max(1, Math.round(SRS_INTERVAL_DAYS[3] * 1.2)));
    expect(hard.ease).toBeCloseTo(2.35);
  });

  it("resets an already-graduated record back to a one-day interval on 'again'", () => {
    let record = fresh();
    for (let i = 0; i < 3; i += 1) {
      record = scheduleReview(record, "good", NOW + i * DAY_MS);
    }
    expect(record.intervalDays).toBeGreaterThan(1);

    const failed = scheduleReview(record, "again", NOW + 3 * DAY_MS);
    expect(failed.intervalDays).toBe(1);
    expect(failed.repetitions).toBe(0);
    expect(failed.lapses).toBe(record.lapses + 1);
  });

  it("clamps ease at the lower bound after repeated lapses", () => {
    let record = fresh();
    for (let i = 0; i < 20; i += 1) {
      record = scheduleReview(record, "again", NOW + i * DAY_MS);
    }

    expect(record.ease).toBe(1.3);
    expect(record.lapses).toBe(20);
    expect(record.repetitions).toBe(0);
    expect(record.intervalDays).toBe(1);
  });

  it("clamps ease at the upper bound after repeated easy reviews", () => {
    let record = fresh();
    for (let i = 0; i < 20; i += 1) {
      record = scheduleReview(record, "easy", NOW + i * DAY_MS);
    }

    expect(record.ease).toBe(3);
    expect(record.intervalDays).toBeGreaterThan(1);
    expect(record.lapses).toBe(0);
  });

  it("never produces an interval shorter than one day", () => {
    const grades: SrsGrade[] = ["again", "hard", "good", "easy"];
    for (const grade of grades) {
      const next = scheduleReview(fresh(), grade, NOW);
      expect(next.intervalDays).toBeGreaterThanOrEqual(1);
    }
  });

  it("does not mutate the original record for any grade", () => {
    const original = fresh();
    const snapshot = { ...original };

    for (const grade of ["again", "hard", "good", "easy"] as const) {
      const next = scheduleReview(original, grade, NOW + DAY_MS);
      expect(next).not.toBe(original);
      expect(original).toEqual(snapshot);
    }
  });
});

describe("isDue", () => {
  it("compares the due timestamp against an explicit now", () => {
    const record = scheduleReview(fresh(), "good", NOW);
    const dueAt = record.dueAt;

    expect(isDue(record, dueAt - 1)).toBe(false);
    expect(isDue(record, dueAt)).toBe(true);
    expect(isDue(record, dueAt + DAY_MS)).toBe(true);
  });
});

describe("daysUntilDue", () => {
  it("clamps past and present due dates to zero", () => {
    const past = scheduleReview(fresh(), "good", NOW);
    expect(daysUntilDue(past, past.dueAt + DAY_MS)).toBe(0);
    expect(daysUntilDue(past, past.dueAt)).toBe(0);
  });

  it("rounds a future due date up to whole days", () => {
    const record = { ...fresh(), dueAt: NOW + 2.5 * DAY_MS };
    expect(daysUntilDue(record, NOW)).toBe(3);
    expect(daysUntilDue(record, NOW + DAY_MS)).toBe(2);
  });
});

describe("masteryPercent", () => {
  it("stays within 0..100 for new, practiced and lapse-heavy records", () => {
    const newRecord = fresh();
    expect(masteryPercent(newRecord)).toBeGreaterThanOrEqual(0);
    expect(masteryPercent(newRecord)).toBeLessThanOrEqual(100);

    let practiced = newRecord;
    for (let i = 0; i < 30; i += 1) {
      practiced = scheduleReview(practiced, "good", NOW + i * DAY_MS);
      expect(masteryPercent(practiced)).toBeGreaterThanOrEqual(0);
      expect(masteryPercent(practiced)).toBeLessThanOrEqual(100);
    }
    expect(masteryPercent(practiced)).toBe(100);

    let lapsed = newRecord;
    for (let i = 0; i < 20; i += 1) {
      lapsed = scheduleReview(lapsed, "again", NOW + i * DAY_MS);
      expect(masteryPercent(lapsed)).toBeGreaterThanOrEqual(0);
      expect(masteryPercent(lapsed)).toBeLessThanOrEqual(100);
    }
    expect(masteryPercent(lapsed)).toBe(0);
  });
});

describe("dueRecords", () => {
  it("returns only due records sorted by dueAt, earliest first", () => {
    const records: Record<string, SrsRecord> = {
      future: createSrsRecord("future", DOMAIN, "article-1", NOW + DAY_MS),
      late: createSrsRecord("late", DOMAIN, "article-1", NOW - 2 * DAY_MS),
      now: createSrsRecord("now", DOMAIN, "article-1", NOW),
      earliest: createSrsRecord("earliest", DOMAIN, "article-1", NOW - 5 * DAY_MS),
    };

    const due = dueRecords(records, NOW);

    expect(due.map((record) => record.concept)).toEqual(["earliest", "late", "now"]);
    expect(due.map((record) => record.dueAt)).toEqual([
      NOW - 5 * DAY_MS,
      NOW - 2 * DAY_MS,
      NOW,
    ]);
    expect(due).toHaveLength(3);
    expect(records.future.dueAt).toBe(NOW + DAY_MS);
  });

  it("returns an empty array when nothing is due", () => {
    const records: Record<string, SrsRecord> = {
      future: createSrsRecord("future", DOMAIN, "article-1", NOW + DAY_MS),
    };
    expect(dueRecords(records, NOW)).toEqual([]);
  });
});
