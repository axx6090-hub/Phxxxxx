// Cloudflare Worker for صيدلية أيمن (balyiq.site).
// One script, deployed twice (see wrangler.store.jsonc and wrangler.admin.jsonc):
//   ROLE=store — the public store (static files) and the orders API under /api/*
//                (balyiq.site, api.balyiq.site and the store's workers.dev test address)
//   ROLE=admin — the admin panel, which opens only on /<ADMIN_PATH_KEY>; its /api/* calls go
//                to the store worker through a service binding (admin.balyiq.site and the
//                admin's workers.dev test address)
// The API code is the same ph-api/ code that runs on Vercel: a small adapter turns the
// Worker's Request into the req/res objects those handlers expect, and Vercel Blob is
// replaced by a D1 table (shims/vercel-blob.js).
// Shortest admin path key accepted. The owner chose a shorter key than the old 24-character
// minimum on 2026-12-02; the password login (8 tries per 15 min) still guards the panel.
const ADMIN_KEY_MIN = 8;
import { AsyncLocalStorage } from "node:async_hooks";
import { setDatabase } from "@vercel/blob";

const PRIVATE_HEADERS = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
};

// files the admin panel loads; the public store serves the very same files
const PUBLIC_FILE = /^\/(?:static\/|images\/|_img\/|(?:sw\.js|sw-version\.js|version\.json|staticData\.json|asset-manifest\.json|favicon\.ico|(?:admin-)?favicon-\d+\.png|(?:admin-)?icon-(?:maskable-)?\d+\.png|(?:admin-)?apple-touch-icon\.png|robots\.txt)$)/;

const notFound = () =>
  new Response("<!doctype html><meta charset=utf-8><title>404</title><p>404</p>", {
    status: 404,
    headers: { "Content-Type": "text/html; charset=utf-8", ...PRIVATE_HEADERS },
  });

