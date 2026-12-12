import { WarRoomIncidentSchema, type WarRoomIncident } from "@/types/challenges";

/**
 * War Room: four deterministic, replayable incidents.
 *
 * Every scenario is schema-validated at import (bounded chaos knobs and at most
 * four mitigation actions). IDs and slugs are the stable public contract used
 * by the arena, score storage, and post-mortems.
 */

const DEFINITIONS: WarRoomIncident[] = [
  {
    id: "black-friday-retry-storm",
    slug: "black-friday-retry-storm",
    title: "Black Friday Retry Storm",
    severity: "sev1",
    narrativeMarkdown:
      "# Black Friday Retry Storm\n\nA mobile SDK ships with no backoff. Every 500ms timeout retries, tripling ingress at the exact moment checkout is hottest. Gateway queues fill, 500s return, and the retries multiply again.\n\nYour job: cap the retry budget at the edge, return `429` with `Retry-After`, and keep the checkout path inside its latency SLO before the error budget burns.",
    chaosKind: "traffic_surge",
    chaosMultiplier: 2.5,
    chaosDurationSeconds: 90,
    durationSeconds: 300,
    sloP99Ms: 450,
    maxErrorRate: 0.05,
    errorBudget: 0.06,
    budgetUsd: 90,
    targetRps: 4000,
    actions: [
      {
        id: "bf-retry-budget",
        label: "Cap client retry budget at 20%",
        detail: "Token-bucket per session with a hard 20% retry share; expired tokens return 429 instead of entering the gateway.",
        relief: 0.4,
        costUsd: 8,
        required: true,
      },
      {
        id: "bf-retry-after",
        label: "Return 429 + Retry-After at the edge",
        detail: "The gateway sheds with an explicit backoff hint instead of forwarding a doomed request to checkout.",
        relief: 0.35,
        costUsd: 12,
        required: true,
      },
      {
        id: "bf-admission",
        label: "Admission queue with bounded tokens",
        detail: "Numbered tokens keep the checkout tier at its served rate; excess traffic waits or drops honestly.",
        relief: 0.25,
        costUsd: 15,
        required: false,
      },
      {
        id: "bf-autoscale",
        label: "Scale gateway replicas",
        detail: "Pre-warmed gateway replicas absorb the remaining admitted load without waiting for a cold start.",
        relief: 0.2,
        costUsd: 20,
        required: false,
      },
    ],
    verify: {
      maxP99Ms: 350,
      maxErrorRate: 0.02,
      minAchievedRps: 3200,
      sustainSeconds: 3,
    },
    successCriteria: [
      "Retry share stays at or below 20 percent of admitted traffic",
      "Checkout p99 back under 350ms for the full verification window",
      "Error rate under 2 percent with Retry-After present on sheds",
    ],
    targetHint: "Ingress is multiplied by client retries; the fix is admission, not more retries.",
    postmortemCards: [
      {
        heading: "Root cause",
        bodyMarkdown:
          "A client change removed retry backoff. A transient 500 became a positive-feedback loop: more retries produced more overload, which produced more 500s.",
      },
      {
        heading: "Contributing factor",
        bodyMarkdown:
          "The edge had no retry-budget accounting, so it could not distinguish a first attempt from the fourth retry of the same request.",
      },
    ],
  },
  {
    id: "silent-replication-lag-corruption",
    slug: "silent-replication-lag-corruption",
    title: "Silent Replication Lag Corruption",
    severity: "sev1",
    narrativeMarkdown:
      "# Silent Replication Lag Corruption\n\nA replica falls minutes behind and keeps answering reads. Nothing errors: users see a stale balance, then a write is lost because the stale value wins the next update.\n\nThere is no latency alarm to chase. Fence the lagging replica, route reads to a consistent source, replay the WAL, and prove the ledger converged before the error budget closes.",
    chaosKind: "dependency_down",
    chaosMultiplier: 1.8,
    chaosDurationSeconds: 120,
    durationSeconds: 360,
    sloP99Ms: 400,
    maxErrorRate: 0.03,
    errorBudget: 0.04,
    budgetUsd: 110,
    targetRps: 2500,
    actions: [
      {
        id: "rl-fence-replica",
        label: "Fence the lagging replica",
        detail: "Remove it from the read pool immediately so no further stale value can be served.",
        relief: 0.4,
        costUsd: 10,
        required: true,
      },
      {
        id: "rl-consistent-reads",
        label: "Route reads to the consistent primary",
        detail: "Read-your-writes for balances; accept the latency cost until replication catches up.",
        relief: 0.3,
        costUsd: 18,
        required: true,
      },
      {
        id: "rl-replay-wal",
        label: "Replay WAL and reconcile",
        detail: "Rebuild the replica from the last acknowledged log position and verify checksums.",
        relief: 0.2,
        costUsd: 22,
        required: false,
      },
      {
        id: "rl-read-repair",
        label: "Enable quorum read repair",
        detail: "Comparison reads detect the remaining divergence instead of letting it stay silent.",
        relief: 0.1,
        costUsd: 14,
        required: false,
      },
    ],
    verify: {
      maxP99Ms: 300,
      maxErrorRate: 0.01,
      minAchievedRps: 2000,
      sustainSeconds: 4,
    },
    successCriteria: [
      "No stale read served after the replica is fenced",
      "Ledger checksums converge before the verification window closes",
      "Read p99 under 300ms on the consistent path",
    ],
    targetHint: "The dangerous failure is correctness, not latency: a healthy-looking stale replica.",
    postmortemCards: [
      {
        heading: "Root cause",
        bodyMarkdown:
          "Replica lag was treated as a performance metric, not a correctness boundary. Reads kept succeeding with values that had already been superseded.",
      },
      {
        heading: "Detection gap",
        bodyMarkdown:
          "There was no replica-age SLO or checksum comparison, so the only symptom was a downstream balance dispute rather than an alert.",
      },
    ],
  },
  {
    id: "thundering-herd-cold-restart",
    slug: "thundering-herd-cold-restart",
    title: "Thundering Herd Cold Restart",
    severity: "sev2",
    narrativeMarkdown:
      "# Thundering Herd Cold Restart\n\nA routine cache restart comes up empty. Every hot key misses at once, every miss becomes an identical database query, and the connection pool saturates in seconds.\n\nThe database was never slow — it is being asked the same question thousands of times. Coalesce the misses, guard the pool, warm the hot set, and get the hit ratio back before the clock ends.",
    chaosKind: "cache_flush",
    chaosMultiplier: 3,
    chaosDurationSeconds: 75,
    durationSeconds: 300,
    sloP99Ms: 400,
    maxErrorRate: 0.06,
    errorBudget: 0.08,
    budgetUsd: 80,
    targetRps: 3000,
    actions: [
      {
        id: "th-single-flight",
        label: "Single-flight on every miss",
        detail: "One in-flight query per key; all other requests wait on the same future instead of hitting the pool.",
        relief: 0.45,
        costUsd: 9,
        required: true,
      },
      {
        id: "th-pool-guard",
        label: "Reserve pool headroom",
        detail: "A connection-pool guard keeps write traffic from queueing behind the read stampede.",
        relief: 0.25,
        costUsd: 11,
        required: true,
      },
      {
        id: "th-prewarm",
        label: "Pre-warm the hot key set",
        detail: "Rehydrate the top keys from a snapshot before opening the cache to traffic.",
        relief: 0.2,
        costUsd: 14,
        required: false,
      },
      {
        id: "th-replicas",
        label: "Add read replicas",
        detail: "Cold reads are spread across replicas instead of one primary while the LRU re-warms.",
        relief: 0.15,
        costUsd: 18,
        required: false,
      },
    ],
    verify: {
      maxP99Ms: 300,
      maxErrorRate: 0.02,
      minAchievedRps: 2400,
      sustainSeconds: 3,
    },
    successCriteria: [
      "Origin error rate stays under 2 percent through the cold window",
      "Single-flight coalescing active on the miss path",
      "Cache hit ratio recovers past 85 percent before the clock ends",
    ],
    targetHint: "A cold cache is normal; a saturated connection pool is the failure.",
    postmortemCards: [
      {
        heading: "Root cause",
        bodyMarkdown:
          "The restart was safe; the miss path was not. Duplicate misses were charged as independent queries, so utilization crossed 1.0 and the queue grew without bound.",
      },
      {
        heading: "What limited the blast radius",
        bodyMarkdown:
          "The pool guard preserved write headroom, so the incident degraded reads without turning into an availability outage for the whole service.",
      },
    ],
  },
  {
    id: "llm-kv-cache-oom-cascade",
    slug: "llm-kv-cache-oom-cascade",
    title: "LLM KV-Cache OOM Cascade",
    severity: "sev1",
    narrativeMarkdown:
      "# LLM KV-Cache OOM Cascade\n\nA prompt-template change doubles context length. KV-cache occupancy climbs past 95 percent, the scheduler starts preempting, preemption frees memory that is immediately refilled, and TTFT spirals.\n\nReclaim the cache without dropping the whole batch: cap occupancy, evict low-priority sequences, compact prompts, and restore the token-latency SLO before the error budget runs out.",
    chaosKind: "cpu_hog",
    chaosMultiplier: 2.2,
    chaosDurationSeconds: 100,
    durationSeconds: 360,
    sloP99Ms: 3200,
    maxErrorRate: 0.08,
    errorBudget: 0.1,
    budgetUsd: 160,
    targetRps: 600,
    actions: [
      {
        id: "kv-cap",
        label: "Cap KV occupancy and preempt low priority",
        detail: "A hard occupancy ceiling stops the preemption/refill cascade before it reaches the whole pool.",
        relief: 0.4,
        costUsd: 14,
        required: true,
      },
      {
        id: "kv-compaction",
        label: "Compact prompts before admission",
        detail: "Trim reusable context so each sequence reserves fewer KV slots for the same answer quality.",
        relief: 0.25,
        costUsd: 20,
        required: true,
      },
      {
        id: "kv-sharding",
        label: "Shard KV across more replicas",
        detail: "Spread the working set so no single GPU's memory is the bottleneck.",
        relief: 0.2,
        costUsd: 35,
        required: false,
      },
      {
        id: "kv-batching",
        label: "Enable continuous batching",
        detail: "Fill freed slots in the same step instead of waiting for the next schedule window.",
        relief: 0.15,
        costUsd: 22,
        required: false,
      },
    ],
    verify: {
      maxP99Ms: 2400,
      maxErrorRate: 0.03,
      minAchievedRps: 480,
      sustainSeconds: 3,
    },
    successCriteria: [
      "KV occupancy back under 90 percent with short prompts prioritized",
      "TTFT p99 under 2400ms for the full verification window",
      "No preempt/retry cascade on the serving pool",
    ],
    targetHint: "The cascade is a scheduler problem, not a GPU-capacity problem.",
    postmortemCards: [
      {
        heading: "Root cause",
        bodyMarkdown:
          "A prompt-template change doubled context length. KV occupancy crossed the preemption threshold, and freed slots were immediately reclaimed by equally long sequences.",
      },
      {
        heading: "Guardrail to add",
        bodyMarkdown:
          "An occupancy ceiling with priority-aware preemption turns a hard OOM cascade into a bounded, observable degradation.",
      },
    ],
  },
];

export const WAR_ROOM_INCIDENTS: WarRoomIncident[] = DEFINITIONS.map((incident) =>
  WarRoomIncidentSchema.parse(incident),
);

export const WAR_ROOM_INCIDENT_IDS: string[] = WAR_ROOM_INCIDENTS.map((incident) => incident.id);

export const WAR_ROOM_INCIDENT_MAP: Record<string, WarRoomIncident> = Object.fromEntries(
  WAR_ROOM_INCIDENTS.map((incident) => [incident.id, incident]),
);

export function getWarRoomIncident(id: string): WarRoomIncident | undefined {
  return WAR_ROOM_INCIDENT_MAP[id] ?? WAR_ROOM_INCIDENTS.find((incident) => incident.slug === id);
}
