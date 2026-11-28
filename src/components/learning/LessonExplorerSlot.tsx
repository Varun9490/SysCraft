'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import type { LessonExplorerSlot as Slot } from './lessonExplorerSlots';

/**
 * Client-only, on-demand explorer mount. Nothing from the fan-out or scale
 * bundles is imported into a lesson until the reader actually opens the slot,
 * and the launcher never changes layout above the reader's scroll position.
 */
function ExplorerLoading() {
  return (
    <div
      className="mt-4 min-h-[240px] rounded-xl border border-line bg-app/40 p-4 text-[12px] text-content-tertiary"
      role="status"
    >
      Preparing explorer…
    </div>
  );
}

const ConceptFanoutLazy = dynamic(
  () => import('./ConceptFanout').then((module) => module.ConceptFanout),
  { ssr: false, loading: ExplorerLoading },
);

const FanoutCompareLazy = dynamic(
  () => import('./FanoutCompare').then((module) => module.FanoutCompare),
  { ssr: false, loading: ExplorerLoading },
);

const ScaleScrubberLazy = dynamic(
  () => import('./ScaleScrubber').then((module) => module.ScaleScrubber),
  { ssr: false, loading: ExplorerLoading },
);

const KIND_LABEL: Record<Slot['kind'], string> = {
  'fanout-concept': 'Fan-out explorer',
  'fanout-compare': 'Strategy comparison',
  scale: 'Scale explorer',
};

export function LessonExplorerSlot({ slot }: { slot: Slot }) {
  const [open, setOpen] = useState(false);

  return (
    <section
      className="mt-5 rounded-2xl border border-line bg-app-raised/40 p-4 sm:p-5"
      aria-label={`${KIND_LABEL[slot.kind]}: ${slot.label}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-brass">
            {KIND_LABEL[slot.kind]}
          </p>
          <h3 className="mt-1 text-[14px] font-semibold text-content">{slot.label}</h3>
          <p className="mt-1 max-w-2xl text-[12px] leading-relaxed text-content-secondary">
            {slot.rationale}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((current) => !current)}
          aria-expanded={open}
          aria-controls={`explorer-${slot.lessonId}-${slot.stepIndex}`}
          className="shrink-0 rounded-full border border-brass/50 px-3 py-1.5 text-[11.5px] font-semibold text-brass transition-colors hover:bg-brass/10"
        >
          {open ? 'Hide explorer' : 'Open explorer'}
        </button>
      </div>
      <div id={`explorer-${slot.lessonId}-${slot.stepIndex}`}>
        {open ? (
          slot.kind === 'fanout-concept' ? (
            <div className="mt-4">
              <ConceptFanoutLazy />
            </div>
          ) : slot.kind === 'fanout-compare' ? (
            <div className="mt-4">
              <FanoutCompareLazy />
            </div>
          ) : (
            <div className="mt-4">
              <ScaleScrubberLazy />
            </div>
          )
        ) : null}
      </div>
    </section>
  );
}
