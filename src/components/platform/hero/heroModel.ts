/**
 * Pure teaching model for the hero mini-canvas demo.
 *
 * Every number here is a fixed classroom constant. There is no randomness, no
 * clock, no network, and no browser global: given the same controls and the
 * same sequence of inputs, these functions always return the same output.
 * This module is safe to import from a client component and from Node tests.
 */

/** Fixed constants chosen so each control has a predictable, inspectable effect. */
export const HERO = {
  BASE_ARRIVAL_RPS: 120,
  SPIKE_MULTIPLIER: 3,
  ATTACK_RPS: 140,
  API_CAPACITY_RPS: 100,
  DB_CAPACITY_RPS: 300,
  AUTOSCALE_FACTOR: 2,
  RETRY_RATIO: 0.35,
  MAX_RETRY_RPS: 120,
  BASE_ERROR_PCT: 0.2,
  MAX_ERROR_PCT: 92,
  MAX_P50_MS: 900,
  MAX_P99_MS: 2400,
  ERROR_PER_OVERLOAD: 24,
  ERROR_PER_ATTACK: 28,
  P50_BASE_MS: 34,
  P50_PER_OVERLOAD: 112,
  P50_PER_QUEUE: 48,
  P50_PER_ATTACK: 72,
  P99_BASE_MS: 92,
  P99_PER_OVERLOAD: 390,
  P99_PER_QUEUE: 220,
  P99_PER_ATTACK: 280,
  SMOOTHING_TAU_MS: 210,
  MAX_DT_MS: 64,
  HISTORY_LENGTH: 24,
  UI_PAINT_INTERVAL_MS: 100,
  TELEMETRY_SAMPLE_INTERVAL_MS: 500,
  STABLE_SAMPLE_REQUIRED: 2,
  SLO: {
    p50Latency: 80,
    p99Latency: 250,
    errorPct: 1,
    servedRps: 100,
  },
} as const;

/** Two autoscaled APIs are the largest capacity this demo can expose. */
export const MAX_AGGREGATE_API_CAPACITY_RPS =
  HERO.API_CAPACITY_RPS * HERO.AUTOSCALE_FACTOR * 2;

export interface HeroControls {
  /** Fault: triple the client arrival rate. */
  spike: boolean;
  /** Fault: take API B offline (defeated by failover). */
  kill: boolean;
  /** Fault: hostile traffic at the edge (defeated by the shield). */
  attack: boolean;
  /** Defense: drop hostile traffic at the edge. */
  shield: boolean;
  /** Defense: double per-API capacity. */
  autoscaling: boolean;
  /** Defense: restore API B and rebalance traffic. */
  failover: boolean;
}

export type HeroFault = "spike" | "kill" | "attack";
export type HeroDefense = "shield" | "autoscaling" | "failover";

export interface HeroValues {
  arrival: number;
  apiA: number;
  apiB: number;
  db: number;
  blocked: number;
  errorPct: number;
  attack: number;
  /** Offered traffic not successfully served, including overload drops and errors. */
  droppedRps: number;
  p50Latency: number;
  p99Latency: number;
  servedRps: number;
}

export type HeroValueKey = keyof HeroValues;

export interface HeroTelemetry {
  p50Latency: number;
  p99Latency: number;
  errorPct: number;
  servedRps: number;
}

export type HeroTelemetryKey = keyof HeroTelemetry;
export type HeroTelemetryHistory = Record<HeroTelemetryKey, number[]>;

export type HeroStage = "ready" | "break" | "inspect" | "apply" | "stabilize";

/** Where a telemetry sample was recorded, so pre-fix history can never be recovery evidence. */
export type HeroEvidencePhase = "baseline" | "fault" | "fix";

export interface HeroEvidence {
  phase: HeroEvidencePhase;
  /** Samples recorded after a fault that breached at least one SLO. */
  degradedSamples: number;
  /** Samples recorded after Apply Fix, regardless of verdict. */
  postFixSamples: number;
  /** Consecutive in-SLO samples recorded after Apply Fix. */
  consecutivePostFixInSlo: number;
}

