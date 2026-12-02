# Test configuration
# This creates a test executable that verifies the engine works correctly

enable_testing()

# Create a simple test executable
# For now, it just verifies that headers compile without errors
add_executable(test-core-types
  test_core_types.cpp
)

# Link against our core library (gets include paths + C++17 requirement)
target_link_libraries(test-core-types PRIVATE engine-core)

# Register this test with CTest
add_test(NAME CoreTypesTest COMMAND test-core-types)
