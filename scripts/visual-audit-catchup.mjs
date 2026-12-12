/**
 * Read-only visual audit of Catch Up architecture diagrams in the static export.
 * Run: node scripts/serve-out.mjs  (port 3210), then node scripts/visual-audit-catchup.mjs
 * Screenshots + JSON land in tests/screenshots/. No src/** changes.
 */
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const BASE = "http://127.0.0.1:3210";
const SHOT = resolve("tests/screenshots");
mkdirSync(SHOT, { recursive: true });

const MOBILE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };
const report = { base: BASE, mobile: {}, desktop: {}, articles: [] };
const errors = [];

const measureInPage = () => {
  const r2 = (n) => Math.round(n * 10) / 10;
  const box = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r2(r.x), y: r2(r.y), w: r2(r.width), h: r2(r.height), right: r2(r.right), bottom: r2(r.bottom) };
  };
  const cssPx = (el) => (el ? parseFloat(getComputedStyle(el).fontSize) : null);
  const intersect = (a, b) => {
    if (!a || !b) return { overlap: false, area: 0, iw: 0, ih: 0 };
    const iw = Math.min(a.right, b.right) - Math.max(a.x, b.x);
    const ih = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y);
    const overlap = iw > 0.5 && ih > 0.5;
    return { overlap, area: overlap ? r2(iw * ih) : 0, iw: r2(Math.max(iw, 0)), ih: r2(Math.max(ih, 0)) };
  };

  const rf = document.querySelector(".react-flow");
  const vp = document.querySelector(".react-flow__viewport");
  const rawTransform = vp ? vp.style.transform || getComputedStyle(vp).transform : null;
  let scale = null;
  if (vp && rawTransform) {
    const m = rawTransform.match(/scale\(\s*([-\d.]+)\s*\)/);
    if (m) scale = Number(m[1]);
    else {
      try { scale = new DOMMatrixReadOnly(getComputedStyle(vp).transform).a; } catch { /* ignore */ }
    }
  }

  const heading = Array.from(document.querySelectorAll("p")).find((el) =>
    /02\s*·\s*Architecture canvas/i.test(el.textContent ?? ""),
  );
  const scroller = heading?.closest(".overflow-y-auto") ?? null;
  const section = heading?.parentElement?.parentElement ?? null;

  const nodes = Array.from(document.querySelectorAll(".react-flow__node")).map((el, i) => {
    const card = el.firstElementChild;
    const titleEl = el.querySelector("p");
    const spans = Array.from(el.querySelectorAll("span"));
    const textEls = Array.from(el.querySelectorAll("p, span")).filter((e) => (e.textContent ?? "").trim());
    const clipped = textEls
      .filter((e) => e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1)
      .map((e) => ({
        text: (e.textContent ?? "").trim().slice(0, 40),
        scrollWidth: e.scrollWidth,
        clientWidth: e.clientWidth,
        fontSize: cssPx(e),
        overflowX: getComputedStyle(e).overflowX,
      }));
    const cardBox = box(card) ?? box(el);
    const overflowing = textEls
      .filter((e) => {
        const b = box(e);
        return b && cardBox && (b.right > cardBox.right + 1 || b.left < cardBox.left - 1);
      })
      .map((e) => ({ text: (e.textContent ?? "").trim().slice(0, 40), box: box(e) }));
    const titlePx = cssPx(titleEl);
    return {
      i,
      id: el.getAttribute("data-id"),
      title: (titleEl?.textContent ?? "").trim(),
      box: box(el),
      cardBox,
      titleFontSize: titlePx,
      kindFontSize: cssPx(spans[0]),
      metricFontSize: spans[1] ? cssPx(spans[1]) : null,
      renderedTitlePx: scale && titlePx ? r2(titlePx * scale) : null,
      renderedKindPx: scale && spans[0] ? r2(cssPx(spans[0]) * scale) : null,
      cardScrollHeight: card?.scrollHeight ?? null,
      cardClientHeight: card?.clientHeight ?? null,
      titleScrollHeight: titleEl?.scrollHeight ?? null,
      titleClientHeight: titleEl?.clientHeight ?? null,
      clipped,
      overflowing,
    };
  });

  const edges = Array.from(document.querySelectorAll(".react-flow__edge")).map((el, i) => {
    const label = el.querySelector(".react-flow__edge-text");
    const path = el.querySelector(".react-flow__edge-path");
    const labelStyle = label ? getComputedStyle(label) : null;
    const labelVisible = Boolean(
      labelStyle &&
      labelStyle.visibility !== "hidden" &&
      labelStyle.display !== "none" &&
      Number(labelStyle.opacity) > 0.05 &&
      (label?.textContent ?? "").trim(),
    );
    const fontPx = labelVisible ? cssPx(label) : null;
    return {
      i,
      id: el.getAttribute("data-id"),
      label: (label?.textContent ?? "").trim(),
      labelVisible,
      box: box(el),
      labelBox: labelVisible ? box(label) : null,
      pathLen: (path?.getAttribute("d") ?? "").length,
      labelFontSize: fontPx,
      renderedLabelPx: scale && fontPx ? r2(fontPx * scale) : null,
    };
  });

  const nodeNode = [];
  for (let a = 0; a < nodes.length; a += 1) {
    for (let b = a + 1; b < nodes.length; b += 1) {
      const o = intersect(nodes[a].box, nodes[b].box);
      if (o.overlap) nodeNode.push({ a, b, aTitle: nodes[a].title, bTitle: nodes[b].title, ...o });
    }
  }
  const nodeEdge = [];
  const nodeLabelOverlap = [];
  for (const n of nodes) {
    for (const e of edges) {
      const o = intersect(n.box, e.box);
      if (o.overlap && o.area > 4) nodeEdge.push({ node: n.i, edge: e.i, nodeTitle: n.title, edgeLabel: e.label, ...o });
      const ol = intersect(n.box, e.labelBox);
      if (ol.overlap && ol.area > 4) nodeLabelOverlap.push({ node: n.i, edge: e.i, nodeTitle: n.title, edgeLabel: e.label, ...ol });
    }
  }
  // Bounding boxes of smoothstep edges are huge and misleading; sample the
  // actual SVG path and test whether it passes through a node card interior.
  const pathCrossings = [];
  edges.forEach((edge) => {
    const path = document.querySelectorAll(".react-flow__edge-path")[edge.i];
    if (!path) return;
    let len = 0;
    try { len = path.getTotalLength(); } catch { return; }
    const ctm = path.getScreenCTM();
    if (!ctm || !len) return;
    const samples = Math.min(240, Math.max(30, Math.floor(len / 3)));
    const hits = new Map();
    for (let s = 0; s <= samples; s += 1) {
      const t = s / samples;
      if (t < 0.08 || t > 0.92) continue; // ignore handle endpoints
      const pt = path.getPointAtLength(len * t);
      const screen = new DOMPoint(pt.x, pt.y).matrixTransform(ctm);
      nodes.forEach((n) => {
        const b = n.cardBox;
        if (!b) return;
        if (screen.x > b.x + 1 && screen.x < b.right - 1 && screen.y > b.y + 1 && screen.y < b.bottom - 1) {
          hits.set(n.i, (hits.get(n.i) ?? 0) + 1);
        }
      });
    }
    hits.forEach((count, nodeIndex) => {
      pathCrossings.push({
        edge: edge.i,
        edgeLabel: edge.label,
        node: nodeIndex,
        nodeTitle: nodes[nodeIndex].title,
        sampledHits: count,
      });
    });
  });

  const badgePill = Array.from(document.querySelectorAll("span"))
    .find((el) => /nodes · pinch to zoom/i.test(el.textContent ?? ""))?.parentElement ?? null;
  const legendPill = Array.from(document.querySelectorAll("span"))
    .find((el) => /bottleneck hop/i.test(el.textContent ?? ""))?.parentElement ?? null;
  const pillOverlaps = [];
  [["badge", badgePill], ["legend", legendPill]].forEach(([name, pill]) => {
    const pb = box(pill);
    if (!pb) return;
    nodes.forEach((n) => {
      const o = intersect(pb, n.cardBox);
      if (o.overlap && o.area > 4) pillOverlaps.push({ pill: name, node: n.i, nodeTitle: n.title, ...o });
    });
  });

  const rfBox = box(rf);
  const outsideCanvas = nodes
    .filter((n) => n.box && rfBox && (n.box.x < rfBox.x - 1 || n.box.right > rfBox.right + 1 || n.box.y < rfBox.y - 1 || n.box.bottom > rfBox.bottom + 1))
    .map((n) => ({ i: n.i, title: n.title, box: n.box }));

  const stepLabel = Array.from(document.querySelectorAll("span")).find((el) => /^Step \d+\/\d+$/.test((el.textContent ?? "").trim()));
  const badge = Array.from(document.querySelectorAll("span")).find((el) => /nodes · pinch to zoom/i.test(el.textContent ?? ""));

  return {
    viewport: { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio },
    articleTitle: document.querySelector(".cu-no-scrollbar h1")?.textContent?.trim() ?? null,
    badge: (badge?.textContent ?? "").trim(),
    step: (stepLabel?.textContent ?? "").trim(),
    canvas: { box: box(rf), wrapperBox: box(rf?.parentElement), rawViewportTransform: rawTransform, scale },
    scroller: { box: box(scroller), scrollTop: scroller?.scrollTop ?? null, scrollHeight: scroller?.scrollHeight ?? null, clientHeight: scroller?.clientHeight ?? null },
    section: { box: box(section), canvasFullyVisible: Boolean(rfBox && box(scroller) && rfBox.y >= box(scroller).y - 1 && rfBox.bottom <= box(scroller).bottom + 1) },
    nodes,
    edges,
    overlap: { nodeNode, nodeEdgeCount: nodeEdge.length, nodeEdge: nodeEdge.slice(0, 12), edgeLabelOnNodeCount: nodeLabelOverlap.length, edgeLabelOnNode: nodeLabelOverlap.slice(0, 12) },
    outsideCanvas,
    pathCrossings,
    pillOverlaps,
    staleLandscapeHintCount: Array.from(document.querySelectorAll("*")).filter(
      (el) => el.children.length === 0 && /Rotate to landscape/i.test(el.textContent ?? ""),
    ).length,
    expandedHint: Array.from(document.querySelectorAll("*"))
      .filter((el) => el.children.length === 0 && /Tap any node for details/i.test(el.textContent ?? ""))
      .map((el) => (el.textContent ?? "").trim()),
  };
};

