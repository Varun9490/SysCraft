'use client';

import { interpolate, useCurrentFrame } from "remotion";
import { AMBER, EMERALD, ExplainerFrame, MUTED, RED, SKY } from "./ExplainerFrame";

const NODES = ["N1", "N2", "N3", "N4", "N5"];

/**
 * Consensus (Raft-flavoured): heartbeat → leader dies → election → partition →
 * a minority leader accepts writes it can never commit → heal + rollback.
 * One story, no protocol jargon dumps.
 */
export function ConsensusScene() {
  const frame = useCurrentFrame();

  const dead = frame >= 100 && frame < 300;
  const election = frame >= 160 && frame < 250;
  const partitioned = frame >= 300 && frame < 380;
  const healed = frame >= 380;
  const leader = dead ? 2 : 0; // N3 leads after the election
  const committed = Math.min(6, 2 + Math.floor(frame / 60));
  const showUncommitted = partitioned;

  const annotation = healed
    ? "healed · uncommitted entries roll back"
    : partitioned
      ? "minority leader accepts writes it can never commit"
      : election
        ? "election timeout → request votes → majority wins"
        : dead
          ? "leader failed · followers notice the silence"
          : "leader heartbeats · followers append the log";

  return (
    <ExplainerFrame
      eyebrow="Consensus · Raft"
      title="Why a majority is the only leader that matters"
      takeaway="A leader without a quorum can still say yes. Consensus makes that yes impossible to commit."
      accent={partitioned ? RED : EMERALD}
      formula="quorum = ⌊n/2⌋ + 1"
    >
      <div style={{ position: "absolute", inset: 0 }}>
        {/* network line + partition wall */}
        <div style={{ position: "absolute", left: "6%", right: "6%", top: "26%", height: 2, backgroundColor: "#27272a" }} />
        {partitioned && (
          <div
            style={{
              position: "absolute",
              left: "39.5%",
              top: "8%",
              height: "36%",
              borderLeft: `3px dashed ${RED}`,
              display: "flex",
              alignItems: "center",
            }}
          >
            <span style={{ marginLeft: 6, fontSize: 11, color: RED, fontWeight: 700 }}>partition</span>
          </div>
        )}

        {NODES.map((name, index) => {
          const isLeader = index === leader && !(dead && index === 0);
          const isDead = dead && index === 0;
          const isCandidate = election && index === 2;
          const color = isDead ? "#52525b" : isLeader ? EMERALD : isCandidate ? AMBER : "#a1a1aa";
          const entries =
            index === 0 || index === 1
              ? showUncommitted
                ? committed + 1
                : committed
              : committed;
          return (
            <div
              key={name}
              style={{
                position: "absolute",
                left: `${6 + index * 22}%`,
                top: "12%",
                width: "10%",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 8,
              }}
            >
              <div
                style={{
                  position: "relative",
                  width: 64,
                  height: 64,
                  borderRadius: "50%",
                  border: `2px solid ${color}`,
                  backgroundColor: `${color}14`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontWeight: 800,
                  fontSize: 15,
                  color,
                  opacity: isDead ? 0.4 : 1,
                  boxShadow: isLeader ? `0 0 0 6px ${EMERALD}18` : undefined,
                }}
              >
                {name}
                {isLeader ? (
                  <span style={{ position: "absolute", top: -18, fontSize: 10, letterSpacing: "0.1em", color: EMERALD }}>LEADER</span>
                ) : null}
                {isCandidate ? (
                  <span style={{ position: "absolute", top: -18, fontSize: 10, letterSpacing: "0.1em", color: AMBER }}>VOTE?</span>
                ) : null}
                {isDead ? (
                  <span style={{ position: "absolute", bottom: -18, fontSize: 10, color: RED }}>down</span>
                ) : null}
              </div>
              <div style={{ display: "flex", flexDirection: "column-reverse", gap: 3, width: "70%", alignItems: "stretch" }}>
                {Array.from({ length: entries }, (_, slot) => {
                  const uncommitted = showUncommitted && (index === 0 || index === 1) && slot === entries - 1;
                  return (
                    <div
                      key={slot}
                      style={{
                        height: 8,
                        borderRadius: 3,
                        backgroundColor: uncommitted ? `${AMBER}bb` : `${EMERALD}bb`,
                      }}
                    />
                  );
                })}
              </div>
            </div>
          );
        })}

        {/* legend */}
        <div style={{ position: "absolute", left: 0, bottom: 0, display: "flex", gap: 18, fontSize: 12, color: MUTED }}>
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <i style={{ width: 14, height: 8, borderRadius: 3, backgroundColor: `${EMERALD}bb` }} /> committed
          </span>
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <i style={{ width: 14, height: 8, borderRadius: 3, backgroundColor: `${AMBER}bb` }} /> uncommitted
          </span>
          <span style={{ marginLeft: "auto", color: partitioned ? RED : SKY, fontWeight: 600 }}>
            {annotation}
          </span>
        </div>

        {/* quorum bracket */}
        <QuorumBracket frame={frame} />
      </div>
    </ExplainerFrame>
  );
}

function QuorumBracket({ frame }: { frame: number }) {
  const width = interpolate(frame, [0, 40], [0, 58], { extrapolateRight: "clamp" });
  return (
    <div
      style={{
        position: "absolute",
        left: "6%",
        top: "52%",
        width: `${width}%`,
        borderTop: `2px solid ${SKY}66`,
        borderLeft: `2px solid ${SKY}66`,
        borderRight: `2px solid ${SKY}66`,
        height: 14,
        borderBottom: "none",
        display: "flex",
        justifyContent: "center",
      }}
    >
      <span style={{ marginTop: 16, fontSize: 11, color: SKY }}>3 of 5 = majority</span>
    </div>
  );
}
