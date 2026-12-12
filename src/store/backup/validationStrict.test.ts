import { compressToEncodedURIComponent } from "lz-string";
import { describe, expect, it } from "vitest";
import { importBackup } from "../db";
import {
  isRegisteredStorageKey,
  storageValueError,
  validateStorageValue,
} from "./registry";
import { BACKUP_FORMAT, type SysCraftBackup } from "./schema";

function backup(localStorage: Record<string, string>): SysCraftBackup {
  const timestamp = "2026-01-01T00:00:00.000Z";
  return {
    format: BACKUP_FORMAT,
    exportedAt: timestamp,
    indexedDb: {
      blueprints: [],
      customResources: [],
      fsrsCards: [],
      labProgress: [],
      simRecordings: [],
    },
    localStorage,
  };
}

describe("semantic validation of every backed-up key", () => {
  it("validates compressed canvas scenes through the bounded scene codec", () => {
    const scene = { version: 1, nodes: [], edges: [], sceneName: "Compressed" };
    const compressed = compressToEncodedURIComponent(JSON.stringify(scene));
    expect(validateStorageValue("syscraft-canvas-v1", compressed)).toBe(true);

    const wrapper = JSON.stringify({ state: { nodes: [], edges: [], sceneName: "Wrapped" }, version: 1 });
    expect(validateStorageValue("syscraft-canvas-v1", wrapper)).toBe(true);

    const invalid = compressToEncodedURIComponent(JSON.stringify({ version: 1, nodes: "not-an-array", edges: [] }));
    expect(validateStorageValue("syscraft-canvas-v1", invalid)).toBe(false);
    expect(storageValueError("syscraft-canvas-v1", invalid)).toContain("canvas autosave");

    // Bounded codec rejects a small fragment that expands past the decoded cap.
    const zipBomb = compressToEncodedURIComponent(
      JSON.stringify({ version: 1, nodes: [], edges: [], sceneName: "x".repeat(1_100_000) }),
    );
    expect(zipBomb.length).toBeLessThan(20_000);
    expect(validateStorageValue("syscraft-canvas-v1", zipBomb)).toBe(false);
  });

  it("rejects unregistered owned keys", () => {
    expect(isRegisteredStorageKey("syscraft.practice.settings")).toBe(true);
    expect(isRegisteredStorageKey("syscraft.future.setting")).toBe(false);
    expect(validateStorageValue("syscraft.future.setting", "anything")).toBe(false);
    expect(storageValueError("syscraft.future.setting", "anything")).toContain("unregistered");
  });

  it("import rejects unregistered keys before mutation", async () => {
    const result = await importBackup(JSON.stringify(backup({ "syscraft.unregistered.key": "value" })));
    expect(result.ok).toBe(false);
    expect(result.error).toContain("unregistered");
  });

  it("enforces canvas preference enums and numeric ranges", () => {
    const valid = {
      showParticles: true,
      particleDensity: 1,
      showMinimap: true,
      showGrid: true,
      gridStyle: "dots",
      snapToGrid: false,
      snapGridSize: 16,
      edgeStyle: "smoothstep",
      animations: true,
      sketchy: false,
      theme: "brass",
    };
    expect(validateStorageValue("syscraft.canvas.prefs", JSON.stringify(valid))).toBe(true);

    for (const [field, value] of [
      ["gridStyle", "rainbow"],
      ["edgeStyle", "curvy"],
      ["theme", "neon"],
      ["particleDensity", 5],
      ["particleDensity", 0],
      ["snapGridSize", 7],
    ] as const) {
      expect(validateStorageValue("syscraft.canvas.prefs", JSON.stringify({ ...valid, [field]: value }))).toBe(false);
    }
    expect(validateStorageValue("syscraft.canvas.presets", JSON.stringify([{ id: "p", name: "P", prefs: { theme: "neon" } }]))).toBe(false);
  });

  it("enforces ranges on other structured keys", () => {
    expect(validateStorageValue("syscraft.practice.settings", JSON.stringify({ dailyCap: 500 }))).toBe(false);
    expect(validateStorageValue("syscraft.practice.settings", JSON.stringify({ dailyCap: 20.5 }))).toBe(false);
    expect(validateStorageValue("syscraft.practice.settings", JSON.stringify({ dailyCap: 20, catchUpMode: false }))).toBe(true);
    expect(validateStorageValue("syscraft.play.scores", JSON.stringify({ m1: { modeId: "m1", bestScore: 120, bestAt: "2026-01-01T00:00:00.000Z", plays: 1 } }))).toBe(false);
    expect(validateStorageValue("syscraft.incidentScores", JSON.stringify([{ scenarioId: "s", score: -1, mttrSeconds: 0, peakErrorRate: 0, peakP99Ms: 0, budgetSpentUsd: 0, won: false }]))).toBe(false);
  });
});