async function dismissShell(page) {
  const btn = page.getByRole("button", { name: "Dismiss suggestions" });
  if (await btn.isVisible().catch(() => false)) await btn.click();
}

async function scrollToArchitecture(page) {
  const result = await page.evaluate(() => {
    const heading = Array.from(document.querySelectorAll("p")).find((el) =>
      /02\s*·\s*Architecture canvas/i.test(el.textContent ?? ""),
    );
    if (!heading) return { ok: false, reason: "heading not found" };
    const section = heading.parentElement?.parentElement;
    section?.scrollIntoView({ block: "start", behavior: "instant" });
    return { ok: true };
  });
  if (!result.ok) throw new Error(result.reason);
  await page.waitForTimeout(700);
}

/** The swiped-away card stays in the DOM (translateX(620px)); pick the live top card. */
async function topCard(page) {
  const index = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll("article"));
    return cards.findIndex((el) => {
      const r = el.getBoundingClientRect();
      return (
        getComputedStyle(el).pointerEvents !== "none" &&
        r.x > -5 && r.right < window.innerWidth + 5 && r.width > 100
      );
    });
  });
  if (index < 0) throw new Error("no interactive top card found");
  return page.locator("article").nth(index);
}

async function openArticle(page) {
  const card = await topCard(page);
  await card.waitFor({ state: "visible", timeout: 10000 });
  await card.click(); // real tap on the current top card of the deck
  await page.getByText(/Architecture canvas/).first().waitFor({ state: "visible", timeout: 15000 });
  await page.waitForTimeout(900);
  await scrollToArchitecture(page);
}

