import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyLearnerState, LEARNER_STORAGE_KEY } from "@/learning/platform/types";
import {
  BYOK_STORAGE_KEY,
  BRIDGE_ENABLED_STORAGE_KEY,
  BRIDGE_TOKEN_STORAGE_KEY,
  SYSCRAFT_CANVAS_STORAGE_KEY,
} from "./schema";
import {
  deleteWebLlmCaches,
  deleteWebLlmOpfs,
  isBackupableStorageKey,
  isCanvasStorageKey,
  isLegacyStorageKey,
  isSysCraftShellCache,
  isWebLlmCache,
  LEGACY_DATABASE_NAMES,
  listOwnedStorageKeys,
  OWNED_DATABASE_NAMES,
  OWNED_SESSION_KEYS,
  removeStorageKeys,
  storageValueError,
  validateStorageValue,
  WEBLLM_CACHE_NAMES,
} from "./registry";

class MemoryStorage implements Storage {
  readonly values = new Map<string, string>();
  failOnKey: string | null = null;

  get length(): number {
    return this.values.size;
  }
  clear(): void {
    this.values.clear();
  }
  getItem(name: string): string | null {
    return this.values.get(name) ?? null;
  }
  key(index: number): string | null {
    return Array.from(this.values.keys())[index] ?? null;
  }
  removeItem(name: string): void {
    if (name === this.failOnKey) throw new Error("storage disabled");
    this.values.delete(name);
  }
  setItem(name: string, value: string): void {
    if (name === this.failOnKey) throw new Error("quota exceeded");
    this.values.set(name, value);
  }
}

const validPrediction = {
  key: "topic:caching-strategies:q1",
  surfaceId: "topic:caching-strategies",
  questionId: "q1",
  chosen: "b",
  correct: "a",
  committedAt: 1_700_000_000_000,
};

