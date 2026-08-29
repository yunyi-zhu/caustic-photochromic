import { prepareIntensity } from "./image.js";

const $ = (id) => document.getElementById(id);
const els = { file: $("file"), drop: $("drop"), dropText: $("dropText"), src: $("srcCanvas"), target: $("targetCanvas"), run: $("run"),
  status: $("status"), progress: $("progress"), log: $("log"), relief: $("reliefCanvas"), stats: $("stats"), download: $("download"), simHint: $("simHint") };
const paramIds = ["lensSize", "focalLength", "thickness", "meshRes", "sites", "resolution", "levels", "stallIters"];

let imageData = null, worker = null, resultObj = null, resultName = "lens";

function readParams() {
  const p = {}; for (const id of paramIds) p[id] = Number($(id).value); p.invert = $("invert").checked; return p;
}
function log(line) { els.log.textContent += line + "\n"; els.log.scrollTop = els.log.scrollHeight; }
function drawIntensity(canvas, intensity, n) {
  canvas.width = n; canvas.height = n;
  const ctx = canvas.getContext("2d"), img = ctx.createImageData(n, n);
  for (let i = 0; i < n * n; i++) { const v = Math.round(Math.min(1, Math.max(0, intensity[i])) * 255); img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
  ctx.putImageData(img, 0, 0);
}
function updateTargetPreview() {
  if (!imageData) return;
  const n = 256, inten = prepareIntensity(imageData, n, { invert: $("invert").checked });
  drawIntensity(els.target, inten, n);
  const bright = inten.reduce((a, b) => a + b, 0) / inten.length;
  els.status.textContent = `bright fraction ${(bright * 100).toFixed(0)}%` + (bright > 0.5 ? " — consider Invert so the thin features carry the light" : "");
}
async function loadFile(file) {
  if (!file || !file.type.startsWith("image/")) return;
  const bmp = await createImageBitmap(file);
  const s = Math.min(bmp.width, bmp.height), c = document.createElement("canvas"); c.width = s; c.height = s;
  const ctx = c.getContext("2d"); ctx.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, s, s);
  imageData = ctx.getImageData(0, 0, s, s);
  els.src.width = els.src.height = 256; els.src.getContext("2d").drawImage(c, 0, 0, 256, 256);
  resultName = file.name.replace(/\.[^.]+$/, "");
  els.dropText.textContent = `${file.name} (${bmp.width}×${bmp.height})`;
  els.run.disabled = false;
  updateTargetPreview();
}
els.file.addEventListener("change", () => loadFile(els.file.files[0]));
els.drop.addEventListener("dragover", (e) => { e.preventDefault(); els.drop.classList.add("over"); });
els.drop.addEventListener("dragleave", () => els.drop.classList.remove("over"));
els.drop.addEventListener("drop", (e) => { e.preventDefault(); els.drop.classList.remove("over"); loadFile(e.dataTransfer.files[0]); });
$("invert").addEventListener("change", updateTargetPreview);

