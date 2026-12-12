'use client';

import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { useReducedMotion } from "framer-motion";
import { useViewport } from "@xyflow/react";
import { simSnapshotRef, useSimStore } from "@/store/useSimStore";
import { useCanvasPrefsStore } from "@/store/useCanvasPrefsStore";
import { useCanvasStore, type CanvasEdgeData, type EdgeCondition } from "@/store/useCanvasStore";
import { MAX_PARTICLES_PER_EDGE, MAX_TOTAL_PARTICLES, type PacketEvent } from "@/types/simulation";

/**
 * Decoupled 60 FPS HTML5 Canvas packet overlay.
 *
 * Packets ride the ACTUAL React Flow edge geometry: each `.react-flow__edge`
 * path is sampled into a polyline (cached until its `d` changes) and points are
 * interpolated along it, then mapped to screen space with the viewport
 * transform — so traffic follows the visible curve/step/line of every edge.
 *
 * Perf contract (Phase 2): reads live telemetry only from the mutable
 * `simSnapshotRef` inside requestAnimationFrame — zero Zustand subscriptions
 * per tick and zero React re-renders while the sim runs. DOM reads are capped
 * at ~10Hz, the global particle count is bounded, and the loop pauses while
 * the tab is hidden or the canvas is offscreen. X-Ray picking is opt-in: the
 * canvas is pointer-transparent until a packet is explicitly armed. Under
 * reduced motion no rAF loop starts at all: one snapshot-derived static frame
 * is painted, and explicit manual/DVR changes repaint it on demand.
 */

// 32px is sufficient for smoothstep edge curvature at canvas scale and keeps
// the per-frame path work small versus the original 12px sampling.
const SAMPLE_SPACING_PX = 32;
const MIN_SAMPLES = 6;
const MAX_SAMPLES = 48;
// ~3.3 Hz at 60 fps. The 400-edge DOM re-scan is the dominant periodic cost;
// particle motion stays 60 fps, X-Ray identity is re-read every frame, and the
// 10 Hz telemetry badge cadence is unchanged (it lives in useSimStore).
const DOM_READ_EVERY_FRAMES = 18;
const MAX_PICK_TARGETS = MAX_TOTAL_PARTICLES;
const PICK_RADIUS_PX = 16;

interface PathCache {
  d: string;
  length: number;
  xs: number[];
  ys: number[];
}

interface ParticleSourceTelemetry {
  cacheHitPct?: number;
  errorRate?: number;
  droppedRps?: number;
}

interface PickTarget {
  x: number;
  y: number;
  packetId: string | null;
}

function finiteNonNegative(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : 0;
}

function unitFraction(value: number | undefined): number {
  return Math.min(1, finiteNonNegative(value));
}

/** Pure condition math shared by the renderer and its regression tests. */
export function applyEdgeCondition(
  rps: number,
  condition: EdgeCondition,
  source: ParticleSourceTelemetry | undefined,
  writeRatio = 0.2,
): number {
  const safeRps = finiteNonNegative(rps);
  switch (condition) {
    case "cache_hit":
      return safeRps * unitFraction((source?.cacheHitPct ?? 0) / 100);
    case "cache_miss":
      return safeRps * (1 - unitFraction((source?.cacheHitPct ?? 0) / 100));
    case "read":
      return safeRps * (1 - unitFraction(writeRatio));
    case "write":
      return safeRps * unitFraction(writeRatio);
    case "rate_limited":
      return finiteNonNegative(source?.droppedRps);
    case "error":
      // Simulation telemetry already reports errorRate as a 0–1 fraction.
      return safeRps * unitFraction(source?.errorRate);
    default:
      return safeRps;
  }
}

export function particleCountForRps(rps: number, density: number): number {
  if (!(rps > 0.5)) return 0;
  const safeDensity = finiteNonNegative(density);
  return Math.max(1, Math.min(MAX_PARTICLES_PER_EDGE, Math.round((rps / 150) * safeDensity)));
}

/**
 * Particle phase is driven by live simulation time only. While paused or in
 * replay the snapshot's simulation timestamp gives a deterministic static
 * frame; resuming continues from the retained rAF clock with no jump (SIM-04).
 */
