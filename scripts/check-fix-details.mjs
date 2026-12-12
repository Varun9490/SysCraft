import { chromium } from "playwright";

const browser = await chromium.launch({ headless: true });
const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const page = await mobile.newPage();
await page.goto("http://127.0.0.1:3210/catchup.html", { waitUntil: "domcontentloaded" });
await page.getByText("Catch Up", { exact: true }).first().waitFor();
await page.locator('nav[aria-label="Primary"]').getByRole("button", { name: "Settings", exact: true }).click();
await page.getByText("AI engine", { exact: true }).first().waitFor();
console.log(
  "dark labels:",
  await page.evaluate(() =>
    Array.from(document.querySelectorAll('nav[aria-label="Primary"] button')).map((b) => ({
      text: b.textContent.trim(),
      color: getComputedStyle(b).color,
      cls: b.className,
    })),
  ),
);
await page.getByRole("button", { name: "light theme" }).click();
await page.waitForTimeout(300);
await page.waitForTimeout(1200);
await page.screenshot({ path: "tests/screenshots/catchup-settings-light-settled.png" });
console.log(
  await page.evaluate(() => ({
    theme: document.querySelector(".catchup-root")?.getAttribute("data-theme"),
    labels: Array.from(document.querySelectorAll('nav[aria-label="Primary"] button')).map((b) => ({
      text: b.textContent.trim(),
      color: getComputedStyle(b).color,
      active: b.getAttribute("aria-current") === "page",
    })),
    textarea: (() => {
      const el = document.querySelector("textarea");
      return el ? { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth } : null;
    })(),
  })),
);
const desktop = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await desktop.goto("http://127.0.0.1:3210/catchup.html", { waitUntil: "domcontentloaded" });
await desktop.getByText("Catch Up", { exact: true }).first().waitFor();
console.log(
  "desktop shell:",
  await desktop.evaluate(() => ({
    launcher: document.querySelectorAll("[data-utility-launcher]").length,
    triage: document.querySelectorAll('aside[aria-label="Choose a starting point"]').length,
  })),
);
await browser.close();
