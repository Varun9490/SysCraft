import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  resolveResourceHourlyCostUsd,
  UNKNOWN_RESOURCE_COST_PER_HOUR_USD,
} from "@/engine/resourceDefaults";
import { resolveUnitCostUsd } from "@/engine/costModel";
import {
  createInitialEngineState,
  getResourceMeta,
  invalidateResourceMetaCache,
  stepSimulationTick,
} from "@/engine/simulationCore";
import {
  allocateParticles,
  particlePhase,
} from "@/components/canvas/TrafficParticleLayer";
import {
  computeTopologyRevision,
  sampleFrameTelemetry,
} from "@/engine/simulationHistory";
import {
  getCustomResourceRegistryRevision,
  makeCustomSpec,
  registerCustomResource,
  subscribeToCustomResourceRegistry,
} from "@/store/customResourceRegistry";
import {
  encodeSceneShare,
  MAX_SHARE_ENCODED_CHARS,
} from "@/store/canvasPersistence";
import {
  FALLBACK_TICK_MS,
  resolveResourceMetadata,
  simulationStatusLabel,
  simSnapshotRef,
  useSimStore,
} from "@/store/useSimStore";
import type { ChaosState, GraphTopology } from "@/types/simulation";

const IDLE_CHAOS: ChaosState = {
  active: false,
  kind: "none",
  capacityPenalty: 0,
  latencyPenaltyMs: 0,
  targetNodeIds: [],
  targetRegion: null,
  startedAtTick: 0,
};

function node(id: string, clientRps = 100, baseP50Ms = 5) {
  return {
    id,
    resourceId: "rest_service",
    position: { x: 0, y: 0 },
    clientRps,
    replicationFactor: 2,
    baseThroughputRps: 5000,
    maxConcurrency: 500,
    cacheHitRate: 0,
    rateLimitRps: 10000,
    writeRatio: 0.2,
    vramGbPerReplica: 0,
    avgPromptTokens: 1024,
    avgOutputTokens: 256,
    baseP50Ms,
    baseP95Ms: 15,
    baseP99Ms: 40,
    region: "us-east-1",
    loadBalancer: "round_robin" as const,
  };
}

const SIMPLE: GraphTopology = { nodes: [node("svc")], edges: [] };
const CHAIN: GraphTopology = {
  nodes: [node("svc"), node("db", 0)],
  edges: [{ id: "e1", source: "svc", target: "db", weight: 1, circuit: "closed", consecutiveErrorTicks: 0 }],
};

class WorkerDouble {
  static instances: WorkerDouble[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onmessageerror: ((event: Event) => void) | null = null;
  postMessage = vi.fn();
  terminate = vi.fn();
  constructor() {
    WorkerDouble.instances.push(this);
  }
}

function useFallback(): void {
  vi.stubGlobal("Worker", class {
    constructor() {
      throw new Error("restricted iframe");
    }
  });
}

function resetSim(): void {
  const sim = useSimStore.getState();
  sim.stopSimulation();
  sim.resetEngine();
  sim.clearHistory();
  invalidateResourceMetaCache();
}

function snapshotAt(tick: number, arrivalRps = 100) {
  const base = stepSimulationTick(CHAIN, IDLE_CHAOS, createInitialEngineState()).snapshot;
  return {
    ...base,
    tick,
    timestampMs: tick * 50,
    nodes: { ...base.nodes, svc: { ...base.nodes["svc"]!, arrivalRps } },
  };
}

describe("SIM-01 — destructive stop clears every surface", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 0 });
    vi.spyOn(performance, "now").mockImplementation(() => Date.now());
    vi.stubGlobal("window", {});
    useFallback();
    resetSim();
  });

  afterEach(() => {
    resetSim();
    vi.clearAllTimers();
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("zeroes telemetry, metrics, traces, packets, history and DVR frames", () => {
    useSimStore.getState().startSimulation(() => CHAIN);
    vi.advanceTimersByTime(2000);
    useSimStore.getState().setChaos({ active: true, kind: "latency_spike", startedAtTick: 2 });
    vi.advanceTimersByTime(500);
    const before = useSimStore.getState();
    expect(before.history.length).toBeGreaterThan(0);
    expect(before.frames.length).toBeGreaterThan(0);
    expect(before.latestTrace).not.toBeNull();
    expect(before.packetEvents.length).toBeGreaterThan(0);
    expect(simSnapshotRef.current).not.toBeNull();

    useSimStore.getState().stopSimulation();
    const after = useSimStore.getState();
    expect(after.started).toBe(false);
    expect(after.running).toBe(false);
    expect(after.tick).toBe(0);
    expect(after.nodeTelemetry).toEqual({});
    expect(after.edgeFlows).toEqual({});
    expect(after.history).toEqual([]);
    expect(after.frames).toEqual([]);
    expect(after.globalRps).toBe(0);
    expect(after.globalP99Ms).toBe(0);
    expect(after.globalErrorRate).toBe(0);
    expect(after.worstNodeP99Ms).toBe(0);
    expect(after.nodeErrorRatio).toBe(0);
    expect(after.requestRps).toBe(0);
    expect(after.requestErrorRate).toBe(0);
    expect(after.totalCostPerHourUsd).toBe(0);
    expect(after.latestTrace).toBeNull();
    expect(after.packetEvents).toEqual([]);
    expect(after.selectedPacketId).toBeNull();
    expect(after.chaos.kind).toBe("none");
    expect(after.recording).toBe(false);
    expect(after.recordedCount).toBe(0);
    expect(simSnapshotRef.current).toBeNull();
    vi.advanceTimersByTime(1000);
    expect(useSimStore.getState().history).toEqual([]);
  });

  it("labels stopped, paused and live distinctly", () => {
    expect(simulationStatusLabel(false, false, false)).toBe("stopped");
    expect(simulationStatusLabel(true, false, true)).toBe("paused");
    expect(simulationStatusLabel(true, true, false)).toBe("live");
  });
});

