'use client';

import { memo, useMemo } from "react";
import { Handle, NodeResizer, Position, type Node, type NodeProps } from "@xyflow/react";
import rough from "roughjs";
import type { PathInfo } from "roughjs/bin/core";
import {
  Activity,
  Bot,
  Box,
  Boxes,
  Brain,
  Cog,
  Cpu,
  Database,
  DoorOpen,
  FileJson,
  FolderOpen,
  Gauge,
  Globe,
  HardDrive,
  Inbox,
  KeyRound,
  Layers,
  LineChart,
  Lock,
  MemoryStick,
  MessageSquare,
  Network,
  Radio,
  Search,
  Server,
  Shield,
  Sparkles,
  Table,
  Waves,
  Zap,
  type LucideIcon,
} from "@/components/ui/icons";
import { SEED_RESOURCES } from "@/data/seedResources";
import {
  NODE_DEFAULT_WIDTH,
  NODE_MAX_HEIGHT,
  NODE_MAX_WIDTH,
  NODE_MIN_HEIGHT,
  NODE_MIN_WIDTH,
  NODE_TIER_HEIGHTS,
  type ResourceCategory,
  type ResourceNodeData,
} from "@/types/resource";
import { resolveInstanceSizing } from "@/engine/instanceSizing";
import type { NodeTelemetry } from "@/types/simulation";
import { getCustomResource } from "@/store/customResourceRegistry";
import { useCanvasStore } from "@/store/useCanvasStore";
import { useCanvasPrefsStore } from "@/store/useCanvasPrefsStore";
import { useSimStore } from "@/store/useSimStore";

/**
 * Crisp SysCraft canvas block.
 *
 * Perf contract:
 * - Subscribes ONLY to this node's telemetry row (never the whole dict) and
 *   the stable store actions it needs.
 * - No per-tick geometry work: sizing comes from structural node data
 *   (`width`/`height`), drag-resize is persisted through the canvas store.
 * - Semantic zoom levels: 1 = icon+label, 2 = +RPS/CPU/P99 badges,
 *   3 = +queue/errors/cost strip.
 */

export const CATEGORY_ICON: Record<ResourceCategory, LucideIcon> = {
  edge: Globe,
  compute: Server,
  api: Network,
  storage: Database,
  cache: MemoryStick,
  messaging: Radio,
  streaming: Activity,
  database: Database,
  search: Search,
  security: Lock,
  observability: Activity,
  network: Network,
  ai_llm: Sparkles,
  vector_db: Box,
  serverless: Zap,
};

/** Lucide-style icon names used by seed primitives, resolved to components. */
const ICON_BY_NAME: Record<string, LucideIcon> = {
  Activity,
  Bot,
  Box,
  Boxes,
  Brain,
  Cog,
  Cpu,
  Database,
  DoorOpen,
  FileJson,
  FolderOpen,
  Gauge,
  Globe,
  HardDrive,
  Inbox,
  KeyRound,
  Layers,
  LineChart,
  Lock,
  MemoryStick,
  Network,
  Radio,
  Search,
  Server,
  Shield,
  Sparkles,
  Table,
  Waves,
  Zap,
};

const seedById = new Map(SEED_RESOURCES.map((r) => [r.id, r]));

/** Resolve the best icon: the primitive's own icon, else its category icon. */
export function resourceIconFor(resourceId: string, category: ResourceCategory): LucideIcon {
  const seed = seedById.get(resourceId);
  if (seed) return ICON_BY_NAME[seed.icon] ?? CATEGORY_ICON[category] ?? Cpu;
  return CATEGORY_ICON[category] ?? Cpu;
}

function formatRps(rps: number): string {
  if (!Number.isFinite(rps) || rps < 0) return "0";
  if (rps >= 1_000_000) return `${(rps / 1_000_000).toFixed(1)}M`;
  if (rps >= 1000) return `${(rps / 1000).toFixed(1)}k`;
  if (rps >= 100) return rps.toFixed(0);
  return rps.toFixed(1);
}

function formatMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "0ms";
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`;
  if (ms >= 100) return `${ms.toFixed(0)}ms`;
  return `${ms.toFixed(1)}ms`;
}

/**
 * Per-node telemetry selector with display-precision equality. The store still
 * publishes every node's row at 10 Hz and this component still subscribes only
 * to `nodeTelemetry[id]`, but a steady-state tick whose formatted badges are
 * identical returns the previous row reference, so React bails out instead of
 * reconciling 200 node bodies ten times a second. Every value that can change
 * the rendered output (including tone thresholds and the saturation flag) is
 * part of the signature; a real badge change immediately returns the new row.
 */
const telemetryByNodeDisplay = new Map<string, { signature: string; row: NodeTelemetry | undefined }>();

function telemetryDisplaySignature(telemetry: NodeTelemetry | undefined): string {
  if (!telemetry) return "-";
  return [
    formatRps(telemetry.arrivalRps),
    telemetry.cpuPct.toFixed(0),
    telemetry.cpuPct >= 85 ? 2 : telemetry.cpuPct >= 65 ? 1 : 0,
    formatMs(telemetry.p99Ms),
    (telemetry.errorRate * 100).toFixed(1),
    telemetry.errorRate >= 0.2 ? 2 : telemetry.errorRate >= 0.05 ? 1 : 0,
    telemetry.queueDepth.toFixed(0),
    telemetry.concurrentInFlight.toFixed(0),
    telemetry.utilization >= 1 ? 1 : 0,
    formatRps(telemetry.outputRps),
    telemetry.ttftMs > 0 ? formatMs(telemetry.ttftMs) : "0ms",
  ].join("|");
}

function selectDisplayTelemetry(id: string, telemetry: NodeTelemetry | undefined): NodeTelemetry | undefined {
  const signature = telemetryDisplaySignature(telemetry);
  const cached = telemetryByNodeDisplay.get(id);
  if (cached && cached.signature === signature) return cached.row;
  if (telemetryByNodeDisplay.size > 512) telemetryByNodeDisplay.clear();
  telemetryByNodeDisplay.set(id, { signature, row: telemetry });
  return telemetry;
}

function errorTone(errorRate: number): string {
  if (errorRate >= 0.2) return "text-red-400";
  if (errorRate >= 0.05) return "text-amber-300";
  return "text-emerald-300";
}

function cpuTone(cpuPct: number): string {
  if (cpuPct >= 85) return "text-red-400";
  if (cpuPct >= 65) return "text-amber-300";
  return "text-sky-300";
}

/** Rounded-rect outline handed to Rough.js for the hand-drawn frame. */
function roundedRectPath(width: number, height: number, radius = 12): string {
  const w = Math.max(2, width - 2);
  const h = Math.max(2, height - 2);
  const r = Math.max(0, Math.min(radius, Math.min(w, h) / 2));
  return [
    `M ${1 + r} 1`,
    `L ${w - r} 1`,
    `Q ${w} 1 ${w} ${1 + r}`,
    `L ${w} ${h - r}`,
    `Q ${w} ${h} ${w - r} ${h}`,
    `L ${1 + r} ${h}`,
    `Q 1 ${h} 1 ${h - r}`,
    `L 1 ${1 + r}`,
    `Q 1 1 ${1 + r} 1`,
    "Z",
  ].join(" ");
}

/**
 * Static leaves are memoised so the mandated 10 Hz telemetry subscription only
 * reconciles the badge text — never the icon, label, Rough frame or React Flow
 * handles. Each of those is a stable prop, so 200 nodes × 10 Hz stops rebuilding
 * ~10 elements per node per tick.
 */
interface NodeIdentityProps {
  Icon: LucideIcon;
  accent: string;
  label: string;
  category: ResourceCategory;
  status: "ok" | "degraded" | "saturated" | "idle";
}

const NodeIdentity = memo(function NodeIdentity({
  Icon,
  accent,
  label,
  category,
  status,
}: NodeIdentityProps) {
  return (
    <div className="flex items-center gap-2">
      <span
        className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-lg"
        style={{ backgroundColor: `${accent}1f`, color: accent }}
      >
        <Icon size={15} weight="bold" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[12.5px] font-semibold leading-tight text-zinc-100">{label}</p>
        <p className="truncate text-[9.5px] font-medium uppercase tracking-[0.14em] text-zinc-500">
          {category.replace("_", " ")}
        </p>
      </div>
      {status === "saturated" ? (
        <span
          className="flex h-4 w-4 shrink-0 animate-pulse items-center justify-center rounded-full bg-red-400 text-[9px] font-bold text-zinc-950"
          title="Saturated — arrivals exceed capacity"
        >
          !
        </span>
      ) : status === "degraded" ? (
        <span
          className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-amber-300 text-[9px] font-bold text-zinc-950"
          title="Degraded — error budget burning"
        >
          !
        </span>
      ) : (
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
            status === "ok" ? "bg-emerald-400/80" : "bg-zinc-700"
          }`}
          title={status === "ok" ? "Healthy" : "No live telemetry"}
        />
      )}
    </div>
  );
});

