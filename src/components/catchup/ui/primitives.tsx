"use client";

import clsx, { type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { Difficulty, SystemDomain } from "@/types/catchup";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export const DOMAIN_SHORT: Record<SystemDomain, string> = {
  "Distributed Caching": "Caching",
  "Consensus & Coordination": "Consensus",
  "Sharding & Partitioning": "Sharding",
  "Event Streaming": "Streaming",
  "Rate Limiting": "Rate Limits",
  "Storage Engines": "Storage",
  Observability: "Observability",
  Microservices: "Services",
  "Search & Indexing": "Search",
  "CDN & Edge": "Edge",
  "Queues & Backpressure": "Queues",
  "Data Replication": "Replication",
};

const DOMAIN_HUE: Record<SystemDomain, number> = {
  "Distributed Caching": 168,
  "Consensus & Coordination": 205,
  "Sharding & Partitioning": 268,
  "Event Streaming": 32,
  "Rate Limiting": 8,
  "Storage Engines": 148,
  Observability: 190,
  Microservices: 228,
  "Search & Indexing": 300,
  "CDN & Edge": 52,
  "Queues & Backpressure": 96,
  "Data Replication": 176,
};

export function domainStyle(domain: SystemDomain): React.CSSProperties {
  const hue = DOMAIN_HUE[domain] ?? 168;
  return {
    color: `hsl(${hue} 72% 72%)`,
    backgroundColor: `hsl(${hue} 60% 50% / 0.12)`,
    borderColor: `hsl(${hue} 60% 50% / 0.22)`,
  };
}

export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function formatRelative(ts: number): string {
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function DifficultyDots({ level }: { level: Difficulty }) {
  const count = level === "Foundational" ? 1 : level === "Intermediate" ? 2 : 3;
  return (
    <span className="inline-flex items-center gap-[3px]" aria-label={level}>
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className={cn(
            "h-[5px] w-[5px] rounded-full",
            i < count ? "bg-current" : "bg-current opacity-20",
          )}
        />
      ))}
    </span>
  );
}

/** Tiny inline renderer for the markdown-lite used by seeded article copy. */
export function RichText({ text, className }: { text: string; className?: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean);
  return (
    <>
      {parts.map((part, i) => {
        if (part.startsWith("**") && part.endsWith("**")) {
          return (
            <strong key={i} className="font-semibold text-[rgb(var(--cu-text))]">
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (part.startsWith("`") && part.endsWith("`")) {
          return (
            <code
              key={i}
              className="cu-mono rounded bg-[rgb(var(--cu-line)/0.07)] px-1 py-0.5 text-[0.9em] text-[rgb(var(--cu-accent))]"
            >
              {part.slice(1, -1)}
            </code>
          );
        }
        return <span key={i}>{part}</span>;
      })}
      <span className={className} />
    </>
  );
}

export function ProgressRing({
  value,
  size = 40,
  stroke = 3,
  children,
}: {
  value: number;
  size?: number;
  stroke?: number;
  children?: React.ReactNode;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <span
      className="relative inline-flex items-center justify-center"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="rgb(var(--cu-line) / 0.1)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="rgb(var(--cu-accent))"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - clamped / 100)}
          style={{ transition: "stroke-dashoffset 0.6s cubic-bezier(0.22,1,0.36,1)" }}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center">{children}</span>
    </span>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "cu-spin inline-block h-4 w-4 rounded-full border-2 border-current border-t-transparent",
        className,
      )}
    />
  );
}
