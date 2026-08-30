// Caustic lens pipeline glue (browser port of caustic_lens_generator.py `generate`).
// Runs the Schwartzburg et al. 2014 pipeline entirely client-side:
//   1. optimal transport (caustic_ot ot)            2. lens template mesh (JS)
//   3. light-origin export (caustic_surface vertices) 4. OT interpolation (caustic_ot interp)
//   5. Ceres surface optimization (caustic_surface optimize)   6. mm-scaled Z-up OBJ (JS)
// The two solvers are the unchanged C++ CLIs compiled to WebAssembly; files travel through
// Emscripten's in-memory filesystem, one fresh module instance per call.

import createCausticOt from "./wasm/caustic_ot.js";
import createCausticSurface from "./wasm/caustic_surface.js";

import { prepareIntensity, pgmTransposed, pgmUniform } from "./image.js";

// ---------- lens template (port of write_template_mesh_obj) -------------------
export function templateMeshObj(res, halfThickness) {
  const lin = k => -1 + 2 * k / (res - 1);
  const lines = ["# Caustic-Design lens template (front face +X)"];
  for (let i = 0; i < res; i++) for (let j = 0; j < res; j++) lines.push(`v ${halfThickness.toFixed(9)} ${lin(j).toFixed(9)} ${lin(i).toFixed(9)}`);
  for (let i = 0; i < res; i++) for (let j = 0; j < res; j++) lines.push(`v ${(-halfThickness).toFixed(9)} ${lin(j).toFixed(9)} ${lin(i).toFixed(9)}`);
  const F = (i, j) => i * res + j + 1, B = (i, j) => res * res + i * res + j + 1;
  const f = (a, b, c) => lines.push(`f ${a} ${b} ${c}`);
  for (let i = 0; i < res - 1; i++) for (let j = 0; j < res - 1; j++) {
    f(F(i, j), F(i, j + 1), F(i + 1, j + 1)); f(F(i, j), F(i + 1, j + 1), F(i + 1, j));
    f(B(i, j), B(i + 1, j + 1), B(i, j + 1)); f(B(i, j), B(i + 1, j), B(i + 1, j + 1));
  }
  for (let k = 0; k < res - 1; k++) {
    f(F(k, 0), B(k + 1, 0), B(k, 0)); f(F(k, 0), F(k + 1, 0), B(k + 1, 0));
    f(F(k, res - 1), B(k, res - 1), B(k + 1, res - 1)); f(F(k, res - 1), B(k + 1, res - 1), F(k + 1, res - 1));
    f(F(0, k), B(0, k), B(0, k + 1)); f(F(0, k), B(0, k + 1), F(0, k + 1));
    f(F(res - 1, k), B(res - 1, k + 1), B(res - 1, k)); f(F(res - 1, k), F(res - 1, k + 1), B(res - 1, k + 1));
  }
  return lines.join("\n") + "\n";
}

// ---------- wasm CLI runner ---------------------------------------------------
async function runCli(factory, args, inputs, outputs, onLine) {
  const mod = await factory({ print: l => onLine?.(l), printErr: l => onLine?.(l), noInitialRun: true });
  mod.FS.mkdir("/w");
  for (const [name, bytes] of Object.entries(inputs)) mod.FS.writeFile("/w/" + name, bytes);
  let code;
  try { code = mod.callMain(args); }
  catch (e) {
    if (e && typeof e === "object" && "status" in e) code = e.status;          // ExitStatus
    else throw new Error(`solver crashed: ${mod.getExceptionMessage ? mod.getExceptionMessage(e) : e}`);
  }
  if (code !== 0 && code !== undefined) throw new Error(`${args[0]} failed with exit code ${code}`);
  const result = {};
  for (const name of outputs) result[name] = mod.FS.readFile("/w/" + name);   // Uint8Array
  return result;
}
const txt = u8 => new TextDecoder().decode(u8);

