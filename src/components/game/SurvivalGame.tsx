'use client';

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  ArrowLeft,
  Check,
  Cpu,
  Database,
  Flame,
  Gauge,
  Globe,
  MemoryStick,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Shield,
  Sparkles,
  Trash2,
  Trophy,
  Wallet,
  X,
  Zap,
  type LucideIcon,
} from "@/components/ui/icons";
import {
  CELL_W,
  COLS,
  EXIT_X,
  LANES,
  SERVICE_ORDER,
  SERVICE_SPECS,
  createSurvivalGame,
  demolishService,
  placeService,
  serviceCost,
  stepSurvival,
  summarizeSurvival,
  togglePause,
  upgradeService,
  type ServiceKind,
  type SurvivalState,
  type TrafficKind,
} from "@/engine/survivalCore";

const SERVICE_ICON: Record<ServiceKind, LucideIcon> = {
  firewall: Shield,
  cdn: Globe,
  api_gateway: Zap,
  compute: Cpu,
  cache: MemoryStick,
  database: Database,
  gpu: Sparkles,
  monitor: Activity,
};

const SERVICE_ACCENT: Record<ServiceKind, string> = {
  firewall: "#f87171",
  cdn: "#34d399",
  api_gateway: "#fbbf24",
  compute: "#38bdf8",
  cache: "#a78bfa",
  database: "#fb923c",
  gpu: "#e879f9",
  monitor: "#4ade80",
};

const TRAFFIC_COLOR: Record<TrafficKind, string> = {
  static: "#34d399",
  read: "#38bdf8",
  write: "#fbbf24",
  search: "#22d3ee",
  inference: "#e879f9",
  malicious: "#ef4444",
};

const TRAFFIC_LABEL: Record<TrafficKind, string> = {
  static: "static",
  read: "read",
  write: "write",
  search: "search",
  inference: "AI",
  malicious: "attack",
};

const SPEEDS = [1, 2, 3] as const;