describe("SIM-02 — replay is authoritative", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 0 });
    vi.spyOn(performance, "now").mockImplementation(() => Date.now());
    vi.stubGlobal("window", {});
    useFallback();
    resetSim();
  });

  afterEach(() => {
    resetSim();
    vi.clearAllTimers();
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("rejects an in-flight worker snapshot while a frame is selected", () => {
    vi.stubGlobal("Worker", WorkerDouble);
    useSimStore.getState().startSimulation(() => CHAIN);
    const worker = WorkerDouble.instances[0];
    if (!worker) throw new Error("worker missing");
    for (let tick = 1; tick <= 3; tick += 1) {
      vi.advanceTimersByTime(100);
      worker.onmessage?.({ data: { type: "snapshot", snapshot: snapshotAt(tick), trace: null } } as MessageEvent);
    }
    useSimStore.getState().seekToTick(2);
    expect(simSnapshotRef.current?.tick).toBe(2);
    const packets = useSimStore.getState().packetEvents;

    worker.onmessage?.({ data: { type: "snapshot", snapshot: snapshotAt(99, 999), trace: null } } as MessageEvent);
    expect(simSnapshotRef.current?.tick).toBe(2);
    expect(useSimStore.getState().tick).toBe(2);
    expect(useSimStore.getState().packetEvents).toBe(packets);
    expect(useSimStore.getState().nodeTelemetry["svc"]?.arrivalRps).toBe(100);
  });

  it("return-to-live resumes from the live-head engine state, not the selected frame", () => {
    useSimStore.getState().startSimulation(() => SIMPLE);
    vi.advanceTimersByTime(100);
    expect(simSnapshotRef.current?.tick).toBe(2);
    useSimStore.getState().seekToTick(1);
    expect(simSnapshotRef.current?.tick).toBe(1);

    useSimStore.getState().returnToLive();
    expect(useSimStore.getState().selectedFrameIndex).toBeNull();
    vi.advanceTimersByTime(50);
    expect(simSnapshotRef.current?.tick).toBe(3);
  });

  it("stepping from replay publishes a coherent new selected frame", () => {
    useSimStore.getState().startSimulation(() => CHAIN);
    vi.advanceTimersByTime(200);
    useSimStore.getState().seekToTick(2);
    expect(simSnapshotRef.current?.tick).toBe(2);

    useSimStore.getState().stepSimulation();
    expect(simSnapshotRef.current?.tick).toBe(3);
    expect(useSimStore.getState().tick).toBe(3);
    expect(useSimStore.getState().selectedFrameIndex).not.toBeNull();
    const packet = useSimStore.getState().packetEvents[0];
    expect(packet).toBeDefined();
    expect(useSimStore.getState().latestTrace?.traceId).toBe(packet?.traceId);
    vi.advanceTimersByTime(1000);
    expect(simSnapshotRef.current?.tick).toBe(3);
  });
});

