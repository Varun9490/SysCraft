'use client';

import { useEffect, useMemo, useRef } from "react";
import { motion } from "framer-motion";
import { X } from "@/components/ui/icons";
import { useCanvasStore } from "@/store/useCanvasStore";
import { useSimStore } from "@/store/useSimStore";
import { computeTopologyCost, computeTriGauge, egressNote, finite, type CostLineItem } from "@/engine/costModel";
import { CLOUD_REGIONS } from "@/data/regionLatency";

/**
 * Cost analysis — every block's bill, side by side, driven by what the user
 * decided each replica costs (stock, overridden per node, or custom spec).
 * Live utilization from the sim turns "how much capacity are we buying that
 * never serves traffic" into an idle-spend estimate.
 *
 * All figures come from the single canonical model in engine/costModel.ts, the
 * same model used by the FinOps HUD and by export estimates.
 */

type LineItem = CostLineItem & {
  label: string;
  color: string;
  utilization: number;
};

export function CostAnalysisPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nodes = useCanvasStore((s) => s.nodes);
  const totalCostPerHourUsd = useSimStore((s) => s.totalCostPerHourUsd);
  const globalRps = useSimStore((s) => s.globalRps);
  const requestRps = useSimStore((s) => s.requestRps);
  const worstNodeP99Ms = useSimStore((s) => s.worstNodeP99Ms);
  const requestErrorRate = useSimStore((s) => s.requestErrorRate);
  const nodeTelemetry = useSimStore((s) => s.nodeTelemetry);
  const edgeFlows = useSimStore((s) => s.edgeFlows);

  const topology = useMemo(() => {
    void nodes;
    return useCanvasStore.getState().toGraphTopology();
    // `nodes` is the structural cache key; positions still trigger it (the
    // panel is a modal mounted only while open, so this is bounded work).
  }, [nodes]);

  const cost = useMemo(() => {
    const edgeRps: Record<string, number> = {};
    for (const edge of topology.edges) {
      const measured = edgeFlows[edge.id]?.rps;
      // Keep unmeasured edges absent so the model can estimate them by weight
      // and surface the "estimated from edge weights" caption on this card.
      if (typeof measured === "number" && Number.isFinite(measured)) {
        edgeRps[edge.id] = finite(measured, 0, 0, 1e9);
      }
    }
    return computeTopologyCost(topology, { requestRps: requestRps > 0 ? requestRps : globalRps, edgeRps });
  }, [topology, edgeFlows, requestRps, globalRps]);

  const egressCaption = egressNote(cost.egress);

  const gauge = useMemo(
    () =>
      computeTriGauge({
        p99Ms: worstNodeP99Ms,
        sloP99Ms: 200,
        errorRate: requestErrorRate,
        hourlyUsd: cost.hourlyUsd,
      }),
    [worstNodeP99Ms, requestErrorRate, cost.hourlyUsd],
  );

  const items = useMemo<LineItem[]>(() => {
    const nodeById = new Map(nodes.map((node) => [node.id, node]));
    return cost.lineItems.map((item) => {
      const node = nodeById.get(item.nodeId);
      const telem = nodeTelemetry[item.nodeId];
      return {
        ...item,
        label: String(node?.data.label ?? item.nodeId),
        color: typeof node?.data.accentColor === "string" ? node.data.accentColor : "#71717a",
        utilization: finite(telem?.utilization, -1, -1, 1),
      };
    });
  }, [cost.lineItems, nodes, nodeTelemetry]);

  const totalHourly = cost.hourlyUsd;
  const idleHourly = items.reduce(
    (sum, item) => sum + (item.utilization >= 0 ? item.hourlyUsd * Math.max(0, 1 - item.utilization) : 0),
    0,
  );
  const activeHourly = Math.max(0, totalHourly - idleHourly);
  const maxLine = Math.max(0.0001, ...items.map((i) => i.hourlyUsd));
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Cost analysis">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        aria-hidden="true"
        className="absolute inset-0 bg-ink/80 backdrop-blur-sm"
        onClick={onClose}
      />
      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 10, scale: 0.985 }}
        transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
        className="relative w-full max-w-3xl overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
          <div>
            <p className="text-[14.5px] font-semibold text-zinc-100">Cost analysis</p>
            <p className="text-[11.5px] text-zinc-500">
              You decide every replica-hour. This is the bill for what is on the canvas.
            </p>
          </div>
          <button
            type="button"
            ref={closeRef}
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
            aria-label="Close cost analysis"
          >
            <X size={15} />
          </button>
        </div>

        {items.length === 0 ? (
          <p className="px-5 py-10 text-center text-[13px] text-zinc-500">
            Drop some blocks on the canvas and the bill shows up here.
          </p>
        ) : (
          <div className="max-h-[62vh] overflow-y-auto px-5 py-4">
            <div className="mb-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {[
                { k: "Per hour", v: `$${cost.hourlyUsd.toFixed(2)}`, tone: "text-zinc-100", note: "" },
                { k: "Per month", v: `$${Math.round(cost.monthlyUsd).toLocaleString("en-US")}`, tone: "text-brass", note: "" },
                {
                  k: "Live entry RPS",
                  v: requestRps > 0 || globalRps > 0 ? Math.round(requestRps > 0 ? requestRps : globalRps).toLocaleString("en-US") : simIdle(totalCostPerHourUsd, totalHourly),
                  tone: "text-sky-300",
                  note: "",
                },
                { k: "Per 1M requests", v: `$${cost.usdPerMillionRequests.toFixed(2)}`, tone: "text-zinc-200", note: "" },
                { k: "Cross-AZ / egress", v: `$${cost.egress.usdPerHour.toFixed(2)}/h`, tone: "text-violet-300", note: egressCaption },
                { k: "LLM tokens", v: `$${cost.tokens.usdPerHour.toFixed(2)}/h`, tone: "text-emerald-300", note: "" },
              ].map((card) => (
                <div key={card.k} className="rounded-xl border border-zinc-800 bg-zinc-900/40 px-3.5 py-3">
                  <p className="text-[10.5px] uppercase tracking-[0.14em] text-zinc-500">{card.k}</p>
                  <p className={`mt-1 text-[19px] font-semibold tabular-nums ${card.tone}`}>{card.v}</p>
                  {card.note && (
                    <p className="mt-1 text-[9.5px] leading-tight text-zinc-400" title={card.note}>{card.note}</p>
                  )}
                </div>
              ))}
            </div>

            <div className="mb-4 flex gap-4 rounded-xl border border-zinc-800 bg-zinc-900/30 px-3.5 py-2.5">
              {[
                { k: "Latency", axis: gauge.latency },
                { k: "Resilience", axis: gauge.resilience },
                { k: "Cost", axis: gauge.cost },
              ].map(({ k, axis }) => (
                <div key={k} className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-1">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-500">{k}</span>
                    <span className="flex items-center gap-1">
                      {axis.notScored && (
                        <span className="text-[8.5px] font-semibold uppercase tracking-wide text-amber-400">not scored</span>
                      )}
                      <span className="text-[11px] font-semibold tabular-nums text-zinc-200">{axis.score}</span>
                    </span>
                  </div>
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className={`h-full rounded-full ${axis.tone === "good" ? "bg-emerald-400" : axis.tone === "warn" ? "bg-amber-400" : "bg-red-400"}`}
                      style={{ width: `${axis.score}%` }}
                    />
                  </div>
                  <p className="mt-1 truncate text-[9.5px] text-zinc-500" title={axis.label}>{axis.label}</p>
                </div>
              ))}
            </div>

            <ul className="space-y-1.5">
              {[...items]
                .sort((a, b) => b.hourlyUsd - a.hourlyUsd)
                .map((item) => {
                  const lineHourly = item.hourlyUsd;
                  const idleShare = item.utilization >= 0 ? Math.max(0, 1 - item.utilization) * lineHourly : 0;
                  return (
                    <li key={item.nodeId} className="rounded-xl border border-zinc-800/80 bg-zinc-900/30 px-3 py-2.5">
                      <div className="flex items-center gap-2.5">
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
                        <span className="min-w-0 flex-1 truncate text-[12.5px] text-zinc-200">{item.label}</span>
                        {item.isOverridden && (
                          <span className="rounded bg-brass/15 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-brass">
                            your price
                          </span>
                        )}
                        {item.isCustom && (
                          <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-sky-300">
                            custom
                          </span>
                        )}
                        <span className="w-28 shrink-0 text-right text-[11px] text-zinc-500 tabular-nums">
                          {item.replicas}× ${item.unitCostUsd.toFixed(2)}/h
                        </span>
                        <span className="w-20 shrink-0 text-right text-[12.5px] font-semibold text-zinc-100 tabular-nums">
                          ${lineHourly.toFixed(2)}/h
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center gap-2">
                        <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-zinc-800">
                          <motion.div
                            initial={{ scaleX: 0 }}
                            animate={{ scaleX: Math.min(1, lineHourly / maxLine) }}
                            transition={{ duration: 0.5, ease: "easeOut" }}
                            className="h-full w-full origin-left rounded-full"
                            style={{ backgroundColor: item.color }}
                          />
                        </div>
                        <span className="w-44 shrink-0 text-right text-[10px] uppercase tracking-wide text-zinc-600">
                          {CLOUD_REGIONS.some((r) => r.id === item.region) ? item.region : item.region}{item.utilization >= 0
                            ? ` · util ${(item.utilization * 100).toFixed(0)}%${idleShare > 0.5 ? ` · ${idleShare.toFixed(2)}/h idle` : ""}`
                            : ""}
                        </span>
                      </div>
                    </li>
                  );
                })}
            </ul>

            <div className="mt-4 rounded-xl border border-zinc-800 bg-zinc-900/40 p-3.5">
              <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                Where the money goes
              </p>
              <div className="flex h-2.5 overflow-hidden rounded-full bg-zinc-800">
                {(() => {
                  if (totalHourly <= 0) return null;
                  return items
                    .slice()
                    .sort((a, b) => b.hourlyUsd - a.hourlyUsd)
                    .map((item) => (
                      <div
                        key={item.nodeId}
                        style={{ flex: item.hourlyUsd, backgroundColor: item.color }}
                        title={`${item.label} $${item.hourlyUsd.toFixed(2)}/h`}
                      />
                    ));
                })()}
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-zinc-500">
                Press play to see idle spend — capacity bought but never serving traffic — split out live. Right now{" "}
                {idleHourly > 0.01 ? (
                  <span className="text-amber-300">${idleHourly.toFixed(2)}/h idle</span>
                ) : (
                  <span className="text-zinc-300">run the sim to measure idle spend</span>
                )}
                {" · serving "}
                <span className="text-emerald-300">${activeHourly.toFixed(2)}/h</span>.
              </p>
            </div>
          </div>
        )}
      </motion.div>
    </div>
  );
}

function simIdle(simCost: number, staticCost: number): string {
  return simCost > 0 ? `$${simCost.toFixed(2)}/h live` : `$${staticCost.toFixed(2)}/h`;
}
