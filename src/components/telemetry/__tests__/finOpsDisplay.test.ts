import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = (relative: string): string => readFileSync(resolve(process.cwd(), relative), "utf8");

describe("FinOps display wiring", () => {
  const hud = source("src/components/telemetry/FinOpsHud.tsx");
  const panel = source("src/components/canvas/CostAnalysisPanel.tsx");

  it("surfaces the canonical egress caption in both UI cards", () => {
    for (const text of [hud, panel]) {
      expect(text).toContain("egressNote(cost.egress)");
      expect(text).toContain("note: egressCaption");
      // The caption is rendered inside the card, not merely computed.
      expect(text).toContain("{card.note && (");
      expect(text).toContain("{card.note}");
    }
    expect(hud).toContain('k: "Cross-AZ / region"');
    expect(panel).toContain('k: "Cross-AZ / egress"');
    // Unmeasured edges must remain absent from the measured map, otherwise the
    // fallback flag can never become true in either card.
    for (const text of [hud, panel]) {
      expect(text).toContain("const measured = edgeFlows[edge.id]?.rps");
      expect(text).toContain("Number.isFinite(measured)");
    }
  });

  it("renders the axis label under every bar and marks not-scored axes explicitly", () => {
    expect(panel).toContain("{axis.label}");
    expect(panel).toContain("axis.notScored");
    expect(panel).toContain("not scored");
    expect(hud).toContain("not scored");
    expect(hud).toContain("notScored={gauge.latency.notScored}");
    expect(hud).toContain("notScored={gauge.resilience.notScored}");
    expect(hud).toContain("notScored={gauge.cost.notScored}");
  });
});
