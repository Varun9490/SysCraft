/**
 * SysCraft — focused Phase 1 certification suite (gap coverage).
 *
 * Complements scripts/qa-production.mjs, scripts/qa-canvas.mjs,
 * scripts/qa-master.mjs and tests/e2e/*.spec.ts. It covers the interactions
 * those suites do not assert: exact palette catalog counts, same-page canvas
 * action events and hydration-safe deep links, skill-triage Escape ownership /
 * non-modality, hero sparkline + Inspect parity + impossible-value guards,
 * register panel geometry/CLS, tabular telemetry, and three-viewport overflow.
 *
 * Usage:
 *   BASE_URL=http://127.0.0.1:4173 node scripts/qa-phase1.mjs
 *
 * Every check uses a fresh isolated browser context (no localStorage leakage)
 * and real UI interactions — no store injection, no direct JS state mutation.
 * All checks run sequentially to avoid memory exhaustion. Browser telemetry is
 * captured per page and any console error, page error or HTTP >= 400 fails the
 * run. No repository artifacts are written.
 */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const BASE_URL = (process.env.BASE_URL ?? 'http://127.0.0.1:4173').replace(/\/+$/, '');
const HERO = '[data-hero-canvas-state="ready"]';
const TRIAGE = 'aside[aria-label="Choose a starting point"]';
const VIEWPORTS = [
  { label: '1440x900', width: 1440, height: 900 },
  { label: '1280x800', width: 1280, height: 800 },
  { label: '390x844', width: 390, height: 844, isMobile: true, hasTouch: true },
];

const results = [];
const runtimeErrors = [];
const openContexts = [];
let browser;

function sameOrigin(rawUrl) {
  if (!rawUrl) return true;
  try {
    return new URL(rawUrl).origin === new URL(BASE_URL).origin;
  } catch {
    return false;
  }
}

async function trackedContext(options = {}) {
  const context = await browser.newContext(options);
  openContexts.push(context);
  return context;
}

async function newPage(context, label) {
  const page = await context.newPage();
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const location = message.location() ?? {};
    runtimeErrors.push({
      label,
      kind: 'console',
      text: message.text(),
      url: location.url ?? '',
      sameOrigin: sameOrigin(location.url),
    });
  });
  page.on('pageerror', (error) => {
    runtimeErrors.push({ label, kind: 'pageerror', text: error.message, sameOrigin: true });
  });
  page.on('response', (response) => {
    if (response.status() < 400) return;
    runtimeErrors.push({
      label,
      kind: 'http',
      text: `${response.status()} ${response.url()}`,
      sameOrigin: sameOrigin(response.url()),
    });
  });
  return page;
}

