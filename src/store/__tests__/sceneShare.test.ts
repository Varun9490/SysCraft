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
