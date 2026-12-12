import type { Metadata } from "next";
import { Fraunces, IBM_Plex_Mono, Outfit } from "next/font/google";
import "@xyflow/react/dist/style.css";
import "./globals.css";
import "./catchup.css";
import { NativeEntry } from "@/components/catchup/NativeEntry";
import { SiteShellGate } from "@/components/catchup/SiteShellGate";
import { BootRunner } from "@/components/shell/BootRunner";
import { ThemeBridge } from "@/components/shell/ThemeBridge";
import PlatformRuntime from "@/components/platform/shell/PlatformRuntime";
import { SITE_NAME, SITE_URL } from "@/data/contentManifest";

const outfit = Outfit({
  subsets: ["latin"],
  variable: "--font-outfit",
  display: "swap",
});

/**
 * Editorial voice: Fraunces carries every display heading, IBM Plex Mono the
 * data and index numerals. Outfit stays the interface sans. Three families,
 * three jobs, no overlap.
 */
const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
});

const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
  display: "swap",
});

/**
 * Honest, claim-free metadata. The app is free and local-first, but it is not
 * fully offline (AI tiers call APIs, WebLLM downloads weights), so we never
 * say "offline" — see the claims register (/reference/numbers) discipline.
 */
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  // No root canonical: a homepage `alternates.canonical` is inherited by every
  // child that does not override it, which previously canonicalized 184 deep
  // pages to "/". Each indexable route now declares its own canonical via
  // `canonicalAlternates()` in src/lib/seo.ts.
  title: {
    default: `${SITE_NAME} — Learn system design by running it`,
    template: `%s — ${SITE_NAME}`,
  },
  description:
    "Design real architectures on an infinite canvas, run them under load, and watch what breaks — from a single server to globally distributed systems. Free, local-first, no account.",
  applicationName: SITE_NAME,
  openGraph: {
    title: `${SITE_NAME} — Learn system design by running it`,
    description:
      "Design real architectures, run them under load, and watch what breaks — from a single server to globally distributed systems. Free, local-first, no account.",
    siteName: SITE_NAME,
    type: "website",
    url: "/",
  },
  twitter: {
    card: "summary_large_image",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${outfit.variable} ${fraunces.variable} ${plexMono.variable}`}>
      <body className="bg-ink font-sans text-content antialiased">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-brass focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-zinc-950"
        >
          Skip to main content
        </a>
        <NativeEntry />
        <BootRunner />
        <ThemeBridge />
        <SiteShellGate>
          <PlatformRuntime />
        </SiteShellGate>
        {/* Focusable skip target only — pages own their own <main>, so this
            wrapper must never become a second main landmark. */}
        <div
          id="main-content"
          tabIndex={-1}
          className="min-w-0 scroll-mt-14 focus:outline-none"
        >
          {children}
        </div>
      </body>
    </html>
  );
}
