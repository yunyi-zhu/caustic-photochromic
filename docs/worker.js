// Web Worker: runs the full pipeline off the main thread.
import { generateLens } from "./pipeline.js";

self.onmessage = async (ev) => {
  const { type, image, params } = ev.data;
  if (type !== "generate") return;
  try {
    const imageData = { width: image.width, height: image.height, data: new Uint8ClampedArray(image.data) };
    const result = await generateLens(imageData, params, (msg) => {
      if (msg.intensity) { self.postMessage({ type: "target", intensity: msg.intensity, resolution: msg.resolution }); return; }
      self.postMessage({ type: "progress", ...msg });
    });
    self.postMessage({ type: "done", obj: result.obj, stats: result.stats, positions: result.positions });
  } catch (e) {
    self.postMessage({ type: "error", message: String(e && e.message || e) });
  }
};
