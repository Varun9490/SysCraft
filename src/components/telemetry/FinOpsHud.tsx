'use client';

import { useMemo } from "react";
import { X } from "@/components/ui/icons";
import {
  canvasTopologySignature,
  computeTopologyCost,
  computeTopologyLlmEconomics,
  computeTriGauge,
  egressNote,
  finite,
} from "@/engine/costModel";
import type { GraphTopology } from "@/types/simulation";
import { useCanvasStore } from "@/store/useCanvasStore";
import { useSimStore } from "@/store/useSimStore";

/**
 * Collapsible SaaS FinOps HUD.
 *
 * Structural inputs come from the canvas store only through a cheap signature
 * (positions/drags never re-render this panel). Live inputs come from the
 * 10Hz sim store; nothing here ever writes into React Flow's `nodes` array.
 * All figures come from the canonical cost model in `engine/costModel.ts`.
 */

const DEFAULT_SLO_P99_MS = 200;

function usd(value: number, digits = 2): string {
  const safe = finite(value, 0, 0, 1e12);
  return `$${safe.toFixed(digits)}`;
}

function num(value: number): string {
  return Math.round(finite(value, 0, 0, 1e12)).toLocaleString("en-US");
}

function GaugeBar({ label, score, detail, tone, notScored = false }: { label: string; score: number; detail: string; tone: "good" | "warn" | "bad"; notScored?: boolean }) {
  const color = tone === "good" ? "bg-emerald-400" : tone === "warn" ? "bg-amber-400" : "bg-red-400";
  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-baseline justify-between gap-1">
        <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">{label}</span>
        <span className="flex items-center gap-1">
          {notScored && (
            <span className="text-[8.5px] font-semibold uppercase tracking-wide text-amber-400">not scored</span>
          )}
          <span className="text-[12px] font-semibold tabular-nums text-zinc-100">{Math.round(finite(score, 0, 0, 100))}</span>
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-zinc-800">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.round(finite(score, 0, 0, 100))}%` }} />
      </div>
      <p className="mt-1 truncate text-[10px] text-zinc-600" title={detail}>{detail}</p>
    </div>
  );
}

