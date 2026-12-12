/**
 * Single source of truth for every browser byte SysCraft owns.
 *
 * This module is deliberately SSR-safe: it only declares names, predicates,
 * validators, and guarded browser helpers. Nothing touches `window`,
 * `document`, `localStorage`, `navigator`, `caches`, or IndexedDB at import
 * time, so it can be imported by the static-export build and by Node tests.
 *
 * Three questions are answered here, once:
 *  1. Is this key/database/cache owned by SysCraft?
 *  2. Is a backed-up value semantically valid for that exact key?
 *  3. Can it be deleted (and is it a credential that backups must omit)?
 */

import { isLearnerState, LEARNER_STORAGE_KEY } from "@/learning/platform/types";
import {
  CANVAS_PERSIST_VERSION,
  decodeAndSanitizeScene,
  sanitizePersistedCanvas,
} from "@/store/canvasPersistence";
import {
  BYOK_STORAGE_KEY,
  BRIDGE_ENABLED_STORAGE_KEY,
  BRIDGE_TOKEN_STORAGE_KEY,
  MAX_BACKUP_STORAGE_VALUE_BYTES,
  SYSCRAFT_CANVAS_STORAGE_PREFIX,
  SYSCRAFT_DB_NAME,
  SYSCRAFT_TABLE_NAMES,
  isSecretStorageKey,
  isSysCraftOwnedStorageKey,
  type SysCraftTableName,
} from "./schema";

/* -------------------------------------------------------------------------- */
/* Names                                                                      */
/* -------------------------------------------------------------------------- */

/** Current and historical localStorage namespaces. */
export const LEGACY_STORAGE_PREFIXES = [
  "syscanvas.",
  "systemcanvas.",
  "syscanvas_",
  "systemcanvas_",
] as const;

/** Every Dexie database that has ever held SysCraft/SystemCanvas user data. */
export const CURRENT_DATABASE_NAMES = [SYSCRAFT_DB_NAME] as const;
export const LEGACY_DATABASE_NAMES = [
  "syscanvas",
  "systemcanvas",
  "syscanvas_db_v1",
  "systemcanvas_db_v1",
] as const;
export const OWNED_DATABASE_NAMES = [...CURRENT_DATABASE_NAMES, ...LEGACY_DATABASE_NAMES] as const;

/** sessionStorage hand-offs between pages; cleared by a deliberate wipe. */
export const OWNED_SESSION_KEYS = ["syscraft:resetCanvas", "syscraft:pendingBlueprint"] as const;

/** Cache API names written by @mlc-ai/web-llm (v0.2.x, default cache backend). */
export const WEBLLM_CACHE_NAMES = [
  "webllm/model",
  "webllm/config",
  "webllm/wasm",
  "tvmjs-cos-hash-meta",
] as const;
/** Root directory WebLLM uses when an OPFS cache backend is configured. */
export const WEBLLM_OPFS_ROOT = "tvmjs-opfs-store";

/** The only Cache API namespace the offline app shell may delete on activate. */
export const SHELL_CACHE_NAME = "syscraft-shell-v1";
export const SHELL_CACHE_PREFIX = "syscraft-shell-";

/* -------------------------------------------------------------------------- */
/* Migration / deletion tombstones                                            */
/* -------------------------------------------------------------------------- */

/**
 * Absence is not evidence that a key or row was never migrated: it may have
 * been deliberately deleted. This single control record is written when a
 * current key, Dexie row, or database is removed and is consulted by every
 * legacy-recovery path (including the learner-storage rebrand migration).
 * It is deliberately preserved by a wipe — it contains key names, not data.
 */
export const MIGRATION_TOMBSTONE_KEY = "syscraft.migration.tombstones.v1";

const MAX_TOMBSTONE_KEYS = 5_000;

export interface MigrationTombstones {
  version: 1;
  localStorageKeys: string[];
  databaseKeys: Partial<Record<SysCraftTableName, string[]>>;
  databaseNames: string[];
}

export function emptyMigrationTombstones(): MigrationTombstones {
  return { version: 1, localStorageKeys: [], databaseKeys: {}, databaseNames: [] };
}

function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function boundedKeyList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string" || entry.length === 0 || entry.length > 256) continue;
    if (!out.includes(entry)) out.push(entry);
    if (out.length >= MAX_TOMBSTONE_KEYS) break;
  }
  return out;
}

