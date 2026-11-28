'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  loadLearnerState,
  setMasteryDepth,
  subscribeToLearnerStorage,
} from '@/learning/platform/storage';
import { getMasteryDepth, isMasteryDepth, type MasteryDepth } from '@/learning/platform/types';

/**
 * Depth is a preference, not progress: it travels in LearnerPrefs through the
 * same bounded commit path as every other learner field. This hook keeps the
 * UI reactive without needing a new store action, and adopts cross-tab writes.
 */
let pendingScrollY: number | null = null;

function readPersistedDepth(): MasteryDepth {
  try {
    return getMasteryDepth(loadLearnerState().prefs);
  } catch {
    return getMasteryDepth(null);
  }
}

export function useMasteryDepth(): {
  depth: MasteryDepth;
  setDepth: (next: MasteryDepth) => void;
} {
  const [depth, setDepthState] = useState<MasteryDepth>(getMasteryDepth(null));

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate the persisted preference once on mount.
    setDepthState(readPersistedDepth());
    return subscribeToLearnerStorage(() => setDepthState(readPersistedDepth()));
  }, []);

  const setDepth = useCallback((next: MasteryDepth) => {
    if (!isMasteryDepth(next)) return;
    if (typeof window !== 'undefined') pendingScrollY = window.scrollY;
    setDepthState(next);
    setMasteryDepth(next);
  }, []);

  return { depth, setDepth };
}

/**
 * Depth changes swap prose inside long scrolling pages. Capture the scroll
 * offset in the setter and restore it after the new tier commits, so moving
 * the dial never teleports the reader back to the top of an article.
 */
export function useMasteryScrollAnchor(depth: MasteryDepth): void {
  useEffect(() => {
    const target = pendingScrollY;
    pendingScrollY = null;
    if (target === null || typeof window === 'undefined') return;
    if (Math.abs(window.scrollY - target) > 1) window.scrollTo(0, target);
  }, [depth]);
}
