# Catch Up → Workers AI proxy

Cloudflare's REST API does not set `Access-Control-Allow-Origin`, so the Catch Up web app and
Capacitor WebView cannot call `api.cloudflare.com` directly. Deploy this 50-line Worker once and
paste its URL into the app.

```bash
npm install -g wrangler
wrangler login
cd cloudflare-worker
wrangler deploy catchup-ai-proxy.js
```

Output looks like:

```
Published catchup-ai-proxy (0.12 s)
  https://catchup-ai-proxy.<your-subdomain>.workers.dev
```

Copy that URL into **Catch Up → Settings → AI engine → Cloudflare → Workers AI proxy URL**.
It is safe to leave the API token stored only in the app — the Worker forwards the
`Authorization` header, it never stores the token.

## Lock it down (recommended)

Set a shared secret so only your app can use the Worker:

```bash
wrangler secret put CATCHUP_PROXY_SECRET
# enter a long random string
```

Paste the same string into **Proxy secret** in the app. The Worker then rejects calls without the
`X-CatchUp-Key` header.

Optional secrets (if you don't want the app to send account/model):

```bash
wrangler secret put CF_ACCOUNT_ID
wrangler secret put CF_MODEL   # e.g. @cf/google/gemma-4-26b-a4b-it
```

The app still needs its own Cloudflare API token with Workers AI permission — the token is what
Cloudflare bills for neuron usage.

## Limits

- Workers AI free allocation is 10,000 neurons/day, reset at 00:00 UTC.
- This Worker only forwards POST requests; it has no caching or logging of prompt content.
- Model compatibility note: `@cf/google/gemma-4-26b-a4b-it` supports function calling and a
  128k context window, and the app uses `response_format: {type:"json_object"}` plus local Zod
  validation. If a model refuses JSON mode, switch to `@cf/openai/gpt-oss-20b`.
