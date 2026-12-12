import { describe, expect, it } from "vitest";
import { parseDsl, serializeDsl, type DslEdge, type DslNode } from "../dslParser";

const nodes: DslNode[] = [
  { id: 'a"b', resourceId: "rest_service", label: 'quote " and \\ slash', position: { x: 12.5, y: -3 }, replicationFactor: 150, region: "US-East-1" },
  { id: "us east", resourceId: "postgres_db", label: "us east", position: { x: 0, y: 0 }, replicationFactor: 2, region: "us east 1" },
  { id: "uni-ü", resourceId: "redis_cache", label: "üñïçødé\nline2", position: { x: 1, y: 2 }, replicationFactor: 1, region: "eu-west-1" },
];

const edges: DslEdge[] = [
  { source: 'a"b', target: "us east" },
  { source: "us east", target: "uni-ü" },
];

describe("dslParser round-trip", () => {
  it("preserves ids, resource ids, labels, replicas, regions and positions", () => {
    const parsed = parseDsl(serializeDsl(nodes, edges));
    expect(parsed.errors).toEqual([]);
    expect(parsed.edges).toEqual(edges);
    expect(parsed.nodes).toHaveLength(nodes.length);
    const byId = new Map(parsed.nodes.map((node) => [node.id, node]));
    for (const original of nodes) {
      const round = byId.get(original.id);
      expect(round).toBeDefined();
      expect(round!.resourceId).toBe(original.resourceId);
      expect(round!.label).toBe(original.label);
      expect(round!.region).toBe(original.region);
      expect(round!.replicationFactor).toBe(original.replicationFactor);
      expect(round!.position).toEqual(original.position);
    }
  });

  it("does not clamp replicas at 100", () => {
    const parsed = parseDsl(serializeDsl([{ ...nodes[0]!, replicationFactor: 5000 }], []));
    expect(parsed.nodes[0]!.replicationFactor).toBe(5000);
  });

  it("still parses legacy statements and preserves region case", () => {
    const text = [
      'rest_service "Checkout API" @ (360, 200) x2 US-East-1',
      'postgres_db "Orders DB" @ (0, 0)',
      '"Checkout API" -> "Orders DB"',
    ].join("\n");
    const parsed = parseDsl(text);
    expect(parsed.errors).toEqual([]);
    expect(parsed.nodes.map((node) => node.region)).toEqual(["US-East-1", "us-east-1"]);
    expect(parsed.edges).toEqual([{ source: "checkout_api", target: "orders_db" }]);
  });

  it("dedupes repeated edges and rejects self-loops without throwing", () => {
    const text = [
      'node "a" "rest_service" "A" @ (0, 0) x2 "us-east-1"',
      'edge "a" -> "a"',
      'edge "a" -> "a"',
    ].join("\n");
    const parsed = parseDsl(text);
    expect(parsed.edges).toEqual([]);
    expect(parsed.errors).toHaveLength(2);
  });

  it("is total on malformed input", () => {
    const parsed = parseDsl('node "broken\nnot a statement');
    expect(parsed.nodes).toEqual([]);
    expect(parsed.errors.length).toBeGreaterThan(0);
  });
});
