'use client';

import { motion } from "framer-motion";

export function GlowCard({
  children,
  className = "",
  hoverable = true,
  glowColor = "rgba(205, 168, 106, 0.16)",
}: {
  children: React.ReactNode;
  className?: string;
  hoverable?: boolean;
  glowColor?: string;
}) {
  return (
    <motion.div
      whileHover={hoverable ? { y: -2 } : undefined}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className={`group relative overflow-hidden border border-line/80 bg-app/35 ${
        hoverable ? "transition-colors hover:border-brass/40" : ""
      } ${className}`}
    >
      {hoverable && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
          style={{
            background: `radial-gradient(420px circle at 50% 0%, ${glowColor}, transparent 65%)`,
          }}
        />
      )}
      <div className="relative">{children}</div>
    </motion.div>
  );
}