// ---------- OBJ conversion (port of pipeline step 5) --------------------------
/** Parse the optimizer's OBJ (model units), rotate to Z-up with light travelling -Z, scale to mm, add smooth normals. */
export function convertLensObj(objText, lensSizeMm) {
  const V = [], Fc = [];
  for (const line of objText.split("\n")) {
    if (line.startsWith("v ")) { const p = line.slice(2).trim().split(/\s+/).map(Number); V.push(p); }
    else if (line.startsWith("f ")) { Fc.push(line.slice(2).trim().split(/\s+/).map(t => parseInt(t.split("/")[0], 10) - 1)); }
  }
  const scale = lensSizeMm / 2;
  // world_x = mesh_z, world_y = mesh_y, world_z = -mesh_x  (det +1, winding preserved)
  const P = V.map(([x, y, z]) => [z * scale, y * scale, -x * scale]);
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const p of P) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p[k]); mx[k] = Math.max(mx[k], p[k]); }
  for (const p of P) for (let k = 0; k < 3; k++) p[k] -= mn[k];
  const dims = mx.map((v, k) => v - mn[k]);
  // smooth vertex normals (area weighted)
  const N = P.map(() => [0, 0, 0]);
  for (const [a, b, c] of Fc) {
    const u = [P[b][0] - P[a][0], P[b][1] - P[a][1], P[b][2] - P[a][2]], v = [P[c][0] - P[a][0], P[c][1] - P[a][1], P[c][2] - P[a][2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const i of [a, b, c]) for (let k = 0; k < 3; k++) N[i][k] += n[k];
  }
  for (const n of N) { const l = Math.hypot(...n) || 1; for (let k = 0; k < 3; k++) n[k] /= l; }
  // printability checks (same as verify_meshes.py): flat entry face plane, punch-through, fold-over
  const zc = new Map();
  for (const p of P) { const k = Math.round(p[2] * 1e4); zc.set(k, (zc.get(k) || 0) + 1); }
  let zFlat = 0, best = -1; for (const [k, c] of zc) if (c > best) { best = c; zFlat = k / 1e4; }
  const onFlat = P.map(p => Math.abs(p[2] - zFlat) < 1e-4);
  const eps = 1e-6, onWall = P.map(p => p[0] < eps || p[0] > dims[0] - eps || p[1] < eps || p[1] > dims[1] - eps);
  let reliefMax = -Infinity, reliefMin = Infinity, folded = 0, reliefTris = 0;
  for (let i = 0; i < P.length; i++) if (!onFlat[i] && !onWall[i]) { reliefMax = Math.max(reliefMax, P[i][2]); reliefMin = Math.min(reliefMin, P[i][2]); }
  let signSum = 0; const areas = [];
  for (const [a, b, c] of Fc) {
    if (onFlat[a] || onFlat[b] || onFlat[c] || (onWall[a] && onWall[b] && onWall[c])) continue;
    const ar = (P[b][0] - P[a][0]) * (P[c][1] - P[a][1]) - (P[c][0] - P[a][0]) * (P[b][1] - P[a][1]);
    areas.push(ar); signSum += Math.sign(ar);
  }
  const sgn = Math.sign(signSum) || 1;
  for (const ar of areas) { reliefTris++; if (ar * sgn <= 1e-12) folded++; }
  const out = ["# caustic lens, mm, Z-up, flat entry face on top, light travels -Z"];
  for (const p of P) out.push(`v ${p[0].toFixed(6)} ${p[1].toFixed(6)} ${p[2].toFixed(6)}`);
  for (const n of N) out.push(`vn ${n[0].toFixed(6)} ${n[1].toFixed(6)} ${n[2].toFixed(6)}`);
  for (const [a, b, c] of Fc) out.push(`f ${a + 1}//${a + 1} ${b + 1}//${b + 1} ${c + 1}//${c + 1}`);
  return {
    obj: out.join("\n") + "\n",
    stats: { vertices: P.length, faces: Fc.length, dimsMm: dims, flatFaceZ: zFlat, reliefDepth: reliefMax - reliefMin,
             minMaterial: zFlat - reliefMax, foldedTriangles: folded, reliefTriangles: reliefTris },
    heights: P.map(p => p[2]), positions: P,
  };
}

/** Replace failed natural-neighbour rows ("0 0" or non-finite) with the light-origin position. */
export function repairInterpolation(lightoriginText, interpText) {
  const lo = lightoriginText.trim().split("\n"), it = interpText.trim().split("\n");
  if (lo.length !== it.length) throw new Error(`lightorigin/interpolated row mismatch: ${lo.length} vs ${it.length}`);
  let repaired = 0;
  const out = it.map((line, i) => {
    const v = line.trim().split(/\s+/).map(Number);
    const bad = v.length < 2 || !v.every(Number.isFinite) || (v[0] === 0 && v[1] === 0);
    if (!bad) return line;
    repaired++; return lo[i].trim();
  });
  return { text: out.join("\n") + "\n", repaired };
}

