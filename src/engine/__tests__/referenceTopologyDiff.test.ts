import { describe, expect, it } from "vitest";
import { computeTopologyCost } from "@/engine/costModel";
import {
  IDLE_CHAOS,
  REFERENCE_LABELS,
  REFERENCE_OBJECTIVES,
  REFERENCE_TOPOLOGIES,
  computeReferenceDiff,
  measureTopology,
  referenceTopology,
  simulateTopology,
  topologyAvailabilityPct,
} from "@/engine/referenceTopologyDiff";
import type { GraphTopology } from "@/types/simulation";

function bloatedTopology(): GraphTopology {
  const base = REFERENCE_TOPOLOGIES.lowest_cost;
  return {
    nodes: base.nodes.flatMap((node, index) => [
      { ...node, id: `${node.id}-a`, replicationFactor: node.replicationFactor * 3 },
      { ...node, id: `${node.id}-b`, replicationFactor: node.replicationFactor * 3, position: { x: index * 100, y: 200 } },
    ]),
    edges: [],
  };
}

describe("reference topology diffs", () => {
  it("defines all three named objectives with deterministic topologies", () => {
    expect(REFERENCE_OBJECTIVES).toEqual(["lowest_cost", "lowest_p99", "highest_availability"]);
    expect(REFERENCE_LABELS.lowest_cost).toBe("Lowest Cost");
    expect(REFERENCE_LABELS.lowest_p99).toBe("Lowest p99");
    expect(REFERENCE_LABELS.highest_availability).toBe("Highest Availability");
    for (const objective of REFERENCE_OBJECTIVES) {
      expect(referenceTopology(objective)).toEqual(REFERENCE_TOPOLOGIES[objective]);
      expect(REFERENCE_TOPOLOGIES[objective].nodes.length).toBeGreaterThan(0);
    }
  });

  it("uses the canvas cost model, not a second formula", () => {
    for (const objective of REFERENCE_OBJECTIVES) {
      const topology = REFERENCE_TOPOLOGIES[objective];
      const measured = measureTopology(topology, { ticks: 40 });
      expect(measured.costPerHourUsd).toBe(computeTopologyCost(topology).hourlyUsd);
    }
  });

  it("produces bit-for-bit identical telemetry across runs", () => {
    const topology = REFERENCE_TOPOLOGIES.lowest_p99;
    const first = simulateTopology(topology, 60, IDLE_CHAOS);
    const second = simulateTopology(topology, 60, IDLE_CHAOS);
    expect(first).toEqual(second);
    expect(first.length).toBe(60);
  });

  it("matches the reference when the candidate is the reference", () => {
    for (const objective of REFERENCE_OBJECTIVES) {
      const diff = computeReferenceDiff(REFERENCE_TOPOLOGIES[objective], objective, { ticks: 40 });
      expect(diff.meetsReference, objective).toBe(true);
      expect(diff.costDeltaUsd).toBe(0);
      expect(diff.summaryMarkdown).toContain(REFERENCE_LABELS[objective]);
    }
  });

  it("reports a losing candidate against the cheapest reference", () => {
    const diff = computeReferenceDiff(bloatedTopology(), "lowest_cost", { ticks: 40 });
    expect(diff.meetsReference).toBe(false);
    expect(diff.costDeltaUsd).toBeGreaterThan(0);
    expect(diff.summaryMarkdown).toContain("more");
  });

  it("derives availability from replication and AZ diversity", () => {
    const single = REFERENCE_TOPOLOGIES.lowest_cost;
    const redundant = REFERENCE_TOPOLOGIES.highest_availability;
    expect(topologyAvailabilityPct(redundant, 0)).toBeGreaterThan(topologyAvailabilityPct(single, 0));
    expect(topologyAvailabilityPct(single, 0.1)).toBeLessThan(topologyAvailabilityPct(single, 0));
  });
});
