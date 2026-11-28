import { test, expect } from './fixtures';
import { installClsObserver, readCls } from './utils';

const OPPOSITE_MODE_MARKERS = [
  'Exit war room',
  'Incident arena',
  'URL Shortener (Bitly)',
  'Design real systems',
  'Start designing',
];

test.describe('labs and War Room modes', () => {
  test('static fallback contains no opposite-mode content with JavaScript disabled', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      javaScriptEnabled: false,
    });
    const page = await context.newPage();
    try {
      for (const path of ['/labs', '/labs?mode=war-room']) {
        await page.goto(path);
        const html = await page.content();
        expect(html, `${path} must render the neutral loading boundary`).toContain('aria-busy="true"');
        for (const marker of OPPOSITE_MODE_MARKERS) {
          expect(html, `${path} must not contain opposite-mode marker "${marker}"`).not.toContain(marker);
        }
      }
    } finally {
      await context.close();
    }
  });

  test('direct ?mode=war-room loads the real workspace and Exit returns to the catalogue', async ({ page }) => {
    await page.goto('/labs?mode=war-room');
    const arena = page.getByRole('dialog', { name: 'Incident arena' });
    await expect(arena).toBeVisible({ timeout: 40_000 });
    await expect(page.locator('[data-canvas-shell]')).toHaveCount(1, { timeout: 40_000 });

    const exit = page.getByRole('link', { name: 'Exit war room' });
    await expect(exit).toBeVisible();
    await exit.click();
    await expect(page).toHaveURL(/\/labs$/);
    await expect(page.getByRole('heading', { level: 1, name: /Design real systems/ })).toBeVisible({
      timeout: 20_000,
    });
  });

  test('fallback-to-catalogue swap produces no layout shift', async ({ page }) => {
    await installClsObserver(page);
    await page.goto('/labs');
    await expect(page.getByRole('heading', { level: 1, name: /Design real systems/ })).toBeVisible({
      timeout: 20_000,
    });
    await page.waitForTimeout(500);
    const cls = await readCls(page);
    const detail = `CLS total=${cls.total} entries=${JSON.stringify(cls.entries)}`;
    expect(cls.total, detail).toBeLessThan(0.1);
  });
});
