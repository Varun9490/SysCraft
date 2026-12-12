/**
 * Read-only production audit of the Catch Up static export.
 * Run: node scripts/audit-catchup.mjs   (server: node scripts/serve-out.mjs)
 * Screenshots + JSON report land in tests/screenshots/.
 */
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const BASE = "http://127.0.0.1:3210";
const SHOT_DIR = resolve("tests/screenshots");
mkdirSync(SHOT_DIR, { recursive: true });

const MOBILE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };
const OLD_WARNING = /Couldn't create edge for source handle id:\s*"null"/i;

const results = [];
const allConsole = [];
const allPageErrors = [];
const visualReports = [];
const counts = {};
let browser;

function record(name, status, detail = "") {
  results.push({ name, status, detail });
  console.log(`${status}  ${name}${detail ? ` :: ${detail}` : ""}`);
}

async function check(name, fn) {
  try {
    const detail = await fn();
    record(name, "PASS", typeof detail === "string" ? detail : "");
  } catch (error) {
    record(name, "FAIL", error instanceof Error ? error.message : String(error));
  }
}

function watch(page, label) {
  page.on("console", (message) => {
    const entry = {
      label,
      type: message.type(),
      text: message.text(),
      location: message.location(),
    };
    allConsole.push(entry);
    if (message.type() === "error" || message.type() === "warning") {
      console.log(`      [console.${message.type()}] ${label}: ${message.text()}`);
    }
  });
  page.on("pageerror", (error) => {
    const entry = { label, message: error.message, stack: (error.stack ?? "").slice(0, 500) };
    allPageErrors.push(entry);
    console.log(`      [pageerror] ${label}: ${error.message}`);
  });
}

async function newContext(viewport, mobile) {
  const context = await browser.newContext({
    viewport,
    isMobile: Boolean(mobile),
    hasTouch: Boolean(mobile),
    deviceScaleFactor: 1,
  });
  return context;
}

const readStepText = (page) =>
  page.evaluate(() => {
    const label = Array.from(document.querySelectorAll("span")).find((el) =>
      /^Step \d+\/\d+$/.test((el.textContent ?? "").trim()),
    );
    const detail = label?.parentElement?.nextElementSibling;
    const clean = (value) => (value ?? "").replace(/\s+/g, " ").trim();
    return `${clean(label?.textContent)} | ${clean(detail?.textContent)}`;
  });

const readProgress = (page) =>
  page.evaluate(() => {
    const el = Array.from(document.querySelectorAll("p")).find((p) =>
      p.textContent?.includes("left to catch up"),
    );
    const match = (el?.textContent ?? "").match(/(\d+)\s+of\s+(\d+)\s+left to catch up/);
    return match ? { remaining: Number(match[1]), total: Number(match[2]), text: el.textContent.trim() } : null;
  });

