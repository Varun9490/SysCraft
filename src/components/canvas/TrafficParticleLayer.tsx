'use client';

import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { useViewport } from "@xyflow/react";
import { simSnapshotRef, useSimStore } from "@/store/useSimStore";
import { useCanvasPrefsStore } from "@/store/useCanvasPrefsStore";
import { useCanvasStore, type CanvasEdgeData, type EdgeCondition } from "@/store/useCanvasStore";
import { MAX_PARTICLES_PER_EDGE, MAX_TOTAL_PARTICLES } from "@/types/simulation";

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
 * canvas is pointer-transparent until a packet is explicitly armed.
 */

const SAMPLE_SPACING_PX = 12;
const MIN_SAMPLES = 6;
const MAX_SAMPLES = 96;
const DOM_READ_EVERY_FRAMES = 6;
const MAX_PICK_TARGETS = 160;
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

function particleColor(errorRate: number): string {
  if (!Number.isFinite(errorRate) || errorRate <= 0.05) return "56, 189, 248";
  if (errorRate <= 0.2) return "252, 211, 77";
  return "248, 113, 113";
}

export function TrafficParticleLayer() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewport = useViewport();
  const pickTargetsRef = useRef<PickTarget[]>([]);

  // Preferences change only on explicit user action — subscribing is cheap.
  const showParticles = useCanvasPrefsStore((s) => s.showParticles);
  const particleDensity = useCanvasPrefsStore((s) => s.particleDensity);
  // Pausing the clock should visibly stop the packets too.
  const running = useSimStore((s) => s.running);
  const xRayArmed = useSimStore((s) => s.xRayArmed);
  const setSelectedPacket = useSimStore((s) => s.setSelectedPacket);

  const viewportRef = useRef(viewport);
  const prefsRef = useRef({ showParticles, particleDensity, running, xRayArmed });

  // Structure changes rarely; mirror edge → condition into a ref for the rAF loop.
  const edges = useCanvasStore((s) => s.edges);
  const edgeDecorRef = useRef<Map<string, { condition: EdgeCondition; source: string }>>(new Map());

  useEffect(() => {
    viewportRef.current = viewport;
  }, [viewport]);
  useEffect(() => {
    prefsRef.current = { showParticles, particleDensity, running, xRayArmed };
  }, [showParticles, particleDensity, running, xRayArmed]);
  useEffect(() => {
    const next = new Map<string, { condition: EdgeCondition; source: string }>();
    for (const edge of edges) {
      const data = (edge.data ?? {}) as CanvasEdgeData;
      const condition = data.condition ?? "none";
      if (condition !== "none") next.set(edge.id, { condition, source: edge.source });
    }
    edgeDecorRef.current = next;
  }, [edges]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement;
    if (!parent) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const pathCache = new Map<string, PathCache>();
    let wrappers: SVGGElement[] = [];
    let frameCount = 0;
    let raf = 0;
    let lastMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    let elapsed = 0;
    let visible = true;

    const resize = () => {
      const rect = parent.getBoundingClientRect();
      const dpr = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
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

    const frame = (nowMs: number) => {
      const dt = Math.min(0.1, Math.max(0, (nowMs - lastMs) / 1000));
      lastMs = nowMs;
      frameCount += 1;

      const hidden = typeof document !== "undefined" && document.hidden;
      const { showParticles: show, particleDensity: density, running: isRunning, xRayArmed: armed } = prefsRef.current;
      const snapshot = simSnapshotRef.current;
      if (hidden || !visible) {
        raf = requestAnimationFrame(frame);
        return;
      }

      const rect = parent.getBoundingClientRect();
      ctx.clearRect(0, 0, rect.width, rect.height);
      elapsed += dt;
      pickTargetsRef.current = [];

      if (snapshot && show && isRunning) {
        // DOM reads are the expensive part: refresh the edge list at ~10Hz.
        if (frameCount % DOM_READ_EVERY_FRAMES === 0 || wrappers.length === 0) {
          wrappers = Array.from(parent.querySelectorAll<SVGGElement>(".react-flow__edge"));
        }

        const packetByEdge = new Map<string, string>();
        if (armed) {
          const packets = useSimStore.getState().packetEvents;
          for (const packet of packets) {
            if (packet.status === "ok" && !packetByEdge.has(packet.edgeId)) {
              packetByEdge.set(packet.edgeId, packet.packetId);
            }
          }
        }

        type EdgeDraw = { wrapper: SVGGElement; cache: PathCache; rgb: string; count: number; dashed: boolean; packetId: string | null };
        const draws: EdgeDraw[] = [];
        let requested = 0;
        for (const wrapper of wrappers) {
          const edgeId = wrapper.getAttribute("data-id");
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

          const path = wrapper.querySelector<SVGPathElement>("path.react-flow__edge-path");
          if (!path) continue;
          const cache = slicePath(edgeId, path);
          if (!cache) continue;
          const count = particleCountForRps(rps, density);
          requested += count;
          draws.push({
            wrapper,
            cache,
            rgb: particleColor(flow?.errorRate ?? 0),
            count,
            dashed,
            packetId: packetByEdge.get(edgeId) ?? null,
          });
        }

        // Global budget: scale every edge down proportionally when a dense
        // topology asks for more particles than the rAF loop can draw cheaply.
        const budgetRatio = requested > MAX_TOTAL_PARTICLES ? MAX_TOTAL_PARTICLES / requested : 1;
        const vp = viewportRef.current;
        const selectedId = useSimStore.getState().selectedPacketId;
        const dotRadius = Math.max(1.2, 2 * vp.zoom);

        for (const draw of draws) {
          const cache = draw.cache;
          ctx.beginPath();
          for (let i = 0; i < cache.xs.length; i += 1) {
            const x = cache.xs[i] * vp.zoom + vp.x;
            const y = cache.ys[i] * vp.zoom + vp.y;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = `rgba(${draw.rgb}, 0.22)`;
          ctx.lineWidth = Math.max(1, 1.4 * vp.zoom);
          if (draw.dashed) ctx.setLineDash([6 * Math.max(1, vp.zoom), 7 * Math.max(1, vp.zoom)]);
          ctx.stroke();
          if (draw.dashed) ctx.setLineDash([]);

          const count = Math.max(1, Math.round(draw.count * budgetRatio));
          const flow = snapshot.edges[draw.wrapper.getAttribute("data-id") ?? ""];
          const latencyMs = flow?.latencyMs ?? 50;
          const speed = Math.max(0.15, Math.min(2, 600 / (100 + latencyMs)));
          const segmentMax = cache.xs.length - 1;

          ctx.fillStyle = `rgba(${draw.rgb}, 0.95)`;
          for (let i = 0; i < count; i += 1) {
            const t = (elapsed * speed + i / count) % 1;
            const pos = t * segmentMax;
            const idx = Math.min(segmentMax - 1, Math.floor(pos));
            const frac = pos - idx;
            const worldX = cache.xs[idx] + (cache.xs[idx + 1] - cache.xs[idx]) * frac;
            const worldY = cache.ys[idx] + (cache.ys[idx + 1] - cache.ys[idx]) * frac;
            const x = worldX * vp.zoom + vp.x;
            const y = worldY * vp.zoom + vp.y;
            ctx.beginPath();
            ctx.arc(x, y, dotRadius, 0, Math.PI * 2);
            ctx.fill();
            if (armed && pickTargetsRef.current.length < MAX_PICK_TARGETS) {
              pickTargetsRef.current.push({ x, y, packetId: draw.packetId });
            }
            if (draw.packetId && draw.packetId === selectedId) {
              ctx.beginPath();
              ctx.arc(x, y, dotRadius + 3, 0, Math.PI * 2);
              ctx.strokeStyle = "rgba(252, 211, 77, 0.9)";
              ctx.lineWidth = 1.5;
              ctx.stroke();
            }
          }
        }

        // Keep the cache bounded to edges that still exist.
        if (pathCache.size > 240) {
          const live = new Set<string>();
          for (const wrapper of wrappers) {
            const id = wrapper.getAttribute("data-id");
            if (id) live.add(id);
          }
          for (const key of pathCache.keys()) {
            if (!live.has(key)) pathCache.delete(key);
          }
        }
      }

      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      if (observer) observer.disconnect();
      if (visibilityObserver) visibilityObserver.disconnect();
    };
  }, []);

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
