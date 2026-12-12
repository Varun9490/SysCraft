import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/store/db', () => ({
  loadFsrsCards: async () => [],
  loadLabProgress: async () => [],
  putFsrsCards: async () => true,
  putLabProgress: async () => true,
}));

import {
  ATTACK_PROFILE_IDS,
  isAttackBlockedAfterMitigation,
  runAttackProfile,
} from '@/engine/securitySimulation';
import { breachedSecurityLayerTriggers } from '@/engine/sm2Scheduler';
import { useLearningStore } from '@/store/useLearningStore';
import { enabledShieldIds, toAttackTopology } from '../redTeamIntegration';

function node(id: string, resourceId: string) {
  return { id, position: { x: 0, y: 0 }, data: { resourceId } };
}

function chain(ids: readonly string[]) {
  return ids.slice(1).map((id, index) => ({
    id: `e_${ids[index]}_${id}`,
    source: ids[index],
    target: id,
  }));
}

/** Every layer has an on-path control, so all seven traversals are interrupted. */
const defended = toAttackTopology(
  [
    node('n0', 'cdn_edge'),
    node('n1', 'web_application_firewall'),
    node('n2', 'api_gateway'),
    node('n3', 'identity_provider'),
    node('n4', 'container_registry'),
    node('n5', 'message_queue'),
    node('n6', 'secrets_manager'),
  ],
  chain(['n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6']),
);

/** No credited control sits before the attacked hop. */
const exposed = toAttackTopology(
  [node('edge', 'cloudflare_tunnel'), node('app', 'rest_service'), node('db', 'postgres_db')],
  chain(['edge', 'app', 'db']),
);

const NOW = new Date(Date.UTC(2026, 0, 15));

beforeEach(() => {
  useLearningStore.setState({
    hydrated: false,
    cards: {},
    cardModule: {},
    reviewLog: [],
    labProgress: {},
    unlockedSkills: ['foundations'],
    sm2Cards: {},
  });
});

describe('attack results that reach SM-2', () => {
  it('a fully blocked topology produces no SM-2 breach triggers', () => {
    const results = ATTACK_PROFILE_IDS.map((id) =>
      runAttackProfile(id, defended, enabledShieldIds(defended, [])),
    );
    expect(results).toHaveLength(7);
    expect(results.every(isAttackBlockedAfterMitigation)).toBe(true);

    expect(breachedSecurityLayerTriggers(results)).toEqual([]);
    useLearningStore.getState().recordSecurityBreaches(results, NOW);
    expect(useLearningStore.getState().sm2Cards).toEqual({});
    expect(useLearningStore.getState().dueSm2Cards(NOW)).toEqual([]);
  });

  it('a compromised layer resurfaces as an immediately due SM-2 card', () => {
    const result = runAttackProfile('sql-injection', exposed, enabledShieldIds(exposed, []));
    expect(result.overall).toBe('compromised');
    expect(result.layers.some((layer) => layer.status === 'compromised')).toBe(true);

    const triggers = breachedSecurityLayerTriggers([result]);
    expect(triggers.length).toBeGreaterThan(0);
    expect(triggers.every((entry) => entry.source === 'security-layer')).toBe(true);

    useLearningStore.getState().recordSecurityBreaches([result], NOW);
    const cards = useLearningStore.getState().sm2Cards;
    const cardIds = Object.keys(cards);
    expect(cardIds.length).toBeGreaterThan(0);
    expect(cardIds.every((id) => id.startsWith('sm2:security-layer:'))).toBe(true);
    expect(useLearningStore.getState().dueSm2Cards(NOW).map((card) => card.cardId)).toEqual(
      expect.arrayContaining(cardIds),
    );
  });
});
