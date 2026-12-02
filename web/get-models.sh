#!/usr/bin/env bash
# Fetch the subject finder into web/vendor (20 MB, so not in git): onnxruntime-web (MIT) and the small U²-Net (u2netp, Apache-2.0).
# Versions are pinned and checksummed. Without these files everything else works and photos are used whole.
set -euo pipefail
cd "$(dirname "$0")/vendor" && mkdir -p ort
get() {
  if [ -f "$2" ] && echo "$3  $2" | sha256sum -c --status; then return; fi
  echo "fetching $2"; curl -fsSL -o "$2.part" "$1"; echo "$3  $2.part" | sha256sum -c --quiet; mv "$2.part" "$2"
}
O=https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist
get $O/ort.wasm.min.mjs ort/ort.wasm.min.mjs c21d9c326d453a4a61398270c804d5979e118540597cb0c07f7b3d64e6098234
get $O/ort-wasm-simd-threaded.mjs ort/ort-wasm-simd-threaded.mjs 30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3
get $O/ort-wasm-simd-threaded.wasm ort/ort-wasm-simd-threaded.wasm 4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d
get https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx u2netp.onnx 309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8
