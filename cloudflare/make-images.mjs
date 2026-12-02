// Makes small WebP copies of every photo under <build>/images, at the widths the store asks for:
//   images/products/x.jpg → _img/256/images/products/x.webp, _img/384/..., _img/640/..., _img/1080/...
// Runs during the Cloudflare build, so new products added from the admin get their copies on the
// next deploy. frontend/src/lib/img.js points the store at these files on Cloudflare.
import { readdir, mkdir, stat } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const BUILD = path.resolve(process.argv[2] || "../frontend/build");
const SIZES = [256, 384, 640, 1080];
const SRC = path.join(BUILD, "images");
const OUT = path.join(BUILD, "_img");

const walk = async (dir) => {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else if (/\.(jpe?g|png|webp)$/i.test(e.name)) out.push(p);
  }
  return out;
};

const files = await walk(SRC);
let made = 0;
let failed = 0;
const queue = [...files];
const worker = async () => {
  while (queue.length) {
    const file = queue.shift();
    const rel = path.relative(BUILD, file).replace(/\.(jpe?g|png|webp)$/i, ".webp");
    try {
      const input = sharp(file, { failOn: "none" }).rotate();
      for (const w of SIZES) {
        const dest = path.join(OUT, String(w), rel);
        await mkdir(path.dirname(dest), { recursive: true });
        await input.clone().resize({ width: w, withoutEnlargement: true }).webp({ quality: 75 }).toFile(dest);
        made += 1;
      }
    } catch (e) {
      failed += 1;
      console.warn("skipped", path.relative(BUILD, file), e.message);
    }
  }
};
await Promise.all(Array.from({ length: 4 }, worker));
const size = (await stat(OUT).catch(() => null)) ? "" : " (no output)";
console.log(`made ${made} WebP copies of ${files.length} photos, ${failed} skipped${size}`);
