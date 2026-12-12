import { afterEach, describe, expect, it, vi } from "vitest";
import { CURATED_CVE_FEED, CVE_ECOSYSTEMS } from "@/data/cveIntelligence";
import {
  CVE_FEED_LIMITS,
  mapRawCveToArchitecture,
  auditCanvasSecurityArchitecture,
  normalizeCveFeedUrl,
  isBlockedCveFeedHost,
  scrapeLiveCveFeed,
} from "@/engine/cveScanner";
import { SEED_RESOURCE_MAP } from "@/data/seedResources";
import { BUILTIN_PLUGINS, runDeclarativePluginRules } from "@/data/pluginsCatalog";
import { ENTERPRISE_ROLE_TRACKS } from "@/data/enterpriseTracks";
import { PATH_PARTS } from "@/data/pathData";
import { GUIDED_LABS } from "@/data/guidedLabs";
import type { DoctorEdgeInput, DoctorNodeInput } from "@/engine/designDoctor";

function node(id: string, resourceId: string, overrides: DoctorNodeInput["overrides"] = {}): DoctorNodeInput {
  return { id, resourceId, label: id, overrides };
}

function edge(source: string, target: string): DoctorEdgeInput {
  return { id: `${source}->${target}`, source, target };
}

describe("cveAndPlugins", () => {
  it("curated CVE feed has every item with valid primitives", () => {
    expect(CURATED_CVE_FEED).toHaveLength(24);
    for (const cve of CURATED_CVE_FEED) {
      for (const primitive of cve.affectedPrimitives) {
        expect(SEED_RESOURCE_MAP[primitive], `${cve.id} affected ${primitive}`).toBeTruthy();
      }
      for (const primitive of cve.recommendedDefensePrimitives) {
        expect(SEED_RESOURCE_MAP[primitive], `${cve.id} defense ${primitive}`).toBeTruthy();
      }
    }
  });

  it("CVE-2025-55182 is a React Server Components deserialization RCE in the web framework ecosystem", () => {
    const cve = CURATED_CVE_FEED.find((entry) => entry.id === "CVE-2025-55182");
    expect(cve).toBeDefined();
    expect(cve!.cvss).toBe(10);
    expect(cve!.severity).toBe("CRITICAL");
    expect(cve!.cwe).toBe("CWE-502");
    expect(cve!.stride).toBe("Elevation of Privilege");
    expect(cve!.ecosystem).toBe("Web Frameworks & Runtime");
    expect(cve!.exploitedInWild).toBe(true);
    expect(CVE_ECOSYSTEMS).toContain(cve!.ecosystem);
    for (const primitive of cve!.affectedPrimitives) {
      expect(SEED_RESOURCE_MAP[primitive], `${cve!.id} affected ${primitive}`).toBeTruthy();
    }
    for (const primitive of cve!.recommendedDefensePrimitives) {
      expect(SEED_RESOURCE_MAP[primitive], `${cve!.id} defense ${primitive}`).toBeTruthy();
    }
  });

  it("CVE-2021-44228 is Log4Shell, a JNDI lookup-injection RCE with an egress escape hatch", () => {
    const cve = CURATED_CVE_FEED.find((entry) => entry.id === "CVE-2021-44228");
    expect(cve).toBeDefined();
    expect(cve!.cvss).toBe(10);
    expect(cve!.severity).toBe("CRITICAL");
    expect(cve!.cwe).toBe("CWE-502");
    expect(cve!.stride).toBe("Elevation of Privilege");
    expect(cve!.ecosystem).toBe("Web Frameworks & Runtime");
    expect(cve!.published).toBe("2021-12-10");
    expect(cve!.exploitedInWild).toBe(true);
    // The defense must include an egress boundary, not only a WAF rule: the
    // lookup is what reaches out, so blocking the outbound path removes the class.
    expect(cve!.recommendedDefensePrimitives).toContain("service_mesh");
    for (const primitive of [...cve!.affectedPrimitives, ...cve!.recommendedDefensePrimitives]) {
      expect(SEED_RESOURCE_MAP[primitive], `${cve!.id} ${primitive}`).toBeTruthy();
    }
  });

  it("CVE-2026-109618 is the php2shell memory-corruption RCE exploited in the wild", () => {
    const cve = CURATED_CVE_FEED.find((entry) => entry.id === "CVE-2026-109618");
    expect(cve).toBeDefined();
    expect(cve!.cvss).toBe(9.2);
    expect(cve!.severity).toBe("CRITICAL");
    expect(cve!.stride).toBe("Elevation of Privilege");
    expect(cve!.ecosystem).toBe("Web Frameworks & Runtime");
    expect(cve!.exploitedInWild).toBe(true);
    expect(cve!.published).toBe("2026-10-21");
    expect(CVE_ECOSYSTEMS).toContain(cve!.ecosystem);
    for (const primitive of cve!.affectedPrimitives) {
      expect(SEED_RESOURCE_MAP[primitive], `${cve!.id} affected ${primitive}`).toBeTruthy();
    }
    for (const primitive of cve!.recommendedDefensePrimitives) {
      expect(SEED_RESOURCE_MAP[primitive], `${cve!.id} defense ${primitive}`).toBeTruthy();
    }
  });

  it("CVE-2026-109619 is the php2shell stale request-state RCE chained with CVE-2026-109618", () => {
    const cve = CURATED_CVE_FEED.find((entry) => entry.id === "CVE-2026-109619");
    expect(cve).toBeDefined();
    expect(cve!.cvss).toBe(9.2);
    expect(cve!.severity).toBe("CRITICAL");
    expect(cve!.stride).toBe("Elevation of Privilege");
    expect(cve!.ecosystem).toBe("Web Frameworks & Runtime");
    expect(cve!.exploitedInWild).toBe(true);
    expect(cve!.published).toBe("2026-10-21");
    expect(CVE_ECOSYSTEMS).toContain(cve!.ecosystem);
    for (const primitive of cve!.affectedPrimitives) {
      expect(SEED_RESOURCE_MAP[primitive], `${cve!.id} affected ${primitive}`).toBeTruthy();
    }
    for (const primitive of cve!.recommendedDefensePrimitives) {
      expect(SEED_RESOURCE_MAP[primitive], `${cve!.id} defense ${primitive}`).toBeTruthy();
    }
  });

  it("CVE-2025-29927 is a Next.js middleware authorization bypass via a spoofed internal header", () => {
    const cve = CURATED_CVE_FEED.find((entry) => entry.id === "CVE-2025-29927");
    expect(cve).toBeDefined();
    expect(cve!.cvss).toBe(9.1);
    expect(cve!.severity).toBe("CRITICAL");
    expect(cve!.cwe).toBe("CWE-285");
    expect(cve!.stride).toBe("Spoofing");
    expect(cve!.ecosystem).toBe("Web Frameworks & Runtime");
    expect(cve!.exploitedInWild).toBe(true);
    expect(cve!.published).toBe("2025-03-21");
    expect(CVE_ECOSYSTEMS).toContain(cve!.ecosystem);
    for (const primitive of cve!.affectedPrimitives) {
      expect(SEED_RESOURCE_MAP[primitive], `${cve!.id} affected ${primitive}`).toBeTruthy();
    }
    for (const primitive of cve!.recommendedDefensePrimitives) {
      expect(SEED_RESOURCE_MAP[primitive], `${cve!.id} defense ${primitive}`).toBeTruthy();
    }
  });

  it("CVE-2026-123007 is an NGINX HTTP/2 flow-control RCE mitigated by edge defenses", () => {
    const cve = CURATED_CVE_FEED.find((entry) => entry.id === "CVE-2026-123007");
    expect(cve).toBeDefined();
    expect(cve!.cvss).toBe(9.2);
    expect(cve!.severity).toBe("CRITICAL");
    expect(cve!.cwe).toBe("CWE-191");
    expect(cve!.stride).toBe("Elevation of Privilege");
    expect(cve!.ecosystem).toBe("Web Frameworks & Runtime");
    expect(cve!.exploitedInWild).toBe(false);
    expect(cve!.published).toBe("2026-11-18");
    expect(CVE_ECOSYSTEMS).toContain(cve!.ecosystem);
    for (const primitive of cve!.affectedPrimitives) {
      expect(SEED_RESOURCE_MAP[primitive], `${cve!.id} affected ${primitive}`).toBeTruthy();
    }
    for (const primitive of cve!.recommendedDefensePrimitives) {
      expect(SEED_RESOURCE_MAP[primitive], `${cve!.id} defense ${primitive}`).toBeTruthy();
    }
  });

  it("mapRawCveToArchitecture classifies Kubernetes Ingress deterministically", () => {
    const raw = {
      id: "CVE-TEST-INGRESS",
      description: "Kubernetes Ingress controller admission webhook remote code execution",
      cvss: 9.8,
    };
    const first = mapRawCveToArchitecture(raw);
    const second = mapRawCveToArchitecture(raw);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(first.affectedPrimitives).toContain("ingress_controller");
    expect(first.stride).toBe("Elevation of Privilege");
    for (const primitive of first.affectedPrimitives) {
      expect(SEED_RESOURCE_MAP[primitive]).toBeTruthy();
    }
    for (const primitive of first.recommendedDefensePrimitives) {
      expect(SEED_RESOURCE_MAP[primitive]).toBeTruthy();
    }
  });

  it("CVE-2026-53495 is a containerd CRI goroutine-leak DoS in the Kubernetes ecosystem", () => {
    const cve = CURATED_CVE_FEED.find((entry) => entry.id === "CVE-2026-53495");
    expect(cve).toBeDefined();
    expect(cve!.severity).toBe("MEDIUM");
    expect(cve!.cvss).toBe(6.8);
    expect(cve!.cwe).toBe("CWE-400");
    expect(cve!.stride).toBe("Denial of Service");
    expect(cve!.ecosystem).toBe("Kubernetes");
    for (const primitive of cve!.affectedPrimitives) {
      expect(SEED_RESOURCE_MAP[primitive], `${cve!.id} affected ${primitive}`).toBeTruthy();
    }
    for (const primitive of cve!.recommendedDefensePrimitives) {
      expect(SEED_RESOURCE_MAP[primitive], `${cve!.id} defense ${primitive}`).toBeTruthy();
    }
  });

  it("CVE-2025-31324 is an unauthenticated upload RCE in the web framework ecosystem", () => {
    const cve = CURATED_CVE_FEED.find((entry) => entry.id === "CVE-2025-31324");
    expect(cve).toBeDefined();
    expect(cve!.cvss).toBe(9.8);
    expect(cve!.severity).toBe("CRITICAL");
    expect(cve!.cwe).toBe("CWE-434");
    expect(cve!.stride).toBe("Elevation of Privilege");
    expect(cve!.ecosystem).toBe("Web Frameworks & Runtime");
    expect(cve!.exploitedInWild).toBe(true);
    expect(cve!.affectedPrimitives).toContain("rest_service");
    expect(cve!.recommendedDefensePrimitives).toContain("web_application_firewall");
    for (const primitive of cve!.affectedPrimitives) {
      expect(SEED_RESOURCE_MAP[primitive], `${cve!.id} affected ${primitive}`).toBeTruthy();
    }
    for (const primitive of cve!.recommendedDefensePrimitives) {
      expect(SEED_RESOURCE_MAP[primitive], `${cve!.id} defense ${primitive}`).toBeTruthy();
    }
  });

  it("mapRawCveToArchitecture classifies Redis Lua and Cloudflare HTTP/2 DDoS", () => {
    const redis = mapRawCveToArchitecture({
      id: "CVE-TEST-REDIS",
      description: "Redis Lua bit library stack buffer overflow RCE",
      cvss: 8.8,
    });
    expect(redis.affectedPrimitives).toContain("redis_cache");
    expect(redis.stride).toBe("Elevation of Privilege");

    const http2 = mapRawCveToArchitecture({
      id: "CVE-TEST-HTTP2",
      description: "HTTP/2 rapid reset DDoS denial of service on CDN edge",
      cvss: 7.5,
    });
    expect(http2.affectedPrimitives).toContain("cdn_edge");
    expect(http2.stride).toBe("Denial of Service");
  });

  it("auditCanvasSecurityArchitecture scores hardened above unhardened", () => {
    const hardenedNodes = [
      { id: "waf", resourceId: "cloudflare_waf", label: "waf" },
      { id: "rl", resourceId: "rate_limiter", label: "rl" },
      { id: "idp", resourceId: "identity_provider", label: "idp" },
      { id: "mesh", resourceId: "envoy_mesh", label: "mesh" },
      { id: "sec", resourceId: "secrets_manager", label: "sec" },
      { id: "tun", resourceId: "cloudflare_tunnel", label: "tun" },
      { id: "db", resourceId: "postgres_db", label: "db", overrides: { multiAz: true } },
    ];
    // Controls must actually precede the threatened hop on a directed path.
    const hardenedEdges = [
      edge("rl", "tun"),
      edge("tun", "waf"),
      edge("waf", "idp"),
      edge("idp", "mesh"),
      edge("mesh", "sec"),
      edge("sec", "db"),
    ];
    const unhardenedNodes = [{ id: "db", resourceId: "postgres_db", label: "db" }];

    const hardened = auditCanvasSecurityArchitecture(hardenedNodes, hardenedEdges, CURATED_CVE_FEED);
    const unhardened = auditCanvasSecurityArchitecture(unhardenedNodes, [], CURATED_CVE_FEED);

    expect(hardened.securityPostureScore).toBeGreaterThan(unhardened.securityPostureScore);
  });

  it("detects a CVE mitigated by a defense primitive on the canvas", () => {
    const mitigated = auditCanvasSecurityArchitecture(
      [
        { id: "db", resourceId: "postgres_db", label: "db" },
        { id: "sec", resourceId: "secrets_manager", label: "sec" },
      ],
      [edge("sec", "db")],
      CURATED_CVE_FEED,
    );
    const exposed = mitigated.exposedNodes.find((entry) => entry.nodeId === "db");
    expect(exposed).toBeDefined();
    expect(exposed?.mitigatedByTopology).toBe(true);

    const unmitigated = auditCanvasSecurityArchitecture(
      [{ id: "db", resourceId: "postgres_db", label: "db" }],
      [],
      CURATED_CVE_FEED,
    );
    const exposed2 = unmitigated.exposedNodes.find((entry) => entry.nodeId === "db");
    expect(exposed2?.mitigatedByTopology).toBe(false);
  });

  it("runDeclarativePluginRules is deterministic and finds violations", () => {
    const plugin = BUILTIN_PLUGINS.find((entry) => entry.id === "aws-well-architected-pack");
    expect(plugin).toBeDefined();

    const violatedNodes = [node("db", "postgres_db")];
    const first = runDeclarativePluginRules([plugin!], violatedNodes, []);
    const second = runDeclarativePluginRules([plugin!], violatedNodes, []);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(first.length).toBeGreaterThan(0);

    const satisfiedNodes = [
      node("gw", "api_gateway", { multiAz: true, replicationFactor: 2 }),
      node("api", "rest_service", { multiAz: true, replicationFactor: 3 }),
      node("cache", "redis_cache", { multiAz: true }),
      node("db", "postgres_db", { multiAz: true, replicationFactor: 3 }),
    ];
    const satisfiedEdges = [edge("gw", "api"), edge("api", "db"), edge("api", "cache")];
    const satisfied = runDeclarativePluginRules([plugin!], satisfiedNodes, satisfiedEdges);
    expect(satisfied).toHaveLength(0);

    expect(runDeclarativePluginRules([], violatedNodes, [])).toHaveLength(0);
  });

  it("enterprise role tracks reference valid modules and labs", () => {
    const moduleIds = new Set(PATH_PARTS.flatMap((part) => part.modules.map((module) => module.id)));
    const labIds = new Set(GUIDED_LABS.map((lab) => lab.id));

    for (const track of ENTERPRISE_ROLE_TRACKS) {
      for (const moduleId of track.moduleIds) {
        expect(moduleIds.has(moduleId), `${track.id} module ${moduleId}`).toBe(true);
      }
      for (const labId of track.requiredLabIds) {
        expect(labIds.has(labId), `${track.id} lab ${labId}`).toBe(true);
      }
    }
  });
});

