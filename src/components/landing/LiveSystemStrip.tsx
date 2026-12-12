'use client';

const PHASES = [
  { label: "Break", detail: "spike traffic 3×, kill an API node, or simulate an attack" },
  { label: "Inspect", detail: "read p50/p99, errors, and RPS against their SLOs" },
  { label: "Apply Fix", detail: "restore the node and re-enable the edge shield" },
  { label: "Stabilize", detail: "watch the backlog drain and the SLOs recover" },
] as const;

/**
 * The teaching loop, set as a printed procession: four numbered stations on a
 * single rule. No beams or connectors — the order is carried by the numerals
 * and the column rules.
 */
export function LiveSystemStrip() {
  return (
    <section className="border-b border-line/60">
      <div className="section-container py-10 md:py-12">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <p className="kicker">One loop, every lesson</p>
          <p className="max-w-md text-[12px] leading-relaxed text-content-tertiary">
            Run the same loop in the model above: break it, inspect the evidence, apply one fix, and
            watch it stabilize.
          </p>
        </div>

        <ol className="mt-8 grid gap-x-6 sm:grid-cols-2 lg:grid-cols-4">
          {PHASES.map((phase, index) => (
            <li
              key={phase.label}
              className="group border-t border-line/70 py-5 lg:border-l lg:border-t-0 lg:px-6 lg:py-1 lg:first:border-l-0 lg:first:pl-0"
            >
              <span
                aria-hidden="true"
                className="block font-display text-[32px] leading-none text-brass/70 tabular-nums transition-colors group-hover:text-brass"
              >
                {String(index + 1).padStart(2, "0")}
              </span>
              <span className="mt-4 block font-display text-[19px] leading-tight text-content">
                {phase.label}
              </span>
              <span className="mt-2 block max-w-[26ch] text-[12px] leading-relaxed text-content-tertiary">
                {phase.detail}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
