#!/usr/bin/env bash
# Copy the static site to the server (container `ascii`, caddy:2, /root/ascii mounted read-only). Served live, no reload.
set -euo pipefail
cd "$(dirname "$0")/.."
node web/test.mjs
KEY="${SSH_KEY:-$HOME/.ssh/hostinger_travelmap}" HOST="${ASCII_HOST:-root@85.31.233.230}"
v=$(git rev-parse --short HEAD)
tar czf - index.html assets/engine.js examples/bust-skull.map.txt web/app.js web/convert.js web/og.png web/samples web/vendor LICENSE |
  ssh -i "$KEY" "$HOST" "mkdir -p /root/ascii && tar xzf - -C /root/ascii && cd /root/ascii && sed -i 's#assets/engine.js\"#assets/engine.js?v=$v\"#; s#web/app.js\"#web/app.js?v=$v\"#' index.html && sed -i \"s#'./convert.js'#'./convert.js?v=$v'#\" web/app.js"
echo "deployed $v"
