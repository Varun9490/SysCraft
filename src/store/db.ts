import {
  discardPendingCanvasWrite,
  flushPendingCanvasWrite,
} from "./canvasPersistence";
import {
  BACKUP_FORMAT,
  emptyIndexedDbTables,
  isSysCraftBackupStorageKey,
  SYSCRAFT_TABLE_NAMES,
  type BlueprintRecord,
  type CustomResourceRecord,
  type FsrsCardRecord,
  type LabProgressRecord,
  type SysCraftBackup,
} from "./backup/schema";
import { validateBackupJson } from "./backup/validation";
import {
  databaseRowKey,
  deleteWebLlmCaches,
  deleteWebLlmOpfs,
  isLocalStorageTombstoned,
  LEGACY_STORAGE_PREFIXES,
  listOwnedStorageKeys,
  markDatabaseRowsDeleted,
  markDatabasesDeleted,
  markLocalStorageDeleted,
  MIGRATION_TOMBSTONE_KEY,
  OWNED_SESSION_KEYS,
  removeStorageKeys,
  validateStorageValue,
  type CacheDeletionReport,
  type KeyDeletionReport,
  type OpfsDeletionReport,
} from "./backup/registry";
import type { DatabaseDeletionReport } from "./backup/browserDatabase";

export { BACKUP_FORMAT, MAX_BACKUP_BYTES, SYSCRAFT_DB_NAME } from "./backup/schema";
export type {
  BlueprintRecord,
  CustomResourceRecord,
  FsrsCardRecord,
  LabProgressRecord,
  SimRecordingRecord,
  SysCraftBackup,
} from "./backup/schema";

/**
 * IndexedDB persistence via a lazy browser-only Dexie module (SysCraft
 * local-first contract). Importing this facade is safe in Node and during
 * static prerender; no database is constructed until a browser helper runs.
 *
 * Database name is `syscraft_db_v1`. On first boot, `migrateLegacyDatabases()`
 * copies any tables from the pre-rebrand `syscanvas` database so learners who
 * built designs on the beta never lose data.
 */

type BrowserDatabase = NonNullable<Awaited<ReturnType<typeof loadBrowserDatabase>>>;

async function loadBrowserDatabase() {
  if (!isIndexedDbAvailable()) return null;
  const { getSysCraftDatabase } = await import("./backup/browserDatabase");
  return getSysCraftDatabase();
}

let legacyMigrationRan = false;

/** Retry short-lived storage failures during migration (never loops forever). */
async function retryStorage<T>(operation: () => T, attempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return operation();
    } catch (error) {
      lastError = error;
      if (attempt === attempts - 1) throw error;
      await new Promise<void>((resolve) => setTimeout(resolve, 20 * (attempt + 1)));
    }
  }
  throw lastError;
}

/**
 * One-shot migration from pre-rebrand Dexie databases. Copies only rows that
 * are missing or strictly older than the current copy, never deletes legacy
 * data here (an older cached bundle may still need it), and reports failures
 * instead of hiding them.
 */
export async function migrateLegacyDatabases(): Promise<number> {
  if (!isIndexedDbAvailable() || legacyMigrationRan) return 0;
  try {
    const { migrateLegacyDatabasesDetailed: migrateBrowserDatabase } = await import("./backup/browserDatabase");
    const report = await migrateBrowserDatabase();
    // LocalStorage migration is independent of Dexie: legacy preference keys
    // must move even when the legacy database was empty or unreadable.
    await runLocalStorageMigrations();
    // Only settle the one-shot flag when every table/database succeeded;
    // failures stay retryable on the next boot.
    const failures =
      (Array.isArray(report.failedDatabases) ? report.failedDatabases.length : 0) +
      (Array.isArray(report.failedTables) ? report.failedTables.length : 0);
    if (failures === 0) legacyMigrationRan = true;
    return report.copied;
  } catch {
    legacyMigrationRan = false;
    return 0;
  }
}

/**
 * Copies legacy localStorage keys (`syscanvas.*`, `systemcanvas*`) onto the
 * `syscraft.*` namespace. A legacy value is only migrated when no current key
 * exists and the value is semantically valid for its target key, so a deleted
 * current preference cannot be resurrected by malformed legacy data.
 */