async function visualScan(page, label) {
  const report = await page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const root = document.querySelector(".catchup-root");
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
    };
    const labelOf = (el) => {
      const t = (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 70);
      return `${el.tagName.toLowerCase()}${el.className && typeof el.className === "string" ? `.${el.className.split(/\s+/).slice(0, 3).join(".")}` : ""}${t ? ` "${t}"` : ""}`;
    };
    const all = Array.from(document.querySelectorAll("body *"));
    const visible = all.filter((el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.display !== "none" && s.visibility !== "hidden" && Number(s.opacity) > 0.05;
    });

    const outside = visible
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.right > vw + 2 || r.left < -2 || r.bottom > vh + 2 || r.top < -2;
      })
      .slice(0, 12)
      .map((el) => ({ el: labelOf(el), box: box(el) }));

    const clipped = visible
      .filter((el) => {
        const s = getComputedStyle(el);
        return (
          /hidden|clip/.test(s.overflowX) &&
          el.scrollWidth > el.clientWidth + 2 &&
          s.textOverflow !== "ellipsis" &&
          el.clientWidth > 0
        );
      })
      .slice(0, 12)
      .map((el) => ({ el: labelOf(el), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));

    const parseRgb = (value) => {
      const m = (value ?? "").match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
      return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] } : null;
    };
    const luminance = ({ r, g, b }) => {
      const f = (c) => {
        c /= 255;
        return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const effectiveBg = (el) => {
      let node = el;
      while (node && node !== document.documentElement) {
        const bg = parseRgb(getComputedStyle(node).backgroundColor);
        if (bg && bg.a > 0.6) return bg;
        node = node.parentElement;
      }
      return { r: 10, g: 11, b: 14, a: 1 };
    };
    const contrast = (el) => {
      const fg = parseRgb(getComputedStyle(el).color);
      if (!fg) return null;
      const bg = effectiveBg(el);
      const l1 = luminance(fg);
      const l2 = luminance(bg);
      return Math.round(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)) * 100) / 100;
    };
    const lowContrast = visible
      .filter((el) => {
        const text = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim());
        if (!text) return false;
        const s = getComputedStyle(el);
        if (Number(s.opacity) < 0.6 || s.textOverflow === "ellipsis") return false;
        const ratio = contrast(el);
        return ratio !== null && ratio < 3;
      })
      .slice(0, 12)
      .map((el) => ({ el: labelOf(el), ratio: contrast(el) }));

    const invisibleButtons = visible
      .filter((el) => {
        if (el.tagName !== "BUTTON" && el.getAttribute("role") !== "button") return false;
        const s = getComputedStyle(el);
        const ratio = contrast(el);
        return Number(s.opacity) < 0.5 || (ratio !== null && ratio < 1.35 && el.textContent.trim());
      })
      .slice(0, 12)
      .map((el) => ({ el: labelOf(el), box: box(el), opacity: getComputedStyle(el).opacity }));

    const brokenIcons = visible
      .filter((el) => el.tagName.toLowerCase() === "svg" && (box(el).w < 6 || box(el).h < 6))
      .slice(0, 12)
      .map((el) => ({ el: labelOf(el), box: box(el) }));

    return {
      viewport: { vw, vh },
      documentScroll: { w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight },
      root: root ? { box: box(root), scrollW: root.scrollWidth, clientW: root.clientWidth } : null,
      counts: { visibleElements: visible.length, buttons: visible.filter((e) => e.tagName === "BUTTON").length },
      outside,
      clipped,
      lowContrast,
      invisibleButtons,
      brokenIcons,
    };
  });
  visualReports.push({ label, report });
  console.log(`      [visual:${label}] doc ${report.documentScroll.w}x${report.documentScroll.h} vs viewport ${report.viewport.vw}x${report.viewport.vh}; outside=${report.outside.length}, clipped=${report.clipped.length}, lowContrast=${report.lowContrast.length}, invisibleButtons=${report.invisibleButtons.length}, brokenIcons=${report.brokenIcons.length}`);
  return report;
}

/** The marketing shell mounts a global triage card + utility dock on every route. */
async function dismissShell(page) {
  const dismiss = page.getByRole("button", { name: "Dismiss suggestions" });
  if (await dismiss.isVisible().catch(() => false)) await dismiss.click();
}

/** DOM-level click: the global z-60 utility launcher covers the Catch Up tab on mobile. */
async function clickNav(page, label) {
  await page.evaluate((text) => {
    const button = Array.from(document.querySelectorAll('nav[aria-label="Primary"] button')).find((b) =>
      b.textContent?.includes(text),
    );
    if (!button) throw new Error(`nav button ${text} not found`);
    button.click();
  }, label);
}

async function enterDeepDive(page, viewport) {
  await page.locator("article").first().click();
  await page.getByText(/Architecture canvas/).first().waitFor({ state: "visible", timeout: 15000 });
  await page.waitForTimeout(900);
  void viewport;
}

