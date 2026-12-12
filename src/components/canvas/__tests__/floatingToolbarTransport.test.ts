import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Static regression for the canvas dock transport wiring (SIM-06). The test
 * environment is Node with no DOM, so component behavior is asserted from the
 * owning source instead of mounting React Flow. This file never edits source.
 */
const source = readFileSync(
  resolve(process.cwd(), "src/components/canvas/FloatingToolbar.tsx"),
  "utf8",
);

function callbackBody(name: string): string {
  const start = source.indexOf(`const ${name} = useCallback(`);
  expect(start).toBeGreaterThanOrEqual(0);
  const end = source.indexOf("\n  }, [", start);
  expect(end).toBeGreaterThan(start);
  return source.slice(start, end);
}

describe("SIM-06 — Space is a state-retaining transport control", () => {
  it("pauses/resumes without calling destructive stop", () => {
    const toggle = callbackBody("toggleRunning");
    expect(toggle).toContain("pauseSimulation()");
    expect(toggle).toContain("resumeSimulation()");
    expect(toggle).not.toContain("stopSimulation()");
  });

  it("routes the Space key through that state-retaining toggle", () => {
    expect(source).toMatch(/case " ":[\s\S]{0,200}toggleRunning\(\)/);
  });
});

describe("SIM-06 — share and scene IO stay unchanged", () => {
  it("still builds /s links through the one bounded share codec", () => {
    expect(source).toContain("encodeSceneShare(sceneState())");
    // Regex form keeps this assertion from being discovered as a /s# producer.
    expect(source).toMatch(/\/s#\$\{result\.encoded\}/);
  });

  it("keeps import/export paths on the canvasPersistence helpers", () => {
    expect(source).toContain("buildSceneFileJson(sceneState())");
    expect(source).toContain("parseSceneFileJson(await file.text())");
  });
});

describe("P3-B — canvas red team entry point", () => {
  it("opens the workspace red-team panel from the Tools flyout", () => {
    expect(source).toContain('label="Canvas red team"');
    expect(source).toContain('openWorkspacePanel("redteam")');
  });
});
