// Image preparation helpers shared by the page (preview) and the worker (pipeline).

// ---------- image preparation -------------------------------------------------
/** ImageData -> square intensity Float64Array (row-major, [0,1]); centre-crops to a square. */
export function prepareIntensity(imageData, resolution, { invert = false } = {}) {
  const { width: w, height: h, data } = imageData;
  const s = Math.min(w, h), x0 = (w - s) >> 1, y0 = (h - s) >> 1;
  // box-filter downsample from the centre square to resolution x resolution
  const out = new Float64Array(resolution * resolution);
  const cnt = new Float64Array(resolution * resolution);
  for (let y = 0; y < s; y++) {
    const ry = Math.min(resolution - 1, Math.floor(y * resolution / s));
    for (let x = 0; x < s; x++) {
      const rx = Math.min(resolution - 1, Math.floor(x * resolution / s));
      const i = ((y0 + y) * w + (x0 + x)) * 4;
      const a = data[i + 3] / 255;                       // composite on white
      const r = data[i] * a + 255 * (1 - a), g = data[i + 1] * a + 255 * (1 - a), b = data[i + 2] * a + 255 * (1 - a);
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;   // PIL "L" weights
      out[ry * resolution + rx] += lum; cnt[ry * resolution + rx] += 1;
    }
  }
  for (let i = 0; i < out.length; i++) { out[i] = cnt[i] ? out[i] / cnt[i] : 0; if (invert) out[i] = 1 - out[i]; }
  return out;
}

/** Binary P5 PGM of intensity^T (the pipeline pre-transposes to compensate the mesh convention). */
export function pgmTransposed(intensity, n) {
  const header = new TextEncoder().encode(`P5\n${n} ${n}\n255\n`);
  const buf = new Uint8Array(header.length + n * n);
  buf.set(header, 0);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++)
    buf[header.length + i * n + j] = Math.round(Math.min(1, Math.max(0, intensity[j * n + i])) * 255);
  return buf;
}
export function pgmUniform(n) {
  const header = new TextEncoder().encode(`P5\n${n} ${n}\n255\n`);
  const buf = new Uint8Array(header.length + n * n); buf.set(header, 0); buf.fill(255, header.length);
  return buf;
}

