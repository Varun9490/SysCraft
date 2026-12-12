'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Flame, Trophy, X } from "@/components/ui/icons";
import { Markdown } from "@/components/Markdown";
import { WAR_ROOM_INCIDENTS, getWarRoomIncident } from "@/data/warRoomIncidents";
import {
  applyMitigation,
  beginIncident,
  buildPostmortem,
  createIncidentState,
  incidentChaosState,
  incidentScore,
  incidentStopDirective,
  recoverIncident,
  requestVerification,
  stopIncident,
  tickIncident,
  type IncidentPhase,
  type IncidentRuntimeState,
  type IncidentSample,
} from "@/engine/incidentCore";
import {
  MAX_INCIDENT_MITIGATIONS,
  type IncidentScore,
  type PostMortemReport,
  type WarRoomIncident,
} from "@/types/challenges";
import { useCanvasStore } from "@/store/useCanvasStore";
import { useSimStore } from "@/store/useSimStore";

/**
 * Deterministic War Room panel.
 *
 * The pure lifecycle lives in `incidentCore`; this component owns the only
 * mutable resources — a timer and scenario-owned chaos. `releaseScenario` is
 * called on every close/unmount path and uses an explicit stop directive, so
 * leaving an incident can never leak a running interval or injected chaos.
 */

interface WarRoomProps {
  open: boolean;
  onClose: () => void;
  incidents?: readonly WarRoomIncident[];
}

const SCORE_KEY = "syscraft.warRoomScores";
const PHASES: IncidentPhase[] = ["start", "chaos", "mitigation", "verify", "recover", "postmortem"];

function loadScores(): IncidentScore[] {
  try {
    if (typeof window === "undefined" || typeof window.localStorage === "undefined") return [];
    const raw = window.localStorage.getItem(SCORE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as IncidentScore[]) : [];
  } catch {
    return [];
  }
}

function persistScore(score: IncidentScore): IncidentScore[] {
  const all = [...loadScores().filter((entry) => entry.scenarioId !== score.scenarioId), score];
  try {
    if (typeof window !== "undefined" && typeof window.localStorage !== "undefined") {
      window.localStorage.setItem(SCORE_KEY, JSON.stringify(all));
    }
  } catch {
    /* private mode — session-only leaderboard */
  }
  return all;
}

function currentSample(): IncidentSample {
  const sim = useSimStore.getState();
  const achievedRps = sim.entryAcceptedRps > 0 ? sim.entryAcceptedRps : sim.globalRps;
  return {
    tick: sim.tick,
    p99Ms: sim.globalP99Ms,
    errorRate: sim.globalErrorRate,
    achievedRps,
    costPerHourUsd: sim.totalCostPerHourUsd,
  };
}