// ---------- the pipeline ------------------------------------------------------
/**
 * @param {ImageData} imageData
 * @param {{lensSize:number, focalLength:number, thickness:number, resolution:number, sites:number, levels:number,
 *          meshRes:number, invert:boolean, stallIters:number}} p
 * @param {(msg:{stage:string, line?:string, progress?:number})=>void} report
 */
export async function generateLens(imageData, p, report) {
  const log = (stage, line) => report({ stage, line });
  const n = p.resolution;
  const intensity = prepareIntensity(imageData, n, { invert: p.invert });
  const target = pgmTransposed(intensity, n), source = pgmUniform(n);
  report({ stage: "prepare", progress: 0.02, intensity, resolution: n });

  // 1. optimal transport
  const otArgs = ["ot", "--target", "/w/target.pgm", "--source", "/w/source.pgm", "--sites", String(p.sites), "--levels", String(p.levels),
                  "--out-dat", "/w/sites.dat", "--out-weights", "/w/sites.weights"];
  if (p.stallIters > 0) otArgs.push("--stall-iters", String(p.stallIters));
  let iter = 0, level = p.levels;
  const ot = await runCli(createCausticOt, otArgs, { "target.pgm": target, "source.pgm": source }, ["sites.dat", "sites.weights"], l => {
    if (/^running lfbgs for level (\d+)/.test(l)) { level = +RegExp.$1; iter = 0; }
    if (/^Iteration (\d+)/.test(l)) { iter = +RegExp.$1; if (iter % 25 === 0) report({ stage: "ot", line: `level ${level}: iteration ${iter}`, progress: 0.05 + 0.55 * (1 - level / p.levels) }); return; }
    if (/hidden vertices|xnorm|fx =|^Eval|^\s*$|weight sum/.test(l)) return;
    log("ot", l);
  });

  // 2. template + 3. light origins
  const halfThickness = p.thickness / p.lensSize;
  const template = new TextEncoder().encode(templateMeshObj(p.meshRes, halfThickness));
  report({ stage: "template", progress: 0.62, line: `template mesh ${p.meshRes}x${p.meshRes}, half thickness ${halfThickness.toFixed(4)}` });
  const lo = await runCli(createCausticSurface, ["vertices", "--model", "/w/template.obj", "--out", "/w/lightorigin.dat"], { "template.obj": template }, ["lightorigin.dat"], l => log("vertices", l));

  // 4. interpolation
  const interp = await runCli(createCausticOt, ["interp", "--image", "/w/target.pgm", "--dat", "/w/sites.dat", "--weights", "/w/sites.weights", "--points", "/w/lightorigin.dat", "--out", "/w/interpolated.dat"],
    { "target.pgm": target, "sites.dat": ot["sites.dat"], "sites.weights": ot["sites.weights"], "lightorigin.dat": lo["lightorigin.dat"] }, ["interpolated.dat"], l => { if (!/^\s*$/.test(l)) log("interp", l); });
  // Light-origin points outside the convex hull of the OT sites get no natural neighbours and come
  // back as "0 0" (aimed at the centre); give them an identity mapping instead (ray passes straight
  // through). Only the outermost mesh ring is affected, and only when the site count is low.
  const fixed = repairInterpolation(txt(lo["lightorigin.dat"]), txt(interp["interpolated.dat"]));
  interp["interpolated.dat"] = new TextEncoder().encode(fixed.text);
  if (fixed.repaired) log("interp", `${fixed.repaired} light-origin points outside the OT hull -> identity mapping`);
  report({ stage: "interp", progress: 0.68 });

  // 5. surface optimization (focal measured from the exit face; model units: lens half-width = 1)
  const focalX = p.focalLength / (p.lensSize / 2) + halfThickness;
  let ceresIter = 0;
  const opt = await runCli(createCausticSurface, ["optimize", "--model", "/w/template.obj", "--receiver", "/w/interpolated.dat", "--focal-x", String(focalX), "--out", "/w/lens.obj"],
    { "template.obj": template, "interpolated.dat": interp["interpolated.dat"] }, ["lens.obj"], l => {
      if (/^\s*\d+\s+[\d.e+-]+\s/.test(l)) { ceresIter++; if (ceresIter % 5 === 0) report({ stage: "optimize", line: `ceres iteration ${ceresIter}`, progress: Math.min(0.97, 0.7 + ceresIter / 400) }); return; }
      if (/Termination|Final cost|outer|exported/i.test(l)) log("optimize", l.trim());
    });

  // 6. convert
  const result = convertLensObj(txt(opt["lens.obj"]), p.lensSize);
  report({ stage: "done", progress: 1 });
  return result;
}
