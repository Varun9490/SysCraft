import type { Edge, Node } from "@xyflow/react";
import { compressToEncodedURIComponent } from "lz-string";
import { SEED_RESOURCES } from "@/data/seedResources";
import { boundedDecompressFromEncodedURIComponent } from "@/lib/boundedLz";
import { getCustomResource } from "@/store/customResourceRegistry";
import type { ResourceNodeData, ResourceOverrides } from "@/types/resource";
import type { StateStorage } from "zustand/middleware";
import { SYSCRAFT_CANVAS_STORAGE_KEY } from "./backup/schema";
import type {
  CanvasEdgeData,
  CanvasEdgeRouting,
  EdgeCondition,
  EdgeLineStyle,
  EdgeMarker,
} from "./useCanvasStore";

/**
 * Auto-save seam for the canvas topology (zustand persist middleware).
 *
 * Shape validation lives in pure functions here so module evaluation never
 * touches browser APIs: sanitizers accept `unknown` and return the narrow
 * persisted shape, the store wires them into `persist(...)` with
 * `skipHydration: true`, and the workspace shell calls `rehydrate()` after
 * mount. Fresh schemas bump `CANVAS_PERSIST_VERSION`; a `migrate` that reads
 * a higher version bails so stale writes can never poison new state.
 */

export const CANVAS_STORAGE_KEY = SYSCRAFT_CANVAS_STORAGE_KEY;
export const CANVAS_PERSIST_VERSION = 1;
export const MAX_PERSISTED_NODES = 200;
export const MAX_PERSISTED_EDGES = 400;
export const MAX_SCENE_ENCODED_CHARS = 256_000;
export const MAX_SCENE_DECODED_CHARS = 1_000_000;

/**
 * Share links are unencrypted by design: the entire design lives in the URL
 * fragment. Every entry point that creates, copies, or previews a link must
 * show this warning persistently — not only in a transient toast.
 */
export const SHARE_PRIVACY_WARNING =
  "Not encrypted — anyone with the URL can read the design; do not include secrets.";

/** Append the persistent privacy warning to a share-copy announcement. */
export function withSharePrivacyWarning(message: string): string {
  return `${message} ${SHARE_PRIVACY_WARNING}`;
}

const MAX_NODE_ID_CHARS = 64;
const MAX_EDGE_ID_CHARS = 96;
const MAX_RESOURCE_ID_CHARS = 128;
const MAX_OVERRIDE_ENTRIES = 32;
const MAX_OVERRIDE_KEY_CHARS = 40;
const MAX_OVERRIDE_STRING_CHARS = 200;

/**
 * Canvas scopes keep independent autosaves. The freeform workspace uses
 * "main"; each lab uses "lab:<id>". Without this, opening a lab replaced the
 * learner's saved architecture with the lab's empty starter canvas.
 */
let activeCanvasScope = "main";

export function canvasStorageKeyForScope(scope: string): string {
  return scope === "main" ? CANVAS_STORAGE_KEY : `${CANVAS_STORAGE_KEY}:${scope}`;
}

export function getCanvasScope(): string {
  return activeCanvasScope;
}

/** Switch autosave targets, flushing trailing edits to the old scope first. */
export function setCanvasScope(scope: string): void {
  if (scope === activeCanvasScope) return;
  flushPendingCanvasWrite();
  activeCanvasScope = scope;
}

export type PersistedCanvasNode = Node<ResourceNodeData>;
export type PersistedCanvasEdge = Edge<CanvasEdgeData>;

export interface PersistedCanvasState {
  nodes: PersistedCanvasNode[];
  edges: PersistedCanvasEdge[];
  sceneName: string;
  edgeStyle: CanvasEdgeRouting;
  semanticZoomLevel: 1 | 2 | 3;
}

const EDGE_CONDITIONS = new Set<EdgeCondition>([
  "none",
  "cache_hit",
  "cache_miss",
  "read",
  "write",
  "rate_limited",
  "error",
  "async",
]);

const LINE_STYLES = new Set<EdgeLineStyle>(["solid", "dashed", "dotted"]);

const EDGE_MARKERS = new Set<EdgeMarker>(["none", "arrow", "arrowClosed"]);

const EDGE_ROUTINGS = new Set<CanvasEdgeRouting>(["smoothstep", "bezier", "straight"]);