export function WarRoom({ open, onClose, incidents = WAR_ROOM_INCIDENTS }: WarRoomProps) {
  const [incidentId, setIncidentId] = useState(incidents[0]?.id ?? "");
  const scenario = useMemo(
    () => getWarRoomIncident(incidentId) ?? incidents[0] ?? WAR_ROOM_INCIDENTS[0],
    [incidentId, incidents],
  );
  const [state, setState] = useState<IncidentRuntimeState>(() =>
    createIncidentState(scenario, useSimStore.getState().tick),
  );
  const stateRef = useRef(state);
  const [scores, setScores] = useState<IncidentScore[]>(() => loadScores());
  const [postmortem, setPostmortem] = useState<PostMortemReport | null>(null);
  const liveP99Ms = useSimStore((s) => s.globalP99Ms);
  const ownedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const applyScenarioChaos = useCallback(
    (next: IncidentRuntimeState, active: WarRoomIncident) => {
      if (!ownedRef.current) return;
      useSimStore.getState().setChaos(incidentChaosState(next, active));
    },
    [],
  );

  const releaseScenario = useCallback((updateState: boolean) => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const stopped = stopIncident(stateRef.current);
    stateRef.current = stopped;
    if (updateState) setState(stopped);
    const directive = incidentStopDirective(stopped);
    if (directive.clearChaos && ownedRef.current) {
      useSimStore.getState().clearChaos();
      ownedRef.current = false;
    }
  }, []);

  const finish = useCallback(
    (next: IncidentRuntimeState, active: WarRoomIncident) => {
      if (timerRef.current !== null) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (ownedRef.current) {
        useSimStore.getState().clearChaos();
        ownedRef.current = false;
      }
      const score = incidentScore(next, active);
      setScores(persistScore(score));
      setPostmortem(buildPostmortem(next, active));
    },
    [],
  );

  // One authoritative timer. It reads the latest state from a ref, so changing
  // incidents or applying a mitigation never stacks two intervals.
  useEffect(() => {
    if (!open || state.phase === "start" || state.finished) return;
    timerRef.current = setInterval(() => {
      const previous = stateRef.current;
      if (previous.finished || previous.phase === "start" || previous.phase === "postmortem") return;
      const next = tickIncident(previous, scenario, currentSample());
      if (next === previous) return;
      stateRef.current = next;
      setState(next);
      applyScenarioChaos(next, scenario);
      if (next.phase === "postmortem") finish(next, scenario);
    }, 1000);
    return () => {
      if (timerRef.current !== null) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [open, state.phase, state.finished, scenario, applyScenarioChaos, finish]);

  // Explicit stop on every unmount path, including route changes while the
  // incident is still live.
  useEffect(() => () => releaseScenario(false), [releaseScenario]);

  const start = () => {
    releaseScenario(false);
    const sim = useSimStore.getState();
    if (!sim.running) {
      sim.startSimulation(() => useCanvasStore.getState().toGraphTopology());
    } else {
      sim.syncTopology();
    }
    const begun = beginIncident(createIncidentState(scenario, useSimStore.getState().tick), scenario);
    stateRef.current = begun;
    setState(begun);
    setPostmortem(null);
    ownedRef.current = true;
    applyScenarioChaos(begun, scenario);
  };

  const mitigate = (actionId: string) => {
    const next = applyMitigation(stateRef.current, scenario, actionId);
    if (next === stateRef.current) return;
    stateRef.current = next;
    setState(next);
    applyScenarioChaos(next, scenario);
  };

  const verify = () => {
    const next = requestVerification(stateRef.current, scenario);
    if (next === stateRef.current) return;
    stateRef.current = next;
    setState(next);
  };

  const recover = () => {
    const next = recoverIncident(stateRef.current, scenario);
    if (next === stateRef.current) return;
    stateRef.current = next;
    setState(next);
    finish(next, scenario);
  };

  const abort = () => releaseScenario(true);

  const close = () => {
    releaseScenario(true);
    onClose();
  };

  if (!open || !scenario) return null;

  const best = scores.find((entry) => entry.scenarioId === scenario.id);
  const maxActions = Math.min(MAX_INCIDENT_MITIGATIONS, scenario.actions.length);
  const canMitigate = state.phase === "chaos" || state.phase === "mitigation";
  const elapsed = `${state.elapsedSeconds.toFixed(0)}s / ${scenario.durationSeconds}s`;
  const budgetPct = Math.max(0, state.errorBudgetRemaining * 100);
  const phaseIndex = PHASES.indexOf(state.phase);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-ink/75 p-3" onClick={close}>
      <div
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-zinc-700 bg-zinc-950 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Incident arena"
      >
        <div className="flex items-center gap-2 border-b border-zinc-800 px-4 py-3">
          <Flame size={16} className="text-red-400" />
          <select
            value={scenario.id}
            onChange={(event) => {
              releaseScenario(true);
              setIncidentId(event.target.value);
              const fresh = createIncidentState(
                getWarRoomIncident(event.target.value) ?? incidents[0] ?? WAR_ROOM_INCIDENTS[0],
                useSimStore.getState().tick,
              );
              stateRef.current = fresh;
              setState(fresh);
              setPostmortem(null);
            }}
            disabled={!state.finished && state.phase !== "start"}
            aria-label="Choose war room incident"
            className="max-w-72 truncate rounded bg-zinc-900 px-2 py-1 text-sm font-bold text-zinc-50 disabled:opacity-60"
          >
            {incidents.map((entry) => (
              <option key={entry.id} value={entry.id}>{entry.title}</option>
            ))}
          </select>
          {best && (
            <span className="flex items-center gap-1 rounded bg-amber-300/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-200">
              <Trophy size={12} /> best {best.score}{best.won ? " · cleared" : ""}
            </span>
          )}
          <button onClick={close} className="ml-auto flex h-8 w-8 items-center justify-center rounded-md border border-zinc-700 text-zinc-400 hover:bg-zinc-800" aria-label="Close war room">
            <X size={16} />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          <div className="flex flex-wrap gap-1" aria-label="Incident lifecycle">
            {PHASES.map((phase, index) => (
              <span
                key={phase}
                className={`rounded px-2 py-1 text-[10px] font-semibold uppercase tracking-wide ${
                  index === phaseIndex
                    ? "bg-red-500 text-zinc-950"
                    : index < phaseIndex
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-zinc-900 text-zinc-500"
                }`}
              >
                {index + 1}. {phase}
              </span>
            ))}
          </div>

          <Markdown source={scenario.narrativeMarkdown} />

          <div className="grid grid-cols-2 gap-2 text-center text-xs md:grid-cols-4">
            {[
              ["Elapsed", elapsed],
              ["Error budget", `${budgetPct.toFixed(1)}%`],
              ["p99 / SLO", `${liveP99Ms.toFixed(0)} / ${scenario.sloP99Ms}ms`],
              ["Spend", `$${state.spentUsd.toFixed(2)} / $${scenario.budgetUsd}`],
            ].map(([label, value]) => (
              <div key={label} className="rounded-md border border-zinc-800 bg-zinc-900/60 p-2">
                <p className="text-zinc-500">{label}</p>
                <p className="font-bold tabular-nums text-zinc-100">{value}</p>
              </div>
            ))}
          </div>

          <div className="rounded-md border border-zinc-800 bg-zinc-900/60 p-2.5">
            <p className="text-xs font-semibold text-zinc-100">
              Chaos profile: {scenario.chaosKind} ×{scenario.chaosMultiplier} for {scenario.chaosDurationSeconds}s · verify at p99 ≤ {scenario.verify.maxP99Ms}ms, err ≤ {(scenario.verify.maxErrorRate * 100).toFixed(1)}%, load ≥ {scenario.verify.minAchievedRps} RPS for {scenario.verify.sustainSeconds}s
            </p>
            <p className="mt-1 text-[11px] text-zinc-500">
              {state.appliedActionIds.length}/{maxActions} bounded mitigations · verification hold {state.verifyHoldSeconds.toFixed(1)}s
            </p>
          </div>

          {canMitigate && (
            <div className="space-y-1.5">
              {scenario.actions.map((action) => {
                const applied = state.appliedActionIds.includes(action.id);
                const disabled = applied || state.appliedActionIds.length >= maxActions || state.spentUsd + action.costUsd > scenario.budgetUsd;
                return (
                  <button
                    key={action.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => mitigate(action.id)}
                    className="flex w-full items-start justify-between gap-2 rounded-md border border-zinc-700 bg-zinc-900/50 px-2.5 py-2 text-left text-xs text-zinc-200 transition-colors hover:border-brass/50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <span>
                      <span className="font-semibold">{action.label}</span>
                      <span className="mt-0.5 block text-[11px] text-zinc-500">{action.detail}</span>
                    </span>
                    <span className="shrink-0 tabular-nums text-brass">
                      {applied ? "applied" : `$${action.costUsd}`}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {state.phase === "start" && (
            <button onClick={start} className="w-full rounded-md bg-red-500 py-2 text-xs font-semibold text-white hover:bg-red-400">
              Start incident — chaos injects immediately
            </button>
          )}
          {canMitigate && (
            <button
              onClick={verify}
              disabled={!scenario.actions.filter((action) => action.required).every((action) => state.appliedActionIds.includes(action.id))}
              className="w-full rounded-md bg-sky-500 py-2 text-xs font-semibold text-zinc-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Apply required fixes, then start verification
            </button>
          )}
          {state.phase === "recover" && (
            <button onClick={recover} className="w-full rounded-md bg-emerald-400 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-300">
              Recovery verified — close the incident
            </button>
          )}
          {!state.finished && state.phase !== "start" && (
            <button onClick={abort} className="w-full rounded-md border border-zinc-700 py-2 text-xs text-zinc-300 hover:bg-zinc-800">
              Abort and stop scenario chaos
            </button>
          )}
          {state.finished && (
            <button onClick={start} className="w-full rounded-md border border-zinc-700 py-2 text-xs text-zinc-200 hover:bg-zinc-800">
              Run it back
            </button>
          )}

          {postmortem && (
            <div className={`rounded-md border p-3 ${state.won ? "border-emerald-400/60 bg-emerald-500/10" : "border-amber-400/60 bg-amber-500/10"}`}>
              <p className={`text-sm font-bold ${state.won ? "text-emerald-300" : "text-amber-300"}`}>
                {state.won ? "Incident cleared — recovery verified" : "Recovery not verified — review the post-mortem"}
              </p>
              <div className="mt-2 space-y-2">
                {postmortem.sections.map((section) => (
                  <div key={section.heading} className="rounded border border-zinc-800/70 bg-zinc-950/60 p-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">{section.heading}</p>
                    <div className="mt-1 text-[12px] leading-relaxed text-zinc-300">
                      <Markdown source={section.bodyMarkdown} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
