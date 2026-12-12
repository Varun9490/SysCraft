'use client';

import { ArrowRight } from "@/components/ui/icons";
import {
  MagneticLink,
  ScrollReveal,
  SpotlightGrid,
} from "@/components/ui/interactive";
import { HeroCanvasLoader } from "./HeroCanvasLoader";
import { ResumePill } from "./ResumePill";

/**
 * The masthead: one claim, one action, one live figure. The headline is set in
 * the display serif and the second line carries the italic accent; everything
 * else stays in the working sans / mono register.
 */
export function Hero() {
  return (
    <section className="relative overflow-hidden border-b border-line/60">
      <SpotlightGrid grid="dot" color="rgb(var(--accent) / 0.1)" radius={460} className="opacity-60" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-48 top-16 h-80 w-80 rounded-full bg-brass/[0.05] blur-3xl"
      />

      <div className="section-container relative grid gap-14 py-16 md:py-20 lg:grid-cols-12 lg:items-start lg:gap-10 lg:py-16">
        <div className="min-w-0 lg:col-span-5">
          <ScrollReveal y={12} blur={0} duration={0.5}>
            <span className="kicker">A quiet place to learn systems</span>
          </ScrollReveal>

          <h1 className="mt-7 font-display text-[clamp(2rem,3.4vw,2.5rem)] font-medium leading-[1.02] tracking-[-0.03em] text-content">
            <span className="block animate-fade-in-up">Learn system design</span>
            <span className="block animate-fade-in-up italic text-brass [animation-delay:120ms]">
              by running it<span className="not-italic text-content">.</span>
            </span>
          </h1>

          <ScrollReveal delay={0.22} y={18}>
            <p className="mt-6 max-w-xl text-pretty text-[15px] leading-relaxed text-content-secondary">
              Break a small architecture, inspect its SLOs, and apply the one fix that brings it back.
              Every lesson is a system you can touch.
            </p>
          </ScrollReveal>

          <ScrollReveal delay={0.32} y={18}>
            <div className="mt-9 flex flex-col items-start gap-4 sm:flex-row sm:items-center">
              <MagneticLink
                href="/paths/foundations/single-server"
                className="group inline-flex items-center gap-3 bg-brass px-5 py-3 font-mono text-[10.5px] font-semibold uppercase tracking-[0.16em] text-ink transition-colors hover:bg-brass-bright"
              >
                <span aria-hidden="true" className="text-ink/55">01</span>
                Start the learning path
                <ArrowRight size={14} className="transition-transform duration-300 group-hover:translate-x-1" />
              </MagneticLink>
              <MagneticLink
                href="/labs"
                className="group inline-flex items-center gap-2 border-b border-line-strong px-1 py-2.5 font-mono text-[10.5px] uppercase tracking-[0.16em] text-content-secondary transition-colors hover:border-brass hover:text-content"
              >
                Open the interactive lab
                <ArrowRight size={13} className="transition-transform duration-300 group-hover:translate-x-1" />
              </MagneticLink>
            </div>
          </ScrollReveal>

          <div className="mt-6 min-h-[30px]">
            <ResumePill />
          </div>
        </div>

        <div className="relative min-w-0 lg:col-span-7">
          <ScrollReveal y={24} delay={0.12} duration={0.8}>
            <figure className="hero-figure">
              <div className="flex items-baseline justify-between gap-4 border-b border-line/70 pb-2 font-mono text-[9px] uppercase tracking-[0.2em] text-content-tertiary">
                <span className="text-brass">Fig. 01</span>
                <span>A small architecture, under load</span>
              </div>

              <div className="plate mt-3 p-2">
                <HeroCanvasLoader />
              </div>

              <figcaption className="mt-3 flex flex-wrap items-center justify-between gap-2 font-mono text-[9px] uppercase tracking-[0.18em] text-content-tertiary">
                <span className="inline-flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-healthy" aria-hidden="true" />
                  Live model
                </span>
                <span>Break · inspect · repair</span>
              </figcaption>
            </figure>
          </ScrollReveal>
        </div>
      </div>
    </section>
  );
}
