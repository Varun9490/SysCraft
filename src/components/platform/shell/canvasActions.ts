'use client';

/**
 * Canvas action catalog and deep-link parsing.
 *
 * Dependency-free on purpose: the global shell may build/search these actions
 * without importing the canvas store, seedResources, React Flow, or Dexie.
 * Execution lives in CleanWorkspaceShell, which owns the stores and events.
 */

export const CANVAS_ACTION_PARAM = "action";
export const CANVAS_ADD_PARAM = "add";
export const CANVAS_ACTION_EVENT = "syscraft:canvas-action";
export const CANVAS_ADD_EVENT = "syscraft:canvas-add";
export const CANVAS_PATH = "/canvas";

export type CanvasActionGroup =
  | "Canvas"
  | "Simulation"
  | "Chaos"
  | "Panels"
  | "Export"
  | "Review";

export interface CanvasActionDef {
  id: string;
  label: string;
  description: string;
  group: CanvasActionGroup;
  keywords: readonly string[];
}

/** Workspace panels are real dialogs mounted by CleanWorkspaceShell. */
export const CANVAS_PANELS = [
  { id: "workbench", label: "Design Workbench", hint: "6-step interview flow" },
  { id: "telemetry", label: "Telemetry", hint: "Live node metrics & SLOs" },
  { id: "traces", label: "Trace Waterfall", hint: "OTel-style request spans" },
  { id: "postmortem", label: "Post-mortem", hint: "RCA report generator" },
  { id: "iac", label: "IaC Export", hint: "Terraform · Docker · K8s" },
  { id: "studio", label: "Custom Studio", hint: "Design your own primitives" },
  { id: "arena", label: "Incident Arena", hint: "Timed chaos drills" },
  { id: "sims", label: "Internal Sims", hint: "B-Tree · Raft · hashing · tokens" },
  { id: "costs", label: "Cost Analysis", hint: "Live spend by node and replica" },
] as const satisfies readonly { id: string; label: string; hint: string }[];

export type CanvasPanelId = (typeof CANVAS_PANELS)[number]["id"];

function panelActionId(panel: CanvasPanelId): `open-panel-${CanvasPanelId}` {
  return `open-panel-${panel}`;
}

export const CANVAS_ACTIONS = [
  {
    id: "open-canvas",
    label: "Open Canvas",
    description: "Go to the freeform architecture workspace",
    group: "Canvas",
    keywords: ["canvas", "workspace", "design", "open"],
  },
  {
    id: "reset-canvas",
    label: "Reset Canvas",
    description: "Clear the current topology and chaos state",
    group: "Canvas",
    keywords: ["reset", "clear", "empty", "new design"],
  },
  {
    id: "auto-layout",
    label: "Auto-layout Canvas",
    description: "Arrange the topology with dagre",
    group: "Canvas",
    keywords: ["layout", "arrange", "tidy", "dagre", "organize"],
  },
  {
    id: "toggle-simulation",
    label: "Run / Pause Simulation",
    description: "Start or pause the live traffic simulation",
    group: "Simulation",
    keywords: ["run", "pause", "simulation", "simulate", "start", "stop", "play"],
  },
  {
    id: "spike-traffic",
    label: "Spike Traffic",
    description: "Inject a flash-crowd traffic surge",
    group: "Chaos",
    keywords: ["spike", "traffic", "surge", "flash crowd", "load", "burst"],
  },
  {
    id: "kill-api-node",
    label: "Kill API Node",
    description: "Fail the selected (or first API) node at ~10% capacity",
    group: "Chaos",
    keywords: ["kill", "fail", "node", "api", "outage", "dependency down"],
  },
  {
    id: "simulate-attack",
    label: "Simulate Attack",
    description: "Inject packet loss on the request path",
    group: "Chaos",
    keywords: ["attack", "security", "packet loss", "threat", "ddos", "intrusion"],
  },
  {
    id: "clear-chaos",
    label: "Clear Chaos",
    description: "Remove all injected faults and return to the baseline",
    group: "Chaos",
    keywords: ["clear", "stop", "heal", "recover", "restore", "fix", "chaos"],
  },
  ...CANVAS_PANELS.map((panel) => ({
    id: panelActionId(panel.id),
    label: `Open ${panel.label}`,
    description: `${panel.label} — ${panel.hint}`,
    group: "Panels" as const,
    keywords: ["open", "panel", "tool", panel.id, panel.label, panel.hint],
  })),
  {
    id: "share-design",
    label: "Share Design",
    description: "Copy a read-only /s share link to the clipboard",
    group: "Export",
    keywords: ["share", "copy", "link", "url", "collaborate"],
  },
  {
    id: "export-design",
    label: "Export Design",
    description: "Download the topology as a .syscraft.json file",
    group: "Export",
    keywords: ["export", "download", "json", "backup", "design"],
  },
  {
    id: "export-iac",
    label: "Export IaC",
    description: "Open Terraform / Docker / K8s export",
    group: "Export",
    keywords: ["export", "iac", "terraform", "docker", "kubernetes", "yaml"],
  },
  {
    id: "design-doctor",
    label: "Design Doctor",
    description: "Audit the architecture with 14 static rules",
    group: "Review",
    keywords: ["doctor", "audit", "lint", "review", "rules"],
  },
  {
    id: "outline-mode",
    label: "Outline Mode",
    description: "Open the keyboard and screen-reader editor",
    group: "Review",
    keywords: ["outline", "accessibility", "keyboard", "editor", "table"],
  },
  {
    id: "k8s-view",
    label: "Expand to Kubernetes",
    description: "Expand the selected service (or first service) into pods",
    group: "Review",
    keywords: ["k8s", "kubernetes", "pods", "expand", "service", "mesh"],
  },
] as const satisfies readonly CanvasActionDef[];

