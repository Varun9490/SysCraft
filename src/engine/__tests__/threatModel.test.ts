import { describe, expect, it } from "vitest";
import {
  analyzeThreats,
  canonicalThreatResourceId,
  toThreatTopology,
} from "@/engine/threatModel";

/**
 * Regression guard: the canvas stores the primitive under node.data, and an
 * earlier `as any` bridge made every threat-model run look clean because the
 * engine compared `undefined` resource ids.
 */
describe("toThreatTopology", () => {
  it("lifts data.resourceId onto the engine's flat node shape", () => {
    const topology = toThreatTopology(
      [
        { id: "n1", position: { x: 0, y: 0 }, data: { resourceId: "database" } },
        { id: "n2", position: { x: 10, y: 0 }, data: {} },
      ],
      [],
    );
    expect(topology.nodes.map((node) => node.resourceId)).toEqual(["database", ""]);
  });

  it("forwards known edge signals and ignores unknown keys", () => {
    const topology = toThreatTopology(
      [],
      [
        {
          id: "e1",
          source: "n1",
          target: "n2",
          data: { auth: "mtls", pii: true, label: "orders" },
        },
      ],
    );
    expect(topology.edges[0].data).toEqual({
      protocol: undefined,
      auth: "mtls",
      pii: true,
      async: undefined,
    });
  });
});

describe("analyzeThreats on a canvas-shaped graph", () => {
  it("produces findings for an unguarded database path", () => {
    const report = analyzeThreats(
      toThreatTopology(
        [
          { id: "gw", position: { x: 0, y: 0 }, data: { resourceId: "api-gateway" } },
          { id: "db", position: { x: 200, y: 0 }, data: { resourceId: "database" } },
        ],
        [{ id: "e1", source: "gw", target: "db", data: {} }],
      ),
    );

    expect(report.findings.length).toBeGreaterThan(0);
    expect(report.findings.some((finding) => finding.title.includes("No WAF"))).toBe(true);
    expect(report.findings.some((finding) => finding.title.toLowerCase().includes("without auth"))).toBe(true);
    expect(report.score).toBeLessThan(100);
  });

  it("clears the WAF and auth findings once the graph carries them", () => {
    const report = analyzeThreats(
      toThreatTopology(
        [
          { id: "waf", position: { x: 0, y: 0 }, data: { resourceId: "waf" } },
          { id: "gw", position: { x: 100, y: 0 }, data: { resourceId: "api-gateway" } },
          { id: "db", position: { x: 200, y: 0 }, data: { resourceId: "database" } },
        ],
        [{ id: "e1", source: "gw", target: "db", data: { auth: "mtls" } }],
      ),
    );

    expect(report.findings.some((finding) => finding.title.includes("No WAF"))).toBe(false);
    expect(report.findings.some((finding) => finding.title.toLowerCase().includes("without auth"))).toBe(false);
  });
});

/** Phase 3: canonical primitive ids and typed edge security metadata. */
describe("canonical threat topology", () => {
  it("normalizes obsolete ids to seed-resource primitive ids", () => {
    expect(canonicalThreatResourceId("api-gateway")).toBe("api_gateway");
    expect(canonicalThreatResourceId("waf")).toBe("web_application_firewall");
    expect(canonicalThreatResourceId("auth-service")).toBe("identity_provider");
    expect(canonicalThreatResourceId("database")).toBe("postgres_db");
    expect(canonicalThreatResourceId("postgres_db")).toBe("postgres_db");
  });

  it("preserves typed edge security metadata when supplied", () => {
    const topology = toThreatTopology(
      [],
      [
        {
          id: "e1",
          source: "n1",
          target: "n2",
          data: {
            protocol: "http",
            auth: "none",
            pii: true,
            async: false,
            encryption: "none",
            signed: false,
            trustedBoundary: false,
          },
        },
      ],
    );
    expect(topology.edges[0].data).toEqual({
      protocol: "http",
      auth: "none",
      pii: true,
      async: false,
      encryption: "none",
      signed: false,
      trustedBoundary: false,
    });
  });

  it("finds an unauthenticated canonical database path and clears it with mTLS", () => {
    const exposed = analyzeThreats(
      toThreatTopology(
        [
          { id: "gw", position: { x: 0, y: 0 }, data: { resourceId: "api_gateway" } },
          { id: "db", position: { x: 200, y: 0 }, data: { resourceId: "postgres_db" } },
        ],
        [{ id: "e1", source: "gw", target: "db", data: { auth: "none" } }],
      ),
    );
    expect(exposed.findings.some((finding) => finding.title.toLowerCase().includes("without auth"))).toBe(true);

    const hardened = analyzeThreats(
      toThreatTopology(
        [
          { id: "gw", position: { x: 0, y: 0 }, data: { resourceId: "api_gateway" } },
          { id: "db", position: { x: 200, y: 0 }, data: { resourceId: "postgres_db" } },
        ],
        [{ id: "e1", source: "gw", target: "db", data: { auth: "mtls" } }],
      ),
    );
    expect(hardened.findings.some((finding) => finding.title.toLowerCase().includes("without auth"))).toBe(false);
  });

  it("flags PII on explicitly unencrypted and unsigned edges", () => {
    const report = analyzeThreats(
      toThreatTopology(
        [
          { id: "a", position: { x: 0, y: 0 }, data: { resourceId: "api_gateway" } },
          { id: "b", position: { x: 100, y: 0 }, data: { resourceId: "rest_service" } },
        ],
        [
          {
            id: "e1",
            source: "a",
            target: "b",
            data: { pii: true, encryption: "none", signed: false, trustedBoundary: false },
          },
        ],
      ),
    );
    expect(report.findings.some((finding) => finding.title.includes("unencrypted edge"))).toBe(true);
    expect(report.findings.some((finding) => finding.title.includes("unsigned edge"))).toBe(true);
    expect(report.findings.some((finding) => finding.title.includes("Unchecked trust boundary"))).toBe(true);
    expect(report.score).toBeLessThan(100);
  });
});
