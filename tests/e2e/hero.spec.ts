import { test, expect } from './fixtures';
import { installClsObserver, readCls, readTelemetry, telemetryByLabel, waitForHero } from './utils';

const HERO = '[data-hero-canvas-state="ready"]';

async function liveText(page: import('playwright/test').Page): Promise<string[]> {
  return page.locator(`${HERO} [aria-live="polite"]`).allInnerTexts();
}

async function evidenceText(page: import('playwright/test').Page): Promise<string> {
  return (await page.locator(`${HERO} p`).filter({ hasText: 'Recovery evidence:' }).first().innerText()).trim();
}

test.describe('hero teaching loop', () => {
  test('baseline demo metrics are finite, labelled and within SLO', async ({ page }) => {
    await page.goto('/');
    await waitForHero(page);
    const cards = await readTelemetry(page);
    expect(cards).toHaveLength(4);
    expect(cards.map((card) => card.label)).toEqual([
      'p50 latency',
      'p99 latency',
      'error %',
      'RPS',
    ]);
    for (const card of cards) {
      expect(card.number, `${card.label} must be finite: ${card.value}`).not.toBeNull();
      expect(Number.isFinite(card.number!)).toBe(true);
      expect(card.withinSlo).toBe('true');
    }
    expect(telemetryByLabel(cards, 'p50 latency').number).toBeCloseTo(34, 0);
    expect(telemetryByLabel(cards, 'p99 latency').number).toBeCloseTo(92, 0);
    expect(telemetryByLabel(cards, 'error %').number).toBeCloseTo(0.2, 1);
    expect(telemetryByLabel(cards, 'RPS').number).toBeCloseTo(120, 0);
    await expect(page.locator(`${HERO}`).getByText('Demo model, not a benchmark', { exact: true })).toBeVisible();
    await expect(page.locator(`${HERO}`).getByText('within target')).toBeVisible();
  });

  test('Spike 3x degrades latency and error telemetry', async ({ page }) => {
    await page.goto('/');
    await waitForHero(page);
    const spike = page.getByRole('button', { name: 'Spike traffic 3×' });
    await spike.click();
    await expect(spike).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => telemetryByLabel(await readTelemetry(page), 'error %').number).toBeGreaterThan(1);
    const cards = await readTelemetry(page);
    expect(telemetryByLabel(cards, 'p50 latency').number!).toBeGreaterThan(80);
    expect(telemetryByLabel(cards, 'p99 latency').number!).toBeGreaterThan(250);
    expect((await liveText(page)).join(' | ')).toContain('Spike traffic 3× started');
  });

  test('Kill API degrades telemetry and describes the offline node', async ({ page }) => {
    await page.goto('/');
    await waitForHero(page);
    await page.getByRole('button', { name: 'Kill an API node' }).click();
    await expect(page.locator(`${HERO} svg[role="img"][aria-label*="API B is offline"]`)).toBeVisible();
    await expect.poll(async () => telemetryByLabel(await readTelemetry(page), 'error %').number).toBeGreaterThan(1);
  });

  test('Simulate attack degrades telemetry and activates the edge verdict', async ({ page }) => {
    await page.goto('/');
    await waitForHero(page);
    await page.getByRole('button', { name: 'Simulate attack' }).click();
    await expect.poll(async () => telemetryByLabel(await readTelemetry(page), 'error %').number).toBeGreaterThan(1);
    const cards = await readTelemetry(page);
    expect(telemetryByLabel(cards, 'p50 latency').number!).toBeGreaterThan(80);
    expect(telemetryByLabel(cards, 'p99 latency').number!).toBeGreaterThan(250);
    expect(telemetryByLabel(cards, 'error %').withinSlo).toBe('false');
    await expect(page.locator(`${HERO} label input[type="checkbox"]`)).toBeEnabled();
  });

  test('Inspect is required before Apply Fix, and Stabilize cannot run before it', async ({ page }) => {
    await page.goto('/');
    await waitForHero(page);
    const inspect = page.getByRole('button', { name: 'Inspect' });
    const applyFix = page.getByRole('button', { name: 'Apply Fix' });
    const stabilize = page.getByRole('button', { name: 'Stabilize' });
    await expect(inspect).toBeDisabled();
    await expect(applyFix).toBeDisabled();
    await expect(stabilize).toBeDisabled();

    await page.getByRole('button', { name: 'Spike traffic 3×' }).click();
    await expect(inspect).toBeEnabled();
    await expect(applyFix).toBeDisabled();
    await expect(stabilize).toBeDisabled();

    await inspect.click();
    const steps = page.locator(`${HERO} ol[aria-label="Break, inspect, apply fix, stabilize"] li`);
    await expect(steps.nth(1)).toHaveAttribute('aria-current', 'step');
    await expect(applyFix).toBeEnabled();
    expect((await liveText(page)).join(' | ')).toContain('Inspecting SLOs');
  });

  test('Apply Fix installs all defenses and restores the SLOs', async ({ page }) => {
    await page.goto('/');
    await waitForHero(page);
    await page.getByRole('button', { name: 'Spike traffic 3×' }).click();
    await page.getByRole('button', { name: 'Inspect' }).click();
    await page.getByRole('button', { name: 'Apply Fix' }).click();

    await expect(page.locator(`${HERO} [data-on="true"]`)).toHaveCount(3);
    await expect.poll(async () => {
      const cards = await readTelemetry(page);
      return cards.every((card) => card.withinSlo === 'true');
    }).toBe(true);
    await expect(page.locator(`${HERO}`).getByText('within target')).toBeVisible();
    expect((await liveText(page)).join(' | ')).toContain('Applying fix');
  });

  test('Stabilize verifies only after post-fix evidence; aria-live announces the verdict', async ({ page }) => {
    await page.goto('/');
    await waitForHero(page);
    await page.getByRole('button', { name: 'Spike traffic 3×' }).click();
    await expect.poll(async () => telemetryByLabel(await readTelemetry(page), 'error %').number).toBeGreaterThan(1);
    await page.getByRole('button', { name: 'Inspect' }).click();
    await page.getByRole('button', { name: 'Apply Fix' }).click();

    const stabilize = page.getByRole('button', { name: /Stabilize|SLOs verified/ });
    expect(await evidenceText(page)).toContain('0/2 consecutive');
    await stabilize.click();
    await expect(stabilize).not.toHaveAttribute('aria-pressed', 'true');
    expect((await liveText(page)).join(' | ')).toContain('Still stabilizing');

    await expect
      .poll(async () => {
        const match = (await evidenceText(page)).match(/(\d+)\/2 consecutive/);
        return match ? Number(match[1]) : -1;
      }, { timeout: 15_000 })
      .toBeGreaterThanOrEqual(2);
    await stabilize.click();
    await expect(stabilize).toHaveAttribute('aria-pressed', 'true');
    await expect(stabilize).toHaveText('SLOs verified');
    const announcements = (await liveText(page)).join(' | ');
    expect(announcements).toContain('Recovery verified');
  });

  test('Reset restores the clean baseline', async ({ page }) => {
    await page.goto('/');
    await waitForHero(page);
    await page.getByRole('button', { name: 'Spike traffic 3×' }).click();
    await expect.poll(async () => telemetryByLabel(await readTelemetry(page), 'error %').number).toBeGreaterThan(1);
    await page.getByRole('button', { name: 'Reset' }).click();

    await expect.poll(async () => {
      const cards = await readTelemetry(page);
      return telemetryByLabel(cards, 'error %').number;
    }).toBeCloseTo(0.2, 1);
    const cards = await readTelemetry(page);
    expect(telemetryByLabel(cards, 'p50 latency').number).toBeCloseTo(34, 0);
    expect(telemetryByLabel(cards, 'p99 latency').number).toBeCloseTo(92, 0);
    expect(telemetryByLabel(cards, 'RPS').number).toBeCloseTo(120, 0);
    await expect(page.locator(`${HERO}`).getByText('Baseline stable', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Spike traffic 3×' })).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator(`${HERO} ol li[aria-current="step"]`)).toHaveCount(0);
    expect((await liveText(page)).join(' | ')).toContain('Baseline restored');
  });

  test('reduced motion renders a readable static hero without continuous motion', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    try {
      await page.goto('/');
      await waitForHero(page);
      const cards = await readTelemetry(page);
      expect(cards).toHaveLength(4);
      for (const card of cards) {
        expect(card.number).not.toBeNull();
        expect(card.withinSlo).toBe('true');
      }
      await expect(page.locator(`${HERO}`).getByText('Demo model, not a benchmark', { exact: true })).toBeVisible();
      await expect(page.locator(`${HERO} svg path.animate-dash`)).toHaveCount(0);
    } finally {
      await context.close();
    }
  });

  test('dynamic loader swap produces no layout shift', async ({ page }) => {
    await installClsObserver(page);
    await page.goto('/');
    await waitForHero(page);
    await page.waitForTimeout(500);
    const cls = await readCls(page);
    const detail = `CLS total=${cls.total} entries=${JSON.stringify(cls.entries)}`;
    expect(cls.total, detail).toBeLessThan(0.1);
  });
});
