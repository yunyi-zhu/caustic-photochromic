#!/bin/bash
# Build caustic_ot and caustic_surface to WebAssembly and place them in docs/wasm/.
# Requirements: emscripten (brew install emscripten), cmake, curl, git; CGAL + Boost headers
# (brew install cgal boost) — both are header-only for our purposes.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
DEPS="$HERE/third_party"; OUT="$HERE/../docs/wasm"; mkdir -p "$DEPS" "$OUT"
CGAL_INC="${CGAL_INC:-/opt/homebrew/include}"          # directory containing CGAL/ and boost/
JOBS="${JOBS:-8}"

# --- dependencies ------------------------------------------------------------
[ -d "$DEPS/liblbfgs" ] || git clone -q --depth 1 https://github.com/chokkan/liblbfgs.git "$DEPS/liblbfgs"
if [ ! -d "$DEPS/eigen-3.4.0" ]; then
  curl -sL https://gitlab.com/libeigen/eigen/-/archive/3.4.0/eigen-3.4.0.tar.gz | tar xz -C "$DEPS"
  cmake -S "$DEPS/eigen-3.4.0" -B "$DEPS/eigen-build" -DCMAKE_INSTALL_PREFIX="$DEPS/eigen-install" -DBUILD_TESTING=OFF >/dev/null
  cmake --install "$DEPS/eigen-build" >/dev/null
fi
if [ ! -f "$DEPS/ceres-install/lib/libceres.a" ]; then
  [ -d "$DEPS/ceres-solver-2.2.0" ] || curl -sL http://ceres-solver.org/ceres-solver-2.2.0.tar.gz | tar xz -C "$DEPS"
  # wasm without pthreads: never spawn worker threads (ParallelFor runs inline for one thread)
  python3 - "$DEPS/ceres-solver-2.2.0/internal/ceres/thread_pool.cc" <<'PY'
import sys; p=sys.argv[1]; s=open(p).read()
if "__EMSCRIPTEN__" not in s:
    s=s.replace("void ThreadPool::Resize(int num_threads) {\n", "void ThreadPool::Resize(int num_threads) {\n#if defined(__EMSCRIPTEN__) && !defined(__EMSCRIPTEN_PTHREADS__)\n  return;\n#endif\n")
    s=s.replace("int ThreadPool::MaxNumThreadsAvailable() {\n", "int ThreadPool::MaxNumThreadsAvailable() {\n#if defined(__EMSCRIPTEN__) && !defined(__EMSCRIPTEN_PTHREADS__)\n  return 1;\n#endif\n")
    open(p,"w").write(s)
PY
  emcmake cmake -S "$DEPS/ceres-solver-2.2.0" -B "$DEPS/ceres-build" -DCMAKE_BUILD_TYPE=Release \
    -DCMAKE_INSTALL_PREFIX="$DEPS/ceres-install" -DEigen3_DIR="$DEPS/eigen-install/share/eigen3/cmake" \
    -DMINIGLOG=ON -DGFLAGS=OFF -DSUITESPARSE=OFF -DEIGENSPARSE=ON -DLAPACK=OFF -DCUSTOM_BLAS=OFF \
    -DBUILD_TESTING=OFF -DBUILD_EXAMPLES=OFF -DBUILD_BENCHMARKS=OFF -DBUILD_SHARED_LIBS=OFF -DUSE_CUDA=OFF \
    -DSCHUR_SPECIALIZATIONS=OFF -DEIGENMETIS=OFF -DCMAKE_CXX_FLAGS="-fexceptions" >/dev/null
  cmake --build "$DEPS/ceres-build" -j"$JOBS" >/dev/null
  cmake --install "$DEPS/ceres-build" >/dev/null
fi

COMPAT="$HERE/wasm_compat.h"
printf '// wasm libc has no BSD "uint" typedef\n#include <sys/types.h>\ntypedef unsigned int uint;\n' > "$COMPAT"
COMMON=(-O2 -std=c++17 -fexceptions -include "$COMPAT" -Wno-deprecated-declarations -Wno-unused-result -Wno-unqualified-std-cast-call
        -sALLOW_MEMORY_GROWTH=1 -sMODULARIZE=1 -sEXPORT_ES6=1 -sINVOKE_RUN=0 -sEXIT_RUNTIME=0 -sFORCE_FILESYSTEM=1
        -sENVIRONMENT=web,worker,node -sEXPORTED_RUNTIME_METHODS=FS,callMain,getExceptionMessage -sEXPORT_EXCEPTION_HANDLING_HELPERS=1)

# --- caustic_ot: CGAL header-only, no GMP (Boost.Multiprecision fallback), no FPU rounding control
#     (CGAL_ALWAYS_ROUND_TO_NEAREST makes interval arithmetic conservative via nextafter) --------------
echo "building caustic_ot.wasm"
OT="$HERE/ot"
em++ "${COMMON[@]}" -DCGAL_DISABLE_GMP=1 -DCGAL_HEADER_ONLY=1 -DCGAL_ALWAYS_ROUND_TO_NEAREST=1 \
  -I"$OT" -I"$CGAL_INC" -I"$DEPS/liblbfgs/include" \
  "$OT"/main_cli.cpp "$OT"/assign.cpp "$OT"/energy.cpp "$OT"/init.cpp "$OT"/io.cpp "$OT"/sites.cpp \
  "$OT"/optimal_transport.cpp "$OT"/gradientdescent.cpp "$OT"/interpolation.cpp \
  "$OT"/matrix/sparse_array.cpp "$OT"/matrix/sparse_matrix.cpp -x c "$DEPS/liblbfgs/lib/lbfgs.c" -x none \
  -sEXPORT_NAME=createCausticOt -sINITIAL_MEMORY=256MB -sSTACK_SIZE=4MB -o "$OUT/caustic_ot.js"

# --- caustic_surface: Ceres (Eigen only, miniglog), built-in OBJ/STL I/O instead of assimp -------------
echo "building caustic_surface.wasm"
SF="$HERE/surface"
em++ "${COMMON[@]}" -DCAUSTIC_NO_ASSIMP=1 \
  -I"$SF" -I"$DEPS/ceres-install/include" -I"$DEPS/ceres-install/include/ceres/internal/miniglog" -I"$DEPS/eigen-install/include/eigen3" \
  "$SF"/main_cli.cpp "$SF"/SurfaceMesh.cpp "$SF"/SurfaceModel.cpp "$SF"/targetoptimization.cpp "$SF"/utils.cpp \
  "$DEPS/ceres-install/lib/libceres.a" \
  -sEXPORT_NAME=createCausticSurface -sINITIAL_MEMORY=512MB -sSTACK_SIZE=8MB -o "$OUT/caustic_surface.js"
ls -la "$OUT"
