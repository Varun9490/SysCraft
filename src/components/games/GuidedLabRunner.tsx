'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Award, ChevronRight, FlaskConical, X } from "@/components/ui/icons";
import { GUIDED_LABS } from "@/data/guidedLabs";
import {
  gradeLabStage,
  type LabEvidence,
  type LabGradingContext,
} from "@/engine/labGrading";
import type { GuidedLab, GradingRule, LabStage } from "@/types/challenges";
import type { ChaosKind } from "@/types/simulation";
import { useCanvasStore } from "@/store/useCanvasStore";
import { useLearningStore } from "@/store/useLearningStore";
import { simSnapshotRef, useSimStore } from "@/store/useSimStore";
import { Markdown } from "../Markdown";

/**
 * Step-by-step interactive lab engine over all real-world systems.
 * Topology, chaos, and review stages are graded live against measured load,
 * telemetry evidence, and a sustained SLO window — never primitive presence
 * alone. Brief, BoE, API, and data-model stages complete via guided self-check.
 */

interface GuidedLabRunnerProps {
  open: boolean;
  onClose: () => void;
}

export interface RuleVerdict {
  rule: GradingRule;
  passed: boolean;
  detail: string;
}

/** Component adapter: store state in, pure grading core out. */
export function gradeRules(
  ruleSet: GradingRule[],
  overrides: Partial<LabGradingContext> & { lab?: GuidedLab } = {},
): { verdicts: RuleVerdict[]; score: number } {
  const { nodes } = useCanvasStore.getState();
  const sim = useSimStore.getState();
  const evidence: LabEvidence = { snapshot: simSnapshotRef.current, history: sim.history };
  const lab =
    overrides.lab ??
    GUIDED_LABS.find((entry) =>
      entry.stages.some((stage) =>
        stage.gradingRules.some((rule) => ruleSet.some((candidate) => candidate.id === rule.id)),
      ),
    ) ??
    GUIDED_LABS[0];
  const multiAzById: Record<string, boolean> = {};
  for (const node of nodes) {
    const data = node.data as { overrides?: { multiAz?: boolean } };
    if (typeof data.overrides?.multiAz === "boolean") {
      multiAzById[node.id] = data.overrides.multiAz;
    }
  }
  const result = gradeLabStage(
    ruleSet,
    { nodes: nodes.map((node) => ({ id: node.id, resourceId: String(node.data.resourceId ?? "") })) },
    evidence,
    {
      targetRps: lab?.targetRps ?? 1000,
      sloP99Ms: lab?.sloP99Ms ?? 300,
      budgetUsdPerHour: lab?.budgetUsdPerHour ?? 50,
      chaosMultiplier: lab?.chaosMultiplier ?? 1,
      chaosDurationSeconds: lab?.chaosDurationSeconds ?? 180,
      policy: lab?.gradingPolicy,
      multiAzById,
      ...overrides,
    },
  );
  return {
    verdicts: result.verdicts.map(({ rule, passed, detail }) => ({ rule, passed, detail })),
    score: result.score,
  };
}

/**
 * Injects the lab's configured chaos for its configured duration. The timer and
 * the chaos ownership flag are cleaned up explicitly on unmount/close so a
 * scenario can never leave chaos active after the learner leaves the lab.
 */
export function useLabChaos(lab: GuidedLab | undefined, stage: LabStage | undefined) {
  const owned = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stop = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (owned.current) {
      useSimStore.getState().clearChaos();
      owned.current = false;
    }
  }, []);

  useEffect(() => stop, [stop]);

  const inject = useCallback(() => {
    if (!lab || !stage) return;
    stop();
    const sim = useSimStore.getState();
    if (!sim.running) {
      sim.startSimulation(() => useCanvasStore.getState().toGraphTopology());
    } else {
      sim.syncTopology();
    }
    const multiplier = lab.chaosMultiplier;
    const kind: ChaosKind = stage.kind === "chaos" ? "cache_flush" : "latency_spike";
    sim.setChaos({
      active: true,
      kind,
      capacityPenalty: Math.min(0.99, 0.3 * multiplier),
      latencyPenaltyMs: 120 * multiplier,
      targetNodeIds: [],
      targetRegion: null,
      startedAtTick: sim.tick,
    });
    owned.current = true;
    timer.current = setTimeout(stop, Math.max(1000, lab.chaosDurationSeconds * 1000));
  }, [lab, stage, stop]);

  return { inject, stop };
}