export interface HeroMachineState {
  stage: HeroStage;
  controls: HeroControls;
  verified: boolean;
  announcement: string;
  fixCount: number;
  evidence: HeroEvidence;
}

export type HeroMachineAction =
  | { type: "TOGGLE_FAULT"; fault: HeroFault }
  | { type: "TOGGLE_DEFENSE"; defense: HeroDefense }
  | { type: "INSPECT"; breachCount: number }
  | { type: "APPLY_FIX" }
  | { type: "RECORD_SAMPLE"; sample: HeroTelemetry }
  | { type: "STABILIZE" }
  | { type: "RESET" };

export interface HeroFormula {
  id: HeroTelemetryKey | "arrival" | "seen" | "capacity" | "apiA" | "retries" | "db" | "droppedRps" | "overload" | "queuePressure" | "attackPressure" | "blocked" | "servedRps";
  label: string;
  expression: string;
}

export const VALUE_KEYS: readonly HeroValueKey[] = [
  "arrival",
  "apiA",
  "apiB",
  "db",
  "blocked",
  "errorPct",
  "attack",
  "droppedRps",
  "p50Latency",
  "p99Latency",
  "servedRps",
];

export const TELEMETRY_KEYS: readonly HeroTelemetryKey[] = [
  "p50Latency",
  "p99Latency",
  "errorPct",
  "servedRps",
];

export const FAULT_ORDER: readonly HeroFault[] = ["spike", "kill", "attack"];
export const DEFENSE_ORDER: readonly HeroDefense[] = ["shield", "autoscaling", "failover"];

export const FAULT_LABELS: Record<HeroFault, string> = {
  spike: "Spike traffic 3×",
  kill: "Kill an API node",
  attack: "Simulate attack",
};

export const DEFENSE_LABELS: Record<HeroDefense, string> = {
  shield: "Edge shield",
  autoscaling: "Autoscaling ×2",
  failover: "API B failover",
};

export const VALUE_LIMITS: Record<HeroValueKey, readonly [number, number]> = {
  arrival: [0, 1000],
  apiA: [0, 2000],
  apiB: [0, 2000],
  db: [0, 3000],
  blocked: [0, HERO.ATTACK_RPS],
  errorPct: [0, HERO.MAX_ERROR_PCT],
  attack: [0, HERO.ATTACK_RPS],
  droppedRps: [0, HERO.BASE_ARRIVAL_RPS * HERO.SPIKE_MULTIPLIER + HERO.ATTACK_RPS],
  p50Latency: [0, HERO.MAX_P50_MS],
  p99Latency: [0, HERO.MAX_P99_MS],
  servedRps: [0, MAX_AGGREGATE_API_CAPACITY_RPS],
};

/** Human-readable formulas rendered by the on-page model inspector. */
export const HERO_FORMULAS: readonly HeroFormula[] = [
  { id: "arrival", label: "Client arrivals", expression: "120 × (spike ? 3 : 1)" },
  { id: "seen", label: "Traffic seen by APIs", expression: "arrivals + (attack && !shield ? 140 : 0)" },
  { id: "capacity", label: "Capacity per API", expression: "100 × (autoscaling ? 2 : 1)" },
  {
    id: "apiA",
    label: "API A / API B routing",
    expression: "failed node, no failover: A = seen, B = 0 · otherwise: A = B = seen / 2",
  },
  { id: "retries", label: "Retry amplification", expression: "min(120, 0.35 × Σ max(0, api − capacity))" },
  { id: "db", label: "Database load", expression: "seen + retries" },
  { id: "droppedRps", label: "Dropped / failed RPS", expression: "max(0, seen − servedRps)" },
  { id: "overload", label: "API overload", expression: "Σ max(0, api / capacity − 1)" },
  { id: "queuePressure", label: "DB queue pressure", expression: "max(0, db / 300 − 1)" },
  { id: "attackPressure", label: "Attack pressure", expression: "attack && !shield ? 1 : 0" },
  { id: "blocked", label: "Blocked at edge", expression: "attack && shield ? 140 : 0" },
  {
    id: "errorPct",
    label: "Error % (SLO ≤ 1%)",
    expression: "clamp(0.2 + 24 × overload + 28 × attackPressure, 0, 92)",
  },
  {
    id: "p50Latency",
    label: "p50 ms (SLO ≤ 80)",
    expression: "clamp(34 + 112 × overload + 48 × queuePressure + 72 × attackPressure, 0, 900)",
  },
  {
    id: "p99Latency",
    label: "p99 ms (SLO ≤ 250)",
    expression: "clamp(92 + 390 × overload + 220 × queuePressure + 280 × attackPressure, 0, 2400)",
  },
  {
    id: "servedRps",
    label: "Served RPS (SLO ≥ 100)",
    expression: "min(seen × (1 − errorPct / 100), active APIs × capacity)",
  },
];

