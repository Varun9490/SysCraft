import Dexie, { type Table } from "dexie";
import {
  isDatabaseTombstoned,
  LEGACY_DATABASE_NAMES,
  OWNED_DATABASE_NAMES,
  readMigrationTombstones,
  type MigrationTombstones,
} from "./registry";
import {
  SYSCRAFT_DB_NAME,
  type BlueprintRecord,
  type CustomResourceRecord,
  type FsrsCardRecord,
  type LabProgressRecord,
  type SimRecordingRecord,
  type SysCraftTableName,
} from "./schema";

/**
 * Browser-only Dexie module. `db.ts` reaches this file through a dynamic
 * import so static prerender and Node tests never evaluate Dexie.
 */
class SysCraftDatabase extends Dexie {
  blueprints!: Table<BlueprintRecord, string>;
  customResources!: Table<CustomResourceRecord, string>;
  fsrsCards!: Table<FsrsCardRecord, string>;
  labProgress!: Table<LabProgressRecord, string>;
  simRecordings!: Table<SimRecordingRecord, string>;

  constructor() {
    super(SYSCRAFT_DB_NAME);
    // Keep the v1 schema intact: existing databases must open without an upgrade.
    this.version(1).stores({
      blueprints: "id, updatedAt",
      customResources: "id, category, updatedAt",
      fsrsCards: "cardId, moduleId, due",
      labProgress: "labId, updatedAt",
      simRecordings: "id, startedAt",
    });
  }
}

let databaseInstance: SysCraftDatabase | null = null;

export function getSysCraftDatabase(): SysCraftDatabase {
  if (typeof indexedDB === "undefined") {
    throw new Error("IndexedDB is only available in a browser.");
  }
  databaseInstance ??= new SysCraftDatabase();
  return databaseInstance;
}

/* -------------------------------------------------------------------------- */
/* Conflict-safe legacy row merge (pure, unit-tested)                         */
/* -------------------------------------------------------------------------- */

interface LegacyTablePair {
  name: SysCraftTableName;
  key: string;
}

const LEGACY_TABLES: readonly LegacyTablePair[] = [
  { name: "blueprints", key: "id" },
  { name: "customResources", key: "id" },
  { name: "fsrsCards", key: "cardId" },
  { name: "labProgress", key: "labId" },
  { name: "simRecordings", key: "id" },
];