function renderStats(stats, p) {
  const h = stats.dimsMm[2], punched = stats.minMaterial <= 0.05, folded = stats.foldedTriangles > 0;
  const badge = (!punched && !folded) ? '<span class="badge ok">printable: watertight, no self-intersection</span>'
    : `<span class="badge warn">${punched ? "relief punches through the flat face — increase base thickness" : "folded triangles — check the mesh"}</span>`;
  const rows = [["Footprint", `${stats.dimsMm[0].toFixed(2)} × ${stats.dimsMm[1].toFixed(2)} mm`], ["Total height", `${h.toFixed(2)} mm`],
    ["Relief depth", `${stats.reliefDepth.toFixed(3)} mm`], ["Thinnest material", `${stats.minMaterial.toFixed(3)} mm`],
    ["Triangles", `${stats.faces.toLocaleString()} (${stats.vertices.toLocaleString()} vertices)`], ["Folded relief triangles", `${stats.foldedTriangles} / ${stats.reliefTriangles}`]];
  els.stats.innerHTML = rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("") + `<tr><td colspan="2" style="padding-top:10px">${badge}</td></tr>`;
  const dist = Math.round(((p.focalLength + p.thickness - h / 2) / p.lensSize) / 0.02) * 0.02;
  els.simHint.innerHTML = `In the simulator: <em>Import</em> the OBJ, then set <em>distance</em> to <code>${dist.toFixed(2)}</code> (it measures from the lens centre in units of the lens width) and IOR to your resin (≈1.49 for clear acrylic-like resin).`;
}
function renderRelief(positions, stats, meshRes) {
  const n = meshRes, img = new Float32Array(n * n).fill(NaN);
  const [W, H] = stats.dimsMm;
  for (const [x, y, z] of positions) {
    if (Math.abs(z - stats.flatFaceZ) < 1e-4) continue;                       // skip the flat entry face
    const i = Math.round(x / W * (n - 1)), j = Math.round(y / H * (n - 1));
    if (i >= 0 && i < n && j >= 0 && j < n) img[(n - 1 - j) * n + i] = z;   // y up on screen
  }
  let lo = Infinity, hi = -Infinity; for (const v of img) if (!Number.isNaN(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const out = new Float64Array(n * n); for (let k = 0; k < n * n; k++) out[k] = Number.isNaN(img[k]) ? 0 : (img[k] - lo) / ((hi - lo) || 1);
  drawIntensity(els.relief, out, n);
}

els.run.addEventListener("click", () => {
  if (!imageData) return;
  const p = readParams();
  els.run.disabled = true; els.download.disabled = true; els.log.textContent = ""; els.progress.value = 0; resultObj = null;
  els.status.textContent = "starting…";
  log(`lens ${p.lensSize} mm, focal ${p.focalLength} mm, base ${p.thickness} mm, mesh ${p.meshRes}², ${p.sites} OT sites, image ${p.resolution}², levels ${p.levels}${p.invert ? ", inverted" : ""}`);
  const t0 = performance.now();
  worker?.terminate();
  worker = new Worker("./worker.js", { type: "module" });
  worker.onmessage = (ev) => {
    const m = ev.data;
    if (m.type === "target") { drawIntensity(els.target, m.intensity, m.resolution); return; }
    if (m.type === "progress") { if (m.progress != null) els.progress.value = m.progress; if (m.line) log(`[${m.stage}] ${m.line}`); els.status.textContent = `${m.stage}… ${((performance.now() - t0) / 1000).toFixed(0)} s`; return; }
    if (m.type === "error") { log("ERROR: " + m.message); els.status.textContent = "failed"; els.run.disabled = false; return; }
    if (m.type === "done") {
      resultObj = m.obj; renderStats(m.stats, p); renderRelief(m.positions, m.stats, p.meshRes);
      els.progress.value = 1; els.download.disabled = false; els.run.disabled = false;
      els.status.textContent = `done in ${((performance.now() - t0) / 1000).toFixed(0)} s`;
      log(`done: ${m.stats.dimsMm.map(v => v.toFixed(2)).join(" × ")} mm, relief ${m.stats.reliefDepth.toFixed(3)} mm, thinnest material ${m.stats.minMaterial.toFixed(3)} mm`);
    }
  };
  worker.onerror = (e) => { log("worker error: " + e.message); els.status.textContent = "failed"; els.run.disabled = false; };
  worker.postMessage({ type: "generate", image: { width: imageData.width, height: imageData.height, data: imageData.data.buffer.slice(0) }, params: p });
});

els.download.addEventListener("click", () => {
  if (!resultObj) return;
  const p = readParams();
  const name = `${resultName}${p.invert ? "_inv" : ""}_s${p.lensSize}mm_f${p.focalLength}mm_t${p.thickness}mm_sun_ot${p.sites}_mesh${p.meshRes}_img${p.resolution}.obj`;
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([resultObj], { type: "text/plain" })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});
