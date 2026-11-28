'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { motion } from "framer-motion";
import { ScrollReveal } from "@/components/ui/interactive";
import { useMotionPreferences } from "@/components/ui/interactive/useMotionPreferences";
import {
  CACHE_STAMPEDE_CONCEPT,
  CONCEPT_REGISTERS,
  type ConceptRegister,
  type EngineerRegister,
  type SecurityRegister,
  type StoryRegister,
  type VisualRegister,
} from "./ConceptRegistersContent";

const PARTS = CONCEPT_REGISTERS;
const EASE = [0.22, 1, 0.36, 1] as const;
const CLIENT_Y = [58, 104, 150, 196] as const;
const CACHE_ENTRY_Y = [104, 116, 138, 150] as const;

/**
 * The single clock for all four registers. It lives above the tab panel, so
 * switching tabs never restarts it and no view can drift onto its own loop.
 */
const PHASE_BEATS = ["Warm cache", "TTL expiry", "Misses queue", "Shared refill"] as const;
const PHASE_MS = 1500;
/** Lists with three entries share these beats; the fourth beat completes refill. */
const THREE_BEAT = [0, 1, 2, 2] as const;

function useStampedePhase(reduced: boolean): number {
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    if (reduced || typeof window === "undefined") return;
    const timer = window.setInterval(() => {
      setPhase((current) => (current + 1) % PHASE_BEATS.length);
    }, PHASE_MS);
    return () => window.clearInterval(timer);
  }, [reduced]);

  return phase;
}

function RegisterHeader({ part }: { part: ConceptRegister }) {
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-mono text-[10px] tabular-nums text-brass-bright">{part.number}</span>
        <h3 className="text-[16px] font-medium text-content">{part.title}</h3>
        <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-brass-bright">{part.meta}</span>
      </div>
      <p className="mt-2 text-[15px] font-medium leading-relaxed text-content">{part.heading}</p>
    </div>
  );
}

function StoryRegisterView({ part, phase }: { part: StoryRegister; phase: number }) {
  const currentBeat = THREE_BEAT[phase] ?? 0;

  return (
    <div>
      <RegisterHeader part={part} />
      <div className="mt-4 grid gap-5 md:grid-cols-[minmax(0,1.2fr)_minmax(220px,0.8fr)]">
        <div>
          {part.body.map((paragraph) => (
            <p key={paragraph} className="mt-3 text-[13px] leading-relaxed text-content-secondary first:mt-0">
              {paragraph}
            </p>
          ))}
          <blockquote className="mt-4 border-l-2 border-brass/50 pl-3 text-[12px] italic leading-relaxed text-content-secondary">
            “{part.quote}”
          </blockquote>
        </div>
        <ol className="grid content-start gap-2">
          {part.timeline.map((item, index) => (
            <li
              key={item.label}
              data-beat={index === currentBeat ? "active" : undefined}
              className="rounded-lg border border-line/60 bg-app-raised/30 p-3 transition-colors data-[beat=active]:border-brass/50 data-[beat=active]:bg-brass/[0.06]"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-content-tertiary">
                  {String(index + 1).padStart(2, "0")} · {item.label}
                </span>
                <span className="font-mono text-[13px] tabular-nums text-brass-bright">{item.value}</span>
              </div>
              <p className="mt-1 text-[11px] text-content-secondary">{item.detail}</p>
            </li>
          ))}
        </ol>
      </div>
      <p className="mt-5 font-mono text-[9px] uppercase tracking-[0.14em] text-content-tertiary">{part.hint}</p>
    </div>
  );
}

