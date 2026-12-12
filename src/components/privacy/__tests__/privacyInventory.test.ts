import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { BUILTIN_FEEDS } from "@/data/catchup/feeds";

/**
 * P5-02 regression guard. The copy is checked against the integrated Catch Up
 * code, not against a hard-coded copy of the host list: adding a built-in feed
 * or changing the Gemini key transport must fail here until /privacy catches up.
 */
function source(path: string): string {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

const page = source("src/components/privacy/PrivacyPageContent.tsx");
const geminiTransport = source("src/lib/catchup/ai/gemini.ts");
const fallbackImpl = source("src/lib/catchup/ai/index.ts");

describe("P5-02 — privacy inventory covers Catch Up stores", () => {
  it("names the Catch Up IndexedDB database, localStorage prefix, and native preference store", () => {
    for (const token of [
      "catchup-db",
      "catchup:v1:",
      "Capacitor Preferences",
      "@capacitor/preferences",
      "catchup:v1:settings",
      "catchup:v1:feedPosts",
    ]) {
      expect(page, `copy must disclose ${token}`).toContain(token);
    }
  });

  it("says Catch Up credentials/settings are separate from the main backup and wipe", () => {
    expect(page).toContain("outside the main backup and Delete all local data flow");
    expect(page).toContain("no unified delete control");
  });
});

describe("P5-02 — privacy inventory covers Catch Up network paths", () => {
  it("names every built-in RSS host derived from feeds.ts", () => {
    expect(BUILTIN_FEEDS).toHaveLength(11);
    for (const feed of BUILTIN_FEEDS) {
      const host = new URL(feed.url).hostname;
      expect(page, `copy must disclose feed host ${host}`).toContain(host);
    }
    expect(page).toContain("http://highscalability.com/feed");
    expect(page).toContain("custom URL");
  });

  it("discloses the Cloudflare Workers AI proxy, headers, and host", () => {
    for (const token of [
      "api.cloudflare.com",
      "Authorization: Bearer",
      "X-CatchUp-Key",
      "proxy URL",
      "client/v4/accounts/{accountId}/ai/run/{model}",
    ]) {
      expect(page, `copy must disclose ${token}`).toContain(token);
    }
  });

  it("describes the Gemini credential placement used by the current code", () => {
    expect(page).toContain("generativelanguage.googleapis.com");
    if (/x-goog-api-key/.test(geminiTransport)) {
      // Parallel Catch Up fix moved the key into the header: describe header-only.
      expect(page).toContain("x-goog-api-key");
      expect(page).not.toMatch(/current build places your Google API key in the request URL query/);
    } else {
      expect(geminiTransport).toContain("?key=");
      expect(page).toContain("?key=");
      expect(page).toContain("request URL query");
      expect(page).toContain("exception to the header-only rule");
    }
  });

  it("discloses the automatic provider fallback in one user action", () => {
    expect(fallbackImpl).toContain("withFallback");
    expect(page).toContain("automatically retries the other configured provider");
    expect(page).toContain("Gemini ↔ Cloudflare");
    expect(page).toContain("two credentialed requests");
    expect(page).toContain("no AI request runs on mount");
  });

  it("pins explicit invocation for both AI engines", () => {
    for (const token of [
      "Ask reviewer",
      "Sync feeds",
      "Test connection",
      "Generate with selected provider",
    ]) {
      expect(page, `copy must pin explicit trigger ${token}`).toContain(token);
    }
  });
});

describe("P5-02 — existing accurate disclosures survive", () => {
  it("keeps the WebLLM, speech, loopback, signaling, and NVD disclosures", () => {
    for (const token of [
      "HuggingFace CDN",
      "Web Speech Recognition",
      "SpeechSynthesis",
      "127.0.0.1:8787/review",
      "signaling.yjs.dev",
      "services.nvd.nist.gov",
      "syscraft.byok",
      "no accounts, no tracking pixels, and no analytics beacons",
      "no backend is mandatory",
    ]) {
      expect(page, `copy must retain ${token}`).toContain(token);
    }
  });

  it("qualifies the exhaustive-inventory claim instead of overstating it", () => {
    expect(page).not.toContain("every store we touch, every host we can reach");
    expect(page).toContain("including the Catch Up feature");
    expect(page).toMatch(/not to assert that no\s+path can ever be missed/);
    expect(page).toContain("treat it as a bug");
  });

  it("updates the source-of-truth comment to include Catch Up files", () => {
    for (const token of [
      "lib/catchup/db.ts",
      "lib/catchup/native.ts",
      "lib/catchup/rss.ts",
      "data/catchup/feeds.ts",
      "cloudflare-worker/catchup-ai-proxy.js",
    ]) {
      expect(page, `source comment must list ${token}`).toContain(token);
    }
  });
});
