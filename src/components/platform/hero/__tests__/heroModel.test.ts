import { describe, expect, it } from "vitest";
import {
  HERO,
  HERO_FORMULAS,
  INITIAL_CONTROLS,
  TELEMETRY_KEYS,
  VALUE_KEYS,
  VALUE_LIMITS,
  appendTelemetrySample,
  apiCapacityFor,
  allDefensesApplied,
  breachedSloKeys,
  clampFinite,
  countTrailingWithinSlo,
  defensesApplied,
  historySampleAt,
  hasFault,
  initialEvidence,
  initialMachineState,
  initialTelemetry,
  initialTelemetryHistory,
  initialValues,
  isWithinSlo,
  recordEvidence,
  reduceHeroMachine,
  settleValues,
  stepValues,
  targetValuesFor,
  telemetryFromValues,
  type HeroControls,
  type HeroMachineAction,
  type HeroMachineState,
  type HeroTelemetry,
  type HeroTelemetryHistory,
  type HeroValues,
} from "@/components/platform/hero/heroModel";

function controls(partial: Partial<HeroControls> = {}): HeroControls {
  return { ...INITIAL_CONTROLS, ...partial };
}

function settledSample(c: HeroControls): HeroTelemetry {
  return telemetryFromValues(settleValues(c));
}

function expectFinite(value: number, message?: string): void {
  expect(Number.isFinite(value), message ?? "value must be finite").toBe(true);
}

function expectFiniteValues(values: HeroValues): void {
  VALUE_KEYS.forEach((key) => {
    expectFinite(values[key], `${key} must be finite`);
    const [min, max] = VALUE_LIMITS[key];
    expect(values[key]).toBeGreaterThanOrEqual(min);
    expect(values[key]).toBeLessThanOrEqual(max);
  });
}

function expectFiniteTelemetry(sample: HeroTelemetry): void {
  TELEMETRY_KEYS.forEach((key) =>
    expectFinite(sample[key], `${key} must be finite`),
  );
}

function expectFiniteHistory(history: HeroTelemetryHistory): void {
  TELEMETRY_KEYS.forEach((key) => {
    expect(history[key].length).toBeLessThanOrEqual(HERO.HISTORY_LENGTH);
    history[key].forEach((value) => expectFinite(value, `${key} must be finite`));
  });
}

function applySequence(actions: HeroMachineAction[]): HeroMachineState {
  let state = initialMachineState();
  for (const action of actions) state = reduceHeroMachine(state, action);
  return state;
}

describe("determinism", () => {
  it("targets and telemetry are pure functions of controls", () => {
    const scenario = controls({ spike: true, attack: true });
    expect(targetValuesFor(scenario)).toEqual(targetValuesFor(scenario));
    expect(settledSample(scenario)).toEqual(settledSample(scenario));
    expect(initialTelemetry()).toEqual(initialTelemetry());
    expect(initialValues()).toEqual(initialValues());
  });

  it("identical dt sequences produce identical interpolated values", () => {
    const scenario = controls({ kill: true, attack: true });
    const dts = [16, 16, 33, 0, 64, 12, 50, 16, 64, 7];
    let a = initialValues();
    let b = initialValues();
    dts.forEach((dt) => {
      a = stepValues(a, scenario, dt);
      b = stepValues(b, scenario, dt);
    });
    expect(a).toEqual(b);
    expect(a).toEqual(stepValues(a, scenario, 0));
  });

  it("the state machine is deterministic for the same action list", () => {
    const degraded = settledSample(controls({ spike: true, attack: true }));
    const recovered = settledSample(controls());
    const actions: HeroMachineAction[] = [
      { type: "TOGGLE_FAULT", fault: "attack" },
      { type: "RECORD_SAMPLE", sample: degraded },
      { type: "INSPECT", breachCount: 3 },
      { type: "APPLY_FIX" },
      { type: "RECORD_SAMPLE", sample: recovered },
      { type: "RECORD_SAMPLE", sample: recovered },
      { type: "STABILIZE" },
    ];
    expect(applySequence(actions)).toEqual(applySequence(actions));
    expect(applySequence(actions).verified).toBe(true);
  });

  it("formula metadata is complete and inspectable", () => {
    const ids = HERO_FORMULAS.map((formula) => formula.id);
    expect(new Set(ids).size).toBe(ids.length);
    TELEMETRY_KEYS.forEach((key) => expect(ids).toContain(key));
    ["arrival", "seen", "capacity", "retries", "db", "droppedRps", "overload", "queuePressure", "attackPressure", "blocked"].forEach(
      (id) => expect(ids).toContain(id),
    );
    HERO_FORMULAS.forEach((formula) => {
      expect(formula.label.length).toBeGreaterThan(0);
      expect(formula.expression.length).toBeGreaterThan(0);
      expect(formula.expression).not.toContain("/ 0");
    });
    const routing = HERO_FORMULAS.find((formula) => formula.id === "apiA");
    expect(routing?.expression).toContain("A = seen, B = 0");
    expect(routing?.expression).toContain("A = B = seen / 2");
    expect(routing?.expression).not.toContain("seen / 0");
  });
});