function EngineerRegisterView({ part, phase }: { part: EngineerRegister; phase: number }) {
  return (
    <div>
      <RegisterHeader part={part} />
      <div className="mt-4 grid gap-5 md:grid-cols-[minmax(0,1.15fr)_minmax(220px,0.85fr)]">
        <div>
          {part.body.map((paragraph) => (
            <p key={paragraph} className="mt-3 text-[12px] leading-relaxed text-content-secondary first:mt-0">
              {paragraph}
            </p>
          ))}
          <code className="mt-4 block overflow-x-auto rounded-lg border border-brass/25 bg-brass/[0.06] px-3 py-3 font-mono text-[11px] leading-relaxed text-brass-bright">
            {part.formula}
          </code>
        </div>
        <dl className="grid grid-cols-2 content-start gap-2">
          {part.facts.map((fact, index) => (
            <div
              key={fact.label}
              data-beat={index === phase ? "active" : undefined}
              className="rounded-lg border border-line/60 bg-app-raised/30 p-3 transition-colors data-[beat=active]:border-brass/50 data-[beat=active]:bg-brass/[0.06]"
            >
              <dt className="font-mono text-[8px] uppercase tracking-[0.12em] text-content-tertiary">{fact.label}</dt>
              <dd className="mt-1.5 font-mono text-[12px] tabular-nums text-content">{fact.value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <p className="mt-5 font-mono text-[9px] uppercase tracking-[0.14em] text-content-tertiary">{part.hint}</p>
    </div>
  );
}

/**
 * Every moving value is derived from `phase` — the clock owned by
 * LessonAnatomy. There are no `repeat: Infinity` timelines here, so a Visual
 * tab opened at any moment shows exactly the beat the other registers show.
 */
function CacheStampedeDiagram({ phase, reduced }: { phase: number; reduced: boolean }) {
  const line = {
    fill: "none",
    strokeWidth: 1.3,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  const beat = { duration: reduced ? 0 : 0.55, ease: EASE } as const;
  const ttlWidth = [92, 18, 18, 92][phase] ?? 92;
  const cacheGlow = [0.03, 0.03, 0.03, 0.2][phase] ?? 0.03;
  const readerOpacity = [0.9, 1, 1, 0.55][phase] ?? 0.9;
  const queueOpacity = [0, 0, 1, 0][phase] ?? 0;
  const originOpacity = [0, 0, 0.7, 1][phase] ?? 0;
  const refillOpacity = [0, 0, 0, 1][phase] ?? 0;

  return (
    <svg
      viewBox="0 0 560 250"
      className="mt-4 block w-full"
      role="img"
      aria-label={`Cache stampede diagram, ${PHASE_BEATS[phase]}: readers arrive for one hot key, its TTL expires, misses queue at a single-flight lock, one request refills the cache from the origin, and all waiters share the result.`}
    >
      <rect x="0.5" y="0.5" width="559" height="249" rx="12" fill="rgb(var(--ink) / 0.55)" stroke="rgb(var(--line))" />
      <text x="20" y="24" fill="rgb(var(--content-secondary))" fontSize="10" fontFamily="ui-monospace, monospace">
        hot key · menu:v42
      </text>
      <text x="540" y="24" textAnchor="end" fill="rgb(var(--content-tertiary))" fontSize="9" fontFamily="ui-monospace, monospace">
        origin budget · 50 req/s
      </text>

      <text x="20" y="47" fill="rgb(var(--content-tertiary))" fontSize="8" fontFamily="ui-monospace, monospace">
        TTL
      </text>
      <rect x="48" y="39" width="92" height="7" rx="3.5" fill="rgb(var(--line))" />
      <motion.rect
        x="48"
        y="39"
        height="7"
        rx="3.5"
        fill="rgb(var(--warning))"
        initial={false}
        animate={{ width: ttlWidth, opacity: 0.9 }}
        transition={beat}
      />
      <text x="150" y="47" fill="rgb(var(--warning))" fontSize="8" fontFamily="ui-monospace, monospace">
        30 s → expiry
      </text>

      {/* Reader paths into the cache. */}
      {CLIENT_Y.map((y, index) => (
        <path
          key={`reader-${y}`}
          d={`M 42 ${y} H 112 Q 128 ${y} 142 ${CACHE_ENTRY_Y[index]} H 188`}
          {...line}
          stroke="rgb(var(--accent) / 0.42)"
        />
      ))}

      {/* Coalesced misses stop at the lock rather than fanning out. */}
      {[0, 1, 2].map((index) => (
        <path
          key={`miss-${index}`}
          d={`M 300 126 H 322 Q 334 126 334 ${108 + index * 18} H 350`}
          {...line}
          stroke="rgb(var(--danger) / 0.55)"
        />
      ))}
      <path d="M 408 126 H 454" {...line} stroke="rgb(var(--success) / 0.7)" />
      <path d="M 496 154 V 184 H 244 V 164" {...line} stroke="rgb(var(--success) / 0.55)" strokeDasharray="4 4" />

      {/* Readers — positions come from the shared beat. */}
      {CLIENT_Y.map((y, index) => (
        <g key={`client-${y}`}>
          <circle cx="28" cy={y} r="9" fill="rgb(var(--surface-raised))" stroke="rgb(var(--line-strong))" />
          <circle cx="28" cy={y - 2} r="2.2" fill="rgb(var(--content-secondary))" />
          <path d={`M 23 ${y + 5} Q 28 ${y} 33 ${y + 5}`} {...line} stroke="rgb(var(--content-secondary))" />
          <motion.circle
            r="3"
            fill="rgb(var(--accent-bright))"
            initial={false}
            animate={{
              cx: phase === 0 ? 60 + index * 24 : 188,
              cy: phase === 0 ? y : phase === 1 ? CACHE_ENTRY_Y[index] : 126,
              opacity: readerOpacity,
            }}
            transition={beat}
          />
        </g>
      ))}
      <text x="28" y="226" textAnchor="middle" fill="rgb(var(--content-tertiary))" fontSize="8" fontFamily="ui-monospace, monospace">
        readers
      </text>
      <text x="112" y="226" textAnchor="middle" fill="rgb(var(--accent))" fontSize="8" fontFamily="ui-monospace, monospace">
        10,000 req/s
      </text>

      {/* Cache. */}
      <rect x="188" y="88" width="112" height="76" rx="10" fill="rgb(var(--surface-raised))" stroke="rgb(var(--accent) / 0.7)" />
      <motion.rect
        x="189"
        y="89"
        width="110"
        height="74"
        rx="9"
        fill="rgb(var(--success))"
        initial={false}
        animate={{ opacity: cacheGlow }}
        transition={beat}
      />
      <text x="244" y="115" textAnchor="middle" fill="rgb(var(--content))" fontSize="11" fontFamily="ui-monospace, monospace">
        cache
      </text>
      <text x="244" y="132" textAnchor="middle" fill="rgb(var(--content-tertiary))" fontSize="8" fontFamily="ui-monospace, monospace">
        one shared value
      </text>
      <text x="244" y="149" textAnchor="middle" fill="rgb(var(--warning))" fontSize="8" fontFamily="ui-monospace, monospace">
        key expired
      </text>
      <text x="244" y="190" textAnchor="middle" fill="rgb(var(--content-tertiary))" fontSize="8" fontFamily="ui-monospace, monospace">
        refill serves every waiter
      </text>

      {/* Single-flight lock and queued misses. */}
      <rect x="350" y="96" width="58" height="60" rx="9" fill="rgb(var(--surface-raised))" stroke="rgb(var(--danger) / 0.7)" />
      <path d="M 379 108 V 118 M 379 134 V 144" {...line} stroke="rgb(var(--danger))" strokeWidth="4" />
      <text x="379" y="174" textAnchor="middle" fill="rgb(var(--danger))" fontSize="8" fontFamily="ui-monospace, monospace">
        single-flight lock
      </text>
      {[0, 1, 2].map((index) => (
        <motion.circle
          key={`queued-${index}`}
          r="3"
          fill="rgb(var(--danger))"
          initial={false}
          animate={{
            cx: phase >= 2 ? 344 : 300,
            cy: phase >= 2 ? 108 + index * 18 : 126,
            opacity: queueOpacity,
          }}
          transition={beat}
        />
      ))}
      <text x="322" y="207" textAnchor="middle" fill="rgb(var(--danger))" fontSize="8" fontFamily="ui-monospace, monospace">
        2,500 misses → 1 fetch
      </text>

      {/* One origin fetch. */}
      <rect x="454" y="88" width="86" height="76" rx="10" fill="rgb(var(--surface-raised))" stroke="rgb(var(--success) / 0.7)" />
      <ellipse cx="497" cy="103" rx="31" ry="8" fill="rgb(var(--ink))" stroke="rgb(var(--success) / 0.6)" />
      <path d="M 466 103 V 148 C 466 158 528 158 528 148 V 103" {...line} stroke="rgb(var(--success) / 0.6)" />
      <path d="M 466 129 C 466 139 528 139 528 129" {...line} stroke="rgb(var(--success) / 0.35)" />
      <text x="497" y="122" textAnchor="middle" fill="rgb(var(--content))" fontSize="10" fontFamily="ui-monospace, monospace">
        origin
      </text>
      <text x="497" y="190" textAnchor="middle" fill="rgb(var(--success))" fontSize="8" fontFamily="ui-monospace, monospace">
        1 request / 250 ms
      </text>
      <motion.circle
        r="3.5"
        fill="rgb(var(--success))"
        initial={false}
        animate={{
          cx: phase === 3 ? 496 : phase === 2 ? 430 : 408,
          cy: 126,
          opacity: originOpacity,
        }}
        transition={beat}
      />
      <motion.circle
        r="3"
        fill="rgb(var(--success))"
        initial={false}
        animate={{
          cx: phase === 3 ? 244 : 496,
          cy: phase === 3 ? 164 : 184,
          opacity: refillOpacity,
        }}
        transition={beat}
      />
      <text x="370" y="201" textAnchor="middle" fill="rgb(var(--success))" fontSize="8" fontFamily="ui-monospace, monospace">
        shared refill
      </text>
    </svg>
  );
}

function VisualRegisterView({
  part,
  phase,
  reduced,
}: {
  part: VisualRegister;
  phase: number;
  reduced: boolean;
}) {
  const toneClass = {
    accent: "bg-brass text-brass",
    danger: "bg-danger text-danger",
    success: "bg-success text-success",
  } as const;

  return (
    <div>
      <RegisterHeader part={part} />
      <p className="mt-2 max-w-2xl text-[12px] leading-relaxed text-content-secondary">
        {reduced ? `Static sequence — ${part.caption}` : `${PHASE_BEATS[phase]} — ${part.caption}`}
      </p>
      <div className="mt-3 flex flex-wrap gap-1.5" aria-hidden="true">
        {PHASE_BEATS.map((beat, index) => (
          <span
            key={beat}
            data-beat={index === phase ? "active" : undefined}
            className="rounded-full border border-line/60 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.1em] text-content-tertiary transition-colors data-[beat=active]:border-brass/50 data-[beat=active]:bg-brass/[0.08] data-[beat=active]:text-brass-bright"
          >
            {String(index + 1).padStart(2, "0")} · {beat}
          </span>
        ))}
      </div>
      <CacheStampedeDiagram phase={phase} reduced={reduced} />
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        {part.legend.map((item, index) => (
          <div
            key={item.label}
            data-beat={index === (THREE_BEAT[phase] ?? 0) ? "active" : undefined}
            className="flex items-start gap-2 rounded-lg border border-line/60 bg-app-raised/25 p-2.5 transition-colors data-[beat=active]:border-brass/40 data-[beat=active]:bg-brass/[0.05]"
          >
            <span aria-hidden="true" className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${toneClass[item.tone]}`} />
            <span className="min-w-0">
              <span className="block text-[11px] font-medium text-content">{item.label}</span>
              <span className="mt-0.5 block text-[10px] leading-relaxed text-content-tertiary">{item.detail}</span>
            </span>
          </div>
        ))}
      </div>
      <p className="mt-4 font-mono text-[9px] uppercase tracking-[0.14em] text-content-tertiary">{part.hint}</p>
    </div>
  );
}

function SecurityRegisterView({ part, phase }: { part: SecurityRegister; phase: number }) {
  const currentBeat = THREE_BEAT[phase] ?? 0;

  return (
    <div>
      <RegisterHeader part={part} />
      <p className="mt-3 max-w-2xl text-[12px] leading-relaxed text-content-secondary">{part.body}</p>
      <dl className="mt-4 grid gap-2 md:grid-cols-3">
        {[
          { label: "Threat", value: part.threat, tone: "text-danger" },
          { label: "Control", value: part.control, tone: "text-brass-bright" },
          { label: "Verify", value: part.verification, tone: "text-success" },
        ].map((item, index) => (
          <div
            key={item.label}
            data-beat={index === currentBeat ? "active" : undefined}
            className="rounded-lg border border-line/60 bg-app-raised/25 p-3.5 transition-colors data-[beat=active]:border-brass/40 data-[beat=active]:bg-brass/[0.05]"
          >
            <dt className={`font-mono text-[9px] uppercase tracking-[0.14em] ${item.tone}`}>{item.label}</dt>
            <dd className="mt-2 text-[11px] leading-relaxed text-content-secondary">{item.value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-5 font-mono text-[9px] uppercase tracking-[0.14em] text-content-tertiary">{part.hint}</p>
    </div>
  );
}

export function LessonAnatomy() {
  const [active, setActive] = useState(0);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const { reducedMotion: reduced } = useMotionPreferences();
  const phase = useStampedePhase(reduced);

  useEffect(() => {
    if (panelRef.current) panelRef.current.scrollTop = 0;
  }, [active]);

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    let next = index;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % PARTS.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (index - 1 + PARTS.length) % PARTS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = PARTS.length - 1;
    else return;
    event.preventDefault();
    setActive(next);
    tabRefs.current[next]?.focus();
  };

  return (
    <section className="section-container pb-24 pt-20 md:pb-32 md:pt-24">
      <div className="grid gap-10 lg:grid-cols-12 lg:gap-14">
        <ScrollReveal className="lg:col-span-4">
          <span className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.22em] text-brass-bright">
            <span className="h-px w-6 bg-brass/70" aria-hidden="true" />
            How a lesson works
          </span>
          <h2 className="mt-4 max-w-sm text-balance text-3xl font-medium tracking-tight text-content md:text-4xl">
            Four registers. One failure mode.
          </h2>
          <p className="mt-5 max-w-sm text-[14px] leading-relaxed text-content-secondary">
            {CACHE_STAMPEDE_CONCEPT.summary}
          </p>
          <div className="mt-5 inline-flex rounded-full border border-brass/30 bg-brass/[0.06] px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-brass-bright">
            {CACHE_STAMPEDE_CONCEPT.title}
          </div>
          <p className="mt-4 max-w-sm font-mono text-[10px] uppercase leading-relaxed tracking-[0.14em] text-content-tertiary">
            {CACHE_STAMPEDE_CONCEPT.logLine}
          </p>
          <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.16em] text-content-tertiary">
            Story → Engineer → Visual → Security
          </p>
          <p
            aria-hidden="true"
            className="mt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-brass-bright"
          >
            live phase · {PHASE_BEATS[phase]}
          </p>
        </ScrollReveal>

        <ScrollReveal className="lg:col-span-8" delay={0.12}>
          <div className="rounded-2xl border border-line/70 bg-app/40 p-5 md:p-7">
            <div className="relative" aria-hidden="true">
              <div className="h-px w-full bg-line/70" />
              <motion.div
                className="absolute -top-[3px] h-[7px] w-[7px] rounded-full bg-brass shadow-[0_0_10px_rgb(var(--accent)/0.8)]"
                initial={false}
                animate={{ left: `${(active + 0.5) * 25}%` }}
                transition={
                  reduced
                    ? { duration: 0 }
                    : { type: "spring", stiffness: 320, damping: 28 }
                }
              />
            </div>

            <div
              role="tablist"
              aria-label="Cache Stampede in four registers"
              aria-orientation="horizontal"
              className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4"
            >
              {PARTS.map((item, index) => (
                <button
                  key={item.number}
                  ref={(element) => { tabRefs.current[index] = element; }}
                  type="button"
                  role="tab"
                  id={`anatomy-tab-${index}`}
                  aria-controls="anatomy-panel"
                  aria-selected={active === index}
                  tabIndex={active === index ? 0 : -1}
                  onClick={() => setActive(index)}
                  onKeyDown={(event) => onTabKeyDown(event, index)}
                  className={`relative rounded-lg px-3 py-3 text-left transition-colors ${
                    active === index
                      ? "bg-app-raised/70 text-content"
                      : "text-content-tertiary hover:bg-app-raised/30 hover:text-content-secondary"
                  }`}
                >
                  <span className="block font-mono text-[10px] tabular-nums text-brass-bright">{item.number}</span>
                  <span className="mt-1 block text-[12px] font-medium">{item.title}</span>
                  {active === index && (
                    <motion.span
                      layoutId="lesson-anatomy-underline"
                      className="absolute bottom-0 left-3 right-3 h-px bg-brass"
                      transition={
                        reduced
                          ? { duration: 0 }
                          : { type: "spring", stiffness: 420, damping: 32 }
                      }
                    />
                  )}
                </button>
              ))}
            </div>

            <div
              ref={panelRef}
              id="anatomy-panel"
              role="tabpanel"
              aria-labelledby={`anatomy-tab-${active}`}
              tabIndex={0}
              className="mt-6 h-[720px] overflow-y-auto overscroll-contain rounded-xl border border-line/60 bg-ink/60 p-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brass/50 md:h-[640px] md:p-6"
            >
              <div className="relative h-full min-h-0">
                {PARTS.map((register, index) => {
                  const isActive = index === active;
                  return (
                    <motion.div
                      key={register.number}
                      data-register={register.id}
                      aria-hidden={!isActive}
                      inert={!isActive}
                      initial={false}
                      animate={{ opacity: isActive ? 1 : 0, y: isActive ? 0 : reduced ? 0 : 8 }}
                      transition={{ duration: reduced ? 0 : 0.35, ease: EASE }}
                      className={`absolute inset-0 min-w-0 ${isActive ? "pointer-events-auto" : "pointer-events-none"}`}
                    >
                      {register.id === "story" && <StoryRegisterView part={register} phase={phase} />}
                      {register.id === "engineer" && <EngineerRegisterView part={register} phase={phase} />}
                      {register.id === "visual" && (
                        <VisualRegisterView part={register} phase={phase} reduced={reduced} />
                      )}
                      {register.id === "security" && <SecurityRegisterView part={register} phase={phase} />}
                    </motion.div>
                  );
                })}
              </div>
            </div>
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
}
