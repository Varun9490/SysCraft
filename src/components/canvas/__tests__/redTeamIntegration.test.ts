import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ATTACK_PROFILE_IDS,
  isAttackBlockedAfterMitigation,
  runAttackProfile,
  type AttackSimulationResult,
} from '@/engine/securitySimulation';
import {
  attackPathFromResult,
  canvasShieldIds,
  enabledShieldIds,
  findUnprotectedEdges,
  planMitigation,
  shieldReadiness,
  toAttackTopology,
  topologySignature,
} from '../redTeamIntegration';

/** Live-canvas-shaped fixtures: nodes carry data.resourceId, edges carry data. */
function node(id: string, resourceId: string) {
  return { id, position: { x: 0, y: 0 }, data: { resourceId, label: id, overrides: {} } };
}
function edge(source: string, target: string) {
  return { id: `e_${source}_${target}`, source, target, data: { label: 'traffic' } };
}
function chain(ids: readonly string[]) {
  return ids.slice(1).map((id, index) => edge(ids[index], id));
}

/** Legacy ids prove the canonical bridge is used, not a second alias table. */
const customNodes = [
  node('edge', 'cdn'),
  node('waf', 'waf'),
  node('gw', 'api-gateway'),
  node('auth', 'auth-service'),
  node('app', 'compute'),
  node('db', 'database'),
];
const customEdges = chain(['edge', 'waf', 'gw', 'auth', 'app', 'db']);
const customTopology = toAttackTopology(customNodes, customEdges);

const noWafNodes = customNodes.filter((entry) => entry.id !== 'waf');
const noWafEdges = chain(['edge', 'gw', 'auth', 'app', 'db']);
const noWafTopology = toAttackTopology(noWafNodes, noWafEdges);

describe('custom topology red-team run', () => {
  it('maps live canvas nodes/edges deterministically through canonical threat ids', () => {
    expect(customTopology.nodes.map((entry) => entry.resourceId)).toEqual([
      'cdn_edge',
      'web_application_firewall',
      'api_gateway',
      'identity_provider',
      'rest_service',
      'postgres_db',
    ]);
    expect(customTopology.edges).toHaveLength(5);
    expect(topologySignature(customTopology)).toBe(topologySignature(toAttackTopology(customNodes, customEdges)));
    expect(canvasShieldIds(customTopology)).toContain('web_application_firewall');
    expect(canvasShieldIds(customTopology)).toContain('api_gateway');

    // Region-like nodes with no primitive binding and dangling edges are skipped.
    const filtered = toAttackTopology(
      [node('region', ''), ...customNodes],
      [...customEdges, edge('ghost', 'edge')],
    );
    expect(filtered.nodes).toHaveLength(customNodes.length);
    expect(filtered.edges).toHaveLength(customEdges.length);
  });

  it('runs all seven profiles against the custom topology on demand', () => {
    const results = ATTACK_PROFILE_IDS.map((id) => runAttackProfile(id, customTopology, []));
    expect(results).toHaveLength(7);
    expect(results.map((result) => result.profileId)).toEqual([...ATTACK_PROFILE_IDS]);
    for (const result of results) {
      expect(result.layers).toHaveLength(7);
      expect(result.trace.length).toBeGreaterThan(0);
    }
    const sql = results.find((result) => result.profileId === 'sql-injection');
    expect(sql?.overall).toBe('compromised');
    expect(isAttackBlockedAfterMitigation(sql as AttackSimulationResult)).toBe(false);
    expect(
      ATTACK_PROFILE_IDS.map((id) => runAttackProfile(id, customTopology, [])),
    ).toEqual(results);
  });
});

describe('off-path shields are not credited', () => {
  it('rejects a WAF bound to the canvas but off the traversal', () => {
    const offPathTopology = toAttackTopology(
      [...noWafNodes, node('side_waf', 'web_application_firewall')],
      [...noWafEdges, edge('app', 'side_waf')],
    );
    expect(enabledShieldIds(offPathTopology, [])).toContain('web_application_firewall');
    // Isolate the off-path primitive: other canvas controls would block first.
    const result = runAttackProfile('sql-injection', offPathTopology, ['web_application_firewall']);
    expect(result.overall).toBe('compromised');
    expect(result.blockedAt).toBeNull();
    expect(
      shieldReadiness('sql-injection', offPathTopology, result, []).find(
        (entry) => entry.id === 'web_application_firewall',
      )?.status,
    ).toBe('off-path');
  });

  it('does not credit a primitive placed after the attacked hop', () => {
    const lateTopology = toAttackTopology(
      [node('edge', 'cloudflare_tunnel'), node('app', 'rest_service'), node('waf', 'web_application_firewall'), node('db', 'postgres_db')],
      chain(['edge', 'app', 'waf', 'db']),
    );
    const result = runAttackProfile('sql-injection', lateTopology, enabledShieldIds(lateTopology, []));
    expect(result.overall).toBe('compromised');
    expect(result.blockedAt).toBeNull();
  });
});

