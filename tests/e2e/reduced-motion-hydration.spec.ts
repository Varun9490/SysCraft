import { test, expect } from './fixtures';

/**
 * The shared auto fixture watches the default `page` only. Reduced-motion
 * scenarios create their own context/page, so this spec attaches its own
 * runtime listeners and asserts on that page explicitly.
 *
 * Regression guard: src/components/landing/LessonAnatomy.tsx:340 selects the
 * visual-register caption text from framer-motion's `useReducedMotion()` during
 * the first render. That value is false/null during SSR but true on a client
 * with prefers-reduced-motion: reduce, producing React #418 (text mismatch).
 */
test.describe('reduced-motion hydration', () => {
  test('homepage hydrates without a text mismatch when reduced motion is requested', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(`console.error: ${message.text()}`);
    });
    try {
      await page.goto('/');
      await page.locator('[data-hero-canvas-state="ready"]').waitFor({ state: 'visible', timeout: 20000 });
      await page.waitForTimeout(1000);
      expect(errors, `reduced-motion runtime errors: ${errors.join(' | ')}`).toEqual([]);

      // The static caption is still present and readable.
      await expect(page.getByText(/Static sequence —/)).toBeVisible();
    } finally {
      await context.close();
    }
  });
});