const UNSAFE_OVERRIDE_KEYS = new Set(["__proto__", "prototype", "constructor"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Cheap pre-parse approximation of JSON string count (one quote pair each). */
function countJsonStrings(json: string): number {
  let quotes = 0;
  for (let i = 0; i < json.length; i += 1) {
    if (json.charCodeAt(i) === 34) quotes += 1;
  }
  return Math.floor(quotes / 2);
}

function finiteNumber(value: unknown, min: number, max: number): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : undefined;
}

function boundedString(value: unknown, max: number, fallback: string): string {
  if (typeof value !== "string" || value.trim().length === 0) return fallback.slice(0, max);
  return value.slice(0, max);
}

function boundedIdentifier(value: unknown, max: number): string | null {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > max) return null;
  return value;
}

/** Narrow a raw node object into the persisted shape; null = drop it. */
export function sanitizePersistedNode(raw: unknown): PersistedCanvasNode | null {
  if (!isRecord(raw)) return null;
  const rec = raw;

  const id = boundedIdentifier(rec.id, MAX_NODE_ID_CHARS);
  if (!id) return null;

  const position = isRecord(rec.position) ? rec.position : undefined;
  const x = finiteNumber(position?.x, -200_000, 200_000);
  const y = finiteNumber(position?.y, -200_000, 200_000);
  if (x === undefined || y === undefined) return null;

  // Shared scenes use flat node fields; persisted React Flow nodes and direct
  // topology replacements use `data`. Both enter the store through this seam.
  const dataRaw = isRecord(rec.data) ? rec.data : rec;
  const resourceId = boundedIdentifier(dataRaw.resourceId, MAX_RESOURCE_ID_CHARS);
  if (!resourceId) return null;

  const overridesRaw = isRecord(dataRaw.overrides) ? dataRaw.overrides : {};
  const overrides: Record<string, string | number | boolean> = {};
  let examinedOverrides = 0;
  for (const key in overridesRaw) {
    if (examinedOverrides >= MAX_OVERRIDE_ENTRIES) break;
    if (!Object.prototype.hasOwnProperty.call(overridesRaw, key)) continue;
    examinedOverrides += 1;
    if (key.length === 0 || key.length > MAX_OVERRIDE_KEY_CHARS || UNSAFE_OVERRIDE_KEYS.has(key)) continue;
    const value = overridesRaw[key];
    if (typeof value === "boolean") {
      overrides[key] = value;
    } else if (typeof value === "number" && Number.isFinite(value)) {
      overrides[key] = value;
    } else if (typeof value === "string") {
      const safe = value.slice(0, MAX_OVERRIDE_STRING_CHARS);
      if (safe.length > 0) overrides[key] = safe;
    } else {
      continue;
    }
  }

  const zoomRaw = dataRaw.semanticZoomLevel;
  const semanticZoomLevel: 1 | 2 | 3 = zoomRaw === 1 || zoomRaw === 3 ? zoomRaw : 2;

  const data: ResourceNodeData = {
    resourceId,
    label: boundedString(dataRaw.label, 80, "Node"),
    overrides: overrides as ResourceOverrides,
    semanticZoomLevel,
  };

  const width = finiteNumber(dataRaw.width ?? rec.width, 140, 520);
  const height = finiteNumber(dataRaw.height ?? rec.height, 56, 320);
  if (width !== undefined && height !== undefined) {
    data.width = width;
    data.height = height;
    data.manualSize = true;
  }

  const accent = dataRaw.accentColor;
  if (typeof accent === "string" && /^#[0-9a-fA-F]{6}$/.test(accent)) data.accentColor = accent;

  const comment = boundedString(dataRaw.comment, 2000, "");
  if (comment.length > 0) data.comment = comment;

  // Persist the React Flow node type: without it the restored node falls back
  // to the library's default renderer and loses the resource card UI.
  return { id, type: "resource", position: { x, y }, data, selected: false };
}

/** Narrow a raw edge object; returns null for self-loops, or malformed pairs. */
export function sanitizePersistedEdge(raw: unknown, nodeIds: Set<string>): PersistedCanvasEdge | null {
  if (!isRecord(raw)) return null;
  const rec = raw;

  const id = boundedIdentifier(rec.id, MAX_EDGE_ID_CHARS);
  const source = boundedIdentifier(rec.source, MAX_NODE_ID_CHARS);
  const target = boundedIdentifier(rec.target, MAX_NODE_ID_CHARS);
  if (!id || !source || !target || source === target) return null;
  if (!nodeIds.has(source) || !nodeIds.has(target)) return null;

  const dataRaw = isRecord(rec.data) ? rec.data : rec;
  const data: CanvasEdgeData = {};

  const label = boundedString(dataRaw.label, 120, "");
  if (label.length > 0) data.label = label;

  const condition = dataRaw.condition;
  if (typeof condition === "string" && EDGE_CONDITIONS.has(condition as EdgeCondition)) {
    const safe = condition as EdgeCondition;
    if (safe !== "none") data.condition = safe;
  }

  const color = dataRaw.color;
  if (typeof color === "string" && /^#[0-9a-fA-F]{6}$/.test(color)) data.color = color;

  const lineStyle = dataRaw.lineStyle;
  if (typeof lineStyle === "string" && LINE_STYLES.has(lineStyle as EdgeLineStyle)) {
    data.lineStyle = lineStyle as EdgeLineStyle;
  }

  const width = finiteNumber(dataRaw.width, 0.75, 5);
  if (width !== undefined) data.width = width;

  const marker = dataRaw.marker;
  if (typeof marker === "string" && EDGE_MARKERS.has(marker as EdgeMarker)) {
    data.marker = marker as EdgeMarker;
  }

  return { id, source, target, data, selected: false };
}

/** Sanitize a whole persisted draft; undefined = unusable, fall back to empty. */
export function sanitizePersistedCanvas(raw: unknown): PersistedCanvasState | undefined {
  try {
    if (!isRecord(raw) || !Array.isArray(raw.nodes) || !Array.isArray(raw.edges)) return undefined;

    const nodes: PersistedCanvasNode[] = [];
    const nodeIds = new Set<string>();
    for (const rawNode of raw.nodes.slice(0, MAX_PERSISTED_NODES)) {
      const node = sanitizePersistedNode(rawNode);
      if (!node || nodeIds.has(node.id)) continue;
      nodeIds.add(node.id);
      nodes.push(node);
    }
    if (nodes.length === 0 && raw.nodes.length > 0) return undefined;

    const edges: PersistedCanvasEdge[] = [];
    const seenEdgeIds = new Set<string>();
    const seenEdgePairs = new Set<string>();
    for (const rawEdge of raw.edges.slice(0, MAX_PERSISTED_EDGES)) {
      const edge = sanitizePersistedEdge(rawEdge, nodeIds);
      if (!edge) continue;
      const pair = JSON.stringify([edge.source, edge.target]);
      // First writer wins for both duplicate ids and duplicate directed pairs.
      if (seenEdgeIds.has(edge.id) || seenEdgePairs.has(pair)) continue;
      seenEdgeIds.add(edge.id);
      seenEdgePairs.add(pair);
      edges.push(edge);
    }

    return {
      nodes,
      edges,
      sceneName: raw.sceneName === undefined ? "Untitled system" : boundedString(raw.sceneName, 80, "Untitled system"),
      edgeStyle:
        typeof raw.edgeStyle === "string" && EDGE_ROUTINGS.has(raw.edgeStyle as CanvasEdgeRouting)
          ? (raw.edgeStyle as CanvasEdgeRouting)
          : "smoothstep",
      semanticZoomLevel: raw.semanticZoomLevel === 1 || raw.semanticZoomLevel === 3 ? raw.semanticZoomLevel : 2,
    };
  } catch {
    return undefined;
  }
}

/**
 * Decode raw/compressed JSON and run every external scene through the same
 * bounded topology sanitizer used by persistence and direct replacements.
 */
export function decodeAndSanitizeScene(
  serialized: unknown,
  expectedVersion: number,
): PersistedCanvasState | undefined {
  try {
    if (typeof serialized !== "string" || serialized.length === 0 || serialized.length > MAX_SCENE_ENCODED_CHARS) {
      return undefined;
    }
    const trimmed = serialized.trim();
    if (trimmed.length === 0) return undefined;

    let json: string | undefined;
    if (trimmed.startsWith("{")) {
      json = trimmed;
    } else {
      // Bound output while decoding, not after a full expansion (zip bomb).
      const decoded = boundedDecompressFromEncodedURIComponent(trimmed, MAX_SCENE_DECODED_CHARS);
      if (!decoded.ok) return undefined;
      json = decoded.text;
    }
    if (!json || json.length === 0 || json.length > MAX_SCENE_DECODED_CHARS) return undefined;

    const parsed: unknown = JSON.parse(json);
    if (!isRecord(parsed)) return undefined;
    const candidate = parsed.format === "syscraft.design/1" && "scene" in parsed ? parsed.scene : parsed;
    if (!isRecord(candidate) || candidate.version !== expectedVersion) return undefined;
    if (!Array.isArray(candidate.nodes) || !Array.isArray(candidate.edges)) return undefined;
    return sanitizePersistedCanvas(candidate);
  } catch {
    return undefined;
  }
}

/* ────────────────────────────────────────────────────────────────────────────
 * One bounded scene codec, shared by share generation, /s preview, and import.
 *
 * Every external payload is capped BEFORE parse/render: encoded chars, decoded
 * chars, node/edge counts, custom-id count, and every user string (through the
 * existing sanitizer above). Large scenes are rejected with an explicit JSON
 * fallback message instead of silently producing a 200 KB URL.
 * ──────────────────────────────────────────────────────────────────────────── */

/** Practical URL-fragment budget for a share link (~32 KB of URI-safe text). */
export const MAX_SHARE_ENCODED_CHARS = 32_000;
export const MAX_SHARE_DECODED_CHARS = 400_000;
export const MAX_SHARE_NODES = MAX_PERSISTED_NODES;
export const MAX_SHARE_EDGES = MAX_PERSISTED_EDGES;
export const MAX_SHARE_CUSTOM_IDS = MAX_SHARE_NODES;
/** Approximate string count (2 quotes per string) checked before JSON.parse. */
export const MAX_SHARE_JSON_STRINGS = 20_000;
export const MAX_SCENE_FILE_CHARS = 2_000_000;
/** File.size preflight ceiling for individual scene JSON files. */
export const MAX_SCENE_FILE_BYTES = 2 * 1024 * 1024;
export const SHARE_CUSTOM_RESOURCE_POLICY = "definitions-not-included" as const;
/** Mirrors SCENE_VERSION in useCanvasStore without importing the store (cycle). */
export const SCENE_CODEC_VERSION = 1;
export const SCENE_FILE_FORMAT = "syscraft.design/1";

const SEED_RESOURCE_IDS = new Set(SEED_RESOURCES.map((resource) => resource.id));

export interface ShareSceneNode {
  id: string;
  position: { x: number; y: number };
  resourceId: string;
  label: string;
  overrides?: Record<string, string | number | boolean>;
  width?: number;
  height?: number;
  accentColor?: string;
  comment?: string;
}

export interface ShareSceneEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  condition?: string;
  color?: string;
  lineStyle?: string;
  width?: number;
  marker?: string;
}

export interface SceneShareEnvelope {
  version: number;
  name: string;
  nodes: ShareSceneNode[];
  edges: ShareSceneEdge[];
  customResourceIds: string[];
  /** Custom physics are authored locally; only their ids travel in a link. */
  customResourcePolicy: typeof SHARE_CUSTOM_RESOURCE_POLICY;
  /**
   * View settings were previously dropped on import (hardcoded smoothstep/2).
   * Both fields are optional so version-1 links stay readable; when present
   * they are validated and applied through the canvas store setters.
   */
  edgeStyle?: CanvasEdgeRouting;
  semanticZoomLevel?: 1 | 2 | 3;
}

export interface EncodedSceneShare {
  ok: boolean;
  reason?: string;
  encoded?: string;
  envelope?: SceneShareEnvelope;
  encodedChars?: number;
  decodedChars?: number;
}

export interface DecodedSceneShare {
  ok: boolean;
  reason?: string;
  scene?: PersistedCanvasState;
  name?: string;
  warnings: string[];
  customResourceIds: string[];
  edgeStyle?: CanvasEdgeRouting;
  semanticZoomLevel?: 1 | 2 | 3;
}

export interface SceneFileImport {
  ok: boolean;
  reason?: string;
  scene?: PersistedCanvasState;
  name?: string;
  warnings: string[];
  customResourceIds: string[];
  edgeStyle?: CanvasEdgeRouting;
  semanticZoomLevel?: 1 | 2 | 3;
}

export function sceneEnvelopeFromState(state: PersistedCanvasState): SceneShareEnvelope {
  const nodes: ShareSceneNode[] = state.nodes.map((node) => ({
    id: node.id,
    position: { x: node.position.x, y: node.position.y },
    resourceId: String(node.data.resourceId ?? "rest_service"),
    label: String(node.data.label ?? "Node"),
    ...(Object.keys(node.data.overrides ?? {}).length > 0
      ? { overrides: { ...(node.data.overrides ?? {}) } as Record<string, string | number | boolean> }
      : {}),
    ...(typeof node.data.width === "number" ? { width: node.data.width } : {}),
    ...(typeof node.data.height === "number" ? { height: node.data.height } : {}),
    ...(typeof node.data.accentColor === "string" ? { accentColor: node.data.accentColor } : {}),
    ...(typeof node.data.comment === "string" && node.data.comment.length > 0 ? { comment: node.data.comment } : {}),
  }));
  const edges: ShareSceneEdge[] = state.edges.map((edge) => {
    const data = (edge.data ?? {}) as CanvasEdgeData;
    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      ...(typeof data.label === "string" && data.label.length > 0 ? { label: data.label } : {}),
      ...(data.condition && data.condition !== "none" ? { condition: data.condition } : {}),
      ...(typeof data.color === "string" ? { color: data.color } : {}),
      ...(typeof data.lineStyle === "string" ? { lineStyle: data.lineStyle } : {}),
      ...(typeof data.width === "number" ? { width: data.width } : {}),
      ...(typeof data.marker === "string" ? { marker: data.marker } : {}),
    };
  });
  const customResourceIds = [...new Set(
    nodes
      .map((node) => node.resourceId)
      .filter((id) => !SEED_RESOURCE_IDS.has(id) && id.length > 0 && id.length <= 128),
  )].sort((a, b) => a.localeCompare(b)).slice(0, MAX_SHARE_CUSTOM_IDS);
  return {
    version: SCENE_CODEC_VERSION,
    name: state.sceneName,
    nodes,
    edges,
    customResourceIds,
    customResourcePolicy: SHARE_CUSTOM_RESOURCE_POLICY,
    // Emit only non-default values: default scenes keep their old payload size
    // and v1 links remain byte-compatible, while explicit choices round-trip.
    ...(state.edgeStyle !== "smoothstep" ? { edgeStyle: state.edgeStyle } : {}),
    ...(state.semanticZoomLevel !== 2 ? { semanticZoomLevel: state.semanticZoomLevel } : {}),
  };
}