describe('post-mitigation neutralization on the live shape', () => {
  it('finds, installs, and verifies a control for a custom sql-injection path', () => {
    const before = runAttackProfile('sql-injection', noWafTopology, []);
    expect(before.overall).toBe('compromised');

    const plan = planMitigation('sql-injection', noWafTopology, before, { enabledShields: [] });
    expect(plan).not.toBeNull();
    expect(plan?.verified).toBe(true);
    expect(plan?.patch.addNodes).toHaveLength(1);
    expect(plan?.shieldIds[0]).toBe('web_application_firewall');

    const installed = plan!.projectedTopology;
    // Re-map the projected topology exactly as the live hook does after addNode.
    const liveShape = toAttackTopology(
      installed.nodes.map((entry) => node(entry.id, entry.resourceId)),
      installed.edges.map((entry) => edge(entry.source, entry.target)),
    );
    const after = runAttackProfile('sql-injection', liveShape, enabledShieldIds(liveShape, []));
    expect(isAttackBlockedAfterMitigation(after)).toBe(true);
    expect(['dns-edge', 'waf-perimeter']).toContain(after.blockedAt);
    expect(after.blastRadius).toEqual([]);
    // Isolating the installed WAF proves the newly wired hop itself is credited.
    const wafOnly = runAttackProfile('sql-injection', liveShape, ['web_application_firewall']);
    expect(wafOnly.blockedAt).toBe('waf-perimeter');
  });

  it('handles an ingress-layer (DDoS) attack without fabricating a pass', () => {
    const topology = toAttackTopology(
      [
        node('edge', 'cloudflare_tunnel'),
        node('waf', 'web_application_firewall'),
        node('gw', 'api_gateway'),
        node('auth', 'identity_provider'),
        node('app', 'rest_service'),
        node('db', 'postgres_db'),
      ],
      chain(['edge', 'waf', 'gw', 'auth', 'app', 'db']),
    );
    const before = runAttackProfile('ddos', topology, enabledShieldIds(topology, []));
    expect(before.overall).toBe('compromised');
    const plan = planMitigation('ddos', topology, before, {
      enabledShields: enabledShieldIds(topology, []),
    });
    expect(plan?.verified).toBe(true);
    expect(plan?.shieldIds).toContain('cdn_edge');
    const after = runAttackProfile('ddos', plan!.projectedTopology, plan!.projectedShields);
    expect(isAttackBlockedAfterMitigation(after)).toBe(true);
    expect(after.blockedAt).toBe('dns-edge');
  });
});

describe('unprotected edge reporting', () => {
  it('names the traversed hops from the live topology', () => {
    const result = runAttackProfile('sql-injection', customTopology, []);
    expect(attackPathFromResult(result).length).toBeGreaterThan(1);
    const hops = findUnprotectedEdges(customTopology, result);
    expect(hops.length).toBeGreaterThan(0);
    expect(hops[0]).toMatchObject({
      id: 'e_edge_waf',
      source: 'edge',
      target: 'waf',
      fromLabel: 'cdn_edge (edge)',
      toLabel: 'web_application_firewall (waf)',
    });

    const shielded = runAttackProfile('sql-injection', customTopology, ['web_application_firewall']);
    const afterHops = findUnprotectedEdges(customTopology, shielded);
    expect(afterHops.length).toBeLessThan(hops.length);
  });
});

describe('explicit-action boundary', () => {
  const hook = readFileSync(resolve(process.cwd(), 'src/components/canvas/useCanvasRedTeam.ts'), 'utf8');
  const panel = readFileSync(resolve(process.cwd(), 'src/components/canvas/RedTeamPanel.tsx'), 'utf8');
  const shell = readFileSync(
    resolve(process.cwd(), 'src/components/workspace/CleanWorkspaceShell.tsx'),
    'utf8',
  );

  function body(source: string, name: string): string {
    const start = source.indexOf(`const ${name} = useCallback(`);
    expect(start).toBeGreaterThanOrEqual(0);
    const end = source.indexOf('\n  }, [', start);
    expect(end).toBeGreaterThan(start);
    return source.slice(start, end);
  }

  it('never mutates the canvas while analysing or running profiles', () => {
    const before = JSON.stringify({ nodes: noWafNodes, edges: noWafEdges });
    toAttackTopology(noWafNodes, noWafEdges);
    const result = runAttackProfile('sql-injection', noWafTopology, []);
    planMitigation('sql-injection', noWafTopology, result, {});
    expect(JSON.stringify({ nodes: noWafNodes, edges: noWafEdges })).toBe(before);

    expect(body(hook, 'runAll')).not.toMatch(/addNode|addEdge|removeEdge|replaceTopology|setInterval/);
    expect(hook).not.toContain('useEffect');
    expect(hook.match(/store\.addNode\(/g)).toHaveLength(1);
    const apply = body(hook, 'applyDefenses');
    expect(apply).toContain('store.addNode(');
    expect(apply).toContain('store.addEdge(');
    expect(apply).toContain('runAttackProfile(');
    expect(apply).toContain('isAttackBlockedAfterMitigation(');
    expect(apply).toContain('snapshot()');
    expect(panel).not.toMatch(/addNode|removeEdge|replaceTopology|setInterval/);
  });

  it('wires the panel entry point without changing share and transport semantics', () => {
    expect(shell).toContain('panel === "redteam" && <RedTeamPanel open');
    expect(shell).toContain('...CANVAS_PANELS.map((panel) => panel.id)');
    expect(shell).toContain('id: "redteam", label: "Canvas Red Team"');
    expect(shell).toContain('encodeSceneShare(workspaceSceneState())');
    const start = shell.indexOf('const toggleTransport = () => {');
    expect(start).toBeGreaterThanOrEqual(0);
    const transport = shell.slice(start, shell.indexOf('const running = useSimStore(', start));
    expect(transport).toContain('pauseSimulation()');
    expect(transport).toContain('resumeSimulation()');
    expect(transport).not.toContain('stopSimulation()');
  });
});