export function FinOpsHud({ onClose }: { onClose: () => void }) {
  // Structural signature from the canonical helper: every simulation, cost,
  // and token/KV override is included. Positions are deliberately absent, so
  // dragging never invalidates the topology while inspector edits always do.
  const topologySignature = useCanvasStore((s) =>
    canvasTopologySignature(
      s.nodes.map((node) => ({
        id: node.id,
        resourceId: node.data.resourceId,
        overrides: node.data.overrides,
      })),
      s.edges,
    ),
  );
  const requestRps = useSimStore((s) => s.requestRps);
  const globalRps = useSimStore((s) => s.globalRps);
  const worstNodeP99Ms = useSimStore((s) => s.worstNodeP99Ms);
  const requestErrorRate = useSimStore((s) => s.requestErrorRate);
  const nodeErrorRatio = useSimStore((s) => s.nodeErrorRatio);
  const nodeTelemetry = useSimStore((s) => s.nodeTelemetry);
  const edgeFlows = useSimStore((s) => s.edgeFlows);
  const tick = useSimStore((s) => s.tick);
  const running = useSimStore((s) => s.running);

  const topology = useMemo<GraphTopology>(() => {
    void topologySignature;
    return useCanvasStore.getState().toGraphTopology();
  }, [topologySignature]);

  const cost = useMemo(() => {
    const edgeRps: Record<string, number> = {};
    for (const edge of topology.edges) {
      const measured = edgeFlows[edge.id]?.rps;
      // Missing telemetry must stay missing: the canonical model then applies
      // its documented weight fallback and flags egress as estimated.
      if (typeof measured === "number" && Number.isFinite(measured)) {
        edgeRps[edge.id] = finite(measured, 0, 0, 1e9);
      }
    }
    return computeTopologyCost(topology, { requestRps: requestRps > 0 ? requestRps : globalRps, edgeRps });
  }, [topology, edgeFlows, requestRps, globalRps]);

  // Per-node shapes stay per node; only the resulting totals are aggregated.
  const llm = computeTopologyLlmEconomics(topology, nodeTelemetry);

  const cacheHit = useMemo(() => {
    const rows = Object.values(nodeTelemetry).map((row) => finite(row.cacheHitPct, 0, 0, 100));
    return rows.length > 0 ? rows.reduce((sum, value) => sum + value, 0) / rows.length : 0;
  }, [nodeTelemetry]);

  const egressCaption = egressNote(cost.egress);

  const gauge = useMemo(
    () =>
      computeTriGauge({
        p99Ms: worstNodeP99Ms,
        sloP99Ms: DEFAULT_SLO_P99_MS,
        errorRate: requestErrorRate > 0 ? requestErrorRate : nodeErrorRatio,
        hourlyUsd: cost.hourlyUsd,
        cacheHitPct: cacheHit,
      }),
    [worstNodeP99Ms, requestErrorRate, nodeErrorRatio, cost.hourlyUsd, cacheHit],
  );

  return (
    <section
      role="region"
      aria-label="FinOps live summary"
      className="w-full rounded-xl border border-zinc-800 bg-zinc-950/95 px-3.5 py-3 shadow-2xl backdrop-blur"
    >
      <div className="flex items-center gap-2">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden />
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-200">FinOps · live</h2>
        <span className="text-[10px] text-zinc-600">
          {running ? `tick ${num(tick)}` : "paused"} · canvas prices + sim throughput
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Collapse FinOps HUD"
          className="ml-auto flex h-6 w-6 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
        >
          <X size={13} />
        </button>
      </div>

      <div className="mt-2.5 grid grid-cols-2 gap-1.5 sm:grid-cols-5">
        {[
          { k: "Per hour", v: usd(cost.hourlyUsd), note: "" },
          { k: "Per month", v: usd(cost.monthlyUsd, 0), note: "" },
          { k: "Per 1M requests", v: usd(cost.usdPerMillionRequests), note: "" },
          { k: "Cross-AZ / region", v: usd(cost.egress.usdPerHour), note: egressCaption },
          { k: "LLM tokens", v: usd(cost.tokens.usdPerHour), note: "" },
        ].map((card) => (
          <div key={card.k} className="rounded-lg border border-zinc-800/80 bg-zinc-900/40 px-2.5 py-2">
            <p className="truncate text-[9.5px] uppercase tracking-[0.12em] text-zinc-500" title={card.k}>{card.k}</p>
            <p className="mt-0.5 text-[14px] font-semibold tabular-nums text-zinc-100">{card.v}</p>
            {card.note && (
              <p className="mt-0.5 text-[9px] leading-tight text-zinc-400" title={card.note}>{card.note}</p>
            )}
          </div>
        ))}
      </div>

      <div className="mt-3 flex gap-4 border-t border-zinc-800/70 pt-2.5">
        <GaugeBar label="Latency" score={gauge.latency.score} detail={gauge.latency.label} tone={gauge.latency.tone} notScored={gauge.latency.notScored} />
        <GaugeBar label="Resilience" score={gauge.resilience.score} detail={gauge.resilience.label} tone={gauge.resilience.tone} notScored={gauge.resilience.notScored} />
        <GaugeBar label="Cost" score={gauge.cost.score} detail={gauge.cost.label} tone={gauge.cost.tone} notScored={gauge.cost.notScored} />
      </div>

      {llm.nodeCount > 0 && (
        <div className="mt-3 border-t border-zinc-800/70 pt-2.5">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">Token economics</p>
            <p className="text-[10px] text-zinc-600">{llm.nodeCount} model tier{llm.nodeCount === 1 ? "" : "s"} · {usd(llm.blendedUsdPerMillionTokens)}/M tokens</p>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              { k: "TTFT", v: `${llm.ttftMs.toFixed(0)} ms` },
              { k: "TPOT", v: `${llm.tpotMs.toFixed(1)} ms` },
              { k: "Output throughput", v: `${num(llm.outputTokensPerSecond)} tok/s` },
              { k: "KV pressure", v: `${llm.kvPressurePct.toFixed(0)}%` },
            ].map((metric) => (
              <div key={metric.k}>
                <p className="text-[9.5px] uppercase tracking-[0.1em] text-zinc-600">{metric.k}</p>
                <p className="text-[12px] font-semibold tabular-nums text-zinc-200">{metric.v}</p>
              </div>
            ))}
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-800">
            <div
              className={`h-full rounded-full ${llm.preempted ? "bg-red-400" : llm.kvPressurePct > 75 ? "bg-amber-400" : "bg-violet-400"}`}
              style={{ width: `${llm.kvPressurePct.toFixed(0)}%` }}
            />
          </div>
          <p className="mt-1 text-[10px] text-zinc-600">
            KV headroom {llm.kvHeadroomPct.toFixed(0)}% · {num(llm.estimatedKvBytes / 1e9)} GB of {num(llm.kvCapacityBytes / 1e9)} GB · tokens/request {num(llm.tokensPerRequest)}
            {llm.preempted ? ` · ${llm.preemptedNodeCount} tier${llm.preemptedNodeCount === 1 ? "" : "s"} near preemption` : ""}
          </p>
          {llm.nodes.length > 1 && (
            <ul className="mt-2 space-y-0.5 border-t border-zinc-800/60 pt-1.5">
              {llm.nodes.map((row) => (
                <li key={row.nodeId} className="flex items-center justify-between gap-2 text-[9.5px] text-zinc-500">
                  <span className="truncate" title={row.nodeId}>{row.nodeId}</span>
                  <span className="shrink-0 tabular-nums">
                    {num(row.promptTokensPerRequest)}/{num(row.outputTokensPerRequest)} tok · {num(row.outputTokensPerSecond)} tok/s · KV {row.kvPressurePct.toFixed(0)}% · {usd(row.usdPerHour)}/h
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <p className="mt-2.5 text-[10px] leading-relaxed text-zinc-600">
        Compute spend is what the canvas buys every hour; per-million and egress are derived from live edge flow.
        Token prices are estimates (${usd(cost.tokens.blendedUsdPerMillionTokens)}/M blended). No telemetry write touches canvas nodes.
      </p>
    </section>
  );
}
