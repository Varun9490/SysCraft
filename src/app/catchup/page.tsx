"use client";

import dynamic from "next/dynamic";

/**
 * The whole Catch Up workspace is client-only: React Flow, Framer Motion,
 * Dexie and the Capacitor plugins must never run during Node prerendering.
 */
const CatchUpApp = dynamic(
  () => import("@/components/catchup/CatchUpApp").then((m) => m.CatchUpApp),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[100dvh] items-center justify-center bg-[#0a0b0e]">
        <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#63e6be]">
          catching up
        </span>
      </div>
    ),
  },
);

export default function CatchUpPage() {
  return (
    <>
      <h1 className="sr-only">Catch Up — system design revision</h1>
      <CatchUpApp />
    </>
  );
}