/** Advance the stacked deck by swiping the top card away (right = learned). */
async function swipeTopCardAway(page) {
  const card = await topCard(page);
  await card.waitFor({ state: "visible", timeout: 10000 });
  const b = await card.boundingBox();
  if (!b) throw new Error("top card has no bounding box");
  const startX = Math.max(70, Math.round(b.x + 50));
  const endX = Math.min(MOBILE.width - 40, startX + 190);
  const y = Math.round(b.y + Math.min(b.height / 2, 250));
  await page.mouse.move(startX, y);
  await page.mouse.down();
  for (let i = 1; i <= 14; i += 1) {
    await page.mouse.move(startX + ((endX - startX) * i) / 14, y + (i % 2 ? 1 : 0));
  }
  await page.mouse.up();
  await page.waitForTimeout(700);
}

async function closeArticle(page) {
  await page.getByRole("button", { name: "Back to feed" }).click();
  await page.locator(".absolute.inset-0.z-50").first().waitFor({ state: "detached", timeout: 10000 });
  await page.waitForTimeout(300);
}

function summarize(label, m) {
  const nodeTitles = m.nodes.map((n) => `${n.title}(${n.titleFontSize}px→${n.renderedTitlePx}px)`);
  const visibleLabels = m.edges.filter((e) => e.labelVisible);
  const edgeFonts = [...new Set(visibleLabels.map((e) => `${e.labelFontSize}px→${e.renderedLabelPx}px`))];
  return {
    label,
    article: m.articleTitle,
    badge: m.badge,
    step: m.step,
    viewport: m.viewport,
    canvasBox: m.canvas.box,
    transform: m.canvas.rawViewportTransform,
    scale: m.canvas.scale,
    scroller: m.scroller,
    canvasFullyVisible: m.section.canvasFullyVisible,
    nodeCount: m.nodes.length,
    edgeCount: m.edges.length,
    nodeBoxes: m.nodes.map((n) => ({ i: n.i, title: n.title, box: n.box, cardBox: n.cardBox })),
    nodeTitles,
    nodeFontSizes: {
      title: [...new Set(m.nodes.map((n) => n.titleFontSize))],
      kind: [...new Set(m.nodes.map((n) => n.kindFontSize))],
      metric: [...new Set(m.nodes.filter((n) => n.metricFontSize).map((n) => n.metricFontSize))],
      renderedTitle: [...new Set(m.nodes.map((n) => n.renderedTitlePx))],
      renderedKind: [...new Set(m.nodes.map((n) => n.renderedKindPx))],
    },
    edgeFontSizes: edgeFonts,
    visibleEdgeLabelCount: visibleLabels.length,
    edgeLabels: visibleLabels.map((e) => ({ label: e.label, size: e.labelFontSize, rendered: e.renderedLabelPx, box: e.labelBox })),
    nodeNodeOverlaps: m.overlap.nodeNode,
    nodeEdgeOverlapCount: m.overlap.nodeEdgeCount,
    nodeEdgeOverlapSample: m.overlap.nodeEdge,
    edgeLabelOnNodeCount: m.overlap.edgeLabelOnNodeCount,
    edgeLabelOnNodeSample: m.overlap.edgeLabelOnNode,
    cardOverflow: m.nodes
      .filter((n) => n.cardScrollHeight !== null && n.cardScrollHeight > n.cardClientHeight + 1)
      .map((n) => ({ node: n.title, scrollHeight: n.cardScrollHeight, clientHeight: n.cardClientHeight })),
    clippedText: m.nodes.flatMap((n) => n.clipped.map((c) => ({ node: n.title, ...c }))),
    overflowingText: m.nodes.flatMap((n) => n.overflowing.map((c) => ({ node: n.title, ...c }))),
    nodesOutsideCanvas: m.outsideCanvas,
    pathCrossings: m.pathCrossings,
    pillOverlaps: m.pillOverlaps,
    staleLandscapeHintCount: m.staleLandscapeHintCount,
    expandedHint: m.expandedHint,
  };
}

