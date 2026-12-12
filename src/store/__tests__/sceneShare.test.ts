import { describe, expect, it } from "vitest";
import { compressToEncodedURIComponent } from "lz-string";
import {
  buildSceneFileJson,
  decodeSceneShare,
  encodeSceneShare,
  MAX_SCENE_FILE_CHARS,
  MAX_SHARE_DECODED_CHARS,
  MAX_SHARE_EDGES,
  MAX_SHARE_ENCODED_CHARS,
  MAX_SHARE_JSON_STRINGS,
  MAX_SHARE_NODES,
  parseSceneFileJson,
  sanitizePersistedCanvas,
  SCENE_CODEC_VERSION,
  type PersistedCanvasState,
} from "../canvasPersistence";
import { makeCustomSpec, registerCustomResource } from "../customResourceRegistry";

function scene(name = "Checkout prod", customIds: string[] = []): PersistedCanvasState {
  const nodes = [
    {
      id: "n1",
      position: { x: 0, y: 0 },
      data: {
        resourceId: "api_gateway",
        label: 'Gateway "edge"',
        overrides: { replicationFactor: 3 },
        semanticZoomLevel: 2 as const,
      },
    },
    {
      id: "n2",
      position: { x: 140, y: 0 },
      data: { resourceId: "postgres_db", label: "Orders DB", overrides: { region: "eu-west-1" } },
    },
    ...customIds.map((id, index) => ({
      id: `c${index}`,
      position: { x: index * 120, y: 200 },
      data: { resourceId: id, label: `Custom ${index}` },
    })),
  ];
  const out = sanitizePersistedCanvas({
    nodes,
    edges: [{ id: "e1", source: "n1", target: "n2", data: { condition: "write" } }],
    sceneName: name,
  });
  expect(out).toBeDefined();
  return out!;
}

