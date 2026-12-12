import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { discardPendingCanvasWrite } from "../canvasPersistence";
import {
  deleteAllLocalData,
  importBackup,
  runLocalStorageMigrations,
  wipeLocalData,
} from "../db";
import {
  BACKUP_FORMAT,
  BRIDGE_TOKEN_STORAGE_KEY,
  BYOK_STORAGE_KEY,
  SYSCRAFT_TABLE_NAMES,
  type SysCraftBackup,
  type SysCraftTableName,
} from "./schema";
import { WEBLLM_CACHE_NAMES } from "./registry";

vi.mock("./browserDatabase", () => ({
  getSysCraftDatabase: vi.fn(),
  migrateLegacyDatabases: vi.fn(async () => 0),
  deleteLegacyDatabases: vi.fn(async () => ({ deleted: [], failed: [], skipped: [] })),
  deleteOwnedDatabases: vi.fn(async () => ({
    deleted: ["syscraft_db_v1"],
    failed: [],
    skipped: ["syscanvas", "systemcanvas", "syscanvas_db_v1", "systemcanvas_db_v1"],
  })),
}));

class MemoryStorage implements Storage {
  readonly values = new Map<string, string>();
  failOnKey: string | null = null;
  failOnRemove: string | null = null;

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
    if (name === this.failOnRemove) throw new Error("storage locked");
    this.values.delete(name);
  }
  setItem(name: string, value: string): void {
    if (name === this.failOnKey) throw new Error("quota exceeded");
    this.values.set(name, value);
  }
}

function fakeRowKey(row: object): string {
  const record = row as Record<string, unknown>;
  return String(record.id ?? record.cardId ?? record.labId);
}

function createFakeTable(initial: readonly object[] = []) {
  const rows = new Map(initial.map((row) => [fakeRowKey(row), row]));
  return {
    rows,
    toArray: vi.fn(async () => Array.from(rows.values())),
    bulkPut: vi.fn(async (incoming: readonly object[]) => {
      for (const row of incoming) rows.set(fakeRowKey(row), row);
    }),
    clear: vi.fn(async () => {
      rows.clear();
    }),
  };
}

function createFakeDatabase() {
  const tables = Object.fromEntries(
    SYSCRAFT_TABLE_NAMES.map((name) => [name, createFakeTable()] as const),
  ) as Record<SysCraftTableName, ReturnType<typeof createFakeTable>>;
  return {
    ...tables,
    table: vi.fn((name: SysCraftTableName) => tables[name]),
    tables,
    transaction: vi.fn(
      async (_mode: string, _names: readonly string[], operation: () => Promise<unknown>) => {
        const snapshots = new Map(
          SYSCRAFT_TABLE_NAMES.map((name) => [name, new Map(tables[name].rows)] as const),
        );
        try {
          return await operation();
        } catch (error) {
          for (const name of SYSCRAFT_TABLE_NAMES) {
            tables[name].rows.clear();
            for (const [key, row] of snapshots.get(name) ?? []) tables[name].rows.set(key, row);
          }
          throw error;
        }
      },
    ),
  };
}

function validBackup(localStorage: Record<string, string> = {}): SysCraftBackup {
  const timestamp = "2026-01-01T00:00:00.000Z";
  return {
    format: BACKUP_FORMAT,
    exportedAt: timestamp,
    indexedDb: {
      blueprints: [{ id: "bp_1", name: "Checkout", updatedAt: timestamp, payload: "{}" }],
      customResources: [],
      fsrsCards: [],
      labProgress: [],
      simRecordings: [],
    },
    localStorage,
  };
}

