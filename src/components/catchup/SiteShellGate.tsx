"use client";

import { usePathname } from "next/navigation";

/**
 * The global platform shell (utility dock, skill-triage card, command palette,
 * custom cursor) is designed for the marketing site. On /catchup it overlaps
 * the native-style bottom nav and covers the feed, so it is not mounted there.
 */
export function SiteShellGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const inCatchUp = typeof pathname === "string" && pathname.startsWith("/catchup");
  return inCatchUp ? null : <>{children}</>;
}
