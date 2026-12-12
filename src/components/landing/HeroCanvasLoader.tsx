'use client';

import dynamic from "next/dynamic";
import { HERO_CANVAS_LAYOUT as layout } from "@/components/platform/hero/heroCanvasLayout";

/**
 * The interactive model is loaded only in the browser. `ssr: false` lives in
 * this Client Component, so SVG path measurement, the animation loop and the
 * Sparkline code never run during static prerendering.
 *
 * Both sides of the dynamic boundary consume the exact same HERO_CANVAS_LAYOUT
 * tokens: fixed slot heights, container-query grids, horizontal defenses,
 * evidence line and closed disclosure. Real copy is rendered in transparent
 * text where the live model uses text, so token-level typography, truncation
 * and wrap behaviour match as well as raw geometry.
 */
export function HeroCanvasSkeleton() {
  const pulse = "motion-reduce:animate-none animate-pulse bg-line/60 rounded-full";
  const hidden = "text-transparent select-none";

  return (
    <div className={layout.shell} data-hero-canvas-state="loading">
      <span className="sr-only" role="status">
        Loading the interactive system model…
      </span>

      <div aria-hidden="true">
        <div className={layout.header}>
          <div className={layout.headerCopy}>
            <div className="flex items-center gap-2">
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${pulse}`} />
              <p className={`${layout.headerStatus} ${hidden}`}>Baseline stable</p>
            </div>
            <p className={`${layout.headerDetail} ${hidden}`}>Choose a fault to start the loop.</p>
          </div>
          <span className={`${layout.headerDisclosure} block`}>
            <span className={`block h-2.5 w-28 max-w-full rounded-full ${pulse}`} style={{ animationDelay: "140ms" }} />
            <span className={`mt-1 block h-2 w-20 max-w-full rounded-full ${pulse}`} style={{ animationDelay: "180ms" }} />
          </span>
        </div>

        <div className={layout.steps}>
          {["Break", "Inspect", "Apply Fix", "Stabilize"].map((label, index) => (
            <span key={label} className={`${layout.step} ${pulse}`} style={{ animationDelay: `${index * 80}ms` }} />
          ))}
        </div>

        <div className={layout.diagram}>
          <div className="absolute inset-x-4 top-3 flex items-center justify-between">
            <span className={`h-1.5 w-20 rounded-full ${pulse}`} />
            <span className={`h-1.5 w-24 rounded-full ${pulse}`} style={{ animationDelay: "80ms" }} />
          </div>
          <div className="absolute inset-x-4 top-[42%] flex items-center justify-between gap-2">
            <span className={`h-9 w-14 rounded-lg ${pulse}`} />
            <span className={`h-7 w-20 rounded-lg ${pulse}`} style={{ animationDelay: "90ms" }} />
            <span className={`h-8 w-16 rounded-lg ${pulse}`} style={{ animationDelay: "180ms" }} />
            <span className={`h-8 w-16 rounded-lg ${pulse}`} style={{ animationDelay: "270ms" }} />
            <span className={`h-9 w-20 rounded-lg ${pulse}`} style={{ animationDelay: "360ms" }} />
          </div>
          <div className="absolute inset-x-4 bottom-3 flex gap-2">
            {[0, 1, 2, 3].map((index) => (
              <span key={index} className={`h-1.5 flex-1 rounded-full ${pulse}`} style={{ animationDelay: `${index * 90}ms` }} />
            ))}
          </div>
        </div>

        <div className={layout.telemetry}>
          {[0, 1, 2, 3].map((index) => (
            <span key={index} className={`${layout.telemetryCard} ${pulse}`} style={{ animationDelay: `${index * 100}ms` }} />
          ))}
        </div>

        <div className={layout.stats}>
          {[
            ["API · A load", "60% CPU"],
            ["API · B load", "60% CPU"],
            ["DB sees / dropped", "120 / 0 rps"],
            ["SLO state", "within target"],
          ].map(([label, value]) => (
            <div key={label}>
              <p className={`${layout.statLabel} ${hidden}`}>{label}</p>
              <p className={`${layout.statValue} ${hidden}`}>{value}</p>
            </div>
          ))}
        </div>

        <div className="mt-2 grid gap-2 lg:grid-cols-2">
          <div className={layout.shield}>
            <span className={`${layout.shieldLabel} ${hidden}`}>Edge shield</span>
            <label className={`${layout.shieldControl} ${hidden}`}>
              <input type="checkbox" disabled tabIndex={-1} className="h-3.5 w-3.5 accent-brass" />
              <span className={`${layout.shieldControlText} ${hidden}`}>standby — no hostile traffic</span>
            </label>
            <span className={`${layout.shieldVerdict} ${hidden}`}>idle</span>
          </div>

          <div className={layout.defenses}>
            <span className={`${layout.defenseLabel} ${hidden}`}>Defenses applied</span>
            {layout.defenseChipWidths.map((width, index) => (
              <span
                key={index}
                className={`${layout.defenseChip} ${width} h-[23px] border-line/60 ${pulse}`}
                style={{ animationDelay: `${120 + index * 90}ms` }}
              />
            ))}
          </div>
        </div>

        <p className={`${layout.evidence} ${hidden}`}>
          Recovery evidence: 0 degraded samples after fault · 0/2 consecutive in-SLO samples after Apply Fix
        </p>

        <div className={layout.controls}>
          <div className={layout.faults}>
            {["Spike traffic 3×", "Kill an API node", "Simulate attack"].map((label, index) => (
              <span
                key={label}
                className={`${layout.faultButton} rounded-full border border-line-strong ${pulse}`}
                style={{ animationDelay: `${index * 90}ms` }}
              />
            ))}
          </div>
          <div className={layout.actions}>
            {["Inspect", "Apply Fix", "Stabilize"].map((label, index) => (
              <span
                key={label}
                className={`${layout.actionButton} rounded-full border border-line-strong ${pulse}`}
                style={{ animationDelay: `${270 + index * 110}ms` }}
              />
            ))}
            <span
              className={`${layout.resetAction} w-[80px] rounded-full border border-line-strong ${pulse}`}
              style={{ animationDelay: "600ms" }}
            />
          </div>
        </div>

        <div className={layout.disclosure}>
          <div className={layout.disclosureSummary}>
            <span className={hidden}>Inspect the model · deterministic formulas</span>
          </div>
        </div>
      </div>
    </div>
  );
}

const HeroMiniCanvas = dynamic(
  () => import("@/components/platform/hero/HeroMiniCanvas").then((mod) => mod.HeroMiniCanvas),
  {
    ssr: false,
    loading: () => <HeroCanvasSkeleton />,
  },
);

export function HeroCanvasLoader() {
  return <HeroMiniCanvas />;
}