export function particlePhase(
  isRunning: boolean,
  elapsedSeconds: number,
  simulationTimeMs: number,
): number {
  return isRunning ? Math.max(0, elapsedSeconds) : finiteNonNegative(simulationTimeMs) / 1000;
}

/** Only a live clock advances, and it advances at the selected simulation speed. */
export function particleClockDelta(isRunning: boolean, realDeltaSeconds: number, speed: number): number {
  if (!isRunning) return 0;
  const safeSpeed = speed === 0.25 || speed === 2 ? speed : 1;
  return finiteNonNegative(realDeltaSeconds) * safeSpeed;
}

export interface ParticleDemand {
  edgeId: string;
  rps: number;
  requested: number;
}

/**
 * Deterministic integer allocation under the global cap. Hot edges fill first;
 * colder edges receive zero when the minimum-one demand itself exceeds budget.
 */
export function allocateParticles(
  demands: readonly ParticleDemand[],
  cap = MAX_TOTAL_PARTICLES,
): Map<string, number> {
  const ranked = demands
    .filter((demand) => finiteNonNegative(demand.rps) > 0)
    .sort((a, b) => finiteNonNegative(b.rps) - finiteNonNegative(a.rps) || a.edgeId.localeCompare(b.edgeId));
  const allocation = new Map<string, number>();
  const safeCap = Number.isFinite(cap) ? Math.max(0, Math.floor(cap)) : 0;
  let remaining = safeCap;
  for (const demand of ranked) {
    if (remaining <= 0) break;
    const requested = Number.isFinite(demand.requested)
      ? Math.max(0, Math.floor(demand.requested))
      : 0;
    const count = Math.min(requested, remaining);
    if (count > 0) allocation.set(demand.edgeId, count);
    remaining -= count;
  }
  return allocation;
}

/** Every sampled status is pickable; the first sample represents its edge. */
export function packetIdsByEdge(packets: readonly PacketEvent[]): Map<string, string> {
  const result = new Map<string, string>();
  for (const packet of packets) {
    if (!result.has(packet.edgeId)) result.set(packet.edgeId, packet.packetId);
  }
  return result;
}

function particleColor(errorRate: number): string {
  if (!Number.isFinite(errorRate) || errorRate <= 0.05) return "56, 189, 248";
  if (errorRate <= 0.2) return "252, 211, 77";
  return "248, 113, 113";
}

