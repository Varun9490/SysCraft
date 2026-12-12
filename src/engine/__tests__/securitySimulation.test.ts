import { describe, expect, it } from "vitest";
import { SECURITY_LAYERS } from "@/data/securityLayers";
import {
  ATTACK_PROFILES,
  ATTACK_PROFILE_IDS,
  isAttackBlockedAfterMitigation,
  runAttackProfile,
  type AttackProfileId,
} from "@/engine/securitySimulation";

type NodeInput = { id: string; resourceId: string };
type EdgeInput = { id: string; source: string; target: string };

function edge(source: string, target: string): EdgeInput {
  return { id: `${source}->${target}`, source, target };
}

/** A healthy canonical ladder: edge → WAF → gateway → auth → app → cache → DB. */
function ladder(extra: NodeInput[] = [], extraEdges: EdgeInput[] = []) {
  return {
    nodes: [
      { id: "edge", resourceId: "cdn_edge" },
      { id: "waf", resourceId: "web_application_firewall" },
      { id: "gw", resourceId: "api_gateway" },
      { id: "auth", resourceId: "identity_provider" },
      { id: "app", resourceId: "rest_service" },
      { id: "cache", resourceId: "redis_cache" },
      { id: "db", resourceId: "postgres_db" },
      ...extra,
    ],
    edges: [
      edge("edge", "waf"),
      edge("waf", "gw"),
      edge("gw", "auth"),
      edge("auth", "app"),
      edge("app", "cache"),
      edge("cache", "db"),
      ...extraEdges,
    ],
  };
}

function run(id: AttackProfileId, shields: readonly string[] = []) {
  return runAttackProfile(id, ladder(), shields);
}

describe("security contract", () => {
  it("exposes exactly seven layers in traversal order and seven profiles", () => {
    expect(SECURITY_LAYERS.map((layer) => layer.id)).toEqual([
      "dns-edge",
      "waf-perimeter",
      "api-gateway",
      "auth-mesh",
      "app-ai",
      "cache-queue-workers",
      "database-storage-secrets",
    ]);
    expect(ATTACK_PROFILES).toHaveLength(7);
    expect(ATTACK_PROFILE_IDS).toEqual([
      "credential-stuffing",
      "sql-injection",
      "ddos",
      "token-theft",
      "dependency-confusion",
      "prompt-injection",
      "data-exfiltration",
    ]);
    for (const profile of ATTACK_PROFILES) {
      expect(SECURITY_LAYERS.some((layer) => layer.id === profile.entryLayerId)).toBe(true);
      expect(profile.payload.length).toBeGreaterThan(0);
      expect(profile.codePattern.toLowerCase()).toContain("fix:");
    }
  });

  it.each(ATTACK_PROFILE_IDS)(
    "unshielded %s compromises the attacked layer with seven outcomes",
    (profileId) => {
      const result = run(profileId);
      expect(result.profileId).toBe(profileId);
      expect(result.layers).toHaveLength(7);
      expect(result.layers.map((layer) => layer.layerId)).toEqual(
        SECURITY_LAYERS.map((layer) => layer.id),
      );
      expect(result.overall).toBe("compromised");
      expect(result.blockedAt).toBeNull();
      expect(isAttackBlockedAfterMitigation(result)).toBe(false);
      expect(result.blastRadius.length).toBeGreaterThan(0);
      expect(result.trace.length).toBeGreaterThan(0);
      expect(result.trace.at(-1)).toContain("compromised");
    },
  );

  it.each(ATTACK_PROFILE_IDS)("is deterministic for %s", (profileId) => {
    const first = run(profileId, ["rate_limiter", "identity_provider"]);
    const second = run(profileId, ["rate_limiter", "identity_provider"]);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });
});

describe("runAttackProfile shielding", () => {
  it("blocks credential stuffing at the edge with a virtual rate limiter", () => {
    const result = run("credential-stuffing", ["rate_limiter"]);
    expect(result.overall).toBe("blocked");
    expect(result.blockedAt).toBe("dns-edge");
    expect(result.layers[0]).toMatchObject({ status: "blocked", shield: true, residualRisk: "none" });
    expect(result.blastRadius).toEqual([]);
    expect(isAttackBlockedAfterMitigation(result)).toBe(true);
  });

  it("blocks credential stuffing at auth-mesh when the verified identity is on the path", () => {
    const result = run("credential-stuffing", ["identity_provider"]);
    expect(result.blockedAt).toBe("auth-mesh");
    expect(result.layers[3].shield).toBe(true);
    expect(result.blastRadius).toHaveLength(3);
    expect(result.blastRadius.some((hop) => hop.includes("AuthN / AuthZ / Mesh"))).toBe(false);
  });

  it("blocks SQL injection at the WAF before the app layer", () => {
    const result = run("sql-injection", ["web_application_firewall"]);
    expect(result.blockedAt).toBe("waf-perimeter");
    expect(result.trace.some((line) => line.includes("on path at web_application_firewall"))).toBe(true);
  });

  it("does not credit a defensive primitive placed after the attacked layer", () => {
    const reversed = {
      nodes: [
        { id: "edge", resourceId: "cdn_edge" },
        { id: "app", resourceId: "rest_service" },
        { id: "waf", resourceId: "web_application_firewall" },
        { id: "db", resourceId: "postgres_db" },
      ],
      edges: [edge("edge", "app"), edge("app", "waf"), edge("waf", "db")],
    };
    const result = runAttackProfile("sql-injection", reversed, ["web_application_firewall"]);
    expect(result.overall).toBe("compromised");
    expect(result.blockedAt).toBeNull();
    expect(result.layers[1]).toMatchObject({ status: "compromised", shield: false });
  });

  it("does not credit a shield on a side branch that is not on the traversal", () => {
    const branched = {
      nodes: [
        { id: "edge", resourceId: "cdn_edge" },
        { id: "app", resourceId: "rest_service" },
        { id: "db", resourceId: "postgres_db" },
        { id: "waf", resourceId: "web_application_firewall" },
      ],
      edges: [edge("edge", "app"), edge("app", "db"), edge("edge", "waf")],
    };
    const result = runAttackProfile("sql-injection", branched, ["web_application_firewall"]);
    expect(result.overall).toBe("compromised");
    expect(result.blastRadius.some((hop) => hop.includes("App / AI"))).toBe(true);
  });

  it("stops only layers after the blocking hop", () => {
    const result = run("prompt-injection", ["api_gateway"]);
    expect(result.blockedAt).toBe("api-gateway");
    expect(result.layers[0]).toMatchObject({ status: "compromised", residualRisk: "medium" });
    expect(result.layers[1]).toMatchObject({ status: "compromised", residualRisk: "medium" });
    expect(result.layers[2]).toMatchObject({ status: "blocked", shield: true });
    expect(result.layers.slice(3).every((layer) => layer.status === "not-traversed")).toBe(true);
  });
});

