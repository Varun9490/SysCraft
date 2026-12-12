'use client';

import { useCurrentFrame } from "remotion";
import { AMBER, EMERALD, ExplainerFrame, MUTED, RED, SKY, VIOLET } from "./ExplainerFrame";

const CAPACITY = 8;
const STEP_FRAMES = 3;

/** Deterministic request stream: hot set, a scan burst, then the hot set again. */
function keyAt(step: number): string {
  const hot = ["A", "B", "C", "A", "B", "C", "A", "B", "D"];
  if (step < 70) return hot[step % hot.length]!;
  if (step < 110) return ["E", "F", "G", "H", "I", "J", "K", "L"][step % 8]!;
  return hot[step % hot.length]!;
}

interface ReplayResult {
  slots: Array<{ key: string; count: number }>;
  hits: number;
  total: number;
  lastHit: boolean;
}

/** Replays from step 0 so any frame renders identically and out of order. */
function replay(policy: "lru" | "lfu", steps: number): ReplayResult {
  const slots: Array<{ key: string; count: number }> = [];
  let hits = 0;
  let lastHit = false;
  for (let step = 0; step < steps; step += 1) {
    const key = keyAt(step);
    const index = slots.findIndex((slot) => slot.key === key);
    lastHit = index >= 0;
    if (index >= 0) {
      hits += 1;
      const [existing] = slots.splice(index, 1);
      slots.push({ key, count: (existing?.count ?? 0) + 1 });
    } else {
      if (slots.length >= CAPACITY) {
        const victim =
          policy === "lru"
            ? 0
            : slots.reduce((min, slot, i) => (slot.count < slots[min]!.count ? i : min), 0);
        slots.splice(victim, 1);
      }
      slots.push({ key, count: 1 });
    }
  }
  return { slots, hits, total: steps, lastHit };
}

export function CachingScene() {
  const frame = useCurrentFrame();
  const step = Math.floor(frame / STEP_FRAMES);
  const current = keyAt(Math.max(0, step - 1));
  const lru = replay("lru", step);
  const lfu = replay("lfu", step);
  const inScan = step >= 70 && step < 110;

  return (
    <ExplainerFrame
      eyebrow="Caching · LRU vs LFU"
      title="The same stream, two eviction policies"
      takeaway="A scan burst wipes an LRU cache. LFU keeps the hot set because frequency survives the flood."
      accent={inScan ? AMBER : VIOLET}
      formula="hit ratio = hits / requests"
    >
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontSize: 12, letterSpacing: "0.14em", textTransform: "uppercase", color: MUTED }}>request</span>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              minWidth: 40,
              height: 30,
              borderRadius: 8,
              border: `1px solid ${SKY}66`,
              backgroundColor: `${SKY}18`,
              color: SKY,
              fontWeight: 800,
              fontSize: 15,
            }}
          >
            {current}
          </span>
          <span style={{ fontSize: 12, color: inScan ? AMBER : MUTED }}>
            {inScan ? "sequential scan in progress" : "popular traffic"}
          </span>
        </div>

        <div style={{ display: "flex", flex: 1, gap: 14 }}>
          <PolicyColumn name="LRU" hint="evict least recently used" result={lru} accent={RED} active={!lru.lastHit} />
          <PolicyColumn name="LFU" hint="evict least frequently used" result={lfu} accent={EMERALD} active={!lfu.lastHit} />
        </div>
      </div>
    </ExplainerFrame>
  );
}

function PolicyColumn({
  name,
  hint,
  result,
  accent,
  active,
}: {
  name: string;
  hint: string;
  result: ReplayResult;
  accent: string;
  active: boolean;
}) {
  const ratio = result.total > 0 ? result.hits / result.total : 0;
  return (
    <div
      style={{
        flex: 1,
        borderRadius: 14,
        border: `1px solid ${active ? `${accent}88` : "#27272a"}`,
        backgroundColor: "#0c0c0f",
        padding: 14,
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
        <span style={{ fontSize: 18, fontWeight: 800, color: accent }}>{name}</span>
        <span style={{ fontSize: 11, color: MUTED }}>{hint}</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
        {Array.from({ length: CAPACITY }, (_, index) => {
          const slot = result.slots[index];
          return (
            <div
              key={index}
              style={{
                height: 52,
                borderRadius: 9,
                border: `1px solid ${slot ? `${accent}55` : "#27272a"}`,
                backgroundColor: slot ? `${accent}12` : "#101014",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 2,
              }}
            >
              {slot ? (
                <>
                  <span style={{ fontSize: 15, fontWeight: 800, color: "#e4e4e7" }}>{slot.key}</span>
                  <span style={{ fontSize: 10, color: accent }}>{slot.count}×</span>
                </>
              ) : (
                <span style={{ fontSize: 10, color: "#3f3f46" }}>empty</span>
              )}
            </div>
          );
        })}
      </div>
      <div style={{ marginTop: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
          <span style={{ color: MUTED }}>hit ratio</span>
          <span style={{ color: accent, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{(ratio * 100).toFixed(0)}%</span>
        </div>
        <div style={{ marginTop: 6, height: 8, borderRadius: 8, backgroundColor: "#18181b", overflow: "hidden" }}>
          <div style={{ height: "100%", width: `${ratio * 100}%`, backgroundColor: accent, borderRadius: 8 }} />
        </div>
      </div>
    </div>
  );
}