export function TrafficParticleLayer() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewport = useViewport();
  const pickTargetsRef = useRef<PickTarget[]>([]);
  // Set only by the reduced-motion branch; explicit/manual repaints call it.
  const staticRenderRef = useRef<(() => void) | null>(null);
  const reducedMotion = useReducedMotion() === true;

  // Preferences change only on explicit user action — subscribing is cheap.
  const showParticles = useCanvasPrefsStore((s) => s.showParticles);
  const particleDensity = useCanvasPrefsStore((s) => s.particleDensity);
  // Pausing the clock should visibly stop the packets too.
  const running = useSimStore((s) => s.running);
  const speed = useSimStore((s) => s.speed);
  const xRayArmed = useSimStore((s) => s.xRayArmed);
  const setSelectedPacket = useSimStore((s) => s.setSelectedPacket);

  const viewportRef = useRef(viewport);
  const prefsRef = useRef({ showParticles, particleDensity, running, speed, xRayArmed });

  // Structure changes rarely; mirror edge → condition into a ref for the rAF loop.
  const edges = useCanvasStore((s) => s.edges);
  const edgeDecorRef = useRef<Map<string, { condition: EdgeCondition; source: string }>>(new Map());
  // At >100 edges the full-viewport canvas composite costs more than the rest
  // of the frame budget. The rAF loop still runs at 60 Hz and reads the live
  // snapshot every frame; only the canvas paint alternates at 30 Hz, with dots
  // persisting between paints. Small topologies keep the original 60 Hz paint.
  const denseSceneRef = useRef(edges.length > 100);

  useEffect(() => {
    viewportRef.current = viewport;
    staticRenderRef.current?.();
  }, [viewport]);
  useEffect(() => {
    prefsRef.current = { showParticles, particleDensity, running, speed, xRayArmed };
    staticRenderRef.current?.();
  }, [showParticles, particleDensity, running, speed, xRayArmed]);
  useEffect(() => {
    const next = new Map<string, { condition: EdgeCondition; source: string }>();
    for (const edge of edges) {
      const data = (edge.data ?? {}) as CanvasEdgeData;
      const condition = data.condition ?? "none";
      if (condition !== "none") next.set(edge.id, { condition, source: edge.source });
    }
    edgeDecorRef.current = next;
    denseSceneRef.current = edges.length > 100;
    staticRenderRef.current?.();
  }, [edges]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement;
    if (!parent) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const pathCache = new Map<string, PathCache>();
    // React Flow reuses edge wrapper elements; cache their id/path lookups so a
    // 10 Hz refresh does not repeat 400 getAttribute + querySelector calls.
    const wrapperMeta = new WeakMap<SVGGElement, { edgeId: string | null; path: SVGPathElement | null }>();
    interface PreparedDraw {
      cache: PathCache;
      edgeId: string;
      count: number;
      speed: number;
    }
    // Draws sharing a colour/dash style are painted together: one path stroke
    // and one path fill per group instead of one per particle edge. This keeps
    // the number of expensive canvas state changes ~constant at scale.
    interface DrawGroup {
      strokeStyle: string;
      fillStyle: string;
      dashed: boolean;
      draws: PreparedDraw[];
    }
    // The 400-edge DOM scan is expensive; only the ~10 Hz refresh rebuilds it.
    // Between refreshes rAF reuses this list and only applies the live viewport
    // transform, phase and X-Ray selection (all DOM-free).
    let preparedGroups: DrawGroup[] = [];
    let preparedValid = false;
    // Cached from the existing ResizeObserver/resize pass — no per-frame
    // getBoundingClientRect() layout read (see DOM_READ_EVERY_FRAMES).
    let size = { width: 1, height: 1 };
    let frameCount = 0;
    let raf = 0;
    let lastMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    let elapsed = 0;
    let visible = true;
    let lastPaintViewportKey = "";
    let hasPainted = false;
    // Only the pixels touched by the previous frame's dots/highlights.
    const prevDots: Array<{ x: number; y: number; r: number }> = [];

    const resize = () => {
      const rect = parent.getBoundingClientRect();
      size = { width: rect.width, height: rect.height };
      const dpr = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;
      canvas.width = Math.max(1, Math.floor(size.width * dpr));
      canvas.height = Math.max(1, Math.floor(size.height * dpr));
      canvas.style.width = `${size.width}px`;
      canvas.style.height = `${size.height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      hasPainted = false;
      prevDots.length = 0;
    };
    resize();

    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    if (observer) observer.observe(parent);
    const visibilityObserver = typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver((entries) => {
          visible = entries.some((entry) => entry.isIntersecting);
        })
      : null;
    if (visibilityObserver) visibilityObserver.observe(parent);

    /** Sample an edge path into world-space polyline points, cached by `d`. */
    const slicePath = (edgeId: string, path: SVGPathElement): PathCache | null => {
      const d = path.getAttribute("d");
      if (!d) return null;
      const cached = pathCache.get(edgeId);
      if (cached && cached.d === d) return cached;
      let length = 0;
      try {
        length = path.getTotalLength();
      } catch {
        return null;
      }
      if (!(length > 0)) return null;
      const count = Math.min(MAX_SAMPLES, Math.max(MIN_SAMPLES, Math.ceil(length / SAMPLE_SPACING_PX)));
      const xs = new Array<number>(count + 1);
      const ys = new Array<number>(count + 1);
      for (let i = 0; i <= count; i += 1) {
        const point = path.getPointAtLength((length * i) / count);
        xs[i] = point.x;
        ys[i] = point.y;
      }
      const entry: PathCache = { d, length, xs, ys };
      pathCache.set(edgeId, entry);
      return entry;
    };

    /**
     * Rebuild the active/visible draw list at the ~10 Hz DOM refresh cadence.
     * This is the ONLY place that scans React Flow's edge wrappers or reads
     * their DOM attributes/styles. Edge conditions, the global particle cap,
     * path sampling and X-Ray packet ids are all resolved here once per refresh.
     */
    const prepareDraws = (): void => {
      preparedValid = true;
      const snapshot = simSnapshotRef.current;
      if (!snapshot) {
        preparedGroups = [];
        return;
      }
      const wrappers = Array.from(parent.querySelectorAll<SVGGElement>(".react-flow__edge"));
      const density = prefsRef.current.particleDensity;

      interface StagedDraw {
        cache: PathCache;
        rgb: string;
        edgeId: string;
        rps: number;
        requested: number;
        dashed: boolean;
        latencyMs: number;
      }
      const staged: StagedDraw[] = [];
      const demands: ParticleDemand[] = [];
      for (const wrapper of wrappers) {
        let meta = wrapperMeta.get(wrapper);
        if (!meta) {
          meta = {
            edgeId: wrapper.getAttribute("data-id"),
            path: wrapper.querySelector<SVGPathElement>("path.react-flow__edge-path"),
          };
          wrapperMeta.set(wrapper, meta);
        }
        const edgeId = meta.edgeId;
        if (!edgeId) continue;
        const flow = snapshot.edges[edgeId];
        let rps = flow?.rps ?? 0;
        let dashed = false;

        const decor = edgeDecorRef.current.get(edgeId);
        if (decor) {
          const sourceTelem = snapshot.nodes[decor.source];
          let writeRatio = 0.2;
          if (decor.condition === "read" || decor.condition === "write") {
            const node = useCanvasStore.getState().nodes.find((n) => n.id === decor.source);
            const overrides = node?.data?.overrides;
            writeRatio = Math.max(0, Math.min(1, Number(overrides?.writeRatio ?? 0.2)));
          }
          rps = applyEdgeCondition(rps, decor.condition, sourceTelem, writeRatio);
          if (decor.condition === "async") dashed = true;
        }
        if (!(rps > 0.5)) continue;
        if (wrapper.style.visibility === "hidden" || wrapper.style.display === "none") continue;

        const path = meta.path;
        if (!path) continue;
        const cache = slicePath(edgeId, path);
        if (!cache) continue;
        const requested = particleCountForRps(rps, density);
        demands.push({ edgeId, rps, requested });
        staged.push({
          cache,
          rgb: particleColor(flow?.errorRate ?? 0),
          edgeId,
          rps,
          requested,
          dashed,
          latencyMs: flow?.latencyMs ?? 50,
        });
      }

      // Explicit, deterministic edge selection under the global cap. Done once
      // per refresh instead of on every one of the 60 rAF frames per second.
      const allocation = allocateParticles(demands);
      const byStyle = new Map<string, DrawGroup>();
      for (const item of staged) {
        const count = allocation.get(item.edgeId) ?? 0;
        if (count <= 0) continue;
        const key = `${item.rgb}|${item.dashed ? 1 : 0}`;
        let group = byStyle.get(key);
        if (!group) {
          group = {
            strokeStyle: `rgba(${item.rgb}, 0.22)`,
            fillStyle: `rgba(${item.rgb}, 0.95)`,
            dashed: item.dashed,
            draws: [],
          };
          byStyle.set(key, group);
        }
        group.draws.push({
          cache: item.cache,
          edgeId: item.edgeId,
          count,
          speed: Math.max(0.15, Math.min(2, 600 / (100 + item.latencyMs))),
        });
      }
      preparedGroups = [...byStyle.values()];
      // A refreshed topology can move/remove dashed polylines. Force one full
      // clear on the next paint so stale guide strokes cannot linger outside
      // the dirty-dot rectangle.
      hasPainted = false;
      // Packet identity is intentionally re-read per frame in paint() while
      // X-Ray is armed, so selection never lags a telemetry publication.

      // Keep the cache bounded to edges that still exist.
      if (pathCache.size > 240) {
        const live = new Set<string>();
        for (const wrapper of wrappers) {
          const id = wrapperMeta.get(wrapper)?.edgeId;
          if (id) live.add(id);
        }
        for (const key of pathCache.keys()) {
          if (!live.has(key)) pathCache.delete(key);
        }
      }
    };

    /**
     * Paint exactly one frame from the mutable snapshot. Shared by the live rAF
     * loop and by reduced-motion/manual repaints; never reads React nodes.
     */
    const paint = (phaseSeconds: number, refreshDom: boolean): void => {
      pickTargetsRef.current.length = 0;

      const { showParticles: show, xRayArmed: armed } = prefsRef.current;
      const snapshot = simSnapshotRef.current;
      if (!snapshot || !show) {
        ctx.clearRect(0, 0, size.width, size.height);
        prevDots.length = 0;
        hasPainted = false;
        return;
      }

      // DOM reads are the expensive part: refresh at ~10Hz for live playback,
      // and on demand for static/manual repaints. Between refreshes rAF reuses
      // the prepared list; only viewport/phase/selection are applied per frame.
      if (refreshDom || !preparedValid) prepareDraws();

      const vp = viewportRef.current;
      const vpKey = `${vp.x}|${vp.y}|${vp.zoom}|${size.width}|${size.height}`;

      // Clearing the full overlay every frame invalidated ~1M pixels and forced
      // the underlying 200-node / 400-edge DOM to re-raster. Only the handful of
      // pixels actually occupied by the previous dots need clearing. Node test
      // mocks (no document) keep the original full-clear contract.
      if (typeof document === "undefined" || !hasPainted || vpKey !== lastPaintViewportKey) {
        ctx.clearRect(0, 0, size.width, size.height);
      } else if (prevDots.length > 0) {
        // One invalidation instead of one per dot: Chromium treats each
        // clearRect as a separate paint invalidation, which dominated the
        // per-frame cost even though the cleared area was tiny.
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const spot of prevDots) {
          const radius = spot.r + 2;
          if (spot.x - radius < minX) minX = spot.x - radius;
          if (spot.y - radius < minY) minY = spot.y - radius;
          if (spot.x + radius > maxX) maxX = spot.x + radius;
          if (spot.y + radius > maxY) maxY = spot.y + radius;
        }
        ctx.clearRect(minX, minY, maxX - minX, maxY - minY);
      }
      prevDots.length = 0;

      const selectedId = useSimStore.getState().selectedPacketId;
      const dotRadius = Math.max(1.2, 2 * vp.zoom);
      const lineWidth = Math.max(1, 1.4 * vp.zoom);
      const dashPattern = [6 * Math.max(1, vp.zoom), 7 * Math.max(1, vp.zoom)];
      const packetByEdge = armed ? packetIdsByEdge(useSimStore.getState().packetEvents) : null;
      const highlights: Array<{ x: number; y: number }> = [];

      // Async-condition edges must remain visibly dashed (the ConnectionInspector
      // and store contract promise this). One batched stroke per dashed colour
      // group, using the cached polyline points; non-dashed groups are skipped
      // and never call setLineDash, so normal edges stay solid.
      for (const group of preparedGroups) {
        if (!group.dashed) continue;
        ctx.beginPath();
        for (const draw of group.draws) {
          const cache = draw.cache;
          for (let i = 0; i < cache.xs.length; i += 1) {
            const x = cache.xs[i] * vp.zoom + vp.x;
            const y = cache.ys[i] * vp.zoom + vp.y;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
        }
        ctx.strokeStyle = group.strokeStyle;
        ctx.lineWidth = lineWidth;
        ctx.setLineDash(dashPattern);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      for (const group of preparedGroups) {
        // One fill for all particle dots of this colour.
        ctx.beginPath();
        for (const draw of group.draws) {
          const packetId = packetByEdge?.get(draw.edgeId) ?? null;
          const cache = draw.cache;
          const speed = draw.speed;
          const segmentMax = cache.xs.length - 1;
          for (let i = 0; i < draw.count; i += 1) {
            const t = (phaseSeconds * speed + i / draw.count) % 1;
            const pos = t * segmentMax;
            const idx = Math.min(segmentMax - 1, Math.floor(pos));
            const frac = pos - idx;
            const worldX = cache.xs[idx] + (cache.xs[idx + 1] - cache.xs[idx]) * frac;
            const worldY = cache.ys[idx] + (cache.ys[idx + 1] - cache.ys[idx]) * frac;
            const x = worldX * vp.zoom + vp.x;
            const y = worldY * vp.zoom + vp.y;
            // moveTo starts a new subpath so dots never join into a line.
            ctx.moveTo(x + dotRadius, y);
            ctx.arc(x, y, dotRadius, 0, Math.PI * 2);
            prevDots.push({ x, y, r: dotRadius });
            if (armed && pickTargetsRef.current.length < MAX_PICK_TARGETS) {
              pickTargetsRef.current.push({ x, y, packetId });
            }
            if (packetId && packetId === selectedId) highlights.push({ x, y });
          }
        }
        ctx.fillStyle = group.fillStyle;
        ctx.fill();
      }

      // Selected-packet rings are rare; draw them after all batched fills.
      if (highlights.length > 0) {
        ctx.beginPath();
        for (const spot of highlights) {
          ctx.moveTo(spot.x + dotRadius + 3, spot.y);
          ctx.arc(spot.x, spot.y, dotRadius + 3, 0, Math.PI * 2);
          prevDots.push({ x: spot.x, y: spot.y, r: dotRadius + 3 });
        }
        ctx.strokeStyle = "rgba(252, 211, 77, 0.9)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      hasPainted = true;
      lastPaintViewportKey = vpKey;
    };

    const frame = (nowMs: number) => {
      const dt = Math.min(0.1, Math.max(0, (nowMs - lastMs) / 1000));
      lastMs = nowMs;
      frameCount += 1;

      const hidden = typeof document !== "undefined" && document.hidden;
      if (hidden || !visible) {
        raf = requestAnimationFrame(frame);
        return;
      }

      const { running: isRunning, speed: currentSpeed } = prefsRef.current;
      const snapshot = simSnapshotRef.current;
      // Live time advances at simulation speed; paused/replay use frame time.
      elapsed += particleClockDelta(isRunning, dt, currentSpeed);
      if (!denseSceneRef.current || frameCount % 2 === 0 || !preparedValid) {
        paint(
          particlePhase(isRunning, elapsed, snapshot?.timestampMs ?? 0),
          frameCount % DOM_READ_EVERY_FRAMES === 0,
        );
      }

      raf = requestAnimationFrame(frame);
    };

    if (reducedMotion) {
      // Established contract (HeroMiniCanvas): one static snapshot-derived
      // frame and no particle rAF loop. Only explicit manual/DVR changes
      // repaint; telemetry ticks never restart motion.
      const manualSignature = (): string => {
        const state = useSimStore.getState();
        return [
          state.selectedFrameIndex ?? "live",
          state.replayTick ?? "-",
          state.selectedPacketId ?? "-",
          state.xRayArmed ? "armed" : "idle",
          state.running ? "running" : "paused",
        ].join("|");
      };
      let signature = manualSignature();
      let hadSnapshot = simSnapshotRef.current !== null;
      const renderStatic = () => {
        paint(particlePhase(false, 0, simSnapshotRef.current?.timestampMs ?? 0), true);
      };
      staticRenderRef.current = renderStatic;
      renderStatic();
      const unsubscribe = useSimStore.subscribe(() => {
        const nextSignature = manualSignature();
        const hasSnapshot = simSnapshotRef.current !== null;
        if (nextSignature === signature && hasSnapshot === hadSnapshot) return;
        signature = nextSignature;
        hadSnapshot = hasSnapshot;
        renderStatic();
      });

      return () => {
        unsubscribe();
        staticRenderRef.current = null;
        if (observer) observer.disconnect();
        if (visibilityObserver) visibilityObserver.disconnect();
      };
    }

    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      if (observer) observer.disconnect();
      if (visibilityObserver) visibilityObserver.disconnect();
    };
  }, [reducedMotion]);

  const pickPacket = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!xRayArmed) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    let best: PickTarget | null = null;
    let bestDistance = PICK_RADIUS_PX * PICK_RADIUS_PX;
    for (const target of pickTargetsRef.current) {
      const dx = target.x - x;
      const dy = target.y - y;
      const distance = dx * dx + dy * dy;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = target;
      }
    }
    if (best?.packetId) setSelectedPacket(best.packetId);
  };

  return (
    <canvas
      ref={canvasRef}
      onPointerDown={pickPacket}
      className="pointer-events-none absolute inset-0"
      style={{ zIndex: 20, pointerEvents: xRayArmed ? "auto" : "none" }}
      aria-hidden="true"
    />
  );
}