describe("SIM-03 — one trace/packet pipeline across live and replay", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 0 });
    vi.spyOn(performance, "now").mockImplementation(() => Date.now());
    vi.stubGlobal("window", {});
    useFallback();
    resetSim();
  });

  afterEach(() => {
    resetSim();
    vi.clearAllTimers();
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("live samples share the session ID and trace identity with packets", () => {
    useSimStore.getState().startSimulation(() => CHAIN);
    vi.advanceTimersByTime(20 * FALLBACK_TICK_MS);
    const state = useSimStore.getState();
    expect(state.latestTrace?.sessionId).toBe(state.sessionId);
    expect(state.packetEvents.length).toBeGreaterThan(0);
    expect(state.packetEvents.every((p) => p.traceId === state.latestTrace?.traceId)).toBe(true);
  });

  it("replay reproduces the live chaos-aware packet set byte for byte", () => {
    useSimStore.getState().startSimulation(() => CHAIN);
    vi.advanceTimersByTime(100);
    useSimStore.getState().setChaos({ active: true, kind: "traffic_surge", startedAtTick: 2 });
    vi.advanceTimersByTime(19 * FALLBACK_TICK_MS);
    const livePackets = useSimStore.getState().packetEvents;
    const liveTraceId = useSimStore.getState().latestTrace?.traceId;
    expect(livePackets.length).toBeGreaterThan(0);

    useSimStore.getState().seekToTick(20);
    const replayed = useSimStore.getState();
    expect(replayed.packetEvents).toEqual(livePackets);
    expect(replayed.latestTrace?.traceId).toBe(liveTraceId);
    expect(replayed.frames[replayed.selectedFrameIndex!]?.chaos.kind).toBe("traffic_surge");
  });

  it("samples deterministic telemetry from one context", () => {
    const snapshot = snapshotAt(7);
    const chaos: ChaosState = { ...IDLE_CHAOS, active: true, kind: "packet_loss" };
    const a = sampleFrameTelemetry(snapshot, SIMPLE, { sessionId: "session-a", chaos });
    const b = sampleFrameTelemetry(snapshot, SIMPLE, { sessionId: "session-a", chaos });
    const c = sampleFrameTelemetry(snapshot, SIMPLE, { sessionId: "session-b", chaos });
    expect(a).toEqual(b);
    expect(a.trace.traceId).not.toBe(c.trace.traceId);
    expect(a.packets.every((p) => p.traceId === a.trace.traceId)).toBe(true);
  });
});

describe("SIM-04 / SIM-05 — static paused particles and hard global cap", () => {
  it("uses simulation time for static frames and rAF time only while live", () => {
    expect(particlePhase(false, 12.5, 2000)).toBe(2);
    expect(particlePhase(true, 12.5, 2000)).toBe(12.5);
    expect(particlePhase(false, 0, Number.NaN)).toBe(0);
  });

  it("caps 400 minimum-one edges to 320 hot edges deterministically", () => {
    const demands = Array.from({ length: 400 }, (_, index) => ({
      edgeId: `edge-${index}`,
      rps: index + 1,
      requested: 1,
    }));
    const allocation = allocateParticles(demands);
    expect(allocation.size).toBe(320);
    expect([...allocation.values()].reduce((a, b) => a + b, 0)).toBe(320);
    expect(allocation.has("edge-0")).toBe(false);
    expect(allocation.has("edge-399")).toBe(true);
    expect(allocateParticles(demands)).toEqual(allocation);
  });

  it("keeps within budget after per-edge minimums and trims coldest first", () => {
    const demands = [
      { edgeId: "hot", rps: 1000, requested: 40 },
      { edgeId: "warm", rps: 500, requested: 40 },
      { edgeId: "cold", rps: 10, requested: 40 },
    ];
    const allocation = allocateParticles(demands, 60);
    expect([...allocation.values()].reduce((a, b) => a + b, 0)).toBe(60);
    expect(allocation.get("hot")).toBe(40);
    expect(allocation.get("warm")).toBeGreaterThan(0);
    expect(allocation.get("cold") ?? 0).toBeLessThan(allocation.get("warm") ?? 0);
  });
});

