import { describe, expect, it } from "vitest";
import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from "lz-string";
import { boundedDecompressFromEncodedURIComponent } from "../boundedLz";

describe("bounded LZ-string URI decoder", () => {
  it("matches upstream lz-string output for normal payloads", () => {
    const payloads = [
      "hello world",
      JSON.stringify({ version: 1, nodes: [{ id: "n1", label: "Gateway" }], edges: [] }),
      "a".repeat(20_000),
      "Ω≈é — 日本語 🚀".repeat(200),
      "",
    ];
    for (const payload of payloads) {
      const encoded = compressToEncodedURIComponent(payload);
      const bounded = boundedDecompressFromEncodedURIComponent(encoded, 400_000);
      expect(bounded.ok).toBe(true);
      expect(bounded.text).toBe(decompressFromEncodedURIComponent(encoded) ?? "");
      expect(bounded.text).toBe(payload);
    }
  });

  it("aborts a zip bomb before materialising the expanded output", () => {
    const bomb = compressToEncodedURIComponent("A".repeat(1_000_000));
    const full = decompressFromEncodedURIComponent(bomb) ?? "";
    expect(full.length).toBeGreaterThan(400_000);
    expect(bomb.length).toBeLessThan(32_000);

    const bounded = boundedDecompressFromEncodedURIComponent(bomb, 400_000);
    expect(bounded.ok).toBe(false);
    expect(bounded.reason).toBe("too-large");
    expect(bounded.text).toBeUndefined();
  });

  it("rejects truncated and empty fragments safely", () => {
    expect(boundedDecompressFromEncodedURIComponent("", 100).reason).toBe("empty");
    expect(boundedDecompressFromEncodedURIComponent("not-lz-string!!", 100).ok).toBe(false);
    expect(boundedDecompressFromEncodedURIComponent(compressToEncodedURIComponent("abc").slice(0, 2), 100).ok).toBe(false);
  });
});