export const INITIAL_CONTROLS: Readonly<HeroControls> = Object.freeze({
  spike: false,
  kill: false,
  attack: false,
  shield: false,
  autoscaling: false,
  failover: false,
});

/** Coerce any input to a finite number inside [min, max]. */
export function clampFinite(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  if (value === Number.POSITIVE_INFINITY) return max;
  if (value === Number.NEGATIVE_INFINITY) return min;
  return Math.min(max, Math.max(min, value));
}

export function hasFault(controls: HeroControls): boolean {
  return controls.spike || controls.kill || controls.attack;
}

export function defensesApplied(controls: HeroControls): HeroDefense[] {
  return DEFENSE_ORDER.filter((defense) => controls[defense]);
}

export function allDefensesApplied(controls: HeroControls): boolean {
  return defensesApplied(controls).length === DEFENSE_ORDER.length;
}

export function apiCapacityFor(controls: HeroControls): number {
  return HERO.API_CAPACITY_RPS * (controls.autoscaling ? HERO.AUTOSCALE_FACTOR : 1);
}

function activeApiCapacityFor(controls: HeroControls): number {
  return apiCapacityFor(controls) * (controls.kill && !controls.failover ? 1 : 2);
}

/** Deterministic steady-state values for a control combination. */
export function targetValuesFor(controls: HeroControls): HeroValues {
  const arrival = HERO.BASE_ARRIVAL_RPS * (controls.spike ? HERO.SPIKE_MULTIPLIER : 1);
  // Shielded traffic is dropped at the edge: it never reaches an API or the DB.
  const attackLoad = controls.attack && !controls.shield ? HERO.ATTACK_RPS : 0;
  const seen = arrival + attackLoad;
  const capacity = apiCapacityFor(controls);
  const aggregateCapacity = activeApiCapacityFor(controls);
  // Failover restores API B and rebalances; a bare kill sends everything to A.
  const apiA = controls.kill && !controls.failover ? seen : seen / 2;
  const apiB = controls.kill && !controls.failover ? 0 : seen / 2;
  // Overloaded apps retry, which is why the DB can see more than the client sent.
  const retries = clampFinite(
    Math.max(0, apiA - capacity) * HERO.RETRY_RATIO +
      Math.max(0, apiB - capacity) * HERO.RETRY_RATIO,
    0,
    HERO.MAX_RETRY_RPS,
  );
  const db = seen + retries;
  const overload =
    Math.max(0, apiA / capacity - 1) + Math.max(0, apiB / capacity - 1);
  const queuePressure = Math.max(0, db / HERO.DB_CAPACITY_RPS - 1);
  const attackPressure = attackLoad > 0 ? 1 : 0;
  const errorPct = clampFinite(
    HERO.BASE_ERROR_PCT +
      overload * HERO.ERROR_PER_OVERLOAD +
      attackPressure * HERO.ERROR_PER_ATTACK,
    0,
    HERO.MAX_ERROR_PCT,
  );
  const servedRps = clampFinite(
    Math.min(seen * (1 - errorPct / 100), aggregateCapacity),
    0,
    aggregateCapacity,
  );
  const droppedRps = clampFinite(seen - servedRps, 0, seen);

  return {
    arrival,
    apiA,
    apiB,
    db,
    blocked: controls.attack && controls.shield ? HERO.ATTACK_RPS : 0,
    errorPct,
    attack: attackLoad,
    droppedRps,
    p50Latency: clampFinite(
      HERO.P50_BASE_MS +
        overload * HERO.P50_PER_OVERLOAD +
        queuePressure * HERO.P50_PER_QUEUE +
        attackPressure * HERO.P50_PER_ATTACK,
      0,
      HERO.MAX_P50_MS,
    ),
    p99Latency: clampFinite(
      HERO.P99_BASE_MS +
        overload * HERO.P99_PER_OVERLOAD +
        queuePressure * HERO.P99_PER_QUEUE +
        attackPressure * HERO.P99_PER_ATTACK,
      0,
      HERO.MAX_P99_MS,
    ),
    servedRps,
  };
}

