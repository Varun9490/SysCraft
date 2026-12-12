import { describe, expect, it } from "vitest";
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
  type IncidentRuntimeState,
  type IncidentSample,
} from "@/engine/incidentCore";
import { WAR_ROOM_INCIDENTS, getWarRoomIncident } from "@/data/warRoomIncidents";
import { WarRoomIncidentSchema, type WarRoomIncident } from "@/types/challenges";

function goodSample(incident: WarRoomIncident, tick: number): IncidentSample {
  return {
    tick,
    p99Ms: incident.verify.maxP99Ms * 0.5,
    errorRate: 0,
    achievedRps: incident.verify.minAchievedRps * 2,
    costPerHourUsd: incident.budgetUsd / 10,
  };
}

function badSample(tick: number): IncidentSample {
  return { tick, p99Ms: 5000, errorRate: 1, achievedRps: 10, costPerHourUsd: 1000 };
}

function runToMitigation(
  state: IncidentRuntimeState,
  incident: WarRoomIncident,
  sample: (tick: number) => IncidentSample,
  maxTicks = 4000,
): IncidentRuntimeState {
  let next = state;
  for (let tick = state.tick + 1; tick <= state.tick + maxTicks; tick += 1) {
    next = tickIncident(next, incident, sample(tick));
    if (next.phase !== "chaos") return next;
    if (next.finished) return next;
  }
  return next;
}

describe("War Room incident catalogue", () => {
  it("exposes the four named incidents with stable ids and slugs", () => {
    const expected = [
      ["black-friday-retry-storm", "Black Friday Retry Storm"],
      ["silent-replication-lag-corruption", "Silent Replication Lag Corruption"],
      ["thundering-herd-cold-restart", "Thundering Herd Cold Restart"],
      ["llm-kv-cache-oom-cascade", "LLM KV-Cache OOM Cascade"],
    ];
    expect(WAR_ROOM_INCIDENTS).toHaveLength(expected.length);
    for (const [id, title] of expected) {
      const incident = getWarRoomIncident(id);
      expect(incident?.title, id).toBe(title);
      expect(incident?.slug, id).toBe(id);
      expect(WarRoomIncidentSchema.safeParse(incident).success, id).toBe(true);
    }
  });

  it("bounds chaos knobs and mitigation actions", () => {
    const first = WAR_ROOM_INCIDENTS[0];
    expect(WarRoomIncidentSchema.safeParse({ ...first, chaosMultiplier: 99 }).success).toBe(false);
    expect(WarRoomIncidentSchema.safeParse({ ...first, chaosDurationSeconds: 5 }).success).toBe(false);
    expect(
      WarRoomIncidentSchema.safeParse({ ...first, actions: [...first.actions, first.actions[0]] }).success,
    ).toBe(false);
    for (const incident of WAR_ROOM_INCIDENTS) {
      expect(incident.actions.length).toBeLessThanOrEqual(4);
    }
  });
});

