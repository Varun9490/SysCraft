'use client';

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { Sparkline, type SparklineTone } from "@/components/ui/telemetry/Sparkline";
import { HERO_CANVAS_LAYOUT as layout } from "./heroCanvasLayout";
import {
  DEFENSE_LABELS,
  DEFENSE_ORDER,
  HERO,
  HERO_FORMULAS,
  appendTelemetrySample,
  apiCapacityFor,
  breachedSloKeys,
  clampFinite,
  defensesApplied,
  hasFault,
  initialMachineState,
  initialTelemetry,
  initialTelemetryHistory,
  initialValues,
  isWithinSlo,
  reduceHeroMachine,
  stepValues,
  targetValuesFor,
  telemetryFromValues,
  type HeroControls,
  type HeroDefense,
  type HeroFault,
  type HeroMachineAction,
  type HeroTelemetry,
  type HeroTelemetryHistory,
  type HeroValues,
} from "./heroModel";

/**
 * The SVG below is a deterministic teaching diagram, not a measurement.
 * All transition math lives in ./heroModel.ts and is exercised by Node tests;
 * this component only paints the model and forwards user actions to its reducer.
 */
const REQUEST_COUNT = 10;
const RESPONSE_COUNT = 5;
const ATTACK_COUNT = 4;

const GOOD = "rgb(var(--success))";
const WARN = "rgb(var(--warning))";
const BAD = "rgb(var(--danger))";
const REQUEST_COLOR = "rgb(var(--accent))";
const RESPONSE_COLOR = "rgb(var(--success))";
const ATTACK_COLOR = "rgb(var(--danger))";
const MUTED = "rgb(var(--content-tertiary))";

const LOOP_STEPS = [
  { label: "Break", detail: "introduce a fault" },
  { label: "Inspect", detail: "read the SLOs" },
  { label: "Apply Fix", detail: "restore capacity" },
  { label: "Stabilize", detail: "confirm recovery" },
] as const;

/* Request lanes: the whole route, including the hop through each node. */
const ROUTE_A =
  "M 88 132 H 250 C 258 132 258 74 272 74 H 364 H 410 C 426 74 426 132 446 132";
const ROUTE_B =
  "M 88 132 H 250 C 258 132 258 170 272 170 H 364 H 410 C 426 170 426 132 446 132";
const RESPONSE_PATH = "M 502 156 V 226 H 52 V 156";
/* Attack enters through the shield. With the shield off it continues to API A. */
const ATTACK_ENTRY = "M 196 20 V 50";
const ATTACK_BYPASS =
  "M 196 80 V 132 H 250 C 258 132 258 74 272 74 H 364";

const EDGE_CLIENT_LB = "M 88 132 H 132";
const EDGE_LB_A = "M 224 132 H 250 C 258 132 258 74 272 74";
const EDGE_LB_B = "M 224 132 H 250 C 258 132 258 170 272 170";
const EDGE_A_DB = "M 364 74 H 410 C 426 74 426 132 446 132";
const EDGE_B_DB = "M 364 170 H 410 C 426 170 426 132 446 132";

function healthColor(value: number, capacity: number): string {
  if (value > capacity) return BAD;
  if (value > capacity * 0.8) return WARN;
  return GOOD;
}

function upperTone(value: number, limit: number, warning: number): SparklineTone {
  if (value <= limit) return "success";
  if (value <= warning) return "warning";
  return "danger";
}

function lowerTone(value: number, limit: number, warning: number): SparklineTone {
  if (value >= limit) return "success";
  if (value >= warning) return "warning";
  return "danger";
}