export async function runLocalStorageMigrations(): Promise<number> {
  if (typeof window === "undefined") return 0;
  let migrated = 0;
  try {
    const storage = window.localStorage;
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key) keys.push(key);
    }
    for (const key of keys) {
      const prefix = LEGACY_STORAGE_PREFIXES.find((candidate) => key.startsWith(candidate));
      if (!prefix) continue;
      const suffix = key.slice(prefix.length);
      const nextKey = `syscraft.${suffix}`;
      // A tombstone records deliberate deletion of the current key. Never
      // infer "never migrated" from absence, and retire the stale legacy key.
      if (isLocalStorageTombstoned(nextKey, storage)) {
        await retryStorage(() => storage.removeItem(key));
        continue;
      }
      const value = await retryStorage(() => storage.getItem(key));
      if (value === null) continue;
      if (!validateStorageValue(nextKey, value)) continue;
      const current = await retryStorage(() => storage.getItem(nextKey));
      if (current !== null) continue;
      await retryStorage(() => storage.setItem(nextKey, value));
      migrated += 1;
    }
  } catch {
    /* private mode or storage disabled — nothing to migrate */
  }
  return migrated;
}

/** Boot hook: run both migrations once, before stores hydrate. */
export async function runStartupMigrations(): Promise<void> {
  await runLocalStorageMigrations();
  await migrateLegacyDatabases();
}

export function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== "undefined";
}

