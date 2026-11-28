'use client';

/**
 * Curated placement of the fan-out and scale explorers on lesson steps.
 *
 * The map is data, not component code, so the contract can be checked in Node
 * without loading React. Every entry names a real lesson id and step index;
 * the explorer is mounted only on that step and only when the reader opens it.
 */

export type LessonExplorerKind = 'fanout-concept' | 'fanout-compare' | 'scale';

export interface LessonExplorerSlot {
  lessonId: string;
  stepIndex: number;
  kind: LessonExplorerKind;
  label: string;
  rationale: string;
}

export const LESSON_EXPLORER_SLOTS: readonly LessonExplorerSlot[] = [
  // Fan-out model selection and delivery copying.
  {
    lessonId: 'news-feed',
    stepIndex: 0,
    kind: 'fanout-concept',
    label: 'Follow the copies in a social feed',
    rationale: 'The step chooses a fan-out model from the social graph; the explorer shows who pays for copying.',
  },
  {
    lessonId: 'chat-system',
    stepIndex: 2,
    kind: 'fanout-concept',
    label: 'Fan out delivery without blocking durability',
    rationale: 'Message delivery fans a post out to many inboxes after it has been persisted.',
  },
  {
    lessonId: 'lld-pubsub',
    stepIndex: 1,
    kind: 'fanout-concept',
    label: 'Where subscription routing copies work',
    rationale: 'A subscription trie turns one publish into many deliveries, the same shape as inbox fan-out.',
  },
  {
    lessonId: 'replication-consistency',
    stepIndex: 0,
    kind: 'fanout-concept',
    label: 'Copying the deed book to a second desk',
    rationale: 'Replication is write-side fan-out of durable state; the explorer shows the cost of each copy.',
  },
  {
    lessonId: 'realtime',
    stepIndex: 1,
    kind: 'fanout-concept',
    label: 'One announcement, many listeners',
    rationale: 'Broadcast push is the write-side extreme of the fan-out spectrum.',
  },
  {
    lessonId: 'raft-consensus',
    stepIndex: 1,
    kind: 'fanout-concept',
    label: 'Copying the ordered log to followers',
    rationale: 'Replication fans each committed entry out to the follower set.',
  },
  // Strategy comparison: push vs pull, read vs write cost.
  {
    lessonId: 'news-feed',
    stepIndex: 2,
    kind: 'fanout-compare',
    label: 'Compare the hybrid read path',
    rationale: 'The step builds hybrid timelines; the table compares its cost with pure push and pure pull.',
  },
  {
    lessonId: 'caching-eviction',
    stepIndex: 0,
    kind: 'fanout-compare',
    label: 'Push vs pull for cache fills',
    rationale: 'Pre-brewing is push-on-write; fetching on miss is pull-on-read, the same trade-off the table measures.',
  },
  {
    lessonId: 'video-streaming',
    stepIndex: 3,
    kind: 'fanout-compare',
    label: 'CDN push vs pull at the edge',
    rationale: 'Edge pre-warming versus origin pull mirrors write fan-out versus read merge.',
  },
  {
    lessonId: 'queues-jobs',
    stepIndex: 3,
    kind: 'fanout-compare',
    label: 'Work distribution as the queue grows',
    rationale: 'Scaling workers changes where the copies are made; the comparison keeps the cost visible.',
  },
  {
    lessonId: 'prefill-decode-batching',
    stepIndex: 2,
    kind: 'fanout-compare',
    label: 'Where serving work gets duplicated',
    rationale: 'Iteration-level scheduling redistributes work each step; the cost table makes the push/pull analogy explicit.',
  },
  // Log-scale growth and saturation thresholds.
  {
    lessonId: 'single-server',
    stepIndex: 3,
    kind: 'scale',
    label: 'When one box stops fitting',
    rationale: 'The step adds interchangeable instances; the scrubber shows the DAU where that boundary appears.',
  },
  {
    lessonId: 'scaling-databases',
    stepIndex: 2,
    kind: 'scale',
    label: 'From one shelf to many shards',
    rationale: 'Growth pressure is the reason to add rooms; the scrubber quantifies the next bottleneck.',
  },
  {
    lessonId: 'url-shortener',
    stepIndex: 0,
    kind: 'scale',
    label: 'Size the redirect path',
    rationale: 'The case study sizes boxes before choosing them; the scrubber exposes the traffic assumptions.',
  },
  {
    lessonId: 'video-streaming',
    stepIndex: 0,
    kind: 'scale',
    label: 'Estimate capacity from bytes, not just requests',
    rationale: 'The first step is a capacity estimate, which is exactly the scrubber’s transparent model.',
  },
  {
    lessonId: 'news-feed',
    stepIndex: 4,
    kind: 'scale',
    label: 'Growth, hot keys, and the next ceiling',
    rationale: 'The closing step plans for growth; the scrubber shows which component saturates first.',
  },
  {
    lessonId: 'search-engine',
    stepIndex: 0,
    kind: 'scale',
    label: 'Corpus growth and query skew',
    rationale: 'Index growth is a scale problem with an explicit saturation point.',
  },
  {
    lessonId: 'metrics-alerting',
    stepIndex: 0,
    kind: 'scale',
    label: 'Series growth, not sample count',
    rationale: 'The opening step estimates cardinality growth across many orders of magnitude.',
  },
  {
    lessonId: 'transformer-bottlenecks',
    stepIndex: 3,
    kind: 'scale',
    label: 'Find the serving bottleneck before tuning',
    rationale: 'The step asks for the binding constraint; the scrubber shows saturation by architecture stage.',
  },
  {
    lessonId: 'prefill-decode-batching',
    stepIndex: 3,
    kind: 'scale',
    label: 'Queueing near GPU saturation',
    rationale: 'The step links Little’s Law to tail latency; the scrubber makes the saturation threshold concrete.',
  },
  {
    lessonId: 'latency-cost-budgets',
    stepIndex: 1,
    kind: 'scale',
    label: 'Throughput bends before latency does',
    rationale: 'The step explains the knee in the throughput curve; the scrubber shows it at each DAU tier.',
  },
];

export function getExplorerSlot(lessonId: string, stepIndex: number): LessonExplorerSlot | undefined {
  return LESSON_EXPLORER_SLOTS.find(
    (slot) => slot.lessonId === lessonId && slot.stepIndex === stepIndex,
  );
}

export function getExplorerSlotsForLesson(lessonId: string): readonly LessonExplorerSlot[] {
  return LESSON_EXPLORER_SLOTS.filter((slot) => slot.lessonId === lessonId);
}
