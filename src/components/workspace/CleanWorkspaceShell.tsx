'use client';

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  ArrowRight,
  BookOpen,
  Brain,
  Cpu,
  FileCode2,
  FileText,
  Flame,
  FlaskConical,
  GraduationCap,
  Gauge,
  HelpCircle,
  Layers,
  ListChecks,
  Menu,
  Pause,
  PenSquare,
  Play,
  RotateCcw,
  Search,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Swords,
  Volume2,
  VolumeX,
  Waves,
  Zap,
} from "@/components/ui/icons";
import { SysCraftCanvas } from "@/components/canvas/SysCraftCanvas";
import { ConnectionInspector } from "@/components/canvas/ConnectionInspector";
import { CanvasErrorBoundary } from "@/components/canvas/CanvasErrorBoundary";
import { flushPendingCanvasWrite } from "@/store/canvasPersistence";
import { CostAnalysisPanel } from "@/components/canvas/CostAnalysisPanel";
import { InternalSimModal } from "@/components/canvas/InternalSimModal";
import { NodeInspector } from "@/components/canvas/NodeInspector";
import { RedTeamPanel } from "@/components/canvas/RedTeamPanel";
import { RoomSession } from "@/components/room/RoomSession";
import { IncidentArena } from "@/components/games/IncidentArena";
import {
  CANVAS_ACTION_EVENT,
  CANVAS_ACTION_PARAM,
  CANVAS_ADD_EVENT,
  CANVAS_PANELS,
  parseCanvasActionFromSearch,
  parseCanvasActionId,
  parseCanvasPanelAction,
  type CanvasActionId,
  type CanvasPanelId,
} from "@/components/platform/shell/canvasActions";
import { LogoMark } from "@/components/nav/SiteHeader";
import { BlueprintsPanel } from "@/components/shell/BlueprintsPanel";
import { ResourcesPanel } from "@/components/shell/ResourcesPanel";
import { SoundBridge } from "@/components/shell/SoundBridge";
import { IaCExportModal } from "@/components/studio/IaCExportModal";
import { ThreatModelPanel } from "@/components/studio/ThreatModelPanel";
import { CustomResourceStudio } from "@/components/studio/CustomResourceStudio";
import { PacketXRayDrawer } from "@/components/telemetry/PacketXRayDrawer";
import { PostMortemModal } from "@/components/telemetry/PostMortemModal";
import { TelemetryDrawer } from "@/components/telemetry/TelemetryDrawer";
import { TimeTravelScrubber } from "@/components/telemetry/TimeTravelScrubber";
import { TraceWaterfallModal } from "@/components/telemetry/TraceWaterfallModal";
import { DesignWorkbench } from "@/components/workbench/DesignWorkbench";
import { SocraticReviewer } from "@/components/workbench/SocraticReviewer";
import { BLUEPRINTS } from "@/data/blueprints";
import { CONTENT_COUNTS } from "@/data/contentManifest";
import { ENCYCLOPEDIA_MODULES } from "@/data/encyclopediaData";
import { isSoundEnabled, playToggle, setSoundEnabled } from "@/engine/soundEngine";
import { useCanvasStore } from "@/store/useCanvasStore";
import { simulationStatusLabel, useSimStore } from "@/store/useSimStore";
import {
  buildSceneFileJson,
  encodeSceneShare,
  type PersistedCanvasState,
} from "@/store/canvasPersistence";

type PanelId = CanvasPanelId;
/** Red Team is a workspace-local panel: the shared action catalog stays owned by Shell. */
type WorkspacePanelId = PanelId | "redteam" | "critic";

const WORKSPACE_PANEL_IDS: ReadonlySet<string> = new Set<string>([
  ...CANVAS_PANELS.map((panel) => panel.id),
  "redteam",
  "critic",
]);

type TabId = "resources" | "blueprints" | "learn" | "tools";

/** A user-initiated canvas request that may need to wait for topology restore. */
type PendingCanvasRequest =
  | { kind: "action"; id: CanvasActionId }
  | { kind: "add"; ids: string[] };

/** Open the one global palette mounted by the root layout. */
function openGlobalSearch(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("syscraft:open-search"));
}

const DIFFICULTY_TONE: Record<string, string> = {
  foundations: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  intermediate: "border-sky-500/30 bg-sky-500/10 text-sky-300",
  advanced: "border-amber-500/30 bg-amber-500/10 text-amber-300",
};

function downloadTextFile(filename: string, text: string, mime = "application/json"): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function slugifySceneName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "untitled";
}

/** Same bounded codec and custom-resource policy as the canvas Share action. */
function workspaceSceneState(): PersistedCanvasState {
  const state = useCanvasStore.getState();
  return {
    nodes: state.nodes,
    edges: state.edges,
    sceneName: state.sceneName,
    edgeStyle: state.edgeStyle,
    semanticZoomLevel: state.semanticZoomLevel,
  };
}

function announceWorkspaceScene(message: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("syscraft:scene-notice", { detail: { message } }));
}

function copyShareLink(): void {
  if (typeof window === "undefined") return;
  const result = encodeSceneShare(workspaceSceneState());
  if (!result.ok || !result.encoded) {
    // Oversized scenes fall back to the canonical JSON file, never a huge URL.
    try {
      const state = useCanvasStore.getState();
      const json = buildSceneFileJson(workspaceSceneState());
      downloadTextFile(`syscraft-${slugifySceneName(state.sceneName)}.syscraft.json`, json);
      announceWorkspaceScene(
        `${result.reason ?? "This scene could not be shared."} A JSON file was exported instead.`,
      );
    } catch {
      announceWorkspaceScene(result.reason ?? "This scene could not be shared.");
    }
    return;
  }
  const url = `${window.location.origin}/s#${result.encoded}`;
  const kb = (url.length / 1024).toFixed(1);
  const customNote = result.envelope && result.envelope.customResourceIds.length > 0
    ? " Custom primitives are id-only — definitions are not in the link."
    : "";
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(url).then(
      () => announceWorkspaceScene(`Share link copied (${kb} KB).${customNote}`),
      () => announceWorkspaceScene(`Share link is ${kb} KB — clipboard was blocked.${customNote}`),
    );
  } else {
    announceWorkspaceScene(`Share link is ${kb} KB — clipboard unavailable.${customNote}`);
  }
}