function safeId(prefix: string): string {
  const rand = Math.floor(Math.random() * 0xffffffff)
    .toString(16)
    .padStart(8, "0");
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export async function saveBlueprint(name: string, payload: string): Promise<BlueprintRecord | null> {
  try {
    const database = await loadBrowserDatabase();
    if (!database) return null;
    const record: BlueprintRecord = {
      id: safeId("bp"),
      name,
      updatedAt: new Date().toISOString(),
      payload,
    };
    await database.blueprints.put(record);
    return record;
  } catch {
    return null;
  }
}

export async function listBlueprints(): Promise<BlueprintRecord[]> {
  try {
    const database = await loadBrowserDatabase();
    if (!database) return [];
    return await database.blueprints.orderBy("updatedAt").reverse().toArray();
  } catch {
    return [];
  }
}

export async function loadBlueprint(id: string): Promise<BlueprintRecord | null> {
  try {
    const database = await loadBrowserDatabase();
    if (!database) return null;
    return (await database.blueprints.get(id)) ?? null;
  } catch {
    return null;
  }
}

export async function deleteBlueprint(id: string): Promise<boolean> {
  try {
    const database = await loadBrowserDatabase();
    if (!database) return false;
    await database.blueprints.delete(id);
    // Record the deletion before returning so a later boot cannot recover the
    // same row from a legacy database.
    try {
      markDatabaseRowsDeleted(typeof window === "undefined" ? null : window.localStorage, "blueprints", [id]);
    } catch {
      /* tombstone is best-effort; the row itself is already gone */
    }
    return true;
  } catch {
    return false;
  }
}

export async function saveCustomResource(
  record: Omit<CustomResourceRecord, "updatedAt">,
): Promise<boolean> {
  try {
    const database = await loadBrowserDatabase();
    if (!database) return false;
    await database.customResources.put({ ...record, updatedAt: new Date().toISOString() });
    return true;
  } catch {
    return false;
  }
}

export async function listCustomResources(): Promise<CustomResourceRecord[]> {
  try {
    const database = await loadBrowserDatabase();
    if (!database) return [];
    return await database.customResources.orderBy("updatedAt").reverse().toArray();
  } catch {
    return [];
  }
}

export async function putFsrsCards(cards: FsrsCardRecord[]): Promise<boolean> {
  try {
    const database = await loadBrowserDatabase();
    if (!database || cards.length === 0) return false;
    await database.fsrsCards.bulkPut(cards);
    return true;
  } catch {
    return false;
  }
}

export async function loadFsrsCards(): Promise<FsrsCardRecord[]> {
  try {
    const database = await loadBrowserDatabase();
    if (!database) return [];
    return await database.fsrsCards.toArray();
  } catch {
    return [];
  }
}

export async function putLabProgress(progress: LabProgressRecord): Promise<boolean> {
  try {
    const database = await loadBrowserDatabase();
    if (!database) return false;
    await database.labProgress.put(progress);
    return true;
  } catch {
    return false;
  }
}

export async function loadLabProgress(): Promise<LabProgressRecord[]> {
  try {
    const database = await loadBrowserDatabase();
    if (!database) return [];
    return await database.labProgress.toArray();
  } catch {
    return [];
  }
}

export async function saveSimRecording(name: string, payload: string, tickCount: number): Promise<boolean> {
  try {
    const database = await loadBrowserDatabase();
    if (!database) return false;
    await database.simRecordings.put({
      id: safeId("rec"),
      name,
      startedAt: new Date().toISOString(),
      tickCount,
      payload,
    });
    return true;
  } catch {
    return false;
  }
}

/* ------------------------- backup export / import ------------------------- */

/** Merge keeps records absent from the file; replace restores it exactly. */
export type RestoreMode = "merge" | "replace";

export interface ImportOptions {
  mode?: RestoreMode;
}

export interface ImportResult {
  ok: boolean;
  error?: string;
  rows: number;
  keys: number;
  mode?: RestoreMode;
  removedRows?: number;
  removedKeys?: number;
  warnings?: string[];
}

function emptyBackup(): SysCraftBackup {
  return {
    format: BACKUP_FORMAT,
    exportedAt: new Date().toISOString(),
    indexedDb: emptyIndexedDbTables(),
    localStorage: {},
  };
}

/**
 * Snapshot every SysCraft-owned byte: all five IndexedDB tables plus
 * session-independent `syscraft.*` and canvas autosave keys. BYOK credentials
 * are deliberately excluded from normal backups.
 */
export async function exportBackup(): Promise<SysCraftBackup> {
  // Include trailing canvas edits rather than exporting the previous debounce.
  flushPendingCanvasWrite();
  const backup = emptyBackup();
  const database = await loadBrowserDatabase();
  if (database) {
    backup.indexedDb = await database.transaction("r", [...SYSCRAFT_TABLE_NAMES], async () => {
      const [blueprints, customResources, fsrsCards, labProgress, simRecordings] = await Promise.all([
        database.blueprints.toArray(),
        database.customResources.toArray(),
        database.fsrsCards.toArray(),
        database.labProgress.toArray(),
        database.simRecordings.toArray(),
      ]);
      return { blueprints, customResources, fsrsCards, labProgress, simRecordings };
    });
  }

  if (typeof window !== "undefined") {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key || !isSysCraftBackupStorageKey(key)) continue;
      const value = window.localStorage.getItem(key);
      if (value !== null) backup.localStorage[key] = value;
    }
  }
  return backup;
}

function snapshotLocalStorage(storage: Storage, keys: Iterable<string>): Map<string, string | null> {
  const previous = new Map<string, string | null>();
  for (const key of keys) previous.set(key, storage.getItem(key));
  return previous;
}

function restoreLocalStorage(storage: Storage, previous: Map<string, string | null>): boolean {
  let restored = true;
  // Remove new values first so quota pressure does not block restoring old ones.
  for (const key of previous.keys()) {
    try {
      storage.removeItem(key);
    } catch {
      restored = false;
    }
  }
  for (const [key, value] of previous) {
    if (value === null) continue;
    try {
      storage.setItem(key, value);
    } catch {
      restored = false;
    }
  }
  return restored;
}

function writeLocalStorage(storage: Storage, entries: Record<string, string>): void {
  for (const [key, value] of Object.entries(entries)) storage.setItem(key, value);
}

function failedImport(error: string, mode: RestoreMode): ImportResult {
  return mode === "replace"
    ? { ok: false, error, rows: 0, keys: 0, mode }
    : { ok: false, error, rows: 0, keys: 0 };
}