describe("bounded share codec", () => {
  it("round-trips a scene through one bounded LZ-string fragment", () => {
    const original = scene();
    const encoded = encodeSceneShare(original);
    expect(encoded.ok).toBe(true);
    expect(encoded.encoded!.length).toBeLessThanOrEqual(MAX_SHARE_ENCODED_CHARS);

    const decoded = decodeSceneShare(encoded.encoded);
    expect(decoded.ok).toBe(true);
    expect(decoded.name).toBe("Checkout prod");
    expect(decoded.scene?.nodes).toHaveLength(2);
    expect(decoded.scene?.edges).toHaveLength(1);
    expect(decoded.scene?.nodes[0]?.data.label).toBe('Gateway "edge"');
    expect(decoded.scene?.nodes[0]?.data.overrides.replicationFactor).toBe(3);
    expect(decoded.warnings).toEqual([]);
  });

  it("accepts legacy payloads with no name using a clear default", () => {
    const legacy = compressToEncodedURIComponent(
      JSON.stringify({ version: SCENE_CODEC_VERSION, nodes: scene().nodes, edges: scene().edges }),
    );
    const decoded = decodeSceneShare(legacy);
    expect(decoded.ok).toBe(true);
    expect(decoded.name).toBe("Shared design");
  });

  it("states the custom-resource policy and resolves only local definitions", () => {
    registerCustomResource(
      makeCustomSpec({ id: "widget_local", name: "Widget", category: "compute", baseThroughputRps: 100, baseP50Ms: 5 }),
    );
    const encoded = encodeSceneShare(scene("Custom demo", ["widget_local", "widget_missing"]));
    expect(encoded.ok).toBe(true);
    expect(encoded.envelope?.customResourceIds).toEqual(["widget_local", "widget_missing"]);

    const decoded = decodeSceneShare(encoded.encoded!);
    expect(decoded.customResourceIds).toEqual(["widget_local", "widget_missing"]);
    expect(decoded.warnings.join(" ")).toContain("not carried in the link");
    expect(decoded.warnings.join(" ")).toContain("referenced by id only");
  });

  it("FO-06: derives custom references from sanitized nodes, never the claimed list", () => {
    const underReported = {
      version: SCENE_CODEC_VERSION,
      name: "Claim mismatch",
      nodes: [
        { id: "n1", position: { x: 0, y: 0 }, resourceId: "api_gateway", label: "Edge" },
        { id: "c1", position: { x: 10, y: 0 }, resourceId: "ghost_widget", label: "Ghost" },
      ],
      edges: [],
      customResourceIds: [],
    };
    const decoded = decodeSceneShare(compressToEncodedURIComponent(JSON.stringify(underReported)));
    expect(decoded.ok).toBe(true);
    expect(decoded.customResourceIds).toEqual(["ghost_widget"]);
    expect(decoded.warnings.join(" ")).toContain("referenced by id only");

    const overClaimed = {
      ...underReported,
      nodes: [underReported.nodes[0]],
      customResourceIds: ["fake_widget"],
    };
    const claimed = decodeSceneShare(compressToEncodedURIComponent(JSON.stringify(overClaimed)));
    expect(claimed.ok).toBe(true);
    expect(claimed.customResourceIds).toEqual([]);
    expect(claimed.warnings).toEqual([]);

    const fileImport = parseSceneFileJson(
      JSON.stringify({ format: "syscraft.design/1", name: "Claim mismatch", scene: underReported }),
    );
    expect(fileImport.ok).toBe(true);
    expect(fileImport.customResourceIds).toEqual(["ghost_widget"]);
    expect(fileImport.warnings.join(" ")).toContain("referenced by id only");
  });

  it("caps encoded size before decompression", () => {
    const decoded = decodeSceneShare("x".repeat(MAX_SHARE_ENCODED_CHARS + 1));
    expect(decoded.ok).toBe(false);
    expect(decoded.reason).toMatch(/larger|JSON file/i);
  });

  it("caps decoded size even for highly compressible hostile payloads", () => {
    const hostile = JSON.stringify({
      version: SCENE_CODEC_VERSION,
      nodes: [{ id: "n1", position: { x: 0, y: 0 }, resourceId: "rest_service", comment: "a".repeat(MAX_SHARE_DECODED_CHARS) }],
      edges: [],
    });
    expect(hostile.length).toBeGreaterThan(MAX_SHARE_DECODED_CHARS);
    const decoded = decodeSceneShare(compressToEncodedURIComponent(hostile));
    expect(decoded.ok).toBe(false);
    expect(decoded.reason).toMatch(/too large|JSON file/i);
  });

  it("caps node and edge counts before sanitizing or rendering", () => {
    const nodes = Array.from({ length: MAX_SHARE_NODES + 1 }, (_, i) => ({
      id: `n${i}`,
      position: { x: i, y: 0 },
      resourceId: "rest_service",
      label: "N",
    }));
    const tooManyNodes = decodeSceneShare(
      compressToEncodedURIComponent(JSON.stringify({ version: SCENE_CODEC_VERSION, nodes, edges: [] })),
    );
    expect(tooManyNodes.ok).toBe(false);
    expect(tooManyNodes.reason).toMatch(/nodes.*limit/i);

    const edges = Array.from({ length: MAX_SHARE_EDGES + 1 }, (_, i) => ({
      id: `e${i}`,
      source: "n1",
      target: "n2",
    }));
    const tooManyEdges = decodeSceneShare(
      compressToEncodedURIComponent(
        JSON.stringify({
          version: SCENE_CODEC_VERSION,
          nodes: [{ id: "n1", position: { x: 0, y: 0 }, resourceId: "rest_service", label: "A" }, { id: "n2", position: { x: 1, y: 0 }, resourceId: "rest_service", label: "B" }],
          edges,
        }),
      ),
    );
    expect(tooManyEdges.ok).toBe(false);
    expect(tooManyEdges.reason).toMatch(/edges.*limit/i);
  });

  it("rejects truncated/corrupt and unbounded strings safely", () => {
    expect(decodeSceneShare("").ok).toBe(false);
    expect(decodeSceneShare("   ").ok).toBe(false);
    expect(decodeSceneShare("not-lz-string!!").ok).toBe(false);
    const decoded = decodeSceneShare(
      compressToEncodedURIComponent(JSON.stringify({ version: SCENE_CODEC_VERSION, nodes: [], edges: [] })),
    );
    expect(decoded.ok).toBe(false);
    expect(decoded.reason).toMatch(/no valid nodes/i);
  });

  it("caps string-field count before JSON.parse", () => {
    const manyStrings = JSON.stringify({
      version: SCENE_CODEC_VERSION,
      nodes: [],
      edges: [],
      padding: Array.from({ length: MAX_SHARE_JSON_STRINGS + 1 }, () => "x"),
    });
    const decoded = decodeSceneShare(compressToEncodedURIComponent(manyStrings));
    expect(decoded.ok).toBe(false);
    expect(decoded.reason).toMatch(/too many string fields/i);
  });

  it("falls back to a JSON hint instead of emitting a huge URL", () => {
    const huge = sanitizePersistedCanvas({
      nodes: Array.from({ length: MAX_SHARE_NODES }, (_, i) => ({
        id: `n${i}`,
        position: { x: i * 10, y: 0 },
        data: { resourceId: "rest_service", label: "Node", comment: "x".repeat(2000) },
      })),
      edges: [],
      sceneName: "Huge",
    })!;
    const result = encodeSceneShare(huge);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/JSON file/i);
    expect(result.envelope?.nodes).toHaveLength(MAX_SHARE_NODES);
  });
});

