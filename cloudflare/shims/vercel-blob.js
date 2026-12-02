// Stands in for @vercel/blob on Cloudflare: the same put/get/list/del calls that
// ph-api/lib/store.js makes, kept in a D1 (SQLite) table instead of Vercel Blob.
// The worker hands over its D1 binding with setDatabase() before any request is handled.
let db = null;
let ready = null;

export const setDatabase = (binding) => {
  if (binding !== db) {
    db = binding;
    ready = null;
  }
};

const SCHEMA = `CREATE TABLE IF NOT EXISTS blobs (
  pathname TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  content_type TEXT,
  uploaded_at INTEGER NOT NULL
)`;

const database = async () => {
  if (!db) throw new Error("D1 database binding (DB) is missing");
  if (!ready) ready = db.prepare(SCHEMA).run().catch((e) => { ready = null; throw e; });
  await ready;
  return db;
};

const asText = async (body) => {
  if (typeof body === "string") return body;
  if (body == null) return "";
  return new Response(body).text();
};

export class BlobAlreadyExistsError extends Error {}

/** put(pathname, body, { allowOverwrite, contentType }) */
export const put = async (pathname, body, options = {}) => {
  const d = await database();
  const text = await asText(body);
  const now = Date.now();
  const type = options.contentType || "application/octet-stream";
  if (options.allowOverwrite === false) {
    const r = await d
      .prepare("INSERT INTO blobs (pathname, body, content_type, uploaded_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(pathname) DO NOTHING")
      .bind(pathname, text, type, now)
      .run();
    if (!r.meta || !r.meta.changes) throw new BlobAlreadyExistsError("This blob already exists");
  } else {
    await d
      .prepare("INSERT INTO blobs (pathname, body, content_type, uploaded_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(pathname) DO UPDATE SET body = excluded.body, content_type = excluded.content_type, uploaded_at = excluded.uploaded_at")
      .bind(pathname, text, type, now)
      .run();
  }
  return { pathname, url: `d1://${pathname}`, contentType: type };
};

/** get(pathname) → { statusCode: 200, stream } or null when missing */
export const get = async (pathname) => {
  const d = await database();
  const row = await d.prepare("SELECT body, content_type FROM blobs WHERE pathname = ?1").bind(String(pathname)).first();
  if (!row) return null;
  return { statusCode: 200, stream: new Response(row.body).body, contentType: row.content_type };
};

// the first string that sorts after every string starting with prefix
const prefixEnd = (prefix) => {
  if (!prefix) return null;
  const last = prefix.charCodeAt(prefix.length - 1);
  return prefix.slice(0, -1) + String.fromCharCode(last + 1);
};

/** list({ prefix, limit, cursor }) → { blobs: [{ pathname, uploadedAt }], hasMore, cursor } in ascending order */
export const list = async ({ prefix = "", limit = 1000, cursor } = {}) => {
  const d = await database();
  const n = Math.max(1, Math.min(1000, Number(limit) || 1000));
  const lower = cursor && cursor > prefix ? cursor : prefix;
  const strict = !!(cursor && cursor > prefix);
  const end = prefixEnd(prefix);
  const sql = `SELECT pathname, uploaded_at FROM blobs WHERE pathname ${strict ? ">" : ">="} ?1${end ? " AND pathname < ?2" : ""} ORDER BY pathname LIMIT ${n + 1}`;
  const stmt = end ? d.prepare(sql).bind(lower, end) : d.prepare(sql).bind(lower);
  const { results = [] } = await stmt.all();
  const page = results.slice(0, n);
  const hasMore = results.length > n;
  return {
    blobs: page.map((r) => ({ pathname: r.pathname, uploadedAt: new Date(r.uploaded_at) })),
    hasMore,
    cursor: hasMore ? page[page.length - 1].pathname : undefined,
  };
};

/** del(pathname | pathname[]) */
export const del = async (pathnames) => {
  const d = await database();
  const all = (Array.isArray(pathnames) ? pathnames : [pathnames]).map(String);
  for (let i = 0; i < all.length; i += 50) {
    const chunk = all.slice(i, i + 50);
    await d.prepare(`DELETE FROM blobs WHERE pathname IN (${chunk.map((_, j) => `?${j + 1}`).join(",")})`).bind(...chunk).run();
  }
};
