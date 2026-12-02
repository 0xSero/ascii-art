#!/usr/bin/env bash
# Copy the static site to the server (container `ascii`, caddy:2, /root/ascii mounted read-only). Served live, no reload.
# Commit first: the short hash becomes the cache-busting ?v= on every script.
set -euo pipefail
cd "$(dirname "$0")/.."
node web/test.mjs
web/get-models.sh
KEY="${SSH_KEY:-$HOME/.ssh/hostinger_travelmap}" HOST="${ASCII_HOST:-root@85.31.233.230}"
v=$(git rev-parse --short HEAD)
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT
mkdir -p "$t/assets" "$t/examples" "$t/web/vendor"
cp index.html LICENSE "$t"; cp assets/engine.js "$t/assets"; cp examples/bust-skull.map.txt "$t/examples"
cp -r web/app.js web/convert.js web/cutout.js web/og.png web/samples "$t/web"; cp web/vendor/mp4-muxer.* "$t/web/vendor"
sed -i "s#assets/engine.js\"#assets/engine.js?v=$v\"#; s#web/app.js\"#web/app.js?v=$v\"#" "$t/index.html"
sed -i "s#'./convert.js'#'./convert.js?v=$v'#; s#'./cutout.js'#'./cutout.js?v=$v'#" "$t/web/app.js"
tar czf - -C "$t" . | ssh -i "$KEY" "$HOST" 'mkdir -p /root/ascii && tar xzf - --no-same-owner -C /root/ascii'
# the subject finder is 20 MB and rarely changes: send it only when the server's copy differs
sums=$(cd web/vendor && sha256sum ort/* u2netp.onnx | tr -d '*')
if ! echo "$sums" | ssh -i "$KEY" "$HOST" 'cd /root/ascii/web/vendor && sha256sum -c --status' 2>/dev/null; then
  echo "sending the subject finder"; tar czf - web/vendor/ort web/vendor/u2netp.onnx | ssh -i "$KEY" "$HOST" 'tar xzf - --no-same-owner -C /root/ascii'
fi
echo "deployed $v"