export function SurvivalGame() {
  // The rAF loop mutates the engine state in place; React renders from a
  // shallow snapshot published at ~20 Hz so no ref is read during render.
  const [game, setGame] = useState<SurvivalState>(() => createSurvivalGame());
  const gameRef = useRef<SurvivalState>(game);
  const [selectedKind, setSelectedKind] = useState<ServiceKind>("compute");
  const [selectedServiceId, setSelectedServiceId] = useState<string | null>(null);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [rulesOpen, setRulesOpen] = useState(false);
  const speedRef = useRef<(typeof SPEEDS)[number]>(1);
  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const publish = useCallback(() => {
    setGame({ ...gameRef.current });
  }, []);

  // One rAF loop owns the clock; React only repaints the HUD at ~20 Hz and the
  // canvas layer draws packets every frame, so placement never janks.
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let hudAcc = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      stepSurvival(gameRef.current, dt * speedRef.current);
      drawRequests(canvasRef.current, gameRef.current);
      hudAcc += dt;
      if (hudAcc >= 0.05) {
        hudAcc = 0;
        setGame({ ...gameRef.current });
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const summary = summarizeSurvival(game);
  const isOver = game.status === "over";

  const restart = useCallback(() => {
    gameRef.current = createSurvivalGame();
    setSelectedServiceId(null);
    publish();
  }, [publish]);

  const selectKind = useCallback((kind: ServiceKind) => {
    setSelectedKind(kind);
    setSelectedServiceId(null);
  }, []);

  const onCellClick = useCallback(
    (col: number, lane: number) => {
      const state = gameRef.current;
      if (state.status === "over") return;
      const occupant = state.services.find((service) => service.col === col && service.lane === lane);
      if (occupant) {
        setSelectedServiceId((current) => (current === occupant.id ? null : occupant.id));
        return;
      }
      if (placeService(state, selectedKind, col, lane)) {
        setSelectedServiceId(null);
      }
      publish();
    },
    [publish, selectedKind],
  );

  const selectedService = game.services.find((service) => service.id === selectedServiceId) ?? null;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (event.key === " ") {
        event.preventDefault();
        togglePause(gameRef.current);
        setGame({ ...gameRef.current });
        return;
      }
      if (event.key === "Escape") {
        setSelectedServiceId(null);
        return;
      }
      const index = Number(event.key) - 1;
      if (index >= 0 && index < SERVICE_ORDER.length) {
        setSelectedKind(SERVICE_ORDER[index]!);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const reputationTone =
    game.reputation > 60 ? "bg-emerald-400" : game.reputation > 30 ? "bg-amber-400" : "bg-red-500";

  return (
    <main className="flex h-[100dvh] flex-col overflow-hidden bg-zinc-950 text-zinc-100">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-zinc-800/80 px-3">
        <Link href="/play" className="flex items-center gap-1.5 text-[13px] text-zinc-400 transition-colors hover:text-zinc-100">
          <ArrowLeft size={15} /> Play
        </Link>
        <span className="h-4 w-px bg-zinc-800" />
        <h1 className="text-[13px] font-semibold tracking-tight">
          Server <span className="text-emerald-400">Survival</span>
        </h1>
        <span className="hidden text-[11px] text-zinc-500 sm:inline">keep the site up · traffic escalates</span>
        <button
          type="button"
          onClick={() => setRulesOpen((open) => !open)}
          className="ml-auto rounded-lg border border-zinc-800 px-2.5 py-1 text-[11.5px] text-zinc-400 transition-colors hover:border-zinc-600 hover:text-zinc-200"
        >
          How to play
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-2 p-2 sm:p-3 lg:flex-row">
        <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
          {/* HUD */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-zinc-800/80 bg-zinc-900/40 px-3 py-2">
            <div className="flex min-w-[120px] items-center gap-2" title="Reputation: leaks and expired requests burn it. Zero ends the run.">
              <Shield size={14} className="shrink-0 text-emerald-300" />
              <div className="h-1.5 w-20 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className={`h-full rounded-full transition-[width] duration-200 ${reputationTone}`}
                  style={{ width: `${game.reputation}%` }}
                />
              </div>
              <span className="text-[12px] tabular-nums text-zinc-300">{game.reputation.toFixed(0)}</span>
            </div>
            <span className="flex items-center gap-1.5 text-[12px] tabular-nums text-emerald-300" title="Budget: earn by serving traffic, spend on placement and upkeep.">
              <Wallet size={14} /> ${game.money.toFixed(0)}
            </span>
            <span className="flex items-center gap-1.5 text-[12px] tabular-nums text-zinc-300" title="Score from served and blocked requests.">
              <Trophy size={14} className="text-amber-300" /> {game.score}
            </span>
            <span className="flex items-center gap-1.5 text-[12px] tabular-nums text-zinc-300" title="Wave: traffic steps up every 20 seconds.">
              <Flame size={14} className="text-red-400" /> wave {game.wave}
            </span>
            <span className="flex items-center gap-1.5 text-[12px] tabular-nums text-zinc-400" title="Incoming requests per second.">
              <Activity size={14} /> {game.rps.toFixed(0)} rps
            </span>

            <div className="ml-auto flex items-center gap-1.5">
              <button
                type="button"
                disabled={game.status === "over"}
                onClick={() => {
                  togglePause(gameRef.current);
                  publish();
                }}
                title="Pause / resume [space]"
                className="flex h-7 items-center gap-1.5 rounded-md bg-zinc-800 px-2.5 text-[11.5px] font-medium text-zinc-200 hover:bg-zinc-700 disabled:opacity-40"
              >
                {game.status === "running" ? <Pause size={12} /> : <Play size={12} />}
                {game.status === "running" ? "Pause" : game.status === "over" ? "Ended" : "Resume"}
              </button>
              <div className="flex overflow-hidden rounded-md border border-zinc-800">
                {SPEEDS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setSpeed(option)}
                    aria-pressed={speed === option}
                    className={`h-7 px-2 text-[11px] font-semibold ${speed === option ? "bg-zinc-100 text-zinc-950" : "text-zinc-400 hover:bg-zinc-800"}`}
                  >
                    {option}×
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={restart}
                title="Restart"
                className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                <RotateCcw size={13} />
              </button>
            </div>
          </div>

          {/* Board */}
          <div className="relative min-h-[320px] flex-1 overflow-hidden rounded-xl border border-zinc-800/80 bg-zinc-950">
            <div className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${COLS}, 1fr)`, gridTemplateRows: `repeat(${LANES}, 1fr)` }}>
              {/* eslint-disable-next-line react-hooks/refs -- onCellClick only reads the live engine inside click handlers, never during render */}
              {Array.from({ length: LANES }).map((_, lane) =>
                Array.from({ length: COLS }).map((__, col) => {
                  const service = game.services.find((candidate) => candidate.col === col && candidate.lane === lane);
                  const Icon = service ? SERVICE_ICON[service.kind] : null;
                  const accent = service ? SERVICE_ACCENT[service.kind] : "#3f3f46";
                  const affordable = game.money >= serviceCost(selectedKind);
                  return (
                    <button
                      key={`${col}-${lane}`}
                      type="button"
                      onClick={() => onCellClick(col, lane)}
                      title={
                        service
                          ? `${SERVICE_SPECS[service.kind].name} · level ${service.level} · ${service.served} served`
                          : `Place ${SERVICE_SPECS[selectedKind].name} ($${serviceCost(selectedKind)})`
                      }
                      className={`group relative m-1 flex flex-col items-center justify-center gap-1 rounded-lg border transition-colors ${
                        service
                          ? selectedServiceId === service.id
                            ? "border-zinc-100 bg-zinc-900"
                            : "border-zinc-700 bg-zinc-900/70 hover:border-zinc-500"
                          : affordable
                            ? "border-dashed border-zinc-800 hover:border-zinc-600 hover:bg-zinc-900/40"
                            : "border-dashed border-zinc-900 opacity-50"
                      }`}
                      style={service ? { borderColor: `${accent}88` } : undefined}
                    >
                      {service && Icon ? (
                        <>
                          <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-zinc-100">
                            <Icon size={14} style={{ color: accent }} />
                            {SERVICE_SPECS[service.kind].short}
                          </span>
                          <span className="text-[9.5px] uppercase tracking-wider text-zinc-500">
                            lvl {service.level} · {service.served}
                          </span>
                          <span className="absolute right-1 top-1 flex gap-0.5">
                            {Array.from({ length: service.level }).map((__, index) => (
                              <span key={index} className="h-1 w-1 rounded-full" style={{ backgroundColor: accent }} />
                            ))}
                          </span>
                        </>
                      ) : (
                        <Plus size={14} className="text-zinc-700 transition-colors group-hover:text-zinc-400" />
                      )}
                    </button>
                  );
                }),
              )}
            </div>
            <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between px-2 py-1 text-[9.5px] uppercase tracking-[0.16em] text-zinc-600">
              <span>internet →</span>
              <span>→ clients</span>
            </div>
          </div>

          {/* Palette */}
          <div className="flex gap-1.5 overflow-x-auto rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-2 [scrollbar-width:thin]">
            {SERVICE_ORDER.map((kind, index) => {
              const spec = SERVICE_SPECS[kind];
              const Icon = SERVICE_ICON[kind];
              const active = selectedKind === kind;
              const affordable = game.money >= serviceCost(kind);
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() => selectKind(kind)}
                  title={`${spec.name} — ${spec.desc} ($${spec.cost}) · key ${index + 1}`}
                  className={`flex min-w-[92px] shrink-0 flex-col items-start gap-1 rounded-lg border px-2.5 py-2 text-left transition-colors ${
                    active ? "border-zinc-500 bg-zinc-800" : "border-zinc-800 hover:border-zinc-600 hover:bg-zinc-900"
                  } ${affordable ? "" : "opacity-50"}`}
                >
                  <span className="flex w-full items-center justify-between gap-2">
                    <Icon size={14} style={{ color: SERVICE_ACCENT[kind] }} />
                    <span className="text-[10px] tabular-nums text-emerald-300">${spec.cost}</span>
                  </span>
                  <span className="text-[11px] font-semibold text-zinc-200">{spec.short}</span>
                  <span className="text-[9px] uppercase tracking-wide text-zinc-500">{index + 1} · {spec.handles.length > 0 ? spec.handles.map((h) => TRAFFIC_LABEL[h]).join(" ") : "stats"}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Side panel */}
        <aside className="flex w-full shrink-0 flex-col gap-2 lg:w-[300px]">
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-3">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-zinc-500">Selected service</p>
            {selectedService ? (
              <div className="mt-2">
                <div className="flex items-center gap-2">
                  {(() => {
                    const Icon = SERVICE_ICON[selectedService.kind];
                    return <Icon size={16} style={{ color: SERVICE_ACCENT[selectedService.kind] }} />;
                  })()}
                  <span className="text-[13px] font-semibold text-zinc-100">{SERVICE_SPECS[selectedService.kind].name}</span>
                  <span className="ml-auto rounded-full border border-zinc-700 px-1.5 text-[10px] text-zinc-400">L{selectedService.level}</span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">{SERVICE_SPECS[selectedService.kind].desc}</p>
                <div className="mt-2 flex gap-1.5">
                  <button
                    type="button"
                    disabled={selectedService.level >= 3 || game.money < serviceCost(selectedService.kind, selectedService.level + 1) - serviceCost(selectedService.kind, selectedService.level)}
                    onClick={() => {
                      upgradeService(gameRef.current, selectedService.id);
                      publish();
                    }}
                    className="flex h-7 flex-1 items-center justify-center gap-1 rounded-md bg-emerald-500/15 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-40"
                  >
                    Upgrade ${serviceCost(selectedService.kind, selectedService.level + 1) - serviceCost(selectedService.kind, selectedService.level)}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      demolishService(gameRef.current, selectedService.id);
                      setSelectedServiceId(null);
                      publish();
                    }}
                    className="flex h-7 items-center justify-center gap-1 rounded-md border border-zinc-700 px-2 text-[11px] text-zinc-400 hover:border-red-500/60 hover:text-red-300"
                  >
                    <Trash2 size={11} /> Sell
                  </button>
                </div>
              </div>
            ) : (
              <p className="mt-2 text-[11.5px] leading-relaxed text-zinc-500">
                Tap an empty tile to build the selected primitive, or tap a placed tile to upgrade or sell it.
              </p>
            )}
          </div>

          <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-3">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-zinc-500">Legend</p>
            <ul className="mt-2 grid grid-cols-2 gap-1.5">
              {(Object.keys(TRAFFIC_COLOR) as TrafficKind[]).map((kind) => (
                <li key={kind} className="flex items-center gap-1.5 text-[11px] capitalize text-zinc-400">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: TRAFFIC_COLOR[kind] }} />
                  {TRAFFIC_LABEL[kind]}
                </li>
              ))}
            </ul>
            <p className="mt-3 border-t border-zinc-800 pt-2 text-[10.5px] leading-relaxed text-zinc-500">
              A request is served by the first matching tile it crosses. Colour tells you what it needs; the
              tile tells you what can answer it.
            </p>
          </div>

          <div className="hidden rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-3 lg:block">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-zinc-500">Run stats</p>
            <div className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1 text-[11px] tabular-nums">
              <span className="text-zinc-500">served</span>
              <span className="text-right text-zinc-200">{Object.values(game.served).reduce((sum, count) => sum + count, 0)}</span>
              <span className="text-zinc-500">blocked</span>
              <span className="text-right text-emerald-300">{game.blocked}</span>
              <span className="text-zinc-500">expired</span>
              <span className="text-right text-amber-300">{game.dropped}</span>
              <span className="text-zinc-500">breaches</span>
              <span className="text-right text-red-400">{game.breaches}</span>
              <span className="text-zinc-500">peak queue</span>
              <span className="text-right text-zinc-200">{game.peakQueue}</span>
            </div>
          </div>
        </aside>
      </div>

      <AnimatePresence>
        {rulesOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
            onClick={() => setRulesOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.98 }}
              onClick={(event) => event.stopPropagation()}
              className="w-full max-w-lg rounded-2xl border border-zinc-700 bg-zinc-950 p-5 shadow-2xl"
              role="dialog"
              aria-modal="true"
              aria-label="How to play Server Survival"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold">How to play</h2>
                <button type="button" onClick={() => setRulesOpen(false)} aria-label="Close" className="text-zinc-500 hover:text-zinc-200">
                  <X size={16} />
                </button>
              </div>
              <ol className="mt-3 space-y-2.5 text-[12.5px] leading-relaxed text-zinc-300">
                <li><span className="font-semibold text-emerald-300">1 · Match traffic to tiles.</span> Requests stream in from the left. Each colour needs something specific: static → CDN, read → cache or DB, write/search → DB or compute, AI → GPU, red attacks → firewall.</li>
                <li><span className="font-semibold text-sky-300">2 · Place along the lane.</span> A request is served by the first matching tile it crosses in its lane. Cover the lanes that carry the most traffic.</li>
                <li><span className="font-semibold text-amber-300">3 · Spend like an SRE.</span> Every tile costs money up front and upkeep every second. Serving earns budget; leaks and expiries burn reputation. Zero reputation or a deep overdraft ends the run.</li>
                <li><span className="font-semibold text-fuchsia-300">4 · Survive the escalation.</span> Traffic steps up every 20 seconds and attack waves peak on a 45-second cycle. Upgrade tiles (L1→L3) before you build more.</li>
              </ol>
              <p className="mt-3 rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-[11px] text-zinc-500">
                Shortcuts: <kbd className="text-zinc-300">space</kbd> pause · <kbd className="text-zinc-300">1–8</kbd> pick a primitive · <kbd className="text-zinc-300">Esc</kbd> deselect
              </p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isOver && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          >
            <motion.div
              initial={{ opacity: 0, y: 16, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              className="w-full max-w-md rounded-2xl border border-zinc-700 bg-zinc-950 p-5 shadow-2xl"
              role="dialog"
              aria-modal="true"
              aria-label="Run complete"
            >
              <div className="flex items-center gap-2">
                <Gauge size={18} className="text-amber-300" />
                <h2 className="text-base font-bold">Run complete</h2>
                <span className="ml-auto rounded-full border border-zinc-700 px-2 py-0.5 text-[10px] uppercase tracking-wider text-zinc-400">
                  {game.reason}
                </span>
              </div>
              <p className="mt-1 text-[12px] text-zinc-400">{summary.verdict} · survived {summary.survivedSec}s to wave {summary.wave}</p>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                {[
                  ["Score", summary.score],
                  ["Served", summary.served],
                  ["Blocked", summary.blocked],
                  ["Expired", summary.dropped],
                  ["Breaches", summary.breaches],
                  ["Peak rps", summary.peakRps],
                ].map(([label, value]) => (
                  <div key={String(label)} className="rounded-lg border border-zinc-800 bg-zinc-900/50 px-2 py-1.5">
                    <p className="text-[14px] font-bold tabular-nums text-zinc-100">{value}</p>
                    <p className="text-[9.5px] uppercase tracking-wider text-zinc-500">{label}</p>
                  </div>
                ))}
              </div>
              <p className="mt-3 rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-[11.5px] leading-relaxed text-amber-200/90">
                {summary.bottleneck}
              </p>
              <Link
                href="/explainers"
                className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-sky-300 transition-colors hover:text-sky-200"
              >
                Watch why queues and quorums fail this way →
              </Link>
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={restart}
                  className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-500/15 text-[12.5px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                >
                  <RotateCcw size={13} /> Play again
                </button>
                <Link
                  href="/canvas"
                  className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-zinc-700 text-[12.5px] font-medium text-zinc-300 hover:border-zinc-500 hover:text-zinc-100"
                >
                  <Check size={13} /> Try it on the canvas
                </Link>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}

/**
 * Packet layer: draws requests and failure badges every animation frame.
 * Kept out of React so 60fps motion never re-renders the board.
 */
function drawRequests(canvas: HTMLCanvasElement | null, state: SurvivalState): void {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (width === 0 || height === 0) return;
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const laneH = height / LANES;
  const xFor = (worldX: number) => (worldX / EXIT_X) * width;

  for (const request of state.requests) {
    const x = xFor(request.x);
    const y = request.lane * laneH + laneH / 2;
    const color = TRAFFIC_COLOR[request.kind];
    ctx.beginPath();
    ctx.arc(x, y, request.kind === "malicious" ? 4.5 : 3.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 8;
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  ctx.font = "600 10px ui-monospace, monospace";
  for (const badge of state.badges) {
    const age = state.elapsedSec - badge.bornSec;
    const alpha = Math.max(0, 1 - age / 1.4);
    const x = xFor(badge.x);
    const y = badge.lane * laneH + laneH / 2 - 12 - age * 14;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = badge.tone === "bad" ? "#f87171" : "#4ade80";
    ctx.fillText(badge.text, Math.min(x, width - 40), y);
    ctx.globalAlpha = 1;
  }
}

/** Exported for tests: the cell a request must cross to be served. */
export function cellBounds(col: number): { left: number; right: number } {
  return { left: col * CELL_W, right: (col + 1) * CELL_W };
}
