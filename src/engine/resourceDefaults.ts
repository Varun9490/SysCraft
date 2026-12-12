/**
 * One canonical cost default for resources absent from both the seed catalog
 * and the custom-resource registry (FO-03). Shared scenes can carry custom ids
 * whose definitions are intentionally not included, so simulation telemetry,
 * HUDs, panels, labs and exports must all price unknown tiers identically.
 *
 * Dependency-free on purpose: FinOps (`src/engine/costModel.ts`), the
 * simulation core and the custom-resource registry can all import this module
 * without creating a store/engine cycle.
 */

export const UNKNOWN_RESOURCE_COST_PER_HOUR_USD = 0.12;

/** Resolve a per-replica hourly price with the canonical unknown fallback. */
export function resolveResourceHourlyCostUsd(input: {
  override?: number;
  custom?: number;
  seed?: number;
}): number {
  for (const candidate of [input.override, input.custom, input.seed]) {
    if (typeof candidate === "number" && Number.isFinite(candidate) && candidate >= 0) {
      return candidate;
    }
  }
  return UNKNOWN_RESOURCE_COST_PER_HOUR_USD;
}
