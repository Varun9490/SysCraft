'use client';

/**
 * Canvas red-team state machine.
 *
 * Every engine run in this hook originates from a user action (`runAll`,
 * `toggleVirtualShield`, `applyDefenses`). Nothing subscribes to sim telemetry
 * and nothing runs on a simulation tick. Canvas topology is read as a snapshot
 * via `getState()` at action time, so the 50ms engine clock never churns this
 * panel or React Flow's node array.
 */

import { useCallback, useMemo, useState } from 'react';
import {
  ATTACK_PROFILE_IDS,
  isAttackBlockedAfterMitigation,
  runAttackProfile,
  type AttackProfileId,
  type AttackSimulationResult,
} from '@/engine/securitySimulation';
import { canonicalThreatResourceId } from '@/engine/threatModel';
import { useCanvasStore } from '@/store/useCanvasStore';
import { useLearningStore } from '@/store/useLearningStore';
import {
  enabledShieldIds,
  planMitigation,
  toAttackTopology,
  topologySignature,
  type AttackTopology,
} from './redTeamIntegration';

export interface RedTeamActionStatus {
  kind: 'idle' | 'ran' | 'applied' | 'failed';
  message: string;
  /** True only when a live re-run was actually neutralised. */
  verified: boolean;
}

const IDLE_STATUS: RedTeamActionStatus = {
  kind: 'idle',
  message: 'No attack has been run against this canvas yet.',
  verified: false,
};

/** Structural signature only — positions and live telemetry never invalidate a run. */
function liveStructureKey(): string {
  const state = useCanvasStore.getState();
  return (
    state.nodes.map((node) => `${node.id}:${String(node.data.resourceId ?? '')}`).join('|') +
    '#' +
    state.edges.map((edge) => `${edge.source}>${edge.target}`).join('|')
  );
}