try {
  browser = await chromium.launch({ headless: true });

  // ---------------------------------------------------------------- MOBILE
  const mobileContext = await newContext(MOBILE, true);
  const page = await mobileContext.newPage();
  watch(page, "mobile");

  await check("1. Mobile /catchup.html loads and captures all console output", async () => {
    const response = await page.goto(`${BASE}/catchup.html`, { waitUntil: "domcontentloaded", timeout: 30000 });
    if (!response?.ok()) throw new Error(`HTTP ${response?.status()}`);
    await page.getByText("Catch Up", { exact: true }).first().waitFor({ state: "visible", timeout: 15000 });
    await page.screenshot({ path: resolve(SHOT_DIR, "catchup-feed-first-load.png") });
    await dismissShell(page);
    await readProgress(page);
    const before = allConsole.filter((c) => c.label === "mobile").length;
    await page.screenshot({ path: resolve(SHOT_DIR, "catchup-feed-mobile.png") });
    const legacy = allConsole.filter((c) => OLD_WARNING.test(c.text));
    const consoleSummary = allConsole
      .filter((c) => c.label === "mobile")
      .map((c) => `${c.type}: ${c.text}`)
      .join(" | ") || "none";
    if (legacy.length) throw new Error(`legacy React Flow handle warning present ${legacy.length}x: ${legacy[0].text}`);
    return `console messages (${before}): ${consoleSummary.slice(0, 600)}; pageerrors=${allPageErrors.length}`;
  });

  await check("12. Platform shell absent on /catchup first load (dock + triage, nav unobstructed)", async () => {
    const launcher = await page.locator("[data-utility-launcher]").count();
    const triage = await page.locator('aside[aria-label="Choose a starting point"]').count();
    const shellText = await page.getByText("Find your way in", { exact: false }).count();
    const navHits = await page.evaluate(() =>
      Array.from(document.querySelectorAll('nav[aria-label="Primary"] button')).map((b) => {
        const r = b.getBoundingClientRect();
        const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return { label: b.textContent.trim(), hit: top === b || b.contains(top) };
      }),
    );
    counts.firstLoadShell = { launcher, triage, shellText, navHits };
    const blocked = navHits.filter((n) => !n.hit).map((n) => n.label);
    if (launcher || triage || shellText || blocked.length) {
      throw new Error(
        `launcher=${launcher}, triage=${triage}, "Find your way in"=${shellText}, obstructed nav=${blocked.join(",") || "none"}`,
      );
    }
    return `launcher=0, triage=0, "Find your way in"=0; all ${navHits.length} nav tabs hit-testable`;
  });

  await check("11a. Visual scan — mobile feed", async () => {
    const report = await visualScan(page, "mobile-feed");
    await page.screenshot({ path: resolve(SHOT_DIR, "catchup-feed-mobile.png") });
    if (report.documentScroll.w > report.viewport.vw + 2) throw new Error(`document horizontal overflow ${report.documentScroll.w}>${report.viewport.vw}`);
    return `doc=${report.documentScroll.w}x${report.documentScroll.h}, outside=${report.outside.length}, clipped=${report.clipped.length}`;
  });

  await check("2. Deep dive renders >= 5 edges with non-empty paths (mobile)", async () => {
    await enterDeepDive(page, MOBILE);
    const edgeCount = await page.locator(".react-flow__edge").count();
    const pathInfo = await page.locator(".react-flow__edge-path").evaluateAll((nodes) =>
      nodes.map((n) => ({ d: n.getAttribute("d") ?? "", len: (n.getAttribute("d") ?? "").length })),
    );
    const nonEmpty = pathInfo.filter((p) => p.len > 10 && /[1-9]/.test(p.d)).length;
    const handles = await page.locator(".react-flow__handle").count();
    counts.mobileEdges = edgeCount;
    counts.mobilePaths = pathInfo.length;
    counts.mobileNonEmptyPaths = nonEmpty;
    counts.mobileHandles = handles;
    await page.screenshot({ path: resolve(SHOT_DIR, "catchup-deepdive-mobile.png") });
    if (edgeCount < 5) throw new Error(`only ${edgeCount} .react-flow__edge elements (need >=5)`);
    if (nonEmpty < 5) throw new Error(`only ${nonEmpty} non-empty .react-flow__edge-path d attributes (need >=5)`);
    return `edges=${edgeCount}, paths=${pathInfo.length}, nonEmptyPaths=${nonEmpty}, handles=${handles}`;
  });

  await check("3. Node tap opens sheet with Scaling limit; close works", async () => {
    // The canvas sits ~950px down the deep-dive scroll content on a 390px screen.
    await page.mouse.move(195, 500);
    await page.mouse.wheel(0, 950);
    await page.waitForTimeout(500);
    const nodeCount = await page.locator(".react-flow__node").count();
    let node = null;
    for (let i = 0; i < nodeCount; i += 1) {
      const candidate = page.locator(".react-flow__node").nth(i);
      const b = await candidate.boundingBox();
      if (b && b.x > 0 && b.y > 0 && b.x + b.width < MOBILE.width && b.y + b.height < MOBILE.height) {
        node = candidate;
        break;
      }
    }
    if (!node) throw new Error("no React Flow node inside the mobile viewport after scrolling to canvas");
    await node.click();
    await page.getByText("Scaling limit", { exact: true }).first().waitFor({ state: "visible", timeout: 10000 });
    const detail = await page.locator(".react-flow__node").first().innerText();
    await page.getByRole("button", { name: "Close node details" }).click();
    await page.getByText("Scaling limit", { exact: true }).first().waitFor({ state: "hidden", timeout: 10000 });
    return `sheet opened for "${detail.replace(/\s+/g, " ").trim().slice(0, 50)}" and closed`;
  });

  await check("4. Play walkthrough changes step text and adds cu-edge-flow", async () => {
    const before = await readStepText(page);
    const flowBefore = await page.locator(".cu-edge-flow").count();
    await page.getByRole("button", { name: "Play walkthrough" }).click();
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
    const flowAfter = await page.locator(".cu-edge-flow").count();
    counts.flowBefore = flowBefore;
    counts.flowAfter = flowAfter;
    if (flowAfter < 1) throw new Error("cu-edge-flow class not found in DOM after Play");
    return `"${before.slice(0, 45)}" -> "${after.slice(0, 45)}"; cu-edge-flow nodes ${flowBefore} -> ${flowAfter}`;
  });

  await check("5. Full-screen expand covers viewport; Escape closes", async () => {
    await page.getByRole("button", { name: "Expand diagram full screen" }).click();
    const expandBtn = page.getByRole("button", { name: "Collapse diagram" });
    await expandBtn.waitFor({ state: "visible", timeout: 10000 });
    const canvas = expandBtn.locator("xpath=../..");
    const box = await canvas.boundingBox();
    if (!box) throw new Error("expanded canvas has no bounding box");
    const covers = Math.abs(box.x) <= 2 && Math.abs(box.y) <= 2 && Math.abs(box.width - MOBILE.width) <= 2 && Math.abs(box.height - MOBILE.height) <= 2;
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Expand diagram full screen" }).waitFor({ state: "visible", timeout: 10000 });
    if (!covers) throw new Error(`expanded box ${JSON.stringify(box)} does not cover ${MOBILE.width}x${MOBILE.height}`);
    return `expanded ${Math.round(box.width)}x${Math.round(box.height)} at (${Math.round(box.x)},${Math.round(box.y)}), Escape restored`;
  });

  async function performSwipe(targetPage, useTouch) {
    const progressBefore = await readProgress(targetPage);
    if (!progressBefore) throw new Error("progress text missing after returning to feed");
    const card = targetPage.locator("article").first();
    await card.waitFor({ state: "visible", timeout: 10000 });
    const box = await card.boundingBox();
    if (!box) throw new Error("top card has no bounding box");
    const startX = Math.max(70, Math.round(box.x + 50));
    const endX = Math.min(MOBILE.width - 40, startX + 190);
    const y = Math.round(box.y + Math.min(box.height / 2, 250));
    if (useTouch) {
      const cdp = await targetPage.context().newCDPSession(targetPage);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: startX, y }] });
      for (let i = 1; i <= 14; i += 1) {
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: startX + ((endX - startX) * i) / 14, y }],
        });
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 10));
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await cdp.detach();
    } else {
      await targetPage.mouse.move(startX, y);
      await targetPage.mouse.down();
      for (let i = 1; i <= 14; i += 1) {
        await targetPage.mouse.move(startX + ((endX - startX) * i) / 14, y + (i % 2 ? 1 : 0));
      }
      await targetPage.mouse.up();
    }
    await targetPage.waitForFunction(
      (previous) => {
        const el = Array.from(document.querySelectorAll("p")).find((p) => p.textContent?.includes("left to catch up"));
        const match = (el?.textContent ?? "").match(/(\d+)\s+of\s+(\d+)\s+left to catch up/);
        return Boolean(match) && Number(match[1]) === previous - 1;
      },
      progressBefore.remaining,
      { timeout: 10000 },
    );
    return { progressBefore, distance: endX - startX };
  }

  await check("6. Real drag swipe right decreases progress, Undo restores", async () => {
    await page.getByRole("button", { name: "Back to feed" }).click();
    await page.locator(".absolute.inset-0.z-50").first().waitFor({ state: "detached", timeout: 10000 });
    const { progressBefore, distance } = await performSwipe(page, false);
    const progressAfter = await readProgress(page);
    const undo = page.getByRole("button", { name: /^Undo (learned|saved)$/ });
    await undo.waitFor({ state: "visible", timeout: 10000 });
    const undoLabel = (await undo.textContent())?.trim() ?? "";
    // Record whether a tap fired on top of the swipe and re-opened the deep dive.
    await page.waitForTimeout(500);
    const diveReopened = (await page.locator(".absolute.inset-0.z-50").count()) > 0;
    const blocked = diveReopened
      ? await page.evaluate(() => {
          const btn = Array.from(document.querySelectorAll("button")).find((b) => /^Undo/.test(b.textContent.trim()));
          if (!btn) return "undo missing";
          const r = btn.getBoundingClientRect();
          const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return top === btn || btn.contains(top) ? "clickable" : `blocked by ${top?.tagName}.${String(top?.className).slice(0, 60)}`;
        })
      : "clickable";
    if (diveReopened) {
      await page.getByRole("button", { name: "Back to feed" }).click();
      await page.locator(".absolute.inset-0.z-50").first().waitFor({ state: "detached", timeout: 10000 });
    }
    await undo.click();
    await page.waitForFunction(
      (expected) => {
        const el = Array.from(document.querySelectorAll("p")).find((p) => p.textContent?.includes("left to catch up"));
        const match = (el?.textContent ?? "").match(/(\d+)\s+of\s+(\d+)\s+left to catch up/);
        return Boolean(match) && Number(match[1]) === expected;
      },
      progressBefore.remaining,
      { timeout: 10000 },
    );
    const progressRestored = await readProgress(page);
    counts.progressBefore = progressBefore;
    counts.progressAfterSwipe = progressAfter;
    counts.progressAfterUndo = progressRestored;
    counts.swipeDeepDiveReopened = diveReopened;
    counts.swipeUndoClickability = blocked;
    const detail = `${progressBefore.remaining} -> ${progressAfter.remaining} via ${distance}px mouse drag ("${undoLabel}") -> ${progressRestored.remaining} after forced Undo; deep-dive-reopened=${diveReopened}; undo=${blocked}`;
    if (diveReopened) throw new Error(`swipe also triggered card tap / deep dive reopened; Undo ${blocked}. ${detail}`);
    return detail;
  });

  await check("6b. Real touch swipe (CDP) does not re-open deep dive", async () => {
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByText("Catch Up", { exact: true }).first().waitFor({ state: "visible", timeout: 15000 });
    await dismissShell(page);
    const { progressBefore, distance } = await performSwipe(page, true);
    await page.waitForTimeout(500);
    const diveReopened = (await page.locator(".absolute.inset-0.z-50").count()) > 0;
    counts.touchSwipeDeepDiveReopened = diveReopened;
    counts.touchProgressBefore = progressBefore.remaining;
    const undo = page.getByRole("button", { name: /^Undo (learned|saved)$/ });
    const undoVisible = await undo.isVisible().catch(() => false);
    if (diveReopened) throw new Error(`touch swipe of ${distance}px also opened deep dive; undoVisible=${undoVisible}`);
    return `touch swipe ${distance}px: ${progressBefore.remaining} -> ${(await readProgress(page)).remaining}, undoVisible=${undoVisible}`;
  });

  await check("11b. Visual scan — mobile deep dive / feed after swipe", async () => {
    const report = await visualScan(page, "mobile-feed-after-swipe");
    return `outside=${report.outside.length}, clipped=${report.clipped.length}`;
  });

  await mobileContext.close();

  // ------------------------------------------------------- QUIZ / LIBRARY / SETTINGS
  const appContext = await newContext(MOBILE, true);
  const app = await appContext.newPage();
  watch(app, "app-mobile");
  await app.goto(`${BASE}/catchup.html`, { waitUntil: "domcontentloaded", timeout: 30000 });
  await app.getByText("Catch Up", { exact: true }).first().waitFor({ state: "visible", timeout: 15000 });
  await dismissShell(app);
  const nav = app.locator('nav[aria-label="Primary"]');

  await check("7a. Quiz empty state + disabled button with no learned cards", async () => {
    await clickNav(app, "Quiz");
    const button = app.getByRole("button", { name: "Start a revision round" });
    await button.waitFor({ state: "visible", timeout: 10000 });
    const disabled = await button.isDisabled();
    const hint = await app.getByText("Learn a card first to populate your question pool.").isVisible();
    await app.screenshot({ path: resolve(SHOT_DIR, "catchup-quiz-empty-mobile.png") });
    if (!disabled) throw new Error("Start button is enabled with zero learned cards");
    if (!hint) throw new Error("empty-state hint missing");
    return "empty-state hint visible; Start a revision round disabled";
  });

  await check("7b. Mark a card learned, start quiz, answer, confidence, Next", async () => {
    await clickNav(app, "Catch Up");
    await app.locator("article").first().click();
    await app.getByText(/Architecture canvas/).first().waitFor({ state: "visible", timeout: 15000 });
    await app.getByRole("button", { name: /Mark learned & add to quiz/ }).click();
    await app.locator("article").first().waitFor({ state: "visible", timeout: 10000 });
    await clickNav(app, "Quiz");
    const button = app.getByRole("button", { name: "Start a revision round" });
    await button.waitFor({ state: "visible", timeout: 10000 });
    if (await button.isDisabled()) throw new Error("Start button still disabled after marking learned");
    await button.click();
    await app.getByText(/^Question \d+ of \d+$/).waitFor({ state: "visible", timeout: 10000 });
    const questionText = await app.locator("h3").first().innerText();
    const option = app.locator(".cu-no-scrollbar button").first();
    await option.waitFor({ state: "visible", timeout: 10000 });
    await option.click();
    await app.getByText(/^(Correct|Not quite)$/).first().waitFor({ state: "visible", timeout: 10000 });
    const feedback = await app.getByText(/^(Correct|Not quite)$/).first().innerText();
    const confidence = app.getByRole("button", { name: "solid", exact: true });
    await confidence.click();
    const next = app.getByRole("button", { name: /Next question|Finish round/ });
    await next.waitFor({ state: "visible", timeout: 10000 });
    const nextLabel = (await next.textContent())?.trim() ?? "";
    await app.screenshot({ path: resolve(SHOT_DIR, "catchup-quiz-mobile.png") });
    await next.click();
    await app.waitForTimeout(400);
    const afterNext = await app.locator("body").innerText();
    if (!/Question \d+ of \d+|Round complete/.test(afterNext)) throw new Error("quiz crashed after Next");
    const errs = allPageErrors.filter((e) => e.label === "app-mobile");
    if (errs.length) throw new Error(`page errors: ${errs.map((e) => e.message).join(" | ")}`);
    return `"${feedback}" feedback after answering "${questionText.slice(0, 40)}", confidence=solid, clicked "${nextLabel}"`;
  });

  await check("8. Library search filters and group-by toggles", async () => {
    await clickNav(app, "Library");
    await app.getByRole("heading", { name: "Library", exact: true }).waitFor({ state: "visible", timeout: 10000 });
    const search = app.getByPlaceholder("Search titles, sources, concepts");
    await search.waitFor({ state: "visible", timeout: 10000 });
    const rows = () => app.locator(".cu-no-scrollbar button:has(p)");
    const initial = await rows().count();
    await search.fill("zzzz-no-such-concept");
    await app.getByText("Nothing here yet.", { exact: false }).waitFor({ state: "visible", timeout: 10000 });
    const filtered = await rows().count();
    await search.fill("");
    await rows().first().waitFor({ state: "visible", timeout: 10000 });
    const restored = await rows().count();
    const groupButton = app.getByRole("button", { name: "by domain" });
    await groupButton.waitFor({ state: "visible", timeout: 10000 });
    await groupButton.click();
    await app.getByRole("button", { name: "by source" }).waitFor({ state: "visible", timeout: 10000 });
    await app.screenshot({ path: resolve(SHOT_DIR, "catchup-library-mobile.png") });
    if (initial < 1) throw new Error("library had no learned card row before search");
    if (filtered !== 0) throw new Error(`search still showed ${filtered} rows`);
    return `rows ${initial} -> ${filtered} -> ${restored}; group-by domain -> source`;
  });

  await check("9x. Tab switch after quiz + Library interaction is not stuck", async () => {
    await clickNav(app, "Settings");
    await app.waitForTimeout(2500);
    const state = await app.evaluate(() => ({
      h: document.querySelector("main h1")?.textContent ?? null,
      children: Array.from(document.querySelector("main").children).map((c) => ({
        text: c.textContent.slice(0, 35),
        opacity: getComputedStyle(c).opacity,
      })),
    }));
    await app.screenshot({ path: resolve(SHOT_DIR, "catchup-tab-stuck-bug.png") });
    counts.tabSwitchState = state;
    if (!state.h || state.children.some((c) => Number(c.opacity) === 0)) {
      throw new Error(`Settings never mounted; main=${JSON.stringify(state)} (blank screen after Library exit)`);
    }
    return `Settings mounted (${state.h})`;
  });

  await check("11c. Visual scan — mobile library", async () => {
    const libScan = await visualScan(app, "mobile-library");
    return `library outside=${libScan.outside.length}, clipped=${libScan.clipped.length}`;
  });

  await appContext.close();

  // Fresh context so the stuck-tab bug cannot mask Settings functionality.
  const settingsContext = await newContext(MOBILE, true);
  const settingsPage = await settingsContext.newPage();
  watch(settingsPage, "settings-mobile");
  await settingsPage.goto(`${BASE}/catchup.html`, { waitUntil: "domcontentloaded", timeout: 30000 });
  await settingsPage.getByText("Catch Up", { exact: true }).first().waitFor({ state: "visible", timeout: 15000 });
  await dismissShell(settingsPage);
  await settingsPage.locator('nav[aria-label="Primary"]').getByRole("button", { name: "Settings", exact: true }).click();
  await settingsPage.getByText("AI engine", { exact: true }).first().waitFor({ state: "visible", timeout: 15000 });

  await check("9a. Settings theme toggle changes data-theme (dark -> light -> dark)", async () => {
    const root = settingsPage.locator(".catchup-root");
    const before = await root.getAttribute("data-theme");
    await settingsPage.getByRole("button", { name: "light theme" }).click();
    await settingsPage.waitForFunction(() => document.querySelector(".catchup-root")?.getAttribute("data-theme") === "light", null, { timeout: 10000 });
    const light = await root.getAttribute("data-theme");
    await settingsPage.screenshot({ path: resolve(SHOT_DIR, "catchup-settings-light-mobile.png") });
    await settingsPage.getByRole("button", { name: "dark theme" }).click();
    await settingsPage.waitForFunction(() => document.querySelector(".catchup-root")?.getAttribute("data-theme") === "dark", null, { timeout: 10000 });
    const dark = await root.getAttribute("data-theme");
    await settingsPage.screenshot({ path: resolve(SHOT_DIR, "catchup-settings-mobile.png") });
    if (before !== "dark" || light !== "light" || dark !== "dark") throw new Error(`theme states ${before}/${light}/${dark}`);
    return `${before} -> ${light} -> ${dark}`;
  });

  await check("9b. Settings feed toggle, custom feed add, AI provider switch", async () => {
    const first = settingsPage.getByRole("switch").first();
    const label = await first.getAttribute("aria-label");
    const before = await first.getAttribute("aria-checked");
    await first.click();
    const toggled = await first.getAttribute("aria-checked");
    await first.click();
    const restored = await first.getAttribute("aria-checked");
    await settingsPage.getByPlaceholder("Feed name").fill("My Test Feed");
    await settingsPage.getByPlaceholder("https://blog.example.com/feed.xml").fill("https://blog.example.com/feed.xml");
    await settingsPage.getByRole("button", { name: "Add", exact: true }).click();
    const custom = settingsPage.getByRole("switch", { name: "Enable My Test Feed" });
    await custom.waitFor({ state: "visible", timeout: 10000 });
    await settingsPage.getByRole("button", { name: /Cloudflare/ }).click();
    await settingsPage.getByText("Cloudflare account ID", { exact: true }).waitFor({ state: "visible", timeout: 10000 });
    await settingsPage.getByRole("button", { name: /Gemini/ }).click();
    await settingsPage.getByText("Google API key", { exact: true }).waitFor({ state: "visible", timeout: 10000 });
    if (before === toggled || before !== restored) throw new Error(`toggle states ${before}/${toggled}/${restored}`);
    return `feed "${label}" ${before} -> ${toggled} -> ${restored}; custom feed added; Cloudflare -> Gemini fields verified`;
  });

  await check("11f. Visual scan — mobile settings", async () => {
    const settings = await visualScan(settingsPage, "mobile-settings");
    return `settings outside=${settings.outside.length}, clipped=${settings.clipped.length}, lowContrast=${settings.lowContrast.length}`;
  });

  await settingsContext.close();

  // ---------------------------------------------------------------- DESKTOP
  const desktopContext = await newContext(DESKTOP, false);
  const desktop = await desktopContext.newPage();
  watch(desktop, "desktop");
  await check("2b/11d. Desktop deep dive edges + visual scan", async () => {
    const response = await desktop.goto(`${BASE}/catchup.html`, { waitUntil: "domcontentloaded", timeout: 30000 });
    if (!response?.ok()) throw new Error(`HTTP ${response?.status()}`);
    await desktop.getByText("Catch Up", { exact: true }).first().waitFor({ state: "visible", timeout: 15000 });
    await dismissShell(desktop);
    await desktop.screenshot({ path: resolve(SHOT_DIR, "catchup-feed-desktop.png") });
    await enterDeepDive(desktop, DESKTOP);
    const edges = await desktop.locator(".react-flow__edge").count();
    const paths = await desktop.locator(".react-flow__edge-path").evaluateAll((nodes) =>
      nodes.map((n) => (n.getAttribute("d") ?? "").length).filter((len) => len > 10).length,
    );
    counts.desktopEdges = edges;
    counts.desktopNonEmptyPaths = paths;
    await desktop.screenshot({ path: resolve(SHOT_DIR, "catchup-deepdive-desktop.png") });
    const scan = await visualScan(desktop, "desktop-deepdive");
    if (edges < 5 || paths < 5) throw new Error(`desktop edges=${edges}, nonEmptyPaths=${paths}`);
    return `edges=${edges}, nonEmptyPaths=${paths}, outside=${scan.outside.length}, clipped=${scan.clipped.length}`;
  });

  await check("1b/11e. Desktop console + page errors and final warning check", async () => {
    const legacy = allConsole.filter((c) => OLD_WARNING.test(c.text));
    const errors = allConsole.filter((c) => c.type === "error");
    const warnings = allConsole.filter((c) => c.type === "warning");
    if (legacy.length) throw new Error(`legacy React Flow warning still present ${legacy.length}x`);
    if (allPageErrors.length) throw new Error(`page errors: ${allPageErrors.map((e) => `${e.label}: ${e.message}`).join(" | ")}`);
    if (errors.length) throw new Error(`console errors: ${errors.map((e) => `${e.label}: ${e.text}`).join(" | ")}`);
    return `0 pageerrors, ${errors.length} console errors, ${warnings.length} warnings, ${allConsole.length} total console messages`;
  });

  await desktopContext.close();
} catch (error) {
  record("FATAL", "FAIL", error instanceof Error ? error.stack ?? error.message : String(error));
} finally {
  if (browser) await browser.close();
}

