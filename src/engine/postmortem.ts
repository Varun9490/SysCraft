import { TICK_INTERVAL_S, type HistoryFrame } from "@/types/simulation";

export interface PostMortemReport {
  markdown: string;
  peakTick: number;
  revisionCount: number;
}

function fmtMs(value: number): string {
  return value >= 1000 ? `${(value / 1000).toFixed(2)}s` : `${value.toFixed(0)}ms`;
}

function frameEntryFailedRps(frame: HistoryFrame): number {
  const snapshot = frame.snapshot;
  if (typeof snapshot.entryFailedRps === "number") return Math.max(0, snapshot.entryFailedRps);
  const demand = snapshot.entryDemandRps ?? snapshot.requestRps ?? 0;
  return Math.max(0, demand * snapshot.requestErrorRate);
}

/**
 * Build a synthetic blameless report without mixing topology revisions.
 * Unique entry/path failures are integrated once per 50ms tick. Per-node drops
 * are reported separately as RPS-seconds and never mislabeled as requests.
 */
export function buildPostMortemReport(
  frames: readonly HistoryFrame[],
  labels: ReadonlyMap<string, string>,
): PostMortemReport | null {
  if (frames.length === 0) return null;
  const groups = new Map<string, HistoryFrame[]>();
  for (const frame of frames) {
    const key = `${frame.sessionId}|${frame.topologyRevision}`;
    const group = groups.get(key) ?? [];
    group.push(frame);
    groups.set(key, group);
  }

  const lines: string[] = [
    "# Synthetic post-mortem: SysCanvas demo model",
    "",
    "> Demo model, not a benchmark. This report is generated from synthetic simulation telemetry and is not evidence of a production incident.",
    "",
  ];
  let overallPeakTick = frames[0]!.tick;
  let overallPeakError = 0;

  for (const group of groups.values()) {
    const ordered = [...group].sort((a, b) => a.tick - b.tick);
    const firstFault = ordered.find((frame) => frame.faultMarkers.length > 0);
    const window = firstFault
      ? ordered.filter((frame) => frame.tick >= firstFault.tick && frame.tick <= firstFault.tick + 240)
      : ordered;
    const basis = window.length > 0 ? window : ordered;
    const first = basis[0]!;
    const last = basis[basis.length - 1]!;
    const faultNames = [...new Set(basis.flatMap((frame) => frame.faultMarkers.map((marker) => marker.label)))];
    const faultLabel = faultNames.length > 0 ? faultNames.join(" + ") : "unplanned synthetic incident";

    let peakNodeErr = first;
    let peakP99 = first;
    let peakReqErr = first;
    for (const frame of basis) {
      if (frame.snapshot.nodeErrorRatio > peakNodeErr.snapshot.nodeErrorRatio) peakNodeErr = frame;
      if (frame.snapshot.worstNodeP99Ms > peakP99.snapshot.worstNodeP99Ms) peakP99 = frame;
      if (frame.snapshot.requestErrorRate > peakReqErr.snapshot.requestErrorRate) peakReqErr = frame;
    }
    const peakErrRate = Math.max(peakNodeErr.snapshot.nodeErrorRatio, peakReqErr.snapshot.requestErrorRate);
    if (peakErrRate > overallPeakError) {
      overallPeakError = peakErrRate;
      overallPeakTick = peakNodeErr.tick;
    }

    let uniqueFailedRequests = 0;
    let nodeDropRpsSeconds = 0;
    const contributions = new Map<string, number>();
    for (const frame of basis) {
      uniqueFailedRequests += frameEntryFailedRps(frame) * TICK_INTERVAL_S;
      for (const telemetry of Object.values(frame.snapshot.nodes)) {
        const exposure = Math.max(0, telemetry.droppedRps) * TICK_INTERVAL_S;
        nodeDropRpsSeconds += exposure;
        contributions.set(telemetry.nodeId, (contributions.get(telemetry.nodeId) ?? 0) + exposure);
      }
    }
    const ranked = [...contributions.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([nodeId, exposure]) => ({ nodeId, label: labels.get(nodeId) ?? nodeId, exposure }));

    lines.push(
      `## Topology revision ${first.topologyRevision}`,
      "",
      `Session: \`${first.sessionId}\` · synthetic fault: **${faultLabel}**`,
      "",
      `Severity: ${peakErrRate > 0.1 ? "SEV1" : peakErrRate > 0.02 ? "SEV2" : "SEV3"} (blameless)`,
      "",
      "### Summary",
      "",
      `At t${first.tick}, ${faultLabel} began. Worst-node p99 reached ${fmtMs(peakP99.snapshot.worstNodeP99Ms)} at t${peakP99.tick}; peak aggregate node error ratio was ${(peakNodeErr.snapshot.nodeErrorRatio * 100).toFixed(2)}% at t${peakNodeErr.tick}, and peak unique entry/path error rate was ${(peakReqErr.snapshot.requestErrorRate * 100).toFixed(2)}% at t${peakReqErr.tick}.`,
      "",
      `Estimated unique failed entry/path requests: **~${uniqueFailedRequests.toFixed(1)}** (Σ entryFailedRps × ${TICK_INTERVAL_S}s; each external request is counted once).`,
      "",
      `Node-drop exposure: **${nodeDropRpsSeconds.toFixed(1)} RPS-seconds** across tiers. This is diagnostic exposure, not a unique-request count.`,
      "",
      "### Timeline",
      "",
      `- t${first.tick}: onset — ${(first.snapshot.entryAcceptedRps ?? first.snapshot.requestRps).toFixed(0)} accepted req/s, ${(first.snapshot.entryDemandRps ?? first.snapshot.requestRps).toFixed(0)} demand req/s, worst p99 ${fmtMs(first.snapshot.worstNodeP99Ms)}.`,
      `- t${peakNodeErr.tick}: worst aggregate node error ratio ${(peakNodeErr.snapshot.nodeErrorRatio * 100).toFixed(2)}%.`,
      `- t${peakReqErr.tick}: worst unique entry/path error rate ${(peakReqErr.snapshot.requestErrorRate * 100).toFixed(2)}%.`,
      `- t${peakP99.tick}: worst node p99 ${fmtMs(peakP99.snapshot.worstNodeP99Ms)}.`,
      `- t${last.tick}: steady state — ${(last.snapshot.entryServedRps ?? 0).toFixed(0)} served req/s, ${(last.snapshot.entryFailedRps ?? 0).toFixed(0)} failed req/s.`,
      "",
      "### Metric semantics",
      "",
      "- accepted req/s is entry admission; demand req/s is external synthetic load; served req/s includes terminal and cache-hit responses.",
      "- Unique entry/path failures are demand minus served, integrated once per 50ms tick.",
      "- Node-drop RPS-seconds may count the same request at multiple tiers and must not be read as failed requests.",
      "- Worst p99 is the maximum per-node p99, not an end-to-end percentile.",
      "",
      "### Root-cause hypotheses (ranked by node-drop RPS-seconds)",
      "",
      ...(ranked.length > 0
        ? ranked.map((entry, index) => `${index + 1}. **${entry.label}**: ${entry.exposure.toFixed(1)} node-drop RPS-seconds — inspect saturation, queue wait, throttle rejects, and inbound circuit state.`)
        : ["- No single tier dominated; investigate correlated synthetic capacity loss."]),
      "",
      "### Action items",
      "",
      `- [ ] Add autoscaling or replica headroom on ${ranked[0]?.label ?? "the leading tier"}.`,
      "- [ ] Verify throttle and circuit-breaker thresholds fail before user-visible 429/503/504 responses.",
      `- [ ] Replay DVR t${first.tick}…t${last.tick} with topology revision ${first.topologyRevision} and confirm the synthetic SLO holds.`,
      "",
      `_Generated from ${basis.length} synthetic DVR frames. Blameless: fix systems, not people._`,
      "",
    );
  }

  return { markdown: lines.join("\n"), peakTick: overallPeakTick, revisionCount: groups.size };
}
