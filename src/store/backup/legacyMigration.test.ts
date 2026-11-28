import { describe, expect, it, vi } from "vitest";
import {
  isLegacyRowNewer,
  isTransientStorageError,
  legacyRowKey,
  rowsToCopy,
  withStorageRetry,
} from "./browserDatabase";

function blueprint(id: string, updatedAt: string) {
  return { id, name: id, updatedAt, payload: "{}" };
}

function card(cardId: string, reps: number) {
  return {
    cardId,
    moduleId: "foundations",
    due: "2030-01-01T00:00:00.000Z",
    stability: 1 + reps,
    difficulty: 5,
    elapsedDays: reps,
    scheduledDays: 1,
    reps,
    lapses: 0,
    state: "review",
    lastReview: "2026-01-01T00:00:00.000Z",
  };
}

describe("conflict-safe legacy Dexie migration", () => {
  it("uses each table's primary key", () => {
    expect(legacyRowKey("blueprints", blueprint("a", "2026-01-01T00:00:00.000Z"))).toBe("a");
    expect(legacyRowKey("fsrsCards", card("c1", 1))).toBe("c1");
    expect(legacyRowKey("labProgress", { labId: "lab-1" })).toBe("lab-1");
    expect(legacyRowKey("blueprints", {})).toBeNull();
  });

  it("does not overwrite newer current rows", () => {
    const newerCurrent = blueprint("a", "2026-06-01T00:00:00.000Z");
    const olderLegacy = blueprint("a", "2025-06-01T00:00:00.000Z");
    expect(isLegacyRowNewer("blueprints", olderLegacy, newerCurrent)).toBe(false);
    expect(rowsToCopy("blueprints", [newerCurrent], [olderLegacy])).toEqual([]);
  });

  it("copies missing rows and strictly newer legacy rows", () => {
    const current = blueprint("a", "2026-01-01T00:00:00.000Z");
    const newerLegacy = blueprint("a", "2026-06-01T00:00:00.000Z");
    const missingLegacy = blueprint("b", "2025-06-01T00:00:00.000Z");
    expect(isLegacyRowNewer("blueprints", newerLegacy, current)).toBe(true);

    const copied = rowsToCopy("blueprints", [current], [olderDuplicate(current), newerLegacy, missingLegacy]);
    expect(copied).toEqual([newerLegacy, missingLegacy]);
  });

  it("never overwrites existing FSRS review state", () => {
    const currentCard = card("c1", 8);
    const staleCard = card("c1", 2);
    const freshCard = card("c2", 3);
    expect(isLegacyRowNewer("fsrsCards", freshCard, currentCard)).toBe(false);
    expect(rowsToCopy("fsrsCards", [currentCard], [staleCard, freshCard])).toEqual([freshCard]);
  });

  it("compares recording start timestamps rather than insertion order", () => {
    const current = { id: "r1", name: "old", startedAt: "2026-01-02T00:00:00.000Z", tickCount: 1, payload: "{}" };
    const legacy = { ...current, name: "new", startedAt: "2026-01-03T00:00:00.000Z" };
    expect(rowsToCopy("simRecordings", [current], [legacy])).toEqual([legacy]);
  });

  it("ignores equal timestamps and invalid rows", () => {
    const row = blueprint("a", "2026-01-01T00:00:00.000Z");
    expect(rowsToCopy("blueprints", [row], [row])).toEqual([]);
    expect(rowsToCopy("blueprints", [], [{ name: "no id" }, null])).toEqual([]);
  });
});

function olderDuplicate(row: { id: string; updatedAt: string }) {
  return { ...row, updatedAt: "2020-01-01T00:00:00.000Z" };
}

describe("transient failure retry", () => {
  it("recognises transient IndexedDB errors but not permanent ones", () => {
    expect(isTransientStorageError(Object.assign(new Error("aborted"), { name: "AbortError" }))).toBe(true);
    expect(isTransientStorageError(Object.assign(new Error("busy"), { name: "QuotaExceededError" }))).toBe(true);
    expect(isTransientStorageError(new Error("permanent"))).toBe(false);
    expect(isTransientStorageError(null)).toBe(false);
  });

  it("retries transient failures and returns the successful value", async () => {
    const operation = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error("aborted"), { name: "AbortError" }))
      .mockResolvedValueOnce("copied");

    await expect(withStorageRetry(operation)).resolves.toBe("copied");
    expect(operation).toHaveBeenCalledTimes(2);
  });

  it("does not retry permanent failures", async () => {
    const operation = vi.fn().mockRejectedValue(new Error("schema mismatch"));

    await expect(withStorageRetry(operation)).rejects.toThrow("schema mismatch");
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it("stops after the bounded attempt count", async () => {
    const transient = Object.assign(new Error("aborted"), { name: "AbortError" });
    const operation = vi.fn().mockRejectedValue(transient);

    await expect(withStorageRetry(operation, 2)).rejects.toThrow("aborted");
    expect(operation).toHaveBeenCalledTimes(2);
  });
});
