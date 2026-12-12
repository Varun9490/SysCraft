import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function source(path: string): string {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

describe("simulation transport and disclosure contracts", () => {
  it("routes Space through state-retaining pause/resume instead of destructive stop", () => {
    const toolbar = source("src/components/canvas/FloatingToolbar.tsx");
    const toggle = toolbar.slice(toolbar.indexOf("const toggleRunning"), toolbar.indexOf("const injectChaos"));
    expect(toggle).toContain("sim.pauseSimulation()");
    expect(toggle).toContain("sim.resumeSimulation()");
    expect(toggle).not.toContain("sim.stopSimulation()");
    expect(toolbar).toContain('[space] run/pause');
  });

  it("exposes synchronized -1/+1 DVR controls and the demo-model disclaimer", () => {
    const workspace = source("src/components/workspace/CleanWorkspaceShell.tsx");
    expect(workspace).toContain("Demo model, not a benchmark");
    expect(workspace).toContain("stepBackSimulation()");
    expect(workspace).toContain("stepSimulation(1)");
    expect(workspace).toContain("accepted req/s");
  });

  it("keeps destructive reset separate from the transport pause", () => {
    const workspace = source("src/components/workspace/CleanWorkspaceShell.tsx");
    const transportStart = workspace.indexOf("const toggleTransport");
    const transport = workspace.slice(transportStart, workspace.indexOf("const tabs:", transportStart));
    expect(transport).toContain("sim.pauseSimulation()");
    expect(transport).not.toContain("sim.stopSimulation()");
    expect(workspace).toContain('onClick={() => useSimStore.getState().stopSimulation()}');
  });
});

describe("synthetic X-Ray and postmortem wording", () => {
  it("labels X-Ray traces/packets as synthetic and renders all timing components", () => {
    const xray = source("src/components/telemetry/PacketXRayDrawer.tsx");
    expect(xray).toContain("Synthetic trace and packet evidence");
    expect(xray).toContain("not a benchmark");
    expect(xray).toContain("network / queue / service");
    expect(xray).toContain("Replay-faithful drop evidence");
    expect(xray).toContain("Successful and failed packets are");
  });

  it("labels the postmortem as a synthetic demo report", () => {
    const postmortem = source("src/components/telemetry/PostMortemModal.tsx");
    expect(postmortem).toContain("Demo model, not a benchmark");
    expect(postmortem).toContain("synthetic report generated from simulated traces, packets, and telemetry");
  });
});
