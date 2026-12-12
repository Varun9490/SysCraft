'use client';

import Link from "next/link";
import { LogoMark } from "./SiteHeader";
// Counts only — never import the derived manifest (or the registries it reads)
// into the shared shell: every route renders this footer.
import { CONTENT_SUMMARY } from "@/data/contentSummary";

const DISCOVER_LINKS = [
  { href: "/blogs", label: "Engineering blogs" },
  { href: "/map", label: "Topic map" },
  { href: "/tools", label: "Tools" },
  { href: "/quiz", label: "Recall quiz" },
  { href: "/reference/numbers", label: "Numbers & claims" },
] as const;

const BUILD_LINKS = [
  { href: "/paths", label: "Learning paths" },
  { href: "/canvas", label: "Canvas workspace" },
  { href: "/labs", label: "Guided labs" },
  { href: "/labs?mode=war-room", label: "War room" },
  { href: "/security", label: "Security architecture" },
] as const;

const LIBRARY_LINKS = [
  { href: "/wiki/primitives", label: "Primitive library" },
  { href: "/encyclopedia", label: "Encyclopedia" },
  { href: "/wiki/graph", label: "Knowledge graph" },
] as const;

/** The secondary, older surfaces — still live, but clearly grouped. */
const ARCHIVE_LINKS = [
  { href: "/learn", label: "Lesson archive" },
  { href: "/wiki", label: "Wiki" },
  { href: "/topics", label: "Topics" },
  { href: "/roadmap", label: "Roadmap" },
  { href: "/case-studies", label: "Case studies" },
] as const;

const RELATED_ARCHIVE = [
  { href: "/practice", label: "Practice" },
  { href: "/progress", label: "Your progress" },
] as const;

function FooterHeading({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="font-mono text-[10px] font-medium uppercase tracking-[0.2em] text-content-tertiary">
      {children}
    </h3>
  );
}

function FooterList({ links }: { links: readonly { href: string; label: string }[] }) {
  return (
    <ul className="mt-4 space-y-2.5">
      {links.map((link) => (
        <li key={link.href}>
          <Link
            href={link.href}
            className="group inline-flex items-baseline gap-2 text-[13px] text-content-secondary transition-colors hover:text-content"
          >
            <span
              aria-hidden="true"
              className="h-px w-0 self-center bg-brass transition-[width] duration-300 group-hover:w-3"
            />
            {link.label}
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-line/70 bg-ink">
      <div className="section-container py-16">
        <div className="grid gap-12 md:grid-cols-12 md:gap-8">
          <div className="md:col-span-5">
            <Link href="/" className="inline-flex items-center gap-3" aria-label="SysCraft home">
              <LogoMark size={26} />
              <span className="font-display text-[22px] font-medium leading-none tracking-tight text-content">
                SysCraft<span className="text-brass">.</span>
              </span>
            </Link>
            <p className="mt-6 max-w-sm text-balance font-display text-[26px] leading-[1.18] text-content">
              Build the system. Then let it fail on purpose.
            </p>
            <p className="mt-4 max-w-xs text-[13px] leading-relaxed text-content-secondary">
              Learn system design by watching a small architecture run, then reading the idea in a story
              and in engineer language.
            </p>
            <p className="mt-6 flex flex-wrap gap-x-2 gap-y-1 font-mono text-[10px] uppercase leading-relaxed tracking-[0.14em] text-content-tertiary tabular-nums">
              <span>{CONTENT_SUMMARY.tracks} paths</span>
              <span aria-hidden="true">/</span>
              <span>{CONTENT_SUMMARY.pathLessons} lessons</span>
              <span aria-hidden="true">/</span>
              <span>{CONTENT_SUMMARY.labs} labs</span>
              <span aria-hidden="true">/</span>
              <span>{CONTENT_SUMMARY.primitives} primitives</span>
            </p>
          </div>

          <nav aria-label="Footer" className="grid gap-10 sm:grid-cols-3 md:col-span-7">
            <div>
              <FooterHeading>Discover</FooterHeading>
              <FooterList links={DISCOVER_LINKS} />
            </div>

            <div>
              <FooterHeading>Build</FooterHeading>
              <FooterList links={BUILD_LINKS} />
            </div>

            <div>
              <FooterHeading>Library</FooterHeading>
              <FooterList links={LIBRARY_LINKS} />
              <div className="mt-6 border-l border-line/70 pl-4">
                <FooterHeading>Archive</FooterHeading>
                <ul className="mt-3 grid grid-cols-1 gap-x-3 gap-y-2">
                  {ARCHIVE_LINKS.map((link) => (
                    <li key={link.href}>
                      <Link
                        href={link.href}
                        className="text-[12.5px] text-content-secondary transition-colors hover:text-content"
                      >
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1">
                  {RELATED_ARCHIVE.map((link) => (
                    <Link
                      key={link.href}
                      href={link.href}
                      className="text-[11.5px] text-content-tertiary transition-colors hover:text-content"
                    >
                      {link.label}
                    </Link>
                  ))}
                </p>
              </div>
            </div>
          </nav>
        </div>

        <div className="mt-14 flex flex-col gap-4 border-t border-line/70 pt-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[12px] leading-relaxed text-content-tertiary">
            No account. Your canvas and progress live in this browser.
          </p>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-content-tertiary">
            <span>© 2026 SysCraft</span>
            <Link href="/pricing" className="link-ink">
              Free &amp; pricing
            </Link>
            <Link href="/settings" className="link-ink">
              Settings
            </Link>
            <a
              href="https://github.com/Varun9490/SysCraft"
              target="_blank"
              rel="noopener noreferrer"
              className="link-ink"
            >
              Source on GitHub
            </a>
            <Link href="/privacy" className="link-ink">
              Privacy &amp; what leaves the browser
            </Link>
          </p>
        </div>

        <p className="mt-6 font-mono text-[9px] uppercase tracking-[0.22em] text-content-tertiary/70">
          Set in Fraunces, Outfit &amp; IBM Plex Mono · Printed on a warm charcoal canvas
        </p>
      </div>
    </footer>
  );
}