const NodeHandles = memo(function NodeHandles({ accent }: { accent: string }) {
  return (
    <>
      <Handle type="target" position={Position.Left} className="syscraft-handle" style={{ background: accent }} />
      <Handle type="source" position={Position.Right} className="syscraft-handle" style={{ background: accent }} />
    </>
  );
});

interface SketchFrameProps {
  paths: PathInfo[];
  width: number;
  height: number;
}

const SketchFrame = memo(function SketchFrame({ paths, width, height }: SketchFrameProps) {
  if (paths.length === 0) return null;
  return (
    <svg
      className="pointer-events-none absolute inset-0 z-10 h-full w-full"
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      aria-hidden="true"
      data-testid="sketch-frame"
    >
      {paths.map((path, index) => (
        <path
          key={index}
          d={path.d}
          fill={path.fill ?? "none"}
          stroke={path.stroke}
          strokeWidth={path.strokeWidth}
          strokeLinecap="round"
        />
      ))}
    </svg>
  );
});

function ResourceNodeInner({ id, data, selected }: NodeProps<Node<ResourceNodeData>>) {
  const telemetry = useSimStore((s) => selectDisplayTelemetry(id, s.nodeTelemetry?.[id]));
  const updateNodeSize = useCanvasStore((s) => s.updateNodeSize);
  const sketchy = useCanvasPrefsStore((s) => s.sketchy);

  const resourceId = String(data.resourceId);
  const seed = seedById.get(resourceId);
  const custom = seed ? undefined : getCustomResource(resourceId);
  const category: ResourceCategory = seed?.category ?? custom?.category ?? "compute";
  const accent = data.accentColor ?? seed?.strokeColor ?? custom?.strokeColor ?? "#CDA86A";
  const Icon = resourceIconFor(resourceId, category);
  const label = String(data.label ?? custom?.name ?? seed?.name ?? data.resourceId ?? "Node");
  const zoom = data.semanticZoomLevel ?? 2;

  const width = data.width ?? NODE_DEFAULT_WIDTH;
  const height = data.height ?? NODE_TIER_HEIGHTS[zoom];

  // Rough.js frame paths. Memoised ONLY on geometry + stroke/fill inputs so
  // live telemetry (RPS/CPU/P99) never regenerates the sketch geometry. The
  // compiler cannot preserve this deliberately narrower dependency set.
  const fillStyle = "hachure";
  const sketchPaths = useMemo<PathInfo[]>(() => {
    if (!sketchy) return [];
    const generator = rough.generator();
    const drawable = generator.path(roundedRectPath(width, height), {
      stroke: accent,
      strokeWidth: 1.6,
      roughness: 1.05,
      bowing: 1.2,
      fill: `${accent}18`,
      fillStyle,
      fillWeight: 0.6,
      hachureGap: 8,
      hachureAngle: -41,
      seed: 11,
    });
    return generator.toPaths(drawable);
  }, [width, height, accent, fillStyle, sketchy]);

  const arrivalRps = telemetry?.arrivalRps ?? 0;
  const cpuPct = telemetry?.cpuPct ?? 0;
  const p99Ms = telemetry?.p99Ms ?? 0;
  const errorRate = telemetry?.errorRate ?? 0;
  const queueDepth = telemetry?.queueDepth ?? 0;
  const inFlight = telemetry?.concurrentInFlight ?? 0;
  // Exact mirror of useCanvasStore.toGraphTopology so instance-size and
  // concurrency overrides shift this badge's cap the same way the engine sees them.
  // Sizing depends only on structural node/resource data, never telemetry.
  const sizing = useMemo(
    () => resolveInstanceSizing({
      overrideVcpu: data.overrides?.vcpu,
      overrideMemoryGb: data.overrides?.memoryGb,
      seedVcpu: seed?.defaults.vcpu ?? custom?.vcpu,
      seedMemoryGb: seed?.defaults.memoryGb ?? custom?.memoryGb,
      seedThroughputRps: seed?.defaults.baseThroughputRps ?? custom?.baseThroughputRps ?? 1000,
      seedMaxConcurrency: seed?.defaults.maxConcurrency ?? custom?.maxConcurrency ?? 500,
      explicitThroughputRps: data.overrides?.baseThroughputRps,
      explicitMaxConcurrency: data.overrides?.maxConcurrency,
    }),
    [
      data.overrides?.vcpu,
      data.overrides?.memoryGb,
      data.overrides?.baseThroughputRps,
      data.overrides?.maxConcurrency,
      seed,
      custom,
    ],
  );
  const replicas = useMemo(
    () => Math.max(1, data.overrides?.replicationFactor ?? seed?.defaults.replicationFactor ?? custom?.replicationFactor ?? 1),
    [data.overrides?.replicationFactor, seed, custom],
  );
  const maxConcurrency = sizing.maxConcurrency * replicas;
  const saturated = Boolean(telemetry && telemetry.utilization >= 1);
  const degraded = Boolean(telemetry && telemetry.errorRate >= 0.05);

  const tooltip = `${seed?.name ?? custom?.name ?? resourceId} — ${seed?.description ?? ""}`.trim();
  const comment = typeof data.comment === "string" ? data.comment.trim() : "";

  return (
    <>
      {selected && (
        <NodeResizer
          minWidth={NODE_MIN_WIDTH}
          minHeight={NODE_MIN_HEIGHT}
          maxWidth={NODE_MAX_WIDTH}
          maxHeight={NODE_MAX_HEIGHT}
          onResize={(_, params) => updateNodeSize(id, { width: params.width, height: params.height })}
          lineClassName="!border-sky-400/60"
          handleClassName="!h-2.5 !w-2.5 !rounded-[3px] !border !border-zinc-950 !bg-sky-400"
        />
      )}

      <div
        // At 200 nodes, `will-change: transform` promoted every card to its own
        // compositing layer and the enter/hover transitions forced per-frame
        // style work. Keep hover feedback but drop the permanent promotion.
        className="syscraft-node-enter group relative select-none hover:scale-[1.015]"
        style={{ width, height }}
        title={tooltip}
      >
        <div
          className={`relative flex h-full w-full flex-col overflow-hidden rounded-xl border bg-zinc-950 ${
            selected ? "shadow-[0_0_0_3px_rgba(125,211,252,0.18),0_16px_40px_-16px_rgba(0,0,0,0.9)]" : ""
          }`}
          style={{ borderColor: sketchy ? "transparent" : selected ? "#7dd3fc" : `${accent}55` }}
        >
          <span aria-hidden="true" className="h-[3px] w-full shrink-0" style={{ backgroundColor: accent }} />

          <div className="relative flex min-h-0 flex-1 flex-col justify-center gap-1 px-3 py-2">
            <NodeIdentity
              Icon={Icon}
              accent={accent}
              label={label}
              category={category}
              status={saturated ? "saturated" : degraded ? "degraded" : telemetry ? "ok" : "idle"}
            />

            {zoom >= 2 && (
              <div className="flex min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap text-[11px] font-medium tabular-nums">
                <span className="truncate text-zinc-200">{formatRps(arrivalRps)} rps</span>
                <span className="shrink-0 text-zinc-600">·</span>
                <span className={`min-w-0 truncate ${cpuTone(cpuPct)}`}>{cpuPct.toFixed(0)}% cpu</span>
                <span className="shrink-0 text-zinc-600">·</span>
                <span className="min-w-0 truncate text-zinc-300">p99 {formatMs(p99Ms)}</span>
              </div>
            )}

            {zoom >= 3 && (
              <div className="flex min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap border-t border-zinc-800/80 pt-1 text-[10px] tabular-nums">
                <span className={`truncate ${errorTone(errorRate)}`}>err {(errorRate * 100).toFixed(1)}%</span>
                <span className="shrink-0 text-zinc-500">q {queueDepth.toFixed(0)}</span>
                {telemetry && maxConcurrency > 0 && (
                  <span className={inFlight >= maxConcurrency ? "text-amber-300" : "text-zinc-500"}>
                    c {Math.min(inFlight, maxConcurrency).toFixed(0)}/{maxConcurrency}
                  </span>
                )}
                <span className="truncate text-zinc-500">out {formatRps(telemetry?.outputRps ?? 0)} rps</span>
                {telemetry && telemetry.ttftMs > 0 && (
                  <span className="truncate text-violet-300">ttft {formatMs(telemetry.ttftMs)}</span>
                )}
              </div>
            )}
          </div>
          {zoom >= 2 && telemetry && (
            <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[3px] bg-zinc-800/70">
              <span
                className={`block h-full transition-[width] duration-200 ${
                  cpuPct >= 85 ? "bg-red-400" : cpuPct >= 65 ? "bg-amber-300" : "bg-sky-400"
                }`}
                style={{ width: `${Math.max(2, Math.min(100, cpuPct))}%` }}
              />
            </span>
          )}
        </div>

        <SketchFrame paths={sketchPaths} width={width} height={height} />

        {/* Region / multi-AZ + creator comment chips sit OUTSIDE the overflow-hidden
            border box, so the top/bottom half of the pill is never clipped away. */}
        {zoom >= 2 && (data.overrides?.region || data.overrides?.multiAz) && (
          <span className="pointer-events-none absolute -top-[7px] left-2 z-20 flex items-center gap-1 rounded-full border border-zinc-700/80 bg-zinc-900 px-1.5 py-[1px] text-[8.5px] font-medium uppercase tracking-wide text-zinc-300 shadow-sm">
            {data.overrides?.region && <span>{String(data.overrides.region)}</span>}
            {data.overrides?.multiAz && <span className="text-brass">· multi-AZ</span>}
          </span>
        )}
        {comment.length > 0 && (
          <span
            className="absolute -bottom-[7px] left-2 z-20 flex max-w-[calc(100%-24px)] items-center gap-1 rounded-full border border-sky-500/50 bg-zinc-900 px-1.5 py-[1px] text-[9px] font-medium text-sky-200 shadow-sm"
            title={comment}
            aria-label="Block comment chip"
          >
            <MessageSquare size={9} weight="fill" className="shrink-0 text-sky-300" />
            <span className="truncate">{comment}</span>
          </span>
        )}

        {/* Handles live outside the overflow-hidden border box so the full disc
            is grabbable (React Flow hit-tests against the visible box). */}
        <NodeHandles accent={accent} />
      </div>
    </>
  );
}

export const ResourceNode = memo(ResourceNodeInner);
