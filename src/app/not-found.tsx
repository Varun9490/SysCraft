import Link from "next/link";
import { SiteChrome } from "@/components/nav/SiteChrome";
import { ArrowRight } from "@/components/ui/icons";

/**
 * Branded 404 for static export. This is a Server Component with no browser
 * globals at module scope, so it prerenders to `out/404.html` cleanly. Next
 * injects `noindex` on not-found responses automatically; we deliberately do
 * not emit a canonical here.
 */
const RECOVERY_LINKS = [
  {
    href: "/",
    label: "Home",
    detail: "Back to the starting line and the full overview.",
  },
  {
    href: "/paths",
    label: "Learning paths",
    detail: "The primary seven-track curriculum, in order.",
  },
  {
    href: "/map",
    label: "Knowledge map",
    detail: "See how the tracks, prerequisites, and labs connect.",
  },
  {
    href: "/labs",
    label: "Guided labs",
    detail: "Design a real system and run it under load.",
  },
  {
    href: "/tools",
    label: "Tools",
    detail: "Capacity, cache, error-budget, and notation helpers.",
  },
  {
    href: "/blogs",
    label: "Field notes",
    detail: "Short write-ups on the trade-offs behind real systems.",
  },
] as const;

export default function NotFound() {
  return (
    <SiteChrome>
      <main className="section-container relative flex min-h-[60vh] flex-col justify-center overflow-hidden py-20">
        <span
          aria-hidden="true"
          className="ghost-num pointer-events-none absolute -right-4 top-8 select-none text-[clamp(9rem,24vw,19rem)] leading-none opacity-60"
        >
          404
        </span>

        <p className="kicker">404 · Route not found</p>
        <h1 className="mt-6 max-w-2xl text-balance font-display text-[clamp(2.4rem,5vw,3.6rem)] leading-[1.02] tracking-[-0.025em] text-content">
          This part of the canvas is empty.
        </h1>
        <p className="mt-6 max-w-2xl text-pretty text-[15px] leading-relaxed text-content-secondary">
          The page you asked for does not exist at this address. Nothing was lost — your local progress
          and designs stay in this browser. Pick a well-known route below to get back on track.
        </p>

        <section aria-label="Recommended pages" className="mt-12 max-w-4xl border-t border-line/70">
          {RECOVERY_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="group grid items-baseline gap-x-5 gap-y-1 border-b border-line/70 py-4 transition-colors hover:bg-app/25 sm:grid-cols-[10rem_1fr_auto]"
            >
              <span className="font-display text-[18px] leading-tight text-content transition-colors group-hover:text-brass-bright">
                {link.label}
              </span>
              <span className="text-[13px] leading-relaxed text-content-secondary">{link.detail}</span>
              <span className="flex items-center gap-3 font-mono text-[10px] uppercase tracking-[0.12em] text-brass/80">
                {link.href}
                <ArrowRight
                  size={13}
                  aria-hidden="true"
                  className="shrink-0 -translate-x-1 text-brass opacity-0 transition-[transform,opacity] duration-300 group-hover:translate-x-0 group-hover:opacity-100"
                />
              </span>
            </Link>
          ))}
        </section>

        <p className="mt-10 max-w-2xl text-[12px] leading-relaxed text-content-tertiary">
          Followed an old link? The archive at{" "}
          <Link href="/learn" className="link-ink text-content-secondary">
            /learn
          </Link>{" "}
          still holds the earlier lessons, but the seven guided paths are the current curriculum.
        </p>
      </main>
    </SiteChrome>
  );
}