export function initialValues(): HeroValues {
  return { ...targetValuesFor(INITIAL_CONTROLS) };
}

/** Extract the four displayed signals from a full values record. */
export function telemetryFromValues(values: HeroValues): HeroTelemetry {
  return {
    p50Latency: clampFinite(values.p50Latency, 0, HERO.MAX_P50_MS),
    p99Latency: clampFinite(values.p99Latency, 0, HERO.MAX_P99_MS),
    errorPct: clampFinite(values.errorPct, 0, HERO.MAX_ERROR_PCT),
    servedRps: clampFinite(values.servedRps, 0, MAX_AGGREGATE_API_CAPACITY_RPS),
  };
}

export function initialTelemetry(): HeroTelemetry {
  return telemetryFromValues(initialValues());
}

export function isWithinSlo(sample: HeroTelemetry): boolean {
  const { SLO } = HERO;
  return (
    sample.p50Latency <= SLO.p50Latency &&
    sample.p99Latency <= SLO.p99Latency &&
    sample.errorPct <= SLO.errorPct &&
    sample.servedRps >= SLO.servedRps
  );
}

export function breachedSloKeys(sample: HeroTelemetry): HeroTelemetryKey[] {
  const { SLO } = HERO;
  const breached: HeroTelemetryKey[] = [];
  if (sample.p50Latency > SLO.p50Latency) breached.push("p50Latency");
  if (sample.p99Latency > SLO.p99Latency) breached.push("p99Latency");
  if (sample.errorPct > SLO.errorPct) breached.push("errorPct");
  if (sample.servedRps < SLO.servedRps) breached.push("servedRps");
  return breached;
}

export function initialTelemetryHistory(): HeroTelemetryHistory {
  const baseline = initialTelemetry();
  return {
    p50Latency: Array.from({ length: HERO.HISTORY_LENGTH }, () => baseline.p50Latency),
    p99Latency: Array.from({ length: HERO.HISTORY_LENGTH }, () => baseline.p99Latency),
    errorPct: Array.from({ length: HERO.HISTORY_LENGTH }, () => baseline.errorPct),
    servedRps: Array.from({ length: HERO.HISTORY_LENGTH }, () => baseline.servedRps),
  };
}

/** Append one sample and keep the rolling window bounded and immutable. */
export function appendTelemetrySample(
  history: HeroTelemetryHistory,
  sample: HeroTelemetry,
): HeroTelemetryHistory {
  const next = telemetryFromValues({
    ...initialValues(),
    ...sample,
  });
  const result = {} as HeroTelemetryHistory;
  TELEMETRY_KEYS.forEach((key) => {
    const series = history[key] ?? [];
    const value = next[key];
    result[key] =
      series.length >= HERO.HISTORY_LENGTH
        ? [...series.slice(series.length - HERO.HISTORY_LENGTH + 1), value]
        : [...series, value];
  });
  return result;
}

/** Rebuild one telemetry sample from a history column. */
export function historySampleAt(
  history: HeroTelemetryHistory,
  index: number,
): HeroTelemetry {
  const at = (key: HeroTelemetryKey): number => {
    const series = history[key] ?? [];
    const clampedIndex = Math.min(series.length - 1, Math.max(0, index));
    return series[clampedIndex] ?? initialTelemetry()[key];
  };
  return {
    p50Latency: at("p50Latency"),
    p99Latency: at("p99Latency"),
    errorPct: at("errorPct"),
    servedRps: at("servedRps"),
  };
}

