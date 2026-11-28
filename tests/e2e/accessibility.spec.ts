import { test, expect } from './fixtures';
import { horizontalOverflow, waitForHero } from './utils';

const MAJOR_ROUTES = [
  '/',
  '/paths',
  '/labs',
  '/canvas',
  '/security',
  '/blogs',
  '/map',
  '/tools',
  '/quiz',
  '/settings',
  '/pricing',
] as const;

test.describe('accessibility and runtime', () => {
  test('skip link moves focus to the main content target', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Tab');
    const skip = page.locator('a[href="#main-content"]');
    await expect(skip).toBeFocused();
    await expect(skip).toHaveText('Skip to main content');
    await page.keyboard.press('Enter');
    await expect(page.locator('#main-content')).toBeFocused();
  });

  test('key controls have accessible names and keyboard focus is visible', async ({ page }) => {
    await page.goto('/');
    await waitForHero(page);
    await expect(page.getByRole('link', { name: 'SysCraft home' })).toHaveAccessibleName('SysCraft home');
    await expect(page.getByRole('link', { name: 'Skip to main content' })).toHaveAccessibleName('Skip to main content');
    await expect(page.locator('[data-utility-launcher]')).toHaveAccessibleName(/platform utilities/i);
    for (const name of ['Spike traffic 3×', 'Kill an API node', 'Simulate attack', 'Inspect', 'Apply Fix', 'Stabilize', 'Reset']) {
      await expect(page.getByRole('button', { name })).toHaveAccessibleName(name);
    }
    await expect(page.getByRole('tablist')).toHaveAccessibleName('Cache Stampede in four registers');

    await page.keyboard.press('Tab');
    const outline = await page.locator('a[href="#main-content"]').evaluate(
      (node) => getComputedStyle(node).outlineStyle,
    );
    expect(outline, 'keyboard focus must paint a visible outline').not.toBe('none');
  });

  test('no horizontal overflow on any major route at this viewport', async ({ page }) => {
    const failures: string[] = [];
    for (const route of MAJOR_ROUTES) {
      await page.goto(route);
      const { scrollWidth, innerWidth } = await horizontalOverflow(page);
      if (scrollWidth > innerWidth + 1) {
        failures.push(`${route}: scrollWidth=${scrollWidth} innerWidth=${innerWidth}`);
      }
    }
    expect(failures, failures.join('\n')).toEqual([]);
  });

  test('reduced motion disables continuous decorative motion', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    try {
      await page.goto('/');
      await waitForHero(page);
      await expect(page.locator('[data-hero-canvas-state="ready"] svg path.animate-dash')).toHaveCount(0);
      await expect(page.locator('canvas')).toHaveCount(0);
      const pulses = await page.evaluate(() =>
        Array.from(document.querySelectorAll('.animate-pulse')).map(
          (node) => getComputedStyle(node).animationName,
        ),
      );
      expect(pulses.every((name) => name === 'none' || name === ''), JSON.stringify(pulses)).toBe(true);
    } finally {
      await context.close();
    }
  });

  test('major routes render without runtime errors', async ({ page, captured }) => {
    for (const route of MAJOR_ROUTES) {
      const response = await page.goto(route);
      expect(response?.status(), `${route} status`).toBe(200);
      await expect(page.locator('body')).not.toBeEmpty();
      const text = await page.locator('body').innerText();
      expect(text.length, `${route} rendered content`).toBeGreaterThan(80);
    }
    expect(captured.consoleErrors).toEqual([]);
    expect(captured.hydrationWarnings).toEqual([]);
    expect(captured.pageErrors).toEqual([]);
    expect(captured.unhandledRejections).toEqual([]);
  });
});
