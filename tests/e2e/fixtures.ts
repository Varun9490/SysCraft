import { test as base, expect } from 'playwright/test';
import type { ConsoleMessage, Page } from 'playwright/test';

export interface CapturedRuntimeErrors {
  consoleErrors: string[];
  hydrationWarnings: string[];
  pageErrors: string[];
  unhandledRejections: string[];
}

const HYDRATION_PATTERNS: readonly RegExp[] = [
  /hydration/i,
  /did not match/i,
  /server rendered html/i,
  /text content does not match/i,
  /minified react error #418/i,
  /minified react error #423/i,
  /minified react error #425/i,
];

function isHydrationWarning(text: string): boolean {
  return HYDRATION_PATTERNS.some((pattern) => pattern.test(text));
}

function describeConsole(message: ConsoleMessage): string {
  const location = message.location();
  return `${message.text()} @ ${location.url || '<unknown>'}:${location.lineNumber ?? 0}`;
}

/**
 * Every phase spec imports `test`/`expect` from here. The auto fixture attaches
 * runtime listeners *before* navigation and the afterEach assertion turns any
 * console error, hydration warning, page error, or unhandled rejection into a
 * hard failure. Tests that legitimately exercise a broken runtime may opt out
 * with `@runtime-errors-expected`, but none of the Phase 1 certification tests
 * do so.
 */
export const test = base.extend<{ captured: CapturedRuntimeErrors }>({
  captured: [
    async ({ page }, use) => {
      const captured: CapturedRuntimeErrors = {
        consoleErrors: [],
        hydrationWarnings: [],
        pageErrors: [],
        unhandledRejections: [],
      };

      await page.exposeBinding('__syscraftQaUnhandledRejection', (_source, reason: unknown) => {
        captured.unhandledRejections.push(String(reason));
      });
      await page.addInitScript(() => {
        window.addEventListener('unhandledrejection', (event) => {
          const binding = (window as unknown as Record<string, unknown>)[
            '__syscraftQaUnhandledRejection'
          ];
          if (typeof binding === 'function') binding(String(event.reason));
        });
      });

      page.on('console', (message) => {
        const text = message.text();
        if (message.type() === 'error') captured.consoleErrors.push(describeConsole(message));
        if (isHydrationWarning(text)) captured.hydrationWarnings.push(describeConsole(message));
      });
      page.on('pageerror', (error) => captured.pageErrors.push(error.message));

      await use(captured);
    },
    { auto: true },
  ],
});

test.afterEach(async ({ captured }, testInfo) => {
  if (testInfo.tags.includes('@runtime-errors-expected')) return;
  const problems = [
    ...captured.consoleErrors.map((entry) => `console.error: ${entry}`),
    ...captured.hydrationWarnings.map((entry) => `hydration: ${entry}`),
    ...captured.pageErrors.map((entry) => `pageerror: ${entry}`),
    ...captured.unhandledRejections.map((entry) => `unhandledrejection: ${entry}`),
  ];
  expect(
    problems,
    'Runtime must be free of console errors, hydration warnings, page errors, and unhandled rejections',
  ).toEqual([]);
});

export { expect };
export type { Page };
