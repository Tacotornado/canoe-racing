cmake_minimum_required(VERSION 3.16)
project(CanoeRacingEngine VERSION 1.0.0 LANGUAGES CXX)

# ============================================================================
# Project Configuration
# ============================================================================

# Set C++ standard to C++17 (required for std::optional)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

# Compiler flags for warnings and optimization
if(MSVC)
  # Microsoft Visual C++ (Windows)
  add_compile_options(/W4 /WX)  # Wall, Werror
  add_compile_options(/O2)      # Optimize for speed
else()
  # GCC/Clang (Linux, macOS)
  add_compile_options(-Wall -Wextra -Wpedantic -Werror)
  add_compile_options(-O2)      # Optimize for speed
  add_compile_options(-g)       # Debug symbols
endif()

# ============================================================================
# Output Directories
# ============================================================================

set(CMAKE_RUNTIME_OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR}/bin)
set(CMAKE_LIBRARY_OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR}/lib)
set(CMAKE_ARCHIVE_OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR}/lib)

# ============================================================================
# Source Subdirectories
# ============================================================================

add_subdirectory(src)
add_subdirectory(tests)

# ============================================================================
# Summary
# ============================================================================

message(STATUS "")
message(STATUS "===== Canoe Racing Engine Build Summary =====")
message(STATUS "C++ Standard: ${CMAKE_CXX_STANDARD}")
message(STATUS "Build Type: ${CMAKE_BUILD_TYPE}")
message(STATUS "Compiler: ${CMAKE_CXX_COMPILER}")
message(STATUS "")
message(STATUS "To build:")
message(STATUS "  mkdir build && cd build")
message(STATUS "  cmake ..")
message(STATUS "  cmake --build .")
message(STATUS "")
message(STATUS "To run tests:")
message(STATUS "  ctest --verbose")
message(STATUS "")
