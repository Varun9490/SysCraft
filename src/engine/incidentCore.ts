import {
  MAX_INCIDENT_MITIGATIONS,
  type IncidentScore,
  type PostMortemReport,
  type PostMortemSection,
  type WarRoomIncident,
} from "@/types/challenges";
import { TICK_INTERVAL_S, type ChaosKind, type ChaosState } from "@/types/simulation";

/**
 * Pure, deterministic War Room lifecycle.
 *
 * No clocks, randomness, browser globals, or store access: every transition is
 * a function of (incident, prior state, sampled telemetry). The React layer
 * owns timers and calls `incidentStopDirective` on close/unmount so a scenario
 * can never leave chaos or an interval running after it is gone.
 */

export const INCIDENT_PHASES = [
  "start",
  "chaos",
  "mitigation",
  "verify",
  "recover",
  "postmortem",
] as const;
export type IncidentPhase = (typeof INCIDENT_PHASES)[number];

export interface IncidentEvent {
  tick: number;
  elapsedSeconds: number;
  type: "begin" | "chaos" | "mitigation" | "verify" | "recover" | "fail" | "stop";
  message: string;
}

export interface IncidentSample {
  tick: number;
  p99Ms: number;
  errorRate: number;
  achievedRps: number;
  costPerHourUsd: number;
}

export interface IncidentRuntimeState {
  incidentId: string;
  phase: IncidentPhase;
  tick: number;
  startedAtTick: number;
  elapsedSeconds: number;
  appliedActionIds: string[];
  relief: number;
  spentUsd: number;
  errorBudgetSpent: number;
  errorBudgetRemaining: number;
  verifyHoldSeconds: number;
  peakErrorRate: number;
  peakP99Ms: number;
  chaosActive: boolean;
  recovered: boolean;
  won: boolean;
  finished: boolean;
  events: IncidentEvent[];
}

export interface IncidentStopDirective {
  incidentId: string;
  clearChaos: boolean;
  stopTimers: boolean;
  phase: IncidentPhase;
}

const CHAOS_PHYSICS: Record<WarRoomIncident["chaosKind"], { capacityPenalty: number; latencyPenaltyMs: number }> = {
  zone_outage: { capacityPenalty: 0.34, latencyPenaltyMs: 0 },
  latency_spike: { capacityPenalty: 0, latencyPenaltyMs: 250 },
  packet_loss: { capacityPenalty: 0, latencyPenaltyMs: 40 },
  cpu_hog: { capacityPenalty: 0.5, latencyPenaltyMs: 0 },
  traffic_surge: { capacityPenalty: 0, latencyPenaltyMs: 0 },
  dependency_down: { capacityPenalty: 0.9, latencyPenaltyMs: 0 },
  dns_failure: { capacityPenalty: 0.6, latencyPenaltyMs: 0 },
  cache_flush: { capacityPenalty: 0, latencyPenaltyMs: 0 },
};

function finite(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, finite(value)));
}

function round(value: number, places = 3): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

function event(state: IncidentRuntimeState, type: IncidentEvent["type"], message: string): IncidentEvent {
  return { tick: state.tick, elapsedSeconds: round(state.elapsedSeconds, 2), type, message };
}

function withEvent(state: IncidentRuntimeState, next: IncidentEvent): IncidentRuntimeState {
  return { ...state, events: [...state.events, next].slice(-64) };
}

export function createIncidentState(incident: WarRoomIncident, startedAtTick = 0): IncidentRuntimeState {
  return {
    incidentId: incident.id,
    phase: "start",
    tick: startedAtTick,
    startedAtTick,
    elapsedSeconds: 0,
    appliedActionIds: [],
    relief: 0,
    spentUsd: 0,
    errorBudgetSpent: 0,
    errorBudgetRemaining: incident.errorBudget,
    verifyHoldSeconds: 0,
    peakErrorRate: 0,
    peakP99Ms: 0,
    chaosActive: false,
    recovered: false,
    won: false,
    finished: false,
    events: [],
  };
}

export function beginIncident(state: IncidentRuntimeState, incident: WarRoomIncident): IncidentRuntimeState {
  if (state.phase !== "start") return state;
  return withEvent(
    { ...state, phase: "chaos", chaosActive: true, startedAtTick: state.tick },
    event(state, "begin", `${incident.title}: chaos injected at ×${incident.chaosMultiplier}`),
  );
}

