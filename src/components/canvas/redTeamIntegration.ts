/**
 * Canvas Red Team integration seam.
 *
 * Pure mapping + mitigation planner shared by `RedTeamPanel`, the mitigation
 * hook, and Node/Vitest unit tests. It imports only the Owner A security API
 * and the canonical threat id bridge; it never touches React, the canvas
 * store, or any browser global. Running a profile is therefore always an
 * explicit caller action — never a simulation tick side effect.
 *
 * Honesty contract: the planner only calls a shield "required" after it has
 * re-run `runAttackProfile` on a *projected* topology and
 * `isAttackBlockedAfterMitigation` returned true. A plan that cannot be
 * verified is returned with `verified: false` and must not be reported as a
 * successful mitigation by any caller.
 */

import { SECURITY_LAYERS } from '@/data/securityLayers';
import {
  ATTACK_PROFILES,
  SHIELDS_BY_PROFILE,
  SHIELD_OPTIONS,
  isAttackBlockedAfterMitigation,
  runAttackProfile,
  type AttackProfileId,
  type AttackSimulationResult,
} from '@/engine/securitySimulation';
import { canonicalThreatResourceId } from '@/engine/threatModel';

export interface AttackTopologyNode {
  id: string;
  resourceId: string;
}

export interface AttackTopologyEdge {
  id: string;
  source: string;
  target: string;
}

export interface AttackTopology {
  nodes: AttackTopologyNode[];
  edges: AttackTopologyEdge[];
}

/** Structural view of a canvas node — no telemetry, no position dependency. */
export interface CanvasNodeLike {
  id: string;
  data?: { resourceId?: unknown } | null;
}

export interface CanvasEdgeLike {
  id: string;
  source: string;
  target: string;
}

const SHIELD_IDS: ReadonlySet<string> = new Set(SHIELD_OPTIONS.map((option) => option.id));
const LAYER_INDEX: ReadonlyMap<string, number> = new Map(
  SECURITY_LAYERS.map((layer, index) => [layer.id, index] as const),
);
const MAX_MITIGATION_NODES = 8;

/**
 * Deterministically project the live structural canvas into the security
 * engine's input shape. Legacy primitive ids are canonicalised through the
 * shared threat-model bridge, so older saved scenes keep identical findings.
 * Nodes without a primitive binding (e.g. region group nodes) and dangling
 * edges are skipped; neither input array is mutated.
 */
export function toAttackTopology(
  nodes: readonly CanvasNodeLike[],
  edges: readonly CanvasEdgeLike[],
): AttackTopology {
  const seen = new Set<string>();
  const mappedNodes: AttackTopologyNode[] = [];
  for (const raw of nodes ?? []) {
    const id = String(raw?.id ?? '');
    const rawResource = String(raw?.data?.resourceId ?? '');
    if (!id || seen.has(id)) continue;
    const resourceId = canonicalThreatResourceId(rawResource);
    if (!resourceId) continue;
    seen.add(id);
    mappedNodes.push({ id, resourceId });
  }
  const mappedEdges: AttackTopologyEdge[] = [];
  for (const raw of edges ?? []) {
    const id = String(raw?.id ?? '');
    const source = String(raw?.source ?? '');
    const target = String(raw?.target ?? '');
    if (!id || source === target || !seen.has(source) || !seen.has(target)) continue;
    mappedEdges.push({ id, source, target });
  }
  return { nodes: mappedNodes, edges: mappedEdges };
}

/** Structural-only cache key. Drag positions and telemetry never affect it. */
export function topologySignature(topology: AttackTopology): string {
  const nodes = topology.nodes.map((node) => `${node.id}:${node.resourceId}`).join('|');
  const edges = topology.edges.map((edge) => `${edge.id}:${edge.source}>${edge.target}`).join('|');
  return `${nodes}#${edges}`;
}

/** Shield primitives actually bound to canvas nodes, deduplicated and sorted. */
export function canvasShieldIds(topology: AttackTopology): string[] {
  const ids = new Set<string>();
  for (const node of topology.nodes) {
    if (SHIELD_IDS.has(node.resourceId)) ids.add(node.resourceId);
  }
  return [...ids].sort((a, b) => a.localeCompare(b));
}

/**
 * Shields passed to the engine: controls on the canvas plus explicit,
 * toggle-installed virtual controls (which the engine places in path order
 * only when the primitive is absent from the canvas).
 */
export function enabledShieldIds(
  topology: AttackTopology,
  virtualShields: readonly string[] = [],
): string[] {
  const ids = new Set(canvasShieldIds(topology));
  for (const raw of virtualShields ?? []) {
    const id = canonicalThreatResourceId(String(raw ?? ''));
    if (id && (SHIELD_IDS.has(id) || LAYER_INDEX.has(id))) ids.add(id);
  }
  return [...ids].sort((a, b) => a.localeCompare(b));
}

export interface PathHop {
  layerIndex: number;
  nodeId: string;
}

