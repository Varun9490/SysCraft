"use client";

import {
  Background,
  BackgroundVariant,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import dagre from "dagre";
import { Maximize2, Minimize2, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { cn } from "@/components/catchup/ui/primitives";
import type { ArchitectureDiagram, DiagramNodeData, DiagramNodeKind } from "@/types/catchup";

const KIND_LABEL: Record<DiagramNodeKind, string> = {
  client: "client",
  gateway: "edge",
  service: "service",
  cache: "cache",
  database: "database",
  queue: "queue",
  stream: "stream",
  storage: "storage",
  edge: "edge",
  worker: "worker",
  coordinator: "coordinator",
};

/** Defined at module scope — never inside render (see AGENTS.md §2). */
function ArchNode({ data, selected }: NodeProps<Node<DiagramNodeData>>) {
  const active = Boolean(data.active);
  const compact = Boolean(data.compact);
  return (
    <div
      className={cn(
        "relative h-[72px] overflow-hidden rounded-xl border px-3 py-2.5 transition-all duration-300",
        compact ? "w-[124px]" : "w-[150px]",
        active || selected
          ? "border-[rgb(var(--cu-accent)/0.7)] bg-[rgb(var(--cu-accent)/0.12)] shadow-[0_0_0_3px_rgb(var(--cu-accent)/0.08)]"
          : "border-[rgb(var(--cu-line)/0.12)] bg-[rgb(var(--cu-surface-2))] shadow-[0_12px_28px_-20px_rgba(0,0,0,0.9)]",
      )}
    >
      {/* React Flow needs real handles to bind edges; they are visually hidden
          by catchup.css so the nodes keep their minimal card styling. */}
      <Handle type="target" position={Position.Left} className="cu-handle" />
      <Handle type="source" position={Position.Right} className="cu-handle" />
      <div className="flex items-center justify-between gap-2">
        <span className="cu-mono min-w-0 truncate text-[9px] font-bold uppercase tracking-[0.14em] text-[rgb(var(--cu-text-3))]">
          {KIND_LABEL[data.kind]}
        </span>
        {data.metric ? (
          <span
            className={cn(
              "cu-mono shrink-0 truncate text-[10px] font-semibold text-[rgb(var(--cu-accent))]",
              compact ? "max-w-[56px]" : "max-w-[80px]",
            )}
          >
            {data.metric}
          </span>
        ) : null}
      </div>
      <p className="mt-1.5 line-clamp-2 text-[13px] font-semibold leading-tight text-[rgb(var(--cu-text))]">
        {data.label}
      </p>
    </div>
  );
}

const nodeTypes = { arch: ArchNode };

const NODE_W = 150;
const NODE_H = 72;

/**
 * Seed diagrams carry hand-written positions, but those spread wide on a phone
 * and fitView shrinks the labels to ~7px. Re-layout left-to-right with dagre so
 * the graph is compact and every card stays legible on mobile. Dense graphs
 * (>7 nodes) use narrower cards because width is the binding constraint.
 */
function laidOutNodes(diagram: ArchitectureDiagram) {
  const compact = diagram.nodes.length >= 8;
  const width = compact ? 124 : NODE_W;
  const graph = new dagre.graphlib.Graph();
  graph.setGraph({
    // Portrait phones have height to spare but little width: a compact
    // top-to-bottom flow keeps every card inside a ~350px canvas.
    rankdir: "TB",
    nodesep: 24,
    ranksep: 30,
    marginx: 14,
    marginy: 12,
  });
  graph.setDefaultEdgeLabel(() => ({}));

  const ids = new Set(diagram.nodes.map((node) => node.id));
  diagram.nodes.forEach((node) => graph.setNode(node.id, { width, height: NODE_H }));
  diagram.edges.forEach((edge) => {
    if (ids.has(edge.from) && ids.has(edge.to)) graph.setEdge(edge.from, edge.to);
  });
  dagre.layout(graph);

  return diagram.nodes.map((node) => {
    const position = graph.node(node.id) as { x: number; y: number } | undefined;
    return position
      ? {
          ...node,
          data: { ...node.data, compact },
          position: { x: position.x - width / 2, y: position.y - NODE_H / 2 },
        }
      : node;
  });
}

function CanvasInner({
  diagram,
  activeNodeIds,
  activeEdgeIds,
  onInspect,
  resetSignal,
  fitSignal,
}: {
  diagram: ArchitectureDiagram;
  activeNodeIds: string[];
  activeEdgeIds: string[];
  onInspect: (id: string) => void;
  resetSignal: number;
  fitSignal: number;
}) {
  const { fitView } = useReactFlow();

  const nodes = useMemo<Node<DiagramNodeData>[]>(
    () =>
      laidOutNodes(diagram).map((n) => ({
        id: n.id,
        type: "arch",
        position: n.position,
        data: {
          ...n.data,
          active: activeNodeIds.includes(n.id),
        },
      })),
    [diagram, activeNodeIds],
  );

  const edges = useMemo<Edge[]>(
    () =>
      diagram.edges.map((e) => {
        const active = activeEdgeIds.includes(e.id);
        return {
          id: e.id,
          source: e.from,
          target: e.to,
          type: "smoothstep",
          // Only the active hop shows its label — inactive labels collide with
          // node cards once the graph is compacted for mobile.
          label: active ? e.label : undefined,
          animated: active,
          className: cn(
            active && "cu-edge-flow",
            e.bottleneck && "cu-bottleneck",
          ),
          markerEnd: {
            type: MarkerType.ArrowClosed,
            width: 14,
            height: 14,
            color: active
              ? "rgb(99 230 190)"
              : e.bottleneck
                ? "rgb(246 173 85)"
                : "rgb(154 162 175)",
          },
          labelStyle: { fill: "rgb(154 162 175)", fontSize: 9, fontFamily: "ui-monospace, monospace" },
          labelBgStyle: { fill: "rgb(17 19 24)", fillOpacity: 0.9 },
          style: {
            stroke: active
              ? "rgb(99 230 190)"
              : e.bottleneck
                ? "rgb(246 173 85)"
                : "rgb(154 162 175)",
            strokeWidth: active ? 2 : 1.4,
          },
        };
      }),
    [diagram, activeEdgeIds],
  );

  useEffect(() => {
    const t = window.setTimeout(() => fitView({ padding: 0.1, duration: 450 }), 90);
    return () => window.clearTimeout(t);
  }, [fitView, diagram, resetSignal, fitSignal]);

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      onNodeClick={(_, node) => onInspect(node.id)}
      nodesDraggable={false}
      nodesConnectable={false}
      elementsSelectable={false}
      panOnDrag
      zoomOnPinch
      zoomOnDoubleClick={false}
      minZoom={0.5}
      maxZoom={1.8}
      fitView
      fitViewOptions={{ padding: 0.1 }}
      proOptions={{ hideAttribution: true }}
      className="bg-transparent"
    >
      <Background
        variant={BackgroundVariant.Dots}
        gap={22}
        size={1}
        color="rgb(255 255 255 / 0.07)"
      />
    </ReactFlow>
  );
}

export function ArchitectureCanvas({
  diagram,
  activeStepIndex,
  onInspect,
}: {
  diagram: ArchitectureDiagram;
  activeStepIndex: number;
  onInspect: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const step = diagram.steps[activeStepIndex];

  // Escape closes the expanded canvas, mirroring native back navigation.
  useEffect(() => {
    if (!expanded) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setExpanded(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);

  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-2xl border border-[rgb(var(--cu-line)/0.10)] bg-[rgb(var(--cu-surface))]",
        expanded
          ? "fixed inset-0 z-[70] rounded-none border-0"
          : diagram.nodes.length >= 8
            ? "h-[740px]"
            : "h-[600px] sm:h-[620px]",
      )}
    >
      {/* Caption and legend live above the canvas (in DeepDiveView) instead of
          floating over nodes — pills previously covered card content. */}
      <div className="absolute right-3 top-3 z-10 flex gap-1.5">
        <button
          type="button"
          aria-label="Reset view"
          onClick={() => setResetSignal((n) => n + 1)}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-[rgb(var(--cu-line)/0.1)] bg-[rgb(var(--cu-bg)/0.75)] text-[rgb(var(--cu-text-2))] backdrop-blur active:scale-95"
        >
          <RotateCcw size={14} />
        </button>
        <button
          type="button"
          aria-label={expanded ? "Collapse diagram" : "Expand diagram full screen"}
          onClick={() => setExpanded((v) => !v)}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-[rgb(var(--cu-line)/0.1)] bg-[rgb(var(--cu-bg)/0.75)] text-[rgb(var(--cu-text-2))] backdrop-blur active:scale-95"
        >
          {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
        </button>
      </div>

      <ReactFlowProvider>
        <CanvasInner
          diagram={diagram}
          activeNodeIds={step?.nodeIds ?? []}
          activeEdgeIds={step?.edgeIds ?? []}
          onInspect={onInspect}
          resetSignal={resetSignal}
          fitSignal={expanded ? 1 : 0}
        />
      </ReactFlowProvider>

      {expanded && (
        <div className="pointer-events-none absolute bottom-4 left-1/2 z-10 -translate-x-1/2 rounded-full bg-[rgb(var(--cu-bg)/0.8)] px-3 py-1.5 text-[10px] text-[rgb(var(--cu-text-3))] backdrop-blur">
          Tap any node for details · Esc or the expand button to close
        </div>
      )}
    </div>
  );
}
