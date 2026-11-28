import { isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HeroMiniCanvas } from "../HeroMiniCanvas";
import {
  HERO,
  INITIAL_CONTROLS,
  breachedSloKeys,
  stepValues,
  targetValuesFor,
  telemetryFromValues,
  type HeroControls,
  type HeroTelemetry,
  type HeroValues,
} from "../heroModel";

type RecordedAction = {
  type: string;
  breachCount?: number;
  sample?: HeroTelemetry;
};

const hooks = vi.hoisted(() => ({
  actions: [] as RecordedAction[],
  refs: [] as Array<{ current: unknown }>,
  states: [] as unknown[],
  refIndex: 0,
  stateIndex: 0,
  reducedMotion: false,
}));

// Exercise the real event handlers without a browser or animation-frame loop.
// State and refs persist across the explicit re-renders below, just as they do in React.
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useCallback: (callback: unknown) => callback,
    useEffect: () => undefined,
    useReducer: (
      reducer: (state: unknown, action: unknown) => unknown,
      initialArg: unknown,
      init?: (arg: unknown) => unknown,
    ) => {
      const index = hooks.stateIndex++;
      if (!(index in hooks.states)) {
        hooks.states[index] = init ? init(initialArg) : initialArg;
      }
      const dispatch = (action: unknown): void => {
        hooks.states[index] = reducer(hooks.states[index], action);
        hooks.actions.push(action as RecordedAction);
      };
      return [hooks.states[index], dispatch];
    },
    useRef: (initial: unknown) => {
      const index = hooks.refIndex++;
      if (!(index in hooks.refs)) hooks.refs[index] = { current: initial };
      return hooks.refs[index];
    },
    useState: (initial: unknown) => {
      const index = hooks.stateIndex++;
      if (!(index in hooks.states)) {
        hooks.states[index] = typeof initial === "function" ? initial() : initial;
      }
      const setState = (next: unknown): void => {
        hooks.states[index] =
          typeof next === "function"
            ? (next as (previous: unknown) => unknown)(hooks.states[index])
            : next;
      };
      return [hooks.states[index], setState];
    },
  };
});

vi.mock("framer-motion", () => ({
  useReducedMotion: () => hooks.reducedMotion,
}));

interface TestElementProps {
  children?: ReactNode;
  disabled?: boolean;
  onChange?: () => void;
  onClick?: () => void;
  type?: string;
}

function renderCanvas(): ReactElement<TestElementProps> {
  hooks.refIndex = 0;
  hooks.stateIndex = 0;
  return HeroMiniCanvas();
}

function elements(node: ReactNode): Array<ReactElement<TestElementProps>> {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<TestElementProps>(node)) return [];
  return [node, ...elements(node.props.children)];
}

function text(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  if (isValidElement<TestElementProps>(node)) return text(node.props.children);
  return "";
}

function button(
  tree: ReactElement<TestElementProps>,
  label: string,
): ReactElement<TestElementProps> {
  const match = elements(tree).find(
    (element) => element.type === "button" && text(element).trim() === label,
  );
  if (!match) throw new Error(`Missing button: ${label}`);
  return match;
}

function shieldToggle(tree: ReactElement<TestElementProps>): ReactElement<TestElementProps> {
  const match = elements(tree).find(
    (element) => element.type === "input" && element.props.type === "checkbox",
  );
  if (!match) throw new Error("Missing shield toggle");
  return match;
}

function lastSample(): HeroTelemetry {
  const action = hooks.actions.findLast((entry) => entry.type === "RECORD_SAMPLE");
  if (!action?.sample) throw new Error("No telemetry sample was published");
  return action.sample;
}

function liveValues(): HeroValues {
  const ref = hooks.refs.find(({ current }) => {
    if (!current || typeof current !== "object") return false;
    return "arrival" in current && "apiA" in current && "servedRps" in current;
  });
  if (!ref) throw new Error("Missing live values ref");
  return ref.current as HeroValues;
}

function inspect(tree: ReactElement<TestElementProps>): void {
  const control = button(tree, "Inspect");
  expect(control.props.disabled).toBe(false);
  control.props.onClick?.();
}

beforeEach(() => {
  hooks.actions = [];
  hooks.refs = [];
  hooks.states = [];
  hooks.refIndex = 0;
  hooks.stateIndex = 0;
  hooks.reducedMotion = false;
});

describe("HeroMiniCanvas control-change telemetry", () => {
  it("Inspect reads the same degraded target that the cards and sparklines publish", () => {
    let tree = renderCanvas();
    button(tree, "Spike traffic 3×").props.onClick?.();
    tree = renderCanvas();

    const sample = lastSample();
    expect(breachedSloKeys(sample)).toEqual(["p50Latency", "p99Latency", "errorPct"]);
    inspect(tree);

    expect(hooks.actions.findLast((action) => action.type === "INSPECT")).toEqual({
      type: "INSPECT",
      breachCount: 3,
    });
  });

  it("advances live values with an immediate target so the next sample cannot retreat", () => {
    const tree = renderCanvas();
    button(tree, "Spike traffic 3×").props.onClick?.();
    renderCanvas();

    const faultControls: HeroControls = { ...INITIAL_CONTROLS, spike: true };
    const target = targetValuesFor(faultControls);
    const published = lastSample();
    expect(published).toEqual(telemetryFromValues(target));
    expect(liveValues()).toEqual(target);

    const next = telemetryFromValues(
      stepValues(liveValues(), faultControls, HERO.MAX_DT_MS),
    );
    expect(next).toEqual(published);
  });

  it("keeps defense toggles authoritative when they immediately restore the SLOs", () => {
    let tree = renderCanvas();
    button(tree, "Simulate attack").props.onClick?.();
    tree = renderCanvas();
    shieldToggle(tree).props.onChange?.();
    tree = renderCanvas();

    const defendedControls: HeroControls = {
      ...INITIAL_CONTROLS,
      attack: true,
      shield: true,
    };
    const target = targetValuesFor(defendedControls);
    expect(lastSample()).toEqual(telemetryFromValues(target));
    expect(liveValues()).toEqual(target);
    inspect(tree);

    expect(hooks.actions.findLast((action) => action.type === "INSPECT")).toEqual({
      type: "INSPECT",
      breachCount: 0,
    });
  });

  it("preserves immediate target telemetry for reduced-motion users", () => {
    hooks.reducedMotion = true;
    let tree = renderCanvas();
    button(tree, "Kill an API node").props.onClick?.();
    tree = renderCanvas();

    const faultControls: HeroControls = { ...INITIAL_CONTROLS, kill: true };
    const target = targetValuesFor(faultControls);
    expect(lastSample()).toEqual(telemetryFromValues(target));
    expect(liveValues()).toEqual(target);
    inspect(tree);

    expect(hooks.actions.findLast((action) => action.type === "INSPECT")).toEqual({
      type: "INSPECT",
      breachCount: 1,
    });
  });
});
