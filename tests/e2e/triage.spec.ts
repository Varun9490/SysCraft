import { test, expect } from './fixtures';
import type { Page } from 'playwright/test';

const CARD = 'aside[aria-label="Choose a starting point"]';

const CHOICES = [
  'Complete Beginner',
  'Interview Prep',
  'AI / LLM Infra',
  'Security & Resilience',
] as const;

function triage(page: Page) {
  return page.locator(CARD);
}

function intersects(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }): boolean {
  return !(
    a.x + a.width <= b.x ||
    b.x + b.width <= a.x ||
    a.y + a.height <= b.y ||
    b.y + b.height <= a.y
  );
}

test.describe('skill triage', () => {
  test('four choices are available and nothing is locked', async ({ page }) => {
    await page.goto('/');
    const card = triage(page);
    await expect(card).toBeVisible();
    for (const label of CHOICES) {
      await expect(card.getByRole('button', { name: label })).toBeVisible();
    }
    await expect(card).toContainText(/nothing is\s+locked/i);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  });

  test('selection highlights the correct track and persists after reload', async ({ page }) => {
    await page.goto('/');
    await triage(page).getByRole('button', { name: 'Complete Beginner' }).click();
    await expect(triage(page)).toContainText('Your starting point');
    await expect(triage(page)).toContainText('System Design Foundations');
    await expect(triage(page)).toContainText('Start foundations');
    await expect(triage(page).getByRole('link', { name: /Start foundations/ })).toHaveAttribute(
      'href',
      '/paths/foundations',
    );

    await page.reload();
    await expect(triage(page)).toContainText('Your starting point');
    await expect(triage(page)).toContainText('System Design Foundations');
    await expect(triage(page).getByRole('button', { name: 'Complete Beginner' })).toHaveCount(0);
  });

  test('dismissal persists after reload', async ({ page }) => {
    await page.goto('/');
    await expect(triage(page)).toBeVisible();
    await triage(page).getByRole('button', { name: 'Dismiss suggestions' }).click();
    await expect(triage(page)).toHaveCount(0);
    await page.reload();
    await expect(triage(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  });

  test('malformed localStorage does not crash or block content', async ({ page }) => {
    await page.addInitScript(() => {
      try {
        window.localStorage.setItem('syscraft.skillTriage.v1', '{not valid json');
      } catch {
        /* storage unavailable */
      }
    });
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(triage(page).getByRole('button', { name: 'Interview Prep' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'SysCraft home' })).toBeVisible();
  });
});

test.describe('mobile triage geometry', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('card fits 390x844 without covering the utility launcher', async ({ page }) => {
    await page.goto('/');
    const card = triage(page);
    await expect(card).toBeVisible();
    await card.hover(); // pause the 30s countdown while measuring
    const cardBox = await card.boundingBox();
    const launcherBox = await page.locator('[data-utility-launcher]').boundingBox();
    expect(cardBox, 'triage card must be rendered').not.toBeNull();
    expect(launcherBox, 'utility launcher must be rendered').not.toBeNull();
    expect(cardBox!.x).toBeGreaterThanOrEqual(0);
    expect(cardBox!.x + cardBox!.width).toBeLessThanOrEqual(390);
    expect(cardBox!.y + cardBox!.height).toBeLessThanOrEqual(844);
    expect(intersects(cardBox!, launcherBox!)).toBe(false);
  });

  test('card clears the War Room exit in the selected state', async ({ page }) => {
    await page.goto('/');
    await triage(page).getByRole('button', { name: 'Security & Resilience' }).click();
    await expect(triage(page)).toContainText('Backend & Cloud / Security Practices');
    await page.goto('/labs?mode=war-room');
    const exit = page.getByRole('link', { name: 'Exit war room' });
    await expect(exit).toBeVisible({ timeout: 30_000 });
    const cardBox = await triage(page).boundingBox();
    const exitBox = await exit.boundingBox();
    expect(cardBox, 'triage card must be rendered').not.toBeNull();
    expect(exitBox, 'war room exit must be rendered').not.toBeNull();
    expect(intersects(cardBox!, exitBox!)).toBe(false);
  });
});
