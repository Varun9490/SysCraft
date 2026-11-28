/**
 * Pure, deterministic fan-out math for the topic simulator and the learning
 * explorers. No DOM, no timers, no randomness: the same inputs always produce
 * the same amplification, storage, and latency figures.
 *
 * The model compares three strategies for the same workload:
 *   write  - copy every post into every follower's home timeline at write time
 *   read   - store the post once, assemble each timeline from its followees
 *   hybrid - push ordinary authors on write, assemble celebrity posts on read
 */

export type FanoutStrategy = "write" | "read" | "hybrid";

export interface FanoutParams {
  /** Active authors. Every author is also a reader in this model. */
  authors: number;
  /** Followers of an ordinary (non-celebrity) author. */
  followers: number;
  /** Posts authored per author per day. */
  postsPerAuthorPerDay: number;
  /** Home-timeline reads per user per day. */
  readsPerUserPerDay: number;
  /** Fraction of authors that are celebrities (0..0.2). */
  celebrityShare: number;
  /** How many times more followers a celebrity has than an ordinary author. */
  celebrityMultiplier: number;
  /** Follower count above which a hybrid design stops pushing on write. */
  hybridThreshold: number;
  /** Which strategy the result describes. */
  strategy: FanoutStrategy;
}

export interface FanoutResult {
  strategy: FanoutStrategy;
  /** Inbox copies written per logical post (write amplification). */
  writesPerPost: number;
  /** Canonical copy + inbox copies held per post (storage amplification). */
  storageCopiesPerPost: number;
  /** Sources merged per timeline read (read amplification / fan-in). */
  readFanIn: number;
  inboxWritesPerDay: number;
  inboxWriteRps: number;
  postsPerDay: number;
  readsPerDay: number;
  readLatencyMs: number;
  writeFanoutLatencyMs: number;
  celebrityPostsShare: number;
  celebrityFollowerShare: number;
  celebrityFolloweesPerReader: number;
  totalFollowEdges: number;
}

export interface FanoutComparison {
  params: FanoutParams;
  write: FanoutResult;
  read: FanoutResult;
  hybrid: FanoutResult;
  byStrategy: Record<FanoutStrategy, FanoutResult>;
}

const MAX = Number.MAX_SAFE_INTEGER;
const SECONDS_PER_DAY = 86_400;
/** Illustrative capacity of one inbox-shard fleet, in writes per second. */
const INBOX_WRITE_CAPACITY_RPS = 200_000;
const BASE_READ_MS = 6;
const PER_SOURCE_MS = 0.25;
const MAX_LATENCY_MS = 60_000;

function finite(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  const v = finite(value, min);
  return Math.min(max, Math.max(min, v));
}

/** Saturating multiply: never returns NaN, Infinity, or a negative value. */
function mul(a: number, b: number): number {
  const product = finite(a, 0) * finite(b, 0);
  if (!Number.isFinite(product)) return MAX;
  return clamp(product, 0, MAX);
}

/** Smooth bounded growth: monotonic in x, always strictly below cap. */
function saturate(x: number, cap: number): number {
  const v = Math.max(0, finite(x, 0));
  if (v >= cap) return cap;
  return (cap * v) / (cap + v);
}

/** Queueing delay with a hard ceiling so utilisation never explodes to Infinity. */
function queueDelayMs(utilization: number, serviceMs: number): number {
  const u = clamp(utilization, 0, 0.99);
  return Math.min(5_000, (serviceMs * u) / Math.max(0.01, 1 - u));
}

export const DEFAULT_FANOUT_PARAMS: FanoutParams = {
  authors: 10_000,
  followers: 200,
  postsPerAuthorPerDay: 2,
  readsPerUserPerDay: 30,
  celebrityShare: 0.01,
  celebrityMultiplier: 1_000,
  hybridThreshold: 2_000,
  strategy: "hybrid",
};

export function normalizeFanoutParams(input: Partial<FanoutParams> = {}): FanoutParams {
  const strategy: FanoutStrategy =
    input.strategy === "write" || input.strategy === "read" || input.strategy === "hybrid"
      ? input.strategy
      : DEFAULT_FANOUT_PARAMS.strategy;
  return {
    authors: clamp(Math.round(finite(input.authors, DEFAULT_FANOUT_PARAMS.authors)), 1, 100_000_000),
    followers: clamp(Math.round(finite(input.followers, DEFAULT_FANOUT_PARAMS.followers)), 1, 100_000_000),
    postsPerAuthorPerDay: clamp(finite(input.postsPerAuthorPerDay, DEFAULT_FANOUT_PARAMS.postsPerAuthorPerDay), 0.01, 100),
    readsPerUserPerDay: clamp(finite(input.readsPerUserPerDay, DEFAULT_FANOUT_PARAMS.readsPerUserPerDay), 0, 1_000),
    celebrityShare: clamp(finite(input.celebrityShare, DEFAULT_FANOUT_PARAMS.celebrityShare), 0, 0.2),
    celebrityMultiplier: clamp(finite(input.celebrityMultiplier, DEFAULT_FANOUT_PARAMS.celebrityMultiplier), 1, 100_000),
    hybridThreshold: clamp(Math.round(finite(input.hybridThreshold, DEFAULT_FANOUT_PARAMS.hybridThreshold)), 1, 1_000_000_000),
    strategy,
  };
}

