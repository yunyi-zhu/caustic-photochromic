# caustic-photochromic

Browser-based generator for **caustic lenses**: upload a grayscale image, get a 3D-printable OBJ of a
refractive lens that redistributes parallel light (sunlight) into that image at a chosen distance.
Built for drawing on photochromic material with the sun.

**Live app:** https://yunyi-zhu.github.io/caustic-photochromic/

Everything runs client-side. The two solvers of the Schwartzburg et al. 2014 pipeline
(*High-Contrast Computational Caustic Design*, via the [Caustic-Design](https://github.com/MickaelSereno/Caustic-Design)
implementation) are the original C++ compiled to WebAssembly with Emscripten:

| stage | tool | notes |
|---|---|---|
| optimal transport, natural-neighbour interpolation | `caustic_ot` (CGAL 6 regular triangulations, liblbfgs) | header-only CGAL, Boost.Multiprecision instead of GMP, `CGAL_ALWAYS_ROUND_TO_NEAREST` because wasm has no FPU rounding control |
| lens template, file plumbing, OBJ export | `docs/pipeline.js`, `docs/image.js` | port of the Python driver; runs in a Web Worker |
| surface optimisation | `caustic_surface` (Ceres 2.2, Eigen, miniglog) | single-threaded; built-in OBJ/STL I/O replaces assimp |

Solver output was verified against the native desktop pipeline: identical light-origin points and
identical optimised meshes (max vertex difference 0.0) on the same inputs.

## Layout

```
docs/            GitHub Pages site (index.html, app.js, worker.js, pipeline.js, image.js, wasm/)
solver/          C++ sources (ot/, surface/) + CMakeLists.txt for the native build + build-wasm.sh
```

## Building the WebAssembly modules

```bash
brew install emscripten cgal boost cmake     # macOS; CGAL/Boost are only needed as headers
./solver/build-wasm.sh                       # fetches liblbfgs, Eigen 3.4, Ceres 2.2 into solver/third_party
```

The script writes `docs/wasm/caustic_ot.{js,wasm}` and `docs/wasm/caustic_surface.{js,wasm}`; commit them
so GitHub Pages serves the site statically (no build step on GitHub).

Native build (macOS): `brew install cgal liblbfgs ceres-solver assimp` then
`cmake -S solver -B solver/build && cmake --build solver/build` (add `-DCAUSTIC_NO_ASSIMP=ON` to use
the built-in OBJ/STL I/O).

## Using the result

Import the OBJ into a slicer as-is (millimetres, Z-up; the flat entry face is on top, the relief underneath).
Print in clear resin, polish, and place the photochromic sheet at the chosen focal distance below the relief.
To preview the caustic, drop the OBJ into https://graysonnwu.github.io/caustic_live_demo/ — the app shows
the distance value to enter there.

## Notes and limits

- Runtime in the browser is roughly 3x the native single-thread time: about 1 minute at 1000 sites / mesh 64 and
  8–12 minutes at the recommended 5000 sites / mesh 128. The Worker keeps the page responsive.
- Detail needs sites: a pattern with n lines across needs roughly (2n)^2 OT sites; at 1000 sites a fine maze comes out flat,
  at 2500 blurry, at 5000 clean. Light-origin points outside the OT sites' convex hull fall back to an identity mapping
  (previously they were aimed at the centre, which produced a shrunken caustic with a bright rim at low site counts).
- Parallel light only (sunlight). Point-source and circular-lens modes of the desktop pipeline are not exposed yet.
- Sparse targets (thin outlines on black) can leave a few "hidden" OT sites that block the strict
  convergence rule; the *stall acceptance* option accepts the solution once the gradient norm stops improving.
- If the relief punches through the flat entry face (off-centre or very sparse targets), increase the base thickness.