/** Parse the tombstone record defensively; malformed content means "none". */
export function parseMigrationTombstones(raw: string | null): MigrationTombstones {
  const empty = emptyMigrationTombstones();
  if (!raw || raw.length > MAX_BACKUP_STORAGE_VALUE_BYTES) return empty;
  const parsed = parseStoredJson(raw);
  if (!parsed.ok || !isRecord(parsed.value) || parsed.value.version !== 1) return empty;
  const databaseKeys: Partial<Record<SysCraftTableName, string[]>> = {};
  const rawTables = isRecord(parsed.value.databaseKeys) ? parsed.value.databaseKeys : {};
  for (const table of SYSCRAFT_TABLE_NAMES) {
    const keys = boundedKeyList(rawTables[table]);
    if (keys.length > 0) databaseKeys[table] = keys;
  }
  return {
    version: 1,
    localStorageKeys: boundedKeyList(parsed.value.localStorageKeys),
    databaseKeys,
    databaseNames: boundedKeyList(parsed.value.databaseNames),
  };
}

export function readMigrationTombstones(storage: Storage | null = browserStorage()): MigrationTombstones {
  if (!storage) return emptyMigrationTombstones();
  try {
    return parseMigrationTombstones(storage.getItem(MIGRATION_TOMBSTONE_KEY));
  } catch {
    return emptyMigrationTombstones();
  }
}

/** Merge new tombstones into the record; never loses previously recorded keys. */
export function writeMigrationTombstones(
  storage: Storage | null,
  additions: Partial<Omit<MigrationTombstones, "version">>,
): boolean {
  if (!storage) return false;
  try {
    const current = readMigrationTombstones(storage);
    const merge = (existing: string[], added: string[] | undefined): string[] => {
      const next = new Set(existing);
      for (const key of added ?? []) {
        if (typeof key === "string" && key.length > 0 && key.length <= 256) next.add(key);
      }
      return [...next].slice(0, MAX_TOMBSTONE_KEYS);
    };
    const databaseKeys: Partial<Record<SysCraftTableName, string[]>> = { ...current.databaseKeys };
    for (const table of SYSCRAFT_TABLE_NAMES) {
      const merged = merge(current.databaseKeys[table] ?? [], additions.databaseKeys?.[table]);
      if (merged.length > 0) databaseKeys[table] = merged;
    }
    const updated: MigrationTombstones = {
      version: 1,
      localStorageKeys: merge(current.localStorageKeys, additions.localStorageKeys),
      databaseKeys,
      databaseNames: merge(current.databaseNames, additions.databaseNames),
    };
    storage.setItem(MIGRATION_TOMBSTONE_KEY, JSON.stringify(updated));
    return true;
  } catch {
    return false;
  }
}

export function markLocalStorageDeleted(storage: Storage | null, keys: Iterable<string>): boolean {
  return writeMigrationTombstones(storage, { localStorageKeys: [...keys] });
}

export function markDatabaseRowsDeleted(
  storage: Storage | null,
  table: SysCraftTableName,
  keys: Iterable<string>,
): boolean {
  return writeMigrationTombstones(storage, { databaseKeys: { [table]: [...keys] } });
}

export function markDatabasesDeleted(storage: Storage | null, names: Iterable<string>): boolean {
  return writeMigrationTombstones(storage, { databaseNames: [...names] });
}

export function isLocalStorageTombstoned(key: string, storage: Storage | null = browserStorage()): boolean {
  return readMigrationTombstones(storage).localStorageKeys.includes(key);
}

export function isDatabaseRowTombstoned(
  table: SysCraftTableName,
  key: string,
  storage: Storage | null = browserStorage(),
): boolean {
  return (readMigrationTombstones(storage).databaseKeys[table] ?? []).includes(key);
}

export function isDatabaseTombstoned(name: string, storage: Storage | null = browserStorage()): boolean {
  return readMigrationTombstones(storage).databaseNames.includes(name);
}

const TABLE_PRIMARY_KEY: Record<SysCraftTableName, string> = {
  blueprints: "id",
  customResources: "id",
  fsrsCards: "cardId",
  labProgress: "labId",
  simRecordings: "id",
};

/** Primary key of a backed-up row, used for row-level tombstones. */
export function databaseRowKey(table: SysCraftTableName, row: unknown): string | null {
  if (!isRecord(row)) return null;
  const value = row[TABLE_PRIMARY_KEY[table]];
  return typeof value === "string" && value.length > 0 ? value : null;
}

/* -------------------------------------------------------------------------- */
/* Predicates                                                                 */
/* -------------------------------------------------------------------------- */

export function isLegacyStorageKey(key: string): boolean {
  return LEGACY_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix));
}

