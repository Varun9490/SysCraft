'use client';

import { useRef } from "react";
import { motion, useMotionValue, useSpring, useTransform } from "framer-motion";
import { useMotionPreferences } from "./interactive/useMotionPreferences";

export const EASE = [0.22, 1, 0.36, 1] as const;

/**
 * Legacy motion primitives. Each one now consults the shared SSR-safe motion
 * snapshot: the server (and a reduced-motion visitor) receives plain, visible
 * markup, so no static/no-JS content is ever hidden behind an animation.
 */

/* ------------------------------------------------------------------ */
/* Scroll reveal                                                       */
/* ------------------------------------------------------------------ */

export function Reveal({
  children,
  className,
  delay = 0,
  y = 26,
  x = 0,
  once = true,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  y?: number;
  x?: number;
  once?: boolean;
}) {
  const { reducedMotion } = useMotionPreferences();
  if (reducedMotion) return <div className={className}>{children}</div>;

  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y, x }}
      whileInView={{ opacity: 1, y: 0, x: 0 }}
      viewport={{ once, margin: "-80px" }}
      transition={{ duration: 0.7, delay, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}

export function StaggerGroup({
  children,
  className,
  stagger = 0.08,
}: {
  children: React.ReactNode;
  className?: string;
  stagger?: number;
}) {
  const { reducedMotion } = useMotionPreferences();
  if (reducedMotion) return <div className={className}>{children}</div>;

  return (
    <motion.div
      className={className}
      variants={{
        hidden: { opacity: 0 },
        show: { opacity: 1, transition: { staggerChildren: stagger, delayChildren: 0.06 } },
      }}
      initial="hidden"
      whileInView="show"
      viewport={{ once: true, margin: "-70px" }}
    >
      {children}
    </motion.div>
  );
}

export function StaggerChild({
  children,
  className,
  y = 24,
}: {
  children: React.ReactNode;
  className?: string;
  y?: number;
}) {
  const { reducedMotion } = useMotionPreferences();
  if (reducedMotion) return <div className={className}>{children}</div>;

  return (
    <motion.div
      className={className}
      variants={{
        hidden: { opacity: 0, y },
        show: { opacity: 1, y: 0, transition: { duration: 0.6, ease: EASE } },
      }}
    >
      {children}
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/* Magnetic hover (uses motion values — never state)                   */
/* ------------------------------------------------------------------ */

export function Magnetic({
  children,
  className,
  strength = 0.35,
}: {
  children: React.ReactNode;
  className?: string;
  strength?: number;
}) {
  const { reducedMotion, finePointer } = useMotionPreferences();
  const ref = useRef<HTMLDivElement>(null);
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const x = useSpring(mx, { stiffness: 190, damping: 16, mass: 0.4 });
  const y = useSpring(my, { stiffness: 190, damping: 16, mass: 0.4 });

  if (reducedMotion || !finePointer) return <div className={className}>{children}</div>;

  return (
    <motion.div
      ref={ref}
      className={className}
      style={{ x, y }}
      onPointerMove={(e) => {
        const el = ref.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        mx.set((e.clientX - (r.left + r.width / 2)) * strength);
        my.set((e.clientY - (r.top + r.height / 2)) * strength);
      }}
      onPointerLeave={() => {
        mx.set(0);
        my.set(0);
      }}
    >
      {children}
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/* CSS-3D tilt card                                                    */
/* ------------------------------------------------------------------ */

export function TiltCard({
  children,
  className,
  intensity = 9,
  glare = true,
}: {
  children: React.ReactNode;
  className?: string;
  intensity?: number;
  glare?: boolean;
}) {
  const { reducedMotion, finePointer } = useMotionPreferences();
  const ref = useRef<HTMLDivElement>(null);
  const px = useMotionValue(0.5);
  const py = useMotionValue(0.5);
  const spring = { stiffness: 150, damping: 18, mass: 0.5 };
  const rotateX = useSpring(useTransform(py, [0, 1], [intensity, -intensity]), spring);
  const rotateY = useSpring(useTransform(px, [0, 1], [-intensity, intensity]), spring);
  const glareX = useTransform(px, [0, 1], ["18%", "82%"]);
  const glareY = useTransform(py, [0, 1], ["12%", "88%"]);
  const glareBg = useTransform(
    [glareX, glareY],
    ([gx, gy]) =>
      `radial-gradient(320px circle at ${gx} ${gy}, rgb(var(--accent-bright) / 0.16), transparent 62%)`,
  );

  if (reducedMotion || !finePointer) {
    return (
      <div className="perspective-near h-full">
        <div className={`h-full ${className ?? ""}`}>{children}</div>
      </div>
    );
  }

  return (
    <div className="perspective-near h-full">
      <motion.div
        ref={ref}
        className={`preserve-3d h-full ${className ?? ""}`}
        style={{ rotateX, rotateY }}
        onPointerMove={(e) => {
          const el = ref.current;
          if (!el) return;
          const r = el.getBoundingClientRect();
          px.set((e.clientX - r.left) / r.width);
          py.set((e.clientY - r.top) / r.height);
        }}
        onPointerLeave={() => {
          px.set(0.5);
          py.set(0.5);
        }}
      >
        {children}
        {glare && (
          <motion.span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-[inherit] opacity-0 transition-opacity duration-300 group-hover:opacity-100"
            style={{ background: glareBg }}
          />
        )}
      </motion.div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Counted stat numerals                                               */
/* ------------------------------------------------------------------ */

/**
 * Renders the real value on the server, without JavaScript, and on the first
 * client paint. Trust beats theatrics: a stat that counts up from 0 shows
 * crawlers and non-JS visitors nothing, so we present the honest number
 * statically (the surrounding section animates opacity instead). Because it
 * never animates, this component is reduced-motion compliant by construction.
 */
export function Counter({
  to,
  decimals = 0,
  prefix = "",
  suffix = "",
  className,
}: {
  to: number;
  duration?: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
}) {
  return (
    <span className={`tabular-nums ${className ?? ""}`}>
      {prefix}
      {to.toFixed(decimals)}
      {suffix}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Seamless marquee                                                    */
/* ------------------------------------------------------------------ */

export function Marquee({
  children,
  className,
  reverse = false,
}: {
  children: React.ReactNode;
  className?: string;
  reverse?: boolean;
}) {
  const { reducedMotion } = useMotionPreferences();
  if (reducedMotion) return <div className={`relative flex overflow-hidden ${className ?? ""}`}>{children}</div>;

  return (
    <div className={`group relative flex overflow-hidden ${className ?? ""}`}>
      <div
        className="flex shrink-0 animate-marquee items-center group-hover:[animation-play-state:paused]"
        style={reverse ? { animationDirection: "reverse" } : undefined}
      >
        {children}
        {children}
      </div>
    </div>
  );
}
