/* SysCraft service worker — offline-first app shell.
 *
 * Strategy:
 *  - Immutable build assets (/_next/static/…) are cache-first: instant
 *    repeat visits and full offline operation after the first load.
 *  - Page navigations are network-first with a cache fallback, so fresh
 *    deploys are picked up immediately but previously visited pages still
 *    open with the network off.
 *  - Everything else (cross-origin requests, APIs, WebRTC signaling) is
 *    untouched — the worker never intercepts it.
 *
 * No user data flows through this cache: canvases, cards, and settings live
 * in IndexedDB/localStorage and are managed by the app itself. WebLLM model
 * caches are NOT SysCraft data: activation only prunes the namespaced app
 * shell. They are removed solely by an explicit delete-all message.
 */

const SHELL_CACHE_NAME = "syscraft-shell-v1";
const SHELL_CACHE_PREFIX = "syscraft-shell-";

// @mlc-ai/web-llm (default cache backend) writes these Cache API entries.
const WEBLLM_CACHE_NAMES = ["webllm/model", "webllm/config", "webllm/wasm", "tvmjs-cos-hash-meta"];

function isShellCache(name) {
  return name === SHELL_CACHE_NAME || name.startsWith(SHELL_CACHE_PREFIX);
}

function isWebLlmCache(name) {
  return WEBLLM_CACHE_NAMES.indexOf(name) !== -1;
}

async function deleteCaches(names) {
  const deleted = [];
  const failed = [];
  for (const name of names) {
    try {
      if (await caches.delete(name)) deleted.push(name);
      else failed.push({ name, error: "Cache API reported that nothing was deleted." });
    } catch (error) {
      failed.push({ name, error: error && error.message ? error.message : String(error) });
    }
  }
  return { deleted, failed };
}

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      let keys = [];
      try {
        keys = await caches.keys();
      } catch {
        keys = [];
      }
      // Never touch WebLLM (or any other origin cache) here.
      const staleShellCaches = keys.filter((key) => isShellCache(key) && key !== SHELL_CACHE_NAME);
      await deleteCaches(staleShellCaches);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  const type = event.data && event.data.type;
  const types = ["DELETE_SYSCRAFT_SHELL_CACHES", "DELETE_WEBLLM_CACHES", "DELETE_ALL_OWNED_CACHES"];
  if (types.indexOf(type) === -1) return;

  const task = (async () => {
    let keys = [];
    try {
      keys = await caches.keys();
    } catch (error) {
      return {
        ok: false,
        deleted: [],
        failed: [{ name: "*", error: error && error.message ? error.message : String(error) }],
      };
    }
    const shell = keys.filter(isShellCache);
    const webllm = keys.filter(isWebLlmCache);
    const targets =
      type === "DELETE_SYSCRAFT_SHELL_CACHES"
        ? shell
        : type === "DELETE_WEBLLM_CACHES"
          ? webllm
          : shell.concat(webllm);
    const result = await deleteCaches(targets);
    return { ok: result.failed.length === 0, deleted: result.deleted, failed: result.failed };
  })();

  event.waitUntil(task);
  if (event.ports && event.ports[0]) {
    task.then((result) => event.ports[0].postMessage(result));
  }
});

function isImmutableAsset(url) {
  return url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/");
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (isImmutableAsset(url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE_NAME);
        const hit = await cache.match(request);
        if (hit) return hit;
        const response = await fetch(request);
        if (response.ok) cache.put(request, response.clone());
        return response;
      })(),
    );
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          if (response.ok) {
            const cache = await caches.open(SHELL_CACHE_NAME);
            cache.put(request, response.clone());
          }
          return response;
        } catch {
          const cache = await caches.open(SHELL_CACHE_NAME);
          const hit = await cache.match(request);
          if (hit) return hit;
          const home = await cache.match("/");
          if (home) return home;
          return new Response("Offline — this page has not been visited yet.", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          });
        }
      })(),
    );
  }
});