/* Phase 3: bounded custom CVE feeds. Existing assertions above remain intact. */

afterEach(() => {
  vi.unstubAllGlobals();
});

function jsonResponse(payload: unknown, status = 200, location: string | null = null): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (key: string) => (key.toLowerCase() === "location" ? location : null) },
    text: async () => JSON.stringify(payload),
  } as unknown as Response;
}

describe("bounded CVE feed ingestion", () => {
  it("accepts only short credential-free https URLs", () => {
    expect(normalizeCveFeedUrl("https://services.nvd.nist.gov/rest/json/cves/2.0")).toContain("https://");
    expect(normalizeCveFeedUrl("http://feed.example/cves.json")).toBeNull();
    expect(normalizeCveFeedUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeCveFeedUrl("https://user:pass@feed.example/cves.json")).toBeNull();
    expect(normalizeCveFeedUrl(`https://feed.example/${"a".repeat(CVE_FEED_LIMITS.maxUrlLength)}`)).toBeNull();
  });

  it("falls back without fetching when a custom URL is not https", async () => {
    const fetchSpy = vi.fn(async () => jsonResponse({ vulnerabilities: [] }));
    vi.stubGlobal("fetch", fetchSpy);
    const result = await scrapeLiveCveFeed({ customFeedUrl: "http://feed.example/cves.json" });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.liveScraped).toBe(false);
    expect(result.items.length).toBe(CURATED_CVE_FEED.length);
  });

  it("caps redirect hops and rejects non-https redirect targets", async () => {
    const fetchSpy = vi.fn(async (url: string) => {
      const hop = new URL(url).searchParams.get("hop") ?? "0";
      return jsonResponse({}, 302, `https://feed.example/redirect?hop=${Number(hop) + 1}`);
    });
    vi.stubGlobal("fetch", fetchSpy);
    const result = await scrapeLiveCveFeed({ customFeedUrl: "https://feed.example/start" });
    expect(fetchSpy).toHaveBeenCalledTimes(CVE_FEED_LIMITS.maxRedirects + 1);
    expect(result.liveScraped).toBe(false);
  });

  it("rejects oversized response bodies before parsing", async () => {
    const oversized = {
      ok: true,
      status: 200,
      headers: { get: () => null },
      body: {
        getReader: () => ({
          read: async () => ({ done: false, value: new Uint8Array(CVE_FEED_LIMITS.maxBytes + 1) }),
        }),
      },
    } as unknown as Response;
    const fetchSpy = vi.fn(async () => oversized);
    vi.stubGlobal("fetch", fetchSpy);
    const result = await scrapeLiveCveFeed({ customFeedUrl: "https://feed.example/huge.json" });
    expect(result.liveScraped).toBe(false);
    expect(result.items.length).toBe(CURATED_CVE_FEED.length);
  });

  it("caps the number of imported records", async () => {
    const payload = {
      vulnerabilities: Array.from({ length: 60 }, (_, index) => ({
        id: `CVE-TEST-BOUND-${index}`,
        description: "Redis Lua cache remote code execution in the wild",
        cvss: 8.8,
      })),
    };
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(payload)));
    const result = await scrapeLiveCveFeed({ customFeedUrl: "https://feed.example/many.json" });
    expect(result.liveScraped).toBe(true);
    expect(result.items.length).toBeLessThanOrEqual(
      CURATED_CVE_FEED.length + CVE_FEED_LIMITS.maxRecords,
    );
  });

  it("bounds string lengths when mapping an untrusted raw record", () => {
    const mapped = mapRawCveToArchitecture({
      id: "C".repeat(300),
      description: "Redis cache ".repeat(900),
      cvss: 7.2,
    });
    expect(mapped.id.length).toBeLessThanOrEqual(CVE_FEED_LIMITS.maxIdLength);
    expect(mapped.summary.length).toBeLessThanOrEqual(CVE_FEED_LIMITS.maxStringLength);
    expect(mapped.title.length).toBeLessThanOrEqual(150);
  });

  it("rejects private, loopback, link-local, metadata and IPv6-literal hosts", () => {
    const blocked = [
      "http://services.nvd.nist.gov/rest/json/cves/2.0",
      "https://localhost/cves.json",
      "https://127.0.0.1/cves.json",
      "https://10.1.2.3/cves.json",
      "https://172.16.0.1/cves.json",
      "https://192.168.1.1/cves.json",
      "https://169.254.169.254/latest/meta-data/",
      "https://[::1]/cves.json",
      "https://[fd00::1]/cves.json",
      "https://metadata.google.internal/cves.json",
    ];
    for (const url of blocked) {
      expect(normalizeCveFeedUrl(url), url).toBeNull();
    }
    expect(isBlockedCveFeedHost("LOCALHOST.")).toBe(true);
    expect(isBlockedCveFeedHost("::ffff:127.0.0.1")).toBe(true);
    expect(normalizeCveFeedUrl("https://services.nvd.nist.gov/rest/json/cves/2.0")).not.toBeNull();
  });

  it("fails closed without fetching a private-network custom feed", async () => {
    for (const url of ["https://localhost/cves.json", "https://169.254.169.254/latest/meta-data/"]) {
      const fetchSpy = vi.fn(async () => jsonResponse({ vulnerabilities: [] }));
      vi.stubGlobal("fetch", fetchSpy);
      const result = await scrapeLiveCveFeed({ customFeedUrl: url });
      expect(fetchSpy, url).not.toHaveBeenCalled();
      expect(result.liveScraped).toBe(false);
      expect(result.items.length).toBe(CURATED_CVE_FEED.length);
      vi.unstubAllGlobals();
    }
  });

  it("re-validates every redirect target against the SSRF guard", async () => {
    const fetchSpy = vi.fn(async (url: string) =>
      url.includes("public.example")
        ? jsonResponse({}, 302, "https://169.254.169.254/latest/meta-data/")
        : jsonResponse({ vulnerabilities: [] }),
    );
    vi.stubGlobal("fetch", fetchSpy);
    const result = await scrapeLiveCveFeed({ customFeedUrl: "https://public.example/feed.json" });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(result.liveScraped).toBe(false);
    expect(result.items.length).toBe(CURATED_CVE_FEED.length);
  });
});

