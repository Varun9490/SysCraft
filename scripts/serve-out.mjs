/**
 * Dependency-free static server for the Catch Up smoke test.
 * Serves the Next.js static export from `out/` on http://127.0.0.1:3210.
 */
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "out");
const PORT = Number(process.env.PORT ?? 3210);
const HOST = process.env.HOST ?? "127.0.0.1";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".wasm": "application/wasm",
  ".mp4": "video/mp4",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

async function isFile(path) {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

/** Decode + sanitize the request path into a safe path inside ROOT. */
function safeRelativePath(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null; // malformed percent-encoding
  }
  // Treat backslashes as separators so Windows-style traversal cannot slip through.
  const segments = decoded.replace(/\\/g, "/").split("/").filter((s) => s && s !== ".");
  if (segments.some((s) => s === ".." || s.includes("\0"))) return null;

  let relative = segments.join("/");
  if (relative === "") relative = "index.html";
  if (relative === "catchup") relative = "catchup.html";

  const full = resolve(ROOT, relative);
  if (full !== ROOT && !full.startsWith(ROOT + sep)) return null;
  return full;
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
    const base = safeRelativePath(url.pathname);
    if (!base) {
      response.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
      response.end("Bad request");
      return;
    }

    // Static export routes are either exact files, `<route>.html`, or `<dir>/index.html`.
    const candidates = [base, `${base}.html`, join(base, "index.html")];
    let file = null;
    for (const candidate of candidates) {
      if (await isFile(candidate)) {
        file = candidate;
        break;
      }
    }

    if (!file) {
      const notFound = join(ROOT, "404.html");
      const body = (await isFile(notFound))
        ? await readFile(notFound)
        : Buffer.from("Not found", "utf8");
      response.writeHead(404, {
        "content-type": MIME[".html"],
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      });
      response.end(body);
      return;
    }

    const body = await readFile(file);
    response.writeHead(200, {
      "content-type": MIME[extname(file)] ?? "application/octet-stream",
      "cache-control": url.pathname.startsWith("/_next/")
        ? "public, max-age=31536000, immutable"
        : "no-cache",
      "x-content-type-options": "nosniff",
    });
    response.end(body);
  } catch (error) {
    response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
    response.end(error instanceof Error ? error.message : "Static server error");
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Catch Up static export: http://${HOST}:${PORT} (root=${ROOT})`);
});