function printSummary(s) {
  console.log(`\n=== ${s.label} ===`);
  console.log(`article: ${s.article}`);
  console.log(`viewport: ${JSON.stringify(s.viewport)}`);
  console.log(`canvas box: ${JSON.stringify(s.canvasBox)}; transform=${s.transform}; scale=${s.scale}`);
  console.log(`scroller: ${JSON.stringify(s.scroller)}; canvasFullyVisible=${s.canvasFullyVisible}`);
  console.log(`nodes=${s.nodeCount} edges=${s.edgeCount} badge="${s.badge}" step="${s.step}"`);
  console.log(`node boxes: ${JSON.stringify(s.nodeBoxes)}`);
  console.log(`node font sizes: ${JSON.stringify(s.nodeFontSizes)}`);
  console.log(`edge label fonts (visible: ${s.visibleEdgeLabelCount}): ${JSON.stringify(s.edgeFontSizes)}`);
  console.log(`edge labels: ${JSON.stringify(s.edgeLabels)}`);
  console.log(`node-node overlaps: ${s.nodeNodeOverlaps.length} ${JSON.stringify(s.nodeNodeOverlaps)}`);
  console.log(`node-edge overlaps(area>4): ${s.nodeEdgeOverlapCount} sample=${JSON.stringify(s.nodeEdgeOverlapSample)}`);
  console.log(`edge-label-on-node overlaps: ${s.edgeLabelOnNodeCount} sample=${JSON.stringify(s.edgeLabelOnNodeSample)}`);
  console.log(`card scrollHeight>clientHeight: ${s.cardOverflow.length} ${JSON.stringify(s.cardOverflow)}`);
  console.log(`clipped text: ${JSON.stringify(s.clippedText)}`);
  console.log(`overflowing text: ${JSON.stringify(s.overflowingText)}`);
  console.log(`nodes outside canvas: ${JSON.stringify(s.nodesOutsideCanvas)}`);
  console.log(`path-through-card crossings: ${s.pathCrossings.length} ${JSON.stringify(s.pathCrossings.slice(0, 12))}`);
  console.log(`pill overlays on cards: ${s.pillOverlaps.length} ${JSON.stringify(s.pillOverlaps)}`);
  console.log(`stale landscape hint count: ${s.staleLandscapeHintCount}; expanded hint: ${JSON.stringify(s.expandedHint)}`);
}