/** Bounded, idempotent mitigation: at most one application per action and a hard cap. */
export function applyMitigation(
  state: IncidentRuntimeState,
  incident: WarRoomIncident,
  actionId: string,
): IncidentRuntimeState {
  if (state.finished || (state.phase !== "chaos" && state.phase !== "mitigation")) return state;
  if (state.appliedActionIds.length >= Math.min(MAX_INCIDENT_MITIGATIONS, incident.actions.length)) return state;
  const action = incident.actions.find((candidate) => candidate.id === actionId);
  if (!action || state.appliedActionIds.includes(action.id)) return state;
  if (state.spentUsd + action.costUsd > incident.budgetUsd) return state;

  const next: IncidentRuntimeState = {
    ...state,
    phase: "mitigation",
    appliedActionIds: [...state.appliedActionIds, action.id],
    relief: clamp01(state.relief + action.relief),
    spentUsd: round(state.spentUsd + action.costUsd),
  };
  return withEvent(next, event(state, "mitigation", `Applied ${action.label} ($${action.costUsd})`));
}

export function requestVerification(
  state: IncidentRuntimeState,
  incident: WarRoomIncident,
): IncidentRuntimeState {
  if (state.finished || (state.phase !== "mitigation" && state.phase !== "chaos")) return state;
  const required = incident.actions.filter((action) => action.required).every((action) =>
    state.appliedActionIds.includes(action.id),
  );
  if (!required) return state;
  return withEvent(
    { ...state, phase: "verify", verifyHoldSeconds: 0 },
    event(state, "verify", "Verification window opened — hold the SLOs"),
  );
}

/** Advance by one sampled telemetry tick. `sample.tick` is authoritative. */
export function tickIncident(
  state: IncidentRuntimeState,
  incident: WarRoomIncident,
  sample: IncidentSample,
): IncidentRuntimeState {
  if (state.finished || state.phase === "start" || state.phase === "postmortem") return state;
  const dt = Math.max(0, finite(sample.tick) - state.tick) * TICK_INTERVAL_S;
  if (dt <= 0) return state;

  const errorRate = clamp01(sample.errorRate);
  const errorBudgetSpent = state.errorBudgetSpent + errorRate * dt;
  const elapsedSeconds = Math.min(incident.durationSeconds, state.elapsedSeconds + dt);
  let next: IncidentRuntimeState = {
    ...state,
    tick: finite(sample.tick),
    elapsedSeconds: round(elapsedSeconds),
    spentUsd: round(state.spentUsd + (Math.max(0, finite(sample.costPerHourUsd)) / 3600) * dt),
    errorBudgetSpent: round(errorBudgetSpent),
    errorBudgetRemaining: round(Math.max(0, incident.errorBudget - errorBudgetSpent)),
    peakErrorRate: Math.max(state.peakErrorRate, errorRate),
    peakP99Ms: Math.max(state.peakP99Ms, Math.max(0, finite(sample.p99Ms))),
  };

  // The chaos window is bounded independently of the overall drill clock.
  if (
    next.phase === "chaos" &&
    next.elapsedSeconds >= Math.min(incident.chaosDurationSeconds, incident.durationSeconds * 0.6)
  ) {
    next = withEvent(
      { ...next, phase: "mitigation" },
      event(next, "mitigation", "Chaos window closed — mitigations are due"),
    );
  }

  if (next.phase === "verify") {
    const holds =
      finite(sample.p99Ms) <= incident.verify.maxP99Ms &&
      errorRate <= incident.verify.maxErrorRate &&
      finite(sample.achievedRps) >= incident.verify.minAchievedRps &&
      next.errorBudgetRemaining > 0;
    const verifyHoldSeconds = holds ? next.verifyHoldSeconds + dt : 0;
    next = { ...next, verifyHoldSeconds: round(verifyHoldSeconds) };
    if (next.verifyHoldSeconds >= incident.verify.sustainSeconds) {
      next = withEvent(
        { ...next, phase: "recover", chaosActive: false, recovered: true },
        event(next, "recover", `Recovery verified after ${next.verifyHoldSeconds.toFixed(1)}s`),
      );
    }
  }

  if (
    next.phase !== "postmortem" &&
    (next.elapsedSeconds >= incident.durationSeconds || next.errorBudgetRemaining <= 0 || next.spentUsd > incident.budgetUsd)
  ) {
    next = withEvent(
      { ...next, phase: "postmortem", chaosActive: false, finished: true, won: false },
      event(next, "fail", "Incident window or error budget exhausted"),
    );
  }
  return next;
}

export function recoverIncident(
  state: IncidentRuntimeState,
  incident: WarRoomIncident,
): IncidentRuntimeState {
  if (state.phase !== "recover") return state;
  return withEvent(
    { ...state, phase: "postmortem", chaosActive: false, finished: true, won: true },
    event(state, "recover", `${incident.title} closed: recovery verified, budget ${state.spentUsd.toFixed(2)}`),
  );
}

/** Abort is an explicit stop: no chaos, no timers, terminal state. */
export function abortIncident(state: IncidentRuntimeState): IncidentRuntimeState {
  if (state.finished) return state;
  return withEvent(
    { ...state, phase: "postmortem", chaosActive: false, finished: true, won: false },
    event(state, "stop", "Incident aborted by operator"),
  );
}

