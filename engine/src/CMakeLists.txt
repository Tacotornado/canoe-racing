# Source files for the core engine library

set(CORE_SOURCES
  # Header-only files (no .cpp needed for now, just include the headers)
  core/types.h
)

# Create a header-only library
# This allows other targets to link to it and get proper include paths
add_library(engine-core INTERFACE)

# Add include directory so callers can do: #include "engine/core/types.h"
target_include_directories(engine-core INTERFACE 
  ${CMAKE_CURRENT_SOURCE_DIR}/..
)

# Specify C++17 requirement for this library
target_compile_features(engine-core INTERFACE cxx_std_17)

# Optional: Add all headers to IDE (makes them visible in VS Code project explorer)
add_custom_target(engine-core-headers SOURCES ${CORE_SOURCES})