describe("explicit merge versus replace restore", () => {
  let storage: MemoryStorage;
  let database: ReturnType<typeof createFakeDatabase>;

  beforeEach(async () => {
    storage = new MemoryStorage();
    vi.stubGlobal("window", { localStorage: storage, addEventListener: vi.fn(), removeEventListener: vi.fn() });
    vi.stubGlobal("indexedDB", {});
    database = createFakeDatabase();
    const { getSysCraftDatabase } = await import("./browserDatabase");
    vi.mocked(getSysCraftDatabase).mockReset();
    vi.mocked(getSysCraftDatabase).mockReturnValue(database as never);
  });

  afterEach(() => {
    discardPendingCanvasWrite();
    vi.unstubAllGlobals();
  });

  it("merge keeps existing records that are absent from the backup", async () => {
    const oldRow = { id: "bp_old", name: "Old", updatedAt: "2025-01-01T00:00:00.000Z", payload: "{}" };
    database.tables.blueprints.rows.set(oldRow.id, oldRow);
    storage.setItem("syscraft.practice.settings", '{"dailyCap":20,"catchUpMode":false}');

    const result = await importBackup(JSON.stringify(validBackup({ "syscraft.start.banner": "hidden" })));

    expect(result).toEqual({ ok: true, rows: 1, keys: 1 });
    expect(Array.from(database.tables.blueprints.rows.keys())).toEqual(["bp_old", "bp_1"]);
    expect(storage.getItem("syscraft.practice.settings")).toBe('{"dailyCap":20,"catchUpMode":false}');
  });

  it("replace restores exactly the file and preserves credentials and unrelated data", async () => {
    const oldRow = { id: "bp_old", name: "Old", updatedAt: "2025-01-01T00:00:00.000Z", payload: "{}" };
    database.tables.blueprints.rows.set(oldRow.id, oldRow);
    storage.setItem("syscraft.a", "old-a");
    storage.setItem("syscanvas.completedLessons.v1", '["legacy"]');
    storage.setItem(BYOK_STORAGE_KEY, "my-provider-key");
    storage.setItem(BRIDGE_TOKEN_STORAGE_KEY, "secret-token");
    storage.setItem("other.app", "unrelated");

    const backup = validBackup({ "syscraft.railWidth": "240" });
    const result = await importBackup(JSON.stringify(backup), { mode: "replace" });

    expect(result.ok).toBe(true);
    expect(result.mode).toBe("replace");
    expect(result.removedRows).toBe(1);
    expect(result.removedKeys).toBe(2);
    expect(Array.from(database.tables.blueprints.rows.keys())).toEqual(["bp_1"]);
    expect(storage.getItem("syscraft.a")).toBeNull();
    expect(storage.getItem("syscanvas.completedLessons.v1")).toBeNull();
    expect(storage.getItem("syscraft.railWidth")).toBe("240");
    expect(storage.getItem(BYOK_STORAGE_KEY)).toBe("my-provider-key");
    expect(storage.getItem(BRIDGE_TOKEN_STORAGE_KEY)).toBe("secret-token");
    expect(storage.getItem("other.app")).toBe("unrelated");
  });

  it("replace rolls back both stores when a localStorage write fails", async () => {
    const oldRow = { id: "bp_old", name: "Old", updatedAt: "2025-01-01T00:00:00.000Z", payload: "{}" };
    database.tables.blueprints.rows.set(oldRow.id, oldRow);
    const settingsKey = "syscraft.practice.settings";
    storage.setItem(settingsKey, '{"dailyCap":10,"catchUpMode":false}');
    storage.failOnKey = "syscraft.railWidth";

    const result = await importBackup(
      JSON.stringify(validBackup({ "syscraft.railWidth": "240" })),
      { mode: "replace" },
    );

    expect(result.ok).toBe(false);
    expect(result.error).toContain("prior data was restored");
    expect(result.mode).toBe("replace");
    expect(Array.from(database.tables.blueprints.rows.keys())).toEqual(["bp_old"]);
    expect(storage.getItem(settingsKey)).toBe('{"dailyCap":10,"catchUpMode":false}');
  });

  it("replace reports an incomplete localStorage rollback honestly", async () => {
    const settingsKey = "syscraft.practice.settings";
    storage.setItem(settingsKey, '{"dailyCap":10,"catchUpMode":false}');
    storage.failOnKey = "syscraft.railWidth";
    storage.failOnRemove = settingsKey;

    const result = await importBackup(
      JSON.stringify(validBackup({ "syscraft.railWidth": "240" })),
      { mode: "replace" },
    );

    expect(result.ok).toBe(false);
    expect(result.error).toContain("rollback was incomplete");
  });

  it("rejects malformed prediction records before touching a store", async () => {
    storage.setItem("syscraft.predictions", '{"existing":true}');
    const backup = validBackup({
      "syscraft.predictions": JSON.stringify({
        "topic:caching:q1": {
          key: "topic:caching:q1",
          surfaceId: "topic:caching",
          questionId: "q1",
          chosen: "b",
          correct: "a",
          committedAt: "tomorrow",
        },
      }),
      "syscraft.canvas.prefs": "{}",
    });

    const result = await importBackup(JSON.stringify(backup), { mode: "replace" });

    expect(result.ok).toBe(false);
    expect(result.error).toContain("prediction record set");
    expect(storage.getItem("syscraft.predictions")).toBe('{"existing":true}');
    expect(storage.getItem("syscraft.canvas.prefs")).toBeNull();
    expect(database.transaction).not.toHaveBeenCalled();
  });

  it("rejects malformed incident records before touching a store", async () => {
    const backup = validBackup({
      "syscraft.incidentScores": JSON.stringify([{ scenarioId: "zone-outage", score: 999 }]),
    });

    const result = await importBackup(JSON.stringify(backup));

    expect(result.ok).toBe(false);
    expect(result.error).toContain("incident score list");
    expect(database.transaction).not.toHaveBeenCalled();
  });
});