export function useCanvasRedTeam() {
  const [results, setResults] = useState<readonly AttackSimulationResult[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState<AttackProfileId>(ATTACK_PROFILE_IDS[0]);
  const [virtualShields, setVirtualShields] = useState<readonly string[]>([]);
  const [lastSignature, setLastSignature] = useState<string | null>(null);
  const [status, setStatus] = useState<RedTeamActionStatus>(IDLE_STATUS);

  // A string selector (not the nodes array) keeps drag frames and telemetry
  // ticks from re-rendering the panel; equal strings compare as Object.is equal.
  const structureKey = useCanvasStore(liveStructureKey);
  const stale = lastSignature !== null && lastSignature !== structureKey;

  const snapshot = useCallback((): AttackTopology => {
    const state = useCanvasStore.getState();
    return toAttackTopology(state.nodes, state.edges);
  }, []);

  const runAllWith = useCallback(
    (topology: AttackTopology, shields: readonly string[], message: string) => {
      const next = ATTACK_PROFILE_IDS.map((id) => runAttackProfile(id, topology, shields));
      setResults(next);
      // User-action-only feedback loop: every engine run (runAll, virtual
      // control change, post-mitigation re-run) funnels through here, so the
      // SM-2 store sees only results that were actually computed from the live
      // topology — never a mount, an effect, or a simulation tick.
      useLearningStore.getState().recordSecurityBreaches(next);
      setLastSignature(topologySignature(topology));
      setStatus({ kind: 'ran', message, verified: false });
      return next;
    },
    [],
  );

  /**
   * Explicit profile selection. It does not re-run the engine, so it only
   * resurfaces breaches from the last computed run (the pure SM-2 helper
   * ignores anything that is not a compromised layer). No run means no report.
   */
  const selectProfile = useCallback(
    (id: AttackProfileId) => {
      setSelectedProfileId(id);
      if (results.length > 0) useLearningStore.getState().recordSecurityBreaches(results);
    },
    [results],
  );

  /** Explicit "Run 7 profiles" action. Never call this from an effect. */
  const runAll = useCallback(() => {
    const topology = snapshot();
    const shields = enabledShieldIds(topology, virtualShields);
    return runAllWith(
      topology,
      shields,
      `Ran ${ATTACK_PROFILE_IDS.length} profiles against ${topology.nodes.length} nodes / ${topology.edges.length} edges.`,
    );
  }, [runAllWith, snapshot, virtualShields]);

  /** Explicit toggle of a control that is absent from the canvas (virtual shield). */
  const toggleVirtualShield = useCallback(
    (id: string) => {
      const canonical = canonicalThreatResourceId(id);
      if (!canonical) return;
      const next = virtualShields.includes(canonical)
        ? virtualShields.filter((entry) => entry !== canonical)
        : [...virtualShields, canonical];
      setVirtualShields(next);
      const topology = snapshot();
      const shields = enabledShieldIds(topology, next);
      const active = next.includes(canonical);
      runAllWith(
        topology,
        shields,
        `${canonical} ${active ? 'modelled' : 'removed'} — ${ATTACK_PROFILE_IDS.length} profiles re-run.`,
      );
    },
    [runAllWith, snapshot, virtualShields],
  );

  /**
   * Explicit install action. The planner is verified against a projected
   * topology, then the real canvas is mutated and the engine is re-run against
   * the real store snapshot. A projected pass is never reported as a live pass.
   */
  const applyDefenses = useCallback(() => {
    const topology = snapshot();
    const shields = enabledShieldIds(topology, virtualShields);
    const current = runAttackProfile(selectedProfileId, topology, shields);
    const plan = planMitigation(selectedProfileId, topology, current, { enabledShields: shields });
    if (!plan || !plan.verified || plan.patch.addNodes.length === 0) {
      setStatus({
        kind: 'failed',
        verified: false,
        message: plan?.reason ?? 'No safe, verified placement exists for this traversal. Nothing was changed.',
      });
      return null;
    }

    const store = useCanvasStore.getState();
    const realIds = new Map<string, string>();
    plan.patch.addNodes.forEach((node, index) => {
      const realId = store.addNode(
        node.resourceId,
        { x: 360 + index * 260, y: 220 + (index % 2) * 150 },
      );
      realIds.set(node.id, realId);
    });
    for (const edgeId of plan.patch.removeEdgeIds) store.removeEdge(edgeId);
    for (const edge of plan.patch.addEdges) {
      store.addEdge(realIds.get(edge.source) ?? edge.source, realIds.get(edge.target) ?? edge.target);
    }

    // The installed controls are now canvas primitives; matching virtual
    // toggles are dropped so the verdict reflects only the live topology.
    const nextVirtual = virtualShields.filter((id) => !plan.shieldIds.includes(canonicalThreatResourceId(id)));
    setVirtualShields(nextVirtual);
    const liveTopology = snapshot();
    const nextResults = runAllWith(
      liveTopology,
      enabledShieldIds(liveTopology, nextVirtual),
      `Installed ${plan.shieldIds.join(', ')} on the canvas and re-ran ${ATTACK_PROFILE_IDS.length} profiles.`,
    );
    const actual = nextResults.find((entry) => entry.profileId === selectedProfileId);
    if (!actual) return null;
    const neutralized = isAttackBlockedAfterMitigation(actual);
    setStatus({
      kind: neutralized ? 'applied' : 'failed',
      verified: neutralized,
      message: neutralized
        ? `${plan.shieldIds.join(', ')} installed and verified: ${selectedProfileId} blocked at ${actual.blockedAt}.`
        : `${plan.shieldIds.join(', ')} installed, but the live re-run is still ${actual.overall}. Rewire the controls onto the traversal; no pass is claimed.`,
    });
    return actual;
  }, [runAllWith, selectedProfileId, snapshot, virtualShields]);

  const currentResult = useMemo(
    () => results.find((entry) => entry.profileId === selectedProfileId) ?? null,
    [results, selectedProfileId],
  );

  return {
    results,
    currentResult,
    selectedProfileId,
    setSelectedProfileId: selectProfile,
    virtualShields,
    status,
    stale,
    structureKey,
    runAll,
    toggleVirtualShield,
    applyDefenses,
  };
}
