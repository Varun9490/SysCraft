import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from './fixtures';

const TRACK_SLUGS = [
  'foundations',
  'distributed',
  'case-studies',
  'ai-engineering',
  'llm-inference',
  'ml-math',
  'backend-cloud',
] as const;

interface LegacyLearnerState {
  version: number;
  completedLessons: string[];
  readBlogs: string[];
  visitedTopics: string[];
  mastery: Record<string, unknown>;
  quizHistory: unknown[];
  notes: Record<string, string>;
  bookmarks: string[];
  resume: null;
  prefs: {
    mode: string;
    theme: string;
    ambient: boolean;
    cursor: boolean;
    breakMinutes: number;
  };
}

test.describe('persistence and catalogue regression', () => {
  test('legacy learner state is migrated and remains readable', async ({ page }) => {
    const legacy: LegacyLearnerState = {
      version: 1,
      completedLessons: ['networking-protocols'],
      readBlogs: [],
      visitedTopics: [],
      mastery: {},
      quizHistory: [],
      notes: {},
      bookmarks: [],
      resume: null,
      prefs: {
        mode: 'both',
        theme: 'dark',
        ambient: false,
        cursor: false,
        breakMinutes: 25,
      },
    };
    await page.addInitScript((seed) => {
      try {
        window.localStorage.setItem('syscanvas.learner.v1', JSON.stringify(seed));
        window.localStorage.setItem('syscraft.completedLessons.v1', JSON.stringify(['single-server']));
      } catch {
        /* storage unavailable */
      }
    }, legacy);

    await page.goto('/');
    await page.getByRole('heading', { level: 1 }).first().waitFor();

    const read = async () => {
      return page.evaluate(() => {
        const current = window.localStorage.getItem('syscraft.learner.v1');
        return {
          current,
          legacyStillPresent: window.localStorage.getItem('syscanvas.learner.v1') !== null,
        };
      });
    };

    await expect
      .poll(async () => (await read()).current, { timeout: 15_000 })
      .not.toBeNull();
    let stored = await read();
    expect(stored.current, 'migrated learner state must be written').not.toBeNull();
    const parsed = JSON.parse(stored.current!) as LegacyLearnerState;
    expect(parsed.version).toBe(1);
    expect(parsed.completedLessons).toContain('networking-protocols');
    expect(parsed.completedLessons).toContain('single-server');
    expect(parsed.prefs.ambient).toBe(false);
    expect(stored.legacyStillPresent, 'legacy data must never be deleted').toBe(true);

    await page.reload();
    stored = await read();
    const reparsed = JSON.parse(stored.current!) as LegacyLearnerState;
    expect(reparsed.completedLessons).toContain('networking-protocols');
    expect(reparsed.completedLessons).toContain('single-server');
  });

  test('runtime surfaces report 7 tracks, 53 lessons, 16 labs and 48 primitives', async ({ page }) => {
    await page.goto('/');
    const footer = page.locator('footer');
    for (const count of ['7 paths', '53 lessons', '16 labs', '48 primitives']) {
      await expect(footer, `footer must expose "${count}"`).toContainText(count);
    }

    await page.goto('/paths');
    for (const slug of TRACK_SLUGS) {
      await expect(page.locator(`main a[href="/paths/${slug}"]`).first()).toBeVisible();
    }
    const trackLinks = await page.locator('main a').evaluateAll(
      (nodes, slugs: readonly string[]) =>
        nodes.filter((node) => slugs.includes(node.getAttribute('href')?.replace('/paths/', '') ?? '')).length,
      TRACK_SLUGS,
    );
    expect(trackLinks).toBe(7);

    await page.goto('/labs');
    await expect(page.getByRole('heading', { level: 1, name: /Design real systems/ })).toBeVisible();
    await expect(page.locator('a[href^="/labs/"]')).toHaveCount(16);

    await page.goto('/wiki/primitives');
    await expect(page.getByText('All · 48')).toBeVisible();
  });

  test('homepage initial JS does not carry the full curriculum registry', async () => {
    const root = process.cwd();
    const html = readFileSync(join(root, 'out', 'index.html'), 'utf8');
    const sources = Array.from(html.matchAll(/<script[^>]+src="([^"]+)"/g)).map((match) => match[1]);
    expect(sources.length).toBeGreaterThan(0);
    let total = 0;
    for (const source of sources) {
      const file = join(root, 'out', source.replace(/^\//, ''));
      total += statSync(file).size;
    }
    // Documented pre-Phase-1 baseline (contentSummary.ts): 1,563,225 bytes.
    expect(total, `homepage initial JS = ${total} bytes`).toBeLessThan(1_563_225);
    expect(readdirSync(join(root, 'out')).length).toBeGreaterThan(10);
  });
});