/**
 * The payload's `customResourceIds` claim is untrusted and deliberately
 * ignored. Only sanitized nodes can reference a primitive, so the warning set
 * is derived exclusively from them — an empty/incomplete claim can never
 * suppress the "definitions not included" notice.
 */
function customResourceIdsFromScene(scene: PersistedCanvasState): string[] {
  return [...new Set(
    scene.nodes
      .map((node) => String(node.data.resourceId ?? ""))
      .filter((id) => id.length > 0 && id.length <= 128 && !SEED_RESOURCE_IDS.has(id)),
  )]
    .sort((a, b) => a.localeCompare(b))
    .slice(0, MAX_SHARE_CUSTOM_IDS);
}

function shareWarnings(ids: readonly string[]): string[] {
  if (ids.length === 0) return [];
  const local = ids.filter((id) => getCustomResource(id));
  const missing = ids.filter((id) => !getCustomResource(id));
  const warnings: string[] = [];
  if (local.length > 0) {
    warnings.push(`Custom primitives (${local.join(", ")}) resolved from your local library; their definitions are not carried in the link.`);
  }
  if (missing.length > 0) {
    warnings.push(`Custom primitives (${missing.join(", ")}) are referenced by id only. Author them locally to simulate or export this design; definitions are not included in share links.`);
  }
  return warnings;
}