const TABLE_STORES: Record<SysCraftTableName, string> = {
  blueprints: "id, updatedAt",
  customResources: "id, category, updatedAt",
  fsrsCards: "cardId, moduleId, due",
  labProgress: "labId, updatedAt",
  simRecordings: "id, startedAt",
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function legacyRowKey(table: SysCraftTableName, row: unknown): string | null {
  if (!isObject(row)) return null;
  const pair = LEGACY_TABLES.find((candidate) => candidate.name === table);
  const value = pair ? row[pair.key] : undefined;
  return typeof value === "string" && value.length > 0 ? value : null;
}

function recency(table: SysCraftTableName, row: unknown): number {
  if (!isObject(row)) return Number.NEGATIVE_INFINITY;
  const field = table === "simRecordings" ? "startedAt" : "updatedAt";
  const value = row[field];
  if (typeof value !== "string") return Number.NEGATIVE_INFINITY;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY;
}

/**
 * Only accept a legacy row when it is strictly newer than the current row.
 * FSRS cards have no trustworthy `updatedAt` (their `due` is in the future),
 * so existing review state is never overwritten — missing rows are still
 * recovered. This prevents an old beta bundle from rolling progress back.
 */
export function isLegacyRowNewer(table: SysCraftTableName, candidate: unknown, current: unknown): boolean {
  if (table === "fsrsCards") return false;
  const candidateTime = recency(table, candidate);
  const currentTime = recency(table, current);
  return candidateTime !== Number.NEGATIVE_INFINITY && candidateTime > currentTime;
}

/**
 * Rows that may safely be bulkPut into the current database. Keys in
 * `tombstonedKeys` were deliberately deleted and are never recovered, even
 * when the current copy is missing.
 */
export function rowsToCopy(
  table: SysCraftTableName,
  currentRows: readonly unknown[],
  legacyRows: readonly unknown[],
  tombstonedKeys: ReadonlySet<string> = new Set(),
): unknown[] {
  const current = new Map<string, unknown>();
  for (const row of currentRows) {
    const key = legacyRowKey(table, row);
    if (key !== null) current.set(key, row);
  }

  const candidates = new Map<string, unknown>();
  for (const row of legacyRows) {
    const key = legacyRowKey(table, row);
    if (key === null || tombstonedKeys.has(key)) continue;
    const previous = candidates.get(key);
    if (previous === undefined || recency(table, row) >= recency(table, previous)) {
      candidates.set(key, row);
    }
  }

  const out: unknown[] = [];
  for (const [key, row] of candidates) {
    const existing = current.get(key);
    if (existing === undefined || isLegacyRowNewer(table, row, existing)) out.push(row);
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/* Transient failure retry                                                    */
/* -------------------------------------------------------------------------- */

const TRANSIENT_ERROR_NAMES = new Set([
  "AbortError",
  "TransactionInactiveError",
  "InvalidStateError",
  "QuotaExceededError",
  "NetworkError",
  "UnknownError",
  "VersionError",
]);

export function isTransientStorageError(error: unknown): boolean {
  if (!isObject(error)) return false;
  return typeof error.name === "string" && TRANSIENT_ERROR_NAMES.has(error.name);
}

/** Retry transient IndexedDB aborts with a small bounded backoff. */
export async function withStorageRetry<T>(operation: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (!isTransientStorageError(error) || attempt === attempts - 1) throw error;
      await new Promise<void>((resolve) => setTimeout(resolve, 40 * (attempt + 1)));
    }
  }
  throw lastError;
}

/* -------------------------------------------------------------------------- */
/* Legacy migration                                                           */
/* -------------------------------------------------------------------------- */

export interface MigrationFailure {
  database: string;
  table?: string;
  error: string;
}

export interface LegacyMigrationReport {
  copied: number;
  failedDatabases: MigrationFailure[];
  failedTables: MigrationFailure[];
}

function emptyMigrationReport(): LegacyMigrationReport {
  return { copied: 0, failedDatabases: [], failedTables: [] };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

interface CopyResult {
  copied: number;
  failures: MigrationFailure[];
}

async function copyLegacyDatabase(
  name: string,
  tombstones: MigrationTombstones,
): Promise<CopyResult> {
  const result: CopyResult = { copied: 0, failures: [] };
  if (isDatabaseTombstoned(name)) return result;
  const exists = await withStorageRetry(() => Dexie.exists(name));
  if (!exists) return result;

  const legacy = new Dexie(name);
  legacy.version(1).stores(TABLE_STORES);

  try {
    const database = getSysCraftDatabase();
    for (const table of LEGACY_TABLES) {
      try {
        const [legacyRows, currentRows] = await withStorageRetry(() =>
          Promise.all([
            legacy.table(table.name).toArray(),
            database.table(table.name).toArray(),
          ]),
        );
        const blocked = new Set(tombstones.databaseKeys[table.name] ?? []);
        const incoming = rowsToCopy(table.name, currentRows, legacyRows, blocked);
        if (incoming.length === 0) continue;
        await withStorageRetry(() => database.table(table.name).bulkPut(incoming as never[]));
        result.copied += incoming.length;
      } catch (error) {
        // Preserve the failure instead of silently skipping the table; a later
        // boot can retry it because the one-shot report is not marked settled.
        result.failures.push({ database: name, table: table.name, error: errorMessage(error) });
      }
    }
    return result;
  } finally {
    legacy.close();
  }
}

let migrationPromise: Promise<LegacyMigrationReport> | null = null;

async function runLegacyMigration(): Promise<LegacyMigrationReport> {
  const report = emptyMigrationReport();
  const tombstones = readMigrationTombstones();
  for (const name of LEGACY_DATABASE_NAMES) {
    try {
      const result = await copyLegacyDatabase(name, tombstones);
      report.copied += result.copied;
      report.failedTables.push(...result.failures);
    } catch (error) {
      report.failedDatabases.push({ database: name, error: errorMessage(error) });
    }
  }
  return report;
}

/**
 * Detailed migration result. A fully successful run is memoised; a run with
 * any failed table/database clears the memo so the next boot retries it.
 */
export function migrateLegacyDatabasesDetailed(): Promise<LegacyMigrationReport> {
  if (typeof indexedDB === "undefined") return Promise.resolve(emptyMigrationReport());
  if (!migrationPromise) {
    migrationPromise = runLegacyMigration()
      .then((report) => {
        if (report.failedDatabases.length > 0 || report.failedTables.length > 0) {
          // Leave one-shot state unset so a later boot can retry boundedly.
          migrationPromise = null;
        }
        return report;
      })
      .catch((error: unknown) => {
        const report = emptyMigrationReport();
        report.failedDatabases.push({ database: "*", error: errorMessage(error) });
        migrationPromise = null;
        return report;
      });
  }
  return migrationPromise;
}

/** Force a retry on the next migration call (used after a failed boot). */
export function resetLegacyMigrationState(): void {
  migrationPromise = null;
}

/** One-shot, best-effort migration from pre-rebrand databases. */
export function migrateLegacyDatabases(): Promise<number> {
  return migrateLegacyDatabasesDetailed().then((report) => report.copied);
}

export interface DatabaseDeletionReport {
  deleted: string[];
  failed: Array<{ name: string; error: string }>;
  skipped: string[];
}

/**
 * Delete every owned database — current `syscraft_db_v1` and all legacy
 * generations — in one explicit plan, so wiped data cannot be recreated.
 */
export async function deleteOwnedDatabases(): Promise<DatabaseDeletionReport> {
  const report: DatabaseDeletionReport = { deleted: [], failed: [], skipped: [] };
  if (typeof indexedDB === "undefined") {
    report.skipped.push(...OWNED_DATABASE_NAMES);
    return report;
  }
  resetLegacyMigrationState();
  for (const name of OWNED_DATABASE_NAMES) {
    try {
      if (!(await withStorageRetry(() => Dexie.exists(name)))) {
        report.skipped.push(name);
        continue;
      }
      await withStorageRetry(() => Dexie.delete(name));
      report.deleted.push(name);
    } catch (error) {
      report.failed.push({ name, error: errorMessage(error) });
    }
  }
  return report;
}

/** Backward-compatible alias for callers that only expected legacy databases. */
export function deleteLegacyDatabases(): Promise<DatabaseDeletionReport> {
  return deleteOwnedDatabases();
}

/** Owned database names, exported so deletion UI and tests share one list. */
export function ownedDatabaseNames(): readonly string[] {
  return OWNED_DATABASE_NAMES;
}
