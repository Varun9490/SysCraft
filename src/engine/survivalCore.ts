/**
 * Server Survival — pure game engine.
 *
 * A small lane-defense game that teaches the same physics as the canvas sim:
 * typed traffic (static / read / write / search / inference / malicious) flows
 * left to right through a 4×3 board. Placed services answer only the traffic
 * they can handle, with a per-request cooldown; requests that leave the board
 * unserved burn reputation, and leaked malicious traffic burns far more.
 *
 * Everything here is framework-free and deterministic given the same inputs,
 * so Vitest can play whole matches in Node without a DOM.
 */

export type TrafficKind = "static" | "read" | "write" | "search" | "inference" | "malicious";

export type ServiceKind =
  | "firewall"
  | "cdn"
  | "api_gateway"
  | "compute"
  | "cache"
  | "database"
  | "gpu"
  | "monitor";

export interface ServiceSpec {
  kind: ServiceKind;
  name: string;
  short: string;
  cost: number;
  upkeepPerSec: number;
  cooldownSec: number;
  handles: TrafficKind[];
  desc: string;
}

/** Board geometry in world units (the UI maps one cell to one grid cell). */
export const LANES = 3;
export const COLS = 4;
export const CELL_W = 100;
export const REQUEST_SPEED = 58; // world units per second
export const SPAWN_X = -24;
export const EXIT_X = COLS * CELL_W + 12;

export const SERVICE_SPECS: Record<ServiceKind, ServiceSpec> = {
  firewall: {
    kind: "firewall",
    name: "WAF / Firewall",
    short: "WAF",
    cost: 40,
    upkeepPerSec: 0.15,
    cooldownSec: 0.12,
    handles: ["malicious"],
    desc: "Blocks malicious traffic before it reaches the app.",
  },
  cdn: {
    kind: "cdn",
    name: "CDN Edge",
    short: "CDN",
    cost: 60,
    upkeepPerSec: 0.2,
    cooldownSec: 0.1,
    handles: ["static"],
    desc: "Serves static assets at the edge, very cheap per hit.",
  },
  api_gateway: {
    kind: "api_gateway",
    name: "API Gateway",
    short: "GW",
    cost: 70,
    upkeepPerSec: 0.25,
    cooldownSec: 0.18,
    handles: ["read", "write", "search", "inference"],
    desc: "Routes and rate-limits every API request.",
  },
  compute: {
    kind: "compute",
    name: "Compute Fleet",
    short: "CPU",
    cost: 60,
    upkeepPerSec: 0.3,
    cooldownSec: 0.34,
    handles: ["read", "write", "search", "inference"],
    desc: "General-purpose workers. Handles most API traffic.",
  },
  cache: {
    kind: "cache",
    name: "Memory Cache",
    short: "CACHE",
    cost: 50,
    upkeepPerSec: 0.18,
    cooldownSec: 0.12,
    handles: ["read"],
    desc: "Absorbs read traffic before it hits the database.",
  },
  database: {
    kind: "database",
    name: "Primary DB",
    short: "DB",
    cost: 120,
    upkeepPerSec: 0.5,
    cooldownSec: 0.26,
    handles: ["read", "write", "search"],
    desc: "Durable storage for reads, writes and search.",
  },
  gpu: {
    kind: "gpu",
    name: "GPU Pool",
    short: "GPU",
    cost: 200,
    upkeepPerSec: 0.9,
    cooldownSec: 0.5,
    handles: ["inference"],
    desc: "The only thing fast enough for inference.",
  },
  monitor: {
    kind: "monitor",
    name: "Monitoring",
    short: "OBS",
    cost: 50,
    upkeepPerSec: 0.1,
    cooldownSec: 0,
    handles: [],
    desc: "Unlocks the live metrics strip and failure reasons.",
  },
};

export const SERVICE_ORDER: ServiceKind[] = [
  "firewall",
  "cdn",
  "api_gateway",
  "compute",
  "cache",
  "database",
  "gpu",
  "monitor",
];

export const REWARD: Record<TrafficKind, number> = {
  static: 0.5,
  read: 0.8,
  write: 1.2,
  search: 1.2,
  inference: 1.6,
  malicious: 0,
};

/** Relative spawn weight at t=0; malicious grows with the DDoS cycle. */
const BASE_WEIGHTS: Record<Exclude<TrafficKind, "malicious">, number> = {
  static: 26,
  read: 30,
  write: 20,
  search: 12,
  inference: 8,
};

export interface GameRequest {
  id: number;
  kind: TrafficKind;
  x: number;
  lane: number;
  reward: number;
  bornSec: number;
}

export interface PlacedService {
  id: string;
  kind: ServiceKind;
  col: number;
  lane: number;
  level: number;
  cooldown: number;
  served: number;
}

export interface FailureBadge {
  id: number;
  text: string;
  x: number;
  lane: number;
  bornSec: number;
  tone: "bad" | "good";
}