function inboxWritesFor(followers: number, strategy: FanoutStrategy, threshold: number): number {
  if (strategy === "read") return 0;
  if (strategy === "write") return followers;
  return followers <= threshold ? followers : 0;
}

/** Compute one strategy against a normalized parameter set. */
export function computeFanoutFor(params: FanoutParams, strategy: FanoutStrategy): FanoutResult {
  const p = normalizeFanoutParams(params);
  const f = p.followers;
  const celebrityFollowers = mul(f, p.celebrityMultiplier);
  const celebrityFollowees = mul(p.celebrityShare, celebrityFollowers);
  const ordinaryFollowees = mul(1 - p.celebrityShare, f);
  const followerWeight = 1 - p.celebrityShare + p.celebrityShare * p.celebrityMultiplier;
  const avgFollowers = clamp(ordinaryFollowees + celebrityFollowees, 0, MAX);
  const totalFollowEdges = mul(p.authors, avgFollowers);
  const celebrityFollowerShare = clamp((p.celebrityShare * p.celebrityMultiplier) / Math.max(1e-9, followerWeight), 0, 1);
  const postsPerDay = mul(p.authors, p.postsPerAuthorPerDay);
  const readsPerDay = mul(p.authors, p.readsPerUserPerDay);

  const ordinaryInboxWrites = inboxWritesFor(f, strategy, p.hybridThreshold);
  const celebrityInboxWrites = inboxWritesFor(celebrityFollowers, strategy, p.hybridThreshold);
  const writesPerPost = clamp(
    (1 - p.celebrityShare) * ordinaryInboxWrites + p.celebrityShare * celebrityInboxWrites,
    0,
    MAX,
  );
  const storageCopiesPerPost = clamp(writesPerPost + 1, 1, MAX);
  const inboxWritesPerDay = mul(postsPerDay, writesPerPost);
  const inboxWriteRps = clamp(inboxWritesPerDay / SECONDS_PER_DAY, 0, MAX);

  let readFanIn = 1;
  if (strategy === "read") {
    readFanIn = clamp(Math.max(1, ordinaryFollowees + celebrityFollowees), 1, MAX);
  } else if (strategy === "hybrid") {
    const assembledOrdinary = f > p.hybridThreshold ? ordinaryFollowees : 0;
    const assembledCelebrity = celebrityFollowers > p.hybridThreshold ? celebrityFollowees : 0;
    readFanIn = clamp(Math.max(1, assembledOrdinary + assembledCelebrity), 1, MAX);
  }

  const writeDelay = queueDelayMs(inboxWriteRps / INBOX_WRITE_CAPACITY_RPS, 5);
  const readLatencyMs = clamp(
    BASE_READ_MS + saturate(readFanIn * PER_SOURCE_MS, MAX_LATENCY_MS) + 0.1 * writeDelay,
    0,
    MAX_LATENCY_MS,
  );

  const pushedPerPost = strategy === "write" ? writesPerPost : ordinaryInboxWrites;
  const writeFanoutLatencyMs = clamp(
    saturate((pushedPerPost / INBOX_WRITE_CAPACITY_RPS) * 1000, MAX_LATENCY_MS),
    0,
    MAX_LATENCY_MS,
  );

  return {
    strategy,
    writesPerPost,
    storageCopiesPerPost,
    readFanIn,
    inboxWritesPerDay,
    inboxWriteRps,
    postsPerDay,
    readsPerDay,
    readLatencyMs,
    writeFanoutLatencyMs,
    celebrityPostsShare: clamp(p.celebrityShare, 0, 1),
    celebrityFollowerShare,
    celebrityFolloweesPerReader: celebrityFollowees,
    totalFollowEdges,
  };
}

/** The single-strategy kernel used by the topic simulator. */
export function simulateFanout(input: Partial<FanoutParams> = {}): FanoutResult {
  const params = normalizeFanoutParams(input);
  return computeFanoutFor(params, params.strategy);
}

/** All three strategies for one workload — the comparison the explorer shows. */
export function compareFanout(input: Partial<FanoutParams> = {}): FanoutComparison {
  const params = normalizeFanoutParams(input);
  const write = computeFanoutFor(params, "write");
  const read = computeFanoutFor(params, "read");
  const hybrid = computeFanoutFor(params, "hybrid");
  return { params, write, read, hybrid, byStrategy: { write, read, hybrid } };
}

/** Compact, locale-independent display helper shared by the visuals. */
export function formatFanoutCount(value: number): string {
  const v = finite(value, 0);
  if (!Number.isFinite(v) || v < 0) return "0";
  if (v < 10) return v.toFixed(v < 1 && v > 0 ? 2 : 0);
  if (v < 1_000) return Math.round(v).toLocaleString("en-US");
  if (v < 1_000_000) return `${(v / 1_000).toFixed(v < 10_000 ? 1 : 0)}k`;
  if (v < 1_000_000_000) return `${(v / 1_000_000).toFixed(v < 10_000_000 ? 1 : 0)}M`;
  return `${(v / 1_000_000_000).toFixed(1)}B`;
}