export function isCanvasStorageKey(key: string): boolean {
  return key.startsWith(SYSCRAFT_CANVAS_STORAGE_PREFIX);
}

export function isSysCraftShellCache(name: string): boolean {
  return name === SHELL_CACHE_NAME || name.startsWith(SHELL_CACHE_PREFIX);
}

export function isWebLlmCache(name: string): boolean {
  return (WEBLLM_CACHE_NAMES as readonly string[]).includes(name);
}

/** Keys that may be written into a progress backup. Credentials never are. */
export function isBackupableStorageKey(key: string): boolean {
  return isSysCraftOwnedStorageKey(key) && !isSecretStorageKey(key);
}

/* -------------------------------------------------------------------------- */
/* Generic guards                                                             */
/* -------------------------------------------------------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNonNegativeNumber(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return isNonNegativeNumber(value) && Number.isInteger(value);
}

function isBoundedString(value: unknown, maxChars: number, allowEmpty = true): value is string {
  return typeof value === "string" && value.length <= maxChars && (allowEmpty || value.length > 0);
}

function isTimestamp(value: unknown): value is string {
  return isBoundedString(value, 64, false) && Number.isFinite(Date.parse(value));
}

function isStringArray(value: unknown, maxItems: number, maxChars = 256): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= maxItems &&
    value.every((entry) => isBoundedString(entry, maxChars, false))
  );
}

type ParseResult = { ok: true; value: unknown } | { ok: false };

function parseStoredJson(value: string): ParseResult {
  try {
    return { ok: true, value: JSON.parse(value) as unknown };
  } catch {
    return { ok: false };
  }
}

function utf8ByteLength(value: string): number {
  if (typeof TextEncoder === "undefined") return value.length;
  return new TextEncoder().encode(value).byteLength;
}

/* -------------------------------------------------------------------------- */
/* Per-key semantic validators                                                */
/* -------------------------------------------------------------------------- */

const TRIAGE_CHOICES = new Set(["beginner", "interview", "ai-llm", "security"]);
const ROOM_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
// Mirrors the exported enums in store/useCanvasPrefsStore.ts (read-only here).
const GRID_STYLES = new Set(["dots", "lines", "cross"]);
const EDGE_ROUTINGS = new Set(["smoothstep", "bezier", "straight"]);
const ACCENT_THEMES = new Set(["brass", "copper", "sage", "slate", "plum", "teal"]);
const SNAP_SIZES = new Set([8, 16, 24, 32]);

function isPredictionMap(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const entries = Object.entries(value);
  if (entries.length > 2_000) return false;
  for (const [mapKey, raw] of entries) {
    if (!isBoundedString(mapKey, 256, false) || !isRecord(raw)) return false;
    if (raw.key !== mapKey) return false;
    if (!isBoundedString(raw.surfaceId, 256, false)) return false;
    if (!isBoundedString(raw.questionId, 256, false)) return false;
    if (!isBoundedString(raw.chosen, 256)) return false;
    if (!isBoundedString(raw.correct, 256)) return false;
    if (!isFiniteNumber(raw.committedAt)) return false;
  }
  return true;
}

function isIncidentScoreList(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length <= 500 &&
    value.every(
      (row) =>
        isRecord(row) &&
        isBoundedString(row.scenarioId, 256, false) &&
        isNonNegativeNumber(row.score) &&
        row.score <= 100 &&
        isNonNegativeNumber(row.mttrSeconds) &&
        isNonNegativeNumber(row.peakErrorRate) &&
        row.peakErrorRate <= 1 &&
        isNonNegativeNumber(row.peakP99Ms) &&
        isNonNegativeNumber(row.budgetSpentUsd) &&
        typeof row.won === "boolean",
    )
  );
}

function isLearnerMeta(value: unknown): boolean {
  return (
    isRecord(value) &&
    value.version === 1 &&
    isNonNegativeInteger(value.revision) &&
    isTimestamp(value.updatedAt)
  );
}

function isPracticeHistory(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length <= 400 &&
    value.every(
      (row) =>
        isRecord(row) &&
        isTimestamp(row.at) &&
        isBoundedString(row.day, 10, false) &&
        DAY_PATTERN.test(row.day) &&
        isNonNegativeNumber(row.reviewed) &&
        isNonNegativeNumber(row.correct) &&
        isNonNegativeNumber(row.seconds),
    )
  );
}

