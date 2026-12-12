/**
 * Bidirectional text-to-diagram DSL (Milestone 7).
 *
 * Grammar (one statement per line, `#` comments, blank lines ignored):
 *
 *   node := node "id" "resourceId" "Label" @ (x, y) [xREPLICAS] "region"
 *   edge := edge "source" -> "target"
 *
 * Every quoted token is a JSON string, so ids, labels and regions may contain
 * quotes, backslashes, unicode and newlines. Legacy statements without the
 * `node`/`edge` keyword are still accepted:
 *
 *   resourceId "Label" @ (x, y) [xREPLICAS] [region]
 *   source -> target
 *
 * `parseDsl` is total and tolerant: malformed lines are skipped with a
 * collected error string instead of throwing. `serializeDsl` emits canonical
 * form so parse(serialize(x)) round-trips ids, labels, replicas and regions.
 */

export interface DslNode {
  id: string;
  resourceId: string;
  label: string;
  position: { x: number; y: number };
  replicationFactor: number;
  region: string;
}

export interface DslEdge {
  source: string;
  target: string;
}

export interface DslParseResult {
  nodes: DslNode[];
  edges: DslEdge[];
  errors: string[];
}

const MAX_DSL_REPLICAS = 1_000_000_000;
const POSITION_LIMIT = 1_000_000;

const QUOTED = `("(?:[^"\\\\]|\\\\.)*")`;
const NODE_PATTERN = new RegExp(
  `^node\\s+${QUOTED}\\s+${QUOTED}\\s+${QUOTED}\\s+@\\s*\\(\\s*(-?\\d+(?:\\.\\d+)?)\\s*,\\s*(-?\\d+(?:\\.\\d+)?)\\s*\\)\\s*(?:x(\\d+))?\\s+${QUOTED}\\s*$`,
  "i",
);
const EDGE_PATTERN = new RegExp(`^edge\\s+${QUOTED}\\s*->\\s*${QUOTED}\\s*$`, "i");
const LEGACY_NODE_PATTERN =
  /^([a-z0-9_]+)\s+"([^"]*)"\s+@\s*\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)\s*(?:x(\d+))?\s*([a-z0-9-]+)?\s*$/i;
const LEGACY_EDGE_PATTERN = /^(.+?)\s*->\s*(.+?)\s*$/;

function slugifyLabel(label: string, taken: Set<string>): string {
  const base =
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 28) || "node";
  let candidate = base;
  let suffix = 2;
  while (taken.has(candidate)) {
    candidate = `${base}_${suffix}`;
    suffix += 1;
  }
  taken.add(candidate);
  return candidate;
}

