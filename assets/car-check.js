/* الفكر الصاعد — spots selfies taken inside a car («بصمة من داخل السيارة»).
 *
 * Runs in the admin's own browser: every selfie the server has not checked yet is looked at here and
 * only the answer (car / not car) is saved. No photo is sent to any outside service.
 *   assets/vendor/mediapipe  — MobileNet V3 turns a photo into 1280 numbers
 *   assets/car-model.json    — weights that turn those numbers into a car score
 * The ~25 MB of files are downloaded only when there are new photos, then kept in the browser's cache.
 */
(function () {
  const BASE = new URL('.', document.currentScript.src);
  const V = 'vendor/mediapipe/';
  const url = (p) => new URL(p, BASE).href;
  let ready = null, running = null;

  function load() {
    if (!ready) {
      ready = (async () => {
        const [{ ImageEmbedder }, head] = await Promise.all([import(url(V + 'vision_bundle.mjs')), fetch(url('car-model.json')).then((r) => { if (!r.ok) throw new Error('car-model'); return r.json(); })]);
        const embedder = await ImageEmbedder.createFromOptions(
          { wasmLoaderPath: url(V + 'vision_wasm_internal.js'), wasmBinaryPath: url(V + 'vision_wasm_internal.wasm') },
          { baseOptions: { modelAssetPath: url(V + 'mobilenet_v3_large.tflite'), delegate: 'CPU' }, runningMode: 'IMAGE', l2Normalize: true, quantize: false });
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = 224;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.imageSmoothingQuality = 'high';
        return { embedder, head, canvas, ctx };
      })();
      ready.catch(() => { ready = null; });
    }
    return ready;
  }
  // Probability (0–1) that a photo was taken inside a car.
  async function score(blob) {
    const m = await load();
    const img = await createImageBitmap(blob);
    m.ctx.drawImage(img, 0, 0, 224, 224);
    if (img.close) img.close();
    const e = m.embedder.embed(m.canvas).embeddings[0].floatEmbedding;
    let z = m.head.b;
    for (let i = 0; i < e.length; i++) z += e[i] * m.head.w[i];
    return 1 / (1 + Math.exp(-z));
  }
  // Checks every waiting photo, newest first. onBatch(foundCars) runs after each saved batch.
  function run(call, onBatch) {
    if (running) return running;
    running = (async () => {
      const skip = new Set(); // photos that could not be opened; tried again on the next visit
      for (let round = 0; round < 60; round++) {
        const { items } = await call('alfikr_admin_car_pending', { p_limit: 40 + skip.size });
        const todo = items.filter((p) => !skip.has(p.id));
        if (!todo.length) return;
        const { head } = await load();
        const out = [];
        for (const p of todo) {
          try {
            const r = await fetch(p.photo_url);
            if (!r.ok) throw new Error('photo ' + r.status);
            out.push({ id: p.id, car: (await score(await r.blob())) >= head.threshold });
          } catch (e) { skip.add(p.id); }
          await new Promise((ok) => setTimeout(ok, 0)); // keep the page responsive
        }
        if (out.length) {
          await call('alfikr_admin_car_save', { p_items: out });
          if (onBatch) onBatch(out.filter((x) => x.car).length);
        }
        if (skip.size > 60) return;
      }
    })().finally(() => { running = null; });
    return running;
  }
  window.FikrCar = { run, score };
})();