function isPracticeSettings(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (value.dailyCap !== undefined && (!isNonNegativeInteger(value.dailyCap) || value.dailyCap < 5 || value.dailyCap > 200)) {
    return false;
  }
  if (value.catchUpMode !== undefined && typeof value.catchUpMode !== "boolean") return false;
  return true;
}

function isPlayScoreMap(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const entries = Object.entries(value);
  if (entries.length > 2_000) return false;
  return entries.every(
    ([modeId, row]) =>
      isBoundedString(modeId, 256, false) &&
      isRecord(row) &&
      row.modeId === modeId &&
      isNonNegativeNumber(row.bestScore) &&
      row.bestScore <= 100 &&
      isTimestamp(row.bestAt) &&
      isNonNegativeInteger(row.plays),
  );
}

function isTriageState(value: unknown): boolean {
  return (
    isRecord(value) &&
    value.version === 1 &&
    typeof value.dismissed === "boolean" &&
    (value.selection === null ||
      (typeof value.selection === "string" && TRIAGE_CHOICES.has(value.selection)))
  );
}

function isPluginState(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (!isStringArray(value.enabledPluginIds, 500)) return false;
  return (
    Array.isArray(value.customPlugins) &&
    value.customPlugins.length <= 200 &&
    value.customPlugins.every(
      (plugin) =>
        isRecord(plugin) && isBoundedString(plugin.id, 256, false) && isBoundedString(plugin.name, 512),
    )
  );
}

function isCanvasPrefs(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const booleans = [
    "showParticles",
    "showMinimap",
    "showGrid",
    "snapToGrid",
    "animations",
    "sketchy",
  ];
  for (const field of booleans) {
    if (value[field] !== undefined && typeof value[field] !== "boolean") return false;
  }
  if (
    value.particleDensity !== undefined &&
    (!isFiniteNumber(value.particleDensity) || value.particleDensity < 0.25 || value.particleDensity > 2)
  ) {
    return false;
  }
  if (value.snapGridSize !== undefined && (!isFiniteNumber(value.snapGridSize) || !SNAP_SIZES.has(value.snapGridSize))) {
    return false;
  }
  if (value.gridStyle !== undefined && (typeof value.gridStyle !== "string" || !GRID_STYLES.has(value.gridStyle))) {
    return false;
  }
  if (value.edgeStyle !== undefined && (typeof value.edgeStyle !== "string" || !EDGE_ROUTINGS.has(value.edgeStyle))) {
    return false;
  }
  if (value.theme !== undefined && (typeof value.theme !== "string" || !ACCENT_THEMES.has(value.theme))) {
    return false;
  }
  return true;
}

function isMigrationTombstones(value: unknown): boolean {
  if (!isRecord(value) || value.version !== 1) return false;
  const keys = boundedKeyList(value.localStorageKeys);
  if (keys.length !== (Array.isArray(value.localStorageKeys) ? value.localStorageKeys.length : -1)) return false;
  if (!isRecord(value.databaseKeys)) return false;
  for (const table of SYSCRAFT_TABLE_NAMES) {
    const entries = value.databaseKeys[table];
    if (entries === undefined) continue;
    if (boundedKeyList(entries).length !== (Array.isArray(entries) ? entries.length : -1)) return false;
  }
  const databases = boundedKeyList(value.databaseNames);
  return databases.length === (Array.isArray(value.databaseNames) ? value.databaseNames.length : -1);
}

function isCanvasPresetList(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length <= 24 &&
    value.every(
      (preset) =>
        isRecord(preset) &&
        isBoundedString(preset.id, 256, false) &&
        isBoundedString(preset.name, 256, false) &&
        isCanvasPrefs(preset.prefs),
    )
  );
}

function isRoomConfig(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (!isBoundedString(value.code, 6, false) || value.code.length !== 6) return false;
  for (const char of value.code) {
    if (!ROOM_CODE_ALPHABET.includes(char)) return false;
  }
  return isBoundedString(value.name, 24, false) && isTimestamp(value.joinedAt);
}

function isRailWidth(value: string): boolean {
  return /^\d{1,4}(\.\d{1,2})?$/.test(value) && Number.isFinite(Number(value)) && Number(value) <= 2_000;
}

