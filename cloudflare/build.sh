#!/usr/bin/env bash
# Cloudflare build for صيدلية أيمن. Run from the repository root (Workers Builds does this):
#   bash cloudflare/build.sh
# 1. builds the React store (same as Vercel, plus REACT_APP_HOST=cloudflare)
# 2. makes WebP copies of the photos and adds the cache headers file
# 3. copies the orders API (ph-api) next to the worker, with the Cloudflare safeFetch
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

YARN="yarn"
command -v yarn >/dev/null 2>&1 || YARN="npx --yes yarn@1.22.22"

cd "$ROOT/frontend"
$YARN install --frozen-lockfile
cp src/staticData.json public/staticData.json
node scripts/write-version.js
CI=false PUBLIC_URL=/ REACT_APP_HOST=cloudflare $YARN build

cd "$ROOT/cloudflare"
npm install --no-audit --no-fund
node make-images.mjs "$ROOT/frontend/build"
cp _headers "$ROOT/frontend/build/_headers"

rm -rf "$ROOT/cloudflare/.api"
mkdir -p "$ROOT/cloudflare/.api"
cp -r "$ROOT/ph-api/api" "$ROOT/ph-api/lib" "$ROOT/cloudflare/.api/"
cp "$ROOT/cloudflare/shims/safeFetch.js" "$ROOT/cloudflare/.api/lib/safeFetch.js"
echo '{"type":"module"}' > "$ROOT/cloudflare/.api/package.json"
echo "cloudflare build done"