describe("degradation", () => {
  it("starts inside every SLO with the full baseline history", () => {
    const sample = settledSample(controls());
    expect(isWithinSlo(sample)).toBe(true);
    expect(breachedSloKeys(sample)).toEqual([]);
    expect(sample.p50Latency).toBe(HERO.P50_BASE_MS);
    expect(sample.p99Latency).toBe(HERO.P99_BASE_MS);
    expect(sample.errorPct).toBe(HERO.BASE_ERROR_PCT);
    expect(hasFault(INITIAL_CONTROLS)).toBe(false);
    expect(initialTelemetryHistory().p50Latency).toHaveLength(HERO.HISTORY_LENGTH);
  });

  it("spiking traffic overloads both APIs, the DB, and three SLO signals", () => {
    const c = controls({ spike: true });
    const target = targetValuesFor(c);
    const sample = settledSample(c);

    expect(target.arrival).toBe(HERO.BASE_ARRIVAL_RPS * HERO.SPIKE_MULTIPLIER);
    expect(target.apiA).toBeGreaterThan(apiCapacityFor(c));
    expect(target.apiB).toBeGreaterThan(apiCapacityFor(c));
    expect(target.db).toBeGreaterThan(HERO.DB_CAPACITY_RPS);
    expect(target.servedRps).toBe(2 * apiCapacityFor(c));
    expect(target.droppedRps).toBe(target.arrival - target.servedRps);
    expect(sample.p50Latency).toBeGreaterThan(HERO.SLO.p50Latency);
    expect(sample.p99Latency).toBeGreaterThan(HERO.SLO.p99Latency);
    expect(sample.errorPct).toBeGreaterThan(HERO.SLO.errorPct);
    expect(isWithinSlo(sample)).toBe(false);
    expect(breachedSloKeys(sample)).toEqual(["p50Latency", "p99Latency", "errorPct"]);
  });

  it("killing an API node pushes all traffic to A and breaches the error SLO", () => {
    const c = controls({ kill: true });
    const target = targetValuesFor(c);
    const sample = settledSample(c);

    expect(target.apiB).toBe(0);
    expect(target.apiA).toBeCloseTo(HERO.BASE_ARRIVAL_RPS, 10);
    expect(target.servedRps).toBe(apiCapacityFor(c));
    expect(target.droppedRps).toBeCloseTo(HERO.BASE_ARRIVAL_RPS - apiCapacityFor(c), 10);
    expect(sample.errorPct).toBeGreaterThan(HERO.SLO.errorPct);
    expect(breachedSloKeys(sample)).toContain("errorPct");
    expect(isWithinSlo(sample)).toBe(false);
  });

  it("an unshielded attack reaches the APIs and degrades latency and error signals", () => {
    const c = controls({ attack: true });
    const target = targetValuesFor(c);
    const sample = settledSample(c);

    expect(target.attack).toBe(HERO.ATTACK_RPS);
    expect(target.blocked).toBe(0);
    expect(target.apiA).toBeGreaterThan(apiCapacityFor(c));
    expect(target.db).toBeGreaterThan(HERO.BASE_ARRIVAL_RPS);
    expect(sample.p50Latency).toBeGreaterThan(HERO.SLO.p50Latency);
    expect(sample.p99Latency).toBeGreaterThan(HERO.SLO.p99Latency);
    expect(sample.errorPct).toBeGreaterThan(HERO.SLO.errorPct);
  });

  it("a shield blocks the attack at the edge and preserves the SLOs", () => {
    const c = controls({ attack: true, shield: true });
    const target = targetValuesFor(c);
    const sample = settledSample(c);

    expect(target.attack).toBe(0);
    expect(target.blocked).toBe(HERO.ATTACK_RPS);
    expect(target.apiA).toBeCloseTo(HERO.BASE_ARRIVAL_RPS / 2, 10);
    expect(isWithinSlo(sample)).toBe(true);
  });

  it("combined faults are worse than either fault alone", () => {
    const spikeOnly = settledSample(controls({ spike: true }));
    const attackOnly = settledSample(controls({ attack: true }));
    const combined = settledSample(controls({ spike: true, attack: true }));
    expect(combined.errorPct).toBeGreaterThan(spikeOnly.errorPct);
    expect(combined.errorPct).toBeGreaterThan(attackOnly.errorPct);
    expect(combined.p99Latency).toBeGreaterThan(attackOnly.p99Latency);
  });

  it("a live sample follows the target without overshooting it", () => {
    const c = controls({ spike: true, attack: true });
    const target = targetValuesFor(c);
    let values = initialValues();
    for (let i = 0; i < 120; i += 1) {
      const next = stepValues(values, c, HERO.MAX_DT_MS);
      VALUE_KEYS.forEach((key) => {
        const towardTarget = Math.abs(next[key] - target[key]) <= Math.abs(values[key] - target[key]);
        expect(towardTarget, `${key} must move toward its target`).toBe(true);
      });
      values = next;
    }
    expectFiniteValues(values);
  });
});

