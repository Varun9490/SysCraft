import { describe, expect, it } from "vitest";
import { lintIac } from "../iacLint";
import { compileDockerCompose, compileTerraform } from "../iacCompiler";
import type { GraphNode, GraphTopology } from "@/types/simulation";

function graphNode(id: string, resourceId: string): GraphNode {
  return {
    id,
    resourceId,
    position: { x: 0, y: 0 },
    clientRps: 0,
    replicationFactor: 2,
    baseThroughputRps: 1000,
    maxConcurrency: 500,
    cacheHitRate: 0,
    rateLimitRps: 10000,
    writeRatio: 0.2,
    vramGbPerReplica: 0,
    avgPromptTokens: 1024,
    avgOutputTokens: 256,
    baseP50Ms: 5,
    baseP95Ms: 15,
    baseP99Ms: 40,
    region: "us-east-1",
    loadBalancer: "round_robin",
  };
}

const mixedTopology: GraphTopology = {
  nodes: [
    graphNode("assets", "blob_storage"),
    graphNode("db", "postgres_db"),
    graphNode("llm", "llm_inference"),
    graphNode("svc", "rest_service"),
  ],
  edges: [],
};

describe("iacLint", () => {
  it("passes the generated Terraform after S3/RDS hardening", () => {
    const report = lintIac("terraform", compileTerraform(mixedTopology));
    const rules = report.findings.map((finding) => finding.rule);
    expect(report.findings.filter((finding) => finding.severity === "error")).toEqual([]);
    expect(report.passed).toBe(true);
    expect(rules).not.toContain("CKV_AWS_18");
    expect(rules).not.toContain("CKV_AWS_19");
    expect(rules).not.toContain("CKV_AWS_145");
  });

  it("runs Compose-level Docker rules that can actually fire", () => {
    const topology: GraphTopology = { nodes: [graphNode("svc", "rest_service")], edges: [] };
    const compose = compileDockerCompose(topology);
    const baseline = lintIac("docker", compose);
    expect(baseline.findings.map((finding) => finding.rule)).toContain("CKV_DOCKER_2");
    expect(baseline.passed).toBe(true);

    const hostile = compose
      .replace("    restart: unless-stopped", "    restart: unless-stopped\n    privileged: true\n    network_mode: host")
      .replace("    image: node:20-slim", "    image: node:latest");
    const report = lintIac("docker", hostile);
    const rules = report.findings.map((finding) => finding.rule);
    expect(rules).toContain("CKV_DOCKER_3");
    expect(rules).toContain("CKV_DOCKER_7");
    expect(rules).toContain("CKV_DOCKER_8");
    expect(report.passed).toBe(false);
  });

  it("flags a mounted Docker socket", () => {
    const report = lintIac("docker", "services:\n  evil:\n    image: alpine\n    volumes:\n      - /var/run/docker.sock:/var/run/docker.sock\n");
    expect(report.passed).toBe(false);
    expect(report.findings.map((finding) => finding.rule)).toContain("CKV_DOCKER_4");
  });

  it("returns no findings for formats without rules", () => {
    expect(lintIac("mermaid", "flowchart LR").findings).toEqual([]);
    expect(lintIac("rfc", "# RFC").passed).toBe(true);
  });
});
