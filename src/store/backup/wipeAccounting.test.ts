import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteAllLocalData, wipeLocalData } from "../db";
import { SYSCRAFT_TABLE_NAMES, type SysCraftTableName } from "./schema";

interface OwnedDatabaseReport {
  deleted: string[];
  failed: Array<{ name: string; error: string }>;
  skipped: string[];
}

const { deleteOwnedDatabases } = vi.hoisted(() => ({
  deleteOwnedDatabases: vi.fn<() => Promise<OwnedDatabaseReport>>(async () => ({
    deleted: ["syscraft_db_v1", "syscanvas"],
    failed: [],
    skipped: ["systemcanvas", "syscanvas_db_v1", "systemcanvas_db_v1"],
  })),
}));

vi.mock("./browserDatabase", () => ({
  getSysCraftDatabase: vi.fn(),
  migrateLegacyDatabases: vi.fn(async () => ({ copied: 0, failedDatabases: [], failedTables: [] })),
  deleteOwnedDatabases: () => deleteOwnedDatabases(),
}));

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

function fakeDatabase() {
  const tables = Object.fromEntries(
    SYSCRAFT_TABLE_NAMES.map((name) => [
      name,
      {
        cleared: 0,
        toArray: vi.fn(async () => []),
        bulkPut: vi.fn(async () => undefined),
        clear: vi.fn(async function clear(this: { cleared: number }) {
          this.cleared += 1;
        }),
      },
    ]),
  ) as Record<SysCraftTableName, { cleared: number; toArray: ReturnType<typeof vi.fn>; bulkPut: ReturnType<typeof vi.fn>; clear: ReturnType<typeof vi.fn> }>;
  return {
    ...tables,
    table: vi.fn((name: SysCraftTableName) => tables[name]),
    transaction: vi.fn(async (_mode: string, _names: readonly string[], op: () => Promise<unknown>) => op()),
  };
}

describe("accurate delete-all accounting", () => {
  let storage: MemoryStorage;

  beforeEach(async () => {
    storage = new MemoryStorage();
    vi.stubGlobal("window", { localStorage: storage, addEventListener: vi.fn(), removeEventListener: vi.fn() });
    vi.stubGlobal("indexedDB", {});
    storage.setItem("syscraft.practice.settings", "{}");
    storage.setItem("syscanvas.legacy", "[]");
    const { getSysCraftDatabase } = await import("./browserDatabase");
    const database = fakeDatabase();
    vi.mocked(getSysCraftDatabase).mockReset();
    vi.mocked(getSysCraftDatabase).mockReturnValue(database as never);
    deleteOwnedDatabases.mockReset();
    deleteOwnedDatabases.mockResolvedValue({
      deleted: ["syscraft_db_v1", "syscanvas"],
      failed: [],
      skipped: ["systemcanvas", "syscanvas_db_v1", "systemcanvas_db_v1"],
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("runs the database deletion plan once and counts actual table clears", async () => {
    const report = await deleteAllLocalData({ includeAiCaches: false });

    expect(deleteOwnedDatabases).toHaveBeenCalledTimes(1);
    expect(report.databaseTablesCleared).toBe(SYSCRAFT_TABLE_NAMES.length);
    expect(report.databases?.deleted).toEqual(["syscraft_db_v1", "syscanvas"]);
    expect(report.localStorageDeleted).toContain("syscraft.practice.settings");
    expect(report.legacyStorageDeleted).toContain("syscanvas.legacy");
    expect(report.errors).toEqual([]);
    expect(report.ok).toBe(true);
  });

  it("never claims tables cleared when IndexedDB is unavailable", async () => {
    vi.stubGlobal("indexedDB", undefined);

    const report = await deleteAllLocalData({ includeAiCaches: false });

    expect(report.databaseTablesCleared).toBe(0);
    expect(report.databases).toBeNull();
    expect(deleteOwnedDatabases).not.toHaveBeenCalled();
    expect(report.ok).toBe(false);
    expect(report.errors.join(" ")).toContain("IndexedDB unavailable");
  });

  it("reports database failures instead of hiding them", async () => {
    deleteOwnedDatabases.mockResolvedValueOnce({
      deleted: ["syscraft_db_v1"],
      failed: [{ name: "syscanvas", error: "delete blocked" }],
      skipped: [],
    });

    const report = await deleteAllLocalData({ includeAiCaches: false });

    expect(report.ok).toBe(false);
    expect(report.errors.join(" ")).toContain("delete blocked");
    expect(report.databases?.deleted).toEqual(["syscraft_db_v1"]);
  });

  it("the simple wipe facade also deletes databases exactly once", async () => {
    expect(await wipeLocalData()).toBe(true);
    expect(deleteOwnedDatabases).toHaveBeenCalledTimes(1);
  });
});
