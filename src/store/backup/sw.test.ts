import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { isSysCraftShellCache, isWebLlmCache } from "./registry";

const SOURCE = readFileSync(new URL("../../../public/sw.js", import.meta.url), "utf8");

interface WorkerEvent {
  data?: { type?: string };
  ports?: Array<{ postMessage: (value: MessageResult) => void }>;
  waitUntil?: (task: Promise<unknown>) => void;
}

interface Sandbox {
  handlers: Map<string, (event: WorkerEvent) => void>;
  self: Record<string, unknown>;
  caches: {
    keys: () => Promise<string[]>;
    delete: (name: string) => Promise<boolean>;
  };
  deleted: string[];
}

function loadWorker(options: { failOn?: string } = {}): Sandbox {
  const store = new Map<string, number>([
    ["syscraft-shell-v1", 1],
    ["syscraft-shell-old", 1],
    ["webllm/model", 1],
    ["webllm/config", 1],
    ["webllm/wasm", 1],
    ["tvmjs-cos-hash-meta", 1],
  ]);
  const handlers = new Map<string, (event: WorkerEvent) => void>();
  const deleted: string[] = [];
  const caches = {
    keys: vi.fn(async () => [...store.keys()]),
    delete: vi.fn(async (name: string) => {
      if (name === options.failOn) throw new Error("cache locked");
      deleted.push(name);
      return store.delete(name);
    }),
  };
  const self = {
    addEventListener: vi.fn((type: string, handler: (event: WorkerEvent) => void) => handlers.set(type, handler)),
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn(async () => undefined) },
    location: { origin: "https://syscraft.test" },
  };
  new Function("self", "caches", SOURCE)(self, caches);
  return { handlers, self, caches, deleted };
}

async function flushPromises(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

interface MessageResult {
  ok: boolean;
  deleted: string[];
  failed: Array<{ name: string; error: string }>;
}

describe("service worker cache ownership", () => {
  it("deletes only stale namespaced shell caches on activation", async () => {
    const worker = loadWorker();
    let pending: Promise<unknown> | null = null;
    const event = { waitUntil: (task: Promise<unknown>) => { pending = task; } };

    worker.handlers.get("activate")?.(event);
    await pending;

    expect(worker.deleted).toEqual(["syscraft-shell-old"]);
    expect(worker.caches.keys()).toBeDefined();
    // WebLLM caches survive a service-worker update by design.
    for (const name of ["webllm/model", "webllm/config", "webllm/wasm", "tvmjs-cos-hash-meta"]) {
      expect(await worker.caches.keys()).toContain(name);
    }
  });

  it("deletes WebLLM caches only when explicitly asked and reports failures", async () => {
    const worker = loadWorker({ failOn: "webllm/wasm" });
    const captured: { value?: MessageResult } = {};
    let pending: Promise<unknown> | null = null;
    const event = {
      data: { type: "DELETE_WEBLLM_CACHES" },
      ports: [{ postMessage: (value: MessageResult) => { captured.value = value; } }],
      waitUntil: (task: Promise<unknown>) => { pending = task; },
    };

    worker.handlers.get("message")?.(event);
    await pending;
    await flushPromises();

    expect(captured.value?.ok).toBe(false);
    expect(captured.value?.deleted).toEqual(["webllm/model", "webllm/config", "tvmjs-cos-hash-meta"]);
    expect(captured.value?.failed).toEqual([{ name: "webllm/wasm", error: "cache locked" }]);
    expect(worker.deleted).not.toContain("syscraft-shell-v1");
  });

  it("delete-all message includes both shell and WebLLM caches", async () => {
    const worker = loadWorker();
    const captured: { value?: MessageResult } = {};
    let pending: Promise<unknown> | null = null;
    worker.handlers.get("message")?.({
      data: { type: "DELETE_ALL_OWNED_CACHES" },
      ports: [{ postMessage: (value: MessageResult) => { captured.value = value; } }],
      waitUntil: (task: Promise<unknown>) => { pending = task; },
    });
    await pending;
    await flushPromises();

    expect(captured.value?.ok).toBe(true);
    expect(captured.value?.deleted.sort()).toEqual([
      "syscraft-shell-v1",
      "syscraft-shell-old",
      ...["webllm/model", "webllm/config", "webllm/wasm", "tvmjs-cos-hash-meta"],
    ].sort());
  });

  it("ignores unrelated messages", () => {
    const worker = loadWorker();
    const waitUntil = vi.fn();
    worker.handlers.get("message")?.({ data: { type: "DELETE_EVERYTHING" }, ports: [], waitUntil });
    expect(waitUntil).not.toHaveBeenCalled();
    expect(worker.deleted).toEqual([]);
  });

  it("keeps the registry predicates and worker implementation in agreement", () => {
    for (const name of ["syscraft-shell-v1", "syscraft-shell-old"]) expect(isSysCraftShellCache(name)).toBe(true);
    for (const name of ["webllm/model", "webllm/config", "webllm/wasm", "tvmjs-cos-hash-meta"]) {
      expect(isWebLlmCache(name)).toBe(true);
      expect(isSysCraftShellCache(name)).toBe(false);
    }
    expect(SOURCE).toContain('key !== SHELL_CACHE_NAME');
  });
});
