import { afterEach, describe, expect, it, vi } from "vitest";
import { migrateLegacyLearnerState } from "@/learning/platform/storage";
import { importBackup, runLocalStorageMigrations, wipeLocalData } from "../db";
import { rowsToCopy } from "./browserDatabase";
import {
  MIGRATION_TOMBSTONE_KEY,
  markLocalStorageDeleted,
  parseMigrationTombstones,
  readMigrationTombstones,
  writeMigrationTombstones,
} from "./registry";
import { BACKUP_FORMAT, SYSCRAFT_TABLE_NAMES, type SysCraftBackup, type SysCraftTableName } from "./schema";

vi.mock("./browserDatabase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./browserDatabase")>();
  return {
    ...actual,
    getSysCraftDatabase: vi.fn(),
    migrateLegacyDatabases: vi.fn(async () => 0),
    deleteOwnedDatabases: vi.fn(async () => ({ deleted: [], failed: [], skipped: [] })),
  };
});

class MemoryStorage implements Storage {
  readonly values = new Map<string, string>();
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
    this.values.delete(name);
  }
  setItem(name: string, value: string): void {
    this.values.set(name, value);
  }
}

function rowKey(row: object): string {
  const r = row as Record<string, unknown>;
  return String(r.id ?? r.cardId ?? r.labId);
}

function fakeDatabase(rows: Record<string, object[]>) {
  const entries = SYSCRAFT_TABLE_NAMES.map((name) => {
    const data = new Map((rows[name] ?? []).map((row) => [rowKey(row), row]));
    return [
      name,
      {
        rows: data,
        toArray: vi.fn(async () => Array.from(data.values())),
        bulkPut: vi.fn(async () => undefined),
        clear: vi.fn(async () => {
          data.clear();
        }),
      },
    ] as const;
  });
  const tables = Object.fromEntries(entries) as Record<
    SysCraftTableName,
    (typeof entries)[number][1]
  >;
  return {
    ...tables,
    table: vi.fn((name: SysCraftTableName) => tables[name]),
    tables,
    transaction: vi.fn(async (_mode: string, _names: readonly string[], op: () => Promise<unknown>) => op()),
  };
}

function validBackup(localStorage: Record<string, string> = {}): SysCraftBackup {
  const timestamp = "2026-01-01T00:00:00.000Z";
  return {
    format: BACKUP_FORMAT,
    exportedAt: timestamp,
    indexedDb: {
      blueprints: [],
      customResources: [],
      fsrsCards: [],
      labProgress: [],
      simRecordings: [],
    },
    localStorage,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("migration tombstone registry", () => {
  it("merges records and rejects malformed content", () => {
    const storage = new MemoryStorage();
    expect(writeMigrationTombstones(storage, { localStorageKeys: ["syscraft.a"] })).toBe(true);
    expect(writeMigrationTombstones(storage, { databaseKeys: { blueprints: ["bp_1"] } })).toBe(true);
    const record = readMigrationTombstones(storage);
    expect(record.localStorageKeys).toEqual(["syscraft.a"]);
    expect(record.databaseKeys.blueprints).toEqual(["bp_1"]);

    storage.setItem(MIGRATION_TOMBSTONE_KEY, "{broken");
    expect(readMigrationTombstones(storage)).toEqual({
      version: 1,
      localStorageKeys: [],
      databaseKeys: {},
      databaseNames: [],
    });
    expect(parseMigrationTombstones(null).version).toBe(1);
  });

  it("stops the db.ts rebrand migration from recreating a deleted key", async () => {
    const storage = new MemoryStorage();
    vi.stubGlobal("window", { localStorage: storage, addEventListener: vi.fn(), removeEventListener: vi.fn() });
    storage.setItem("syscanvas.practice.settings", '{"dailyCap":30,"catchUpMode":true}');
    markLocalStorageDeleted(storage, ["syscraft.practice.settings"]);

    expect(await runLocalStorageMigrations()).toBe(0);
    expect(storage.getItem("syscraft.practice.settings")).toBeNull();
    expect(storage.getItem("syscanvas.practice.settings")).toBeNull();
  });

  it("stops the learner-platform rebrand migration from recreating a deleted key", () => {
    const storage = new MemoryStorage();
    vi.stubGlobal("window", { localStorage: storage, addEventListener: vi.fn(), removeEventListener: vi.fn() });
    storage.setItem("syscanvas.start.steps", '["step-1"]');
    markLocalStorageDeleted(storage, ["syscraft.start.steps"]);

    migrateLegacyLearnerState();

    expect(storage.getItem("syscraft.start.steps")).toBeNull();
    expect(storage.getItem("syscanvas.start.steps")).toBeNull();
  });

  it("preserves first-migration behavior but excludes tombstoned Dexie rows", () => {
    const row = { id: "bp_1", name: "Old", updatedAt: "2025-01-01T00:00:00.000Z", payload: "{}" };
    expect(rowsToCopy("blueprints", [], [row])).toEqual([row]);
    expect(rowsToCopy("blueprints", [], [row], new Set(["bp_1"]))).toEqual([]);
  });

  it("records row and key tombstones on wipe and replace", async () => {
    const storage = new MemoryStorage();
    const database = fakeDatabase({
      blueprints: [{ id: "bp_deleted", name: "Draft", updatedAt: "2025-01-01T00:00:00.000Z", payload: "{}" }],
    });
    vi.stubGlobal("window", { localStorage: storage, addEventListener: vi.fn(), removeEventListener: vi.fn() });
    vi.stubGlobal("indexedDB", {});
    const { getSysCraftDatabase } = await import("./browserDatabase");
    vi.mocked(getSysCraftDatabase).mockReset();
    vi.mocked(getSysCraftDatabase).mockReturnValue(database as never);

    storage.setItem("syscraft.start.banner", "hidden");
    expect(await wipeLocalData()).toBe(true);

    const afterWipe = readMigrationTombstones(storage);
    expect(afterWipe.localStorageKeys).toContain("syscraft.start.banner");
    expect(afterWipe.databaseKeys.blueprints).toContain("bp_deleted");

    storage.setItem("syscraft.canvas.prefs", "{}");
    expect((await importBackup(JSON.stringify(validBackup()), { mode: "replace" })).ok).toBe(true);
    expect(readMigrationTombstones(storage).localStorageKeys).toContain("syscraft.canvas.prefs");
  });
});