function isCanvasPayload(value: string): boolean {
  if (value.length === 0 || utf8ByteLength(value) > MAX_BACKUP_STORAGE_VALUE_BYTES) return false;
  // The shared bounded scene codec decompresses, caps expansion, and applies
  // the full topology sanitizer. Never accept an opaque compressed string.
  if (decodeAndSanitizeScene(value, CANVAS_PERSIST_VERSION) !== undefined) return true;
  // Zustand persist wraps the scene as { state, version }; unwrap read-only
  // and run the same bounded sanitizer on the inner scene.
  const parsed = parseStoredJson(value.trim());
  if (!parsed.ok || !isRecord(parsed.value) || !isRecord(parsed.value.state)) return false;
  return sanitizePersistedCanvas(parsed.value.state) !== undefined;
}

interface JsonKeyRule {
  readonly label: string;
  readonly valid: (value: unknown) => boolean;
}

const JSON_KEY_RULES: Readonly<Record<string, JsonKeyRule>> = {
  [LEARNER_STORAGE_KEY]: { label: "learner state", valid: isLearnerState },
  "syscraft.learner.meta.v1": { label: "learner metadata", valid: isLearnerMeta },
  "syscraft.completedLessons.v1": {
    label: "completed lesson list",
    valid: (value) => isStringArray(value, 2_000),
  },
  "syscraft.predictions": { label: "prediction record set", valid: isPredictionMap },
  "syscraft.incidentScores": { label: "incident score list", valid: isIncidentScoreList },
  "syscraft.practice.history": { label: "practice history", valid: isPracticeHistory },
  "syscraft.practice.settings": { label: "practice settings", valid: isPracticeSettings },
  "syscraft.play.scores": { label: "play score map", valid: isPlayScoreMap },
  "syscraft.skillTriage.v1": { label: "skill triage preference", valid: isTriageState },
  "syscraft.plugins.v1": { label: "plugin preference", valid: isPluginState },
  "syscraft.canvas.prefs": { label: "canvas preferences", valid: isCanvasPrefs },
  "syscraft.canvas.presets": { label: "canvas preset list", valid: isCanvasPresetList },
  "syscraft.start.steps": { label: "guided start progress", valid: (value) => isStringArray(value, 500) },
  "syscraft.room.config": { label: "room configuration", valid: isRoomConfig },
  [MIGRATION_TOMBSTONE_KEY]: { label: "migration tombstone record", valid: isMigrationTombstones },
};

const PLAIN_KEY_RULES: Readonly<Record<string, { label: string; valid: (value: string) => boolean }>> = {
  "syscraft.start.banner": { label: "start banner preference", valid: (value) => value === "hidden" },
  "syscraft.room.name": { label: "room name", valid: (value) => isBoundedString(value, 128) },
  "syscraft.railWidth": { label: "rail width", valid: isRailWidth },
};

/**
 * True when an owned key has an explicit semantic validator (or a registered
 * canvas-autosave prefix). Unregistered keys are never accepted from backups.
 */
export function isRegisteredStorageKey(key: string): boolean {
  return (
    Object.hasOwn(JSON_KEY_RULES, key) ||
    Object.hasOwn(PLAIN_KEY_RULES, key) ||
    isCanvasStorageKey(key) ||
    isSecretStorageKey(key)
  );
}

/** Semantic check for one backed-up localStorage value. */
export function validateStorageValue(key: string, value: string): boolean {
  if (typeof value !== "string" || utf8ByteLength(value) > MAX_BACKUP_STORAGE_VALUE_BYTES) return false;

  const exact = JSON_KEY_RULES[key];
  if (exact) {
    const parsed = parseStoredJson(value);
    return parsed.ok && exact.valid(parsed.value);
  }
  const plain = PLAIN_KEY_RULES[key];
  if (plain) return plain.valid(value);
  if (isCanvasStorageKey(key)) return isCanvasPayload(value);
  if (isSecretStorageKey(key)) return true; // legacy backup compatibility only; never restored
  return false;
}

/**
 * Human-readable reason a value was rejected, or null when it is valid.
 * Messages name the key so import failures are actionable.
 */