/** Pull the engine's chosen witness node id out of its deterministic evidence. */
function extractNodeId(evidence: string): string | null {
  const labelled = evidence.match(/\(([^()]+)\)/);
  if (labelled) return labelled[1].trim();
  const bare = evidence.match(/^(.+?)\s+(?:is the attacked hop|traverses)\s/);
  return bare ? bare[1].trim() : null;
}

/**
 * Reconstruct the ordered witness path from a result. Only compromised layers
 * carry a node label; blocked layers are intentionally omitted because the
 * traversal stopped there.
 */
export function attackPathFromResult(result: AttackSimulationResult): PathHop[] {
  const hops: PathHop[] = [];
  for (let index = 0; index < result.layers.length; index += 1) {
    const outcome = result.layers[index];
    if (outcome.status !== 'compromised') continue;
    const nodeId = extractNodeId(outcome.evidence);
    if (nodeId) hops.push({ layerIndex: index, nodeId });
  }
  return hops;
}

export interface UnprotectedEdge {
  id: string;
  source: string;
  target: string;
  fromLabel: string;
  toLabel: string;
}

function nodeLabel(topology: AttackTopology, nodeId: string): string {
  const node = topology.nodes.find((entry) => entry.id === nodeId);
  return node ? `${node.resourceId} (${node.id})` : nodeId;
}

/**
 * Edges actually traversed before the block (or before full compromise), named
 * by their canvas endpoints. These are the hops with no credited control ahead
 * of them; they are derived from the engine result, not guessed from presence.
 */
export function findUnprotectedEdges(
  topology: AttackTopology,
  result: AttackSimulationResult,
): UnprotectedEdge[] {
  const hops = attackPathFromResult(result);
  const nodeIds = new Set(topology.nodes.map((node) => node.id));
  const unprotected: UnprotectedEdge[] = [];
  for (let index = 1; index < hops.length; index += 1) {
    const from = hops[index - 1].nodeId;
    const to = hops[index].nodeId;
    if (!nodeIds.has(from) || !nodeIds.has(to)) continue;
    const edge = topology.edges.find((candidate) => candidate.source === from && candidate.target === to);
    if (!edge) continue;
    unprotected.push({
      id: edge.id,
      source: from,
      target: to,
      fromLabel: nodeLabel(topology, from),
      toLabel: nodeLabel(topology, to),
    });
  }
  return unprotected;
}

export type ShieldStatus = 'on-path' | 'virtual' | 'off-path' | 'missing';

export interface ShieldReadiness {
  id: string;
  label: string;
  layerId: string;
  status: ShieldStatus;
  description: string;
}

/** Present the profile's relevant controls with an honest placement verdict. */
export function shieldReadiness(
  profileId: AttackProfileId,
  topology: AttackTopology,
  result: AttackSimulationResult,
  virtualShields: readonly string[] = [],
): ShieldReadiness[] {
  const relevant = SHIELDS_BY_PROFILE[profileId] ?? [];
  const onCanvas = new Set(canvasShieldIds(topology));
  const virtual = new Set(
    (virtualShields ?? []).map((id) => canonicalThreatResourceId(String(id ?? ''))),
  );
  return relevant.map((id) => {
    const option = SHIELD_OPTIONS.find((entry) => entry.id === id);
    const credited = result.trace.some(
      (line) => line.includes(`${id} on path at`) || line.includes(`${id} installed ahead of`),
    );
    const status: ShieldStatus = credited
      ? 'on-path'
      : !onCanvas.has(id) && virtual.has(id)
        ? 'virtual'
        : onCanvas.has(id)
          ? 'off-path'
          : 'missing';
    return {
      id,
      label: option?.label ?? id,
      layerId: option?.layerId ?? '',
      status,
      description: option?.description ?? '',
    };
  });
}

export interface MitigationPatch {
  addNodes: Array<{ id: string; resourceId: string }>;
  removeEdgeIds: string[];
  addEdges: Array<{ id: string; source: string; target: string }>;
}

export interface MitigationPlan {
  profileId: AttackProfileId;
  /** Canonical primitive ids to install. Empty when nothing can be verified. */
  shieldIds: string[];
  /** True only after the projected run was neutralised by the shared engine. */
  verified: boolean;
  patch: MitigationPatch;
  projectedTopology: AttackTopology;
  projectedShields: string[];
  projectedResult: AttackSimulationResult;
  reason: string;
}

function uniqueNodeId(base: string, existing: ReadonlySet<string>): string {
  if (!existing.has(base)) return base;
  let suffix = 2;
  while (existing.has(`${base}_${suffix}`)) suffix += 1;
  return `${base}_${suffix}`;
}

