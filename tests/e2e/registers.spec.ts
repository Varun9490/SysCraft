import { test, expect } from './fixtures';
import { waitForHero } from './utils';

const BEATS = ['Warm cache', 'TTL expiry', 'Misses queue', 'Shared refill'] as const;
const THREE_BEAT = [0, 1, 2, 2] as const;

const HEADINGS: Record<string, string> = {
  story: 'The lunch rush finds one cold key.',
  engineer: 'Coalesce the refresh, not the readers.',
  visual: 'Many misses. One origin fetch.',
  security: 'A cold key can become an exhaustion primitive.',
};

async function sharedPhase(page: import('playwright/test').Page): Promise<string> {
  const text = await page.getByText(/live phase · /i).innerText();
  const value = text.replace(/^.*live phase · /i, '').trim().toLowerCase();
  const beat = BEATS.find((candidate) => candidate.toLowerCase() === value);
  if (!beat) throw new Error(`Unexpected shared phase text: ${text}`);
  return beat;
}

test.describe('four-register concept preview', () => {
  test('Story, Engineer, Visual and Security show distinct content with keyboard tabs', async ({ page }) => {
    await page.goto('/');
    await waitForHero(page);
    const tablist = page.getByRole('tablist', { name: 'Cache Stampede in four registers' });
    await tablist.scrollIntoViewIfNeeded();
    const tabs = tablist.getByRole('tab');
    await expect(tabs).toHaveCount(4);
    for (const name of ['Story', 'Engineer', 'Visual', 'Security']) {
      await expect(tabs.filter({ hasText: name })).toHaveCount(1);
    }

    await tabs.first().focus();
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowRight');
    await expect(tabs.nth(1)).toBeFocused();
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('End');
    await expect(tabs.nth(3)).toBeFocused();
    await expect(tabs.nth(3)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Home');
    await expect(tabs.nth(0)).toBeFocused();

    const texts: string[] = [];
    for (const register of Object.keys(HEADINGS)) {
      await tabs.filter({ hasText: register[0].toUpperCase() + register.slice(1) }).click();
      const panel = page.locator(`[data-register="${register}"]`);
      await expect(panel).toHaveAttribute('aria-hidden', 'false');
      await expect(panel).toContainText(HEADINGS[register]);
      texts.push((await panel.innerText()).trim());
    }
    expect(new Set(texts).size).toBe(4);
    await expect(page.locator('#anatomy-panel')).toHaveAttribute(
      'aria-labelledby',
      'anatomy-tab-3',
    );
  });

  test('all registers share one phase clock, including after tab switches', async ({ page }) => {
    await page.goto('/');
    await waitForHero(page);
    await page.getByRole('tablist').scrollIntoViewIfNeeded();

    await page.getByRole('tab', { name: /Visual/ }).click();
    const before = await sharedPhase(page);
    expect(BEATS).toContain(before as (typeof BEATS)[number]);
    const diagramLabel = await page
      .locator('[data-register="visual"] svg[role="img"]')
      .getAttribute('aria-label');
    expect(diagramLabel).toContain(`Cache stampede diagram, ${before}:`);
    const activeBeat = await page
      .locator('[data-register="visual"] [data-beat="active"]')
      .first()
      .innerText();
    expect(activeBeat.toLowerCase()).toContain(before.toLowerCase());

    // Switching back must not restart the visual timeline: the caption, the
    // shared header and the story beat all still describe the same phase.
    await page.getByRole('tab', { name: /Story/ }).click();
    const after = await sharedPhase(page);
    expect(after).toBe(before);
    const expectedStoryBeat = THREE_BEAT[BEATS.indexOf(before as (typeof BEATS)[number])];
    const storyActiveIndex = await page.evaluate(() => {
      const nodes = Array.from(
        document.querySelectorAll('[data-register="story"] [data-beat="active"]'),
      );
      const all = Array.from(document.querySelectorAll('[data-register="story"] ol > li'));
      return all.findIndex((node) => nodes.includes(node));
    });
    expect(storyActiveIndex).toBe(expectedStoryBeat);
  });

  test('reduced motion renders a readable static register', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    try {
      await page.goto('/');
      await waitForHero(page);
      await expect(page.getByText(/live phase · Warm cache/i)).toBeVisible();
      await page.getByRole('tab', { name: /Visual/ }).click();
      const panel = page.locator('[data-register="visual"]');
      await expect(panel).toContainText('Static sequence —');
      await expect(panel).toBeVisible();
      await expect
        .poll(() => panel.evaluate((node) => Number(getComputedStyle(node).opacity)))
        .toBe(1);
      const animation = await panel.evaluate((node) => getComputedStyle(node).animationName);
      expect(animation).toBe('none');
    } finally {
      await context.close();
    }
  });
});