describe("recovery", () => {
  const degradedSample = settledSample(controls({ spike: true, attack: true }));
  const recoveredSample = settledSample(controls());

  it("Apply Fix enables all explicit defenses without hiding the faults", () => {
    const state = applySequence([
      { type: "TOGGLE_FAULT", fault: "spike" },
      { type: "TOGGLE_FAULT", fault: "kill" },
      { type: "TOGGLE_FAULT", fault: "attack" },
      { type: "INSPECT", breachCount: 3 },
      { type: "APPLY_FIX" },
    ]);

    expect(hasFault(state.controls)).toBe(true);
    expect(defensesApplied(state.controls)).toEqual(["shield", "autoscaling", "failover"]);
    expect(allDefensesApplied(state.controls)).toBe(true);
    expect(state.stage).toBe("apply");
    expect(state.fixCount).toBe(1);
    expect(state.evidence.phase).toBe("fix");
  });

  it("fixes restore every SLO even while all three faults remain active", () => {
    const faulted = controls({ spike: true, kill: true, attack: true });
    expect(isWithinSlo(settledSample(faulted))).toBe(false);

    const fixed: HeroControls = { ...faulted, shield: true, autoscaling: true, failover: true };
    const sample = settledSample(fixed);
    expect(isWithinSlo(sample)).toBe(true);
    expect(breachedSloKeys(sample)).toEqual([]);
    expect(targetValuesFor(fixed).apiA).toBeCloseTo(HERO.BASE_ARRIVAL_RPS * HERO.SPIKE_MULTIPLIER / 2, 10);
    expect(targetValuesFor(fixed).apiB).toBeCloseTo(HERO.BASE_ARRIVAL_RPS * HERO.SPIKE_MULTIPLIER / 2, 10);
  });

  it("regression: Apply Fix without Inspect is rejected", () => {
    const skipped = applySequence([
      { type: "TOGGLE_FAULT", fault: "attack" },
      { type: "RECORD_SAMPLE", sample: degradedSample },
      { type: "APPLY_FIX" },
    ]);
    expect(skipped.stage).toBe("break");
    expect(skipped.verified).toBe(false);
    expect(skipped.fixCount).toBe(0);
    expect(defensesApplied(skipped.controls)).toEqual([]);
    expect(skipped.announcement).toContain("inspect the SLOs first");

    const onlySample = applySequence([
      { type: "TOGGLE_FAULT", fault: "attack" },
      { type: "RECORD_SAMPLE", sample: degradedSample },
      { type: "APPLY_FIX" },
      { type: "STABILIZE" },
    ]);
    expect(onlySample.verified).toBe(false);
    expect(onlySample.stage).toBe("break");
  });

  it("regression: Stabilize cannot verify with no degraded or post-fix evidence", () => {
    const noEvidence = applySequence([
      { type: "TOGGLE_FAULT", fault: "attack" },
      { type: "INSPECT", breachCount: 3 },
      { type: "APPLY_FIX" },
      { type: "STABILIZE" },
    ]);
    expect(noEvidence.verified).toBe(false);
    expect(noEvidence.evidence.degradedSamples).toBe(0);
    expect(noEvidence.evidence.postFixSamples).toBe(0);
    expect(noEvidence.announcement).toContain("no degraded sample");

    const preFixOnly = applySequence([
      { type: "TOGGLE_FAULT", fault: "attack" },
      { type: "RECORD_SAMPLE", sample: degradedSample },
      { type: "INSPECT", breachCount: 3 },
      { type: "APPLY_FIX" },
      { type: "STABILIZE" },
    ]);
    expect(preFixOnly.verified).toBe(false);
    expect(preFixOnly.stage).toBe("apply");
    expect(preFixOnly.evidence.consecutivePostFixInSlo).toBe(0);
    expect(preFixOnly.announcement).toContain("Still stabilizing");
  });

  it("valid Break → Inspect → Apply Fix → Stabilize verifies from post-fix samples only", () => {
    const state = applySequence([
      { type: "TOGGLE_FAULT", fault: "attack" },
      { type: "RECORD_SAMPLE", sample: degradedSample },
      { type: "INSPECT", breachCount: 3 },
      { type: "APPLY_FIX" },
      { type: "RECORD_SAMPLE", sample: recoveredSample },
      { type: "RECORD_SAMPLE", sample: recoveredSample },
      { type: "STABILIZE" },
    ]);
    expect(state.stage).toBe("stabilize");
    expect(state.verified).toBe(true);
    expect(state.evidence.degradedSamples).toBe(1);
    expect(state.evidence.postFixSamples).toBe(HERO.STABLE_SAMPLE_REQUIRED);
    expect(state.announcement).toContain("recorded after Apply Fix");
  });

  it("prefilled baseline and pre-fix samples never count as recovery evidence", () => {
    let state = initialMachineState();
    const history = initialTelemetryHistory();
    // 24 prefilled baseline samples plus fresh baseline samples in the ready stage.
    for (let i = 0; i < HERO.HISTORY_LENGTH; i += 1) {
      state = reduceHeroMachine(state, { type: "RECORD_SAMPLE", sample: historySampleAt(history, i) });
    }
    expect(state.evidence).toEqual(initialEvidence());

    state = applySequence([
      { type: "TOGGLE_FAULT", fault: "spike" },
      { type: "RECORD_SAMPLE", sample: degradedSample },
      { type: "INSPECT", breachCount: 3 },
      { type: "APPLY_FIX" },
    ]);
    expect(state.evidence.postFixSamples).toBe(0);
    expect(reduceHeroMachine(state, { type: "STABILIZE" }).verified).toBe(false);
  });

  it("a breaching post-fix sample resets the consecutive recovery counter", () => {
    const state = applySequence([
      { type: "TOGGLE_FAULT", fault: "attack" },
      { type: "RECORD_SAMPLE", sample: degradedSample },
      { type: "INSPECT", breachCount: 3 },
      { type: "APPLY_FIX" },
      { type: "RECORD_SAMPLE", sample: recoveredSample },
      { type: "RECORD_SAMPLE", sample: degradedSample },
      { type: "RECORD_SAMPLE", sample: recoveredSample },
    ]);
    expect(state.evidence.postFixSamples).toBe(3);
    expect(state.evidence.consecutivePostFixInSlo).toBe(1);
    expect(reduceHeroMachine(state, { type: "STABILIZE" }).verified).toBe(false);
  });

  it("Stabilize requires the Apply stage", () => {
    const fromBreak = applySequence([
      { type: "TOGGLE_FAULT", fault: "attack" },
      { type: "RECORD_SAMPLE", sample: degradedSample },
      { type: "STABILIZE" },
    ]);
    expect(fromBreak.verified).toBe(false);
    expect(fromBreak.announcement).toContain("apply the fix before verifying");

    const fromInspect = applySequence([
      { type: "TOGGLE_FAULT", fault: "attack" },
      { type: "RECORD_SAMPLE", sample: degradedSample },
      { type: "INSPECT", breachCount: 3 },
      { type: "STABILIZE" },
    ]);
    expect(fromInspect.stage).toBe("inspect");
    expect(fromInspect.verified).toBe(false);
  });

  it("the fix becomes visibly verifiable through the telemetry history", () => {
    const fixed: HeroControls = {
      ...controls({ spike: true, kill: true, attack: true }),
      shield: true,
      autoscaling: true,
      failover: true,
    };
    const sample = settledSample(fixed);
    let history = initialTelemetryHistory();
    for (let i = 0; i < HERO.STABLE_SAMPLE_REQUIRED; i += 1) {
      history = appendTelemetrySample(history, sample);
    }
    expect(countTrailingWithinSlo(history)).toBeGreaterThanOrEqual(HERO.STABLE_SAMPLE_REQUIRED);
    expect(historySampleAt(history, history.p50Latency.length - 1)).toEqual(sample);
  });

  it("recordEvidence ignores baseline and only counts post-fix samples after the fix", () => {
    expect(recordEvidence(initialEvidence(), recoveredSample, "baseline")).toEqual(initialEvidence());
    const faulted = recordEvidence(initialEvidence(), degradedSample, "fault");
    expect(faulted.degradedSamples).toBe(1);
    expect(faulted.consecutivePostFixInSlo).toBe(0);
    const fixed = recordEvidence(faulted, recoveredSample, "fix");
    expect(fixed.postFixSamples).toBe(1);
    expect(fixed.consecutivePostFixInSlo).toBe(1);
  });
});

