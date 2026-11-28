'use client';

import { useRef, type KeyboardEvent } from 'react';
import { LayoutGroup, motion, useReducedMotion } from 'framer-motion';
import {
  MASTERY_DEPTHS,
  MASTERY_DEPTH_META,
  type MasteryDepth,
} from '@/learning/platform/types';

/**
 * Persistent Noob → Builder → Senior → Pro depth control.
 *
 * One shared-layout pill moves between options instead of swapping backgrounds,
 * and the control follows the radiogroup keyboard pattern (arrow keys wrap,
 * Home/End jump, roving tab stop). Motion collapses to zero under reduced
 * motion; the selected option is always announced via aria-checked.
 */
export function MasteryDepthDial({
  depth,
  onChange,
  label = 'Mastery depth',
  id = 'default',
}: {
  depth: MasteryDepth;
  onChange: (depth: MasteryDepth) => void;
  label?: string;
  id?: string;
}) {
  const reduce = useReducedMotion();
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const groupId = `mastery-depth-${id}`;
  const pillTransition = reduce
    ? { duration: 0 }
    : ({ type: 'spring', stiffness: 420, damping: 34, mass: 0.7 } as const);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    let next = index;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      next = (index + 1) % MASTERY_DEPTHS.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      next = (index - 1 + MASTERY_DEPTHS.length) % MASTERY_DEPTHS.length;
    } else if (event.key === 'Home') {
      next = 0;
    } else if (event.key === 'End') {
      next = MASTERY_DEPTHS.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    onChange(MASTERY_DEPTHS[next]);
    buttons.current[next]?.focus();
  };

  return (
    <LayoutGroup id={groupId}>
      <div
        role="radiogroup"
        aria-label={label}
        className="inline-flex flex-wrap gap-1 rounded-full border border-line bg-app-raised p-1"
      >
        {MASTERY_DEPTHS.map((value, index) => {
          const active = value === depth;
          return (
            <button
              key={value}
              ref={(element) => {
                buttons.current[index] = element;
              }}
              type="button"
              role="radio"
              aria-checked={active}
              tabIndex={active ? 0 : -1}
              onClick={() => onChange(value)}
              onKeyDown={(event) => handleKeyDown(event, index)}
              title={MASTERY_DEPTH_META[value].hint}
              className={`relative rounded-full px-3 py-1.5 text-[11.5px] font-medium transition-colors sm:px-3.5 ${
                active ? 'text-ink' : 'text-content-secondary hover:text-content'
              }`}
            >
              {active ? (
                <motion.span
                  layoutId={`${groupId}-pill`}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-full bg-brass"
                  transition={pillTransition}
                />
              ) : null}
              <span className="relative z-10">{MASTERY_DEPTH_META[value].label}</span>
            </button>
          );
        })}
      </div>
    </LayoutGroup>
  );
}