function unquote(token: string): string {
  const trimmed = token.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/** Decode one JSON-quoted token; fall back to stripping the outer quotes. */
function parseQuoted(token: string): string {
  try {
    const parsed: unknown = JSON.parse(token);
    return typeof parsed === "string" ? parsed : token;
  } catch {
    return token.slice(1, -1);
  }
}

function clampNumber(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function replicasFor(value: number): number {
  return Number.isFinite(value) ? Math.max(1, Math.floor(value)) : 1;
}

function formatNumber(value: number): string {
  return Number.isFinite(value) ? String(value) : "0";
}

export function parseDsl(text: string): DslParseResult {
  const nodes: DslNode[] = [];
  const edges: DslEdge[] = [];
  const errors: string[] = [];
  const taken = new Set<string>();
  const byId = new Map<string, DslNode>();
  const byLabel = new Map<string, DslNode>();

  const resolveName = (name: string): string | null => {
    const byIdHit = byId.get(name);
    if (byIdHit) return byIdHit.id;
    const byLabelHit = byLabel.get(name);
    if (byLabelHit) return byLabelHit.id;
    return null;
  };

  const resolveEndpoint = (token: string): string | null => resolveName(unquote(token));

  const pushNode = (node: DslNode): void => {
    nodes.push(node);
    taken.add(node.id);
    if (!byId.has(node.id)) byId.set(node.id, node);
    if (!byLabel.has(node.label)) byLabel.set(node.label, node);
  };

  const pushEdge = (source: string | null, target: string | null, line: string, lineNo: number): void => {
    if (!source || !target) {
      errors.push(`line ${lineNo}: unknown endpoint in "${line}" (declare nodes before edges)`);
      return;
    }
    if (source === target) {
      errors.push(`line ${lineNo}: self-loop "${line}" ignored`);
      return;
    }
    if (edges.some((e) => e.source === source && e.target === target)) return;
    edges.push({ source, target });
  };

  const lines = text.split("\n");
  lines.forEach((rawLine, index) => {
    const lineNo = index + 1;
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) return;

    const explicitNode = NODE_PATTERN.exec(line);
    if (explicitNode) {
      const label = parseQuoted(explicitNode[3]!);
      const id = parseQuoted(explicitNode[1]!) || slugifyLabel(label, taken);
      const replicas = explicitNode[6] ? clampNumber(Number(explicitNode[6]), 1, MAX_DSL_REPLICAS, 1) : 1;
      pushNode({
        id,
        resourceId: parseQuoted(explicitNode[2]!),
        label,
        position: {
          x: clampNumber(Number(explicitNode[4]), -POSITION_LIMIT, POSITION_LIMIT, 0),
          y: clampNumber(Number(explicitNode[5]), -POSITION_LIMIT, POSITION_LIMIT, 0),
        },
        replicationFactor: Math.floor(replicas),
        region: parseQuoted(explicitNode[7]!),
      });
      return;
    }

    const legacyNode = LEGACY_NODE_PATTERN.exec(line);
    if (legacyNode) {
      const resourceId = (legacyNode[1] ?? "rest_service").toLowerCase();
      const label = legacyNode[2] ?? resourceId;
      const replicas = legacyNode[5] ? clampNumber(Number(legacyNode[5]), 1, MAX_DSL_REPLICAS, 1) : 1;
      pushNode({
        id: slugifyLabel(label, taken),
        resourceId,
        label,
        position: {
          x: clampNumber(Number(legacyNode[3]), -POSITION_LIMIT, POSITION_LIMIT, 0),
          y: clampNumber(Number(legacyNode[4]), -POSITION_LIMIT, POSITION_LIMIT, 0),
        },
        replicationFactor: Math.floor(replicas),
        region: legacyNode[6] ?? "us-east-1",
      });
      return;
    }

    const explicitEdge = EDGE_PATTERN.exec(line);
    if (explicitEdge) {
      pushEdge(resolveName(parseQuoted(explicitEdge[1]!)), resolveName(parseQuoted(explicitEdge[2]!)), line, lineNo);
      return;
    }

    const legacyEdge = LEGACY_EDGE_PATTERN.exec(line);
    if (legacyEdge) {
      pushEdge(resolveEndpoint(legacyEdge[1] ?? ""), resolveEndpoint(legacyEdge[2] ?? ""), line, lineNo);
      return;
    }

    errors.push(`line ${lineNo}: could not parse "${line}"`);
  });

  return { nodes, edges, errors };
}

export function serializeDsl(nodes: DslNode[], edges: DslEdge[]): string {
  const lines = ['# SysCraft DSL v2 — node "id" "resourceId" "Label" @ (x, y) xREPLICAS "region"'];
  const sorted = [...nodes].sort((a, b) => a.id.localeCompare(b.id) || a.label.localeCompare(b.label));
  for (const n of sorted) {
    lines.push(
      `node ${JSON.stringify(n.id)} ${JSON.stringify(n.resourceId)} ${JSON.stringify(n.label)} @ (${formatNumber(n.position.x)}, ${formatNumber(n.position.y)}) x${replicasFor(n.replicationFactor)} ${JSON.stringify(n.region)}`,
    );
  }
  if (edges.length > 0) {
    lines.push("");
    const sortedEdges = [...edges].sort((a, b) => a.source.localeCompare(b.source) || a.target.localeCompare(b.target));
    for (const e of sortedEdges) {
      lines.push(`edge ${JSON.stringify(e.source)} -> ${JSON.stringify(e.target)}`);
    }
  }
  return `${lines.join("\n")}\n`;
}
