'use client';

import { useMemo } from "react";
import { motion } from "framer-motion";
import { Activity, Clock, Network, Swords, X, Zap } from "@/components/ui/icons";
import { useCanvasStore } from "@/store/useCanvasStore";
import { useSimStore } from "@/store/useSimStore";
import type { PacketEvent } from "@/types/simulation";

/**
 * Packet X-Ray drawer. Shows deterministic packet metadata, the hop waterfall,
 * HTTP status and drop reason (429 / 503 / 504) for a selected particle.
 * The parent mounts this component only while the drawer is open, so none of
 * the waterfall/span work runs for a closed panel.
 */

interface PacketXRayDrawerProps {
  open: boolean;
  onClose: () => void;
}

function fmtMs(value: number): string {
  return value >= 1000 ? `${(value / 1000).toFixed(2)}s` : `${value.toFixed(1)}ms`;
}

const STATUS_TONE: Record<PacketEvent["status"], string> = {
  ok: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  rate_limited: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  unavailable: "border-red-500/40 bg-red-500/10 text-red-300",
  timeout: "border-orange-500/40 bg-orange-500/10 text-orange-300",
};

function PacketBody({ packet }: { packet: PacketEvent | null }) {
  const latestTrace = useSimStore((s) => s.latestTrace);
  const nodes = useCanvasStore((s) => s.nodes);
  const labelFor = (id: string) => String(nodes.find((n) => n.id === id)?.data.label ?? id);

  const spans = useMemo(
    () => (packet && latestTrace?.traceId === packet.traceId ? latestTrace.spans : []),
    [packet, latestTrace],
  );
  const total = useMemo(
    () => spans.reduce((sum, span) => sum + span.networkLatencyMs + span.durationMs, 0) || 1,
    [spans],
  );

  if (!packet) {
    return (
      <div className="space-y-3 text-[12px] text-zinc-400">
        <p className="rounded-md border border-zinc-800 bg-zinc-900/60 p-3 leading-relaxed">
          Arm particle picking, then click a moving packet on any edge. You can also choose one
          from the sampled packet list below. Every packet is deterministic for its DVR frame.
        </p>
        <p className="text-[11px] text-zinc-500">
          Status vocabulary: 200 ok · 429 rate_limited · 503 circuit_open/dependency_down/overload ·
          504 timeout.
        </p>
      </div>
    );
  }

  const rows: Array<[string, string]> = [
    ["packet", packet.packetId.slice(0, 18)],
    ["trace", packet.traceId.slice(0, 18)],
    ["session", packet.sessionId],
    ["tick", String(packet.tick)],
    ["hop", `${packet.hopIndex + 1}/${Math.max(1, packet.pathNodeIds.length)}`],
    ["service", `${fmtMs(packet.serviceMs)} · ${packet.serviceName}`],
    ["wire (1-way)", fmtMs(packet.networkLatencyMs)],
    ["emitted at", fmtMs(packet.emittedAtMs)],
    ["edge rps", packet.attributes["syscraft.edge_rps"] ?? "0"],
    ["p99", fmtMs(Number(packet.attributes["syscraft.p99_ms"] ?? 0))],
  ];

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${STATUS_TONE[packet.status]}`}>
          {packet.httpStatus} · {packet.dropReason}
        </span>
        <span className="font-mono text-[10px] text-zinc-500">{packet.packetId}</span>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        {rows.map(([key, value]) => (
          <div key={key} className="rounded border border-zinc-800 bg-zinc-900/70 px-2 py-1.5">
            <p className="text-[10px] uppercase tracking-wide text-zinc-500">{key}</p>
            <p className="truncate font-mono text-[11px] text-zinc-200" title={value}>{value}</p>
          </div>
        ))}
      </div>

      <div className="rounded-md border border-zinc-800 bg-zinc-900/60 p-2">
        <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-zinc-200">
          <Network size={12} className="text-sky-300" /> Hop waterfall
        </p>
        <div className="space-y-1">
          {packet.pathNodeIds.map((nodeId, index) => {
            const span = spans[index];
            const wire = span?.networkLatencyMs ?? (index === packet.hopIndex ? packet.networkLatencyMs : 0);
            const service = span?.durationMs ?? (index === packet.hopIndex ? packet.serviceMs : 0);
            const failed = span?.status === "error" || (index === packet.hopIndex && packet.status !== "ok");
            const offsetPct = spans.length > 0 && total > 0
              ? Math.min(100, (((spans[index]?.startTimeMs ?? 0) / total) * 100))
              : 0;
            const widthPct = total > 0 ? Math.max(1.5, (((wire + service) / total) * 100)) : 2;
            return (
              <div key={`${nodeId}-${index}`}>
                <div className="flex justify-between text-[10px] tabular-nums">
                  <span className="truncate text-zinc-300">{index + 1}. {labelFor(nodeId)}</span>
                  <span className={failed ? "text-red-300" : "text-zinc-400"}>
                    +{fmtMs(wire)} / {fmtMs(service)}
                  </span>
                </div>
                <div className="relative h-2 rounded bg-zinc-950">
                  <div
                    className={`absolute top-0 h-full rounded ${failed ? "bg-red-400" : "bg-sky-400"}`}
                    style={{ left: `${offsetPct}%`, width: `${widthPct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {spans.length > 0 && (
        <div className="rounded-md border border-zinc-800 bg-zinc-900/60 p-2">
          <p className="mb-1 text-[11px] font-semibold text-zinc-200">OpenTelemetry attributes</p>
          <pre className="max-h-28 overflow-auto whitespace-pre-wrap font-mono text-[10px] leading-relaxed text-zinc-400">
            {JSON.stringify(spans[Math.min(packet.hopIndex, spans.length - 1)]?.attributes ?? {}, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}

export function PacketXRayDrawer({ open, onClose }: PacketXRayDrawerProps) {
  const packetEvents = useSimStore((s) => s.packetEvents);
  const selectedPacketId = useSimStore((s) => s.selectedPacketId);
  const setSelectedPacket = useSimStore((s) => s.setSelectedPacket);
  const armXRay = useSimStore((s) => s.armXRay);
  const xRayArmed = useSimStore((s) => s.xRayArmed);

  const selected = useMemo(
    () => packetEvents.find((p) => p.packetId === selectedPacketId) ?? null,
    [packetEvents, selectedPacketId],
  );

  if (!open) return null;

  return (
    <motion.aside
      initial={{ x: 28, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
      className="fixed bottom-3 right-3 top-16 z-40 flex w-[min(360px,94vw)] flex-col overflow-hidden rounded-xl border border-zinc-700 bg-zinc-950/95 shadow-2xl backdrop-blur"
      role="dialog"
      aria-label="Packet X-Ray"
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-zinc-800 px-3 py-2">
        <Zap size={15} className="text-amber-300" />
        <h3 className="text-sm font-bold text-zinc-50">Packet X-Ray</h3>
        <button
          type="button"
          onClick={() => armXRay(!xRayArmed)}
          className={`ml-auto flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold ${
            xRayArmed
              ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
              : "border-zinc-700 text-zinc-300 hover:bg-zinc-800"
          }`}
          title="Click a moving particle to inspect it"
        >
          <Swords size={12} /> {xRayArmed ? "Pick a particle…" : "Pick particle"}
        </button>
        <button
          type="button"
          onClick={onClose}
          className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-700 text-zinc-400 hover:bg-zinc-800"
          aria-label="Close packet X-Ray"
        >
          <X size={14} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <PacketBody packet={selected} />

        <div className="mt-4 border-t border-zinc-800 pt-2">
          <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-zinc-300">
            <Activity size={12} className="text-emerald-300" /> Sampled packets ({packetEvents.length})
          </p>
          <div className="space-y-1">
            {packetEvents.map((packet) => (
              <button
                key={packet.packetId}
                type="button"
                onClick={() => setSelectedPacket(packet.packetId)}
                className={`flex w-full items-center justify-between gap-2 rounded border px-2 py-1.5 text-left text-[11px] ${
                  packet.packetId === selectedPacketId
                    ? "border-sky-500/50 bg-sky-500/10 text-sky-200"
                    : "border-zinc-800 bg-zinc-900/50 text-zinc-400 hover:bg-zinc-800"
                }`}
              >
                <span className="truncate">
                  t{packet.tick} · {packet.serviceName} → {packet.targetNodeId.slice(0, 10)}
                </span>
                <span className="shrink-0 tabular-nums">
                  {packet.httpStatus} · <Clock size={10} className="inline" /> {fmtMs(packet.networkLatencyMs)}
                </span>
              </button>
            ))}
            {packetEvents.length === 0 && (
              <p className="text-[11px] text-zinc-500">No packet samples yet — run the simulation.</p>
            )}
          </div>
        </div>
      </div>
    </motion.aside>
  );
}
