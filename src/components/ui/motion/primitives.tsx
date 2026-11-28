'use client';

import { forwardRef, type ReactNode } from "react";
import { motion, type HTMLMotionProps, type Transition } from "framer-motion";
import { useMotionPreferences } from "@/components/ui/interactive/useMotionPreferences";

/**
 * Shared motion vocabulary for the shell.
 *
 * Every export reads the existing SSR-safe `useMotionPreferences` hook, whose
 * server snapshot starts in the reduced-motion state. That means prerendered
 * HTML is always visible and static; motion is opted into only after hydration
 * when the visitor has not asked the OS to reduce it. No new dependencies.
 */

export const EASE_OUT = [0.22, 1, 0.36, 1] as const;

export const SPRING = {
  snap: { type: "spring", stiffness: 420, damping: 34, mass: 0.7 },
  soft: { type: "spring", stiffness: 260, damping: 28, mass: 0.8 },
  popover: { type: "spring", stiffness: 360, damping: 30, mass: 0.6 },
} as const satisfies Record<string, Transition>;

export type SpringProfile = keyof typeof SPRING;

export interface MotionSafety {
  reduced: boolean;
  finePointer: boolean;
}

export function useMotionSafety(): MotionSafety {
  const { reducedMotion, finePointer } = useMotionPreferences();
  return { reduced: reducedMotion, finePointer };
}

/** A spring that collapses to an instant change when motion is reduced. */
export function useSpringTransition(profile: SpringProfile = "snap"): Transition {
  const { reduced } = useMotionSafety();
  return reduced ? { duration: 0 } : SPRING[profile];
}

/**
 * Shared-layout active indicator. `layoutId` must be unique per visual group
 * (desktop nav and mobile nav use different ids) so two mounted copies never
 * fight over the same pill.
 */
export function SharedLayoutIndicator({
  layoutId,
  className = "",
}: {
  layoutId: string;
  className?: string;
}) {
  const { reduced } = useMotionSafety();
  return (
    <motion.span
      aria-hidden="true"
      layoutId={layoutId}
      className={`pointer-events-none absolute inset-0 rounded-md bg-brass/10 ring-1 ring-inset ring-brass/25 ${className}`}
      transition={reduced ? { duration: 0 } : SPRING.snap}
    />
  );
}

export interface SurfacePopoverProps extends Omit<HTMLMotionProps<"div">, "id" | "role"> {
  open: boolean;
  id: string;
  labelledBy: string;
  align?: "left" | "right";
  inline?: boolean;
}

/**
 * Quiet elevated surface used by the header popovers. Positioning is owned by
 * the caller via `className`; `inline` switches to in-flow layout for the
 * mobile disclosure menu.
 */
export const SurfacePopover = forwardRef<HTMLDivElement, SurfacePopoverProps>(
  function SurfacePopover(
    { open, id, labelledBy, align = "left", inline = false, className = "", children, ...rest },
    ref,
  ) {
    const { reduced } = useMotionSafety();
    if (!open) return null;

    const position = inline
      ? "relative w-full"
      : `absolute top-[calc(100%+8px)] z-50 w-[min(92vw,22rem)] ${align === "right" ? "right-0" : "left-0"}`;

    return (
      <motion.div
        {...rest}
        ref={ref}
        id={id}
        role="group"
        aria-labelledby={labelledBy}
        className={`surface-panel rounded-xl p-2 shadow-lift ${position} ${className}`}
        initial={reduced ? false : { opacity: 0, y: -6, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={reduced ? undefined : { opacity: 0, y: -4, scale: 0.99 }}
        transition={reduced ? { duration: 0 } : SPRING.popover}
      >
        {children}
      </motion.div>
    );
  },
);

/** Short cross-fade for content that swaps in place (mode/filter changes). */
export function FadeSwap({
  swapKey,
  children,
  className = "",
}: {
  swapKey: string | number;
  children: ReactNode;
  className?: string;
}) {
  const { reduced } = useMotionSafety();
  return (
    <motion.div
      key={swapKey}
      className={className}
      initial={reduced ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reduced ? { duration: 0 } : { duration: 0.24, ease: EASE_OUT }}
    >
      {children}
    </motion.div>
  );
}