/** A-01: posture and CVE badges must use directed paths, not mere presence. */
describe("path-aware security posture", () => {
  const wafOnlyFeed = (() => {
    const base = CURATED_CVE_FEED.find((item) => item.id === "CVE-2024-10979");
    if (!base) throw new Error("expected PostgreSQL CVE in the curated feed");
    return [{ ...base, recommendedDefensePrimitives: ["web_application_firewall"] }];
  })();

  const nodes = [
    { id: "gw", resourceId: "api_gateway", label: "gw" },
    { id: "app", resourceId: "rest_service", label: "app" },
    { id: "db", resourceId: "postgres_db", label: "db" },
    { id: "waf", resourceId: "web_application_firewall", label: "waf" },
  ];

  const wafCheck = (id: string) => {
    const audit = auditCanvasSecurityArchitecture(nodes, [], wafOnlyFeed);
    return audit.zeroTrustChecks.find((check) => check.id === id);
  };

  it("does not credit a WAF stranded on a side branch", () => {
    const offPathEdges = [edge("gw", "app"), edge("app", "db"), edge("gw", "waf")];
    const audit = auditCanvasSecurityArchitecture(nodes, offPathEdges, wafOnlyFeed);
    const check = audit.zeroTrustChecks.find((entry) => entry.id === "perimeter-waf");
    expect(check?.passed).toBe(false);
    expect(check?.detail).toContain("not on the directed path");

    const exposure = audit.exposedNodes.find((entry) => entry.nodeId === "db");
    expect(exposure?.mitigatedByTopology).toBe(false);
    expect(exposure?.pathVerdict).toMatchObject({
      passed: false,
      status: "compromised",
      residualRisk: "high",
      blockedAt: null,
      targetLayerId: "database-storage-secrets",
    });
    expect(audit.securityPostureScore).toBeLessThan(80);
  });

  it("credits a correctly ordered WAF with an exact block layer and zero residual risk", () => {
    const onPathEdges = [edge("gw", "waf"), edge("waf", "app"), edge("app", "db")];
    const audit = auditCanvasSecurityArchitecture(nodes, onPathEdges, wafOnlyFeed);
    const check = audit.zeroTrustChecks.find((entry) => entry.id === "perimeter-waf");
    expect(check?.passed).toBe(true);
    expect(check?.detail).toContain("waf-perimeter");

    const exposure = audit.exposedNodes.find((entry) => entry.nodeId === "db");
    expect(exposure?.mitigatedByTopology).toBe(true);
    expect(exposure?.pathVerdict).toMatchObject({
      passed: true,
      status: "blocked",
      residualRisk: "none",
      blockedAt: "waf-perimeter",
      targetLayerId: "database-storage-secrets",
    });
    expect(audit.securityPostureScore).toBeGreaterThan(0);
  });

  it("does not credit a WAF placed after the threatened database hop", () => {
    const lateEdges = [edge("gw", "app"), edge("app", "db"), edge("db", "waf")];
    const audit = auditCanvasSecurityArchitecture(nodes, lateEdges, wafOnlyFeed);
    const check = audit.zeroTrustChecks.find((entry) => entry.id === "perimeter-waf");
    expect(check?.passed).toBe(false);
    const exposure = audit.exposedNodes.find((entry) => entry.nodeId === "db");
    expect(exposure?.mitigatedByTopology).toBe(false);
    expect(exposure?.pathVerdict?.blockedAt).toBeNull();
  });

  it("keeps the presence-only baseline honest when there are no edges", () => {
    const check = wafCheck("perimeter-waf");
    expect(check?.passed).toBe(false);
  });
});