export interface SurvivalState {
  status: "idle" | "running" | "paused" | "over";
  elapsedSec: number;
  money: number;
  reputation: number;
  score: number;
  wave: number;
  rps: number;
  spawnCarry: number;
  nextRequestId: number;
  nextServiceId: number;
  requests: GameRequest[];
  services: PlacedService[];
  badges: FailureBadge[];
  served: Record<TrafficKind, number>;
  dropped: number;
  breaches: number;
  blocked: number;
  peakRps: number;
  peakQueue: number;
  reason?: string;
}

export interface SurvivalOptions {
  startingMoney?: number;
  startingReputation?: number;
}

export function createSurvivalGame(options: SurvivalOptions = {}): SurvivalState {
  return {
    status: "running",
    elapsedSec: 0,
    money: options.startingMoney ?? 320,
    reputation: options.startingReputation ?? 100,
    score: 0,
    wave: 1,
    rps: 3,
    spawnCarry: 0,
    nextRequestId: 1,
    nextServiceId: 1,
    requests: [],
    services: [],
    badges: [],
    served: { static: 0, read: 0, write: 0, search: 0, inference: 0, malicious: 0 },
    dropped: 0,
    breaches: 0,
    blocked: 0,
    peakRps: 3,
    peakQueue: 0,
  };
}

/** Escalating arrival rate: gentle ramp, then waves every 20s. */
export function arrivalRateAt(elapsedSec: number): number {
  const wave = 1 + Math.floor(elapsedSec / 20);
  const ramp = 3 * Math.pow(1.18, wave - 1);
  const surge = 1 + 0.22 * Math.max(0, Math.sin(elapsedSec / 5.5));
  return Math.min(42, ramp * surge);
}

/** Malicious share grows with the DDoS cycle (peaks every 45s). */
export function maliciousChanceAt(elapsedSec: number): number {
  const cycle = Math.max(0, Math.sin((elapsedSec / 45) * Math.PI * 2));
  return Math.min(0.42, 0.05 + 0.26 * cycle + elapsedSec / 900);
}

function pickTraffic(elapsedSec: number, roll: number): TrafficKind {
  if (roll < maliciousChanceAt(elapsedSec)) return "malicious";
  const entries = Object.entries(BASE_WEIGHTS) as Array<[Exclude<TrafficKind, "malicious">, number]>;
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  let cursor = (roll - maliciousChanceAt(elapsedSec)) * total;
  for (const [kind, weight] of entries) {
    cursor -= weight;
    if (cursor <= 0) return kind;
  }
  return "read";
}

export function serviceCost(kind: ServiceKind, level = 1): number {
  return Math.round(SERVICE_SPECS[kind].cost * Math.pow(1.6, level - 1));
}

export function canPlace(state: SurvivalState, kind: ServiceKind, col: number, lane: number): boolean {
  if (state.status === "over") return false;
  if (col < 0 || col >= COLS || lane < 0 || lane >= LANES) return false;
  if (state.services.some((service) => service.col === col && service.lane === lane)) return false;
  return state.money >= serviceCost(kind);
}

export function placeService(state: SurvivalState, kind: ServiceKind, col: number, lane: number): boolean {
  if (!canPlace(state, kind, col, lane)) return false;
  state.money -= serviceCost(kind);
  state.services.push({
    id: `svc_${state.nextServiceId++}`,
    kind,
    col,
    lane,
    level: 1,
    cooldown: 0,
    served: 0,
  });
  return true;
}

export function upgradeService(state: SurvivalState, id: string): boolean {
  const service = state.services.find((candidate) => candidate.id === id);
  if (!service || service.level >= 3) return false;
  const cost = serviceCost(service.kind, service.level + 1) - serviceCost(service.kind, service.level);
  if (state.money < cost) return false;
  state.money -= cost;
  service.level += 1;
  return true;
}

export function demolishService(state: SurvivalState, id: string): boolean {
  const index = state.services.findIndex((candidate) => candidate.id === id);
  if (index < 0) return false;
  const [service] = state.services.splice(index, 1);
  if (!service) return false;
  state.money += Math.round(serviceCost(service.kind, service.level) * 0.5);
  return true;
}

export function togglePause(state: SurvivalState): void {
  if (state.status === "running") state.status = "paused";
  else if (state.status === "paused") state.status = "running";
}

const MAX_REQUESTS = 400;

/**
 * Advance the game by `dtSec` seconds. Mutates and returns `state` (the canvas
 * simulation core uses the same in-place contract for 60fps work).
 */