function envelopeFromUnknown(parsed: unknown, expectedVersion: number): { envelope: SceneShareEnvelope; name: string } | { reason: string } {
  if (!isRecord(parsed)) return { reason: "The payload is not a scene object." };
  const candidate = parsed.format === SCENE_FILE_FORMAT && "scene" in parsed ? parsed.scene : parsed;
  if (!isRecord(candidate)) return { reason: "The scene envelope is missing." };
  if (candidate.version !== expectedVersion) {
    return { reason: `Unsupported scene version — expected ${expectedVersion}.` };
  }
  if (!Array.isArray(candidate.nodes) || !Array.isArray(candidate.edges)) {
    return { reason: "The scene has no node/edge arrays." };
  }
  // Count caps apply to the RAW arrays, before any parse/render work.
  if (candidate.nodes.length > MAX_SHARE_NODES) {
    return { reason: `This scene has ${candidate.nodes.length} nodes; the share limit is ${MAX_SHARE_NODES}. Export a JSON file instead.` };
  }
  if (candidate.edges.length > MAX_SHARE_EDGES) {
    return { reason: `This scene has ${candidate.edges.length} edges; the share limit is ${MAX_SHARE_EDGES}. Export a JSON file instead.` };
  }
  // `customResourceIds` is advisory metadata on export only. On import it is
  // ignored completely: warnings are derived from the sanitized node set.
  const nameSource = parsed.name ?? candidate.name;
  const name = typeof nameSource === "string" && nameSource.trim().length > 0
    ? boundedString(nameSource, 80, "Shared design")
    : "Shared design";
  // Optional view settings: validate before they reach the store. Legacy v1
  // links omit both fields and deliberately keep smoothstep / level 2.
  const edgeStyle = typeof candidate.edgeStyle === "string" && EDGE_ROUTINGS.has(candidate.edgeStyle as CanvasEdgeRouting)
    ? (candidate.edgeStyle as CanvasEdgeRouting)
    : undefined;
  const semanticZoomLevel = candidate.semanticZoomLevel === 1 || candidate.semanticZoomLevel === 3
    ? candidate.semanticZoomLevel
    : undefined;
  return {
    name,
    envelope: {
      version: expectedVersion,
      name,
      nodes: candidate.nodes as ShareSceneNode[],
      edges: candidate.edges as ShareSceneEdge[],
      customResourceIds: [],
      customResourcePolicy: SHARE_CUSTOM_RESOURCE_POLICY,
      ...(edgeStyle ? { edgeStyle } : {}),
      ...(semanticZoomLevel ? { semanticZoomLevel } : {}),
    },
  };
}

