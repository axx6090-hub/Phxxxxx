// Cloudflare version of ph-api/lib/safeFetch.js (the build copies it over the Node one).
// Same exports and limits: only http/https on the default ports, no local or private
// addresses, at most 3 redirects, a size cap and a time limit. Workers can't reach
// private networks anyway, so the address check here works on the URL itself.
export class FetchBlocked extends Error {}

const v4 = (host) => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const p = m.slice(1).map(Number);
  return p.every((n) => n <= 255) ? p : null;
};

const BLOCKED4 = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
].map(([ip, bits]) => [v4(ip).reduce((a, b) => a * 256 + b, 0), bits]);

export const isBlockedIp = (ip) => {
  const p = v4(ip);
  if (!p) return true; // IPv6 literals and anything unclear are refused
  const n = p.reduce((a, b) => a * 256 + b, 0);
  return BLOCKED4.some(([base, bits]) => Math.floor(n / 2 ** (32 - bits)) === Math.floor(base / 2 ** (32 - bits)));
};

export const checkUrl = (raw) => {
  let u;
  try {
    u = new URL(String(raw || "").trim());
  } catch (e) {
    throw new FetchBlocked("bad url");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new FetchBlocked("bad protocol");
  if (u.username || u.password) throw new FetchBlocked("credentials in url");
  if (u.port && u.port !== "80" && u.port !== "443") throw new FetchBlocked("bad port");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) throw new FetchBlocked("local host");
  if ((v4(host) || host.includes(":")) && isBlockedIp(host)) throw new FetchBlocked("blocked address");
  return u;
};

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

const readCapped = async (res, maxBytes) => {
  const len = Number(res.headers.get("content-length") || 0);
  if (len > maxBytes) throw new FetchBlocked("too big");
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      reader.cancel().catch(() => {});
      throw new FetchBlocked("too big");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c)));
};

/** GET a public URL. Returns { status, contentType, body: Buffer, finalUrl }. */
export const safeFetch = async (rawUrl, { accept = "*/*", maxBytes = 3_000_000, timeoutMs = 12000 } = {}) => {
  const deadline = Date.now() + timeoutMs;
  let u = checkUrl(rawUrl);
  for (let hop = 0; hop <= 3; hop++) {
    const left = deadline - Date.now();
    if (left <= 0) throw new Error("timeout");
    const res = await fetch(u.href, {
      method: "GET",
      redirect: "manual",
      headers: { "user-agent": UA, accept, "accept-language": "ar,en;q=0.8" },
      signal: AbortSignal.timeout(Math.max(1000, left)),
    });
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      res.body?.cancel().catch(() => {});
      u = checkUrl(new URL(location, u).href);
      continue;
    }
    const body = await readCapped(res, maxBytes);
    return { status: res.status, contentType: String(res.headers.get("content-type") || "").toLowerCase(), body, finalUrl: u.href };
  }
  throw new FetchBlocked("too many redirects");
};