describe("blast radius and residual risk", () => {
  it("extends SQL injection blast to the data tier on an unshielded path", () => {
    const result = run("sql-injection");
    expect(result.blastRadius.some((hop) => hop.includes("App / AI"))).toBe(true);
    expect(result.blastRadius.some((hop) => hop.includes("Database / Storage / Secrets"))).toBe(true);
    // The cache hop is not part of this profile's blast set even though it is
    // on the directed path: blast radius is deliberately profile-specific.
    expect(result.blastRadius.some((hop) => hop.includes("Cache / Queue / Workers"))).toBe(false);
    const app = result.layers.find((layer) => layer.layerId === "app-ai");
    const data = result.layers.find((layer) => layer.layerId === "database-storage-secrets");
    expect(app?.residualRisk).toBe("high");
    expect(data?.residualRisk).toBe("high");
  });

  it("neutralizes data exfiltration with a vaulted secrets control at the data tier", () => {
    const result = run("data-exfiltration", ["secrets_manager"]);
    expect(result.blockedAt).toBe("database-storage-secrets");
    expect(result.layers[6]).toMatchObject({ status: "blocked", shield: true, residualRisk: "none" });
    // Upstream hops were traversed before the data-tier control stopped the
    // exfiltration, so the honest blast radius is non-empty.
    expect(result.blastRadius.length).toBeGreaterThan(0);
    expect(result.blastRadius.some((hop) => hop.includes("Database / Storage / Secrets"))).toBe(false);
    expect(isAttackBlockedAfterMitigation(result)).toBe(true);
  });

  it("reports lower residual risk for a partial block than for a full traversal", () => {
    const unshielded = run("token-theft");
    const shielded = run("token-theft", ["service_mesh"]);
    expect(shielded.blockedAt).toBe("auth-mesh");
    expect(unshielded.layers.filter((layer) => layer.residualRisk === "high").length).toBeGreaterThan(
      shielded.layers.filter((layer) => layer.residualRisk === "high").length,
    );
  });

  it("blocks an unreachable target honestly and keeps a non-null block layer", () => {
    const disconnected = {
      nodes: [
        { id: "edge", resourceId: "cdn_edge" },
        { id: "app", resourceId: "rest_service" },
        { id: "db", resourceId: "postgres_db" },
      ],
      edges: [edge("edge", "app")],
    };
    const result = runAttackProfile("data-exfiltration", disconnected, []);
    expect(result.overall).toBe("blocked");
    expect(result.blockedAt).toBe("database-storage-secrets");
    expect(result.layers.at(-1)).toMatchObject({ status: "blocked", shield: false });
    expect(isAttackBlockedAfterMitigation(result)).toBe(true);
  });

  it("handles an empty topology without throwing", () => {
    const result = runAttackProfile("ddos", { nodes: [], edges: [] }, []);
    expect(result.overall).toBe("blocked");
    expect(result.blockedAt).toBe("dns-edge");
    expect(result.layers).toHaveLength(7);
  });
});

describe("legacy primitive ids", () => {
  it("canonicalizes obsolete canvas ids before evaluating paths", () => {
    const legacy = {
      nodes: [
        { id: "cdn", resourceId: "cdn" },
        { id: "waf", resourceId: "waf" },
        { id: "gw", resourceId: "api-gateway" },
        { id: "auth", resourceId: "auth-service" },
        { id: "app", resourceId: "compute" },
        { id: "db", resourceId: "database" },
      ],
      edges: [
        edge("cdn", "waf"),
        edge("waf", "gw"),
        edge("gw", "auth"),
        edge("auth", "app"),
        edge("app", "db"),
      ],
    };
    const unshielded = runAttackProfile("sql-injection", legacy, []);
    const shielded = runAttackProfile("sql-injection", legacy, ["web_application_firewall"]);
    expect(unshielded.overall).toBe("compromised");
    expect(shielded.blockedAt).toBe("waf-perimeter");
  });
});
