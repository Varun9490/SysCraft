/**
 * Browser smoke test for the built static Catch Up app.
 * Run with: node tests/catchup-smoke.mjs
 * Requires the static server at http://127.0.0.1:3210 (scripts/serve-out.mjs).
 */
import { chromium } from "playwright";
import process from "node:process";

const BASE = "http://127.0.0.1:3210";
const results = [];
const consoleErrors = [];
const pageErrors = [];

/** Read the flow stepper's step label + narration only (not the Play/Pause button row). */
const readStepText = (page) =>
  page.evaluate(() => {
    const label = Array.from(document.querySelectorAll("span")).find((el) =>
      /^Step \d+\/\d+$/.test((el.textContent ?? "").trim()),
    );
    const detail = label?.parentElement?.nextElementSibling;
    const clean = (value) => (value ?? "").replace(/\s+/g, " ").trim();
    return `${clean(label?.textContent)} | ${clean(detail?.textContent)}`;
  });

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function check(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  PASS  ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({ name, ok: false, message });
    console.log(`  FAIL  ${name} :: ${message}`);
  }
}

async function waitForVisible(locator, timeout = 15000) {
  await locator.first().waitFor({ state: "visible", timeout });
}

async function waitForAnyText(page, texts, timeout = 15000) {
  const deadline = Date.now() + timeout;
  let last = "";
  while (Date.now() < deadline) {
    for (const text of texts) {
      const locator = page.getByText(text, { exact: false }).first();
      if (await locator.isVisible().catch(() => false)) return text;
    }
    last = `looked for: ${texts.join(" | ")}`;
    await page.waitForTimeout(150);
  }
  throw new Error(`Timed out waiting for text. ${last}`);
}

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();

page.on("console", (msg) => {
  if (msg.type() === "error") consoleErrors.push(msg.text());
});
page.on("pageerror", (error) => {
  pageErrors.push(error instanceof Error ? error.message : String(error));
});

const progress = page.locator('p:has-text("left to catch up")').first();
const nav = page.locator('nav[aria-label="Primary"]');

