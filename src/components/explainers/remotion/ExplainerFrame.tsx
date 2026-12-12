'use client';

import type { ReactNode } from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";

/**
 * Shared stage for every explainer: one idea per screen, a quiet dark field,
 * and a single highlighted takeaway. Kept deliberately text-light so the
 * motion carries the concept.
 */

export const STAGE_BG = "#09090b";
export const INK = "#e4e4e7";
export const MUTED = "#71717a";
export const SKY = "#38bdf8";
export const AMBER = "#fbbf24";
export const RED = "#f87171";
export const EMERALD = "#34d399";
export const VIOLET = "#a78bfa";

export function ExplainerFrame({
  eyebrow,
  title,
  takeaway,
  accent = SKY,
  children,
  formula,
}: {
  eyebrow: string;
  title: string;
  takeaway: string;
  accent?: string;
  children: ReactNode;
  formula?: string;
}) {
  const frame = useCurrentFrame();
  const enter = interpolate(frame, [0, 18], [0, 1], { extrapolateRight: "clamp" });
  return (
    <AbsoluteFill
      style={{
        backgroundColor: STAGE_BG,
        color: INK,
        fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
        padding: 44,
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div style={{ opacity: enter, transform: `translateY(${(1 - enter) * 10}px)` }}>
        <p style={{ margin: 0, fontSize: 13, letterSpacing: "0.24em", textTransform: "uppercase", color: accent, fontWeight: 700 }}>
          {eyebrow}
        </p>
        <h2 style={{ margin: "8px 0 0", fontSize: 34, lineHeight: 1.15, fontWeight: 800, letterSpacing: "-0.02em" }}>
          {title}
        </h2>
      </div>
      <div style={{ position: "relative", flex: 1, marginTop: 22 }}>{children}</div>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 24 }}>
        <p style={{ margin: 0, maxWidth: 640, fontSize: 16, lineHeight: 1.5, color: MUTED }}>
          {takeaway}
        </p>
        {formula ? (
          <code
            style={{
              flexShrink: 0,
              borderRadius: 10,
              border: `1px solid ${accent}44`,
              backgroundColor: `${accent}12`,
              padding: "8px 14px",
              fontSize: 18,
              fontWeight: 700,
              color: accent,
            }}
          >
            {formula}
          </code>
        ) : null}
      </div>
      <ProgressBar accent={accent} />
    </AbsoluteFill>
  );
}

function ProgressBar({ accent }: { accent: string }) {
  const frame = useCurrentFrame();
  return (
    <div style={{ marginTop: 18, height: 3, borderRadius: 3, backgroundColor: "#18181b", overflow: "hidden" }}>
      <div
        style={{
          height: "100%",
          width: `${(frame / 420) * 100}%`,
          backgroundColor: accent,
          borderRadius: 3,
        }}
      />
    </div>
  );
}

/** Little labeled box used by the scenes. */
export function StageBox({
  x,
  y,
  w,
  h,
  label,
  sublabel,
  color,
  filled = 0,
  dashed = false,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  sublabel?: string;
  color: string;
  filled?: number;
  dashed?: boolean;
}) {
  return (
    <div
      style={{
        position: "absolute",
        left: `${x}%`,
        top: `${y}%`,
        width: `${w}%`,
        height: `${h}%`,
        borderRadius: 14,
        border: `${dashed ? "2px dashed" : "2px solid"} ${color}${dashed ? "88" : "cc"}`,
        backgroundColor: `${color}${filled > 0 ? "1a" : "0d"}`,
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 4,
      }}
    >
      <span style={{ fontSize: 17, fontWeight: 800, color }}>{label}</span>
      {sublabel ? <span style={{ fontSize: 12, color: MUTED }}>{sublabel}</span> : null}
      {filled > 0 ? (
        <span
          style={{
            position: "absolute",
            inset: "auto 0 0 0",
            height: `${Math.min(100, filled)}%`,
            backgroundColor: `${color}2e`,
            borderTop: `2px solid ${color}`,
            transition: "none",
          }}
        />
      ) : null}
    </div>
  );
}