describe("SIM-07 — registry invalidation, hydration and worker resync", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 0 });
    vi.spyOn(performance, "now").mockImplementation(() => Date.now());
    vi.stubGlobal("window", {});
    WorkerDouble.instances = [];
    vi.stubGlobal("Worker", WorkerDouble);
    resetSim();
  });

  afterEach(() => {
    resetSim();
    vi.clearAllTimers();
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("bumps revision, notifies subscribers and invalidates cached physics", () => {
    const before = getCustomResourceRegistryRevision();
    const listener = vi.fn();
    const unsubscribe = subscribeToCustomResourceRegistry(listener);
    const id = "review_custom_cache";
    registerCustomResource(makeCustomSpec({ id, name: "C", category: "cache", baseThroughputRps: 5000, baseP50Ms: 5 }));
    expect(getCustomResourceRegistryRevision()).toBeGreaterThan(before);
    expect(listener).toHaveBeenCalled();
    const envelopeA = resolveResourceMetadata({ nodes: [{ ...node("x"), resourceId: id }], edges: [] });
    expect(getResourceMeta(id).category).toBe("cache");

    registerCustomResource(makeCustomSpec({ id, name: "C", category: "compute", baseThroughputRps: 5000, baseP50Ms: 5 }));
    const envelopeB = resolveResourceMetadata({ nodes: [{ ...node("x"), resourceId: id }], edges: [] });
    expect(envelopeB.revision).not.toBe(envelopeA.revision);
    expect(getResourceMeta(id).category).toBe("compute");
    unsubscribe();
  });

  it("resynchronises the worker when hydration completes", () => {
    useSimStore.getState().startSimulation(() => SIMPLE);
    const worker = WorkerDouble.instances[0];
    if (!worker) throw new Error("worker missing");
    const before = worker.postMessage.mock.calls.length;
    useSimStore.getState().setCustomResourcesHydrated(true);
    expect(useSimStore.getState().customResourcesHydrated).toBe(true);
    const messages = worker.postMessage.mock.calls.slice(before).map((call) => call[0]);
    expect(messages.some((m) => m.type === "topology" && m.resources && m.sessionId === undefined)).toBe(true);
  });

  it("SysCraftCanvas awaits hydration before booting the clock", () => {
    const source = readFileSync(resolve(process.cwd(), "src/components/canvas/SysCraftCanvas.tsx"), "utf8");
    expect(source).toContain("hydrateCustomResourcesFromDb().finally");
    expect(source).toContain("setCustomResourcesHydrated(true)");
    expect(source).toContain("if (!hydrated || !resourcesReady) return");
  });
});

