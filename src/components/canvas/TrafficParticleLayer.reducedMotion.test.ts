import { beforeEach, describe, expect, it, vi } from "vitest";
import { TrafficParticleLayer } from "./TrafficParticleLayer";

/**
 * Harness for the canvas effect. Mirrors the hook-mocking approach used by
 * HeroMiniCanvas.test.ts: framer-motion's `useReducedMotion` is driven by a
 * mutable flag, and effects/refs are captured so the rAF loop can be exercised
 * in Node without a browser.
 */
const harness = vi.hoisted(() => ({
  reducedMotion: false,
  effects: [] as Array<() => void | (() => void)>,
  refs: [] as Array<{ current: unknown }>,
  cleanups: [] as Array<() => void>,
  rafQueue: [] as FrameRequestCallback[],
  cancelled: [] as number[],
  simListeners: [] as Array<() => void>,
  snapshot: null as unknown,
  viewport: { x: 0, y: 0, zoom: 1 },
  canvasState: { edges: [] as Array<{ id: string; source: string; target: string; data?: { condition?: string } }>, nodes: [] as unknown[] },
  simState: {
    running: false,
    speed: 1,
    xRayArmed: false,
    selectedFrameIndex: null as number | null,
    replayTick: null as number | null,
    selectedPacketId: null as string | null,
    packetEvents: [] as unknown[],
    setSelectedPacket: () => undefined,
  },
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useRef: (initial: unknown) => {
      const ref = { current: initial };
      harness.refs.push(ref);
      return ref;
    },
    useEffect: (callback: () => void | (() => void)) => {
      harness.effects.push(callback);
    },
  };
});

vi.mock("framer-motion", () => ({
  useReducedMotion: () => harness.reducedMotion,
}));

vi.mock("@xyflow/react", () => ({
  useViewport: () => harness.viewport,
}));

vi.mock("@/store/useCanvasPrefsStore", () => ({
  useCanvasPrefsStore: (selector: (state: unknown) => unknown) =>
    selector({ showParticles: true, particleDensity: 1 }),
}));

vi.mock("@/store/useCanvasStore", () => {
  const state = harness.canvasState;
  const hook = Object.assign((selector: (state: unknown) => unknown) => selector(state), {
    getState: () => state,
  });
  return { useCanvasStore: hook };
});

vi.mock("@/store/useSimStore", () => {
  const hook = Object.assign(
    (selector: (state: unknown) => unknown) => selector(harness.simState),
    {
      getState: () => harness.simState,
      subscribe: (listener: () => void) => {
        harness.simListeners.push(listener);
        return () => {
          const index = harness.simListeners.indexOf(listener);
          if (index >= 0) harness.simListeners.splice(index, 1);
        };
      },
    },
  );
  return {
    useSimStore: hook,
    simSnapshotRef: {
      get current() {
        return harness.snapshot;
      },
      set current(value: unknown) {
        harness.snapshot = value;
      },
    },
  };
});

function makeSnapshot(timestampMs: number, edgeIds: string[] = ["edge-1"]): unknown {
  const edges: Record<string, { edgeId: string; rps: number; latencyMs: number; errorRate: number }> = {};
  for (const id of edgeIds) edges[id] = { edgeId: id, rps: 300, latencyMs: 50, errorRate: 0 };
  return { tick: 1, timestampMs, nodes: {}, edges };
}

type ContextMock = {
  setTransform: ReturnType<typeof vi.fn>;
  clearRect: ReturnType<typeof vi.fn>;
  beginPath: ReturnType<typeof vi.fn>;
  moveTo: ReturnType<typeof vi.fn>;
  lineTo: ReturnType<typeof vi.fn>;
  stroke: ReturnType<typeof vi.fn>;
  setLineDash: ReturnType<typeof vi.fn>;
  arc: ReturnType<typeof vi.fn>;
  fill: ReturnType<typeof vi.fn>;
};

/** Invoke every captured effect exactly once, with a stub DOM/renderer. */
function mount(edgeIds: string[] = ["edge-1"]): ContextMock {
  harness.refs = [];
  harness.effects = [];
  harness.cleanups = [];
  harness.rafQueue = [];
  harness.cancelled = [];
  harness.simListeners = [];
  harness.viewport = { x: 0, y: 0, zoom: 1 };
  harness.simState = {
    running: false,
    speed: 1,
    xRayArmed: false,
    selectedFrameIndex: null,
    replayTick: null,
    selectedPacketId: null,
    packetEvents: [],
    setSelectedPacket: () => undefined,
  };

  const ctx: ContextMock = {
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    setLineDash: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
  };
  const path = {
    getAttribute: () => "M 0 0 L 100 100",
    getTotalLength: () => 100,
    getPointAtLength: (length: number) => ({ x: length, y: length }),
  };
  const wrappers = edgeIds.map((id) => ({
    getAttribute: (name: string) => (name === "data-id" ? id : null),
    style: {} as Record<string, string>,
    querySelector: () => path,
  }));
  const canvas = {
    parentElement: {
      getBoundingClientRect: () => ({ width: 800, height: 600 }),
      querySelectorAll: () => wrappers,
    },
    getContext: () => ctx,
    style: {} as Record<string, string>,
    width: 0,
    height: 0,
  };

  globalThis.requestAnimationFrame = ((callback: FrameRequestCallback) => {
    harness.rafQueue.push(callback);
    return harness.rafQueue.length;
  }) as typeof requestAnimationFrame;
  globalThis.cancelAnimationFrame = ((id: number) => {
    harness.cancelled.push(id);
  }) as typeof cancelAnimationFrame;

  TrafficParticleLayer();
  // First captured useRef is the canvas ref; seed it before effects run.
  const canvasRef = harness.refs[0];
  if (!canvasRef) throw new Error("Missing canvas ref");
  canvasRef.current = canvas;
  for (const effect of harness.effects) {
    const cleanup = effect();
    if (typeof cleanup === "function") harness.cleanups.push(cleanup);
  }
  return ctx;
}