/** Number of trailing samples that are all inside the SLO envelope. */
export function countTrailingWithinSlo(history: HeroTelemetryHistory): number {
  const length = TELEMETRY_KEYS.reduce(
    (max, key) => Math.max(max, history[key]?.length ?? 0),
    0,
  );
  let count = 0;
  for (let index = length - 1; index >= 0; index -= 1) {
    if (!isWithinSlo(historySampleAt(history, index))) break;
    count += 1;
  }
  return count;
}

export function initialEvidence(): HeroEvidence {
  return {
    phase: "baseline",
    degradedSamples: 0,
    postFixSamples: 0,
    consecutivePostFixInSlo: 0,
  };
}

/** Only the phase supplied by the owner decides what a sample counts as. */
export function recordEvidence(
  evidence: HeroEvidence,
  sample: HeroTelemetry,
  phase: HeroEvidencePhase,
): HeroEvidence {
  if (phase === "baseline") {
    return { ...evidence, phase };
  }
  if (phase === "fault") {
    return {
      phase,
      degradedSamples: evidence.degradedSamples + (isWithinSlo(sample) ? 0 : 1),
      postFixSamples: 0,
      consecutivePostFixInSlo: 0,
    };
  }
  return {
    phase,
    degradedSamples: evidence.degradedSamples,
    postFixSamples: evidence.postFixSamples + 1,
    consecutivePostFixInSlo: isWithinSlo(sample)
      ? evidence.consecutivePostFixInSlo + 1
      : 0,
  };
}

/** Baseline history and pre-fix samples are never eligible as recovery proof. */
export function evidencePhaseFor(state: HeroMachineState): HeroEvidencePhase {
  if (state.stage === "ready") return "baseline";
  if (state.stage === "apply" || state.stage === "stabilize") return "fix";
  return "fault";
}

/**
 * Exponential smoothing toward the deterministic target. The 64 ms cap keeps
 * a resumed background tab from teleporting the telemetry; callers that want a
 * settled state can repeat fixed-size steps with `settleValues`.
 */
export function stepValues(
  current: HeroValues,
  controls: HeroControls,
  dtMs: number,
): HeroValues {
  const dt = clampFinite(dtMs, 0, HERO.MAX_DT_MS);
  const alpha = 1 - Math.exp(-dt / HERO.SMOOTHING_TAU_MS);
  const target = targetValuesFor(controls);
  const next = {} as HeroValues;
  VALUE_KEYS.forEach((key) => {
    const [min, max] = VALUE_LIMITS[key];
    const from = Number.isFinite(current[key]) ? current[key] : min;
    next[key] = clampFinite(from + (target[key] - from) * alpha, min, max);
  });

  // Capacity can change before the smoothed signals catch up. Enforce the
  // current completion bound on every step, then account for all unserved offers.
  const aggregateCapacity = activeApiCapacityFor(controls);
  next.servedRps = clampFinite(Math.min(next.servedRps, aggregateCapacity), 0, aggregateCapacity);
  const offeredRps = clampFinite(next.apiA + next.apiB, 0, VALUE_LIMITS.droppedRps[1]);
  next.droppedRps = clampFinite(offeredRps - next.servedRps, 0, VALUE_LIMITS.droppedRps[1]);
  return next;
}

/** Convenience for tests and static snapshots: fixed-size deterministic steps. */
export function settleValues(controls: HeroControls, steps = 240): HeroValues {
  let values = initialValues();
  for (let i = 0; i < steps; i += 1) {
    values = stepValues(values, controls, HERO.MAX_DT_MS);
  }
  return values;
}

export function initialMachineState(): HeroMachineState {
  return {
    stage: "ready",
    controls: { ...INITIAL_CONTROLS },
    verified: false,
    announcement: "Baseline stable. Choose a fault to start the break/inspect/fix/stabilize loop.",
    fixCount: 0,
    evidence: initialEvidence(),
  };
}