describe("individual scene JSON files", () => {
  it("round-trips name + topology deterministically without a clock", () => {
    const original = scene("Order service v2");
    const json = buildSceneFileJson(original);
    expect(buildSceneFileJson(original)).toBe(json);
    expect(json).not.toContain("exportedAt");

    const parsed = parseSceneFileJson(json);
    expect(parsed.ok).toBe(true);
    expect(parsed.name).toBe("Order service v2");
    expect(parsed.scene?.nodes).toHaveLength(2);
    expect(parsed.scene?.edges).toHaveLength(1);
    expect(parsed.scene?.nodes[1]?.data.overrides.region).toBe("eu-west-1");
  });

  it("preflights file size and rejects hostile documents", () => {
    expect(parseSceneFileJson("x".repeat(MAX_SCENE_FILE_CHARS + 1)).ok).toBe(false);
    expect(parseSceneFileJson("{broken").ok).toBe(false);
    expect(parseSceneFileJson(JSON.stringify({ version: 99, nodes: [], edges: [] })).ok).toBe(false);
    expect(parseSceneFileJson(JSON.stringify({ version: SCENE_CODEC_VERSION, nodes: [] })).ok).toBe(false);
    expect(
      parseSceneFileJson(
        JSON.stringify({
          version: SCENE_CODEC_VERSION,
          nodes: [],
          edges: [],
          padding: Array.from({ length: MAX_SHARE_JSON_STRINGS + 1 }, () => "x"),
        }),
      ).ok,
    ).toBe(false);
  });
});