function notifySimListeners(): void {
  for (const listener of harness.simListeners) listener();
}

beforeEach(() => {
  harness.reducedMotion = false;
  harness.snapshot = null;
  harness.canvasState.edges = [];
  harness.canvasState.nodes = [];
});

describe("reduced-motion particle rendering", () => {
  it("paints one static snapshot frame and schedules no particle rAF when reduced motion is on", () => {
    harness.reducedMotion = true;
    harness.snapshot = makeSnapshot(1000);
    const ctx = mount();

    expect(harness.rafQueue).toHaveLength(0);
    expect(harness.cancelled).toHaveLength(0);
    expect(ctx.clearRect).toHaveBeenCalledTimes(1);
    expect(ctx.arc).toHaveBeenCalled();
  });

  it("repaints on manual DVR/X-Ray changes but not on telemetry ticks", () => {
    harness.reducedMotion = true;
    harness.snapshot = makeSnapshot(1000);
    const ctx = mount();
    const initial = ctx.clearRect.mock.calls.length;

    // DVR seek/step writes an explicit frame selection.
    harness.simState.selectedFrameIndex = 3;
    harness.simState.replayTick = 3;
    notifySimListeners();
    expect(ctx.clearRect).toHaveBeenCalledTimes(initial + 1);

    // Packet X-Ray selection is also a manual, repaint-worthy change.
    harness.simState.selectedPacketId = "packet-7";
    notifySimListeners();
    expect(ctx.clearRect).toHaveBeenCalledTimes(initial + 2);

    // A live telemetry tick replaces the snapshot without any user action.
    harness.snapshot = makeSnapshot(2000);
    notifySimListeners();
    expect(ctx.clearRect).toHaveBeenCalledTimes(initial + 2);
    expect(harness.rafQueue).toHaveLength(0);
  });

  it("renders a static frame when the first snapshot arrives under reduced motion", () => {
    harness.reducedMotion = true;
    const ctx = mount();
    expect(ctx.clearRect).toHaveBeenCalledTimes(1);
    expect(ctx.arc).not.toHaveBeenCalled();

    harness.snapshot = makeSnapshot(1000);
    notifySimListeners();
    expect(ctx.clearRect).toHaveBeenCalledTimes(2);
    expect(ctx.arc).toHaveBeenCalled();
    expect(harness.rafQueue).toHaveLength(0);
  });

  it("keeps continuous rAF particle motion when reduced motion is off", () => {
    harness.reducedMotion = false;
    harness.snapshot = makeSnapshot(1000);
    const ctx = mount();

    expect(harness.rafQueue).toHaveLength(1);
    const frame = harness.rafQueue.shift();
    expect(frame).toBeTypeOf("function");
    frame?.(16);
    expect(ctx.arc).toHaveBeenCalled();
    expect(harness.rafQueue).toHaveLength(1);
  });

  it("strokes async-condition edges dashed and leaves non-async edges solid", () => {
    harness.reducedMotion = true;
    harness.canvasState.edges = [
      { id: "edge-async", source: "s", target: "t", data: { condition: "async" } },
      { id: "edge-normal", source: "s", target: "t", data: { condition: "none" } },
    ];
    harness.snapshot = makeSnapshot(1000, ["edge-async", "edge-normal"]);
    const ctx = mount(["edge-async", "edge-normal"]);

    const dashCalls = ctx.setLineDash.mock.calls.map((call) => call[0] as number[]);
    // The async group gets one dashed stroke, then the dash is reset; the solid
    // group is stroked without any setLineDash call of its own.
    expect(dashCalls.some((value) => value.length === 2)).toBe(true);
    expect(dashCalls.some((value) => value.length === 0)).toBe(true);
    // Only the async group strokes the overlay; solid edges are already drawn
    // by React Flow's SVG and intentionally get no extra canvas stroke.
    expect(ctx.stroke).toHaveBeenCalledTimes(1);
    // Last state left on the context is the reset, so nothing else inherits it.
    expect(dashCalls[dashCalls.length - 1]).toEqual([]);
  });

  it("does not set a dash pattern when no edge is async", () => {
    harness.reducedMotion = true;
    harness.canvasState.edges = [
      { id: "edge-1", source: "s", target: "t", data: { condition: "none" } },
    ];
    harness.snapshot = makeSnapshot(1000);
    const ctx = mount();
    expect(ctx.setLineDash).not.toHaveBeenCalled();
    expect(ctx.stroke).not.toHaveBeenCalled();
    expect(ctx.arc).toHaveBeenCalled();
  });
});