/** Pure state machine for the teaching loop. No timers or DOM access. */
export function reduceHeroMachine(
  state: HeroMachineState,
  action: HeroMachineAction,
): HeroMachineState {
  switch (action.type) {
    case "TOGGLE_FAULT": {
      const controls: HeroControls = {
        ...state.controls,
        [action.fault]: !state.controls[action.fault],
      };
      const enabled = controls[action.fault];
      return {
        ...state,
        controls,
        stage: hasFault(controls) ? "break" : "ready",
        verified: false,
        // Any topology/fault change starts a fresh loop: old evidence is void.
        evidence: initialEvidence(),
        announcement: enabled
          ? `${FAULT_LABELS[action.fault]} started. Inspect the SLOs before applying a fix.`
          : `${FAULT_LABELS[action.fault]} stopped. ${hasFault(controls) ? "Other faults are still active." : "Faults cleared."}`,
      };
    }
    case "TOGGLE_DEFENSE": {
      const controls: HeroControls = {
        ...state.controls,
        [action.defense]: !state.controls[action.defense],
      };
      const enabled = controls[action.defense];
      return {
        ...state,
        controls,
        stage: hasFault(controls) ? "break" : "ready",
        verified: false,
        evidence: initialEvidence(),
        announcement: `${DEFENSE_LABELS[action.defense]} ${enabled ? "enabled — defense active." : "disabled — defense removed."} Re-inspect before applying the fix.`,
      };
    }
    case "INSPECT": {
      if (!hasFault(state.controls)) {
        return {
          ...state,
          announcement: "Inspect: no active fault. The baseline is already stable.",
        };
      }
      return {
        ...state,
        stage: "inspect",
        verified: false,
        announcement:
          action.breachCount === 0
            ? "Inspecting SLOs: all four signals are within target."
            : `Inspecting SLOs: ${action.breachCount} of 4 signals are outside target.`,
      };
    }
    case "APPLY_FIX": {
      if (!hasFault(state.controls)) {
        return {
          ...state,
          announcement: "Apply Fix: nothing to repair while the baseline is stable.",
        };
      }
      if (state.stage !== "inspect") {
        return {
          ...state,
          announcement: "Apply Fix blocked: inspect the SLOs first (Break → Inspect → Apply Fix).",
        };
      }
      const controls: HeroControls = {
        ...state.controls,
        shield: true,
        autoscaling: true,
        failover: true,
      };
      return {
        ...state,
        controls,
        stage: "apply",
        verified: false,
        fixCount: state.fixCount + 1,
        evidence: {
          phase: "fix",
          // Degradation observed during the fault remains evidence; post-fix proof starts empty.
          degradedSamples: state.evidence.degradedSamples,
          postFixSamples: 0,
          consecutivePostFixInSlo: 0,
        },
        announcement:
          "Applying fix: edge shield on, autoscaling ×2, API B failover. Collecting post-fix samples before verification.",
      };
    }
    case "RECORD_SAMPLE": {
      const phase = evidencePhaseFor(state);
      if (phase === "baseline") return state;
      return {
        ...state,
        evidence: recordEvidence(state.evidence, action.sample, phase),
      };
    }
    case "STABILIZE": {
      if (state.stage !== "apply") {
        return {
          ...state,
          announcement: "Stabilize blocked: apply the fix before verifying recovery.",
        };
      }
      if (state.evidence.degradedSamples === 0) {
        return {
          ...state,
          announcement: "Stabilize blocked: no degraded sample was recorded after the fault.",
        };
      }
      const { consecutivePostFixInSlo } = state.evidence;
      if (consecutivePostFixInSlo < HERO.STABLE_SAMPLE_REQUIRED) {
        return {
          ...state,
          announcement: `Still stabilizing: ${consecutivePostFixInSlo} of ${HERO.STABLE_SAMPLE_REQUIRED} consecutive in-SLO samples recorded after Apply Fix. Keep observing.`,
        };
      }
      return {
        ...state,
        stage: "stabilize",
        verified: true,
        announcement: `Recovery verified: all four SLOs within target for ${consecutivePostFixInSlo} consecutive samples recorded after Apply Fix.`,
      };
    }
    case "RESET":
      return initialMachineState();
    default:
      return state;
  }
}
