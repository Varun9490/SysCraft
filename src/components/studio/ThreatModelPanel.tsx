'use client';

import { useMemo, useState } from "react";
import { Shield, X } from "@/components/ui/icons";
import { SECURITY_LAYERS } from "@/data/securityLayers";
import { analyzeThreats, toThreatTopology, type ThreatModelReport } from "@/engine/threatModel";
import { ATTACK_PROFILES, runAttackProfile } from "@/engine/securitySimulation";
import { useCanvasStore } from "@/store/useCanvasStore";

interface TopologyInput {
  nodes: Array<{ id: string; resourceId: string }>;
  edges: Array<{ id: string; source: string; target: string }>;
}

const EMPTY_TOPOLOGY: TopologyInput = { nodes: [], edges: [] };

const SEVERITY_COLOR: Record<string, string> = {
  critical: "text-red-400",
  high: "text-orange-400",
  medium: "text-amber-400",
  low: "text-sky-400",
  info: "text-zinc-400",
};

export function ThreatModelPanel() {
  const [open, setOpen] = useState(false);
  const [report, setReport] = useState<ThreatModelReport | null>(null);
  const [topology, setTopology] = useState<TopologyInput>(EMPTY_TOPOLOGY);

  const breachChecks = useMemo(
    () =>
      ATTACK_PROFILES.map((profile) => {
        const result = runAttackProfile(profile.id, topology, []);
        const worstRisk = result.layers.reduce(
          (worst, layer) => {
            const order = ["none", "low", "medium", "high"];
            return order.indexOf(layer.residualRisk) > order.indexOf(worst)
              ? layer.residualRisk
              : worst;
          },
          "none" as "none" | "low" | "medium" | "high",
        );
        return { profile, result, worstRisk };
      }),
    [topology],
  );

  const run = () => {
    const state = useCanvasStore.getState();
    setTopology({
      nodes: state.nodes.map((node) => ({
        id: node.id,
        resourceId: String(node.data.resourceId),
      })),
      edges: state.edges.map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
      })),
    });
    setReport(analyzeThreats(toThreatTopology(state.nodes, state.edges)));
    setOpen(true);
  };

  return (
    <>
      <button
        onClick={run}
        className="flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900/80 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
        title="Run STRIDE threat model and path-aware breach checks"
      >
        <Shield size={13} /> Threat model
      </button>
      {open && report && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="max-h-[80vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-zinc-700 bg-zinc-950 p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-zinc-100">Threat model (STRIDE)</h2>
              <button onClick={() => setOpen(false)} className="text-zinc-400 hover:text-zinc-200"><X size={18} /></button>
            </div>
            <div className="mt-3 flex items-center gap-4">
              <div className="text-3xl font-semibold text-zinc-100">{report.score}<span className="text-sm text-zinc-400">/100</span></div>
              <div className="text-sm text-zinc-400">{report.findings.length} findings</div>
            </div>
            <ul className="mt-4 space-y-3">
              {report.findings.map((f) => (
                <li key={f.id} className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
                  <div className="flex items-center gap-2">
                    <span className={`text-xs font-bold uppercase ${SEVERITY_COLOR[f.severity] ?? "text-zinc-400"}`}>{f.severity}</span>
                    <span className="text-xs text-zinc-500">{f.category}</span>
                    <span className="text-sm font-medium text-zinc-100">{f.title}</span>
                  </div>
                  <p className="mt-1 text-xs text-zinc-400">{f.detail}</p>
                  <p className="mt-1 text-xs text-emerald-400">Fix: {f.remediation}</p>
                </li>
              ))}
              {report.findings.length === 0 && (
                <li className="text-sm text-emerald-400">No findings. Design looks clean.</li>
              )}
            </ul>

            <div className="mt-6 border-t border-zinc-800 pt-4">
              <h3 className="text-sm font-semibold text-zinc-100">Path-aware breach checks</h3>
              <p className="mt-1 text-xs text-zinc-400">
                Seven canonical attack profiles against directed paths. Presence of a primitive elsewhere on the canvas does not count as a shield.
              </p>
              <ul className="mt-3 space-y-1.5">
                {breachChecks.map(({ profile, result, worstRisk }) => {
                  const blockedLayer = result.blockedAt
                    ? SECURITY_LAYERS.find((layer) => layer.id === result.blockedAt)
                    : undefined;
                  return (
                    <li key={profile.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-xs">
                      <span className="font-medium text-zinc-100">{profile.title}</span>
                      <span className={result.overall === "blocked" ? "text-emerald-400" : "text-red-400"}>
                        {result.overall === "blocked"
                          ? `blocked at ${blockedLayer?.title ?? result.blockedAt}`
                          : `compromised ${profile.entryLayerId}`}
                      </span>
                      <span className="ml-auto text-zinc-500">
                        {result.blastRadius.length} hop{result.blastRadius.length === 1 ? "" : "s"} · residual {worstRisk}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