describe("reset", () => {
  it("returns controls, stage, telemetry, and history to the clean baseline", () => {
    const chaos = applySequence([
      { type: "TOGGLE_FAULT", fault: "spike" },
      { type: "TOGGLE_FAULT", fault: "kill" },
      { type: "TOGGLE_FAULT", fault: "attack" },
      { type: "TOGGLE_DEFENSE", defense: "shield" },
      { type: "INSPECT", breachCount: 4 },
      { type: "APPLY_FIX" },
    ]);
    expect(hasFault(chaos.controls)).toBe(true);

    const reset = reduceHeroMachine(chaos, { type: "RESET" });
    expect(reset).toEqual(initialMachineState());
    expect(reset.controls).toEqual(INITIAL_CONTROLS);
    expect(reset.verified).toBe(false);
    expect(reset.fixCount).toBe(0);
    expect(initialTelemetryHistory()).toEqual(initialTelemetryHistory());
    expect(settledSample(controls())).toEqual(initialTelemetry());
  });

  it("Inspect and Apply Fix are inert on a stable baseline", () => {
    const inspected = reduceHeroMachine(initialMachineState(), { type: "INSPECT", breachCount: 0 });
    expect(inspected.stage).toBe("ready");
    expect(inspected.announcement).toContain("no active fault");

    const fixed = reduceHeroMachine(initialMachineState(), { type: "APPLY_FIX" });
    expect(fixed.fixCount).toBe(0);
    expect(defensesApplied(fixed.controls)).toEqual([]);
  });
});

