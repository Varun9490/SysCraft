import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  exists: new Set<string>(["syscanvas", "syscraft_db_v1"]),
  legacyRows: new Map<string, unknown[]>(),
  currentRows: new Map<string, unknown[]>(),
  failTable: false,
  failExistsOnce: false,
  existsCalls: 0,
  deleteCalls: [] as string[],
}));

vi.mock("dexie", () => {
  class FakeDexie {
    static exists = vi.fn(async (name: string) => {
      state.existsCalls += 1;
      if (state.failExistsOnce) {
        state.failExistsOnce = false;
        throw Object.assign(new Error("transient abort"), { name: "AbortError" });
      }
      return state.exists.has(name);
    });
    static delete = vi.fn(async (name: string) => {
      state.deleteCalls.push(name);
      state.exists.delete(name);
      return true;
    });
    private name: string;
    constructor(name: string) {
      this.name = name;
    }
    version(): this {
      return this;
    }
    stores(): this {
      return this;
    }
    table(name: string) {
      return {
        toArray: async () =>
          this.name === "syscraft_db_v1"
            ? (state.currentRows.get(name) ?? [])
            : (state.legacyRows.get(name) ?? []),
        bulkPut: async (rows: unknown[]) => {
          if (state.failTable) throw new Error("table locked");
          state.currentRows.set(name, [...(state.currentRows.get(name) ?? []), ...rows]);
        },
      };
    }
    close(): void {
      /* no-op */
    }
  }
  return { default: FakeDexie };
});

import {
  deleteOwnedDatabases,
  migrateLegacyDatabasesDetailed,
  resetLegacyMigrationState,
} from "./browserDatabase";

const row = { id: "bp_1", name: "Legacy", updatedAt: "2025-01-01T00:00:00.000Z", payload: "{}" };

beforeEach(() => {
  resetLegacyMigrationState();
  state.exists = new Set(["syscanvas", "syscraft_db_v1"]);
  state.legacyRows = new Map([["blueprints", [row]]]);
  state.currentRows = new Map();
  state.failTable = false;
  state.failExistsOnce = false;
  state.existsCalls = 0;
  state.deleteCalls = [];
  vi.stubGlobal("indexedDB", {});
});

describe("retryable legacy migration", () => {
  it("preserves failed table details and retries on the next boot", async () => {
    state.failTable = true;
    const first = await migrateLegacyDatabasesDetailed();
    expect(first.copied).toBe(0);
    expect(first.failedTables).toEqual([
      { database: "syscanvas", table: "blueprints", error: "Error: table locked" },
    ]);
    expect(first.failedDatabases).toEqual([]);

    state.failTable = false;
    const second = await migrateLegacyDatabasesDetailed();
    expect(second.copied).toBe(1);
    expect(second.failedTables).toEqual([]);
    expect(state.currentRows.get("blueprints")).toEqual([row]);
  });

  it("retries transient IndexedDB failures with a bounded attempt count", async () => {
    state.failExistsOnce = true;
    const report = await migrateLegacyDatabasesDetailed();
    expect(report.copied).toBe(1);
    expect(state.existsCalls).toBeGreaterThanOrEqual(2);
  });

  it("deletes the current database and every legacy database exactly once", async () => {
    const report = await deleteOwnedDatabases();

    expect(report.deleted.sort()).toEqual(["syscanvas", "syscraft_db_v1"]);
    expect(new Set(state.deleteCalls).size).toBe(state.deleteCalls.length);
    expect(report.failed).toEqual([]);
  });

  it("returns honest skipped entries when IndexedDB is unavailable", async () => {
    vi.stubGlobal("indexedDB", undefined);
    const report = await deleteOwnedDatabases();

    expect(report.deleted).toEqual([]);
    expect(report.skipped).toContain("syscraft_db_v1");
    expect(report.skipped).toContain("syscanvas");
    expect(state.deleteCalls).toEqual([]);
  });
});