function sceneFromEnvelope(envelope: SceneShareEnvelope, name: string): PersistedCanvasState | undefined {
  const sanitized = sanitizePersistedCanvas({
    nodes: envelope.nodes,
    edges: envelope.edges,
    sceneName: name,
    edgeStyle: envelope.edgeStyle ?? "smoothstep",
    semanticZoomLevel: envelope.semanticZoomLevel ?? 2,
  });
  // An empty scene has nothing to preview or import; fail with a clear reason
  // instead of silently replacing the viewer's canvas with a blank grid.
  return sanitized && sanitized.nodes.length > 0 ? sanitized : undefined;
}

/** Generate one bounded LZ-string share fragment. Too-big scenes get a JSON hint. */
export function encodeSceneShare(state: PersistedCanvasState): EncodedSceneShare {
  const safe = sanitizePersistedCanvas(state);
  if (!safe) return { ok: false, reason: "Nothing to share — the scene is empty or invalid." };
  const envelope = sceneEnvelopeFromState(safe);
  try {
    const json = JSON.stringify(envelope);
    if (json.length > MAX_SHARE_DECODED_CHARS) {
      return { ok: false, reason: "This scene is too large for a share link. Export it as a JSON file instead.", envelope };
    }
    const encoded = compressToEncodedURIComponent(json);
    if (encoded.length > MAX_SHARE_ENCODED_CHARS) {
      return { ok: false, reason: "This scene would exceed the share-link budget. Export it as a JSON file instead.", envelope };
    }
    return { ok: true, encoded, envelope, encodedChars: encoded.length, decodedChars: json.length };
  } catch {
    return { ok: false, reason: "The scene could not be compressed for sharing.", envelope };
  }
}

