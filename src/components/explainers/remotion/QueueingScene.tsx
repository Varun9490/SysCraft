'use client';

import { interpolate, useCurrentFrame } from "remotion";
import { AMBER, ExplainerFrame, MUTED, RED, SKY, StageBox } from "./ExplainerFrame";

const DURATION = 420;
const SERVICE_RATE = 8; // μ requests/sec

/**
 * Queueing: as λ approaches μ, the queue (and p99) blows up long before the
 * server looks "full". One moving variable, one non-linear consequence.
 */
export function QueueingScene() {
  const frame = useCurrentFrame();
  const progress = frame / DURATION;
  const lambda = 4 + 3.4 * (0.5 - 0.5 * Math.cos(progress * Math.PI * 2)); // 4 → 7.4
  const utilization = Math.min(0.94, lambda / SERVICE_RATE);
  const queueLength = (utilization * utilization) / (1 - utilization);
  const p99Factor = 1 / (1 - utilization);
  const waitSec = queueLength / lambda;

  const queueFill = Math.min(100, (queueLength / 9) * 100);
  const queueColor = utilization > 0.85 ? RED : utilization > 0.7 ? AMBER : SKY;

  const packets = Array.from({ length: 18 }, (_, index) => {
    const phase = ((frame / 30) * (lambda / 6) + index * 0.37) % 1;
    const inQueue = phase > 0.55;
    const stackIndex = Math.floor(((index + frame / 18) % 6));
    return {
      x: inQueue ? 38 + stackIndex * 3.5 : 2 + phase * 60,
      y: 30 + ((index * 29) % 52),
      opacity: inQueue ? 0.55 : 1,
    };
  });

  const latency = interpolate(utilization, [0.7, 0.9, 0.94], [120, 480, 900], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <ExplainerFrame
      eyebrow="Queueing · one server"
      title="The queue explodes before the server looks full"
      takeaway="At 90% utilization the queue is 9× longer than at 50% — that is why p99 moves first."
      accent={queueColor}
      formula="Lq = ρ² / (1 − ρ)"
    >
      <div style={{ position: "absolute", inset: 0 }}>
        <StageBox x={0} y={22} w={16} h={46} label="λ" sublabel={`${lambda.toFixed(1)} req/s`} color={SKY} />
        <StageBox
          x={36}
          y={10}
          w={26}
          h={70}
          label="queue"
          sublabel={`${queueLength.toFixed(1)} waiting`}
          color={queueColor}
          filled={queueFill}
        />
        <StageBox x={80} y={22} w={20} h={46} label="server" sublabel="μ = 8 req/s" color="#a1a1aa" />

        {/* arrival packets flowing into the queue */}
        <svg style={{ position: "absolute", inset: 0, width: "100%", height: "100%", overflow: "visible" }} aria-hidden>
          {packets.map((packet, index) => (
            <circle
              key={index}
              cx={`${packet.x}%`}
              cy={`${packet.y}%`}
              r={4.5}
              fill={SKY}
              opacity={packet.opacity}
            />
          ))}
          <line x1="16%" y1="45%" x2="34%" y2="45%" stroke="#3f3f46" strokeWidth={2} strokeDasharray="4 4" />
          <line x1="62%" y1="45%" x2="78%" y2="45%" stroke="#3f3f46" strokeWidth={2} strokeDasharray="4 4" />
        </svg>

        {/* readouts */}
        <div style={{ position: "absolute", left: 0, right: 0, bottom: 4, display: "flex", gap: 14 }}>
          <Readout label="utilization ρ" value={`${(utilization * 100).toFixed(0)}%`} color={queueColor} bar={utilization * 100} />
          <Readout label="mean wait W" value={`${waitSec.toFixed(2)}s`} color={AMBER} bar={Math.min(100, waitSec * 20)} />
          <Readout label="p99 latency" value={`${latency.toFixed(0)}ms`} color={RED} bar={Math.min(100, p99Factor * 10)} />
        </div>

        <p
          style={{
            position: "absolute",
            right: 0,
            top: 4,
            margin: 0,
            fontSize: 13,
            color: utilization > 0.85 ? RED : MUTED,
            fontWeight: 600,
          }}
        >
          {utilization > 0.85 ? "median still fine · p99 is 6× baseline" : "headroom looks comfortable"}
        </p>
      </div>
    </ExplainerFrame>
  );
}

function Readout({ label, value, color, bar }: { label: string; value: string; color: string; bar: number }) {
  return (
    <div
      style={{
        flex: 1,
        borderRadius: 10,
        border: "1px solid #27272a",
        backgroundColor: "#0c0c0f",
        padding: "8px 12px",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: MUTED, textTransform: "uppercase", letterSpacing: "0.1em" }}>
        <span>{label}</span>
        <span style={{ color, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{value}</span>
      </div>
      <div style={{ marginTop: 6, height: 4, borderRadius: 4, backgroundColor: "#18181b", overflow: "hidden" }}>
        <div style={{ height: "100%", width: `${bar}%`, backgroundColor: color, borderRadius: 4 }} />
      </div>
    </div>
  );
}
