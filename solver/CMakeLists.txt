cmake_minimum_required(VERSION 3.16)
project(caustic_design_cli CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

find_package(Threads REQUIRED)

# ---------------------------------------------------------------- caustic_ot
# Optimal transport + interpolation (port of Caustic-Design/Caustic_Design)
find_package(CGAL REQUIRED)

find_path(LBFGS_INCLUDE_DIR lbfgs.h HINTS /opt/homebrew/include /usr/local/include)
find_library(LBFGS_LIBRARY lbfgs HINTS /opt/homebrew/lib /usr/local/lib)
if(NOT LBFGS_INCLUDE_DIR OR NOT LBFGS_LIBRARY)
  message(FATAL_ERROR "liblbfgs not found (brew install liblbfgs)")
endif()

add_executable(caustic_ot
  ot/main_cli.cpp
  ot/assign.cpp
  ot/energy.cpp
  ot/init.cpp
  ot/io.cpp
  ot/sites.cpp
  ot/optimal_transport.cpp
  ot/gradientdescent.cpp
  ot/interpolation.cpp
  ot/matrix/sparse_array.cpp
  ot/matrix/sparse_matrix.cpp
)
target_include_directories(caustic_ot PRIVATE ot ${LBFGS_INCLUDE_DIR})
target_link_libraries(caustic_ot PRIVATE CGAL::CGAL ${LBFGS_LIBRARY} Threads::Threads)

# ----------------------------------------------------------- caustic_surface
# 3D target surface optimization (port of Caustic-Design/Target_Surface)
find_package(Ceres REQUIRED)
option(CAUSTIC_NO_ASSIMP "Build caustic_surface with built-in OBJ/STL I/O instead of assimp (wasm build)" OFF)
if(NOT CAUSTIC_NO_ASSIMP)
  find_package(assimp REQUIRED)
endif()

add_executable(caustic_surface
  surface/main_cli.cpp
  surface/SurfaceMesh.cpp
  surface/SurfaceModel.cpp
  surface/targetoptimization.cpp
  surface/utils.cpp
)
target_include_directories(caustic_surface PRIVATE surface)
if(CAUSTIC_NO_ASSIMP)
  target_compile_definitions(caustic_surface PRIVATE CAUSTIC_NO_ASSIMP=1)
  target_link_libraries(caustic_surface PRIVATE Ceres::ceres Threads::Threads)
else()
  target_link_libraries(caustic_surface PRIVATE Ceres::ceres assimp::assimp Threads::Threads)
endif()