describe("deterministic incident lifecycle", () => {
  for (const incident of WAR_ROOM_INCIDENTS) {
    it(`${incident.id} completes start → chaos → mitigation → verify → recover → postmortem`, () => {
      let state = createIncidentState(incident, 0);
      expect(state.phase).toBe("start");
      expect(state.chaosActive).toBe(false);

      state = beginIncident(state, incident);
      expect(state.phase).toBe("chaos");
      expect(state.chaosActive).toBe(true);

      state = runToMitigation(state, incident, (tick) => goodSample(incident, tick));
      expect(state.phase).toBe("mitigation");
      expect(state.elapsedSeconds).toBeGreaterThan(0);

      for (const action of incident.actions.filter((entry) => entry.required)) {
        state = applyMitigation(state, incident, action.id);
      }
      expect(state.appliedActionIds.length).toBeGreaterThan(0);

      // Bound: applying an unknown action is a no-op.
      const unknown = applyMitigation(state, incident, "not-an-action");
      expect(unknown).toBe(state);

      state = requestVerification(state, incident);
      expect(state.phase).toBe("verify");

      for (let tick = state.tick + 1; tick <= state.tick + 120; tick += 1) {
        state = tickIncident(state, incident, goodSample(incident, tick));
        if (state.phase === "recover") break;
      }
      expect(state.phase).toBe("recover");
      expect(state.recovered).toBe(true);
      expect(state.chaosActive).toBe(false);

      state = recoverIncident(state, incident);
      expect(state.phase).toBe("postmortem");
      expect(state.won).toBe(true);
      expect(state.finished).toBe(true);

      const score = incidentScore(state, incident);
      expect(score.score).toBeGreaterThanOrEqual(0);
      expect(score.score).toBeLessThanOrEqual(100);
      expect(score.won).toBe(true);

      const postmortem = buildPostmortem(state, incident);
      expect(postmortem.sections.length).toBeGreaterThan(0);
      expect(postmortem.actionItems.length).toBeGreaterThan(0);
    });
  }

  it("fails the incident when the error budget is exhausted", () => {
    const incident = WAR_ROOM_INCIDENTS[0];
    let state = beginIncident(createIncidentState(incident), incident);
    for (let tick = 1; tick <= 10; tick += 1) {
      state = tickIncident(state, incident, badSample(tick));
      if (state.finished) break;
    }
    expect(state.phase).toBe("postmortem");
    expect(state.won).toBe(false);
    expect(state.errorBudgetRemaining).toBe(0);
    expect(state.chaosActive).toBe(false);
  });

  it("fails when the drill clock runs out without verification", () => {
    const incident = WAR_ROOM_INCIDENTS[2];
    let state = beginIncident(createIncidentState(incident), incident);
    for (let tick = 1; tick <= incident.durationSeconds / 0.05 + 5; tick += 1) {
      state = tickIncident(state, incident, {
        tick,
        p99Ms: incident.sloP99Ms / 2,
        errorRate: 0,
        achievedRps: incident.targetRps,
        costPerHourUsd: 0,
      });
      if (state.finished) break;
    }
    expect(state.finished).toBe(true);
    expect(state.won).toBe(false);
    expect(state.elapsedSeconds).toBeLessThanOrEqual(incident.durationSeconds);
  });

  it("stops scenario-owned chaos and timers explicitly on close", () => {
    const incident = WAR_ROOM_INCIDENTS[1];
    const live = beginIncident(createIncidentState(incident), incident);
    expect(live.chaosActive).toBe(true);
    const stopped = stopIncident(live);
    expect(stopped.chaosActive).toBe(false);
    const directive = incidentStopDirective(stopped);
    expect(directive.clearChaos).toBe(true);
    expect(directive.stopTimers).toBe(true);
    expect(directive.incidentId).toBe(incident.id);
    expect(stopped.events.some((entry) => entry.type === "stop")).toBe(true);
  });
});

describe("chaos injection bounds", () => {
  it("scales chaos by the multiplier and relieves it as mitigations land", () => {
    const incident = getWarRoomIncident("silent-replication-lag-corruption");
    expect(incident).toBeDefined();
    if (!incident) return;
    const live = beginIncident(createIncidentState(incident), incident);
    const full = incidentChaosState(live, incident);
    expect(full.active).toBe(true);
    expect(full.capacityPenalty).toBeLessThanOrEqual(0.99);
    expect(full.capacityPenalty).toBeGreaterThan(0);

    let relieved = live;
    for (const action of incident.actions) {
      relieved = applyMitigation(relieved, incident, action.id);
    }
    const after = incidentChaosState(relieved, incident);
    expect(after.capacityPenalty).toBeLessThan(full.capacityPenalty);
    expect(after.capacityPenalty).toBeGreaterThanOrEqual(0);
    expect(after.latencyPenaltyMs).toBeGreaterThanOrEqual(0);
  });

  it("never injects chaos after the lifecycle is stopped", () => {
    const incident = WAR_ROOM_INCIDENTS[3];
    const stopped = stopIncident(beginIncident(createIncidentState(incident), incident));
    expect(incidentChaosState(stopped, incident).active).toBe(false);
  });
});
