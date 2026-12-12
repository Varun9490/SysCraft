'use client';

import { useState } from "react";
import { Player } from "@remotion/player";
import { motion } from "framer-motion";
import { Activity, ArrowRight, BrainCircuit, MemoryStick } from "@/components/ui/icons";
import { QueueingScene } from "./remotion/QueueingScene";
import { CachingScene } from "./remotion/CachingScene";
import { ConsensusScene } from "./remotion/ConsensusScene";

/**
 * Interactive explainer gallery. Each composition is ~14 seconds, loops, and
 * is scrubbable through the Remotion player controls.
 */

const EXPLAINERS = [
  {
    id: "queueing",
    title: "Why p99 explodes",
    kicker: "Queueing",
    summary: "One server, one rising arrival rate. Watch the mean wait and p99 diverge from the median.",
    steps: ["λ rises toward μ", "wait = L / λ", "p99 moves first"],
    accent: "#38bdf8",
    Icon: Activity,
    component: QueueingScene,
  },
  {
    id: "caching",
    title: "LRU vs LFU under a scan",
    kicker: "Caching",
    summary: "The same request stream through two eviction policies. A scan burst wipes one and spares the other.",
    steps: ["hot set warms the cache", "scan floods it", "frequency survives"],
    accent: "#a78bfa",
    Icon: MemoryStick,
    component: CachingScene,
  },
  {
    id: "consensus",
    title: "Why a majority matters",
    kicker: "Consensus",
    summary: "A Raft-flavoured story: heartbeats, a dead leader, an election, a partition and a rollback.",
    steps: ["leader fails", "majority elects", "minority cannot commit"],
    accent: "#34d399",
    Icon: BrainCircuit,
    component: ConsensusScene,
  },
] as const;

export function ExplainersPageContent() {
  const [activeId, setActiveId] = useState<(typeof EXPLAINERS)[number]["id"]>("queueing");
  const active = EXPLAINERS.find((item) => item.id === activeId) ?? EXPLAINERS[0];

  return (
    <main className="min-h-[100dvh] bg-zinc-950 text-zinc-100">
      <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
        <header>
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-violet-300">One idea at a time</p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">Animated explainers</h1>
          <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-zinc-400">
            Every hard idea is really three small ones stacked. Each loop below isolates one mechanism, then lets you
            scrub back and watch it break.
          </p>
        </header>

        <div className="mt-6 flex gap-2 overflow-x-auto pb-1">
          {EXPLAINERS.map(({ id, title, kicker, Icon, accent }) => {
            const selected = id === activeId;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveId(id)}
                aria-pressed={selected}
                className={`flex shrink-0 items-center gap-2 rounded-xl border px-3 py-2 text-left transition-colors ${
                  selected
                    ? "border-zinc-600 bg-zinc-900"
                    : "border-zinc-800 bg-zinc-950 hover:border-zinc-700 hover:bg-zinc-900/60"
                }`}
              >
                <Icon size={15} style={{ color: accent }} />
                <span>
                  <span className="block text-[9.5px] uppercase tracking-[0.14em] text-zinc-500">{kicker}</span>
                  <span className="block text-[12.5px] font-semibold text-zinc-200">{title}</span>
                </span>
              </button>
            );
          })}
        </div>

        <motion.section
          key={active.id}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className="mt-4 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/40"
        >
          <div className="overflow-hidden border-b border-zinc-800 bg-black">
            <Player
              // The user asked for Remotion; the gallery is non-commercial demo content.
              acknowledgeRemotionLicense
              key={active.id}
              component={active.component}
              durationInFrames={420}
              compositionWidth={960}
              compositionHeight={540}
              fps={30}
              loop
              autoPlay
              controls
              style={{ width: "100%", aspectRatio: "16 / 9" }}
            />
          </div>
          <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
            <p className="min-w-0 flex-1 text-[12.5px] leading-relaxed text-zinc-400">{active.summary}</p>
            <ol className="flex shrink-0 flex-wrap items-center gap-1.5">
              {active.steps.map((step, index) => (
                <li key={step} className="flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[10.5px] text-zinc-400">
                  <span className="font-bold" style={{ color: active.accent }}>{index + 1}</span>
                  {step}
                  {index < active.steps.length - 1 ? <ArrowRight size={10} className="text-zinc-600" /> : null}
                </li>
              ))}
            </ol>
          </div>
        </motion.section>

        <p className="mt-4 text-[11px] text-zinc-600">
          Built with Remotion compositions rendered in-browser by @remotion/player. Longer-form Manim scenes live in
          <code className="mx-1 rounded bg-zinc-900 px-1 py-0.5 text-zinc-400">manim/</code>
          for offline rendering where a Python toolchain is available.
        </p>

        <section className="mt-8" aria-label="Long-form Manim cuts">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-zinc-500">Long-form cuts · Manim</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {[
              {
                src: "/explainers/queueing.mp4",
                title: "QueueExplosion",
                caption: "ρ climbing toward 1, with the queue and p99 drawn from the same numbers.",
              },
              {
                src: "/explainers/consensus.mp4",
                title: "MajorityMatters",
                caption: "Leader failure, election, partition, then the uncommitted entry rolling back.",
              },
            ].map((video) => (
              <figure key={video.src} className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/40">
                <video
                  controls
                  loop
                  muted
                  playsInline
                  preload="metadata"
                  className="aspect-video w-full bg-black"
                  src={video.src}
                />
                <figcaption className="px-3 py-2">
                  <span className="block text-[12px] font-semibold text-zinc-200">{video.title}</span>
                  <span className="block text-[11px] leading-relaxed text-zinc-500">{video.caption}</span>
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
