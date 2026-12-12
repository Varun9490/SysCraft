'use client';

import { WarRoom } from "@/components/labs/WarRoom";

/**
 * Backward-compatible entry point for the workspace panel. The live arena is
 * now the deterministic War Room lifecycle (four named incidents, bounded
 * mitigations, verified recovery, and post-mortems) with explicit chaos and
 * timer cleanup on close.
 */
interface IncidentArenaProps {
  open: boolean;
  onClose: () => void;
}

export function IncidentArena({ open, onClose }: IncidentArenaProps) {
  return <WarRoom open={open} onClose={onClose} />;
}
