import type { Page } from 'playwright/test';

export interface ClsSnapshot {
  total: number;
  entries: Array<{ value: number; sources: string[] }>;
}

/** Install a layout-shift observer before the first navigation of a page. */
export async function installClsObserver(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const store = (window as unknown as Record<string, unknown>);
    store.__syscraftQaCls = 0;
    store.__syscraftQaClsEntries = [] as Array<{ value: number; sources: string[] }>;
    try {
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & {
            hadRecentInput?: boolean;
            value?: number;
            sources?: Array<{ node?: Node }>;
          };
          if (shift.hadRecentInput) continue;
          const value = shift.value ?? 0;
          const entries = store.__syscraftQaClsEntries as Array<{ value: number; sources: string[] }>;
          entries.push({
            value,
            sources: (shift.sources ?? []).map((source) => {
              const node = source.node;
              if (!node) return 'unknown';
              if (node instanceof Element) {
                return `${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ''}`;
              }
              return node.nodeName.toLowerCase();
            }),
          });
          store.__syscraftQaCls = (store.__syscraftQaCls as number) + value;
        }
      });
      observer.observe({ type: 'layout-shift', buffered: true });
    } catch {
      // PerformanceObserver type support is itself checked by the caller.
    }
  });
}

export async function readCls(page: Page): Promise<ClsSnapshot> {
  return page.evaluate(() => {
    const store = window as unknown as Record<string, unknown>;
    return {
      total: Number(store.__syscraftQaCls ?? 0),
      entries: (store.__syscraftQaClsEntries ?? []) as ClsSnapshot['entries'],
    };
  });
}

export interface TelemetryCard {
  label: string;
  value: string;
  number: number | null;
  withinSlo: string | null;
  description: string;
}

/** Read the four hero telemetry cards without depending on React state. */
export async function readTelemetry(page: Page): Promise<TelemetryCard[]> {
  return page.evaluate(() => {
    const roots = Array.from(
      document.querySelectorAll('[data-hero-canvas-state="ready"] [data-within-slo]'),
    );
    return roots.map((root) => {
      const spans = Array.from(root.querySelectorAll('span'));
      const label = spans[0]?.textContent?.trim() ?? '';
      const value = spans[1]?.textContent?.trim() ?? '';
      const match = value.match(/-?\d+(?:\.\d+)?/);
      return {
        label,
        value,
        number: match ? Number(match[0]) : null,
        withinSlo: root.getAttribute('data-within-slo'),
        description: root.querySelector('svg')?.getAttribute('aria-label') ?? '',
      };
    });
  });
}

export function telemetryByLabel(cards: TelemetryCard[], label: string): TelemetryCard {
  const card = cards.find((entry) => entry.label.toLowerCase() === label.toLowerCase());
  if (!card) throw new Error(`Missing telemetry card "${label}". Saw: ${cards.map((c) => c.label).join(', ')}`);
  return card;
}

export async function horizontalOverflow(page: Page): Promise<{ scrollWidth: number; innerWidth: number }> {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
}

/** Wait until the dynamic hero chunk has replaced the skeleton. */
export async function waitForHero(page: Page): Promise<void> {
  await page.locator('[data-hero-canvas-state="ready"]').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: 'Spike traffic 3×' }).waitFor({ state: 'visible' });
}
