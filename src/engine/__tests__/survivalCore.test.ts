import { describe, expect, it } from "vitest";
import {
  CELL_W,
  EXIT_X,
  SERVICE_SPECS,
  arrivalRateAt,
  canPlace,
  createSurvivalGame,
  demolishService,
  maliciousChanceAt,
  placeService,
  serviceCost,
  stepSurvival,
  summarizeSurvival,
  togglePause,
  upgradeService,
  type SurvivalState,
} from "../survivalCore";

function seedRequest(
  game: SurvivalState,
  overrides: Partial<SurvivalState["requests"][number]> = {},
): void {
  game.requests.push({
    id: 900,
    kind: "read",
    x: CELL_W + 20,
    lane: 0,
    reward: 0.8,
    bornSec: 0,
    ...overrides,
  });
}

function seedService(game: SurvivalState, kind: Parameters<typeof placeService>[1], col = 1, lane = 0): void {
  game.services.push({
    id: `svc_test_${game.nextServiceId++}`,
    kind,
    col,
    lane,
    level: 1,
    cooldown: 0,
    served: 0,
  });
}

describe("server survival engine", () => {
  it("escalates arrival rate over time and caps it", () => {
    expect(arrivalRateAt(0)).toBeGreaterThan(0);
    expect(arrivalRateAt(200)).toBeGreaterThan(arrivalRateAt(0));
    expect(arrivalRateAt(10_000)).toBeLessThanOrEqual(42);
    expect(maliciousChanceAt(11.25)).toBeGreaterThan(maliciousChanceAt(0));
  });

  it("charges cost, rejects occupied cells and enforces the budget", () => {
    const game = createSurvivalGame({ startingMoney: 130 });
    expect(canPlace(game, "compute", 1, 1)).toBe(true);
    expect(placeService(game, "compute", 1, 1)).toBe(true);
    expect(game.money).toBe(70);
    expect(canPlace(game, "compute", 1, 1)).toBe(false);
    expect(canPlace(game, "database", 2, 2)).toBe(false); // $120 > $70
    expect(placeService(game, "database", 2, 2)).toBe(false);
    expect(game.services).toHaveLength(1);
  });

  it("serves a request when a matching service covers its lane and cell", () => {
    const game = createSurvivalGame();
    seedService(game, "compute", 1, 0);
    seedRequest(game, { x: CELL_W + 20, lane: 0 });
    const moneyBefore = game.money;
    stepSurvival(game, 0.05);
    expect(game.served.read).toBe(1);
    expect(game.requests.some((request) => request.id === 900)).toBe(false);
    expect(game.money).toBeGreaterThan(moneyBefore - SERVICE_SPECS.compute.upkeepPerSec * 0.05);
  });

  it("does not serve across lanes or with the wrong service type", () => {
    const game = createSurvivalGame();
    seedService(game, "cache", 1, 0);
    seedRequest(game, { id: 901, kind: "read", lane: 2, x: CELL_W + 20 });
    seedRequest(game, { id: 902, kind: "inference", lane: 0, x: CELL_W + 20 });
    stepSurvival(game, 0.05);
    expect(game.served.read).toBe(0);
    expect(game.served.inference).toBe(0);
    expect(game.requests.some((request) => request.id === 901)).toBe(true);
    expect(game.requests.some((request) => request.id === 902)).toBe(true);
  });

  it("blocks malicious traffic with a firewall instead of breaching", () => {
    const game = createSurvivalGame();
    seedService(game, "firewall", 1, 1);
    seedRequest(game, { id: 910, kind: "malicious", lane: 1, x: CELL_W + 20, reward: 0 });
    const reputationBefore = game.reputation;
    stepSurvival(game, 0.05);
    expect(game.blocked).toBe(1);
    expect(game.breaches).toBe(0);
    expect(game.reputation).toBe(reputationBefore);
  });

  it("burns 5 reputation on a malicious leak and 1 on an expired request", () => {
    const leak = createSurvivalGame();
    leak.requests.push({ id: 1, kind: "malicious", x: EXIT_X - 1, lane: 0, reward: 0, bornSec: 0 });
    stepSurvival(leak, 0.05);
    expect(leak.breaches).toBe(1);
    expect(leak.reputation).toBe(95);

    const drop = createSurvivalGame();
    drop.requests.push({ id: 2, kind: "read", x: EXIT_X - 1, lane: 0, reward: 0.8, bornSec: 0 });
    stepSurvival(drop, 0.05);
    expect(drop.dropped).toBe(1);
    expect(drop.reputation).toBe(99);
  });

  it("ends the game when reputation hits zero", () => {
    const game = createSurvivalGame();
    game.reputation = 5;
    game.requests.push({ id: 1, kind: "malicious", x: EXIT_X - 1, lane: 0, reward: 0, bornSec: 0 });
    stepSurvival(game, 0.05);
    expect(game.reputation).toBe(0);
    expect(game.status).toBe("over");
    expect(game.reason).toBe("Reputation hit zero");
  });

  it("ends the game on bankruptcy", () => {
    const game = createSurvivalGame({ startingMoney: -200 });
    seedService(game, "gpu");
    stepSurvival(game, 1);
    expect(game.status).toBe("over");
    expect(game.reason).toBe("Bankrupt");
  });

  it("upgrades up to level 3 and refunds half on demolish", () => {
    const game = createSurvivalGame({ startingMoney: 500 });
    placeService(game, "compute", 0, 0);
    const service = game.services[0]!;
    const before = game.money;
    expect(upgradeService(game, service.id)).toBe(true);
    expect(service.level).toBe(2);
    expect(game.money).toBe(before - (serviceCost("compute", 2) - serviceCost("compute", 1)));
    expect(upgradeService(game, service.id)).toBe(true);
    expect(upgradeService(game, service.id)).toBe(false);
    const moneyBeforeDemolish = game.money;
    expect(demolishService(game, service.id)).toBe(true);
    expect(game.services).toHaveLength(0);
    expect(game.money).toBeGreaterThan(moneyBeforeDemolish);
  });

  it("pauses and resumes without advancing time", () => {
    const game = createSurvivalGame();
    togglePause(game);
    expect(game.status).toBe("paused");
    const before = game.elapsedSec;
    stepSurvival(game, 1);
    expect(game.elapsedSec).toBe(before);
    togglePause(game);
    stepSurvival(game, 1);
    expect(game.elapsedSec).toBeGreaterThan(before);
  });

  it("summarizes a finished run with a verdict and a bottleneck", () => {
    const game = createSurvivalGame();
    seedService(game, "compute", 0, 0);
    seedRequest(game, { x: 20, lane: 0 });
    stepSurvival(game, 0.05);
    game.dropped = 3;
    const summary = summarizeSurvival(game);
    expect(summary.served).toBe(1);
    expect(summary.verdict).toBe("Rock solid");
    expect(summary.bottleneck).toContain("Compute Fleet");
  });
});