describe("SIM-08 — complete topology revision", () => {
  it("hashes config, edge identity and metadata revision", () => {
    const base = computeTopologyRevision(SIMPLE, "meta-a");
    expect(computeTopologyRevision({ nodes: [...SIMPLE.nodes].reverse(), edges: [] }, "meta-a")).toBe(base);
    expect(computeTopologyRevision({ ...SIMPLE, nodes: [{ ...node("svc"), baseP50Ms: 99 }] }, "meta-a")).not.toBe(base);
    expect(computeTopologyRevision({ ...SIMPLE, scaleFactor: 4 }, "meta-a")).not.toBe(base);
    expect(computeTopologyRevision(SIMPLE, "meta-b")).not.toBe(base);
    expect(computeTopologyRevision({
      nodes: SIMPLE.nodes,
      edges: [{ id: "edge-renamed", source: "svc", target: "svc", weight: 1, circuit: "closed", consecutiveErrorTicks: 0 }],
    }, "meta-a")).not.toBe(base);
  });

  it("partitions the DVR ring when a config sync changes the revision", () => {
    vi.useFakeTimers({ now: 0 });
    vi.spyOn(performance, "now").mockImplementation(() => Date.now());
    vi.stubGlobal("window", {});
    useFallback();
    resetSim();
    let topology: GraphTopology = { nodes: [node("svc")], edges: [] };
    useSimStore.getState().startSimulation(() => topology);
    vi.advanceTimersByTime(300);
    expect(useSimStore.getState().frames.length).toBeGreaterThan(0);
    topology = { nodes: [{ ...node("svc"), baseP50Ms: 99 }], edges: [] };
    useSimStore.getState().syncTopology();
    expect(useSimStore.getState().frames).toEqual([]);
    expect(useSimStore.getState().history).toEqual([]);
    resetSim();
    vi.clearAllTimers();
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
});

describe("FO-03 / FO-05 — canonical default cost and bounded share link", () => {
  it("uses one $0.12/hour unknown-resource default everywhere", () => {
    expect(UNKNOWN_RESOURCE_COST_PER_HOUR_USD).toBe(0.12);
    expect(resolveResourceHourlyCostUsd({})).toBe(0.12);
    expect(getResourceMeta("scene_with_missing_definition").costPerHourUsd).toBe(0.12);
    expect(resolveUnitCostUsd("scene_with_missing_definition")).toBe(0.12);
    expect(makeCustomSpec({
      id: "c", name: "C", category: "compute", baseThroughputRps: 100, baseP50Ms: 5,
    }).costPerHourUsd).toBe(0.12);
  });

  it("routes the workspace share action through the bounded codec", () => {
    const source = readFileSync(resolve(process.cwd(), "src/components/workspace/CleanWorkspaceShell.tsx"), "utf8");
    expect(source).toContain("encodeSceneShare(workspaceSceneState())");
    expect(source).toContain("buildSceneFileJson(workspaceSceneState())");
    expect(source).not.toContain("serializeScene()");
    expect(MAX_SHARE_ENCODED_CHARS).toBeLessThan(100_000);
    const encoded = encodeSceneShare({
      nodes: [], edges: [], sceneName: "empty", edgeStyle: "smoothstep", semanticZoomLevel: 2,
    });
    // The canonical codec always publishes the id-only custom-resource policy
    // and never produces a fragment beyond the URL budget.
    expect(encoded.envelope?.customResourcePolicy).toBe("definitions-not-included");
    if (encoded.ok) {
      expect(encoded.encoded!.length).toBeLessThanOrEqual(MAX_SHARE_ENCODED_CHARS);
    } else {
      expect(encoded.reason).toBeTruthy();
    }
  });
});

describe("FO-05 / GAP-1 — every /s# producer uses the one bounded codec", () => {
  /** Walk all TS/TSX sources so the producer list is discovered, not assumed. */
  function walkSourceFiles(dir: string): string[] {
    const files: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = resolve(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
        files.push(...walkSourceFiles(full));
      } else if (/\.tsx?$/.test(entry.name)) {
        files.push(full);
      }
    }
    return files;
  }

  const KNOWN_PRODUCERS = [
    "src/components/canvas/FloatingToolbar.tsx",
    "src/components/workspace/CleanWorkspaceShell.tsx",
    "src/components/flowchart/FlowchartWizard.tsx",
  ];

  it("enumerates every /s# link producer and routes each through encodeSceneShare", () => {
    const producers = walkSourceFiles(resolve(process.cwd(), "src"))
      .filter((file) => readFileSync(file, "utf8").includes("/s#${"));
    const normalized = producers.map((file) => file.replace(/\\/g, "/"));

    for (const known of KNOWN_PRODUCERS) {
      expect(normalized.some((path) => path.endsWith(known)), `missing /s# producer ${known}`).toBe(true);
    }

    for (const file of producers) {
      const source = readFileSync(file, "utf8");
      expect(source, `${file} must call encodeSceneShare`).toContain("encodeSceneShare(");
      expect(source, `${file} must use result.encoded`).toContain("/s#${result.encoded}");
      expect(source, `${file} must gate on the codec result`).toContain("if (!result.ok || !result.encoded)");
      expect(source, `${file} must not build a raw compressed /s# link`)
        .not.toMatch(/\/s#\$\{(?:compressToEncodedURIComponent|encoded)\}/);
    }

    // The flowchart entry point specifically converts its preset to a
    // PersistedCanvasState and hands it to the canonical codec.
    const wizard = readFileSync(
      resolve(process.cwd(), "src/components/flowchart/FlowchartWizard.tsx"), "utf8",
    );
    expect(wizard).toContain("presetToSceneState(leaf)");
    expect(wizard).toContain("encodeSceneShare(scene)");
    expect(wizard).toContain("buildSceneFileJson(scene)");
    expect(wizard).not.toContain("compressToEncodedURIComponent");
  });

  it("cannot emit an unbounded /s# URL for a hostile oversized preset", () => {
    // Sanitization caps nodes at 200 and comments at 2000 chars, so fill a
    // full node set with maximum-length fields to exceed the decoded budget.
    const hostile = {
      nodes: Array.from({ length: 200 }, (_, i) => ({
        id: `n${i}`,
        type: "resource",
        position: { x: 0, y: 0 },
        data: {
          resourceId: "rest_service",
          label: "L",
          overrides: {},
          semanticZoomLevel: 2 as const,
          comment: "x".repeat(2000),
        },
      })),
      edges: [],
      sceneName: "hostile",
      edgeStyle: "smoothstep" as const,
      semanticZoomLevel: 2 as const,
    };
    const result = encodeSceneShare(hostile);
    expect(result.ok).toBe(false);
    expect(result.encoded).toBeUndefined();
    expect(result.reason).toBeTruthy();

    // The wizard only ever builds its URL from result.encoded after the ok
    // gate, so a rejected preset can never reach the clipboard as /s#……
    const wizard = readFileSync(
      resolve(process.cwd(), "src/components/flowchart/FlowchartWizard.tsx"), "utf8",
    );
    const urlLine = wizard.split("\n").find((line) => line.includes("/s#${"));
    expect(urlLine).toContain("result.encoded");
    expect(urlLine).not.toContain("compressToEncodedURIComponent");
  });
});
