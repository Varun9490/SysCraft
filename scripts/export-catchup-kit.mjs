#!/usr/bin/env node
/**
 * Copy the complete Catch Up feature source into another Next.js repository.
 *
 *   node scripts/export-catchup-kit.mjs ../my-other-app
 *
 * With no argument, the files are exported to integration/catchup-source/.
 * Paths from integration/manifest.json are preserved relative to the target.
 */
import fs from "node:fs";
import path from "node:path";

const sourceRoot = process.cwd();
const manifestPath = path.join(sourceRoot, "integration", "manifest.json");

if (!fs.existsSync(manifestPath)) {
  console.error("integration/manifest.json not found — run this from the repository root.");
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const targetRoot = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(sourceRoot, "integration", "catchup-source");

let copied = 0;
const missing = [];

for (const relative of manifest.files) {
  const from = path.join(sourceRoot, relative);
  const to = path.join(targetRoot, relative);
  if (!fs.existsSync(from)) {
    missing.push(relative);
    continue;
  }
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  copied += 1;
}

console.log(`Copied ${copied}/${manifest.files.length} Catch Up files to ${targetRoot}`);
if (missing.length) {
  console.warn("Missing source files:");
  missing.forEach((file) => console.warn(`  - ${file}`));
  // A partial kit is worse than no kit: never let a caller treat it as success.
  process.exitCode = 1;
}
console.log("Next: follow integration/INSTALL.md in the source repository.");
