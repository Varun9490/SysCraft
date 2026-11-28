import { test, expect } from './fixtures';
import type { Page, TestInfo } from 'playwright/test';

function isMobile(testInfo: TestInfo): boolean {
  return testInfo.project.name.startsWith('Mobile');
}

async function openPalette(page: Page): Promise<void> {
  await page.keyboard.press('ControlOrMeta+k');
  await expect(page.locator('[cmdk-dialog]')).toHaveCount(1);
  await expect(page.locator('[cmdk-input]')).toBeFocused();
}

test.describe('shell navigation', () => {
  test('exactly five primary anchors on non-mobile viewports', async ({ page }, testInfo) => {
    test.skip(isMobile(testInfo), 'desktop primary bar is hidden below lg');
    await page.goto('/');
    const nav = page.getByRole('navigation', { name: 'Primary' });
    await expect(nav).toBeVisible();
    const labels = await nav.locator(':scope > *').allInnerTexts();
    expect(labels.map((label) => label.trim())).toEqual([
      'Paths',
      'Labs',
      'Canvas',
      'Security',
      'Explore',
    ]);
  });

  test('Labs popover opens Guided Labs and War Room, Escape restores focus', async ({ page }, testInfo) => {
    test.skip(isMobile(testInfo), 'desktop popover behaviour is covered on wide viewports');
    await page.goto('/');
    const trigger = page.getByRole('button', { name: 'Labs' });
    await trigger.click();
    const panel = page.locator('[data-nav-popover-open="true"]');
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('link', { name: /Guided Labs/ })).toHaveAttribute('href', '/labs');
    await expect(panel.getByRole('link', { name: /War Room/ })).toHaveAttribute(
      'href',
      '/labs?mode=war-room',
    );
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });

  test('Explore exposes six destinations plus nested Library → Archive and More', async (
    { page },
    testInfo,
  ) => {
    test.skip(isMobile(testInfo), 'desktop popover behaviour is covered on wide viewports');
    await page.goto('/');
    const trigger = page.getByRole('button', { name: 'Explore' });
    await trigger.click();
    const panel = page.locator('[data-nav-popover-open="true"]');
    await expect(panel).toBeVisible();

    const destinations: Array<[string, string]> = [
      ['Blogs', '/blogs'],
      ['Topic Map', '/map'],
      ['Tools', '/tools'],
      ['Quiz', '/quiz'],
      ['Primitive Library', '/wiki/primitives'],
      ['Numbers & Claims', '/reference/numbers'],
    ];
    for (const [name, href] of destinations) {
      await expect(panel.getByRole('link', { name: new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) })).toHaveAttribute('href', href);
    }

    await expect(panel.getByText('Library', { exact: true })).toBeVisible();
    const archive = panel.locator('details').first();
    await expect(archive.locator('summary')).toHaveText(/Archive/);
    await archive.locator('summary').click();
    await expect(archive.getByRole('link', { name: 'Lesson archive' })).toHaveAttribute('href', '/learn');
    await expect(archive.getByRole('link', { name: 'Your progress' })).toHaveAttribute('href', '/progress');
    await expect(panel.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
    await expect(panel.getByRole('link', { name: 'Free & pricing' })).toHaveAttribute('href', '/pricing');
  });

  test('footer Library → Archive and Settings / Free pricing entry points resolve', async ({ page }) => {
    await page.goto('/');
    const footer = page.locator('footer');
    await expect(footer.getByRole('heading', { name: 'Library' })).toBeVisible();
    await expect(footer.getByText('Archive', { exact: true })).toBeVisible();
    await expect(footer.getByRole('link', { name: 'Lesson archive' })).toHaveAttribute('href', '/learn');
    await expect(footer.getByRole('link', { name: 'Topics' })).toHaveAttribute('href', '/topics');
    await expect(footer.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
    await expect(footer.getByRole('link', { name: 'Free & pricing' })).toHaveAttribute('href', '/pricing');
  });

  test('mobile menu contains five anchors, both popovers, Library, Archive and More', async ({ page }, testInfo) => {
    test.skip(!isMobile(testInfo), 'mobile-only menu behaviour');
    await page.goto('/');
    const menuButton = page.getByRole('button', { name: 'Open menu' });
    await menuButton.click();
    const panel = page.getByRole('navigation', { name: 'Site menu' });
    await expect(panel).toBeVisible();
    for (const label of ['Paths', 'Labs', 'Canvas', 'Security', 'Explore']) {
      await expect(
        panel.getByRole('link', { name: label, exact: true }).or(panel.getByRole('button', { name: label, exact: true })),
      ).toBeVisible();
    }

    // Labs popover inside the menu.
    await panel.getByRole('button', { name: 'Labs', exact: true }).click();
    let popover = page.locator('[data-nav-popover-open="true"]');
    await expect(popover.getByRole('link', { name: /Guided Labs/ })).toBeVisible();
    await expect(popover.getByRole('link', { name: /War Room/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(popover).toHaveCount(0);

    // Explore popover inside the menu: six destinations, Library → Archive.
    await panel.getByRole('button', { name: 'Explore', exact: true }).click();
    popover = page.locator('[data-nav-popover-open="true"]');
    for (const name of ['Blogs', 'Topic Map', 'Tools', 'Quiz', 'Primitive Library', 'Numbers & Claims']) {
      await expect(popover.getByRole('link', { name: new RegExp(name) }).first()).toBeVisible();
    }
    await expect(popover.getByText('Library', { exact: true })).toBeVisible();
    await popover.locator('details').first().locator('summary').click();
    await expect(popover.getByRole('link', { name: 'Lesson archive' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(popover).toHaveCount(0);

    await expect(panel.getByText('Library', { exact: true })).toBeVisible();
    await panel.locator('details').first().locator('summary').click();
    await expect(panel.getByRole('link', { name: 'Lesson archive' })).toBeVisible();
    await expect(panel.getByRole('link', { name: 'Free & pricing' })).toBeVisible();
    await expect(panel.getByRole('link', { name: 'Settings' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(menuButton).toBeFocused();
  });

  test('Cmd/Ctrl+K opens exactly one palette on /canvas', async ({ page }) => {
    await page.goto('/canvas');
    await openPalette(page);
    await expect(page.locator('[cmdk-dialog]')).toHaveCount(1);
    await expect(page.getByRole('dialog', { name: 'Search SysCraft' })).toBeVisible();
  });

  test('fuzzy search finds lesson, lab, primitive, security practice and canvas action', async ({ page }) => {
    await page.goto('/');
    const input = page.locator('[cmdk-input]');
    const cases: Array<[string, string]> = [
      ['single server', 'Single Server to Scale'],
      ['bitly', 'URL Shortener (Bitly)'],
      ['redis', 'Redis Cluster Cache'],
      ['least privilege', 'Allow the smallest action, not logged in = can do everything'],
      ['auto layout', 'Auto-layout Canvas'],
    ];
    for (const [query, expected] of cases) {
      await openPalette(page);
      await input.fill(query);
      await expect(page.locator('[cmdk-item]').filter({ hasText: expected }).first()).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('[cmdk-dialog]')).toHaveCount(0);
    }
  });

  test('keyboard-only open, navigate, select, Escape and focus return', async ({ page }, testInfo) => {
    await page.goto('/');
    if (isMobile(testInfo)) {
      await page.getByRole('button', { name: 'Open menu' }).click();
    }

    // Popover: Enter opens, Arrow keys move, Escape returns focus to the trigger.
    const explore = page.getByRole('button', { name: 'Explore', exact: true });
    await explore.focus();
    await page.keyboard.press('Enter');
    const panel = page.locator('[data-nav-popover-open="true"]');
    await expect(panel).toBeVisible();
    await expect(panel.locator('a[href="/blogs"]')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(panel.locator('a[href="/map"]')).toBeFocused();
    await page.keyboard.press('Home');
    await expect(panel.locator('a[href="/blogs"]')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(explore).toBeFocused();

    // Palette: keyboard open from the utility launcher, type, ArrowDown, Enter.
    await page.locator('[data-utility-launcher]').focus();
    await openPalette(page);
    await page.locator('[cmdk-input]').fill('quiz');
    await expect(page.locator('[cmdk-item]').filter({ hasText: 'Quiz' }).first()).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/quiz$/);

    // Palette Escape restores focus to the element that opened it.
    const launcher = page.locator('[data-utility-launcher]');
    await launcher.focus();
    await openPalette(page);
    await page.keyboard.press('Escape');
    await expect(page.locator('[cmdk-dialog]')).toHaveCount(0);
    await expect(launcher).toBeFocused();
  });
});
