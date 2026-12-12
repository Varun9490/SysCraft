import type { ReactElement, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SECURITY_LAYERS } from "@/data/securityLayers";

const hooks = vi.hoisted(() => ({
  reducedMotion: false,
  /** Mirrors React's hydration boundary: false during SSR/first render. */
  mounted: false,
  stateIndex: 0,
  states: [] as unknown[],
  effects: [] as Array<() => void>,
}));

// Exercise the real component function with stable hook ordering, like the
// HeroMiniCanvas reduced-motion contract test.
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useCallback: (callback: unknown) => callback,
    useEffect: (callback: () => void) => {
      hooks.effects.push(callback);
    },
    useMemo: (factory: () => unknown) => factory(),
    useState: (initial: unknown) => {
      const index = hooks.stateIndex++;
      if (!(index in hooks.states)) {
        hooks.states[index] =
          typeof initial === "function" ? (initial as () => unknown)() : initial;
      }
      const setState = (next: unknown): void => {
        hooks.states[index] =
          typeof next === "function"
            ? (next as (previous: unknown) => unknown)(hooks.states[index])
            : next;
      };
      return [hooks.states[index], setState];
    },
    useSyncExternalStore: (
      _subscribe: unknown,
      getSnapshot: () => unknown,
      getServerSnapshot: () => unknown,
    ) => (hooks.mounted ? getSnapshot() : getServerSnapshot()),
  };
});

vi.mock("framer-motion", () => ({
  useReducedMotion: () => hooks.reducedMotion,
}));

import { DefenseDepthVisualizer } from "../DefenseDepthVisualizer";

interface TestElement {
  type: unknown;
  props: { children?: ReactNode; onClick?: () => void };
}

function renderVisualizer(): ReactElement {
  hooks.stateIndex = 0;
  hooks.effects = [];
  return DefenseDepthVisualizer({});
}

function elements(node: ReactNode): TestElement[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!node || typeof node !== "object") return [];
  const element = node as Partial<TestElement>;
  if (!("type" in element) || !("props" in element) || !element.props) return [];
  return [element as TestElement, ...elements(element.props.children)];
}

function text(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  if (!node || typeof node !== "object") return "";
  const element = node as Partial<TestElement>;
  return element.props ? text(element.props.children) : "";
}

function buttons(tree: ReactElement): TestElement[] {
  return elements(tree).filter((element) => element.type === "button");
}

function buttonLabels(tree: ReactElement): string[] {
  return buttons(tree).map((button) => text(button.props.children).trim());
}

function findButton(tree: ReactElement, label: string): TestElement {
  const match = buttons(tree).find((button) => text(button.props.children).trim() === label);
  if (!match) throw new Error(`Missing button: ${label}`);
  return match;
}

beforeEach(() => {
  hooks.reducedMotion = false;
  hooks.mounted = false;
  hooks.states = [];
  hooks.stateIndex = 0;
  hooks.effects = [];
});

describe("DefenseDepthVisualizer reduced-motion hydration", () => {
  it.each([true, false])(
    "SSR/first-client label is stable regardless of the preference (reducedMotion=%s)",
    (reducedMotion) => {
      hooks.reducedMotion = reducedMotion;
      hooks.mounted = false;

      const tree = renderVisualizer();
      expect(buttonLabels(tree)).toContain("Play attack");
      expect(buttonLabels(tree)).not.toContain("Show final frame");
    },
  );

  it("switches to the reduced-motion label only after mount", () => {
    hooks.reducedMotion = true;
    hooks.mounted = false;
    expect(buttonLabels(renderVisualizer())).toContain("Play attack");

    hooks.mounted = true;
    expect(buttonLabels(renderVisualizer())).toContain("Show final frame");
    expect(buttonLabels(renderVisualizer())).not.toContain("Play attack");
  });

  it("keeps the normal label after mount when motion is allowed", () => {
    hooks.reducedMotion = false;
    hooks.mounted = true;

    const labels = buttonLabels(renderVisualizer());
    expect(labels).toContain("Play attack");
    expect(labels).not.toContain("Show final frame");
  });

  it("preserves static final-frame playback and manual controls under reduced motion", () => {
    hooks.reducedMotion = true;
    hooks.mounted = true;
    const tree = renderVisualizer();

    // Hook order: profileId, enabledShields, step, playing, announcement.
    hooks.states[2] = 0;
    findButton(tree, "Show final frame").props.onClick?.();

    expect(hooks.states[2]).toBe(SECURITY_LAYERS.length);
    expect(hooks.states[3]).toBe(false);
    expect(buttonLabels(tree)).toContain("Reset");
  });
});