const adminManifest = (key) =>
  new Response(
    JSON.stringify({
      id: `/${key}`,
      name: "الأدمن",
      short_name: "الأدمن",
      description: "لوحة إدارة صيدلية أيمن",
      lang: "ar",
      dir: "rtl",
      start_url: `/${key}`,
      scope: "/",
      display: "standalone",
      background_color: "#ffffff",
      theme_color: "#16a34a",
      icons: [
        { src: "/admin-icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
        { src: "/admin-icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
        { src: "/admin-icon-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
        { src: "/admin-icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
    }),
    { headers: { "Content-Type": "application/manifest+json; charset=utf-8", ...PRIVATE_HEADERS } },
  );

const withHeaders = (response, headers) => {
  const out = new Response(response.body, response);
  for (const [k, v] of Object.entries(headers)) out.headers.set(k, v);
  return out;
};

// ---------- the orders API (ph-api) ----------

// /api/<name> → handler; whatsapp-webhook (the cancelled order bot) is left out on purpose
const HANDLERS = {
  orders: () => import("./.api/api/orders.js"),
  admin: () => import("./.api/api/admin.js"),
  health: () => import("./.api/api/health.js"),
  ai: () => import("./.api/api/ai.js"),
  link: () => import("./.api/api/link.js"),
  repo: () => import("./.api/api/repo.js"),
  push: () => import("./.api/api/push.js"),
  settings: () => import("./.api/api/settings.js"),
  import: () => import("./import.js"),
};

const requestContext = new AsyncLocalStorage();
// orders.js hands slow work (admin notifications) to Vercel's waitUntil hook; on Cloudflare
// the same hook points at ctx.waitUntil, so the customer gets the answer straight away.
globalThis[Symbol.for("@vercel/request-context")] = { get: () => requestContext.getStore() };

let envLoaded = false;
const loadEnv = (env) => {
  if (envLoaded) return;
  for (const [k, v] of Object.entries(env)) {
    if (typeof v === "string" && process.env[k] === undefined) process.env[k] = v;
  }
  envLoaded = true;
};

// The price check reads the catalog (staticData.json). CATALOG_URL points at the
// made-up host assets.local, which this worker answers from its own static files,
// so it never has to fetch its own public address.
let assetsBinding = null;
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  try {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.hostname === "assets.local" && assetsBinding) return assetsBinding.fetch(new Request(`https://assets.local${url.pathname}`));
  } catch (e) { /* not a URL we handle */ }
  return realFetch(input, init);
};

const MAX_BODY = 12 * 1024 * 1024;

const makeReq = async (request, url) => {
  const headers = {};
  for (const [k, v] of request.headers) headers[k.toLowerCase()] = v;
  // only Cloudflare's own header says who the visitor is; drop anything the client wrote
  delete headers["x-forwarded-for"];
  headers["x-real-ip"] = request.headers.get("cf-connecting-ip") || "unknown";
  const query = {};
  for (const [k, v] of url.searchParams) {
    if (k in query) query[k] = [].concat(query[k], v);
    else query[k] = v;
  }
  let body;
  if (!["GET", "HEAD", "OPTIONS"].includes(request.method)) {
    const len = Number(request.headers.get("content-length") || 0);
    if (len > MAX_BODY) throw Object.assign(new Error("too big"), { status: 413 });
    const text = await request.text();
    if (text.length > MAX_BODY) throw Object.assign(new Error("too big"), { status: 413 });
    const type = String(headers["content-type"] || "");
    body = text;
    if (/application\/json/i.test(type) && text) {
      try { body = JSON.parse(text); } catch (e) { body = text; }
    }
  }
  return { method: request.method, url: url.pathname + url.search, headers, query, body, cookies: {} };
};

const makeRes = () => {
  const headers = new Headers();
  const res = {
    statusCode: 200,
    writableEnded: false,
    _body: null,
    setHeader(name, value) {
      if (Array.isArray(value)) {
        headers.delete(name);
        for (const v of value) headers.append(name, String(v));
      } else headers.set(name, String(value));
      return res;
    },
    getHeader: (name) => headers.get(name) ?? undefined,
    removeHeader: (name) => headers.delete(name),
    status(code) { res.statusCode = code; return res; },
    json(obj) {
      if (!headers.has("content-type")) headers.set("Content-Type", "application/json; charset=utf-8");
      return res.end(JSON.stringify(obj));
    },
    send(body) { return res.end(body); },
    end(body) {
      if (body !== undefined && body !== null) res._body = body;
      res.writableEnded = true;
      return res;
    },
  };
  res.toResponse = () => {
    const status = res.statusCode || 200;
    const noBody = status === 204 || status === 304;
    return new Response(noBody ? null : res._body, { status, headers });
  };
  return res;
};

const handleApi = async (request, url, env, ctx) => {
  const name = url.pathname.replace(/^\/api\/?/, "").replace(/\/+$/, "");
  const load = HANDLERS[name];
  if (!load) return new Response(JSON.stringify({ error: "Not found" }), { status: 404, headers: { "Content-Type": "application/json; charset=utf-8" } });
  let req;
  try {
    req = await makeReq(request, url);
  } catch (e) {
    return new Response(JSON.stringify({ error: "الطلب كبير جداً." }), { status: e.status || 400, headers: { "Content-Type": "application/json; charset=utf-8" } });
  }
  const res = makeRes();
  const handler = (await load()).default;
  await requestContext.run({ waitUntil: (p) => ctx.waitUntil(p) }, () => handler(req, res));
  return res.toResponse();
};

// ---------- the admin host ----------

const handleAdmin = async (request, url, env) => {
  const key = String(env.ADMIN_PATH_KEY || "").trim();
  if (key.length < ADMIN_KEY_MIN) return notFound(); // never open the panel without a private key
  const path = url.pathname;
  if (path === `/${key}` || path === `/${key}/`) {
    const page = await env.ASSETS.fetch(new Request(new URL("/", url), { headers: request.headers }));
    return withHeaders(page, PRIVATE_HEADERS);
  }
  if (path === `/${key}/manifest.webmanifest`) return adminManifest(key);
  if (PUBLIC_FILE.test(path)) return env.ASSETS.fetch(request);
  return notFound();
};

export default {
  async fetch(request, env, ctx) {
    loadEnv(env);
    setDatabase(env.DB);
    assetsBinding = env.ASSETS;
    const url = new URL(request.url);

    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      // the admin worker passes API calls to the store worker, which holds the database and keys
      if (env.API) return env.API.fetch(request);
      return handleApi(request, url, env, ctx);
    }

    // setup check: says only whether the private keys are set, never their values
    if (url.pathname === "/__status") {
      const keyLen = String(env.ADMIN_PATH_KEY || "").trim().length;
      const body = {
        role: env.ROLE || "store",
        adminPathKeySet: keyLen > 0,
        adminPathKeyLongEnough: keyLen >= ADMIN_KEY_MIN,
        adminPathKeyLooksLikeUrl: /^https?:|\//.test(String(env.ADMIN_PATH_KEY || "").trim()),
      };
      return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
    }

    // www.balyiq.site → balyiq.site
    if (/^www\./i.test(url.hostname)) {
      url.hostname = url.hostname.replace(/^www\./i, "");
      return Response.redirect(url.toString(), 301);
    }

    if (env.ROLE === "admin" || /^admin\./i.test(url.hostname)) return handleAdmin(request, url, env);
    // api.balyiq.site only answers /api/*
    if (/^api\./i.test(url.hostname)) return notFound();
    return env.ASSETS.fetch(request);
  },
};