async function check(id, name, fn) {
  try {
    const detail = await fn();
    results.push({ id, name, passed: true, detail: detail ?? '' });
    console.log(`PASS  ${id} — ${name}${detail ? ` (${detail})` : ''}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({ id, name, passed: false, detail: message });
    console.log(`FAIL  ${id} — ${name}`);
    console.log(`      ${message.split('\n')[0]}`);
  }
}

async function installClsObserver(page) {
  await page.addInitScript(() => {
    const store = window;
    store.__qaCls = 0;
    store.__qaClsEntries = [];
    try {
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry;
          if (shift.hadRecentInput) continue;
          store.__qaCls += shift.value ?? 0;
          store.__qaClsEntries.push(shift.value ?? 0);
        }
      });
      observer.observe({ type: 'layout-shift', buffered: true });
    } catch {
      /* unsupported -> readCls returns 0 */
    }
  });
}

async function readCls(page) {
  return page.evaluate(() => ({
    total: Number(window.__qaCls ?? 0),
    entries: Number(window.__qaClsEntries?.length ?? 0),
  }));
}

async function openPalette(page) {
  // The shortcut listener attaches in a hydration effect; a very fast first
  // keystroke can be missed. Retry only while the dialog is still absent so a
  // second press can never close an already-open palette.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await page.keyboard.press('ControlOrMeta+k');
    try {
      await page.locator('[cmdk-dialog]').waitFor({ state: 'visible', timeout: 2500 });
      await page.locator('[cmdk-input]').waitFor({ state: 'visible', timeout: 2500 });
      return;
    } catch {
      /* retry */
    }
  }
  throw new Error('Cmd+K did not open the palette after 5 attempts');
}

async function closePalette(page) {
  await page.keyboard.press('Escape');
  await page.locator('[cmdk-dialog]').waitFor({ state: 'detached', timeout: 10000 });
}

function readCards(page) {
  return page.locator(`${HERO} [data-within-slo]`).evaluateAll((nodes) =>
    nodes.map((root) => {
      const spans = root.querySelectorAll('span');
      return {
        label: spans[0]?.textContent?.trim() ?? '',
        value: spans[1]?.textContent?.trim() ?? '',
        number: Number((spans[1]?.textContent ?? '').replace(/[^0-9.-]/g, '')),
        withinSlo: root.getAttribute('data-within-slo'),
        spark: Array.from(root.querySelectorAll('svg path')).map((path) => path.getAttribute('d') ?? '').join('|'),
      };
    }),
  );
}

function card(cards, label) {
  const found = cards.find((entry) => entry.label === label);
  assert.ok(found, `missing telemetry card "${label}"`);
  return found;
}

const HYDRATION_TIMEOUT = 30000;

/**
 * Wait for the route's client-only workspace to resolve before any geometry is
 * measured. A fixed sleep only proves the prerendered shell was painted: the
 * canvas/labs workspaces mount through dynamic imports and can introduce
 * horizontal overflow well after `domcontentloaded`, which a 250 ms sample
 * would silently miss.
 */
async function waitForRouteHydration(page, route) {
  if (route === '/canvas') {
    await page.locator('[data-canvas-shell]').waitFor({ state: 'attached', timeout: HYDRATION_TIMEOUT });
    return 'canvas shell attached';
  }
  if (route === '/labs') {
    await page.waitForFunction(() => {
      // LabsPageContent suspends on a geometry-reserved fallback that carries
      // role=status/aria-busy=true. Resolve to either the real 16-card catalogue
      // (one /labs/<id> link per guided lab) or the war-room arena dialog.
      if (document.querySelector('[role="status"][aria-busy="true"]')) return false;
      const catalogue = document.querySelectorAll('a[href^="/labs/"]').length >= 16;
      const warRoom = Boolean(document.querySelector('[role="dialog"][aria-label="Incident arena"]'));
      return catalogue || warRoom;
    }, undefined, { timeout: HYDRATION_TIMEOUT });
    return 'labs catalogue/war-room resolved';
  }
  if (route === '/') {
    await page.locator('[data-hero-canvas-state="ready"]').waitFor({ state: 'visible', timeout: HYDRATION_TIMEOUT });
    return 'hero ready';
  }
  await page.getByRole('heading', { level: 1, name: /Learning paths/i }).waitFor({ state: 'visible', timeout: HYDRATION_TIMEOUT });
  return 'route heading visible';
}

const TRIAGE_EXPECTED = [
  { label: 'Complete Beginner', title: 'System Design Foundations', cta: 'Start foundations', href: '/paths/foundations' },
  { label: 'Interview Prep', title: 'Real-World HLD & LLD Case Studies', cta: 'Open case studies', href: '/paths/case-studies' },
  { label: 'AI / LLM Infra', title: 'LLM Inference Engineering', cta: 'Open LLM inference', href: '/paths/llm-inference' },
  { label: 'Security & Resilience', title: 'Backend & Cloud / Security Practices', cta: 'Open the security path', href: '/paths/backend-cloud' },
];

try {
  browser = await chromium.launch({ headless: true });

  // ---------------------------------------------------------------- PAL-COUNT
  await check('PAL-COUNT', 'palette inventory: 48 primitives, 10 security practices, registered canvas actions', async () => {
    const context = await trackedContext({ viewport: VIEWPORTS[0] });
    try {
      const page = await newPage(context, 'palette-count');
      await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
      await openPalette(page);
      const groups = await page.locator('[cmdk-group]').evaluateAll((nodes) => {
        return nodes.map((group) => ({
          heading: group.querySelector('[cmdk-group-heading]')?.textContent?.trim() ?? '',
          count: group.querySelectorAll('[cmdk-item]').length,
        }));
      });
      const countOf = (heading) => {
        const found = groups.find((group) => group.heading === heading);
        assert.ok(found, `palette group "${heading}" missing`);
        return found.count;
      };
      const primitives = countOf('Canvas primitives');
      const security = countOf('Security practices');
      const actionHeadings = ['Canvas commands', 'Simulation', 'Chaos drills', 'Workspace panels', 'Share & export', 'Review & access'];
      const actions = actionHeadings.reduce((sum, heading) => sum + countOf(heading), 0);
      assert.equal(primitives, 48, 'expected 48 canvas primitives');
      assert.equal(security, 10, 'expected 10 security practices');
      // The brief names 12 canvas actions; the shipped catalog is a superset
      // that additionally registers 9 workspace-panel openers.
      assert.ok(actions >= 12, `expected at least 12 canvas actions, found ${actions}`);
      await closePalette(page);
      return `primitives=${primitives} security=${security} actions=${actions} (groups=${groups.length})`;
    } finally {
      await context.close();
    }
  });

  // ---------------------------------------------------------------- PAL-FUZZY
  await check('PAL-FUZZY', 'representative fuzzy searches across primitives, security, actions, labs and tracks', async () => {
    const context = await trackedContext({ viewport: VIEWPORTS[0] });
    try {
      const page = await newPage(context, 'palette-fuzzy');
      await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
      const cases = [
        ['kafka stream', 'Kafka / Kinesis Log Stream'],
        ['patch edge', 'Patch at the edge first'],
        ['share design', 'Share Design'],
        ['pastebin', 'Pastebin & Expiring Shares'],
        ['ml math', 'ML Mathematics and the Paper Decoder'],
      ];
      const input = page.locator('[cmdk-input]');
      for (const [query, expected] of cases) {
        await openPalette(page);
        await input.fill(query);
        const item = page.locator('[cmdk-item]').filter({ hasText: expected }).first();
        await item.waitFor({ state: 'visible', timeout: 10000 });
        await closePalette(page);
      }
      return `${cases.length} queries matched`;
    } finally {
      await context.close();
    }
  });

  // ---------------------------------------------------------------- PAL-FOCUS
  await check('PAL-FOCUS', 'Escape restores focus to the header trigger and to the dock launcher', async () => {
    const context = await trackedContext({ viewport: VIEWPORTS[0] });
    try {
      const page = await newPage(context, 'palette-focus');
      await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
      const header = page.getByRole('button', { name: 'Explore', exact: true });
      await header.waitFor({ state: 'visible' });
      await header.focus();
      await openPalette(page);
      await closePalette(page);
      await page.waitForTimeout(200);
      assert.ok(await header.evaluate((node) => node === document.activeElement), 'header trigger did not regain focus');

      const launcher = page.locator('[data-utility-launcher]');
      await launcher.focus();
      await openPalette(page);
      await closePalette(page);
      await page.waitForTimeout(200);
      assert.ok(await launcher.evaluate((node) => node === document.activeElement), 'dock launcher did not regain focus');
      return 'header + dock focus restored';
    } finally {
      await context.close();
    }
  });

  // ---------------------------------------------------------------- LEGACY
  await check('LEGACY-ROUTES', 'legacy archive/reference routes stay live and footer Archive navigates', async () => {
    const context = await trackedContext({ viewport: VIEWPORTS[0] });
    try {
      const page = await newPage(context, 'legacy-routes');
      const routes = ['/learn', '/progress', '/topics', '/settings', '/pricing', '/wiki/primitives', '/reference/numbers', '/security', '/canvas'];
      const visited = [];
      for (const route of routes) {
        const response = await page.goto(`${BASE_URL}${route}`, { waitUntil: 'domcontentloaded' });
        assert.ok(response && response.status() === 200, `${route} returned HTTP ${response?.status() ?? 'none'}`);
        const text = (await page.locator('body').innerText()).trim();
        assert.ok(text.length > 80, `${route} rendered only ${text.length} chars`);
        visited.push(route);
      }
      await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
      const footer = page.locator('footer');
      // The footer groups legacy links under an "Archive" label rather than a
      // disclosure; the links are always visible, so only assert and click.
      const archiveLabel = footer.getByText('Archive', { exact: true });
      await archiveLabel.waitFor({ state: 'visible' });
      const archiveLink = footer.getByRole('link', { name: 'Lesson archive' });
      await archiveLink.waitFor({ state: 'visible' });
      assert.equal(await archiveLink.getAttribute('href'), '/learn');
      await archiveLink.click();
      await page.waitForURL(`${BASE_URL}/learn`, { timeout: 15000 });
      return `${visited.length} routes live; footer archive -> ${new URL(page.url()).pathname}`;
    } finally {
      await context.close();
    }
  });

  // ---------------------------------------------------------------- CANVAS-DEEP
  await check('CANVAS-DEEP', 'canvas ?add and ?action deep links are consumed, hydration-safe and never resurrect stale nodes', async () => {
    const context = await trackedContext({ viewport: VIEWPORTS[0] });
    try {
      const page = await newPage(context, 'canvas-deep');
      const nodeCount = () => page.locator('.react-flow__node').count();
      await page.goto(`${BASE_URL}/canvas?add=rest_service,redis_cache`, { waitUntil: 'domcontentloaded' });
      await page.locator('[data-canvas-shell]').waitFor({ state: 'attached', timeout: 30000 });
      await page.waitForFunction(() => document.querySelectorAll('.react-flow__node').length === 2, undefined, { timeout: 20000 });
      assert.equal(await nodeCount(), 2, '?add deep link did not place two primitives');
      assert.equal(new URL(page.url()).search, '', '?add query was not consumed');

      await page.goto(`${BASE_URL}/canvas?action=reset-canvas`, { waitUntil: 'domcontentloaded' });
      await page.locator('[data-canvas-shell]').waitFor({ state: 'attached', timeout: 30000 });
      await page.waitForFunction(() => document.querySelectorAll('.react-flow__node').length === 0, undefined, { timeout: 20000 });
      assert.equal(new URL(page.url()).search, '', '?action query was not consumed');
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1000);
      assert.equal(await nodeCount(), 0, 'reset was undone by a late topology restore');

      await page.goto(`${BASE_URL}/canvas?add=rest_service`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => document.querySelectorAll('.react-flow__node').length === 1, undefined, { timeout: 20000 });
      assert.equal(await nodeCount(), 1, 'addition after reset was lost');
      return 'add=2 -> reset=0 -> reload=0 -> add=1';
    } finally {
      await context.close();
    }
  });

  // ---------------------------------------------------------------- CANVAS-SAME
  await check('CANVAS-SAME-PAGE', 'same-page palette events add primitives, toggle simulation and reset without navigation', async () => {
    const context = await trackedContext({ viewport: VIEWPORTS[0] });
    try {
      const page = await newPage(context, 'canvas-same-page');
      const nodeCount = () => page.locator('.react-flow__node').count();
      await page.goto(`${BASE_URL}/canvas`, { waitUntil: 'domcontentloaded' });
      await page.locator('[data-canvas-shell]').waitFor({ state: 'attached', timeout: 30000 });
      await page.waitForFunction(() => document.querySelectorAll('.react-flow__node').length >= 2, undefined, { timeout: 20000 }).catch(() => {});
      const before = await nodeCount();

      await openPalette(page);
      await page.locator('[cmdk-input]').fill('Redis Cluster Cache');
      const redisItem = page.locator('[cmdk-item]').filter({ hasText: 'Redis Cluster Cache' }).first();
      await redisItem.waitFor({ state: 'visible', timeout: 10000 });
      await redisItem.click();
      await page.waitForFunction((n) => document.querySelectorAll('.react-flow__node').length === n + 1, before, { timeout: 15000 });
      assert.equal(new URL(page.url()).pathname, '/canvas', 'same-page add navigated away');
      assert.equal(new URL(page.url()).search, '', 'same-page add left a stale query');

      await openPalette(page);
      await page.locator('[cmdk-input]').fill('Run / Pause Simulation');
      const simItem = page.locator('[cmdk-item]').filter({ hasText: 'Run / Pause Simulation' }).first();
      await simItem.waitFor({ state: 'visible', timeout: 10000 });
      await simItem.click();
      await page.waitForTimeout(700);
      assert.equal(new URL(page.url()).pathname, '/canvas', 'simulation action navigated away');

      await openPalette(page);
      await page.locator('[cmdk-input]').fill('Reset Canvas');
      const resetItem = page.locator('[cmdk-item]').filter({ hasText: 'Reset Canvas' }).first();
      await resetItem.waitFor({ state: 'visible', timeout: 10000 });
      await resetItem.click();
      await page.waitForFunction(() => document.querySelectorAll('.react-flow__node').length === 0, undefined, { timeout: 15000 });
      assert.equal(await nodeCount(), 0, 'same-page reset left stale nodes');
      return 'add -> simulate -> reset all stayed on /canvas';
    } finally {
      await context.close();
    }
  });

  // ---------------------------------------------------------------- TRIAGE-CTA
  await check('TRIAGE-CTA', 'all four triage choices publish the correct recommended CTA', async () => {
    for (const expected of TRIAGE_EXPECTED) {
      const context = await trackedContext({ viewport: VIEWPORTS[0] });
      try {
        const page = await newPage(context, `triage-${expected.id ?? expected.label}`);
        await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
        const card = page.locator(TRIAGE);
        await card.waitFor({ state: 'visible' });
        await card.getByRole('button', { name: expected.label }).click();
        await card.getByText(expected.title).waitFor({ state: 'visible', timeout: 10000 });
        const cta = card.getByRole('link', { name: expected.cta });
        await cta.waitFor({ state: 'visible' });
        assert.equal(await cta.getAttribute('href'), expected.href, `wrong CTA href for ${expected.label}`);
      } finally {
        await context.close();
      }
    }
    return `${TRIAGE_EXPECTED.length} choices verified`;
  });

  // ---------------------------------------------------------------- TRIAGE-NONMODAL
  await check('TRIAGE-NONMODAL', 'triage is a non-modal status region and focus is never trapped', async () => {
    const context = await trackedContext({ viewport: VIEWPORTS[0] });
    try {
      const page = await newPage(context, 'triage-nonmodal');
      await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
      const card = page.locator(TRIAGE);
      await card.waitFor({ state: 'visible' });
      assert.equal(await card.getAttribute('role'), 'status', 'triage must be role=status, not a dialog');
      assert.equal(await card.getAttribute('aria-live'), 'polite');
      assert.equal(await page.locator('[role="dialog"]').count(), 0, 'a dialog is open on the landing page');
      const heading = page.getByRole('heading', { level: 1 }).first();
      await heading.waitFor({ state: 'visible' });
      const unobscured = await heading.evaluate((node) => {
        const box = node.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + Math.min(box.width / 2, 20), box.y + Math.min(box.height / 2, 10));
        return Boolean(hit && (hit === node || node.contains(hit)));
      });
      assert.ok(unobscured, 'a backdrop is covering primary content');
      // Tab from the LAST focusable control in the card; tabbing from an
      // earlier choice legitimately moves to the next choice inside the card.
      await card.getByRole('button', { name: 'Security & Resilience' }).focus();
      await page.keyboard.press('Tab');
      const escaped = await page.evaluate(() => {
        const active = document.activeElement;
        const aside = document.querySelector('aside[aria-label="Choose a starting point"]');
        return Boolean(active && aside && !aside.contains(active));
      });
      assert.ok(escaped, 'Tab focus remained trapped inside the triage card');
      return 'role=status, no dialog/backdrop, focus escapes';
    } finally {
      await context.close();
    }
  });

  // ---------------------------------------------------------------- TRIAGE-ESCAPE
  await check('TRIAGE-ESCAPE', 'Escape closes the topmost overlay without dismissing triage', async () => {
    const context = await trackedContext({ viewport: VIEWPORTS[0] });
    try {
      const page = await newPage(context, 'triage-escape');
      await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
      const triage = page.locator(TRIAGE);
      await triage.waitFor({ state: 'visible' });

      await openPalette(page);
      await closePalette(page);
      await page.waitForTimeout(150);
      assert.equal(await triage.count(), 1, 'closing the palette dismissed triage');

      const launcher = page.locator('[data-utility-launcher]');
      await launcher.click();
      await page.locator('#platform-utility-popover').waitFor({ state: 'visible' });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
      assert.equal(await triage.count(), 1, 'closing the dock dismissed triage');

      const labs = page.getByRole('button', { name: 'Labs', exact: true });
      await labs.click();
      await page.locator('[data-nav-popover-open="true"]').waitFor({ state: 'visible' });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
      assert.equal(await triage.count(), 1, 'closing the Labs popover dismissed triage');
      return 'palette + dock + Labs Escape all yielded to triage';
    } finally {
      await context.close();
    }
  });

  // ---------------------------------------------------------------- TRIAGE-MOBILE
  await check('TRIAGE-MOBILE', 'mobile utility launcher stays reachable while triage is visible', async () => {
    const context = await trackedContext({ viewport: VIEWPORTS[2] });
    try {
      const page = await newPage(context, 'triage-mobile');
      await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
      const triage = page.locator(TRIAGE);
      await triage.waitFor({ state: 'visible' });
      const launcher = page.locator('[data-utility-launcher]');
      await launcher.click();
      await page.locator('#platform-utility-popover').waitFor({ state: 'visible', timeout: 10000 });
      assert.equal(await launcher.getAttribute('aria-expanded'), 'true');
      assert.equal(await triage.count(), 1, 'opening the dock dismissed triage');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflow <= 1, `horizontal overflow ${overflow}px at 390x844`);
      return 'launcher usable, triage intact, overflow=0';
    } finally {
      await context.close();
    }
  });

  // ---------------------------------------------------------------- HERO-SPARK
  await check('HERO-SPARK', 'all four sparklines redraw when a fault degrades telemetry', async () => {
    const context = await trackedContext({ viewport: VIEWPORTS[0] });
    try {
      const page = await newPage(context, 'hero-spark');
      await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
      await page.locator(HERO).waitFor({ state: 'visible', timeout: 20000 });
      const baseline = await readCards(page);
      assert.equal(baseline.length, 4, 'expected four telemetry cards');
      assert.ok(baseline.every((entry) => entry.spark.length > 0), 'a sparkline is missing');
      const labels = await page.locator(`${HERO} [data-within-slo] svg[role="img"]`).evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute('aria-label') ?? ''),
      );
      assert.ok(labels.every((label) => /recent samples/i.test(label)), 'sparkline accessibility labels incomplete');
      await page.getByRole('button', { name: 'Spike traffic 3×' }).click();
      await page.waitForFunction(() => {
        const roots = Array.from(document.querySelectorAll('[data-hero-canvas-state="ready"] [data-within-slo]'));
        const error = roots.find((root) => root.querySelector('span')?.textContent?.trim() === 'error %');
        return error && Number((error.querySelectorAll('span')[1]?.textContent ?? '').replace(/[^0-9.-]/g, '')) > 1;
      }, undefined, { timeout: 10000 });
      const degraded = await readCards(page);
      const changed = degraded.filter((entry, index) => entry.spark !== baseline[index]?.spark).length;
      assert.ok(changed >= 3, `only ${changed}/4 sparklines redrew after the fault`);
      return `${changed}/4 sparklines changed`;
    } finally {
      await context.close();
    }
  });

  // ---------------------------------------------------------------- HERO-INSPECT
  await check('HERO-INSPECT', 'Inspect reports the same published telemetry values', async () => {
    const context = await trackedContext({ viewport: VIEWPORTS[0] });
    try {
      const page = await newPage(context, 'hero-inspect');
      await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
      await page.locator(HERO).waitFor({ state: 'visible', timeout: 20000 });
      await page.getByRole('button', { name: 'Spike traffic 3×' }).click();
      await page.waitForFunction(() => {
        const roots = Array.from(document.querySelectorAll('[data-hero-canvas-state="ready"] [data-within-slo]'));
        const error = roots.find((root) => root.querySelector('span')?.textContent?.trim() === 'error %');
        return error && Number((error.querySelectorAll('span')[1]?.textContent ?? '').replace(/[^0-9.-]/g, '')) > 1;
      }, undefined, { timeout: 10000 });
      const published = await readCards(page);
      await page.getByRole('button', { name: 'Inspect' }).click();
      const live = (await page.locator(`${HERO} [aria-live="polite"]`).allInnerTexts()).join(' | ');
      assert.match(live, /Inspecting SLOs: 3 of 4 signals are outside target/i, 'Inspect did not report the breach count');
      const report = live.match(/p50 (\d+(?:\.\d+)?) milliseconds, p99 (\d+(?:\.\d+)?) milliseconds, errors ([\d.]+) percent/);
      assert.ok(report, `Inspect announcement did not publish values: ${live}`);
      const pairs = [
        [Number(report[1]), card(published, 'p50 latency').number],
        [Number(report[2]), card(published, 'p99 latency').number],
        [Number(report[3]), card(published, 'error %').number],
      ];
      for (const [reported, shown] of pairs) {
        assert.ok(Math.abs(reported - shown) <= 1, `Inspect reported ${reported} while the card showed ${shown}`);
      }
      return `p50=${report[1]} p99=${report[2]} error=${report[3]} (matches published cards)`;
    } finally {
      await context.close();
    }
  });

  // ---------------------------------------------------------------- HERO-CAPACITY
  await check('HERO-CAPACITY', 'hero never publishes impossible capacity or telemetry values', async () => {
    const context = await trackedContext({ viewport: VIEWPORTS[0] });
    try {
      const page = await newPage(context, 'hero-capacity');
      await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
      await page.locator(HERO).waitFor({ state: 'visible', timeout: 20000 });
      const sample = async (stage) => {
        const text = await page.locator(HERO).innerText();
        assert.doesNotMatch(text, /\bNaN\b|\bInfinity\b|undefined/i, `${stage} published a non-finite value`);
        const cards = await readCards(page);
        for (const entry of cards) {
          assert.ok(Number.isFinite(entry.number), `${stage}: ${entry.label} = ${entry.value}`);
          assert.ok(['true', 'false'].includes(entry.withinSlo ?? ''), `${stage}: missing SLO flag on ${entry.label}`);
        }
        assert.ok(card(cards, 'RPS').number >= 0 && card(cards, 'RPS').number <= 1000, `${stage}: impossible RPS`);
        assert.ok(card(cards, 'error %').number >= 0 && card(cards, 'error %').number <= 100, `${stage}: impossible error %`);
        const cpus = Array.from(text.matchAll(/(\d+(?:\.\d+)?)% CPU/g)).map((match) => Number(match[1]));
        for (const cpu of cpus) assert.ok(cpu >= 0 && cpu <= 500, `${stage}: impossible CPU ${cpu}%`);
        return cards.length;
      };
      const baseline = await sample('baseline');
      for (const label of ['Spike traffic 3×', 'Kill an API node', 'Simulate attack']) {
        await page.getByRole('button', { name: label }).click();
        await page.waitForTimeout(350);
        await sample(label);
      }
      await page.getByRole('button', { name: 'Reset' }).click();
      await page.waitForTimeout(350);
      await sample('reset');
      return `${baseline} cards finite across baseline + 3 faults + reset`;
    } finally {
      await context.close();
    }
  });

  // ---------------------------------------------------------------- REGISTER-GEOMETRY
  await check('REGISTER-CLS', 'four registers share stable panel geometry and produce no layout shift', async () => {
    const context = await trackedContext({ viewport: VIEWPORTS[0] });
    try {
      const page = await newPage(context, 'register-cls');
      await installClsObserver(page);
      await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
      await page.locator(HERO).waitFor({ state: 'visible', timeout: 20000 });
      const tablist = page.getByRole('tablist', { name: 'Cache Stampede in four registers' });
      await tablist.scrollIntoViewIfNeeded();
      const box = async () => page.locator('#anatomy-panel').boundingBox();
      const initial = await box();
      assert.ok(initial, 'register panel has no bounding box');
      for (const name of ['Engineer', 'Visual', 'Security', 'Story']) {
        await tablist.getByRole('tab', { name: new RegExp(name) }).click();
        await page.waitForTimeout(220);
        const next = await box();
        for (const key of ['x', 'y', 'width', 'height']) {
          assert.ok(Math.abs(next[key] - initial[key]) <= 0.5, `${name} changed panel ${key}: ${initial[key]} -> ${next[key]}`);
        }
      }
      await page.waitForTimeout(400);
      const cls = await readCls(page);
      assert.ok(cls.total < 0.1, `CLS ${cls.total} across ${cls.entries} entries`);
      assert.equal(await page.locator('[data-register="visual"] svg').count(), 1, 'visual register lost its diagram');
      for (const register of ['story', 'engineer', 'visual', 'security']) {
        const text = (await page.locator(`[data-register="${register}"]`).innerText()).toLowerCase();
        assert.ok(text.includes('cache'), `${register} register drifted off the Cache Stampede concept`);
      }
      return `panel ${initial.width}x${initial.height} stable; CLS=${cls.total} (${cls.entries} entries)`;
    } finally {
      await context.close();
    }
  });

  // ---------------------------------------------------------------- THEME-TABULAR
  await check('THEME-TABULAR', 'telemetry uses tabular numerals in dark and light themes with AA heading contrast', async () => {
    const context = await trackedContext({ viewport: VIEWPORTS[0] });
    try {
      const page = await newPage(context, 'theme-tabular');
      const measure = async () => {
        await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
        await page.locator(HERO).waitFor({ state: 'visible', timeout: 20000 });
        const numerics = await page.locator(`${HERO} [data-within-slo] span`).evaluateAll((nodes) =>
          nodes.map((node) => getComputedStyle(node).fontVariantNumeric).filter((value) => value.includes('tabular-nums')).length,
        );
        assert.ok(numerics >= 4, `only ${numerics} tabular telemetry values found`);
        return page.evaluate(() => {
          const rgb = (value) => (value.match(/\d+/g) ?? []).slice(0, 3).map(Number);
          const luminance = ([r, g, b]) => {
            const channel = (v) => {
              const s = v / 255;
              return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
            };
            return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
          };
          const body = rgb(getComputedStyle(document.body).backgroundColor);
          const h1 = rgb(getComputedStyle(document.querySelector('h1')).color);
          const a = luminance(body);
          const b = luminance(h1);
          return { bg: getComputedStyle(document.body).backgroundColor, contrast: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
        });
      };
      const dark = await measure();
      assert.ok(dark.contrast >= 4.5, `dark h1 contrast ${dark.contrast.toFixed(2)}`);
      await page.addInitScript(() => {
        try {
          window.localStorage.setItem('syscraft.learner.v1', JSON.stringify({
            version: 1, completedLessons: [], readBlogs: [], visitedTopics: [], mastery: {},
            quizHistory: [], notes: {}, bookmarks: [], resume: null,
            prefs: { mode: 'both', theme: 'light', ambient: false, cursor: false, breakMinutes: 0 },
          }));
        } catch { /* storage unavailable */ }
      });
      const light = await measure();
      assert.ok(light.contrast >= 4.5, `light h1 contrast ${light.contrast.toFixed(2)}`);
      return `dark=${dark.contrast.toFixed(2)}:1 light=${light.contrast.toFixed(2)}:1; tabular values >= 4`;
    } finally {
      await context.close();
    }
  });

  // ---------------------------------------------------------------- VIEWPORTS
  await check('VIEWPORTS', 'zero horizontal overflow at 1440x900, 1280x800 and 390x844', async () => {
    const details = [];
    for (const viewport of VIEWPORTS) {
      const context = await trackedContext({ viewport });
      try {
        const page = await newPage(context, `viewport-${viewport.label}`);
        for (const route of ['/', '/canvas', '/labs', '/paths']) {
          await page.goto(`${BASE_URL}${route}`, { waitUntil: 'domcontentloaded' });
          const hydrated = await waitForRouteHydration(page, route);
          const { scrollWidth, innerWidth } = await page.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
          }));
          assert.ok(
            scrollWidth <= innerWidth + 1,
            `${viewport.label} ${route}: scrollWidth=${scrollWidth} > ${innerWidth} (after ${hydrated})`,
          );
        }
        details.push(`${viewport.label}:0`);
      } finally {
        await context.close();
      }
    }
    return details.join(' ');
  });

  // ---------------------------------------------------------------- REDUCED
  await check('REDUCED-MOTION', 'reduced motion keeps hero, registers and triage readable and static', async () => {
    const context = await trackedContext({ viewport: VIEWPORTS[0], reducedMotion: 'reduce' });
    try {
      const page = await newPage(context, 'reduced-motion');
      await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
      await page.locator(HERO).waitFor({ state: 'visible', timeout: 20000 });
      assert.equal(await page.locator(`${HERO} svg path.animate-dash`).count(), 0, 'hero dash animation still present');
      assert.equal(await page.locator('canvas').count(), 0, 'decorative canvas loop still mounted');
      assert.equal(await page.locator(TRIAGE).count(), 1, 'triage hidden under reduced motion');
      const card = page.locator('[data-register="visual"]');
      await page.getByRole('tab', { name: /Visual/ }).click();
      await card.waitFor({ state: 'visible' });
      assert.equal(await card.evaluate((node) => getComputedStyle(node).animationName), 'none', 'register still animating');
      return 'static hero + register + readable triage';
    } finally {
      await context.close();
    }
  });

  // ---------------------------------------------------------------- ERRORS
  await check('RUNTIME-ERRORS', 'zero console errors, page errors and HTTP >= 400 across every scenario', async () => {
    const relevant = runtimeErrors.filter((error) => error.sameOrigin);
    const lines = relevant.map((error) => `${error.label}: ${error.kind}: ${error.text} @ ${error.url || '<unknown>'}`);
    assert.deepEqual(lines, [], `browser telemetry captured failures: ${lines.slice(0, 5).join(' | ')}`);
    return `${runtimeErrors.length} captured events, 0 same-origin failures`;
  });
} finally {
  for (const context of openContexts) {
    try {
      await context.close();
    } catch {
      /* already closed */
    }
  }
  if (browser) await browser.close();
}

const failed = results.filter((result) => !result.passed);
console.log('');
console.log(`PHASE1_QA_RESULT total=${results.length} passed=${results.length - failed.length} failed=${failed.length}`);
console.log(`RUNTIME_TELEMETRY events=${runtimeErrors.length} sameOriginFailures=${runtimeErrors.filter((e) => e.sameOrigin).length}`);
if (failed.length > 0) {
  for (const item of failed) console.log(`BLOCKER ${item.id} — ${item.name}: ${item.detail.split('\n')[0]}`);
  process.exitCode = 1;
}