try {
  console.log(`\nCatch Up browser smoke test -> ${BASE}/catchup.html\n`);

  await check("loads the app shell", async () => {
    const response = await page.goto(`${BASE}/catchup.html`, { waitUntil: "domcontentloaded", timeout: 30000 });
    assert(response?.ok(), `HTTP ${response?.status() ?? "no response"}`);
    await waitForVisible(page.getByText("Catch Up", { exact: true }));
    await waitForVisible(progress);
  });

  await check("feed shows a card title and 4 nav buttons", async () => {
    await waitForVisible(page.locator("article h2"));
    assert((await page.locator("article h2").count()) >= 1, "no visible card title");
    const buttons = nav.locator("button");
    assert((await buttons.count()) === 4, `expected 4 bottom-nav buttons, got ${await buttons.count()}`);
    const labels = await buttons.allTextContents();
    for (const label of ["Catch Up", "Library", "Quiz", "Settings"]) {
      assert(labels.some((l) => l.includes(label)), `missing nav button "${label}"`);
    }
  });

  let allProgress = "";
  await check("Caching filter pill updates deck progress", async () => {
    allProgress = (await progress.textContent()).trim();
    const caching = page.getByRole("button", { name: "Caching", exact: true });
    await waitForVisible(caching);
    await caching.click();
    await page.waitForFunction(
      (previous) => {
        const el = Array.from(document.querySelectorAll("p")).find((p) =>
          p.textContent?.includes("left to catch up"),
        );
        return Boolean(el) && el.textContent?.trim() !== previous;
      },
      allProgress,
      { timeout: 10000 },
    );
    const filtered = (await progress.textContent()).trim();
    assert(filtered !== allProgress, `progress did not change (still "${filtered}")`);
    console.log(`        ${allProgress}  ->  ${filtered}`);

    await page.getByRole("button", { name: "All", exact: true }).click();
    await page.waitForFunction(
      (expected) => {
        const el = Array.from(document.querySelectorAll("p")).find((p) =>
          p.textContent?.includes("left to catch up"),
        );
        return Boolean(el) && el.textContent?.trim() === expected;
      },
      allProgress,
      { timeout: 10000 },
    );
  });

  await check("tapping the top card opens the deep dive", async () => {
    const topCard = page.locator("article").first();
    await waitForVisible(topCard);
    await topCard.click();
    await waitForVisible(page.getByText(/Architecture canvas/));
    await waitForVisible(page.getByText(/Engineering breakdown/));
  });

  await check("diagram node opens a detail sheet with Scaling limit", async () => {
    await page.waitForTimeout(800); // allow React Flow fitView animation to settle
    const node = page.locator(".react-flow__node").first();
    await waitForVisible(node);
    await node.click();
    await waitForVisible(page.getByText("Scaling limit", { exact: true }));
    await page.getByRole("button", { name: "Close node details" }).click();
    await page.getByText("Scaling limit", { exact: true }).first().waitFor({
      state: "hidden",
      timeout: 10000,
    });
  });

  await check("Play walkthrough advances the step text", async () => {
    const play = page.getByRole("button", { name: "Play walkthrough" });
    await waitForVisible(play);
    const before = await readStepText(page);
    assert(/Step \d+\/\d+/.test(before), `could not read step text: "${before}"`);
    await play.click();
    await page.waitForFunction(
      (previous) => {
        const label = Array.from(document.querySelectorAll("span")).find((el) =>
          /^Step \d+\/\d+$/.test((el.textContent ?? "").trim()),
        );
        const detail = label?.parentElement?.nextElementSibling;
        const clean = (value) => (value ?? "").replace(/\s+/g, " ").trim();
        const text = `${clean(label?.textContent)} | ${clean(detail?.textContent)}`;
        return text !== " | " && text !== previous;
      },
      before,
      { timeout: 10000 },
    );
    const after = await readStepText(page);
    assert(after !== before, `step text did not change (still "${before}")`);
    console.log(`        ${before.slice(0, 60)}...  ->  ${after.slice(0, 60)}...`);
  });

  await check("back button returns to the feed", async () => {
    await page.getByRole("button", { name: "Back to feed" }).click();
    await waitForVisible(progress);
  });

  await check("Quiz tab shows revision UI", async () => {
    await nav.getByRole("button", { name: "Quiz" }).click();
    const found = await waitForAnyText(page, ["Start a revision round", "Make it stick."]);
    console.log(`        found: "${found}"`);
  });

  await check("Library tab shows heading and search input", async () => {
    // Recover if an earlier tab crashed the app so this check stays independent.
    if ((await nav.locator("button").count()) !== 4) {
      await page.goto(`${BASE}/catchup.html`, { waitUntil: "domcontentloaded" });
      await waitForVisible(progress);
    }
    await nav.getByRole("button", { name: "Library" }).click();
    await waitForVisible(page.getByRole("heading", { name: "Library", exact: true }));
    await waitForVisible(page.getByPlaceholder("Search titles, sources, concepts"));
  });

  await check("Settings tab shows AI engine and toggles provider", async () => {
    if ((await nav.locator("button").count()) !== 4) {
      await page.goto(`${BASE}/catchup.html`, { waitUntil: "domcontentloaded" });
      await waitForVisible(progress);
    }
    await nav.getByRole("button", { name: "Settings" }).click();
    await waitForVisible(page.getByText("AI engine", { exact: true }));
    const gemini = page.getByRole("button", { name: /Gemini/ });
    const cloudflare = page.getByRole("button", { name: /Cloudflare/ });
    await waitForVisible(gemini);
    await waitForVisible(cloudflare);

    await cloudflare.click();
    await waitForVisible(page.getByText("Cloudflare account ID", { exact: true }));
    await gemini.click();
    await waitForVisible(page.getByText("Google API key", { exact: true }));
  });

  await check("no uncaught console errors or page errors", () => {
    const total = consoleErrors.length + pageErrors.length;
    assert(total === 0, `${total} error(s): ${[...pageErrors, ...consoleErrors].join(" || ")}`);
  });
} finally {
  await browser.close();
}

const passed = results.filter((r) => r.ok).length;
const failed = results.length - passed;
console.log("\n--- SUMMARY ---");
console.log(`${passed}/${results.length} checks passed; ${failed} failed.`);
if (consoleErrors.length) console.log(`console errors (${consoleErrors.length}):\n  - ${consoleErrors.join("\n  - ")}`);
if (pageErrors.length) console.log(`page errors (${pageErrors.length}):\n  - ${pageErrors.join("\n  - ")}`);
console.log(failed === 0 ? "RESULT: PASS" : "RESULT: FAIL");
process.exit(failed === 0 ? 0 : 1);
