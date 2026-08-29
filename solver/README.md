# caustic_design_cli — headless port of Caustic-Design

Headless macOS CLI port of the two Qt GUI programs in
[Caustic-Design](../../#old/Caustic-Design/) (implementation of Schwartzburg et al. 2014,
*High-Contrast Computational Caustic Design*). The algorithm code is copied from
`Caustic-Design/` and patched minimally:

- Qt removed: `QImage` → PGM loader ([ot/pgm.h](ot/pgm.h)), `QString` → `std::string`,
  GUI classes replaced with no-op stubs (`window.h`, `glviewer.h`, `rendering.h`)
- CGAL 4.9 API ported to CGAL ≥ 5 (kernel-provided weighted-point traits,
  `Bare_point`/`Point` typedef split in `primitives.h` / `rt2.h`)
- The Blender lens-template step is replaced by a procedural mesh generator in
  the Python driver (`write_template_mesh_obj` in
  [caustic_lens_generator.py](../caustic_lens_generator/caustic_lens_generator.py))

The original `#old/Caustic-Design/` clone is untouched.

## Build

```bash
brew install cgal liblbfgs ceres-solver assimp boost gmp mpfr glog
cd caustic_design_cli
mkdir -p build && cd build
cmake .. -DCMAKE_BUILD_TYPE=Release
make -j8
# binaries: build/caustic_ot, build/caustic_surface
```

## Binaries

### caustic_ot — optimal transport + interpolation

```bash
# Compute OT between a uniform source and the target image (both PGM):
caustic_ot ot --target target.pgm --source source.pgm \
              --sites 5000 --levels 3 \
              --out-dat sites.dat --out-weights sites.weights

# Interpolate the OT map at the mesh light-origin points:
caustic_ot interp --image target.pgm --dat sites.dat --weights sites.weights \
                  --points lightorigin.dat --out interpolated.dat
```

### caustic_surface — 3D lens surface optimization

```bash
# Export front-face vertex positions (feed to caustic_ot interp):
caustic_surface vertices --model template.obj --out lightorigin.dat

# Deform the lens so refracted rays hit the interpolated receiver points:
caustic_surface optimize --model template.obj --receiver interpolated.dat \
                         --focal-x 20.2 --out lens_raw.stl
# Optional: design for a point light source instead of parallel rays —
# --light-x places it on the optical axis (model units, negative = behind
# the flat entry face). The incident direction is computed per vertex,
# including refraction at the flat entry face.
```

Conventions (inherited from Caustic-Design):

- the lens template is a thin box, y/z ∈ [-1,1], subdivided front face at +X
- light travels along +X; the receiver plane sits at `--focal-x` (model units,
  lens half-width = 1 unit) on the +X axis; a point source (if any) sits at
  `--light-x` on the same axis
- `.dat` files hold 2D points in the caustic domain [-0.5, 0.5]²

## Normal use

Don't call the binaries directly — the Python pipeline drives all five steps:

```bash
cd ../caustic_lens_generator
python caustic_lens_generator.py generate inputs/frog.png --invert
python caustic_lens_generator.py simulate outputs/frog_inv_mesh.obj
```

## Notes

- The OT stage is the slow one; runtime grows with `--sites` (README of the
  original project suggests 10k–100k sites for high quality).
- The `EREG` smoothing term weakens with finer mesh resolution (its residual
  scales with grid spacing²). At `--mesh-res` below ~48 the surface visibly
  under-deforms; use 64 minimum, 128+ for prints.
- Intermediates (`target.pgm`, `sites.dat`, `sites.weights`, `template.obj`,
  `lightorigin.dat`, `interpolated.dat`, `lens_raw.stl`) are kept in
  `outputs/<name>_work/` for reuse and debugging.
