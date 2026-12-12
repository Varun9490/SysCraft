import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isAttackBlockedAfterMitigation,
  type AttackSimulationResult,
} from '@/engine/securitySimulation';

/**
 * Minimal React hook harness: Vitest runs in Node with no DOM and no
 * @testing-library, so the three hooks this file needs are stubbed directly.
 * Each `useRedTeamHarness()` call is one render; state slots survive across renders so
 * action callbacks observe the values set by previous user actions.
 */
const h = vi.hoisted(() => {
  const slots: unknown[] = [];
  let cursor = 0;
  const breachCalls: unknown[][] = [];
  const canvasState = {
    nodes: [
      { id: 'edge', data: { resourceId: 'cloudflare_tunnel' } },
      { id: 'app', data: { resourceId: 'rest_service' } },
      { id: 'db', data: { resourceId: 'postgres_db' } },
    ],
    edges: [
      { id: 'e_edge_app', source: 'edge', target: 'app' },
      { id: 'e_app_db', source: 'app', target: 'db' },
    ],
    addNode: (resourceId: string) => `installed_${resourceId}`,
    removeEdge: () => {},
    addEdge: (source: string, target: string) => `installed_${source}_${target}`,
  };
  const useCanvasStore = ((selector: (state: typeof canvasState) => unknown) =>
    selector(canvasState)) as ((selector: (state: typeof canvasState) => unknown) => unknown) & {
    getState: () => typeof canvasState;
  };
  useCanvasStore.getState = () => canvasState;

  return {
    slots,
    breachCalls,
    canvasState,
    useCanvasStore,
    beginRender() {
      cursor = 0;
    },
    useState(initial: unknown) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = initial;
      const set = (next: unknown) => {
        slots[index] =
          typeof next === 'function'
            ? (next as (previous: unknown) => unknown)(slots[index])
            : next;
      };
      return [slots[index], set] as const;
    },
    useCallback(fn: unknown) {
      return fn;
    },
    useMemo(factory: () => unknown) {
      return factory();
    },
  };
});

vi.mock('react', () => ({
  useState: h.useState,
  useCallback: h.useCallback,
  useMemo: h.useMemo,
}));
vi.mock('@/store/useCanvasStore', () => ({ useCanvasStore: h.useCanvasStore }));
vi.mock('@/store/useLearningStore', () => ({
  useLearningStore: {
    getState: () => ({
      recordSecurityBreaches: (results: unknown) => {
        h.breachCalls.push(results as unknown[]);
      },
    }),
  },
}));

import { useCanvasRedTeam } from '../useCanvasRedTeam';

function useRedTeamHarness() {
  h.beginRender();
  return useCanvasRedTeam();
}

function body(source: string, name: string): string {
  const start = source.indexOf(`const ${name} = useCallback(`);
  expect(start).toBeGreaterThanOrEqual(0);
  const end = source.indexOf('\n  }, [', start);
  expect(end).toBeGreaterThan(start);
  return source.slice(start, end);
}

describe('red-team SM-2 reporting boundary', () => {
  const source = readFileSync(resolve(process.cwd(), 'src/components/canvas/useCanvasRedTeam.ts'), 'utf8');

  beforeEach(() => {
    h.slots.length = 0;
    h.breachCalls.length = 0;
    h.canvasState.nodes = h.canvasState.nodes.slice();
  });

  it('never reports on mount or from an effect', () => {
    const view = useRedTeamHarness();
    expect(view.results).toEqual([]);
    expect(h.breachCalls).toHaveLength(0);

    // Re-rendering (the analogue of a telemetry/drag frame) must stay silent.
    useRedTeamHarness();
    useRedTeamHarness();
    expect(h.breachCalls).toHaveLength(0);

    expect(source).not.toContain('useEffect');
    expect(source).not.toContain('setInterval');
    const callLines = source
      .split('\n')
      .filter((line) => line.includes('recordSecurityBreaches('));
    expect(callLines).toHaveLength(2);
    expect(callLines.every((line) => /^\s{2,}/.test(line))).toBe(true);
    expect(body(source, 'runAllWith')).toContain('recordSecurityBreaches(next)');
    expect(body(source, 'selectProfile')).toContain('recordSecurityBreaches(results)');
  });

  it('reports exactly once, with the computed results, after an explicit run', () => {
    const view = useRedTeamHarness();
    expect(h.breachCalls).toHaveLength(0);

    const ran = view.runAll();
    expect(ran).toHaveLength(7);
    expect(h.breachCalls).toHaveLength(1);
    expect(h.breachCalls[0]).toBe(ran);

    const afterRender = useRedTeamHarness();
    expect(afterRender.results).toBe(ran);
    expect(h.breachCalls).toHaveLength(1);

    afterRender.runAll();
    expect(h.breachCalls).toHaveLength(2);
    expect(h.breachCalls[1]).not.toBe(h.breachCalls[0]);
  });

  it('reports on an explicit profile change only after results were computed', () => {
    const view = useRedTeamHarness();
    view.setSelectedProfileId('sql-injection');
    expect(h.breachCalls).toHaveLength(0);

    view.runAll();
    expect(h.breachCalls).toHaveLength(1);

    const afterRender = useRedTeamHarness();
    afterRender.setSelectedProfileId('ddos');
    expect(h.breachCalls).toHaveLength(2);
    expect(h.breachCalls[1]).toBe(h.breachCalls[0]);
  });

  it('reports once on a mitigation re-run using the recomputed live results', () => {
    let view = useRedTeamHarness();
    view.setSelectedProfileId('sql-injection');
    expect(h.breachCalls).toHaveLength(0);

    view = useRedTeamHarness();
    const applied = view.applyDefenses();
    expect(applied).not.toBeNull();
    expect(h.breachCalls).toHaveLength(1);

    const recorded = h.breachCalls[0] as readonly AttackSimulationResult[];
    expect(recorded).toHaveLength(7);
    expect(recorded.find((entry) => entry.profileId === 'sql-injection')).toBe(applied);
    expect(isAttackBlockedAfterMitigation(applied as AttackSimulationResult)).toBe(false);
    expect(useRedTeamHarness().status.kind).toBe('failed');
  });
});