const validIncident = {
  scenarioId: "zone-outage",
  score: 82,
  mttrSeconds: 120,
  peakErrorRate: 0.2,
  peakP99Ms: 900,
  budgetSpentUsd: 4,
  won: true,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("per-key semantic validators", () => {
  it("accepts structurally valid records for each known key", () => {
    expect(validateStorageValue("syscraft.predictions", JSON.stringify({ [validPrediction.key]: validPrediction }))).toBe(true);
    expect(validateStorageValue("syscraft.incidentScores", JSON.stringify([validIncident]))).toBe(true);
    expect(validateStorageValue("syscraft.canvas.prefs", JSON.stringify({ animations: false }))).toBe(true);
    expect(validateStorageValue("syscraft.play.scores", JSON.stringify({}))).toBe(true);
    expect(validateStorageValue("syscraft.practice.settings", JSON.stringify({ dailyCap: 20, catchUpMode: false }))).toBe(true);
    expect(validateStorageValue(LEARNER_STORAGE_KEY, JSON.stringify(emptyLearnerState()))).toBe(true);
    expect(validateStorageValue("syscraft.future.preference", "opaque-string")).toBe(false);
  });

  it("rejects malformed prediction records before any mutation", () => {
    const malformed = JSON.stringify({ [validPrediction.key]: { ...validPrediction, committedAt: "yesterday" } });
    expect(validateStorageValue("syscraft.predictions", malformed)).toBe(false);
    expect(storageValueError("syscraft.predictions", malformed)).toContain("prediction record set");

    const mismatchedMapKey = JSON.stringify({ "other-key": validPrediction });
    expect(validateStorageValue("syscraft.predictions", mismatchedMapKey)).toBe(false);
    expect(storageValueError("syscraft.predictions", "{broken")).toContain("not valid JSON");
  });

  it("rejects malformed incident records before any mutation", () => {
    const malformed = JSON.stringify([{ ...validIncident, score: 140 }]);
    expect(validateStorageValue("syscraft.incidentScores", malformed)).toBe(false);
    expect(storageValueError("syscraft.incidentScores", malformed)).toContain("incident score list");
    expect(validateStorageValue("syscraft.incidentScores", JSON.stringify({ ...validIncident }))).toBe(false);
  });

  it("rejects malformed non-learner preference and canvas values", () => {
    expect(validateStorageValue("syscraft.canvas.prefs", JSON.stringify({ animations: "yes" }))).toBe(false);
    expect(storageValueError("syscraft.canvas.prefs", "{bad")).toContain("not valid JSON");
    expect(validateStorageValue("syscraft.practice.settings", JSON.stringify({ dailyCap: "many" }))).toBe(false);
    expect(validateStorageValue("syscraft.start.banner", "nagged")).toBe(false);
    expect(validateStorageValue("syscraft.railWidth", "not-a-number")).toBe(false);
    expect(validateStorageValue("syscraft.room.config", JSON.stringify({ code: "BAD", name: "x", joinedAt: "now" }))).toBe(false);

    const canvas = JSON.stringify({
      state: { nodes: [], edges: [], sceneName: "Test", version: 1 },
      version: 1,
    });
    expect(validateStorageValue(SYSCRAFT_CANVAS_STORAGE_KEY, canvas)).toBe(true);
    expect(validateStorageValue("syscraft-canvas-v1:lab:demo", "{broken")).toBe(false);
    expect(storageValueError(SYSCRAFT_CANVAS_STORAGE_KEY, "{}")).toContain("canvas autosave");
  });

  it("keeps learner error messages actionable", () => {
    expect(storageValueError(LEARNER_STORAGE_KEY, "{broken")).toContain("learner JSON");
    expect(storageValueError(LEARNER_STORAGE_KEY, JSON.stringify({ version: 9 }))).toContain("valid learner state");
  });
});

describe("owned-key registry", () => {
  it("separates credentials, legacy keys, and canvas keys", () => {
    expect(isBackupableStorageKey(BYOK_STORAGE_KEY)).toBe(false);
    expect(isBackupableStorageKey(BRIDGE_ENABLED_STORAGE_KEY)).toBe(false);
    expect(isBackupableStorageKey(BRIDGE_TOKEN_STORAGE_KEY)).toBe(false);
    expect(isBackupableStorageKey("syscraft.practice.settings")).toBe(true);

    expect(isLegacyStorageKey("syscanvas.completedLessons.v1")).toBe(true);
    expect(isLegacyStorageKey("systemcanvas.canvas.prefs")).toBe(true);
    expect(isLegacyStorageKey("syscanvas_state")).toBe(true);
    expect(isLegacyStorageKey("syscraft.learner.v1")).toBe(false);

    expect(isCanvasStorageKey(SYSCRAFT_CANVAS_STORAGE_KEY)).toBe(true);
    expect(isCanvasStorageKey("syscraft-canvas-v1:lab:x")).toBe(true);
  });

  it("lists every database generation and session hand-off", () => {
    expect(OWNED_DATABASE_NAMES).toContain("syscraft_db_v1");
    for (const name of LEGACY_DATABASE_NAMES) expect(OWNED_DATABASE_NAMES).toContain(name);
    expect(OWNED_SESSION_KEYS).toContain("syscraft:resetCanvas");
    expect(OWNED_SESSION_KEYS).toContain("syscraft:pendingBlueprint");
  });

  it("enumerates and deletes only owned keys, reporting failures", () => {
    const storage = new MemoryStorage();
    storage.setItem("syscraft.predictions", "{}");
    storage.setItem("syscanvas.completedLessons.v1", "[]");
    storage.setItem("syscraft.byok", "secret");
    storage.setItem("other.app", "keep");

    const listed = listOwnedStorageKeys(storage);
    expect(listed.localStorage).toEqual(["syscraft.predictions"]);
    expect(listed.legacyLocalStorage).toEqual(["syscanvas.completedLessons.v1"]);
    expect(listed.secrets).toEqual(["syscraft.byok"]);

    storage.failOnKey = "syscraft.predictions";
    const deletion = removeStorageKeys(storage, [...listed.localStorage, ...listed.legacyLocalStorage]);
    expect(deletion.deleted).toEqual(["syscanvas.completedLessons.v1"]);
    expect(deletion.failed).toEqual([{ key: "syscraft.predictions", error: "storage disabled" }]);
    expect(storage.getItem("other.app")).toBe("keep");
  });
});

describe("cache ownership", () => {
  it("distinguishes shell caches from WebLLM caches", () => {
    expect(isSysCraftShellCache("syscraft-shell-v1")).toBe(true);
    expect(isSysCraftShellCache("syscraft-shell-staging")).toBe(true);
    for (const name of WEBLLM_CACHE_NAMES) {
      expect(isWebLlmCache(name)).toBe(true);
      expect(isSysCraftShellCache(name)).toBe(false);
    }
    expect(isWebLlmCache("syscraft-shell-v1")).toBe(false);
  });

  it("deletes WebLLM caches and reports individual failures honestly", async () => {
    const store = new Map<string, number>(WEBLLM_CACHE_NAMES.map((name) => [name, 1]));
    store.set("syscraft-shell-v1", 1);
    vi.stubGlobal("caches", {
      keys: vi.fn(async () => [...store.keys()]),
      delete: vi.fn(async (name: string) => {
        if (name === "webllm/wasm") throw new Error("cache locked");
        return store.delete(name);
      }),
    });

    const report = await deleteWebLlmCaches();

    expect(report.deleted).toEqual(["webllm/model", "webllm/config", "tvmjs-cos-hash-meta"]);
    expect(report.failed).toEqual([{ name: "webllm/wasm", error: "cache locked" }]);
    expect(store.has("syscraft-shell-v1")).toBe(true);
  });

  it("removes WebLLM OPFS root only when exposed", async () => {
    const removeEntry = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", {
      storage: { getDirectory: vi.fn(async () => ({ removeEntry })) },
    });

    await expect(deleteWebLlmOpfs()).resolves.toEqual({ deleted: true, skipped: false });
    expect(removeEntry).toHaveBeenCalledWith("tvmjs-opfs-store", { recursive: true });

    vi.stubGlobal("navigator", { storage: {} });
    await expect(deleteWebLlmOpfs()).resolves.toEqual({ deleted: false, skipped: true });
  });
});
