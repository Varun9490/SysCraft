import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Node-environment static contracts. The component cannot be mounted here
 * (no DOM), so the explicit-invocation boundary is verified from its source
 * alongside the real mocked-fetch tests in engine/__tests__/aiByokPrivacy.test.ts.
 */
function source(path: string): string {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

const reviewer = source("src/components/workbench/SocraticReviewer.tsx");
const shell = source("src/components/workspace/CleanWorkspaceShell.tsx");
const privacy = source("src/components/privacy/PrivacyPageContent.tsx");

function effectBodies(text: string): string[] {
  const bodies: string[] = [];
  let index = text.indexOf("useEffect(");
  while (index >= 0) {
    const end = text.indexOf("}, []);", index);
    bodies.push(text.slice(index, end >= 0 ? end + 7 : text.length));
    index = text.indexOf("useEffect(", index + 1);
  }
  return bodies;
}

describe("P4-B — reviewer is disabled by default and explicit only", () => {
  it("is a client component that starts disabled", () => {
    expect(reviewer.startsWith("'use client';")).toBe(true);
    expect(reviewer).toContain("useState(false)");
    expect(reviewer).toContain("if (!open) return null;");
  });

  it("never calls fetch directly and invokes the reviewer only from the Ask button", () => {
    expect(reviewer).not.toMatch(/\bfetch\(/);
    const invocations = reviewer.match(/requestStaffQuestions\(/g) ?? [];
    expect(invocations).toHaveLength(1);
    const askStart = reviewer.indexOf("const askReviewer");
    const askEnd = reviewer.indexOf("}, []);", askStart);
    expect(reviewer.slice(askStart, askEnd)).toContain("requestStaffQuestions(");
    for (const effect of effectBodies(reviewer)) {
      expect(effect).not.toContain("requestStaffQuestions(");
    }
  });

  it("treats key entry as local state only and provides an explicit clear-key action", () => {
    expect(reviewer).toContain("onChange={(event) => setApiKey(event.target.value)}");
    expect(reviewer).toMatch(/const handleSaveKey[\s\S]{0,400}validateByokConfig\(/);
    expect(reviewer).toMatch(/const handleClearKey[\s\S]{0,200}clearByokConfig\(\)/);
    expect(reviewer).toContain("onClick={() => void askReviewer()}");
  });

  it("renders loading, error, warning, and question states", () => {
    for (const token of ["status === \"loading\"", "role=\"alert\"", "role=\"status\"", "result.warning", "result.questions.map"]) {
      expect(reviewer).toContain(token);
    }
  });
});

describe("P4-B — Phase 2/3 workspace invariants survive the reviewer wiring", () => {
  it("mounts the opt-in reviewer without owning the Space transport", () => {
    expect(shell).toContain('import { SocraticReviewer } from "@/components/workbench/SocraticReviewer"');
    expect(shell).toContain('panel === "critic" && <SocraticReviewer open onClose={() => setPanel(null)} />');
    expect(shell).not.toContain('case " "');
  });

  it("keeps pause/resume separate from destructive stop", () => {
    const start = shell.indexOf("const toggleTransport");
    const end = shell.indexOf("const running =", start);
    const toggle = shell.slice(start, end);
    expect(toggle).toContain("resumeSimulation()");
    expect(toggle).toContain("pauseSimulation()");
    expect(toggle).not.toContain("stopSimulation()");
    expect(shell).toContain("onClick={() => useSimStore.getState().stopSimulation()}");
  });

  it("keeps the bounded share codec and the Phase 3 red-team entry point", () => {
    expect(shell).toContain("encodeSceneShare(workspaceSceneState())");
    expect(shell).toContain("if (!result.ok || !result.encoded)");
    expect(shell).toContain('panel === "redteam" && <RedTeamPanel');
    expect(shell).not.toMatch(/setNodes\(|setEdges\(/);
  });
});

describe("P4-B — privacy disclosures are accurate", () => {
  it("discloses opt-in provider calls, the explicit invocation, HTTPS endpoints, and local key storage", () => {
    for (const token of [
      "Ask reviewer",
      "background timers",
      "syscraft.byok",
      "HTTPS",
      "Clearing the key",
      "HuggingFace CDN",
      "Web Speech Recognition",
      "SpeechSynthesis",
    ]) {
      expect(privacy, `privacy page must disclose ${token}`).toContain(token);
    }
  });

  it("advertises speech recognition in the route metadata", () => {
    const page = source("src/app/privacy/page.tsx");
    expect(page).toContain("speech recognition");
  });
});