/** API-ish primitives that make a sensible default target for "Kill API Node". */
const API_NODE_RESOURCE_IDS = new Set([
  "api_gateway",
  "rest_service",
  "serverless_function",
  "ingress_controller",
  "kube_ingress_gateway",
]);

function SimMetrics() {
  const running = useSimStore((s) => s.running);
  const started = useSimStore((s) => s.started);
  const paused = useSimStore((s) => s.paused);
  const status = simulationStatusLabel(started, running, paused);
  const rps = useSimStore((s) => s.requestRps);
  const p99 = useSimStore((s) => s.worstNodeP99Ms);
  const errorRate = useSimStore((s) => s.requestErrorRate);
  const cost = useSimStore((s) => s.totalCostPerHourUsd);

  const errorTone = errorRate >= 0.05 ? "text-red-400" : errorRate >= 0.01 ? "text-amber-300" : "text-emerald-300";
  const statusTitle =
    status === "stopped"
      ? "Simulation stopped — no live telemetry"
      : status === "paused"
        ? "Simulation paused with engine state retained"
        : "Simulation running live";

  return (
    <div
      className="hidden items-center gap-3 text-[12px] tabular-nums text-zinc-400 xl:flex"
      aria-label="Live simulation summary"
    >
      <span className="inline-flex items-center gap-1.5" title={statusTitle}>
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            status === "live" ? "animate-pulse bg-emerald-400" : status === "paused" ? "bg-amber-400" : "bg-zinc-600"
          }`}
        />
        <span className="capitalize text-zinc-300">{status}</span>
      </span>
      <span title="accepted req/s is entry admission, before downstream outcomes">
        <span className="text-zinc-500">req/s </span>
        {rps >= 1000 ? `${(rps / 1000).toFixed(1)}k` : rps.toFixed(0)}
      </span>
      <span title="Worst per-node p99 — not an end-to-end request percentile">
        <span className="text-zinc-500">p99 </span>
        {p99.toFixed(0)}ms
      </span>
      <span className={errorTone} title="Unique entry/path failure rate: demand minus terminal and cache-hit service">
        <span className="text-zinc-500">err </span>
        {(errorRate * 100).toFixed(2)}%
      </span>
      <span title="Estimated spend per hour at current replicas and load">
        <span className="text-zinc-500">cost </span>${cost.toFixed(2)}/h
      </span>
    </div>
  );
}

function LearnPanel({ onOpenModule }: { onOpenModule: (moduleId: string) => void }) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return ENCYCLOPEDIA_MODULES;
    return ENCYCLOPEDIA_MODULES.filter(
      (m) => m.title.toLowerCase().includes(q) || m.summary.toLowerCase().includes(q),
    );
  }, [query]);

  return (
    <div className="h-full overflow-y-auto overscroll-contain bg-zinc-950/60">
      <div className="sticky top-0 z-10 border-b border-zinc-800/60 bg-zinc-950/90 px-3 py-2 backdrop-blur">
        <div className="relative">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${ENCYCLOPEDIA_MODULES.length} concept modules…`}
            className="w-full rounded-lg border border-zinc-800 bg-zinc-900/70 py-2 pl-8 pr-3 text-[13px] text-zinc-200 outline-none transition-colors placeholder:text-zinc-600 focus:border-zinc-600"
          />
        </div>
      </div>

      <div className="px-2 py-2">
        {filtered.map((module) => (
          <button
            key={module.id}
            type="button"
            onClick={() => onOpenModule(module.id)}
            className="group flex w-full flex-col gap-1 rounded-lg px-2.5 py-2.5 text-left transition-colors hover:bg-zinc-800/70"
          >
            <span className="flex items-center justify-between gap-2">
              <span className="truncate text-[13px] font-medium text-zinc-200">{module.title}</span>
              <span
                className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium capitalize ${
                  DIFFICULTY_TONE[module.difficulty] ?? DIFFICULTY_TONE.foundations
                }`}
              >
                {module.difficulty}
              </span>
            </span>
            <span className="line-clamp-2 text-[11.5px] leading-relaxed text-zinc-500">{module.summary}</span>
          </button>
        ))}
        {filtered.length === 0 && (
          <p className="px-3 py-6 text-center text-[12px] text-zinc-500">No modules match “{query}”.</p>
        )}
      </div>

      <div className="sticky bottom-0 z-10 border-t border-zinc-800/70 bg-zinc-950/90 p-2 backdrop-blur">
        <Link
          href="/learn"
          className="group flex items-center gap-2.5 rounded-lg px-2.5 py-2 transition-colors hover:bg-zinc-800/70"
        >
          <BookOpen size={14} className="text-violet-300" />
          <span className="flex-1 text-[12.5px] text-zinc-300">Follow the learning path</span>
          <ArrowRight size={13} className="text-zinc-600 transition-transform group-hover:translate-x-0.5" />
        </Link>
        <Link
          href="/labs"
          className="group flex items-center gap-2.5 rounded-lg px-2.5 py-2 transition-colors hover:bg-zinc-800/70"
        >
          <FlaskConical size={14} className="text-amber-300" />
          <span className="flex-1 text-[12.5px] text-zinc-300">Practice in {CONTENT_COUNTS.labs} labs</span>
          <ArrowRight size={13} className="text-zinc-600 transition-transform group-hover:translate-x-0.5" />
        </Link>
      </div>
    </div>
  );
}

const TOOL_PANELS: Array<{
  id: WorkspacePanelId;
  label: string;
  description: string;
  Icon: typeof Activity;
}> = [
  { id: "redteam", label: "Canvas Red Team", description: "7 attacks vs your topology", Icon: Swords },
  { id: "critic", label: "BYOK Staff Reviewer", description: "Opt-in, 2–3 topology questions", Icon: Brain },
  { id: "workbench", label: "Design Workbench", description: "6-step interview flow", Icon: PenSquare },
  { id: "telemetry", label: "Telemetry", description: "Live node metrics & SLOs", Icon: Activity },
  { id: "traces", label: "Trace Waterfall", description: "OTel-style request spans", Icon: Waves },
  { id: "postmortem", label: "Post-mortem", description: "RCA report generator", Icon: FileText },
  { id: "iac", label: "IaC Export", description: "Terraform · Docker · K8s", Icon: FileCode2 },
  { id: "studio", label: "Custom Studio", description: "Design your own primitives", Icon: Sparkles },
  { id: "arena", label: "Incident Arena", description: `${CONTENT_COUNTS.chaosDrills} timed chaos drills`, Icon: Swords },
  { id: "sims", label: "Internal Sims", description: "B-Tree · Raft · hashing · tokens", Icon: Cpu },
  { id: "costs", label: "Cost Analysis", description: "Your price × replicas, live idle spend", Icon: Gauge },
];

function ToolsPanel({ onOpenPanel }: { onOpenPanel: (id: WorkspacePanelId) => void }) {
  return (
    <div className="h-full overflow-y-auto overscroll-contain p-3">
      <div className="grid grid-cols-2 gap-2">
        {TOOL_PANELS.map(({ id, label, description, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => onOpenPanel(id)}
            className="flex flex-col gap-2 rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-3 text-left transition-colors hover:border-zinc-700 hover:bg-zinc-800/60"
          >
            <Icon size={16} className="text-sky-300" />
            <span>
              <span className="block text-[12.5px] font-medium text-zinc-200">{label}</span>
              <span className="mt-0.5 block text-[10.5px] leading-relaxed text-zinc-500">{description}</span>
            </span>
          </button>
        ))}
      </div>
      <p className="mt-4 px-1 text-[10.5px] uppercase tracking-[0.14em] text-zinc-600">Canvas tools</p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => useCanvasStore.getState().setDoctorOpen(true)}
          className="flex flex-col gap-2 rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-3 text-left transition-colors hover:border-amber-500/40 hover:bg-zinc-800/60"
        >
          <HelpCircle size={16} className="text-amber-300" />
          <span>
            <span className="block text-[12.5px] font-medium text-zinc-200">Design Doctor</span>
            <span className="mt-0.5 block text-[10.5px] leading-relaxed text-zinc-500">14 static architecture rules [d]</span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => useCanvasStore.getState().setOutlineMode(true)}
          className="flex flex-col gap-2 rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-3 text-left transition-colors hover:border-violet-500/40 hover:bg-zinc-800/60"
        >
          <ListChecks size={16} className="text-violet-300" />
          <span>
            <span className="block text-[12.5px] font-medium text-zinc-200">Outline Mode</span>
            <span className="mt-0.5 block text-[10.5px] leading-relaxed text-zinc-500">Keyboard & screen-reader editor [o]</span>
          </span>
        </button>
      </div>
      <p className="mt-4 px-1 text-[10.5px] uppercase tracking-[0.14em] text-zinc-600">Learn & practice</p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <Link
          href="/labs"
          className="flex flex-col gap-2 rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-3 transition-colors hover:border-zinc-700 hover:bg-zinc-800/60"
        >
          <FlaskConical size={16} className="text-amber-300" />
          <span className="text-[12.5px] font-medium text-zinc-200">Guided Labs</span>
        </Link>
        <Link
          href="/learn"
          className="flex flex-col gap-2 rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-3 transition-colors hover:border-zinc-700 hover:bg-zinc-800/60"
        >
          <BookOpen size={16} className="text-violet-300" />
          <span className="text-[12.5px] font-medium text-zinc-200">Learning Path</span>
        </Link>
        <Link
          href="/practice"
          className="flex flex-col gap-2 rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-3 transition-colors hover:border-zinc-700 hover:bg-zinc-800/60"
        >
          <GraduationCap size={16} className="text-emerald-300" />
          <span className="text-[12.5px] font-medium text-zinc-200">Spaced Review</span>
        </Link>
        <Link
          href="/play"
          className="flex flex-col gap-2 rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-3 transition-colors hover:border-zinc-700 hover:bg-zinc-800/60"
        >
          <Swords size={16} className="text-sky-300" />
          <span className="text-[12.5px] font-medium text-zinc-200">Play Modes</span>
        </Link>
        <Link
          href="/explainers"
          className="flex flex-col gap-2 rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-3 transition-colors hover:border-zinc-700 hover:bg-zinc-800/60"
        >
          <Waves size={16} className="text-violet-300" />
          <span className="text-[12.5px] font-medium text-zinc-200">Animated Explainers</span>
        </Link>
        <Link
          href="/survival"
          className="flex flex-col gap-2 rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-3 transition-colors hover:border-zinc-700 hover:bg-zinc-800/60"
        >
          <Flame size={16} className="text-emerald-300" />
          <span className="text-[12.5px] font-medium text-zinc-200">Server Survival</span>
        </Link>
      </div>
      <p className="mt-4 px-1 text-[10.5px] uppercase tracking-[0.14em] text-zinc-600">Architect & Enterprise</p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <Link
          href="/cloud"
          className="flex flex-col gap-2 rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-3 transition-colors hover:border-zinc-700 hover:bg-zinc-800/60"
        >
          <Layers size={16} className="text-sky-300" />
          <span className="text-[12.5px] font-medium text-zinc-200">AWS, Cloudflare & K8s Visualizers</span>
        </Link>
        <Link
          href="/security"
          className="flex flex-col gap-2 rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-3 transition-colors hover:border-zinc-700 hover:bg-zinc-800/60"
        >
          <Shield size={16} className="text-red-300" />
          <span className="text-[12.5px] font-medium text-zinc-200">Security & Live CVE Scanner</span>
        </Link>
        <Link
          href="/plugins"
          className="flex flex-col gap-2 rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-3 transition-colors hover:border-zinc-700 hover:bg-zinc-800/60"
        >
          <Sparkles size={16} className="text-violet-300" />
          <span className="text-[12.5px] font-medium text-zinc-200">Architecture Plugins & Rule Studio</span>
        </Link>
        <Link
          href="/enterprise"
          className="flex flex-col gap-2 rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-3 transition-colors hover:border-zinc-700 hover:bg-zinc-800/60"
        >
          <GraduationCap size={16} className="text-emerald-300" />
          <span className="text-[12.5px] font-medium text-zinc-200">Enterprise L&D, ADRs & SLA Calculator</span>
        </Link>
      </div>
    </div>
  );
}

export default function CleanWorkspaceShell() {
  const router = useRouter();
  const [tab, setTab] = useState<TabId>("resources");
  const [panel, setPanel] = useState<WorkspacePanelId | null>(null);
  const [sceneNotice, setSceneNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [xRayOpen, setXRayOpen] = useState(false);
  const [transportOpen, setTransportOpen] = useState(false);
  const [soundOn, setSoundOn] = useState(() =>
    typeof window === 'undefined' ? true : isSoundEnabled(),
  );
  // Client-only component (dynamic ssr:false): reading matchMedia in the lazy
  // initializer avoids a one-frame flash of the 300px rail on phones.
  const [railOpen, setRailOpen] = useState(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true;
    return !window.matchMedia("(max-width: 1023px)").matches;
  });
  const [railWidth, setRailWidth] = useState(() => {
    if (typeof window === "undefined") return 300;
    const stored = Number(window.localStorage?.getItem("syscraft.railWidth"));
    return Number.isFinite(stored) && stored >= 220 && stored <= 520 ? stored : 300;
  });
  const resizeRef = useRef<{ startX: number; startW: number; currentW?: number } | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [isCompact, setIsCompact] = useState(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia("(max-width: 1023px)").matches;
  });
  const selectedNodeId = useCanvasStore((s) => s.selectedNodeId);
  const sceneName = useCanvasStore((s) => s.sceneName);
  // Requests that arrived before `hydrated` flipped. Replayed once the
  // persisted topology (and any blueprint handoff) is in place.
  const pendingRequestsRef = useRef<PendingCanvasRequest[]>([]);

  /**
   * `/canvas?action=...` executor. Everything here is a user-initiated state
   * change through the existing stores/events — no React Flow node is ever
   * mutated at simulation tick rate.
   */
  const applyCanvasAction = useCallback((id: CanvasActionId) => {
    if (typeof window === "undefined") return;
    const sim = useSimStore.getState();
    const canvas = useCanvasStore.getState();

    // Panel commands are registered in canvasActions too, so the global palette
    // can open every real workspace dialog without a second command catalog.
    const panelId = parseCanvasPanelAction(id);
    if (panelId) {
      setPanel(panelId);
      return;
    }

    const ensureRunning = () => {
      if (!useSimStore.getState().running) {
        useSimStore.getState().startSimulation(() => useCanvasStore.getState().toGraphTopology());
      }
    };

    switch (id) {
      case "open-canvas":
        // The workspace is already open; nothing else to do.
        break;
      case "toggle-simulation":
        // Pause keeps queues/cache/circuits/tick; only an explicit reset tears
        // the session down destructively.
        if (sim.running) {
          sim.pauseSimulation();
        } else if (sim.started) {
          sim.resumeSimulation();
        } else {
          sim.startSimulation(() => useCanvasStore.getState().toGraphTopology());
        }
        playToggle(!sim.running);
        break;
      case "reset-canvas":
        sim.clearChaos();
        if (sim.started) sim.stopSimulation();
        canvas.clearCanvas();
        break;
      case "spike-traffic":
        sim.setChaos({
          active: true,
          kind: "traffic_surge",
          capacityPenalty: 0,
          latencyPenaltyMs: 0,
          targetNodeIds: [],
          targetRegion: null,
          startedAtTick: sim.tick,
        });
        ensureRunning();
        break;
      case "kill-api-node": {
        const selected = canvas.selectedNodeId
          ? canvas.nodes.find((node) => node.id === canvas.selectedNodeId)
          : undefined;
        const target =
          selected ??
          canvas.nodes.find((node) => API_NODE_RESOURCE_IDS.has(String(node.data.resourceId))) ??
          canvas.nodes[0];
        sim.setChaos({
          active: true,
          kind: "dependency_down",
          capacityPenalty: 0.9,
          latencyPenaltyMs: 0,
          targetNodeIds: target ? [target.id] : [],
          targetRegion: null,
          startedAtTick: sim.tick,
        });
        ensureRunning();
        break;
      }
      case "simulate-attack":
        sim.setChaos({
          active: true,
          kind: "packet_loss",
          capacityPenalty: 0.35,
          latencyPenaltyMs: 120,
          targetNodeIds: [],
          targetRegion: null,
          startedAtTick: sim.tick,
        });
        ensureRunning();
        break;
      case "clear-chaos":
        sim.clearChaos();
        break;
      case "share-design":
        copyShareLink();
        break;
      case "export-design":
        downloadTextFile(
          `syscraft-${slugifySceneName(canvas.sceneName)}.syscraft.json`,
          canvas.exportDesignJson(),
        );
        break;
      case "export-iac":
        setPanel("iac");
        break;
      case "design-doctor":
        canvas.setDoctorOpen(true);
        break;
      case "outline-mode":
        canvas.setOutlineMode(true);
        break;
      case "auto-layout":
        window.dispatchEvent(new CustomEvent("syscraft:auto-layout"));
        break;
      case "k8s-view": {
        const candidate =
          canvas.nodes.find((node) => node.id === canvas.selectedNodeId) ??
          canvas.nodes.find((node) =>
            ["rest_service", "serverless_function", "background_worker"].includes(String(node.data.resourceId)),
          );
        if (candidate) canvas.expandToKubernetes(candidate.id);
        break;
      }
      default:
        // Unknown actions fail safely: no state change and no throw.
        break;
    }
  }, []);

  const applyCanvasAdd = useCallback((ids: string[]) => {
    if (typeof window === "undefined") return;
    const store = useCanvasStore.getState();
    const count = store.nodes.length;
    ids.forEach((resourceId, index) => {
      const offset = (count + index) % 8;
      store.addNode(resourceId, { x: 120 + offset * 48, y: 120 + offset * 36 });
    });
    useCanvasStore.setState((state) => ({ fitViewNonce: state.fitViewNonce + 1 }));
    if (!useSimStore.getState().running) {
      useSimStore.getState().startSimulation(() => useCanvasStore.getState().toGraphTopology());
    }
  }, []);

  const applyCanvasRequest = useCallback(
    (request: PendingCanvasRequest) => {
      if (request.kind === "action") applyCanvasAction(request.id);
      else applyCanvasAdd(request.ids);
    },
    [applyCanvasAction, applyCanvasAdd],
  );

  /**
   * Gate every event-dispatched canvas request on topology hydration. Before
   * `hydrated` flips, the store is empty or about to be overwritten by the
   * rehydrate/blueprint handoff: acting now can lose additions or let a reset
   * be undone by a late restore. Queue and replay after hydration instead.
   * This only runs on explicit user events — never on a simulation tick — so
   * React Flow nodes are never mutated at tick rate.
   */
  const runOrQueueCanvasRequest = useCallback(
    (request: PendingCanvasRequest) => {
      if (typeof window === "undefined") return;
      if (!useCanvasStore.getState().hydrated) {
        pendingRequestsRef.current.push(request);
        return;
      }
      applyCanvasRequest(request);
    },
    [applyCanvasRequest],
  );

  /** Replay queued requests in arrival order, once after hydration completes. */
  const flushPendingCanvasRequests = useCallback(() => {
    const pending = pendingRequestsRef.current;
    pendingRequestsRef.current = [];
    pending.forEach(applyCanvasRequest);
  }, [applyCanvasRequest]);

  const runInitialCanvasAction = useCallback(() => {
    if (typeof window === "undefined") return;
    const action = parseCanvasActionFromSearch(window.location.search);
    if (!action) return;
    applyCanvasAction(action);
    // Consume the command so a refresh or Back navigation cannot replay a
    // destructive action (reset, chaos) against the restored topology.
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.has(CANVAS_ACTION_PARAM)) {
        params.delete(CANVAS_ACTION_PARAM);
        const query = params.toString();
        window.history.replaceState(
          null,
          "",
          `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`,
        );
      }
    } catch {
      /* history unavailable — the action still ran */
    }
  }, [applyCanvasAction]);

  // The global palette dispatches this when a canvas action is chosen while
  // the workspace is already mounted (a same-page query push would be inert).
  // Route it through the hydration gate like the initial ?action= request.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onAction = (event: Event) => {
      const detail = (event as CustomEvent<{ action?: unknown }>).detail;
      const action = parseCanvasActionId(typeof detail?.action === "string" ? detail.action : null);
      if (action) runOrQueueCanvasRequest({ kind: "action", id: action });
    };
    window.addEventListener(CANVAS_ACTION_EVENT, onAction);
    return () => window.removeEventListener(CANVAS_ACTION_EVENT, onAction);
  }, [runOrQueueCanvasRequest]);

  // The global palette also serves primitive search results. On /canvas they
  // must add nodes in place: a same-page ?add= query would not re-run the
  // deep-link effect in SysCraftCanvas once the workspace is already mounted.
  // The hydration gate keeps those additions from being overwritten by the
  // persisted topology restoring a moment later.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onAdd = (event: Event) => {
      const detail = (event as CustomEvent<{ ids?: unknown }>).detail;
      const raw = Array.isArray(detail?.ids) ? detail.ids : [];
      const ids = raw.filter(
        (id): id is string => typeof id === "string" && id.length > 0 && id.length <= 64,
      );
      if (ids.length === 0) return;
      runOrQueueCanvasRequest({ kind: "add", ids });
    };
    window.addEventListener(CANVAS_ADD_EVENT, onAdd);
    return () => window.removeEventListener(CANVAS_ADD_EVENT, onAdd);
  }, [runOrQueueCanvasRequest]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(max-width: 1023px)");
    const apply = () => setIsCompact(query.matches);
    apply();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time compact-viewport rail collapse; later resizes keep the user's rail state.
    if (query.matches) setRailOpen(false);
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);

  // A compact palette is a temporary drawer: close it once the learner has
  // actually put something on the canvas (or loaded a whole blueprint).
  useEffect(() => {
    const onAdded = () => {
      if (window.matchMedia("(max-width: 1023px)").matches) setRailOpen(false);
    };
    window.addEventListener("syscraft:node-added", onAdded);
    return () => window.removeEventListener("syscraft:node-added", onAdded);
  }, []);

  useEffect(() => {
    if (!transportOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setTransportOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [transportOpen]);

  useEffect(() => {
    try {
      window.localStorage?.setItem("syscraft.railWidth", String(railWidth));
    } catch {
      /* ignore */
    }
  }, [railWidth]);

  // Auto-save restore: pull the last serialized topology into the store
  // BEFORE first paint (layout effect) so returning users see their canvas,
  // never an empty one, with no onboarding flash. skipHydration is set on
  // the persist middleware precisely so this call is the single hydrate path.
  useLayoutEffect(() => {
    void Promise.resolve(useCanvasStore.persist.rehydrate())
      .then(() => {
        // A case study opened from /case-studies stashes its blueprint id here
        // so the canvas can load it AFTER the persisted topology is restored
        // (otherwise the restore overwrites the blueprint).
        // A lesson/lab "Try on canvas" or "Open on canvas" asked for a clean
        // slate: drop the restored topology BEFORE any blueprint or deep-link
        // handoff runs. Resetting after the handoff wiped the blueprint that
        // the case study had just opened.
        try {
          if (sessionStorage.getItem("syscraft:resetCanvas") === "1") {
            sessionStorage.removeItem("syscraft:resetCanvas");
            useCanvasStore.getState().replaceTopology([], []);
          }
        } catch {
          /* storage disabled */
        }

        let pendingBlueprintId: string | null = null;
        try {
          pendingBlueprintId = sessionStorage.getItem("syscraft:pendingBlueprint");
          if (pendingBlueprintId) sessionStorage.removeItem("syscraft:pendingBlueprint");
        } catch {
          /* storage disabled */
        }
        if (pendingBlueprintId) {
          const blueprint = BLUEPRINTS.find((b) => b.id === pendingBlueprintId);
          if (blueprint) useCanvasStore.getState().loadBlueprintTemplate(blueprint);
        }
        // Restored coordinates may sit off the previous viewport: refit once.
        useCanvasStore.setState((state) => ({ fitViewNonce: state.fitViewNonce + 1 }));

        // Tell the canvas the persisted topology is in place, so a wiki deep
        // link (?add=...) can drop its primitives on top of the restore
        // instead of being overwritten by it.
        useCanvasStore.getState().setHydrated(true);
        // Run a /canvas?action=... request only after the persisted topology is
        // restored, so "reset" cannot be undone by a late autosave rehydrate.
        // The deep link runs first, then any palette requests that arrived
        // during restore — that order keeps late additions from being wiped.
        runInitialCanvasAction();
        flushPendingCanvasRequests();
      })
      .catch(() => {
        /* corrupt storage already sanitised by migrate — start fresh */
        useCanvasStore.getState().setHydrated(true);
        runInitialCanvasAction();
        flushPendingCanvasRequests();
      });
  }, [runInitialCanvasAction, flushPendingCanvasRequests]);

  // Flush any debounced auto-save before the tab closes so trailing edits
  // (<=500ms old) survive an accidental refresh, the browser Back button,
  // and full tab shutdowns.
  useEffect(() => {
    const flush = () => flushPendingCanvasWrite();
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
    };
  }, []);

  useEffect(() => {
    // On compact viewports the inspector is an on-demand drawer; auto-opening
    // it over the canvas after every tap would hide the thing just edited.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- selection is owned by the store; the drawer follow is an intentional sync for wide layouts.
    if (selectedNodeId && !isCompact) setInspectorOpen(true);
  }, [selectedNodeId, isCompact]);

  // Cmd/Ctrl+K belongs to the single global palette in PlatformRuntime; this
  // listener only owns the workspace rail shortcut.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "b") {
        const target = event.target as HTMLElement | null;
        const tag = target?.tagName ?? "";
        if (tag === "INPUT" || tag === "TEXTAREA" || target?.isContentEditable) return;
        event.preventDefault();
        setRailOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const openPanel = (id: WorkspacePanelId) => {
    setPanel((current) => (current === id ? null : id));
  };

  useEffect(() => {
    const onOpenPanel = (event: Event) => {
      const detail = (event as CustomEvent<{ panel?: unknown }>).detail;
      const candidate = detail?.panel;
      if (typeof candidate === "string" && WORKSPACE_PANEL_IDS.has(candidate)) {
        setPanel(candidate as WorkspacePanelId);
      }
    };
    window.addEventListener("syscraft:open-panel", onOpenPanel);
    return () => window.removeEventListener("syscraft:open-panel", onOpenPanel);
  }, []);

  useEffect(() => {
    const onNotice = (event: Event) => {
      const message = (event as CustomEvent<{ message?: unknown }>).detail?.message;
      if (typeof message !== "string") return;
      setSceneNotice(message);
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = setTimeout(() => setSceneNotice(null), 5200);
    };
    window.addEventListener("syscraft:scene-notice", onNotice);
    return () => {
      window.removeEventListener("syscraft:scene-notice", onNotice);
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const openModule = (moduleId: string) => {
    router.push(`/wiki/${moduleId}`);
  };

  const toggleTransport = () => {
    const sim = useSimStore.getState();
    const willRun = !sim.running;
    if (willRun) {
      if (sim.started) sim.resumeSimulation();
      else sim.startSimulation(() => useCanvasStore.getState().toGraphTopology());
    } else {
      // State-retaining pause: never call destructive stop from the transport.
      sim.pauseSimulation();
    }
    playToggle(willRun);
  };

  const running = useSimStore((s) => s.running);
  const started = useSimStore((s) => s.started);
  const paused = useSimStore((s) => s.paused);
  const speed = useSimStore((s) => s.speed);
  const setSpeed = useSimStore((s) => s.setSpeed);
  const scaleFactor = useSimStore((s) => s.scaleFactor);
  const setScale = useSimStore((s) => s.setScale);

  const tabs: Array<{ id: TabId; label: string; Icon: typeof Activity }> = [
    { id: "resources", label: "Resources", Icon: Layers },
    { id: "blueprints", label: "Blueprints", Icon: Sparkles },
    { id: "learn", label: "Learn", Icon: BookOpen },
    { id: "tools", label: "Tools", Icon: Cpu },
  ];

  return (
    <main
      data-canvas-shell=""
      className="flex h-[100dvh] w-screen flex-col overflow-hidden bg-zinc-950 text-zinc-100"
    >
      <SoundBridge />

      <header className="relative z-50 flex h-12 shrink-0 items-center gap-3 border-b border-zinc-800/80 bg-zinc-950/90 px-3 backdrop-blur">
        <h1 className="sr-only">{sceneName} — architecture canvas workspace</h1>
        <Link href="/" className="flex items-center gap-2 text-zinc-200 transition-colors hover:text-zinc-50">
          <LogoMark size={20} />
          <span className="text-[13px] font-semibold tracking-tight">
            Sys<span className="text-sky-400">Craft</span>
          </span>
        </Link>
        <span className="h-4 w-px bg-zinc-800" />
        <span className="hidden max-w-[220px] truncate text-[13px] text-zinc-400 sm:inline" title="Current scene name">
          {sceneName}
        </span>

        <button
          type="button"
          onClick={() => setRailOpen((o) => !o)}
          title={railOpen ? "Hide palette [Ctrl+B]" : "Show palette [Ctrl+B]"}
          aria-expanded={railOpen}
          className={`ml-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
            railOpen ? "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100" : "bg-zinc-800/80 text-zinc-200"
          }`}
        >
          <Menu size={15} />
        </button>

        <div className="ml-auto flex items-center gap-2">
          {selectedNodeId && (
            <button
              type="button"
              onClick={() => setInspectorOpen((o) => !o)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[12px] transition-colors sm:px-2.5 ${
                inspectorOpen
                  ? "border-brass/40 bg-brass/10 text-content"
                  : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200"
              }`}
              title="Toggle node inspector"
            >
              <SlidersHorizontal size={13} />
              <span className="hidden sm:inline">Inspector</span>
            </button>
          )}

          <button
            type="button"
            onClick={openGlobalSearch}
            aria-keyshortcuts="Meta+K Control+K"
            className="hidden items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-1.5 text-[12px] text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200 lg:flex"
          >
            <Search size={13} />
            Search…
            <kbd className="rounded border border-zinc-700 bg-zinc-800/80 px-1.5 py-0.5 text-[10px] text-zinc-400">
              Ctrl K
            </kbd>
          </button>

          <SimMetrics />

          <button
            type="button"
            onClick={toggleTransport}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-semibold transition-colors ${
              running
                ? "bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
                : "bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
            }`}
            title="Run/pause simulation [space] — pause retains engine state"
          >
            {running ? <Pause size={14} /> : <Play size={14} />}
            {running ? "Pause" : paused ? "Resume" : "Run"}
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setTransportOpen((open) => !open)}
              aria-expanded={transportOpen}
              aria-label="Simulation controls"
              title="Simulation controls — DVR step, speed, load, reset, X-Ray, sound"
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                transportOpen ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              }`}
            >
              <SlidersHorizontal size={15} />
            </button>
            <AnimatePresence initial={false}>
              {transportOpen && (
                <>
                  <button
                    type="button"
                    aria-label="Close simulation controls"
                    onClick={() => setTransportOpen(false)}
                    className="fixed inset-0 z-40 cursor-default"
                    tabIndex={-1}
                  />
                  <motion.div
                    initial={{ opacity: 0, y: 8, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 6, scale: 0.97 }}
                    transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                    className="absolute right-0 top-full z-50 mt-2 w-[296px] rounded-xl border border-zinc-800 bg-zinc-950 p-3 shadow-2xl"
                  >
                    <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                      Simulation controls
                    </p>

                    <div className="flex items-center justify-between gap-2 border-b border-zinc-800/70 pb-2">
                      <span className="text-[11.5px] text-zinc-300">DVR step <span className="text-zinc-500">(50 ms frame)</span></span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => useSimStore.getState().stepBackSimulation()}
                          disabled={!started}
                          title="Step back one recorded 50ms DVR frame"
                          className="rounded-md border border-zinc-800 px-2 py-1 text-[11px] font-semibold text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
                        >
                          −1
                        </button>
                        <button
                          type="button"
                          onClick={() => useSimStore.getState().stepSimulation(1)}
                          disabled={!started}
                          title="Advance exactly one 50ms tick or recorded replay frame"
                          className="rounded-md border border-zinc-800 px-2 py-1 text-[11px] font-semibold text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
                        >
                          +1
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-b border-zinc-800/70 py-2">
                      <span className="text-[11.5px] text-zinc-300">Speed</span>
                      <div className="flex items-center gap-1">
                        {([0.25, 1, 2] as const).map((value) => (
                          <button
                            key={value}
                            type="button"
                            onClick={() => setSpeed(value)}
                            aria-pressed={speed === value}
                            title={`${value}× simulation speed`}
                            className={`rounded-md px-2 py-1 text-[11px] font-semibold ${
                              speed === value ? "bg-sky-500/20 text-sky-300" : "text-zinc-400 hover:bg-zinc-800"
                            }`}
                          >
                            {value}×
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-b border-zinc-800/70 py-2">
                      <label className="text-[11.5px] text-zinc-300" htmlFor="sim-load" title="Global load factor — carried as topology metadata, nodes are never mutated">
                        Load
                      </label>
                      <div className="flex items-center gap-1.5">
                        <input
                          id="sim-load"
                          type="range"
                          min={0.1}
                          max={5}
                          step={0.1}
                          value={scaleFactor}
                          onChange={(e) => setScale(Number(e.target.value))}
                          className="w-24"
                          aria-label="Global load factor"
                        />
                        <span className="w-8 text-right text-[11px] tabular-nums text-zinc-300">{scaleFactor.toFixed(1)}×</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 border-b border-zinc-800/70 py-2">
                      <button
                        type="button"
                        onClick={() => {
                          setXRayOpen((value) => !value);
                          useSimStore.getState().armXRay(false);
                        }}
                        aria-pressed={xRayOpen}
                        title="Packet X-Ray — inspect deterministic packets and drop reasons"
                        className={`flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md border text-[11.5px] font-medium transition-colors ${
                          xRayOpen
                            ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                            : "border-zinc-800 text-zinc-300 hover:bg-zinc-800"
                        }`}
                      >
                        <Zap size={12} /> X-Ray
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const next = !soundOn;
                          setSoundOn(next);
                          setSoundEnabled(next);
                        }}
                        title="Toggle procedural audio"
                        className="flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md border border-zinc-800 text-[11.5px] text-zinc-300 hover:bg-zinc-800"
                      >
                        {soundOn ? <Volume2 size={12} /> : <VolumeX size={12} />} Sound
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => useSimStore.getState().stopSimulation()}
                        disabled={!started}
                        title="Destructive stop — clear queues, cache, circuits and tick state"
                        className="flex h-7 items-center gap-1.5 rounded-md border border-zinc-800 px-2 text-[11.5px] text-zinc-300 hover:border-red-500/50 hover:text-red-300 disabled:opacity-40"
                      >
                        <RotateCcw size={12} /> Reset
                      </button>
                      <span className="text-right text-[10px] leading-tight text-zinc-500" title="Synthetic simulation for learning, not a performance benchmark">
                        Demo model, not a benchmark
                      </span>
                    </div>
                  </motion.div>
                </>
              )}
            </AnimatePresence>
          </div>

          <button
            type="button"
            onClick={() => setPanel("iac")}
            title="Export Terraform / Docker / K8s"
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900/70 px-2 py-1.5 text-[12.5px] font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-zinc-800 sm:px-3"
          >
            <FileCode2 size={13} />
            <span className="hidden sm:inline">Export</span>
          </button>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1">
        {isCompact && railOpen && (
          <button
            type="button"
            aria-label="Close workspace palette"
            onClick={() => setRailOpen(false)}
            className="absolute inset-0 z-[55] cursor-default bg-black/55 backdrop-blur-[1px] lg:hidden"
          />
        )}
        <aside
          className={`${
            isCompact ? "absolute inset-y-0 left-0 z-[60] shadow-2xl" : "relative"
          } flex shrink-0 flex-col overflow-hidden border-r border-zinc-800/80 bg-zinc-950 transition-[width,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]`}
          style={{ width: railOpen ? railWidth : 0, opacity: railOpen ? 1 : 0 }}
          aria-hidden={!railOpen}
          aria-label="Workspace palette"
        >
          <div className="flex h-full min-h-0 flex-col" style={{ width: railWidth }} inert={!railOpen}>
            <div className="flex gap-1 overflow-x-auto border-b border-zinc-800/80 p-2 [scrollbar-width:none] [&::-webkit-scrollbar]:h-0">
              {tabs.map(({ id, label, Icon }) => {
                const active = tab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTab(id)}
                    className="relative flex min-w-[72px] flex-none items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition-colors active:scale-[0.97] sm:min-w-[78px]"
                  >
                    {active && (
                      <motion.span
                        layoutId="ws-tab-pill"
                        className="absolute inset-0 rounded-lg bg-gradient-to-r from-brass to-brass-bright"
                        transition={{ type: "spring", stiffness: 420, damping: 34 }}
                      />
                    )}
                    <span className={`relative inline-flex items-center gap-1.5 ${active ? "text-zinc-950" : "text-zinc-400 hover:text-zinc-200"}`}>
                      <Icon size={13} />
                      {label}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="relative min-h-0 flex-1 overflow-hidden">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={tab}
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 10 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute inset-0"
                >
                  {tab === "resources" && <ResourcesPanel />}
                  {tab === "blueprints" && <BlueprintsPanel />}
                  {tab === "learn" && <LearnPanel onOpenModule={openModule} />}
                  {tab === "tools" && <ToolsPanel onOpenPanel={openPanel} />}
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
          {railOpen && !isCompact && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize palette"
              className="absolute right-0 top-0 z-10 h-full w-1.5 cursor-col-resize bg-transparent transition-colors hover:bg-brass/40"
              onPointerDown={(e) => {
                resizeRef.current = { startX: e.clientX, startW: railWidth };
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (!resizeRef.current) return;
                const next = Math.min(520, Math.max(220, resizeRef.current.startW + (e.clientX - resizeRef.current.startX)));
                resizeRef.current.currentW = next;
                setRailWidth(next);
              }}
              onPointerUp={(e) => {
                const finalW = resizeRef.current?.currentW;
                resizeRef.current = null;
                try {
                  (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
                } catch {
                  /* ignore */
                }
                try {
                  window.localStorage?.setItem("syscraft.railWidth", String(finalW ?? railWidth));
                } catch {
                  /* ignore */
                }
              }}
              onPointerCancel={(e) => {
                resizeRef.current = null;
                try {
                  (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
                } catch {
                  /* ignore */
                }
              }}
            />
          )}
        </aside>

        <AnimatePresence>
          {!railOpen && (
            <motion.button
              key="rail-restore"
              type="button"
              initial={{ opacity: 0, x: -14 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -14 }}
              transition={{ duration: 0.24, delay: 0.12 }}
              onClick={() => setRailOpen(true)}
              title="Show palette [Ctrl+B]"
              aria-label="Show workspace palette"
              className="absolute left-1.5 top-3 z-40 hidden h-9 items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950/90 px-2.5 text-[12px] font-medium text-zinc-300 shadow-xl backdrop-blur transition-colors hover:border-zinc-600 hover:text-zinc-100 lg:flex"
            >
              <Menu size={14} /> Palette
            </motion.button>
          )}
        </AnimatePresence>

        <div className="relative min-w-0 flex-1">
          <CanvasErrorBoundary>
            <SysCraftCanvas className="h-full w-full" />
            <ConnectionInspector />
            <RoomSession />
            <ThreatModelPanel />
            <TimeTravelScrubber />
          </CanvasErrorBoundary>
        </div>

        {selectedNodeId && inspectorOpen && (
          <>
            {isCompact && (
              <button
                type="button"
                aria-label="Close node inspector"
                onClick={() => setInspectorOpen(false)}
                className="absolute inset-0 z-[55] cursor-default bg-black/55 backdrop-blur-[1px] lg:hidden"
              />
            )}
            <aside
              className={`${
                isCompact ? "absolute inset-y-0 right-0 z-[60] w-[min(320px,92vw)] shadow-2xl" : "relative w-[300px]"
              } min-h-0 shrink-0 overflow-hidden border-l border-zinc-800/80 bg-zinc-950`}
              aria-label="Node inspector"
            >
              <NodeInspector onClose={() => setInspectorOpen(false)} />
            </aside>
          </>
        )}
      </div>

      <DesignWorkbench open={panel === "workbench"} onClose={() => setPanel(null)} />
      {/* Expensive telemetry/post-mortem/cost bodies are mounted only while open. */}
      {panel === "telemetry" && <TelemetryDrawer open onClose={() => setPanel(null)} />}
      {panel === "traces" && <TraceWaterfallModal open onClose={() => setPanel(null)} />}
      {panel === "postmortem" && <PostMortemModal open onClose={() => setPanel(null)} />}
      <IaCExportModal open={panel === "iac"} onClose={() => setPanel(null)} />
      <CustomResourceStudio open={panel === "studio"} onClose={() => setPanel(null)} />
      <IncidentArena open={panel === "arena"} onClose={() => setPanel(null)} />
      <InternalSimModal open={panel === "sims"} onClose={() => setPanel(null)} />
      {panel === "costs" && <CostAnalysisPanel open onClose={() => setPanel(null)} />}
      {panel === "redteam" && <RedTeamPanel open onClose={() => setPanel(null)} />}
      {/* Disabled until explicitly opted in; no request on mount or route change. */}
      {panel === "critic" && <SocraticReviewer open onClose={() => setPanel(null)} />}
      {xRayOpen && (
        <PacketXRayDrawer
          open
          onClose={() => {
            setXRayOpen(false);
            useSimStore.getState().armXRay(false);
          }}
        />
      )}
      {sceneNotice && (
        <div
          role="status"
          className="fixed left-1/2 top-16 z-[70] max-w-[min(92vw,520px)] -translate-x-1/2 rounded-lg border border-zinc-700 bg-zinc-900/95 px-3 py-2 text-center text-[12px] text-zinc-200 shadow-2xl"
        >
          {sceneNotice}
        </div>
      )}
    </main>
  );
}