describe("share view settings and v1 compatibility", () => {
  it("round-trips non-default edge routing and semantic zoom through a link", () => {
    const original = sanitizePersistedCanvas({
      ...scene("View settings"),
      edgeStyle: "bezier",
      semanticZoomLevel: 3,
    })!;
    const encoded = encodeSceneShare(original);
    expect(encoded.ok).toBe(true);
    expect(encoded.envelope?.edgeStyle).toBe("bezier");
    expect(encoded.envelope?.semanticZoomLevel).toBe(3);

    const decoded = decodeSceneShare(encoded.encoded!);
    expect(decoded.ok).toBe(true);
    expect(decoded.edgeStyle).toBe("bezier");
    expect(decoded.semanticZoomLevel).toBe(3);
    expect(decoded.scene?.edgeStyle).toBe("bezier");
    expect(decoded.scene?.semanticZoomLevel).toBe(3);
    expect(decodeSceneShare(compressToEncodedURIComponent(JSON.stringify(encoded.envelope))).edgeStyle).toBe("bezier");
  });

  it("round-trips non-default view settings through a scene JSON file", () => {
    const original = sanitizePersistedCanvas({ ...scene("File views"), edgeStyle: "straight", semanticZoomLevel: 1 })!;
    const parsed = parseSceneFileJson(buildSceneFileJson(original));
    expect(parsed.ok).toBe(true);
    expect(parsed.edgeStyle).toBe("straight");
    expect(parsed.semanticZoomLevel).toBe(1);
  });

  it("keeps v1 links on smoothstep / level 2 and rejects invalid view values", () => {
    const legacy = compressToEncodedURIComponent(JSON.stringify({
      version: SCENE_CODEC_VERSION,
      nodes: scene().nodes,
      edges: scene().edges,
    }));
    const decoded = decodeSceneShare(legacy);
    expect(decoded.ok).toBe(true);
    expect(decoded.edgeStyle).toBe("smoothstep");
    expect(decoded.semanticZoomLevel).toBe(2);
    // Default scenes keep the original payload shape (no extra fields).
    expect(encodeSceneShare(scene()).envelope?.edgeStyle).toBeUndefined();
    expect(encodeSceneShare(scene()).envelope?.semanticZoomLevel).toBeUndefined();

    const invalid = compressToEncodedURIComponent(JSON.stringify({
      version: SCENE_CODEC_VERSION,
      nodes: scene().nodes,
      edges: scene().edges,
      edgeStyle: "curvy",
      semanticZoomLevel: 9,
    }));
    const sanitized = decodeSceneShare(invalid);
    expect(sanitized.ok).toBe(true);
    expect(sanitized.edgeStyle).toBe("smoothstep");
    expect(sanitized.semanticZoomLevel).toBe(2);
  });

  it("warns about custom primitives in v1 links with no declared ids", () => {
    const legacy = compressToEncodedURIComponent(JSON.stringify({
      version: SCENE_CODEC_VERSION,
      name: "V1 custom",
      nodes: [{ id: "n1", position: { x: 0, y: 0 }, resourceId: "v1_widget", label: "Widget" }],
      edges: [],
    }));
    const decoded = decodeSceneShare(legacy);
    expect(decoded.ok).toBe(true);
    expect(decoded.customResourceIds).toContain("v1_widget");
    expect(decoded.warnings.join(" ")).toContain("definitions are not included");
    expect(decoded.warnings.join(" ")).toContain("Author them locally");
  });

  it("derives the portability warning even when a payload under-reports custom ids", () => {
    const hostile = compressToEncodedURIComponent(JSON.stringify({
      version: SCENE_CODEC_VERSION,
      nodes: [{ id: "n1", position: { x: 0, y: 0 }, resourceId: "hidden_custom", label: "Widget" }],
      edges: [],
      customResourceIds: [],
    }));
    const decoded = decodeSceneShare(hostile);
    expect(decoded.ok).toBe(true);
    expect(decoded.customResourceIds).toEqual(["hidden_custom"]);
    expect(decoded.warnings.join(" ")).toContain("definitions are not included");
  });

  it("rejects a compressible zip bomb without expanding it", () => {
    const bomb = compressToEncodedURIComponent(JSON.stringify({
      version: SCENE_CODEC_VERSION,
      nodes: [{ id: "n1", position: { x: 0, y: 0 }, resourceId: "rest_service", comment: "z".repeat(MAX_SHARE_DECODED_CHARS * 2) }],
      edges: [],
    }));
    expect(bomb.length).toBeLessThan(MAX_SHARE_ENCODED_CHARS);
    const decoded = decodeSceneShare(bomb);
    expect(decoded.ok).toBe(false);
    expect(decoded.reason).toMatch(/too large/i);
  });
});