/** Decode a share fragment with all caps applied before parse/render. */
export function decodeSceneShare(raw: unknown, expectedVersion = SCENE_CODEC_VERSION): DecodedSceneShare {
  const empty: DecodedSceneShare = { ok: false, warnings: [], customResourceIds: [] };
  if (typeof raw !== "string") return { ...empty, reason: "The share payload is missing." };
  const trimmed = raw.trim();
  if (trimmed.length === 0) return empty;
  if (trimmed.length > MAX_SHARE_ENCODED_CHARS) {
    return { ...empty, reason: "This payload is larger than a share link should be. Use a scene JSON file instead." };
  }
  let json: string | undefined;
  if (trimmed.startsWith("{")) {
    json = trimmed;
  } else {
    // Bounded LZW decode: expansion stops at the cap instead of allocating the
    // whole bomb first. Encoded length alone cannot bound the decoded size.
    const decoded = boundedDecompressFromEncodedURIComponent(trimmed, MAX_SHARE_DECODED_CHARS);
    if (decoded.reason === "too-large") {
      return { ...empty, reason: "The decoded scene is too large to preview safely. Use a scene JSON file instead." };
    }
    if (!decoded.ok) {
      return { ...empty, reason: "Could not decompress this link — re-copy the full URL, including everything after #." };
    }
    json = decoded.text;
  }
  if (!json || json.length === 0) {
    return { ...empty, reason: "Could not decompress this link — re-copy the full URL, including everything after #." };
  }
  if (json.length > MAX_SHARE_DECODED_CHARS) {
    return { ...empty, reason: "The decoded scene is too large to preview safely. Use a scene JSON file instead." };
  }
  if (countJsonStrings(json) > MAX_SHARE_JSON_STRINGS) {
    return { ...empty, reason: "This scene has too many string fields to preview safely. Use a scene JSON file instead." };
  }
  try {
    const parsed: unknown = JSON.parse(json);
    const candidate = envelopeFromUnknown(parsed, expectedVersion);
    if ("reason" in candidate) return { ...empty, reason: candidate.reason };
    const scene = sceneFromEnvelope(candidate.envelope, candidate.name);
    if (!scene) return { ...empty, reason: "The scene decoded, but no valid nodes remained." };
    const customResourceIds = customResourceIdsFromScene(scene);
    return {
      ok: true,
      scene,
      name: candidate.name,
      warnings: shareWarnings(customResourceIds),
      customResourceIds,
      edgeStyle: scene.edgeStyle,
      semanticZoomLevel: scene.semanticZoomLevel,
    };
  } catch {
    return { ...empty, reason: "The payload decoded but is not valid JSON — the link is likely corrupted." };
  }
}

