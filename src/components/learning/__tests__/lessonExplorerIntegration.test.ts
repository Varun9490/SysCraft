import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TRACKS } from '@/content/platform/registry';
import {
  getExplorerSlot,
  getExplorerSlotsForLesson,
  LESSON_EXPLORER_SLOTS,
  type LessonExplorerKind,
} from '@/components/learning/lessonExplorerSlots';

const lessons = TRACKS.flatMap((track) => track.lessons);
const lessonById = new Map(lessons.map((lesson) => [lesson.id, lesson]));

function source(path: string): string {
  return readFileSync(join(process.cwd(), path), 'utf8');
}

describe('lesson explorer slot map', () => {
  it('points every slot at a real lesson and a real step', () => {
    expect(LESSON_EXPLORER_SLOTS.length).toBeGreaterThan(0);
    for (const slot of LESSON_EXPLORER_SLOTS) {
      const lesson = lessonById.get(slot.lessonId);
      expect(lesson, `${slot.lessonId} exists`).toBeDefined();
      expect(slot.stepIndex, `${slot.lessonId} step index`).toBeGreaterThanOrEqual(0);
      expect(slot.stepIndex, `${slot.lessonId} step index`).toBeLessThan(lesson!.steps.length);
      expect(slot.label.trim().length).toBeGreaterThan(0);
      expect(slot.rationale.trim().length).toBeGreaterThan(0);
      expect(getExplorerSlot(slot.lessonId, slot.stepIndex)).toBe(slot);
    }
  });

  it('never double-books a step and resolves per-lesson lookups', () => {
    const keys = LESSON_EXPLORER_SLOTS.map((slot) => `${slot.lessonId}#${slot.stepIndex}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const slot of LESSON_EXPLORER_SLOTS) {
      expect(getExplorerSlotsForLesson(slot.lessonId)).toContain(slot);
    }
    expect(getExplorerSlot('missing-lesson', 0)).toBeUndefined();
  });

  it('covers fan-out, caching, queuing, consensus, serving, and scale lessons', () => {
    const byKind = (kind: LessonExplorerKind): string[] =>
      LESSON_EXPLORER_SLOTS.filter((slot) => slot.kind === kind).map((slot) => slot.lessonId);

    expect(byKind('fanout-concept')).toEqual(expect.arrayContaining([
      'news-feed', 'chat-system', 'lld-pubsub', 'realtime', 'raft-consensus', 'replication-consistency',
    ]));
    expect(byKind('fanout-compare')).toEqual(expect.arrayContaining([
      'news-feed', 'caching-eviction', 'video-streaming', 'queues-jobs', 'prefill-decode-batching',
    ]));
    expect(byKind('scale')).toEqual(expect.arrayContaining([
      'single-server', 'scaling-databases', 'url-shortener', 'video-streaming',
      'news-feed', 'search-engine', 'metrics-alerting', 'transformer-bottlenecks',
      'prefill-decode-batching', 'latency-cost-budgets',
    ]));
  });
});

describe('explorer loading contract', () => {
  it('loads all explorers through client-only dynamic imports', () => {
    const loader = source('src/components/learning/LessonExplorerSlot.tsx');
    expect(loader.startsWith("'use client';")).toBe(true);

    for (const moduleName of ['ConceptFanout', 'FanoutCompare', 'ScaleScrubber']) {
      expect(loader, `${moduleName} dynamic import`).toContain(
        `import('./${moduleName}').then((module) => module.${moduleName})`,
      );
      const anchor = `import('./${moduleName}')`;
      const start = loader.indexOf(anchor);
      expect(start, `${moduleName} import anchor`).toBeGreaterThan(-1);
      expect(loader.slice(start, start + 240), `${moduleName} is client-only`).toContain('ssr: false');
      expect(loader, `${moduleName} is not a static import`).not.toMatch(
        new RegExp(`import\\s*\\{[^}]*\\b${moduleName}\\b[^}]*\\}\\s*from`),
      );
    }
  });

  it('keeps the mastery dial, scroll anchor, and mode switch intact', () => {
    const player = source('src/components/platform/player/LessonPlayer.tsx');
    expect(player.startsWith("'use client';")).toBe(true);
    expect(player).toContain('<MasteryDepthDial');
    expect(player).toContain('useMasteryScrollAnchor(depth)');
    expect(player).toContain('<ModeSwitch');
    expect(player).toContain('<StepDepthPanel');
    expect(player).toContain('<LessonStepExplorer');
  });
});