function progressAtX(path: SVGPathElement, targetX: number, length: number): number {
  let low = 0;
  let high = 1;
  for (let i = 0; i < 14; i += 1) {
    const mid = (low + high) / 2;
    if (path.getPointAtLength(length * mid).x < targetX) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

function pulseAt(progress: number, center: number): number {
  return Math.max(0, 1 - Math.abs(progress - center) / 0.06);
}

function loopStatus(
  stage: string,
  withinSlo: boolean,
): { label: string; detail: string; tone: "success" | "warning" } {
  if (stage === "ready") {
    return { label: "Baseline stable", detail: "Choose a fault to start the loop.", tone: "success" };
  }
  if (stage === "break") {
    return { label: "Break · fault introduced", detail: "Inspect the SLOs before changing the model.", tone: "warning" };
  }
  if (stage === "inspect") {
    return {
      label: "Inspect · evidence in view",
      detail: withinSlo
        ? "All four signals are still within their SLO lines."
        : "Compare all four signals with their SLO lines.",
      tone: "warning",
    };
  }
  if (stage === "apply") {
    return {
      label: "Apply Fix · collecting evidence",
      detail: "Defenses are active. Wait for post-fix samples, then Stabilize.",
      tone: "warning",
    };
  }
  return {
    label: "Stabilize · SLOs verified",
    detail: "Recovery confirmed from post-fix samples. Reset for another pass.",
    tone: "success",
  };
}

export function HeroMiniCanvas() {
  const [machine, dispatch] = useReducer(reduceHeroMachine, undefined, initialMachineState);
  const [telemetry, setTelemetry] = useState<HeroTelemetry>(initialTelemetry);
  const [history, setHistory] = useState<HeroTelemetryHistory>(initialTelemetryHistory);
  const [metricAnnouncement, setMetricAnnouncement] = useState("");
  const reducedMotion = useReducedMotion() === true;

  const rootRef = useRef<HTMLDivElement | null>(null);
  const machineRef = useRef(machine);
  const controlsRef = useRef<HeroControls>(machine.controls);
  const valuesRef = useRef<HeroValues>(initialValues());
  const historyRef = useRef<HeroTelemetryHistory>(initialTelemetryHistory());
  const phaseRef = useRef(0);
  const snapshotRef = useRef<(() => void) | null>(null);
  const breachSignatureRef = useRef("");

  const routeARef = useRef<SVGPathElement | null>(null);
  const routeBRef = useRef<SVGPathElement | null>(null);
  const responseRef = useRef<SVGPathElement | null>(null);
  const attackEntryRef = useRef<SVGPathElement | null>(null);
  const attackBypassRef = useRef<SVGPathElement | null>(null);
  const routeAEdgeRef = useRef<SVGPathElement | null>(null);
  const routeBEdgeRef = useRef<SVGPathElement | null>(null);
  const responseEdgeRef = useRef<SVGPathElement | null>(null);

  const requestPackets = useRef<Array<SVGCircleElement | null>>([]);
  const responsePackets = useRef<Array<SVGCircleElement | null>>([]);
  const attackPackets = useRef<Array<SVGCircleElement | null>>([]);

  const haloClient = useRef<SVGRectElement | null>(null);
  const haloLB = useRef<SVGRectElement | null>(null);
  const haloA = useRef<SVGRectElement | null>(null);
  const haloB = useRef<SVGRectElement | null>(null);
  const haloDB = useRef<SVGRectElement | null>(null);
  const haloShield = useRef<SVGRectElement | null>(null);

  const arrivalText = useRef<SVGTextElement | null>(null);
  const apiAStat = useRef<HTMLParagraphElement | null>(null);
  const apiBStat = useRef<HTMLParagraphElement | null>(null);
  const dbStat = useRef<HTMLParagraphElement | null>(null);
  const apiANodeText = useRef<SVGTextElement | null>(null);
  const apiBNodeText = useRef<SVGTextElement | null>(null);
  const dbNodeText = useRef<SVGTextElement | null>(null);
  const shieldNode = useRef<SVGRectElement | null>(null);
  const shieldStatus = useRef<SVGTextElement | null>(null);
  const shieldVerdict = useRef<SVGTextElement | null>(null);
  const attackVerdict = useRef<HTMLSpanElement | null>(null);
  const apiBarA = useRef<SVGRectElement | null>(null);
  const apiBarB = useRef<SVGRectElement | null>(null);
  const dbBar = useRef<SVGRectElement | null>(null);
  const apiANode = useRef<SVGRectElement | null>(null);
  const dbNode = useRef<SVGRectElement | null>(null);

  const send = useCallback((action: HeroMachineAction): void => {
    const next = reduceHeroMachine(machineRef.current, action);
    machineRef.current = next;
    controlsRef.current = next.controls;
    dispatch(action);
  }, []);

  /** Record a sample in both the sparkline history and the phase-aware evidence ledger. */
  const publishSample = useCallback((sample: HeroTelemetry): void => {
    const next = appendTelemetrySample(historyRef.current, sample);
    historyRef.current = next;
    setHistory(next);
    setTelemetry(sample);
    send({ type: "RECORD_SAMPLE", sample });

    const breaches = breachedSloKeys(sample);
    const signature = breaches.join(",");
    if (signature !== breachSignatureRef.current) {
      breachSignatureRef.current = signature;
      setMetricAnnouncement(
        breaches.length === 0
          ? `All four signals are within SLO. Serving ${Math.round(sample.servedRps)} requests per second.`
          : `SLO change: ${breaches.join(", ")} outside target. p50 ${Math.round(sample.p50Latency)} milliseconds, p99 ${Math.round(sample.p99Latency)} milliseconds, errors ${sample.errorPct.toFixed(1)} percent, ${Math.round(sample.servedRps)} requests per second.`,
      );
    }
  }, [send]);

  /** Reduced-motion and Reset paths jump straight to the deterministic target. */
  const applyStaticValues = useCallback(
    (values: HeroValues): void => {
      if (!reducedMotion) return;
      valuesRef.current = { ...values };
      publishSample(telemetryFromValues(values));
      snapshotRef.current?.();
    },
    [publishSample, reducedMotion],
  );

  useEffect(() => {
    const routeA = routeARef.current;
    const routeB = routeBRef.current;
    const response = responseRef.current;
    const entry = attackEntryRef.current;
    const bypass = attackBypassRef.current;
    if (!routeA || !routeB || !response || !entry || !bypass) return;

    const lengthA = routeA.getTotalLength();
    const lengthB = routeB.getTotalLength();
    const lengthResponse = response.getTotalLength();
    const lengthEntry = entry.getTotalLength();
    const lengthBypass = bypass.getTotalLength();
    const lbAtA = progressAtX(routeA, 178, lengthA);
    const apiAtA = progressAtX(routeA, 318, lengthA);
    const lbAtB = progressAtX(routeB, 178, lengthB);
    const apiAtB = progressAtX(routeB, 318, lengthB);

    const writtenText = new WeakMap<Element, string>();
    const writtenAttr = new WeakMap<Element, Map<string, string>>();

    const setText = (element: Element | null, value: string): void => {
      if (!element || writtenText.get(element) === value) return;
      writtenText.set(element, value);
      element.textContent = value;
    };
    const setAttr = (element: Element | null, key: string, value: string): void => {
      if (!element) return;
      let attrs = writtenAttr.get(element);
      if (!attrs) {
        attrs = new Map<string, string>();
        writtenAttr.set(element, attrs);
      }
      if (attrs.get(key) === value) return;
      attrs.set(key, value);
      element.setAttribute(key, value);
    };

    const place = (
      dot: SVGCircleElement | null,
      path: SVGPathElement,
      total: number,
      progress: number,
    ): void => {
      if (!dot) return;
      const point = path.getPointAtLength(total * clampFinite(progress, 0, 1));
      dot.setAttribute("cx", point.x.toFixed(2));
      dot.setAttribute("cy", point.y.toFixed(2));
    };

    const paintHalos = (
      client: number,
      lb: number,
      a: number,
      b: number,
      db: number,
      shieldPulse: number,
    ): void => {
      const halo = (element: SVGRectElement | null, level: number): void => {
        if (!element) return;
        element.setAttribute("opacity", (0.08 + level * 0.62).toFixed(2));
        element.setAttribute("stroke-width", (1 + level * 1.4).toFixed(2));
      };
      halo(haloClient.current, client);
      halo(haloLB.current, lb);
      halo(haloA.current, a);
      halo(haloB.current, b);
      halo(haloDB.current, db);
      halo(haloShield.current, shieldPulse);
    };

    const paint = (values: HeroValues, currentControls: HeroControls): void => {
      const arrival = Math.round(values.arrival);
      const apiALoad = Math.round(values.apiA);
      const apiBLoad = Math.round(values.apiB);
      const dbLoad = Math.round(values.db);
      const capacity = apiCapacityFor(currentControls);
      const apiBDown = currentControls.kill && !currentControls.failover;
      const overA = values.apiA > capacity;
      const overB = !apiBDown && values.apiB > capacity;
      const overDb = values.db > HERO.DB_CAPACITY_RPS;

      setText(arrivalText.current, `${arrival} req/s`);
      setAttr(arrivalText.current, "fill", healthColor(values.arrival, HERO.DB_CAPACITY_RPS));
      setText(
        apiAStat.current,
        `${clampFinite(Math.round((values.apiA / capacity) * 100), 0, 999)}% CPU${currentControls.autoscaling ? " · autoscaled" : ""}${overA ? " · over capacity" : ""}`,
      );
      if (apiAStat.current) apiAStat.current.style.color = healthColor(values.apiA, capacity);
      setText(
        apiBStat.current,
        apiBDown
          ? "offline · no traffic"
          : currentControls.failover && currentControls.kill
            ? "failover · traffic rebalanced"
            : `${clampFinite(Math.round((values.apiB / capacity) * 100), 0, 999)}% CPU${overB ? " · over capacity" : ""}`,
      );
      if (apiBStat.current) {
        apiBStat.current.style.color = apiBDown ? BAD : healthColor(values.apiB, capacity);
      }
      setText(dbStat.current, `${dbLoad} / ${Math.round(values.droppedRps)} rps`);
      if (dbStat.current) dbStat.current.style.color = healthColor(values.db, HERO.DB_CAPACITY_RPS);

      setText(apiANodeText.current, apiBDown ? "carrying all" : `${apiALoad} rps`);
      setText(apiBNodeText.current, apiBDown ? "offline" : `${apiBLoad} rps`);
      setText(dbNodeText.current, overDb ? "queuing" : "healthy");
      setAttr(apiANodeText.current, "fill", overA ? BAD : GOOD);
      setAttr(apiBNodeText.current, "fill", apiBDown || overB ? BAD : GOOD);
      setAttr(dbNodeText.current, "fill", overDb ? WARN : GOOD);
      setAttr(routeAEdgeRef.current, "stroke", overA ? BAD : REQUEST_COLOR);
      setAttr(routeBEdgeRef.current, "stroke", apiBDown ? MUTED : overB ? BAD : REQUEST_COLOR);
      setAttr(responseEdgeRef.current, "stroke", overDb ? WARN : RESPONSE_COLOR);
      setAttr(apiANode.current, "stroke", overA ? BAD : WARN);
      setAttr(dbNode.current, "stroke", overDb ? WARN : GOOD);

      const barWidth = (value: number, limit: number): string =>
        clampFinite((value / limit) * 72, 0, 72).toFixed(1);
      setAttr(apiBarA.current, "width", barWidth(values.apiA, capacity));
      setAttr(apiBarB.current, "width", barWidth(values.apiB, capacity));
      setAttr(dbBar.current, "width", barWidth(values.db, HERO.DB_CAPACITY_RPS));
      setAttr(apiBarA.current, "fill", healthColor(values.apiA, capacity));
      setAttr(apiBarB.current, "fill", healthColor(values.apiB, capacity));
      setAttr(dbBar.current, "fill", healthColor(values.db, HERO.DB_CAPACITY_RPS));

      setAttr(
        shieldNode.current,
        "stroke",
        currentControls.attack && !currentControls.shield ? BAD : currentControls.shield ? GOOD : MUTED,
      );
      setText(
        shieldStatus.current,
        !currentControls.attack ? "shield · standby" : currentControls.shield ? "shield · on" : "shield · off",
      );
      setText(
        shieldVerdict.current,
        !currentControls.attack
          ? values.droppedRps >= 0.5
            ? `${Math.round(values.droppedRps)} rps dropped`
            : "no hostile traffic"
          : currentControls.shield
            ? "blocked at the edge"
            : "flood reaching API · A",
      );
      setText(
        attackVerdict.current,
        !currentControls.attack
          ? "idle"
          : currentControls.shield
            ? `${Math.round(values.blocked)} req/s blocked`
            : `${values.errorPct.toFixed(1)}% errors`,
      );
      if (attackVerdict.current) {
        attackVerdict.current.style.color = currentControls.attack
          ? currentControls.shield ? GOOD : BAD
          : MUTED;
      }
    };

    const paintPackets = (
      currentControls: HeroControls,
      progress: number,
      animate: boolean,
    ): void => {
      const speed = currentControls.spike ? 0.00042 : 0.0002;
      const responseSpeed = speed * (valuesRef.current.db > HERO.DB_CAPACITY_RPS ? 0.62 : 0.82);
      let clientPulse = 0;
      let lbPulse = 0;
      let apiAPulse = 0;
      let apiBPulse = 0;
      let dbPulse = 0;
      let shieldPulse = 0;
      const apiBDown = currentControls.kill && !currentControls.failover;

      requestPackets.current.forEach((dot, index) => {
        if (!dot) return;
        const viaB = index % 2 === 1;
        if (apiBDown && viaB) {
          dot.setAttribute("opacity", "0");
          return;
        }
        const packetProgress = animate
          ? (progress * speed + index / REQUEST_COUNT) % 1
          : 0.16 + (index / REQUEST_COUNT) * 0.68;
        place(dot, viaB ? routeB : routeA, viaB ? lengthB : lengthA, packetProgress);
        const fade = animate ? Math.min(1, Math.sin(Math.PI * packetProgress) * 1.8) : 0.9;
        dot.setAttribute("opacity", fade.toFixed(2));
        lbPulse = Math.max(lbPulse, pulseAt(packetProgress, viaB ? lbAtB : lbAtA));
        if (viaB) apiBPulse = Math.max(apiBPulse, pulseAt(packetProgress, apiAtB));
        else apiAPulse = Math.max(apiAPulse, pulseAt(packetProgress, apiAtA));
        dbPulse = Math.max(dbPulse, pulseAt(packetProgress, 0.97));
      });

      responsePackets.current.forEach((dot, index) => {
        if (!dot) return;
        const packetProgress = animate
          ? (progress * responseSpeed + index / RESPONSE_COUNT) % 1
          : 0.18 + (index / RESPONSE_COUNT) * 0.64;
        place(dot, response, lengthResponse, packetProgress);
        dot.setAttribute(
          "opacity",
          (animate ? Math.min(1, Math.sin(Math.PI * packetProgress) * 1.8) : 0.85).toFixed(2),
        );
        dot.setAttribute("fill", valuesRef.current.db > HERO.DB_CAPACITY_RPS ? WARN : RESPONSE_COLOR);
        dbPulse = Math.max(dbPulse, pulseAt(packetProgress, 0.04));
        clientPulse = Math.max(clientPulse, pulseAt(packetProgress, 0.96));
      });

      attackPackets.current.forEach((dot, index) => {
        if (!dot) return;
        if (!currentControls.attack) {
          dot.setAttribute("opacity", "0");
          return;
        }
        const raw = animate
          ? (progress * (currentControls.spike ? 0.00058 : 0.00034) + index / ATTACK_COUNT) % 1
          : 0.3 + (index / ATTACK_COUNT) * 0.4;
        if (currentControls.shield) {
          // The packet stops on the near side of the shield. It never enters the path beyond it.
          place(dot, entry, lengthEntry, animate ? Math.min(raw, 0.86) : Math.min(raw, 0.78));
          dot.setAttribute("opacity", animate && raw > 0.86 ? "0" : "0.9");
          shieldPulse = Math.max(shieldPulse, animate ? pulseAt(raw, 0.8) : 0.45);
        } else {
          place(dot, bypass, lengthBypass, raw);
          dot.setAttribute(
            "opacity",
            (animate ? Math.min(1, Math.sin(Math.PI * raw) * 1.8) : 0.88).toFixed(2),
          );
          apiAPulse = Math.max(apiAPulse, pulseAt(raw, 0.96));
        }
      });

      paintHalos(clientPulse, lbPulse, apiAPulse, apiBPulse, dbPulse, shieldPulse);
    };

    const snapshot = (): void => {
      const currentControls = controlsRef.current;
      valuesRef.current = { ...targetValuesFor(currentControls) };
      paint(valuesRef.current, currentControls);
      paintPackets(currentControls, 0, false);
    };
    snapshotRef.current = snapshot;

    if (reducedMotion) {
      valuesRef.current = { ...targetValuesFor(controlsRef.current) };
      publishSample(telemetryFromValues(valuesRef.current));
      snapshot();
      return () => {
        snapshotRef.current = null;
      };
    }

    let frame = 0;
    let running = false;
    let last = 0;
    let lastPaint = 0;
    let lastTelemetry = 0;
    let inView = true;
    let visible =
      typeof document === "undefined" ? true : document.visibilityState !== "hidden";

    const tick = (now: number): void => {
      if (!running) return;
      const dt = clampFinite(now - last, 0, HERO.MAX_DT_MS);
      last = now;
      phaseRef.current += dt;
      const currentControls = controlsRef.current;
      valuesRef.current = stepValues(valuesRef.current, currentControls, dt);

      if (now - lastPaint >= HERO.UI_PAINT_INTERVAL_MS) {
        paint(valuesRef.current, currentControls);
        lastPaint = now;
      }
      if (now - lastTelemetry >= HERO.TELEMETRY_SAMPLE_INTERVAL_MS) {
        publishSample(telemetryFromValues(valuesRef.current));
        lastTelemetry = now;
      }
      paintPackets(currentControls, phaseRef.current, true);
      frame = requestAnimationFrame(tick);
    };

    const start = (): void => {
      if (running) return;
      running = true;
      last = performance.now();
      lastPaint = last;
      lastTelemetry = last;
      frame = requestAnimationFrame(tick);
    };
    const stop = (): void => {
      running = false;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    };
    const evaluate = (): void => {
      if (inView && visible) start();
      else stop();
    };

    const observer =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(
            (entries) => {
              inView = entries.some((entry) => entry.isIntersecting);
              evaluate();
            },
            { threshold: 0.01 },
          );
    if (observer && rootRef.current) observer.observe(rootRef.current);

    const onVisibility = (): void => {
      visible = typeof document === "undefined" || document.visibilityState !== "hidden";
      evaluate();
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibility);
    }
    evaluate();

    return () => {
      stop();
      observer?.disconnect();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibility);
      }
      snapshotRef.current = null;
    };
  }, [publishSample, reducedMotion, send]);

  /** A fault change must leave a degraded sample before Inspect can be useful. */
  const recordImmediateTarget = (): void => {
    const target = targetValuesFor(machineRef.current.controls);
    if (reducedMotion) applyStaticValues(target);
    else {
      // The published target is authoritative immediately; starting the next
      // frame from the old smoothed values would make the history move backward.
      valuesRef.current = { ...target };
      publishSample(telemetryFromValues(target));
    }
  };

  const toggleFault = (fault: HeroFault): void => {
    send({ type: "TOGGLE_FAULT", fault });
    recordImmediateTarget();
  };

  const toggleDefense = (defense: HeroDefense): void => {
    send({ type: "TOGGLE_DEFENSE", defense });
    recordImmediateTarget();
  };

  const inspect = (): void => {
    // Inspect the same published sample shown by the cards and sparklines,
    // rather than unsampled in-between values from the animation loop.
    send({ type: "INSPECT", breachCount: breachedSloKeys(telemetry).length });
  };

  const applyFix = (): void => {
    if (!hasFault(machineRef.current.controls) || machineRef.current.stage !== "inspect") return;
    send({ type: "APPLY_FIX" });
    if (reducedMotion) {
      const fixedValues = targetValuesFor(machineRef.current.controls);
      valuesRef.current = { ...fixedValues };
      const sample = telemetryFromValues(fixedValues);
      // Seed only post-fix samples: the fault-phase sample was recorded on toggle.
      publishSample(sample);
      publishSample(sample);
      snapshotRef.current?.();
    }
  };

  const stabilize = (): void => {
    send({ type: "STABILIZE" });
  };

  const resetLoop = (): void => {
    send({ type: "RESET" });
    valuesRef.current = initialValues();
    phaseRef.current = 0;
    historyRef.current = initialTelemetryHistory();
    setHistory(historyRef.current);
    setTelemetry(initialTelemetry());
    breachSignatureRef.current = "";
    setMetricAnnouncement("Demo reset. Baseline restored.");
    snapshotRef.current?.();
  };

  const { controls, stage, verified } = machine;
  const apiBDown = controls.kill && !controls.failover;
  const capacity = apiCapacityFor(controls);
  const withinSlo = isWithinSlo(telemetry);
  const breaches = new Set(breachedSloKeys(telemetry));
  const status = loopStatus(stage, withinSlo);
  const activeStep =
    stage === "break" ? 0 : stage === "inspect" ? 1 : stage === "apply" ? 2 : stage === "stabilize" ? 3 : -1;
  const recovering = stage === "apply" || stage === "stabilize";
  const faulted = hasFault(controls);
  const appliedDefenses = defensesApplied(controls);
  const evidence = machine.evidence;
  const canInspect = faulted && stage === "break";
  const canApplyFix = faulted && stage === "inspect";
  const canStabilize = stage === "apply" && !verified;

  return (
    <div ref={rootRef} className={layout.shell} data-hero-canvas-state="ready">
      <div className={layout.header}>
        <div className={layout.headerCopy}>
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${status.tone === "success" ? "bg-success" : "bg-warning"}`}
            />
            <p className={layout.headerStatus}>{status.label}</p>
          </div>
          <p className={layout.headerDetail}>{status.detail}</p>
        </div>
        <span className={layout.headerDisclosure}>
          Demo model, not a benchmark
        </span>
      </div>

      {/* One polite region for loop-state changes, one for SLO-threshold changes. */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {machine.announcement}
      </div>
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {metricAnnouncement}
      </div>

      <ol className={layout.steps} aria-label="Break, inspect, apply fix, stabilize">
        {LOOP_STEPS.map((step, index) => {
          const state = index === activeStep ? "active" : activeStep > index ? "complete" : "idle";
          return (
            <li
              key={step.label}
              aria-current={index === activeStep ? "step" : undefined}
              data-state={state}
              className={`${layout.step} transition-colors data-[state=active]:border-brass/60 data-[state=active]:bg-brass/[0.07] data-[state=complete]:border-success/30`}
            >
              <span
                data-state={state}
                className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.1em] text-content-secondary data-[state=active]:text-brass-bright data-[state=complete]:text-success"
              >
                <span className="tabular-nums text-content-tertiary">{String(index + 1).padStart(2, "0")}</span>
                <span className="truncate">{step.label}</span>
              </span>
              <span className="mt-1 block truncate text-[9px] text-content-tertiary">{step.detail}</span>
            </li>
          );
        })}
      </ol>

      <div className={layout.diagram}>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-40 [background-image:linear-gradient(rgb(var(--line)/0.35)_1px,transparent_1px),linear-gradient(90deg,rgb(var(--line)/0.35)_1px,transparent_1px)] [background-size:28px_28px]"
        />
        <svg
          viewBox="0 0 580 264"
          className="relative block w-full"
          role="img"
          aria-label={`A client request travels through a load balancer to API A or B and the database, then a response returns. ${apiBDown ? "API B is offline and API A carries all traffic." : controls.failover && controls.kill ? "Failover has restored API B and traffic is rebalanced." : "Both APIs share traffic."} ${controls.attack ? controls.shield ? "The edge shield blocks attack traffic." : "Attack traffic reaches API A." : "No attack traffic is present."}`}
        >
          {/* Edges + flow beams */}
          <g fill="none" strokeWidth="1">
            <path d={EDGE_CLIENT_LB} stroke={REQUEST_COLOR} strokeOpacity="0.3" />
            <path ref={routeAEdgeRef} d={EDGE_LB_A} stroke={REQUEST_COLOR} strokeOpacity="0.32" />
            <path ref={routeBEdgeRef} d={EDGE_LB_B} stroke={REQUEST_COLOR} strokeOpacity="0.32" />
            <path d={EDGE_A_DB} stroke={REQUEST_COLOR} strokeOpacity="0.3" />
            <path d={EDGE_B_DB} stroke={REQUEST_COLOR} strokeOpacity="0.3" />
            <path ref={responseEdgeRef} d={RESPONSE_PATH} stroke={RESPONSE_COLOR} strokeOpacity="0.34" />
            <path d={ATTACK_ENTRY} stroke={ATTACK_COLOR} strokeOpacity={controls.attack ? 0.5 : 0.14} strokeDasharray="2 5" />
            <path
              d={ATTACK_BYPASS}
              stroke={ATTACK_COLOR}
              strokeOpacity={controls.attack && !controls.shield ? 0.42 : 0.08}
              strokeDasharray="2 5"
            />
            <path d={EDGE_LB_A} stroke={REQUEST_COLOR} strokeOpacity="0.5" className={reducedMotion ? undefined : "animate-dash"} />
            <path d={EDGE_LB_B} stroke={REQUEST_COLOR} strokeOpacity="0.5" className={reducedMotion ? undefined : "animate-dash"} />
            <path d={EDGE_A_DB} stroke={REQUEST_COLOR} strokeOpacity="0.46" className={reducedMotion ? undefined : "animate-dash"} />
            <path d={EDGE_B_DB} stroke={REQUEST_COLOR} strokeOpacity="0.46" className={reducedMotion ? undefined : "animate-dash"} />
            <path d={RESPONSE_PATH} stroke={RESPONSE_COLOR} strokeOpacity="0.42" className={reducedMotion ? undefined : "animate-dash"} />
          </g>

          {/* Invisible, continuous motion paths */}
          <g fill="none" stroke="none" opacity="0">
            <path ref={routeARef} d={ROUTE_A} />
            <path ref={routeBRef} d={ROUTE_B} />
            <path ref={responseRef} d={RESPONSE_PATH} />
            <path ref={attackEntryRef} d={ATTACK_ENTRY} />
            <path ref={attackBypassRef} d={ATTACK_BYPASS} />
          </g>

          {/* Arrival halos — written by the animation frame, never by React per frame */}
          <g fill="none" stroke={REQUEST_COLOR} opacity="0.08">
            <rect ref={haloClient} x="12" y="104" width="80" height="72" rx="12" />
            <rect ref={haloLB} x="128" y="104" width="100" height="56" rx="12" />
            <rect ref={haloA} x="268" y="48" width="100" height="52" rx="12" />
            <rect ref={haloB} x="268" y="144" width="100" height="52" rx="12" />
            <rect ref={haloDB} x="442" y="104" width="120" height="56" rx="12" />
          </g>
          <rect
            ref={haloShield}
            x="146"
            y="46"
            width="100"
            height="38"
            rx="12"
            fill="none"
            stroke={ATTACK_COLOR}
            opacity="0.08"
          />

          {/* Nodes */}
          <g>
            <rect x="16" y="108" width="72" height="48" rx="8" fill="rgb(var(--ink))" stroke="rgb(var(--line-strong))" />
            <text x="52" y="130" textAnchor="middle" fill="rgb(var(--content))" fontSize="11" fontFamily="ui-monospace, monospace">Client</text>
            <text x="52" y="143" textAnchor="middle" fill={MUTED} fontSize="8" fontFamily="ui-monospace, monospace">browser</text>
            <text ref={arrivalText} x="52" y="169" textAnchor="middle" fill={GOOD} fontSize="8" fontFamily="ui-monospace, monospace">
              {Math.round(initialValues().arrival)} req/s
            </text>

            <rect x="132" y="108" width="92" height="48" rx="8" fill="rgb(var(--ink))" stroke="rgb(var(--accent-deep))" />
            <text x="178" y="128" textAnchor="middle" fill="rgb(var(--accent-bright))" fontSize="10" fontFamily="ui-monospace, monospace">Load</text>
            <text x="178" y="141" textAnchor="middle" fill="rgb(var(--accent-bright))" fontSize="10" fontFamily="ui-monospace, monospace">balancer</text>

            <rect ref={apiANode} x="272" y="52" width="92" height="44" rx="8" fill="rgb(var(--ink))" stroke={WARN} />
            <text x="318" y="70" textAnchor="middle" fill="rgb(var(--content))" fontSize="10" fontFamily="ui-monospace, monospace">API · A</text>
            <text ref={apiANodeText} x="318" y="84" textAnchor="middle" fill={GOOD} fontSize="9" fontFamily="ui-monospace, monospace">
              {Math.round(initialValues().apiA)} rps
            </text>
            <rect x="282" y="89" width="72" height="2" rx="1" fill="rgb(var(--line-strong))" />
            <rect ref={apiBarA} x="282" y="89" width="43" height="2" rx="1" fill={GOOD} />

            <rect
              x="272"
              y="148"
              width="92"
              height="44"
              rx="8"
              fill="rgb(var(--ink))"
              stroke={apiBDown ? BAD : WARN}
              strokeDasharray={apiBDown ? "3 4" : undefined}
            />
            <text x="318" y="166" textAnchor="middle" fill={apiBDown ? MUTED : "rgb(var(--content))"} fontSize="10" fontFamily="ui-monospace, monospace">
              {apiBDown ? "API · B down" : "API · B"}
            </text>
            <text ref={apiBNodeText} x="318" y="180" textAnchor="middle" fill={GOOD} fontSize="9" fontFamily="ui-monospace, monospace">
              {Math.round(initialValues().apiB)} rps
            </text>
            <rect x="282" y="187" width="72" height="2" rx="1" fill="rgb(var(--line-strong))" />
            <rect ref={apiBarB} x="282" y="187" width="43" height="2" rx="1" fill={GOOD} />

            <rect ref={dbNode} x="446" y="108" width="112" height="48" rx="8" fill="rgb(var(--ink))" stroke={GOOD} />
            <text x="502" y="128" textAnchor="middle" fill="rgb(var(--content))" fontSize="10" fontFamily="ui-monospace, monospace">Database</text>
            <text ref={dbNodeText} x="502" y="141" textAnchor="middle" fill={GOOD} fontSize="9" fontFamily="ui-monospace, monospace">healthy</text>
            <rect x="458" y="149" width="72" height="2" rx="1" fill="rgb(var(--line-strong))" />
            <rect ref={dbBar} x="458" y="149" width="29" height="2" rx="1" fill={GOOD} />

            <rect ref={shieldNode} x="150" y="50" width="92" height="30" rx="7" fill="rgb(var(--ink))" stroke={MUTED} />
            <text x="196" y="62" textAnchor="middle" fill="rgb(var(--content))" fontSize="9" fontFamily="ui-monospace, monospace">edge shield</text>
            <text ref={shieldStatus} x="196" y="74" textAnchor="middle" fill={GOOD} fontSize="8" fontFamily="ui-monospace, monospace">
              shield · standby
            </text>
            <text x="196" y="14" textAnchor="middle" fill={controls.attack ? BAD : MUTED} fontSize="9" fontFamily="ui-monospace, monospace">
              untrusted flood
            </text>
            <text ref={shieldVerdict} x="318" y="100" textAnchor="middle" fill={GOOD} fontSize="8" fontFamily="ui-monospace, monospace" />
            <text x="276" y="243" textAnchor="middle" fill={RESPONSE_COLOR} fontSize="8" fontFamily="ui-monospace, monospace">
              response · API → LB → client
            </text>
          </g>

          {/* Packets are placed by rAF; React never updates them per frame. */}
          <g>
            {Array.from({ length: REQUEST_COUNT }, (_, index) => (
              <circle
                key={`request-${index}`}
                ref={(element) => { requestPackets.current[index] = element; }}
                r="3"
                cx="88"
                cy="132"
                fill={REQUEST_COLOR}
                opacity="0"
              />
            ))}
            {Array.from({ length: RESPONSE_COUNT }, (_, index) => (
              <circle
                key={`response-${index}`}
                ref={(element) => { responsePackets.current[index] = element; }}
                r="2.6"
                cx="502"
                cy="156"
                fill={RESPONSE_COLOR}
                opacity="0"
              />
            ))}
            {Array.from({ length: ATTACK_COUNT }, (_, index) => (
              <circle
                key={`attack-${index}`}
                ref={(element) => { attackPackets.current[index] = element; }}
                r="2.6"
                cx="196"
                cy="20"
                fill={ATTACK_COLOR}
                opacity="0"
              />
            ))}
          </g>
        </svg>
      </div>

      <div className={layout.telemetry}>
        <div className={layout.telemetryCard}>
          <Sparkline
            label="p50 latency"
            displayValue={`${Math.round(telemetry.p50Latency)} ms`}
            values={history.p50Latency}
            max={HERO.MAX_P50_MS}
            threshold={HERO.SLO.p50Latency}
            sloLabel="SLO at or below 80 ms"
            withinSlo={!breaches.has("p50Latency")}
            tone={upperTone(telemetry.p50Latency, HERO.SLO.p50Latency, HERO.SLO.p50Latency * 2)}
          />
        </div>
        <div className={layout.telemetryCard}>
          <Sparkline
            label="p99 latency"
            displayValue={`${Math.round(telemetry.p99Latency)} ms`}
            values={history.p99Latency}
            max={HERO.MAX_P99_MS}
            threshold={HERO.SLO.p99Latency}
            sloLabel="SLO at or below 250 ms"
            withinSlo={!breaches.has("p99Latency")}
            tone={upperTone(telemetry.p99Latency, HERO.SLO.p99Latency, HERO.SLO.p99Latency * 2)}
          />
        </div>
        <div className={layout.telemetryCard}>
          <Sparkline
            label="error %"
            displayValue={`${telemetry.errorPct.toFixed(1)}%`}
            values={history.errorPct}
            max={100}
            threshold={HERO.SLO.errorPct}
            sloLabel="SLO at or below 1 percent"
            withinSlo={!breaches.has("errorPct")}
            tone={upperTone(telemetry.errorPct, HERO.SLO.errorPct, HERO.SLO.errorPct * 10)}
          />
        </div>
        <div className={layout.telemetryCard}>
          <Sparkline
            label="RPS"
            displayValue={`${Math.round(telemetry.servedRps)} rps`}
            values={history.servedRps}
            max={500}
            threshold={HERO.SLO.servedRps}
            sloLabel="SLO at or above 100 requests per second"
            withinSlo={!breaches.has("servedRps")}
            tone={lowerTone(telemetry.servedRps, HERO.SLO.servedRps, HERO.SLO.servedRps * 0.7)}
          />
        </div>
      </div>

      <div className={layout.stats}>
        <div className="min-w-0">
          <p className={layout.statLabel}>API · A load</p>
          <p ref={apiAStat} className={`${layout.statValue} text-success`}>60% CPU</p>
        </div>
        <div className="min-w-0">
          <p className={layout.statLabel}>API · B load</p>
          <p ref={apiBStat} className={`${layout.statValue} text-success`}>60% CPU</p>
        </div>
        <div className="min-w-0">
          <p className={layout.statLabel}>DB sees / dropped</p>
          <p ref={dbStat} className={`${layout.statValue} text-success`} title="Database requests per second / offered requests dropped or failed">120 / 0 rps</p>
        </div>
        <div className="min-w-0">
          <p className={layout.statLabel}>SLO state</p>
          <p className={`${layout.statValue} ${withinSlo ? "text-success" : "text-danger"}`}>
            {withinSlo ? "within target" : "breached"}
          </p>
        </div>
      </div>

      <div className="mt-2 grid gap-2 lg:grid-cols-2">
        <div className={layout.shield}>
        <span className={layout.shieldLabel} title="Edge shield">Edge shield</span>
        <label className={`${layout.shieldControl} ${controls.attack ? "cursor-pointer text-content-secondary" : "cursor-not-allowed text-content-tertiary"}`}>
          <input
            type="checkbox"
            checked={controls.shield}
            disabled={!controls.attack || recovering}
            onChange={() => toggleDefense("shield")}
            className="h-3.5 w-3.5 shrink-0 accent-brass disabled:cursor-not-allowed"
          />
          <span className={layout.shieldControlText}>
            {!controls.attack ? "standby — no hostile traffic" : controls.shield ? "on — dropping at the edge" : "off — reaching the API"}
          </span>
        </label>
        <span ref={attackVerdict} className={layout.shieldVerdict}>
          idle
        </span>
      </div>

      <div className={layout.defenses}>
        <span className={layout.defenseLabel}>Defenses applied</span>
        {DEFENSE_ORDER.map((defense, index) => {
          const on = appliedDefenses.includes(defense);
          return (
            <span
              key={defense}
              data-on={on}
              className={`${layout.defenseChip} ${layout.defenseChipWidths[index]} transition-colors data-[on=true]:border-success/40 data-[on=true]:bg-success/10 data-[on=true]:text-success data-[on=false]:border-line/60 data-[on=false]:text-content-tertiary`}
            >
              {on ? "✓ " : "○ "}{DEFENSE_LABELS[defense]}
            </span>
          );
        })}
        </div>
      </div>

      <p className={layout.evidence}>
        Recovery evidence: {evidence.degradedSamples} degraded sample{evidence.degradedSamples === 1 ? "" : "s"} after fault ·{" "}
        {evidence.consecutivePostFixInSlo}/{HERO.STABLE_SAMPLE_REQUIRED} consecutive in-SLO samples after Apply Fix
      </p>

      <div className={layout.controls}>
        <div className={layout.faults}>
          <button
            type="button"
            onClick={() => toggleFault("spike")}
            disabled={recovering}
            aria-pressed={controls.spike}
            className={`${layout.faultButton} rounded-full border px-3.5 py-2 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              controls.spike
                ? "border-warning/50 bg-warning/10 text-warning"
                : "border-line-strong bg-app-raised/50 text-content-secondary hover:border-brass/50 hover:text-content"
            }`}
          >
            Spike traffic 3×
          </button>
          <button
            type="button"
            onClick={() => toggleFault("kill")}
            disabled={recovering}
            aria-pressed={controls.kill}
            className={`${layout.faultButton} rounded-full border px-3.5 py-2 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              controls.kill
                ? "border-danger/50 bg-danger/10 text-danger"
                : "border-line-strong bg-app-raised/50 text-content-secondary hover:border-brass/50 hover:text-content"
            }`}
          >
            Kill an API node
          </button>
          <button
            type="button"
            onClick={() => toggleFault("attack")}
            disabled={recovering}
            aria-pressed={controls.attack}
            className={`${layout.faultButton} rounded-full border px-3.5 py-2 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              controls.attack
                ? "border-danger/50 bg-danger/10 text-danger"
                : "border-line-strong bg-app-raised/50 text-content-secondary hover:border-brass/50 hover:text-content"
            }`}
          >
            Simulate attack
          </button>
        </div>
        <div className={layout.actions}>
          <button
            type="button"
            onClick={inspect}
            disabled={!canInspect}
            className={`${layout.actionButton} rounded-full border border-line-strong bg-app-raised/40 px-3.5 py-2 text-[11px] font-medium text-content-secondary transition-colors hover:border-brass/50 hover:text-content disabled:cursor-not-allowed disabled:opacity-40`}
          >
            Inspect
          </button>
          <button
            type="button"
            onClick={applyFix}
            disabled={!canApplyFix}
            className={`${layout.actionButton} rounded-full bg-brass px-4 py-2 text-[11px] font-semibold text-ink transition-colors hover:bg-brass-bright disabled:cursor-not-allowed disabled:opacity-50`}
          >
            {stage === "apply" ? "Applying fix…" : "Apply Fix"}
          </button>
          <button
            type="button"
            onClick={stabilize}
            disabled={!canStabilize}
            aria-pressed={verified}
            className={`${layout.actionButton} rounded-full border px-3.5 py-2 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              verified
                ? "border-success/50 bg-success/10 text-success"
                : "border-line-strong bg-app-raised/40 text-content-secondary hover:border-brass/50 hover:text-content"
            }`}
          >
            {verified ? "SLOs verified" : "Stabilize"}
          </button>
          <button
            type="button"
            onClick={resetLoop}
            className={`${layout.resetAction} inline-flex items-center gap-1.5 rounded-full px-3 py-2 font-mono text-[10px] uppercase tracking-[0.1em] text-content-tertiary transition-colors hover:bg-app-raised/50 hover:text-content`}
          >
            <span aria-hidden="true">↺</span>
            Reset
          </button>
        </div>
      </div>

      <details className={layout.disclosure}>
        <summary className={`${layout.disclosureSummary} cursor-pointer`}>
          Inspect the model · deterministic formulas
        </summary>
        <div className="border-t border-line/50 px-3 py-2.5">
          <p className="mb-2 text-[10px] leading-relaxed text-content-tertiary">
            Demo model, not a benchmark. No randomness, no network, no measurements — every value below
            follows a fixed formula and a 210 ms smoothing constant.
          </p>
          <dl className="grid gap-x-5 gap-y-1.5 sm:grid-cols-2">
            {HERO_FORMULAS.map((formula) => (
              <div key={formula.id} className="min-w-0">
                <dt className="truncate text-[10px] text-content-secondary">{formula.label}</dt>
                <dd className="truncate font-mono text-[10px] tabular-nums text-brass" title={formula.expression}>
                  {formula.expression}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 font-mono text-[9px] tabular-nums text-content-tertiary">
            Capacity per API: {capacity} rps · DB capacity: {HERO.DB_CAPACITY_RPS} rps · history window: {HERO.HISTORY_LENGTH} samples
          </p>
        </div>
      </details>
    </div>
  );
}