/** Deterministic scene-file JSON: no clock, no RNG, bounded to the same codec. */
export function buildSceneFileJson(state: PersistedCanvasState): string {
  const safe = sanitizePersistedCanvas(state);
  const envelope = sceneEnvelopeFromState(safe ?? { nodes: [], edges: [], sceneName: state.sceneName, edgeStyle: "smoothstep", semanticZoomLevel: 2 });
  return JSON.stringify({ format: SCENE_FILE_FORMAT, name: envelope.name, scene: envelope }, null, 2);
}

/** Parse an individual canvas JSON file with the same bounds as share links. */
export function parseSceneFileJson(text: unknown, expectedVersion = SCENE_CODEC_VERSION): SceneFileImport {
  const empty: SceneFileImport = { ok: false, warnings: [], customResourceIds: [] };
  if (typeof text !== "string" || text.length === 0) return { ...empty, reason: "The file is empty." };
  if (text.length > MAX_SCENE_FILE_CHARS) {
    return { ...empty, reason: "That file is too large to import safely." };
  }
  if (countJsonStrings(text) > MAX_SHARE_JSON_STRINGS) {
    return { ...empty, reason: "That file has too many string fields to import safely." };
  }
  try {
    const parsed: unknown = JSON.parse(text);
    const candidate = envelopeFromUnknown(parsed, expectedVersion);
    if ("reason" in candidate) return { ...empty, reason: candidate.reason };
    const scene = sceneFromEnvelope(candidate.envelope, candidate.name);
    if (!scene) return { ...empty, reason: "No valid nodes survived validation — nothing was changed." };
    const customResourceIds = customResourceIdsFromScene(scene);
    return {
      ok: true,
      scene,
      name: candidate.name,
      warnings: shareWarnings(customResourceIds),
      customResourceIds,
      edgeStyle: scene.edgeStyle,
      semanticZoomLevel: scene.semanticZoomLevel,
    };
  } catch {
    return { ...empty, reason: "That file is not valid SysCraft scene JSON — nothing was changed." };
  }
}

