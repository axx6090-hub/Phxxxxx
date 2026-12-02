// Orders API (ph-api): saves orders and notifies the admin.
// The admin address always talks to api.balyiq.site: same site, so its session cookie is sent.
// The Cloudflare test addresses (*.workers.dev) answer /api/* themselves, so they use their own origin.
const HOST = typeof window !== "undefined" ? window.location.hostname : "";
const onAdminHost = /^admin\.balyiq\.site$/i.test(HOST);
const onTestHost = /\.workers\.dev$/i.test(HOST);
const onTestAdmin = onTestHost && /^balyiq-admin\./i.test(HOST);
export const ORDERS_API = (onAdminHost ? "https://api.balyiq.site" : onTestHost ? window.location.origin : process.env.REACT_APP_ORDERS_API || "https://api.balyiq.site").replace(/\/+$/, "");

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// The admin site opens only on its private address (admin.balyiq.site/<key>); the login sends
// that key with the password, so the server refuses a login that didn't come through it.
export const adminPathKey = () =>
  onAdminHost || onTestAdmin ? decodeURIComponent((window.location.pathname.split("/").filter(Boolean)[0] || "")) : "";

export const apiRequest = async (path, { method = "GET", body, token, headers: extraHeaders, timeoutMs = 15000 } = {}) => {
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let res;
  try {
    res = await fetch(`${ORDERS_API}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(extraHeaders || {}),
      },
      // admin calls carry the HttpOnly session cookie; the public store sends none
      credentials: token ? "include" : "omit",
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller ? controller.signal : undefined,
      cache: "no-store",
    });
  } catch (e) {
    throw new ApiError(0, "تعذّر الاتصال بالسيرفر. تأكد من الإنترنت.");
  } finally {
    if (timer) clearTimeout(timer);
  }
  let data = null;
  try {
    data = await res.json();
  } catch (e) {
    data = null;
  }
  if (!res.ok) throw new ApiError(res.status, (data && data.error) || `خطأ من السيرفر (${res.status}).`);
  return data;
};
