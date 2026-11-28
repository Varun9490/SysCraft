export type ConceptRegisterId = 'story' | 'engineer' | 'visual' | 'security';

interface BaseRegister {
  id: ConceptRegisterId;
  number: string;
  title: string;
  meta: string;
  heading: string;
  hint: string;
}

export interface StoryRegister extends BaseRegister {
  id: 'story';
  body: readonly string[];
  quote: string;
  timeline: readonly {
    label: string;
    value: string;
    detail: string;
  }[];
}

export interface EngineerRegister extends BaseRegister {
  id: 'engineer';
  body: readonly string[];
  formula: string;
  facts: readonly {
    label: string;
    value: string;
  }[];
}

export interface VisualRegister extends BaseRegister {
  id: 'visual';
  caption: string;
  legend: readonly {
    label: string;
    detail: string;
    tone: 'accent' | 'danger' | 'success';
  }[];
}

export interface SecurityRegister extends BaseRegister {
  id: 'security';
  body: string;
  threat: string;
  control: string;
  verification: string;
}

export type ConceptRegister = StoryRegister | EngineerRegister | VisualRegister | SecurityRegister;

export const CACHE_STAMPEDE_CONCEPT = {
  title: 'Cache Stampede',
  summary: 'One hot key expires. Thousands of misses race the same cold origin unless the system gives them one shared answer.',
  logLine: '10,000 req/s · 30 s TTL · 250 ms refresh window · 50 origin req/s budget',
} as const;

export const CONCEPT_REGISTERS: readonly ConceptRegister[] = [
  {
    id: 'story',
    number: '01',
    title: 'Story',
    meta: 'narrative',
    heading: 'The lunch rush finds one cold key.',
    body: [
      'The menu cache has been warm all morning. At 12:03, its thirty-second key expires just as the lunch rush arrives.',
      'In the next 250 milliseconds, 2,500 people ask for the same menu. Every miss becomes a fresh origin request. The origin queue grows, responses slow, and retries add another wave.',
    ],
    quote: 'The cache did not fail. The system forgot how to wait for one shared answer.',
    timeline: [
      { label: 'Before expiry', value: 'warm', detail: 'one cached menu' },
      { label: 'First 250 ms', value: '2,500', detail: 'simultaneous misses' },
      { label: 'Without control', value: '2,500', detail: 'origin requests' },
    ],
    hint: 'Follow one expired key through the rush.',
  },
  {
    id: 'engineer',
    number: '02',
    title: 'Engineer',
    meta: 'contract · invariant · math',
    heading: 'Coalesce the refresh, not the readers.',
    body: [
      'Treat a hot-key refresh as a per-key single-flight operation. One waiter owns a short-leased lock and refreshes the value; the other waiters subscribe to that result instead of calling the origin.',
      'Jitter TTLs by ±20% to de-synchronize neighboring expiries. Serve stale for up to 60 seconds while revalidation runs, and retain a two-second negative-cache entry when the origin fails.',
    ],
    formula: 'per-key refresh ≤ 1 / 0.25 s = 4 origin req/s',
    facts: [
      { label: 'Hot-key arrival', value: '10,000 req/s' },
      { label: 'Refresh lease', value: '250 ms' },
      { label: 'Coalesced waiters', value: '2,500 → 1' },
      { label: 'Service origin cap', value: '50 req/s' },
    ],
    hint: 'Write down the invariant before the implementation.',
  },
  {
    id: 'visual',
    number: '03',
    title: 'Visual',
    meta: 'expiry → queue → refill',
    heading: 'Many misses. One origin fetch.',
    caption: 'Watch the hot key expire, the misses collect at the lock, and one request refill the cache for everyone.',
    legend: [
      { label: 'Readers', detail: 'arrive for the same key', tone: 'accent' },
      { label: 'Coalesced misses', detail: 'wait instead of fanning out', tone: 'danger' },
      { label: 'Single flight', detail: 'one refill serves all waiters', tone: 'success' },
    ],
    hint: 'The queue collapses before it reaches the origin.',
  },
  {
    id: 'security',
    number: '04',
    title: 'Security',
    meta: 'threat · control · verify',
    heading: 'A cold key can become an exhaustion primitive.',
    body: 'An attacker who can vary cache keys—or trigger a mass eviction—can turn revalidation traffic into origin exhaustion. Per-key locking protects one key; service-wide quotas protect every other key too.',
    threat: 'Hot-key churn or forced eviction multiplies origin work and amplifies retries across tenants.',
    control: 'Per-key single-flight, tenant-aware rate limits, stale revalidation, and authenticated internal refresh requests.',
    verification: 'Expire one hot key under 10,000 req/s. Assert one origin fetch per key per 250 ms and a service-wide ceiling of 50 req/s.',
    hint: 'Fault-inject the control, then measure the origin.',
  },
] as const;
