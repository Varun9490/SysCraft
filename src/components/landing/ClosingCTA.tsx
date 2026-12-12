'use client';

import Link from "next/link";
import { ArrowRight } from "@/components/ui/icons";
import { MagneticLink, ScrollReveal, SpotlightGrid } from "@/components/ui/interactive";
// Count snapshot only — the landing shell must not pull in content registries.
import { CONTENT_SUMMARY } from "@/data/contentSummary";

const QUICK_STARTS = [
  { label: "URL shortener", meta: "caching · redirects", href: "/labs/bitly-url-shortener" },
  { label: "Rate limiter", meta: "admission · quotas", href: "/labs/distributed-rate-limiter" },
  { label: "WhatsApp chat", meta: "presence · delivery", href: "/labs/whatsapp-chat" },
] as const;

/**
 * The closing spread: a display claim on the left, a short index of real
 * starting points on the right. No boxed CTA card — the page ends as it began,
 * on type and a hairline.
 */
export function ClosingCTA() {
  return (
    <section className="relative overflow-hidden border-t border-line/60">
      <SpotlightGrid grid="dot" color="rgb(var(--accent) / 0.1)" radius={480} className="opacity-50" />

      <div className="section-container relative py-16 md:py-24">
        <ScrollReveal>
          <div className="grid gap-12 lg:grid-cols-12 lg:gap-10">
            <div className="lg:col-span-7">
              <span className="kicker">Start with a constraint</span>
              <h2 className="mt-5 max-w-xl text-balance font-display text-[clamp(2.1rem,4.6vw,3.5rem)] leading-[1.02] tracking-[-0.025em] text-content">
                Pick a system.
                <br />
                <span className="italic text-brass">See what breaks.</span>
              </h2>
              <p className="mt-6 max-w-xl text-pretty text-[14px] leading-relaxed text-content-secondary">
                An empty canvas, a short brief, and a grader that checks your SLOs, budget, and
                topology. No account, no setup — your designs stay in this browser.
              </p>

              <div className="mt-9 flex flex-col items-start gap-4 sm:flex-row sm:items-center">
                <MagneticLink
                  href="/labs"
                  className="group inline-flex items-center gap-3 bg-brass px-5 py-3 font-mono text-[10.5px] font-semibold uppercase tracking-[0.16em] text-ink transition-colors hover:bg-brass-bright"
                >
                  <span aria-hidden="true" className="text-ink/55">01</span>
                  Open the labs
                  <ArrowRight size={14} className="transition-transform duration-300 group-hover:translate-x-1" />
                </MagneticLink>
                <MagneticLink
                  href="/paths/foundations/single-server"
                  className="group inline-flex items-center gap-2 border-b border-line-strong px-1 py-2.5 font-mono text-[10.5px] uppercase tracking-[0.16em] text-content-secondary transition-colors hover:border-brass hover:text-content"
                >
                  Read the first lesson
                  <ArrowRight size={13} className="transition-transform duration-300 group-hover:translate-x-1" />
                </MagneticLink>
              </div>

              <p className="mt-7 font-mono text-[10px] uppercase tracking-[0.16em] text-content-tertiary">
                No signup · {CONTENT_SUMMARY.labs} labs · Local-first
              </p>
            </div>

            <div className="lg:col-span-5 lg:border-l lg:border-line/60 lg:pl-10">
              <p className="index">Jump straight in</p>
              <ul className="mt-2 divide-y divide-line/60 border-t border-line/60">
                {QUICK_STARTS.map((item, index) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className="group flex items-center gap-4 py-4 transition-colors hover:text-brass"
                    >
                      <span className="font-mono text-[11px] tabular-nums text-brass/80">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-display text-[17px] leading-tight text-content transition-colors group-hover:text-brass-bright">
                          {item.label}
                        </span>
                        <span className="mt-1 block truncate font-mono text-[10px] uppercase tracking-[0.14em] text-content-tertiary">
                          {item.meta}
                        </span>
                      </span>
                      <ArrowRight
                        size={14}
                        aria-hidden="true"
                        className="shrink-0 -translate-x-1 text-brass opacity-0 transition-[transform,opacity] duration-300 group-hover:translate-x-0 group-hover:opacity-100"
                      />
                    </Link>
                  </li>
                ))}
              </ul>
              <Link
                href="/labs"
                className="mt-6 inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.16em] text-content-tertiary transition-colors hover:text-brass"
              >
                All {CONTENT_SUMMARY.labs} labs
                <ArrowRight size={12} />
              </Link>
            </div>
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
}
