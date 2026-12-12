import Link from "next/link";
import { SiteChrome } from "@/components/nav/SiteChrome";

export const metadata = {
  title: "Encyclopedia moved",
  description:
    "The encyclopedia has moved to the knowledge map at /map. The original articles are still available in the wiki at /wiki.",
  // Intentional legacy policy: this stub is not a competing destination.
  alternates: { canonical: "/map" },
  robots: { index: false, follow: true },
};

export default function EncyclopediaPage() {
  return (
    <SiteChrome>
      <div className="section-container flex flex-col items-start justify-center py-24">
        <p className="kicker">Moved</p>
        <h1 className="mt-4 font-display text-[clamp(2rem,4vw,3rem)] leading-[1.05] tracking-[-0.02em] text-content">
          The encyclopedia has moved
        </h1>
        <p className="mt-4 max-w-xl text-[14px] leading-relaxed text-content-secondary">
          Explore the new knowledge map, or keep reading the original encyclopedia in the wiki.
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-6">
          <Link
            href="/map"
            className="inline-flex items-center gap-2 border-b border-brass/60 pb-1 font-mono text-[10px] uppercase tracking-[0.16em] text-brass transition-colors hover:text-brass-bright"
          >
            Open the knowledge map <span aria-hidden="true">→</span>
          </Link>
          <Link
            href="/wiki"
            className="inline-flex items-center gap-2 border-b border-line-strong pb-1 font-mono text-[10px] uppercase tracking-[0.16em] text-content-secondary transition-colors hover:text-content"
          >
            Open the wiki <span aria-hidden="true">→</span>
          </Link>
        </div>
      </div>
    </SiteChrome>
  );
}