export function stopIncident(state: IncidentRuntimeState): IncidentRuntimeState {
  if (state.finished && !state.chaosActive) return state;
  return withEvent(
    { ...state, chaosActive: false, finished: true },
    event(state, "stop", "Scenario chaos and timers stopped"),
  );
}

/**
 * The UI must consume this on every close/unmount path. It is an explicit
 * contract, not an implicit side effect of a state transition.
 */
export function incidentStopDirective(state: IncidentRuntimeState): IncidentStopDirective {
  return {
    incidentId: state.incidentId,
    clearChaos: true,
    stopTimers: true,
    phase: state.phase,
  };
}

/** Build the exact ChaosState the worker expects, scaled and then relieved. */
export function incidentChaosState(
  state: IncidentRuntimeState,
  incident: WarRoomIncident,
): ChaosState {
  const kind: ChaosKind = incident.chaosKind;
  const physics = CHAOS_PHYSICS[kind];
  const factor = Math.min(10, Math.max(0.1, incident.chaosMultiplier)) * (1 - clamp01(state.relief));
  return {
    active: state.chaosActive,
    kind,
    capacityPenalty: Math.min(0.99, round(physics.capacityPenalty * factor)),
    latencyPenaltyMs: round(physics.latencyPenaltyMs * factor, 1),
    targetNodeIds: [],
    targetRegion: null,
    startedAtTick: state.startedAtTick,
  };
}

export function incidentScore(state: IncidentRuntimeState, incident: WarRoomIncident): IncidentScore {
  const errScore = Math.max(0, 1 - state.peakErrorRate / Math.max(0.001, incident.maxErrorRate * 3));
  const p99Score = Math.max(0, 1 - state.peakP99Ms / Math.max(1, incident.sloP99Ms * 3));
  const budgetScore = Math.max(0, 1 - state.spentUsd / Math.max(0.01, incident.budgetUsd));
  return {
    scenarioId: incident.id,
    score: Math.round(100 * (0.35 * errScore + 0.25 * p99Score + 0.2 * budgetScore + 0.2 * (state.won ? 1 : 0))),
    mttrSeconds: round(state.elapsedSeconds, 2),
    peakErrorRate: clamp01(state.peakErrorRate),
    peakP99Ms: Math.max(0, finite(state.peakP99Ms)),
    budgetSpentUsd: Math.max(0, finite(state.spentUsd)),
    won: state.won,
  };
}

/** Deterministic post-mortem: authored cards first, then measured evidence. */
export function buildPostmortem(
  state: IncidentRuntimeState,
  incident: WarRoomIncident,
): PostMortemReport {
  const measured: PostMortemSection[] = [
    {
      heading: "Timeline",
      bodyMarkdown: [
        `Chaos injected at ×${incident.chaosMultiplier} for ${incident.chaosDurationSeconds}s.`,
        `Elapsed ${state.elapsedSeconds.toFixed(1)}s · tick ${state.tick} · phase ${state.phase}.`,
        ...state.events.map((entry) => `- ${entry.elapsedSeconds.toFixed(1)}s — ${entry.message}`),
      ].join("\n"),
    },
    {
      heading: "Measured impact",
      bodyMarkdown: `Peak p99 ${state.peakP99Ms.toFixed(0)}ms (SLO ${incident.sloP99Ms}ms) · peak error ${(state.peakErrorRate * 100).toFixed(2)}% · error budget remaining ${(state.errorBudgetRemaining * 100).toFixed(2)}% · spend $${state.spentUsd.toFixed(2)} of $${incident.budgetUsd}.`,
    },
    {
      heading: "Mitigations applied",
      bodyMarkdown:
        state.appliedActionIds.length === 0
          ? "No bounded mitigation was applied."
          : state.appliedActionIds
              .map((id) => `- ${incident.actions.find((action) => action.id === id)?.label ?? id}`)
              .join("\n"),
    },
    {
      heading: "Outcome",
      bodyMarkdown: state.won
        ? "Recovery verified: the SLO hold window completed before the error budget or clock expired."
        : "Recovery was not verified before the clock or error budget expired. Re-run with the required mitigations applied earlier.",
    },
  ];
  return {
    id: `pm-${incident.id}-${state.tick}`,
    title: `${incident.title} — post-mortem`,
    incidentDate: new Date(Math.round(state.elapsedSeconds * 1000)).toISOString(),
    severity: incident.severity,
    sections: [...incident.postmortemCards, ...measured],
    actionItems: incident.successCriteria.map((criterion) => `Verify: ${criterion}`),
    generatedAt: new Date(Math.round(state.elapsedSeconds * 1000)).toISOString(),
  };
}
