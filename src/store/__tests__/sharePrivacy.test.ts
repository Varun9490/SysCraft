import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { SHARE_PRIVACY_WARNING, withSharePrivacyWarning } from "../canvasPersistence";

const source = (relative: string) => readFileSync(resolve(process.cwd(), relative), "utf8");

describe("persistent share privacy warning", () => {
  it("uses one exact, unencrypted-link warning for every share surface", () => {
    expect(SHARE_PRIVACY_WARNING).toBe(
      "Not encrypted — anyone with the URL can read the design; do not include secrets.",
    );
    const announcement = withSharePrivacyWarning("Share link copied (12.4 KB).");
    expect(announcement).toContain(SHARE_PRIVACY_WARNING);
    expect(announcement.startsWith("Share link copied")).toBe(true);
  });

  it("wires the warning into the tools flyout and the /s viewer", () => {
    const toolbar = source("src/components/canvas/FloatingToolbar.tsx");
    const viewer = source("src/components/share/ShareViewer.tsx");
    for (const text of [toolbar, viewer]) {
      expect(text).toContain("SHARE_PRIVACY_WARNING");
      expect(text).toContain("withSharePrivacyWarning");
    }
    // Persistent surfaces, not only transient notices.
    expect(toolbar).toMatch(/role="note"[\s\S]{0,200}SHARE_PRIVACY_WARNING/);
    expect(viewer).toMatch(/role="note"[\s\S]{0,300}SHARE_PRIVACY_WARNING/);
  });

  it("applies shared view settings through the canvas store setters on every import surface", () => {
    for (const file of [
      "src/components/canvas/FloatingToolbar.tsx",
      "src/components/share/ShareViewer.tsx",
      "src/components/platform/settings/LearnerDataPanel.tsx",
    ]) {
      const text = source(file);
      expect(text).toContain("setEdgeStyle(");
      expect(text).toContain("setSemanticZoomLevel(");
    }
  });
});
