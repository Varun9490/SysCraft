/**
 * Minimal CORS proxy for Catch Up -> Cloudflare Workers AI.
 *
 * Cloudflare's REST API (api.cloudflare.com) does not send
 * Access-Control-Allow-Origin, so a browser or Capacitor WebView cannot call it
 * directly. This Worker forwards the request and adds CORS headers.
 *
 * Deploy with:  npx wrangler deploy catchup-ai-proxy.js
 * Then paste the workers.dev URL into Catch Up -> Settings -> AI engine ->
 * Cloudflare -> "Workers AI proxy URL".
 */

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, X-CatchUp-Key",
  "Access-Control-Max-Age": "86400",
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS });
    }
    if (request.method !== "POST") {
      return json({ success: false, errors: [{ message: "POST only" }] }, 405);
    }

    // Optional shared secret keeps a public workers.dev URL from being abused.
    if (env.CATCHUP_PROXY_SECRET) {
      if (request.headers.get("X-CatchUp-Key") !== env.CATCHUP_PROXY_SECRET) {
        return json({ success: false, errors: [{ message: "Invalid proxy secret" }] }, 401);
      }
    }

    const url = new URL(request.url);
    // A configured secret always wins, so the public URL cannot be used to
    // spend neurons on a different account.
    const accountId = env.CF_ACCOUNT_ID || url.searchParams.get("accountId");
    const model =
      env.CF_MODEL ||
      url.searchParams.get("model") ||
      "@cf/openai/gpt-oss-20b";

    if (!accountId) {
      return json({ success: false, errors: [{ message: "Missing accountId" }] }, 400);
    }
    const authorization = request.headers.get("Authorization");
    if (!authorization) {
      return json({ success: false, errors: [{ message: "Missing Authorization" }] }, 401);
    }

    const target =
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}` +
      `/ai/run/${encodeURIComponent(model)}`;

    try {
      const upstream = await fetch(target, {
        method: "POST",
        headers: {
          Authorization: authorization,
          "Content-Type": "application/json",
        },
        body: await request.text(),
      });
      const text = await upstream.text();
      return new Response(text, {
        status: upstream.status,
        headers: { ...CORS, "Content-Type": "application/json" },
      });
    } catch (error) {
      return json(
        {
          success: false,
          errors: [{ message: error instanceof Error ? error.message : String(error) }],
        },
        502,
      );
    }
  },
};
