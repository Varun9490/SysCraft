/**
 * Canonical defense-in-depth layers for SysCraft's security visualizer.
 *
 * The order of SECURITY_LAYERS IS the order a request traverses a healthy
 * architecture. Attack playback and the red-team panel both consume this
 * module, so layer identity and ordering stay identical across surfaces.
 */

export type SecurityLayerId =
  | 'dns-edge'
  | 'waf-perimeter'
  | 'api-gateway'
  | 'auth-mesh'
  | 'app-ai'
  | 'cache-queue-workers'
  | 'database-storage-secrets';

export interface SecurityLayer {
  id: SecurityLayerId;
  title: string;
  subtitle: string;
  description: string;
}

export const SECURITY_LAYERS: readonly SecurityLayer[] = [
  {
    id: 'dns-edge',
    title: 'DNS / Edge',
    subtitle: 'Anycast, TLS termination, DDoS absorption',
    description:
      'The first hop any caller reaches. Anycast DNS and the CDN edge absorb volumetric traffic, terminate TLS, and answer cacheable requests before origin is involved.',
  },
  {
    id: 'waf-perimeter',
    title: 'WAF / Perimeter',
    subtitle: 'L7 inspection, managed rules, bot control',
    description:
      'A stateful L7 boundary that classifies requests against managed and custom rules. Injection, path traversal, and known-bad clients are rejected before application code runs.',
  },
  {
    id: 'api-gateway',
    title: 'API Gateway',
    subtitle: 'Routing, quotas, schema validation',
    description:
      'The single ingress contract: route resolution, per-client quotas, request-size limits, and schema validation. It turns an ambiguous request into a bounded, observable one.',
  },
  {
    id: 'auth-mesh',
    title: 'AuthN / AuthZ / Mesh',
    subtitle: 'Identity, short-lived tokens, east-west mTLS',
    description:
      'Central identity proves who the caller is, authorization decides what it may do, and the service mesh enforces verified identity on every east-west hop.',
  },
  {
    id: 'app-ai',
    title: 'App / AI',
    subtitle: 'Business logic, workers, model inference',
    description:
      'The code that implements product behavior. Parameterized queries, output encoding, sandbox boundaries, and prompt/context isolation keep untrusted input from becoming control.',
  },
  {
    id: 'cache-queue-workers',
    title: 'Cache / Queue / Workers',
    subtitle: 'Hot-path memory and asynchronous handoff',
    description:
      'Caches and streams reduce origin load, while workers isolate slow or retry-heavy work. Tenant-scoped keys and bounded retries stop a hot key from becoming a data leak.',
  },
  {
    id: 'database-storage-secrets',
    title: 'Database / Storage / Secrets',
    subtitle: 'Durable state, least privilege, managed keys',
    description:
      'The last trust boundary and the one with the widest blast radius. Least-privilege roles, encryption at rest, secret vaults, and append-only audit trails protect durable state.',
  },
];

export const SECURITY_LAYER_IDS: readonly SecurityLayerId[] = SECURITY_LAYERS.map(
  (layer) => layer.id,
);

export function securityLayerIndex(id: SecurityLayerId): number {
  return SECURITY_LAYER_IDS.indexOf(id);
}
