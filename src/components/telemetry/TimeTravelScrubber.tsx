'use client';

import { useMemo } from "react";
import { History, Radio } from "@/components/ui/icons";
import { useCanvasStore } from "@/store/useCanvasStore";
import { useSimStore } from "@/store/useSimStore";
import { HISTORY_RING_CAPACITY } from "@/types/simulation";

/**
 * DVR time-travel scrubber over the typed 300-tick HistoryFrame ring.
 *
 * Selecting a frame pauses the engine state-retaining, writes the frame's
 * snapshot into `simSnapshotRef` and republishes nodes/edges/HUDs/traces/
 * packets from that frame. Particles read the same ref on the next rAF, so a
 * seek synchronises every surface without mutating React Flow nodes.
 */

export function TimeTravelScrubber() {
  const frames = useSimStore((s) => s.frames);
  const selectedFrameIndex = useSimStore((s) => s.selectedFrameIndex);
  const seekToTick = useSimStore((s) => s.seekToTick);
  const returnToLive = useSimStore((s) => s.returnToLive);
  const nodes = useCanvasStore((s) => s.nodes);

  const frame = useMemo(() => {
    if (frames.length === 0) return null;
    if (selectedFrameIndex === null) return frames[frames.length - 1] ?? null;
    return frames[Math.max(0, Math.min(selectedFrameIndex, frames.length - 1))] ?? null;
  }, [frames, selectedFrameIndex]);

  const rows = useMemo(() => {
    if (!frame) return [];
    return Object.values(frame.snapshot.nodes)
      .sort((a, b) => b.arrivalRps - a.arrivalRps)
      .slice(0, 5)
      .map((t) => String(nodes.find((n) => n.id === t.nodeId)?.data.label ?? t.nodeId));
  }, [frame, nodes]);

  const firstTick = frames[0]?.tick ?? 0;
  const lastTick = frames[frames.length - 1]?.tick ?? 0;
  const live = selectedFrameIndex === null;

  const faultDots = useMemo(() => {
    const span = Math.max(1, lastTick - firstTick);
    const seen = new Set<string>();
    const dots: Array<{ key: string; left: number; label: string }> = [];
    for (const item of frames) {
      for (const marker of item.faultMarkers) {
        const key = `${marker.kind}:${item.tick}`;
        if (seen.has(key)) continue;
        seen.add(key);
        dots.push({
          key,
          left: Math.min(100, Math.max(0, ((marker.startedAtTick - firstTick) / span) * 100)),
          label: `${marker.label} @ t${marker.startedAtTick}`,
        });
      }
    }
    return dots.slice(-32);
  }, [frames, firstTick, lastTick]);

  if (frames.length < 2) return null;

  const snap = frame?.snapshot;
  return (
    <div className="pointer-events-auto absolute bottom-[178px] left-3 right-3 z-30 w-auto -translate-x-0 rounded-xl border border-zinc-800 bg-zinc-950/90 px-3 py-2 shadow-2xl backdrop-blur sm:bottom-[184px] lg:bottom-3 lg:left-1/2 lg:right-auto lg:w-full lg:max-w-xl lg:-translate-x-1/2">
      <div className="flex items-center gap-2">
        <History size={14} className="shrink-0 text-zinc-400" />
        <div className="relative flex-1">
          <input
            type="range"
            min={firstTick}
            max={lastTick}
            step={1}
            value={frame?.tick ?? lastTick}
            onChange={(e) => seekToTick(Number(e.target.value))}
            className="w-full"
            aria-label="Seek simulation DVR frames"
          />
          <div className="pointer-events-none absolute inset-x-1 top-[-4px] h-1" aria-hidden="true">
            {faultDots.map((dot) => (
              <span
                key={dot.key}
                title={dot.label}
                className="absolute h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-amber-400"
                style={{ left: `${dot.left}%` }}
              />
            ))}
          </div>
        </div>
        <button
          onClick={returnToLive}
          className={`flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold ${
            live ? "bg-emerald-500/20 text-emerald-300" : "bg-zinc-800 text-zinc-200 hover:bg-zinc-700"
          }`}
        >
          <Radio size={11} /> {live ? "Live" : "Back to live"}
        </button>
      </div>
      {snap && (
        <div className="mt-1 flex items-center gap-3 text-[11px] tabular-nums text-zinc-400">
          <span className={live ? "" : "text-amber-300"}>
            {live ? "live" : "replay"} · t{snap.tick}
          </span>
          <span title="External demand admitted by entry tiers, before downstream outcomes">
            {(snap.entryAcceptedRps ?? snap.requestRps) >= 1000
              ? `${((snap.entryAcceptedRps ?? snap.requestRps) / 1000).toFixed(1)}k`
              : (snap.entryAcceptedRps ?? snap.requestRps).toFixed(0)} accepted req/s
          </span>
          <span title="Worst-node p99, not an end-to-end request percentile">
            worst p99 {snap.worstNodeP99Ms >= 1000 ? `${(snap.worstNodeP99Ms / 1000).toFixed(2)}s` : `${snap.worstNodeP99Ms.toFixed(0)}ms`}
          </span>
          <span title="Arrival-weighted aggregate node error ratio">
            node err {(snap.nodeErrorRatio * 100).toFixed(2)}%
          </span>
          <span title="Unique entry/path failure rate: demand minus terminal and cache-hit service">
            req err {(snap.requestErrorRate * 100).toFixed(2)}%
          </span>
          <span className="hidden truncate md:inline" title={`${frame?.sessionId ?? ""} · ${frame?.topologyRevision ?? ""} · ${frames.length}/${HISTORY_RING_CAPACITY} frames`}>
            top: {rows.join(" · ").slice(0, 60)}
          </span>
        </div>
      )}
    </div>
  );
}
