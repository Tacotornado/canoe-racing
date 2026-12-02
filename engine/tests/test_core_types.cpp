#include <iostream>
#include <cassert>
#include "engine/core/types.h"

using namespace engine::core;

/**
 * @brief Test that all types compile and basic functionality works
 * 
 * This is a smoke test - it verifies that:
 * - Headers compile without errors
 * - Basic struct initialization works
 * - Type validation functions work
 */
int main() {
  std::cout << "===== Canoe Racing Engine - Core Types Test =====" << std::endl;

  // Test 1: SamplePacket creation and validation
  {
    std::cout << "\n[Test 1] SamplePacket creation and validation..." << std::endl;
    
    SamplePacket sample{};
    sample.timestamp_ms = 1000;
    sample.sample_index = 42;
    sample.acc_x = 1.5;
    sample.acc_y = 2.3;
    sample.acc_z = -0.1;
    sample.gyr_x = 10.0;
    sample.gyr_y = -5.0;
    sample.gyr_z = 2.0;
    
    assert(sample.isValid() && "Valid sample should pass validation");
    std::cout << "  ✓ Sample creation and validation works" << std::endl;
    
    // Test invalid sample (out of range)
    SamplePacket invalid{};
    invalid.acc_x = 500.0;  // Exceeds ±200 range
    
    assert(!invalid.isValid() && "Invalid sample should fail validation");
    std::cout << "  ✓ Invalid sample correctly rejected" << std::endl;
  }

  // Test 2: ProcessingConfig defaults
  {
    std::cout << "\n[Test 2] ProcessingConfig with sensible defaults..." << std::endl;
    
    ProcessingConfig config;
    
    assert(config.sampling_rate_hz == 60.0);
    assert(config.filter_cutoff_hz == 5.0);
    assert(config.auto_cutoff_enabled == true);
    assert(config.buffer_duration_seconds == 3.0);
    
    std::cout << "  ✓ Default config values are correct" << std::endl;
    std::cout << "    Sampling rate: " << config.sampling_rate_hz << " Hz" << std::endl;
    std::cout << "    Filter cutoff: " << config.filter_cutoff_hz << " Hz" << std::endl;
    std::cout << "    Buffer duration: " << config.buffer_duration_seconds << " sec" << std::endl;
  }

  // Test 3: PhaseMetrics
  {
    std::cout << "\n[Test 3] PhaseMetrics with MAC values..." << std::endl;
    
    PhaseMetrics phase;
    phase.duration_ms = 500.0;
    phase.peak_value = 3.2;
    phase.time_to_peak_ms = 250.0;
    phase.time_to_peak_pct = 50.0;
    phase.rate_of_acceleration_development = 0.0128;
    phase.velocity_change = 1.23;
    
    // Add Mean Absolute Change for each axis
    phase.mean_absolute_changes["acc_x"] = 0.45;
    phase.mean_absolute_changes["acc_y"] = 1.23;
    phase.mean_absolute_changes["acc_z"] = 0.56;
    phase.mean_absolute_changes["gyr_x"] = 2.34;
    phase.mean_absolute_changes["gyr_y"] = 1.11;
    phase.mean_absolute_changes["gyr_z"] = 0.98;
    
    assert(phase.mean_absolute_changes.size() == 6);
    std::cout << "  ✓ PhaseMetrics with 6-axis MAC values works" << std::endl;
    std::cout << "    Duration: " << phase.duration_ms << " ms" << std::endl;
    std::cout << "    Peak value: " << phase.peak_value << std::endl;
    std::cout << "    ACC-X MAC: " << phase.mean_absolute_changes["acc_x"] << std::endl;
  }

  // Test 4: StrokeMetrics
  {
    std::cout << "\n[Test 4] StrokeMetrics (complete stroke cycle)..." << std::endl;
    
    StrokeMetrics stroke;
    stroke.stroke_id = 1;
    stroke.start_time_ms = 1000;
    stroke.end_time_ms = 2500;
    stroke.total_duration_ms = 1500.0;
    stroke.is_complete = true;
    
    // Initialize phases
    stroke.acceleration_phase.duration_ms = 500.0;
    stroke.deceleration_phase.duration_ms = 1000.0;
    
    assert(stroke.is_complete);
    assert(stroke.total_duration_ms == 1500.0);
    std::cout << "  ✓ StrokeMetrics with 3 phases created" << std::endl;
    std::cout << "    Stroke ID: " << stroke.stroke_id << std::endl;
    std::cout << "    Total duration: " << stroke.total_duration_ms << " ms" << std::endl;
  }

  // Test 5: MetricsUpdate with optional fields
  {
    std::cout << "\n[Test 5] MetricsUpdate with std::optional fields..." << std::endl;
    
    MetricsUpdate update;
    update.timestamp_ms = 5000;
    update.sample_index = 300;
    update.current_phase = "acceleration";
    
    // These are optional (may or may not be present)
    update.phase_progress_pct = 65.5;
    update.provisional_metrics = PhaseMetrics();
    update.completed_stroke = std::nullopt;  // No completed stroke yet
    
    assert(update.phase_progress_pct.has_value());
    assert(!update.completed_stroke.has_value());
    
    std::cout << "  ✓ Optional fields work correctly" << std::endl;
    std::cout << "    Current phase: " << update.current_phase << std::endl;
    std::cout << "    Phase progress: " << update.phase_progress_pct.value() << "%" << std::endl;
  }

  // Test 6: PhaseState enum
  {
    std::cout << "\n[Test 6] PhaseState enum for state machine..." << std::endl;
    
    PhaseState state = PhaseState::IDLE;
    assert(state == PhaseState::IDLE);
    
    state = PhaseState::ACCELERATION;
    assert(state == PhaseState::ACCELERATION);
    
    state = PhaseState::DECELERATION;
    assert(state == PhaseState::DECELERATION);
    
    std::cout << "  ✓ PhaseState enum transitions work" << std::endl;
  }

  std::cout << "\n" << std::endl;
  std::cout << "===== All Tests Passed! =====" << std::endl;
  std::cout << "\nThe core types are ready for the next components:" << std::endl;
  std::cout << "  1. CircularBuffer<T> - for bounded data storage" << std::endl;
  std::cout << "  2. StreamingFilter - for Butterworth IIR filtering" << std::endl;
  std::cout << "  3. ZeroCrossingDetector - for phase boundaries" << std::endl;
  std::cout << "  4. PeakDetector - for feature extraction" << std::endl;
  std::cout << "  5. RealtimeProcessor - orchestrator" << std::endl;
  std::cout << std::endl;

  return 0;
}