/**
 * Validate and stage the entire v1 backup before mutation. IndexedDB tables
 * commit in one transaction; localStorage is snapshotted and rolled back if
 * either store fails, so a rejected import leaves the prior state intact.
 *
 * `merge` is the historical behaviour (rows are put by key, unknown current
 * rows survive). `replace` first clears every owned table and every owned
 * localStorage key that is not in the file, then restores exactly the file.
 * Credentials are never part of either mode.
 */
export async function importBackup(json: string, options: ImportOptions = {}): Promise<ImportResult> {
  const mode: RestoreMode = options.mode === "replace" ? "replace" : "merge";
  const validated = validateBackupJson(json);
  if (!validated.ok) return failedImport(validated.error, mode);

  let database: BrowserDatabase | null;
  try {
    database = (await loadBrowserDatabase()) ?? null;
  } catch {
    return failedImport("IndexedDB is unavailable; no backup data was changed.", mode);
  }

  let storage: Storage | null = null;
  try {
    storage = typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return failedImport("Local storage is unavailable; no backup data was changed.", mode);
  }

  const entries = Object.entries(validated.backup.localStorage);
  const backupKeys = new Set(entries.map(([key]) => key));
  const doomed =
    mode === "replace" && storage
      ? (() => {
          const owned = listOwnedStorageKeys(storage);
          // Legacy keys are not backed up; removing them stops a later boot
          // from migrating deleted progress back into the current namespace.
          // The tombstone control record is never part of the restore payload.
          return [...owned.localStorage, ...owned.legacyLocalStorage].filter(
            (key) => key !== MIGRATION_TOMBSTONE_KEY && !backupKeys.has(key),
          );
        })()
      : [];

  let previous: Map<string, string | null> | null = null;
  let storageTouched = false;
  let removedRows = 0;
  const removedRowKeys: Partial<Record<(typeof SYSCRAFT_TABLE_NAMES)[number], string[]>> = {};
  try {
    if (storage) previous = snapshotLocalStorage(storage, [...backupKeys, ...doomed]);
    // A queued canvas autosave must not overwrite the restored canvas later.
    discardPendingCanvasWrite();

    if (database) {
      await database.transaction("rw", [...SYSCRAFT_TABLE_NAMES], async () => {
        if (mode === "replace") {
          for (const tableName of SYSCRAFT_TABLE_NAMES) {
            const rows = await database.table(tableName).toArray();
            removedRows += rows.length;
            removedRowKeys[tableName] = rows
              .map((row) => databaseRowKey(tableName, row))
              .filter((key): key is string => key !== null);
            await database.table(tableName).clear();
          }
        }
        if (storage) {
          storageTouched = true;
          if (mode === "replace") {
            for (const key of doomed) storage.removeItem(key);
          }
          writeLocalStorage(storage, validated.backup.localStorage);
        }
        for (const tableName of SYSCRAFT_TABLE_NAMES) {
          await database.table(tableName).bulkPut(validated.backup.indexedDb[tableName]);
        }
      });
    } else if (storage) {
      storageTouched = true;
      if (mode === "replace") {
        for (const key of doomed) storage.removeItem(key);
      }
      writeLocalStorage(storage, validated.backup.localStorage);
    }

    if (mode === "replace") {
      // Tombstones are written only after a successful commit; a rolled-back
      // replace must leave legacy recovery available for the restored data.
      markLocalStorageDeleted(storage, doomed);
      for (const tableName of SYSCRAFT_TABLE_NAMES) {
        markDatabaseRowsDeleted(storage, tableName, removedRowKeys[tableName] ?? []);
      }
    }

    const result: ImportResult = {
      ok: true,
      rows: database ? validated.rows : 0,
      keys: storage ? validated.keys : 0,
    };
    if (mode === "replace") {
      result.mode = mode;
      result.removedRows = removedRows;
      result.removedKeys = doomed.length;
    }
    return result;
  } catch {
    const restored = !storageTouched || !storage || !previous || restoreLocalStorage(storage, previous);
    return failedImport(
      restored
        ? "Could not commit the backup atomically; prior data was restored."
        : "Could not commit the backup; IndexedDB rolled back, but localStorage rollback was incomplete.",
      mode,
    );
  }
}