export function storageValueError(key: string, value: string): string | null {
  if (typeof value !== "string") return `Backup value for "${key}" must be a string.`;
  if (utf8ByteLength(value) > MAX_BACKUP_STORAGE_VALUE_BYTES) {
    return `Backup localStorage value for "${key}" is oversized.`;
  }

  if (key === LEARNER_STORAGE_KEY) {
    const parsed = parseStoredJson(value);
    if (!parsed.ok) return `Backup localStorage value for "${key}" is not valid learner JSON.`;
    if (!isLearnerState(parsed.value)) return `Backup localStorage value for "${key}" is not a valid learner state.`;
    return null;
  }

  const rule = JSON_KEY_RULES[key];
  if (rule) {
    const parsed = parseStoredJson(value);
    if (!parsed.ok) return `Backup localStorage value for "${key}" is not valid JSON.`;
    if (!rule.valid(parsed.value)) {
      return `Backup localStorage value for "${key}" is not a valid ${rule.label}.`;
    }
    return null;
  }

  const plain = PLAIN_KEY_RULES[key];
  if (plain && !plain.valid(value)) {
    return `Backup localStorage value for "${key}" is not a valid ${plain.label}.`;
  }
  if (isCanvasStorageKey(key) && !isCanvasPayload(value)) {
    return `Backup localStorage value for "${key}" is not a valid canvas autosave.`;
  }
  if (!isRegisteredStorageKey(key)) {
    return `Backup contains an unregistered SysCraft key: ${key}`;
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Browser-only deletion helpers (all guarded)                                */
/* -------------------------------------------------------------------------- */

export interface OwnedKeyList {
  localStorage: string[];
  sessionStorage: string[];
  legacyLocalStorage: string[];
  secrets: string[];
}

/** Enumerate owned keys without mutating anything. */
export function listOwnedStorageKeys(storage: Storage | null): OwnedKeyList {
  const result: OwnedKeyList = {
    localStorage: [],
    sessionStorage: [],
    legacyLocalStorage: [],
    secrets: [],
  };
  if (!storage) return result;
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (!key) continue;
      if (isSecretStorageKey(key)) result.secrets.push(key);
      else if (isLegacyStorageKey(key)) result.legacyLocalStorage.push(key);
      else if (isSysCraftOwnedStorageKey(key)) result.localStorage.push(key);
    }
  } catch {
    /* storage enumeration is best-effort */
  }
  return result;
}

export interface KeyDeletionReport {
  deleted: string[];
  failed: Array<{ key: string; error: string }>;
}

/** Delete exactly the supplied keys, reporting failures individually. */
export function removeStorageKeys(storage: Storage | null, keys: Iterable<string>): KeyDeletionReport {
  const report: KeyDeletionReport = { deleted: [], failed: [] };
  if (!storage) return report;
  for (const key of keys) {
    try {
      storage.removeItem(key);
      report.deleted.push(key);
    } catch (error) {
      report.failed.push({ key, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return report;
}

export interface CacheDeletionReport {
  deleted: string[];
  failed: Array<{ name: string; error: string }>;
  skipped: string[];
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Delete WebLLM model/config/wasm caches from the Cache API. Other caches —
 * including the SysCraft app shell — are never touched.
 */
export async function deleteWebLlmCaches(): Promise<CacheDeletionReport> {
  const report: CacheDeletionReport = { deleted: [], failed: [], skipped: [] };
  if (typeof caches === "undefined") {
    report.skipped.push(...WEBLLM_CACHE_NAMES);
    return report;
  }
  let names: string[];
  try {
    names = await caches.keys();
  } catch (error) {
    for (const name of WEBLLM_CACHE_NAMES) report.failed.push({ name, error: errorMessage(error) });
    return report;
  }
  const targets = names.filter(isWebLlmCache);
  for (const name of WEBLLM_CACHE_NAMES) {
    if (!targets.includes(name)) report.skipped.push(name);
  }
  for (const name of targets) {
    try {
      if (await caches.delete(name)) report.deleted.push(name);
      else report.failed.push({ name, error: "Cache API reported that nothing was deleted." });
    } catch (error) {
      report.failed.push({ name, error: errorMessage(error) });
    }
  }
  return report;
}

export interface OpfsDeletionReport {
  deleted: boolean;
  skipped: boolean;
  error?: string;
}

/** Remove WebLLM's OPFS root when the browser exposes it. */
export async function deleteWebLlmOpfs(): Promise<OpfsDeletionReport> {
  if (typeof navigator === "undefined" || typeof navigator.storage?.getDirectory !== "function") {
    return { deleted: false, skipped: true };
  }
  try {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry(WEBLLM_OPFS_ROOT, { recursive: true });
    return { deleted: true, skipped: false };
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotFoundError") {
      return { deleted: false, skipped: true };
    }
    return { deleted: false, skipped: false, error: errorMessage(error) };
  }
}

/** Names used in UI copy so the registry stays the only place to update. */
export const SECRET_KEY_LABELS: Readonly<Record<string, string>> = {
  [BYOK_STORAGE_KEY]: "BYOK provider key",
  [BRIDGE_ENABLED_STORAGE_KEY]: "bridge enable flag",
  [BRIDGE_TOKEN_STORAGE_KEY]: "bridge token",
};