const browser = await chromium.launch({ headless: true });
try {
  // ---------------- MOBILE ----------------
  const mctx = await browser.newContext({ viewport: MOBILE, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  const page = await mctx.newPage();
  page.on("pageerror", (e) => errors.push(`mobile pageerror: ${e.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`mobile console.error: ${msg.text()}`);
  });
  const resp = await page.goto(`${BASE}/catchup.html`, { waitUntil: "domcontentloaded", timeout: 30000 });
  if (!resp?.ok()) throw new Error(`HTTP ${resp?.status()}`);
  await page.getByText("Catch Up", { exact: true }).first().waitFor({ state: "visible", timeout: 15000 });
  await dismissShell(page);

  for (let i = 0; i < 3; i += 1) {
    if (i > 0) await swipeTopCardAway(page);
    await openArticle(page);
    const raw = await page.evaluate(measureInPage);
    const s = summarize(`mobile article ${i + 1}`, raw);
    report.articles.push(s);
    printSummary(s);
    if (i === 0) {
      report.mobile.article1 = s;
      await page.screenshot({ path: resolve(SHOT, "canvas-mobile-audit.png") });
      // Full-screen expanded canvas on mobile; measure again to see if fitView re-runs.
      await page.getByRole("button", { name: "Expand diagram full screen" }).click();
      await page.waitForTimeout(800);
      const expandedRaw = await page.evaluate(measureInPage);
      const expanded = summarize("mobile article 1 EXPANDED", expandedRaw);
      report.mobile.expanded = expanded;
      printSummary(expanded);
      await page.screenshot({ path: resolve(SHOT, "canvas-expanded-audit.png") });
      await page.keyboard.press("Escape");
      await page.waitForTimeout(400);
    }
    await closeArticle(page);
  }
  await mctx.close();

  // ---------------- DESKTOP ----------------
  const dctx = await browser.newContext({ viewport: DESKTOP, deviceScaleFactor: 1 });
  const dpage = await dctx.newPage();
  dpage.on("pageerror", (e) => errors.push(`desktop pageerror: ${e.message}`));
  dpage.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`desktop console.error: ${msg.text()}`);
  });
  await dpage.goto(`${BASE}/catchup.html`, { waitUntil: "domcontentloaded", timeout: 30000 });
  await dpage.getByText("Catch Up", { exact: true }).first().waitFor({ state: "visible", timeout: 15000 });
  await dismissShell(dpage);
  await openArticle(dpage);
  const desktopRaw = await dpage.evaluate(measureInPage);
  const dsum = summarize("desktop article 1", desktopRaw);
  report.desktop.article1 = dsum;
  printSummary(dsum);
  await dpage.screenshot({ path: resolve(SHOT, "canvas-desktop-audit.png") });
  await dctx.close();
} catch (error) {
  report.fatal = error instanceof Error ? error.stack ?? error.message : String(error);
  console.error("FATAL:", report.fatal);
} finally {
  await browser.close();
}

report.errors = errors;
writeFileSync(resolve(SHOT, "canvas-audit-report.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
console.log("\nErrors:", errors.length ? JSON.stringify(errors, null, 2) : "none");
console.log(`Screenshots: ${resolve(SHOT, "canvas-mobile-audit.png")}, ${resolve(SHOT, "canvas-desktop-audit.png")}, ${resolve(SHOT, "canvas-expanded-audit.png")}`);
console.log(`Report: ${resolve(SHOT, "canvas-audit-report.json")}`);