function buildPatch(
  topology: AttackTopology,
  victimId: string,
  predecessorId: string | undefined,
  shieldIds: readonly string[],
): MitigationPatch | null {
  if (shieldIds.length === 0 || shieldIds.length > MAX_MITIGATION_NODES) return null;
  const existingIds = new Set([
    ...topology.nodes.map((node) => node.id),
    ...topology.edges.map((edge) => edge.id),
  ]);
  const addNodes = shieldIds.map((id) => ({
    id: uniqueNodeId(`rt_shield_${id}`, existingIds),
    resourceId: id,
  }));
  const removeEdgeIds: string[] = [];
  const addEdges: MitigationPatch['addEdges'] = [];
  let cursor = predecessorId;
  if (cursor) {
    const anchor = topology.edges.find((edge) => edge.source === cursor && edge.target === victimId);
    if (!anchor) return null;
    removeEdgeIds.push(anchor.id);
    addEdges.push({
      id: uniqueNodeId(`rt_edge_${cursor}_${addNodes[0].id}`, existingIds),
      source: cursor,
      target: addNodes[0].id,
    });
    cursor = undefined;
  }
  for (let index = 0; index < addNodes.length; index += 1) {
    const node = addNodes[index];
    const next = index + 1 < addNodes.length ? addNodes[index + 1].id : victimId;
    addEdges.push({
      id: uniqueNodeId(`rt_edge_${node.id}_${next}`, existingIds),
      source: node.id,
      target: next,
    });
  }
  return { addNodes, removeEdgeIds, addEdges };
}

function applyPatch(topology: AttackTopology, patch: MitigationPatch): AttackTopology {
  const removed = new Set(patch.removeEdgeIds);
  return {
    nodes: [...topology.nodes, ...patch.addNodes],
    edges: [...topology.edges.filter((edge) => !removed.has(edge.id)), ...patch.addEdges],
  };
}

function dedupe(ids: readonly string[]): string[] {
  return [...new Set(ids.map((id) => canonicalThreatResourceId(String(id ?? ''))))]
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
}

/**
 * Find a minimal, *verified* set of shields from the profile's canonical
 * control list and describe the canvas patch that puts them on the directed
 * path before the attacked hop. Singles are tried first, then pairs; nothing
 * is returned as verified unless the shared engine blocks the projected run.
 */
export function planMitigation(
  profileId: AttackProfileId,
  topology: AttackTopology,
  result: AttackSimulationResult,
  options: { enabledShields?: readonly string[] } = {},
): MitigationPlan | null {
  const profile = ATTACK_PROFILES.find((entry) => entry.id === profileId) ?? ATTACK_PROFILES[0];
  if (isAttackBlockedAfterMitigation(result)) {
    const emptyPatch: MitigationPatch = { addNodes: [], removeEdgeIds: [], addEdges: [] };
    return {
      profileId,
      shieldIds: [],
      verified: false,
      patch: emptyPatch,
      projectedTopology: topology,
      projectedShields: dedupe(options.enabledShields ?? enabledShieldIds(topology, [])),
      projectedResult: result,
      reason: `${profile.title} is already blocked; there is no mitigation to install.`,
    };
  }
  const targetIndex = LAYER_INDEX.get(profile.entryLayerId) ?? SECURITY_LAYERS.length - 1;
  const hops = attackPathFromResult(result);
  const victimHop = hops.find((hop) => hop.layerIndex === targetIndex) ?? hops.at(-1);
  if (!victimHop) {
    return null; // no witness: never claim a verified fix
  }
  const predecessor = hops.filter((hop) => hop.layerIndex < victimHop.layerIndex).at(-1)?.nodeId;
  const baseShields = options.enabledShields ?? enabledShieldIds(topology, []);
  const credited = new Set<string>();
  for (const line of result.trace) {
    for (const id of SHIELDS_BY_PROFILE[profileId] ?? []) {
      if (line.includes(`${id} on path at`) || line.includes(`${id} installed ahead of`)) {
        credited.add(id);
      }
    }
  }
  // A primitive already present off-path is still a valid candidate: installing
  // a second instance on the traversal is credited by canonical id. Only a
  // control the engine already credited is excluded.
  const candidates = (SHIELDS_BY_PROFILE[profileId] ?? []).filter(
    (id) => SHIELD_IDS.has(id) && !credited.has(id),
  );
  const combinations: string[][] = candidates.map((id) => [id]);
  for (let i = 0; i < candidates.length; i += 1) {
    for (let j = i + 1; j < candidates.length; j += 1) {
      combinations.push([candidates[i], candidates[j]]);
    }
  }

  for (const shieldIds of combinations) {
    const patch = buildPatch(topology, victimHop.nodeId, predecessor, shieldIds);
    if (!patch) continue;
    const projectedTopology = applyPatch(topology, patch);
    const projectedShields = dedupe([...baseShields, ...shieldIds]);
    const projectedResult = runAttackProfile(profileId, projectedTopology, projectedShields);
    if (!isAttackBlockedAfterMitigation(projectedResult)) continue;
    return {
      profileId,
      shieldIds,
      verified: true,
      patch,
      projectedTopology,
      projectedShields,
      projectedResult,
      reason: `${shieldIds.join(' + ')} neutralises ${profile.title} when placed on the directed path before ${victimHop.nodeId}.`,
    };
  }

  const emptyPatch: MitigationPatch = { addNodes: [], removeEdgeIds: [], addEdges: [] };
  return {
    profileId,
    shieldIds: [],
    verified: false,
    patch: emptyPatch,
    projectedTopology: topology,
    projectedShields: dedupe(baseShields),
    projectedResult: result,
    reason:
      'No tested control neutralised this traversal on the projected topology. Controls may need manual rewiring; no pass is claimed.',
  };
}