/** One database-deletion plan covering the current DB and every legacy DB. */
async function deleteOwnedDatabasesOnce(): Promise<DatabaseDeletionReport | null> {
  try {
    const module = await import("./backup/browserDatabase");
    const operation = module.deleteOwnedDatabases ?? module.deleteLegacyDatabases;
    if (typeof operation !== "function") return null;
    return await operation();
  } catch {
    return null;
  }
}

interface CoreWipeResult {
  ok: boolean;
  indexedDbAvailable: boolean;
  localStorageDeleted: string[];
  legacyStorageDeleted: string[];
  secretsDeleted: string[];
  sessionStorageDeleted: string[];
  storageFailures: string[];
  sessionFailures: string[];
  databaseFailures: string[];
  databaseTablesCleared: number;
  databases: DatabaseDeletionReport | null;
  tombstonedKeys: number;
}

/**
 * Actual wipe work, shared by the boolean facade and the detailed report.
 * Database deletion happens here exactly once and includes the current DB.
 */
async function performLocalWipe(): Promise<CoreWipeResult> {
  const result: CoreWipeResult = {
    ok: false,
    indexedDbAvailable: isIndexedDbAvailable(),
    localStorageDeleted: [],
    legacyStorageDeleted: [],
    secretsDeleted: [],
    sessionStorageDeleted: [],
    storageFailures: [],
    sessionFailures: [],
    databaseFailures: [],
    databaseTablesCleared: 0,
    databases: null,
    tombstonedKeys: 0,
  };

  let database: BrowserDatabase | null = null;
  try {
    database = (await loadBrowserDatabase()) ?? null;
  } catch (error) {
    result.databaseFailures.push(`IndexedDB could not be opened: ${error instanceof Error ? error.message : String(error)}`);
  }

  let storage: Storage | null = null;
  try {
    storage = typeof window === "undefined" ? null : window.localStorage;
  } catch {
    result.storageFailures.push("Local storage is unavailable.");
  }

  const owned = listOwnedStorageKeys(storage);
  // The tombstone control record is deliberately preserved across a wipe.
  const currentKeys = owned.localStorage.filter((key) => key !== MIGRATION_TOMBSTONE_KEY);
  const doomed = [...currentKeys, ...owned.legacyLocalStorage, ...owned.secrets];
  const rowKeys: Partial<Record<(typeof SYSCRAFT_TABLE_NAMES)[number], string[]>> = {};
  if (database) {
    for (const tableName of SYSCRAFT_TABLE_NAMES) {
      try {
        const rows = await database.table(tableName).toArray();
        rowKeys[tableName] = rows
          .map((row) => databaseRowKey(tableName, row))
          .filter((key): key is string => key !== null);
      } catch (error) {
        result.databaseFailures.push(
          `Table ${tableName} could not be read: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  let previous: Map<string, string | null> | null = null;
  let failed = false;
  try {
    if (storage) previous = snapshotLocalStorage(storage, doomed);
    // Cancel queued autosaves only after storage access and snapshots succeed.
    discardPendingCanvasWrite();

    let removal: KeyDeletionReport = { deleted: [], failed: [] };
    if (database) {
      await database.transaction("rw", [...SYSCRAFT_TABLE_NAMES], async () => {
        removal = removeStorageKeys(storage, doomed);
        for (const tableName of SYSCRAFT_TABLE_NAMES) {
          await database.table(tableName).clear();
          // Count only clears the database actually confirmed.
          result.databaseTablesCleared += 1;
        }
      });
    } else {
      removal = removeStorageKeys(storage, doomed);
    }

    if (!failed) {
      result.localStorageDeleted = removal.deleted.filter((key) => currentKeys.includes(key));
      result.legacyStorageDeleted = removal.deleted.filter((key) => owned.legacyLocalStorage.includes(key));
      result.secretsDeleted = removal.deleted.filter((key) => owned.secrets.includes(key));
      // Tombstones are recorded only after a successful mutation; a rollback
      // must not suppress legitimate legacy recovery of restored data.
      const tombstoned = [...currentKeys, ...owned.legacyLocalStorage];
      if (markLocalStorageDeleted(storage, tombstoned)) result.tombstonedKeys = tombstoned.length;
      for (const tableName of SYSCRAFT_TABLE_NAMES) {
        markDatabaseRowsDeleted(storage, tableName, rowKeys[tableName] ?? []);
      }
    }
    for (const failure of removal.failed) {
      result.storageFailures.push(`Storage key ${failure.key}: ${failure.error}`);
    }
  } catch (error) {
    failed = true;
    if (storage && previous) restoreLocalStorage(storage, previous);
    result.databaseTablesCleared = 0;
    result.localStorageDeleted = [];
    result.legacyStorageDeleted = [];
    result.secretsDeleted = [];
    result.storageFailures.push(`Wipe transaction failed: ${error instanceof Error ? error.message : String(error)}`);
  }

  try {
    if (typeof window !== "undefined") {
      const removed = removeStorageKeys(window.sessionStorage, OWNED_SESSION_KEYS);
      result.sessionStorageDeleted = removed.deleted;
      for (const failure of removed.failed) result.sessionFailures.push(`Session key ${failure.key}: ${failure.error}`);
    }
  } catch (error) {
    result.sessionFailures.push(`Session storage unavailable: ${error instanceof Error ? error.message : String(error)}`);
  }

  if (result.indexedDbAvailable) {
    result.databases = await deleteOwnedDatabasesOnce();
    for (const failure of result.databases?.failed ?? []) {
      result.databaseFailures.push(`Database ${failure.name}: ${failure.error}`);
    }
    if (result.databases) markDatabasesDeleted(storage, result.databases.deleted);
  } else {
    result.databaseFailures.push("IndexedDB unavailable; no database records were deleted.");
  }

  result.ok = !failed && result.storageFailures.length === 0;
  return result;
}

/** Delete every SysCraft-owned byte, including BYOK, but no unrelated origin data. */
export async function wipeLocalData(): Promise<boolean> {
  return (await performLocalWipe()).ok;
}

export interface DeleteAllReport {
  ok: boolean;
  errors: string[];
  localStorageDeleted: string[];
  legacyStorageDeleted: string[];
  secretsDeleted: string[];
  sessionStorageDeleted: string[];
  databaseTablesCleared: number;
  databases: DatabaseDeletionReport | null;
  aiCaches: CacheDeletionReport | null;
  opfs: OpfsDeletionReport | null;
  tombstonedKeys: number;
}

/**
 * Full local-data deletion with honest, itemised reporting. WebLLM caches are
 * only removed when explicitly requested so an ordinary reset keeps the
 * expensive downloaded model; failures in any scope are surfaced, not hidden.
 */
export async function deleteAllLocalData(
  options: { includeAiCaches?: boolean } = {},
): Promise<DeleteAllReport> {
  const core = await performLocalWipe();
  const report: DeleteAllReport = {
    ok: core.ok,
    errors: [...core.storageFailures, ...core.sessionFailures, ...core.databaseFailures],
    localStorageDeleted: core.localStorageDeleted,
    legacyStorageDeleted: core.legacyStorageDeleted,
    secretsDeleted: core.secretsDeleted,
    sessionStorageDeleted: core.sessionStorageDeleted,
    databaseTablesCleared: core.databaseTablesCleared,
    databases: core.databases,
    aiCaches: null,
    opfs: null,
    tombstonedKeys: core.tombstonedKeys,
  };
  if (!core.ok) {
    report.errors.push("Local storage or IndexedDB could not be cleared; no data was reported as deleted.");
  }

  if (options.includeAiCaches) {
    report.aiCaches = await deleteWebLlmCaches();
    for (const failure of report.aiCaches.failed) {
      report.errors.push(`AI cache ${failure.name}: ${failure.error}`);
    }
    report.opfs = await deleteWebLlmOpfs();
    if (report.opfs.error) report.errors.push(`AI model files: ${report.opfs.error}`);
  }

  report.ok = report.ok && report.errors.length === 0;
  return report;
}