export function stepSurvival(state: SurvivalState, dtSec: number): SurvivalState {
  if (state.status !== "running") return state;
  const dt = Math.max(0, Math.min(0.25, dtSec));
  if (dt === 0) return state;

  state.elapsedSec += dt;
  state.wave = 1 + Math.floor(state.elapsedSec / 20);
  state.rps = arrivalRateAt(state.elapsedSec);
  state.peakRps = Math.max(state.peakRps, state.rps);

  // Spawn.
  state.spawnCarry += state.rps * dt;
  while (state.spawnCarry >= 1 && state.requests.length < MAX_REQUESTS) {
    state.spawnCarry -= 1;
    const roll = pseudoRandom(state.nextRequestId * 2654435761 + Math.floor(state.elapsedSec * 1000));
    const kind = pickTraffic(state.elapsedSec, roll);
    state.requests.push({
      id: state.nextRequestId++,
      kind,
      x: SPAWN_X,
      lane: Math.floor(pseudoRandom(state.nextRequestId * 97 + 13) * LANES),
      reward: REWARD[kind],
      bornSec: state.elapsedSec,
    });
  }
  state.peakQueue = Math.max(state.peakQueue, state.requests.length);

  // Cooldowns.
  for (const service of state.services) {
    service.cooldown = Math.max(0, service.cooldown - dt);
  }

  // Movement + service.
  const survivors: GameRequest[] = [];
  for (const request of state.requests) {
    request.x += REQUEST_SPEED * dt;
    let served = false;
    for (const service of state.services) {
      if (service.lane !== request.lane) continue;
      const spec = SERVICE_SPECS[service.kind];
      if (!spec.handles.includes(request.kind)) continue;
      const cellLeft = service.col * CELL_W;
      if (request.x < cellLeft - 12 || request.x > cellLeft + CELL_W + 12) continue;
      if (service.cooldown > 0) continue;

      service.cooldown = spec.cooldownSec / (1 + (service.level - 1) * 0.45);
      service.served += 1;
      served = true;
      if (request.kind === "malicious") {
        state.blocked += 1;
        state.score += 10;
        state.badges.push({
          id: state.nextRequestId++,
          text: "blocked",
          x: request.x,
          lane: request.lane,
          bornSec: state.elapsedSec,
          tone: "good",
        });
      } else {
        state.served[request.kind] += 1;
        state.money += request.reward;
        state.score += Math.round(request.reward * 10);
      }
      break;
    }
    if (served) continue;

    if (request.x >= EXIT_X) {
      if (request.kind === "malicious") {
        state.breaches += 1;
        state.reputation = Math.max(0, state.reputation - 5);
        state.money -= 25;
        state.badges.push({
          id: state.nextRequestId++,
          text: "breach",
          x: EXIT_X,
          lane: request.lane,
          bornSec: state.elapsedSec,
          tone: "bad",
        });
      } else {
        state.dropped += 1;
        state.reputation = Math.max(0, state.reputation - 1);
        state.badges.push({
          id: state.nextRequestId++,
          text: state.services.length === 0 ? "no route" : "expired",
          x: EXIT_X,
          lane: request.lane,
          bornSec: state.elapsedSec,
          tone: "bad",
        });
      }
      continue;
    }
    survivors.push(request);
  }
  state.requests = survivors;

  // Upkeep.
  const upkeep = state.services.reduce((sum, service) => sum + SERVICE_SPECS[service.kind].upkeepPerSec * service.level, 0);
  state.money -= upkeep * dt;

  // Badges live 1.4s.
  state.badges = state.badges.filter((badge) => state.elapsedSec - badge.bornSec < 1.4).slice(-40);

  if (state.reputation <= 0) {
    state.status = "over";
    state.reason = "Reputation hit zero";
  } else if (state.money < -200) {
    state.status = "over";
    state.reason = "Bankrupt";
  }
  return state;
}

/** Deterministic hash → [0,1). Keeps the engine replayable without Math.random. */
function pseudoRandom(seed: number): number {
  let x = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

export interface SurvivalSummary {
  score: number;
  survivedSec: number;
  wave: number;
  served: number;
  dropped: number;
  blocked: number;
  breaches: number;
  peakRps: number;
  peakQueue: number;
  verdict: string;
  bottleneck: string;
}

export function summarizeSurvival(state: SurvivalState): SurvivalSummary {
  const served = Object.values(state.served).reduce((sum, count) => sum + count, 0);
  const verdict =
    state.reputation >= 70 ? "Rock solid" : state.reputation >= 35 ? "Bruised but up" : "Took on water";
  const weakest = state.services.reduce<PlacedService | null>(
    (worst, service) => (!worst || service.served < worst.served ? service : worst),
    null,
  );
  const bottleneck =
    state.breaches > state.dropped * 0.5
      ? "Malicious traffic leaked through — put a WAF in front of the app."
      : state.dropped > 20
        ? "Requests expired before they were served — add capacity or a cache."
        : weakest
          ? `Your ${SERVICE_SPECS[weakest.kind].name} was the busiest tile (${weakest.served} served).`
          : "Nothing was placed to stop the traffic.";
  return {
    score: state.score,
    survivedSec: Math.round(state.elapsedSec),
    wave: state.wave,
    served,
    dropped: state.dropped,
    blocked: state.blocked,
    breaches: state.breaches,
    peakRps: Math.round(state.peakRps),
    peakQueue: state.peakQueue,
    verdict,
    bottleneck,
  };
}
