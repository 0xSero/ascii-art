// Subject finder: the small U²-Net (u2netp, Apache-2.0, 4.6 MB) on onnxruntime-web (MIT). Loaded on demand from this site
// and run in the page, so photos are never uploaded. The files come from web/get-models.sh, not from git.
const at = (p) => new URL(`./vendor/${p}`, import.meta.url).href;
let ready;
async function load() {
  const ort = await import(at('ort/ort.wasm.min.mjs'));
  Object.assign(ort.env.wasm, { wasmPaths: at('ort/'), numThreads: self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1, proxy: true }); ort.env.logLevel = 'error';
  return { ort, net: await ort.InferenceSession.create(at('u2netp.onnx'), { executionProviders: ['wasm'] }) };
}
// -> { mask: 320x320 canvas whose alpha is the subject, share: how much of the frame it covers }
export async function subjectMask(img) {
  const { ort, net } = await (ready ||= load().catch((e) => { ready = null; throw e; }));
  const N = 320, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, N, N);
  const d = g.getImageData(0, 0, N, N), px = d.data, x = new Float32Array(3 * N * N), mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
  let top = 1; for (let i = 0; i < px.length; i++) if (i % 4 < 3 && px[i] > top) top = px[i];
  for (let i = 0; i < N * N; i++) for (let k = 0; k < 3; k++) x[k * N * N + i] = (px[i * 4 + k] / top - mean[k]) / std[k];
  const out = (await net.run({ [net.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, N, N]) }))[net.outputNames[0]].data;
  let lo = Infinity, hi = -Infinity, sum = 0; for (let i = 0; i < N * N; i++) { if (out[i] < lo) lo = out[i]; if (out[i] > hi) hi = out[i]; }
  for (let i = 0; i < N * N; i++) { const v = Math.min(1, Math.max(0, ((out[i] - lo) / (hi - lo || 1) - 0.2) / 0.5)), a = v * v * (3 - 2 * v); sum += a; px[i * 4 + 3] = Math.round(255 * a); }
  g.putImageData(d, 0, 0);
  return { mask: c, share: sum / (N * N) };
}