/** Versioned migration for the persist middleware. Version > current → fresh. */
export function migratePersistedCanvas(persisted: unknown, version: number): PersistedCanvasState | undefined {
  if (version > CANVAS_PERSIST_VERSION) return undefined;
  return sanitizePersistedCanvas(persisted);
}

/** Read a saved canvas for a scope without going through the store. */
export function readPersistedCanvas(scope: string): PersistedCanvasState | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const raw = window.localStorage.getItem(canvasStorageKeyForScope(scope));
    if (!raw) return undefined;
    if (raw.length > MAX_SCENE_DECODED_CHARS) return undefined;
    const parsed = JSON.parse(raw) as { state?: unknown; version?: unknown };
    const version = typeof parsed?.version === "number" ? parsed.version : CANVAS_PERSIST_VERSION;
    return migratePersistedCanvas(parsed?.state ?? parsed, version);
  } catch {
    return undefined;
  }
}

/** Sync-compatible adapter constrained to zustand's StateStorage<void>. */
type CanvasStateStorage = StateStorage<void>;

let storageRef: CanvasStateStorage | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let pendingWrite: { name: string; value: string } | null = null;
let lifecycleFlushInstalled = false;
const WRITE_DEBOUNCE_MS = 500;

/**
 * Install the autosave flush once for every canvas host, including labs that
 * do not mount the freeform workspace shell. Browser access stays inside this
 * boot-time call so importing the store remains SSR-safe.
 */
export function installCanvasPersistenceLifecycleFlush(): () => void {
  if (typeof window === "undefined" || lifecycleFlushInstalled) return () => {};
  const flush = () => flushPendingCanvasWrite();
  window.addEventListener("pagehide", flush);
  window.addEventListener("beforeunload", flush);
  lifecycleFlushInstalled = true;
  return () => {
    window.removeEventListener("pagehide", flush);
    window.removeEventListener("beforeunload", flush);
    lifecycleFlushInstalled = false;
  };
}

/**
 * localStorage adapter with trailing-debounced writes: topology changes fire
 * at 60fps during drags and the sim runs at 10–20Hz, so full JSON serializes
 * once per idle window instead of every tick. `flushPendingCanvasWrite` must
 * run on pagehide/beforeunload so a closed tab never loses trailing edits.
 */
export function createDebouncedCanvasStorage(getBase: () => CanvasStateStorage | undefined): CanvasStateStorage {
  installCanvasPersistenceLifecycleFlush();
  const resolve = () => {
    try {
      const base = getBase();
      if (base) storageRef = base;
      return base;
    } catch {
      return undefined;
    }
  };
  const scopedName = (name: string) =>
    name === CANVAS_STORAGE_KEY ? canvasStorageKeyForScope(activeCanvasScope) : name;
  return {
    getItem(name) {
      const base = resolve();
      try {
        return base?.getItem(scopedName(name)) ?? null;
      } catch {
        return null;
      }
    },
    setItem(name, value) {
      // Bind the underlying storage now so the trailing-flush (which runs
      // outside the getter's own call stack) has a target to write to.
      resolve();
      pendingWrite = { name: scopedName(name), value };
      if (flushTimer !== null) clearTimeout(flushTimer);
      flushTimer = setTimeout(() => {
        flushTimer = null;
        flushPendingCanvasWrite();
      }, WRITE_DEBOUNCE_MS);
    },
    removeItem(name) {
      pendingWrite = null;
      if (flushTimer !== null) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      try {
        resolve()?.removeItem(scopedName(name));
      } catch {
        /* storage unavailable — nothing to clear */
      }
    },
  };
}

/** Cancel a queued autosave without writing it (used by backup import/wipe). */
export function discardPendingCanvasWrite(): void {
  pendingWrite = null;
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
}

/** Write the pending snapshot now (pagehide / beforeunload / test seam). */
export function flushPendingCanvasWrite(): void {
  const write = pendingWrite;
  pendingWrite = null;
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (!write || !storageRef) return;
  try {
    storageRef.setItem(write.name, write.value);
  } catch {
    /* quota or private mode: dropping the write is safer than crashing */
  }
}