describe("legacy migration and wipe safety", () => {
  let storage: MemoryStorage;

  beforeEach(async () => {
    storage = new MemoryStorage();
    vi.stubGlobal("window", { localStorage: storage, addEventListener: vi.fn(), removeEventListener: vi.fn() });
    vi.stubGlobal("indexedDB", {});
    const { getSysCraftDatabase } = await import("./browserDatabase");
    vi.mocked(getSysCraftDatabase).mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("never overwrites a newer current key with legacy progress", async () => {
    storage.setItem("syscanvas.completedLessons.v1", '["legacy"]');
    storage.setItem("syscraft.completedLessons.v1", '["current"]');

    expect(await runLocalStorageMigrations()).toBe(0);
    expect(storage.getItem("syscraft.completedLessons.v1")).toBe('["current"]');
  });

  it("copies valid legacy keys and rejects malformed legacy values", async () => {
    storage.setItem("syscanvas.predictions", "{broken");
    storage.setItem("syscanvas.practice.settings", '{"dailyCap":30,"catchUpMode":true}');

    expect(await runLocalStorageMigrations()).toBe(1);
    expect(storage.getItem("syscraft.predictions")).toBeNull();
    expect(storage.getItem("syscraft.practice.settings")).toBe('{"dailyCap":30,"catchUpMode":true}');
  });

  it("rolls back legacy keys too when a wipe transaction fails", async () => {
    const database = createFakeDatabase();
    const { getSysCraftDatabase } = await import("./browserDatabase");
    vi.mocked(getSysCraftDatabase).mockReset();
    vi.mocked(getSysCraftDatabase).mockReturnValue(database as never);
    storage.setItem("syscanvas.completedLessons.v1", '["legacy"]');
    storage.setItem("syscraft.practice.settings", "{}");
    database.tables.simRecordings.clear.mockRejectedValueOnce(new Error("Database failure"));

    expect(await wipeLocalData()).toBe(false);
    expect(storage.getItem("syscanvas.completedLessons.v1")).toBe('["legacy"]');
    expect(storage.getItem("syscraft.practice.settings")).toBe("{}");
  });

  it("reports AI cache deletion failures instead of claiming a clean wipe", async () => {
    vi.stubGlobal("caches", {
      keys: vi.fn(async () => [...WEBLLM_CACHE_NAMES]),
      delete: vi.fn(async (name: string) => {
        if (name === "webllm/model") throw new Error("model cache busy");
        return true;
      }),
    });
    vi.stubGlobal("navigator", {
      storage: { getDirectory: vi.fn(async () => ({ removeEntry: vi.fn(async () => undefined) })) },
    });

    const report = await deleteAllLocalData({ includeAiCaches: true });

    expect(report.ok).toBe(false);
    expect(report.errors.join(" ")).toContain("model cache busy");
    expect(report.aiCaches?.deleted).toHaveLength(WEBLLM_CACHE_NAMES.length - 1);
    expect(report.opfs?.deleted).toBe(true);
  });

  it("preserves WebLLM caches when delete-all does not request them", async () => {
    const remove = vi.fn(async () => true);
    vi.stubGlobal("caches", { keys: vi.fn(async () => [...WEBLLM_CACHE_NAMES]), delete: remove });

    const report = await deleteAllLocalData({ includeAiCaches: false });

    expect(report.aiCaches).toBeNull();
    expect(report.opfs).toBeNull();
    expect(remove).not.toHaveBeenCalled();
  });
});