export function GuidedLabRunner({ open, onClose }: GuidedLabRunnerProps) {
  const [labId, setLabId] = useState(GUIDED_LABS[0]?.id ?? "");
  const lab = useMemo(() => GUIDED_LABS.find((l) => l.id === labId) ?? GUIDED_LABS[0], [labId]);
  const labProgress = useLearningStore((s) => (lab ? s.labProgress[lab.id] : undefined));
  const completeLabStage = useLearningStore((s) => s.completeLabStage);

  const [nonce, setNonce] = useState(0);
  const stageIndex = Math.min(labProgress?.currentStage ?? 0, (lab?.stages.length ?? 1) - 1);
  const stage = lab?.stages[stageIndex];
  const { inject, stop } = useLabChaos(lab, stage);
  const grading = useMemo(() => {
    void nonce; // Re-grade trigger after canvas edits.
    return gradeRules(stage?.gradingRules ?? [], { lab, stageKind: stage?.kind });
  }, [stage, nonce, lab]);

  useEffect(() => {
    if (!open) stop();
  }, [open, stop]);

  if (!open || !lab || !stage) return null;

  const done = (labProgress?.completedStages ?? []).includes(stage.id);
  const allPassed = grading.verdicts.every((v) => v.passed);

  const complete = () => {
    const snapshot = simSnapshotRef.current;
    completeLabStage(lab.id, stage.id, grading.score, snapshot?.totalCostPerHourUsd);
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-ink/75 p-3" onClick={onClose}>
      <div
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-zinc-700 bg-zinc-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Guided lab"
      >
        <div className="flex items-center gap-2 border-b border-zinc-800 px-4 py-3">
          <FlaskConical size={16} className="text-sky-300" />
          <select value={lab.id} onChange={(e) => setLabId(e.target.value)} aria-label="Choose lab" className="max-w-64 truncate rounded bg-zinc-900 px-2 py-1 text-sm font-bold text-zinc-50">
            {GUIDED_LABS.map((l) => (
              <option key={l.id} value={l.id}>{l.title}</option>
            ))}
          </select>
          <span className="hidden text-[11px] text-zinc-500 md:inline">
            target {lab.targetRps.toLocaleString("en-US")} RPS · p99 ≤ {lab.sloP99Ms}ms · ${lab.budgetUsdPerHour}/h
          </span>
          <span className="hidden rounded bg-sky-400/10 px-1.5 py-0.5 text-[11px] font-semibold text-sky-200 lg:inline">
            chaos ×{lab.chaosMultiplier} · {lab.chaosDurationSeconds}s
          </span>
          {labProgress && labProgress.bestScore > 0 && (
            <span className="flex items-center gap-1 rounded bg-amber-300/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-200">
              <Award size={12} /> best {labProgress.bestScore}
            </span>
          )}
          <button onClick={onClose} className="ml-auto flex h-8 w-8 items-center justify-center rounded-md border border-zinc-700 text-zinc-400 hover:bg-zinc-800" aria-label="Close labs">
            <X size={16} />
          </button>
        </div>

        <div className="flex gap-1 overflow-x-auto border-b border-zinc-800 p-2">
          {lab.stages.map((s, i) => {
            const isDone = (labProgress?.completedStages ?? []).includes(s.id);
            return (
              <div
                key={s.id}
                className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-[11px] font-semibold ${
                  i === stageIndex ? "bg-sky-500 text-zinc-950" : isDone ? "bg-emerald-500/20 text-emerald-300" : "bg-zinc-900 text-zinc-500"
                }`}
                title={s.title}
              >
                {i + 1}. {s.kind}
              </div>
            );
          })}
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          <div>
            <h4 className="text-base font-bold text-zinc-50">{stage.title}</h4>
            <p className="text-[11px] uppercase tracking-wider text-zinc-500">Stage {stageIndex + 1} of {lab.stages.length} · {stage.kind.replace(/_/g, " ")}</p>
          </div>

          <Markdown source={stage.instructionsMarkdown} />

          {stage.kind === "chaos" && (
            <div className="rounded-md border border-amber-400/30 bg-amber-500/10 p-2.5">
              <p className="text-xs font-semibold text-amber-200">
                Chaos profile: multiplier ×{lab.chaosMultiplier} for {lab.chaosDurationSeconds} seconds — exactly
                this lab’s configured values. Prove a breach, mitigate, then show a recovered sample at target
                load; a calm steady state alone will not pass.
              </p>
              <button
                onClick={inject}
                className="mt-2 rounded border border-amber-300/50 px-2 py-1 text-[11px] font-semibold text-amber-100 hover:bg-amber-400/15"
              >
                Inject configured chaos
              </button>
              <button onClick={stop} className="ml-2 rounded border border-zinc-600 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800">
                Stop chaos
              </button>
            </div>
          )}

          {stage.hints.length > 0 && (
            <details className="rounded-md border border-zinc-800 bg-zinc-900/60 px-2.5 py-2">
              <summary className="cursor-pointer text-xs font-semibold text-zinc-300">Hints ({stage.hints.length})</summary>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs text-zinc-400">
                {stage.hints.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            </details>
          )}

          {stage.gradingRules.length > 0 && (
            <div className="rounded-md border border-zinc-800 bg-zinc-900/60 p-2.5">
              <div className="mb-1.5 flex items-center justify-between">
                <p className="text-xs font-bold text-zinc-100">Automated grading — score {grading.score}</p>
                <button onClick={() => setNonce((n) => n + 1)} className="rounded border border-zinc-700 px-2 py-0.5 text-[11px] text-zinc-300 hover:bg-zinc-800">
                  Re-run checks
                </button>
              </div>
              <div className="space-y-1">
                {grading.verdicts.map((v) => (
                  <p key={v.rule.id} className={`rounded px-2 py-1 text-xs ${v.passed ? "bg-emerald-500/10 text-emerald-200" : "bg-red-500/10 text-red-200"}`}>
                    {v.passed ? "✓" : "✗"} {v.detail}
                  </p>
                ))}
              </div>
            </div>
          )}

          <button
            onClick={complete}
            disabled={done || !allPassed}
            className="flex w-full items-center justify-center gap-1.5 rounded-md bg-sky-500 py-2 text-xs font-semibold text-zinc-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {done ? "Stage complete ✓" : allPassed ? <>Complete stage <ChevronRight size={14} /></> : "Pass all checks to continue"}
          </button>

          <details className="rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-2">
            <summary className="cursor-pointer text-xs font-semibold text-zinc-300">Reference solution (peek after attempting)</summary>
            <div className="mt-2"><Markdown source={lab.solutionMarkdown} /></div>
          </details>
        </div>
      </div>
    </div>
  );
}