export type CanvasActionId = (typeof CANVAS_ACTIONS)[number]["id"];

const ACTION_IDS = new Set<string>(CANVAS_ACTIONS.map((action) => action.id));
const PANEL_IDS = new Set<string>(CANVAS_PANELS.map((panel) => panel.id));

/** Narrow an untrusted string to a known action without throwing. */
export function isCanvasActionId(value: unknown): value is CanvasActionId {
  return typeof value === "string" && ACTION_IDS.has(value);
}

function normalizeActionId(raw: string | null | undefined): CanvasActionId | null {
  if (typeof raw !== "string") return null;
  const candidate = raw.trim().toLowerCase();
  if (!candidate || candidate.length > 64) return null;
  return isCanvasActionId(candidate) ? candidate : null;
}

/** Resolve `open-panel-<id>` actions to the panel id mounted by the workspace. */
export function parseCanvasPanelAction(id: CanvasActionId | string): CanvasPanelId | null {
  const prefix = "open-panel-";
  if (typeof id !== "string" || !id.startsWith(prefix)) return null;
  const candidate = id.slice(prefix.length);
  return PANEL_IDS.has(candidate) ? (candidate as CanvasPanelId) : null;
}

export function parseCanvasActionId(raw: string | null | undefined): CanvasActionId | null {
  return normalizeActionId(raw);
}

/** Parse `?action=` from a query string. Unknown or malformed input -> null. */
export function parseCanvasActionFromSearch(search: string): CanvasActionId | null {
  if (typeof search !== "string" || !search) return null;
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  } catch {
    return null;
  }
  return normalizeActionId(params.get(CANVAS_ACTION_PARAM));
}

/** Parse a canvas action out of an internal href such as `/canvas?action=reset-canvas`. */
export function parseCanvasActionFromHref(href: string): CanvasActionId | null {
  if (typeof href !== "string" || !href.startsWith(`${CANVAS_PATH}?`)) return null;
  const question = href.indexOf("?");
  return parseCanvasActionFromSearch(question >= 0 ? href.slice(question + 1) : "");
}

export function buildCanvasActionHref(id: CanvasActionId): string {
  return `${CANVAS_PATH}?${CANVAS_ACTION_PARAM}=${encodeURIComponent(id)}`;
}

/** Parse `?add=resource_a,resource_b` without importing the primitive registry. */
export function parseCanvasAddFromHref(href: string): string[] {
  if (typeof href !== "string" || !href.startsWith(`${CANVAS_PATH}?`)) return [];
  const question = href.indexOf("?");
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(question >= 0 ? href.slice(question + 1) : "");
  } catch {
    return [];
  }
  const raw = params.get(CANVAS_ADD_PARAM);
  if (!raw) return [];
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const piece of raw.split(",")) {
    const id = piece.trim();
    if (!id || id.length > 64 || seen.has(id) || !/^[a-z0-9_-]+$/i.test(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

export function isCanvasHref(href: string): boolean {
  return (
    typeof href === "string" &&
    (href === CANVAS_PATH ||
      href.startsWith(`${CANVAS_PATH}?`) ||
      href.startsWith(`${CANVAS_PATH}#`))
  );
}

/** Ask the mounted workspace to run an action (used when already on /canvas). */
export function dispatchCanvasAction(id: CanvasActionId): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(CANVAS_ACTION_EVENT, { detail: { action: id } }));
  } catch {
    /* custom events unavailable — navigation still handles the action */
  }
}

/** Ask the mounted workspace to drop primitives (same-page palette result). */
export function dispatchCanvasAdd(ids: readonly string[]): void {
  if (typeof window === "undefined" || ids.length === 0) return;
  try {
    window.dispatchEvent(new CustomEvent(CANVAS_ADD_EVENT, { detail: { ids: [...ids] } }));
  } catch {
    /* custom events unavailable — navigation still handles the deep link */
  }
}
