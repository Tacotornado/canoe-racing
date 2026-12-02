# Canoe Racing Engine

A high-performance C++ real-time stroke processing engine for the Xsens DOT IMU sensor.

## Overview

This engine processes IMU data (3-axis acceleration, 3-axis gyroscope) in real-time to compute stroke metrics including:
- Acceleration and deceleration phase analysis
- Mean absolute change (MAC) per axis
- Peak detection and timing
- Zero-crossing based phase segmentation
- Automatic Butterworth filter cutoff via FFT

## Project Structure

```
engine/
├── src/
│   ├── core/
│   │   ├── types.h              Data structures and enums
│   │   ├── circular_buffer.h    Bounded ring buffer template
│   │   ├── streaming_filter.h   Stateful IIR Butterworth filter
│   │   ├── zero_crossing_detector.h
│   │   ├── peak_detector.h
│   │   └── streaming_processor.h Main orchestrator
│   └── CMakeLists.txt
├── tests/
│   ├── test_core_types.cpp      Verification tests
│   └── CMakeLists.txt
├── CMakeLists.txt               Main build config (C++17)
└── README.md                     This file
```

## Requirements

- **C++17 or later** (for `std::optional`, structured bindings, etc.)
- **CMake 3.16+**
- Compiler: GCC 7+, Clang 5+, or MSVC 2017+

## Building

### On Windows (PowerShell)
```powershell
cd engine
mkdir build
cd build
cmake ..
cmake --build .
ctest --verbose
```

### On macOS/Linux
```bash
cd engine
mkdir build
cd build
cmake ..
cmake --build .
ctest --verbose
```

## Running Tests

After building, run the test suite:
```bash
cd build
ctest --verbose
```

Expected output:
```
===== Canoe Racing Engine - Core Types Test =====

[Test 1] SamplePacket creation and validation...
  ✓ Sample creation and validation works
  ✓ Invalid sample correctly rejected

[Test 2] ProcessingConfig with sensible defaults...
  ✓ Default config values are correct
    ...

===== All Tests Passed! =====
```

## Design Decisions

### C++17
- Required for `std::optional<T>` (nullable values)
- Provides structured bindings and other modern conveniences
- Well-supported across all major platforms and compilers

### Header-Only Core Library
- `types.h` is header-only (no .cpp compilation needed)
- Allows rapid iteration and inline optimization
- Other components will add implementations as needed

### CMake Build System
- Industry standard for C++ projects
- Cross-platform support (Windows, macOS, Linux)
- Integrates with CI/CD pipelines
- Enables automated testing and packaging

### Configuration Over Hardcoding
- `ProcessingConfig` struct contains all tunable parameters
- No magic numbers in code
- Facilitates experimentation and optimization

## Next Steps

1. **CircularBuffer<T>** - Bounded memory for streaming data
2. **StreamingFilter** - Real-time Butterworth IIR filter
3. **ZeroCrossingDetector** - Phase boundary detection
4. **PeakDetector** - Feature extraction
5. **RealtimeProcessor** - Main orchestrator

## References

- **Xsens DOT Documentation**: User Manual, API reference
- **Signal Processing**: Butterworth filters, zero-crossing detection, FFT for auto-cutoff
- **Data Structures**: Circular buffers for bounded streaming

## License

Part of the Canoe Racing project.
