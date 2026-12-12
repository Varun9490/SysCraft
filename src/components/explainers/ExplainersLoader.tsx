'use client';

import dynamic from "next/dynamic";

/**
 * Remotion's player touches browser APIs, so the gallery is client-only.
 * `ssr: false` keeps it out of the static-export prerender entirely.
 */
const ExplainersPageContent = dynamic(
  () => import("./ExplainersPageContent").then((module) => module.ExplainersPageContent),
  {
    ssr: false,
    loading: () => (
      <div className="flex min-h-[60vh] items-center justify-center text-[13px] text-zinc-500">
        Loading explainers…
      </div>
    ),
  },
);

export function ExplainersLoader() {
  return <ExplainersPageContent />;
}
