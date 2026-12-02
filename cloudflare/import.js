// POST /api/import — admin only. Copies orders saved on the old server (Vercel) into this one,
// once, when the store moves to Cloudflare. Body: { orders: [...], settings?: {...} }.
// An order that is already here is left as it is, so running it twice changes nothing.
import { route, readBody, HttpError } from "./.api/lib/http.js";
import { requireAdmin } from "./.api/lib/auth.js";
import { readJson, writeJson, ORDER_KEY_RE } from "./.api/lib/store.js";
import { put } from "@vercel/blob";

const MAX_NO = 9999999999;
const numberKey = (n) => `order-numbers/${String(MAX_NO - n).padStart(10, "0")}.json`;
const SETTINGS_PATH = "admin/settings.json";

export default route({
  POST: async (req) => {
    await requireAdmin(req);
    const { orders, settings } = readBody(req);
    if (!Array.isArray(orders) || orders.length > 5000) throw new HttpError(400, "قائمة الطلبات غير صالحة.");
    let added = 0;
    let skipped = 0;
    let numbers = 0;
    for (const order of orders) {
      if (!order || typeof order !== "object" || !ORDER_KEY_RE.test(String(order.key)) || !order.id || !order.createdAt) {
        skipped += 1;
        continue;
      }
      const existing = await readJson(order.key);
      if (existing) skipped += 1;
      else {
        await writeJson(order.key, order);
        added += 1;
      }
      if (/^\d+$/.test(String(order.id))) {
        const n = Number(order.id);
        try {
          await put(numberKey(n), JSON.stringify({ key: order.key, createdAt: order.createdAt }), { allowOverwrite: false, contentType: "application/json" });
          numbers += 1;
        } catch (e) { /* number already recorded */ }
      }
    }
    let settingsCopied = false;
    if (settings && typeof settings === "object" && !Array.isArray(settings) && !(await readJson(SETTINGS_PATH))) {
      await writeJson(SETTINGS_PATH, settings);
      settingsCopied = true;
    }
    return { ok: true, added, skipped, numbers, settingsCopied };
  },
});