const report = {
  generatedAt: new Date().toISOString(),
  baseUrl: BASE,
  counts,
  results,
  console: allConsole,
  pageErrors: allPageErrors,
  visual: visualReports,
  screenshots: [
    "catchup-feed-first-load.png",
    "catchup-feed-mobile.png",
    "catchup-deepdive-mobile.png",
    "catchup-quiz-empty-mobile.png",
    "catchup-quiz-mobile.png",
    "catchup-library-mobile.png",
    "catchup-settings-mobile.png",
    "catchup-settings-light-mobile.png",
    "catchup-tab-stuck-bug.png",
    "catchup-feed-desktop.png",
    "catchup-deepdive-desktop.png",
  ].map((f) => resolve(SHOT_DIR, f)),
};
writeFileSync(resolve(SHOT_DIR, "catchup-audit-report.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");

console.log("\n--- SUMMARY ---");
for (const item of results) console.log(`${item.status}  ${item.name}${item.detail ? ` :: ${item.detail}` : ""}`);
console.log(`\n${results.filter((r) => r.status === "PASS").length}/${results.length} checks passed`);
console.log(`console messages: ${allConsole.length}, page errors: ${allPageErrors.length}`);
console.log(`report: ${resolve(SHOT_DIR, "catchup-audit-report.json")}`);
console.log(`screenshots:\n${report.screenshots.map((p) => `  ${p}`).join("\n")}`);
process.exit(results.some((r) => r.status === "FAIL") ? 1 : 0);
