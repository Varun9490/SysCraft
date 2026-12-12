import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = (relative: string): string =>
  readFileSync(resolve(process.cwd(), relative), "utf8");

const settings = source("src/components/catchup/settings/SettingsView.tsx");
const gemini = source("src/lib/catchup/ai/gemini.ts");

describe("Catch Up Settings privacy disclosure (P5-01)", () => {
  it("drops the absolute 'never leave this device' claim", () => {
    expect(settings).not.toMatch(/never leave this device/i);
    expect(settings).not.toMatch(/credentials and progress never leave/i);
  });

  it("states the conditional local-first rule where the settings live", () => {
    expect(settings).toMatch(/cards, notes and progress stay on this device/i);
    expect(settings).toMatch(
      /credentials stay here too\s+unless you use the optional AI actions or RSS sync/i,
    );
    expect(settings).toMatch(/those contact the hosts\s+you\s+configure/i);
  });

  it("discloses what leaves the device for each opt-in action", () => {
    expect(settings).toMatch(/Check connection and Generate are the only things that send data/i);
    expect(settings).toContain("x-goog-api-key");
    expect(settings).toContain("Authorization: Bearer");
    expect(settings).toContain("api.cloudflare.com");
    expect(settings).toMatch(/A fallback also contacts the other host/i);
    expect(settings).toMatch(/Sync now fetches the enabled feed URLs on demand/i);
  });

  it("describes the Cloudflare proxy secret accurately (browser header vs Worker secret)", () => {
    expect(settings).toContain("X-CatchUp-Key");
    expect(settings).toContain("CATCHUP_PROXY_SECRET");
    expect(settings).toMatch(/forwards the token to `api\.cloudflare\.com`/i);
  });

  it("pins the Gemini transport contract that backs the disclosure", () => {
    expect(gemini).not.toMatch(/\?key=/);
    expect(gemini).toContain('"x-goog-api-key": settings.geminiApiKey');
  });
});