describe("finite outputs", () => {
  it("clamps non-finite and out-of-range inputs instead of propagating NaN", () => {
    expect(clampFinite(Number.NaN, 0, 10)).toBe(0);
    expect(clampFinite(Number.POSITIVE_INFINITY, 0, 10)).toBe(10);
    expect(clampFinite(Number.NEGATIVE_INFINITY, 0, 10)).toBe(0);
    expect(clampFinite(-5, 0, 10)).toBe(0);
    expect(clampFinite(50, 0, 10)).toBe(10);
  });

  it("targets are finite and bounded for every combination of faults and defenses", () => {
    for (let mask = 0; mask < 64; mask += 1) {
      const c = controls({
        spike: Boolean(mask & 1),
        kill: Boolean(mask & 2),
        attack: Boolean(mask & 4),
        shield: Boolean(mask & 8),
        autoscaling: Boolean(mask & 16),
        failover: Boolean(mask & 32),
      });
      const values = targetValuesFor(c);
      expectFiniteValues(values);
      expectFiniteTelemetry(telemetryFromValues(values));
      expectFiniteTelemetry(settledSample(c));
    }
  });

  it("conserves offered traffic and bounds served throughput by active API capacity", () => {
    for (let mask = 0; mask < 64; mask += 1) {
      const c = controls({
        spike: Boolean(mask & 1),
        kill: Boolean(mask & 2),
        attack: Boolean(mask & 4),
        shield: Boolean(mask & 8),
        autoscaling: Boolean(mask & 16),
        failover: Boolean(mask & 32),
      });
      const values = targetValuesFor(c);
      const seen = values.arrival + values.attack;
      const activeApis = c.kill && !c.failover ? 1 : 2;
      const aggregateCapacity = activeApis * apiCapacityFor(c);
      const successfulBeforeCap = seen * (1 - values.errorPct / 100);

      expect(values.apiA + values.apiB).toBeCloseTo(seen, 10);
      expect(values.servedRps).toBeCloseTo(Math.min(successfulBeforeCap, aggregateCapacity), 10);
      expect(values.servedRps).toBeLessThanOrEqual(aggregateCapacity);
      expect(values.droppedRps).toBeCloseTo(seen - values.servedRps, 10);
      expect(values.droppedRps).toBeGreaterThanOrEqual(0);
    }
  });

  it("keeps served throughput capacity-bounded throughout live control transitions", () => {
    const scenarios: HeroControls[] = [
      controls({ kill: true }),
      controls({ spike: true, kill: true, attack: true }),
      controls({ spike: true, autoscaling: true }),
    ];

    scenarios.forEach((scenario) => {
      let values = initialValues();
      const aggregateCapacity =
        (scenario.kill && !scenario.failover ? 1 : 2) * apiCapacityFor(scenario);
      for (let i = 0; i < HERO.HISTORY_LENGTH * 4; i += 1) {
        values = stepValues(values, scenario, HERO.MAX_DT_MS);
        expect(values.servedRps).toBeLessThanOrEqual(aggregateCapacity);
        expect(values.droppedRps).toBeGreaterThanOrEqual(0);
      }
    });
  });

  it("stepping with invalid or extreme dt never produces NaN or Infinity", () => {
    const scenarios = [
      controls(),
      controls({ spike: true }),
      controls({ kill: true, attack: true }),
      controls({ spike: true, kill: true, attack: true, shield: true, autoscaling: true, failover: true }),
    ];
    const dts = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -100, 0, 1e12, 64.5, 16];

    scenarios.forEach((scenario) => {
      let values = initialValues();
      dts.forEach((dt) => {
        values = stepValues(values, scenario, dt);
        expectFiniteValues(values);
        expectFiniteTelemetry(telemetryFromValues(values));
      });
    });
  });

  it("history and telemetry helpers stay finite with hostile input", () => {
    const hostile = {
      p50Latency: Number.NaN,
      p99Latency: Number.POSITIVE_INFINITY,
      errorPct: Number.NEGATIVE_INFINITY,
      servedRps: Number.NaN,
    } as unknown as HeroTelemetry;

    const history = appendTelemetrySample(initialTelemetryHistory(), hostile);
    expectFiniteHistory(history);
    expectFiniteTelemetry(telemetryFromValues({ ...initialValues(), ...hostile }));
    expectFiniteTelemetry(historySampleAt(history, 999));
    expectFiniteTelemetry(historySampleAt({ p50Latency: [], p99Latency: [], errorPct: [], servedRps: [] }, 0));
    expect(countTrailingWithinSlo({ p50Latency: [], p99Latency: [], errorPct: [], servedRps: [] })).toBe(0);
    expect(isWithinSlo(hostile)).toBe(false);
  });

  it("a long deterministic run keeps every sample bounded and finite", () => {
    const scenario = controls({ spike: true, kill: true, attack: true });
    let values = initialValues();
    let history = initialTelemetryHistory();
    for (let i = 0; i < 500; i += 1) {
      values = stepValues(values, scenario, i % 97);
      expectFiniteValues(values);
      if (i % 5 === 0) {
        history = appendTelemetrySample(history, telemetryFromValues(values));
        expectFiniteHistory(history);
      }
    }
    expect(history.p50Latency).toHaveLength(HERO.HISTORY_LENGTH);
  });

  it("history stays bounded to the rolling window", () => {
    let history = initialTelemetryHistory();
    const sample = settledSample(controls());
    for (let i = 0; i < HERO.HISTORY_LENGTH * 4; i += 1) {
      history = appendTelemetrySample(history, sample);
    }
    TELEMETRY_KEYS.forEach((key) => {
      expect(history[key]).toHaveLength(HERO.HISTORY_LENGTH);
    });
  });
});
