#ifndef ENGINE_CORE_TYPES_H
#define ENGINE_CORE_TYPES_H

#include <cstdint>
#include <string>
#include <map>
#include <vector>
#include <optional>

namespace engine::core {

// ============================================================================
// SAMPLE DATA
// ============================================================================

/**
 * @brief Single IMU sensor reading from Xsens DOT
 * 
 * All sensor data arrives as individual samples. Each sample contains:
 * - Timestamp information for ordering and time-series analysis
 * - Acceleration (3-axis) in m/s²
 * - Gyroscope (3-axis) in degrees/sec
 * - Sequential index for detecting gaps/drops
 */
struct SamplePacket {
  /// Milliseconds since recording started (session-relative)
  int acc_sanity_thresh = 200; // Maximum plausible acceleration in m/s²
  int gyr_sanity_thresh = 2000; // Maximum plausible gyroscope in degrees/sec

  uint64_t timestamp_ms;
  
  /// Monotonically increasing sample counter (0, 1, 2, ...)
  /// Useful for detecting dropped packets
  uint32_t sample_index;
  
  /// Acceleration in m/s² (3-axis)
  double acc_x;
  double acc_y;
  double acc_z;
  
  /// Gyroscope in degrees/second (3-axis)
  double gyr_x;
  double gyr_y;
  double gyr_z;
  
  /**
   * @brief Validate that sensor values are within expected ranges
   * @return true if all values are plausible
   */
  bool isValid() const {
    // Xsens DOT typical ranges (conservative bounds for validation)
    // Acceleration: ±200 m/s² (±20g)
    // Gyroscope: ±2000 degrees/sec
    return std::abs(acc_x) < acc_sanity_thresh && std::abs(acc_y) < acc_sanity_thresh && std::abs(acc_z) < acc_sanity_thresh &&
           std::abs(gyr_x) < gyr_sanity_thresh && std::abs(gyr_y) < gyr_sanity_thresh && std::abs(gyr_z) < gyr_sanity_thresh;
  }
};

// ============================================================================
// CONFIGURATION
// ============================================================================

/**
 * @brief All processing parameters for the streaming engine
 * 
 * This struct is passed once to the processor during initialization.
 * It controls filtering, peak detection, zero-crossing sensitivity, and buffering.
 */
struct ProcessingConfig {
  /// ---- Sampling & Timing ----
  
  /// Sensor sampling rate in Hz (typically 60 Hz for Xsens DOT)
  double sampling_rate_hz = 60.0;
  
  /// Duration of data to maintain in circular buffers (seconds)
  /// At 60 Hz, 3 seconds = 180 samples. Adjust for more/less history.
  double buffer_duration_seconds = 3.0;
  
  /// ---- Butterworth Filter ----
  
  /// Low-pass filter cutoff frequency in Hz
  /// - If auto_cutoff_enabled: used as initial/fallback value
  /// - If auto_cutoff disabled: used throughout session
  double filter_cutoff_hz = 5.0;
  
  /// Enable automatic cutoff selection via FFT analysis
  /// If true: initial buffer is analyzed to find optimal cutoff
  /// If false: filter_cutoff_hz value is used as-is
  bool auto_cutoff_enabled = true;
  
  /// IIR filter order (default 2nd order = simpler, faster)
  int filter_order = 2;
  
  /// ---- Peak Detection ----
  
  /// Minimum number of samples between detected peaks
  /// Prevents detecting multiple peaks in noise for one true peak
  /// Suggested: ~15 samples (quarter second at 60 Hz)
  int peak_distance_samples = 15;
  
  /// Minimum peak prominence (height above surrounding baseline)
  /// Prevents noise spikes from being treated as strokes
  /// Suggested: 0.02-0.1 depending on sensor noise
  double peak_prominence = 0.05;
  
  /// ---- Zero-Crossing Detection ----
  
  /// Minimum signal magnitude required for valid zero crossing
  /// Prevents detecting zero crossings in noise floor
  double min_amplitude = 0.1;
  
  /// Minimum slope (abs change) between consecutive samples
  /// Prevents false positives from flat/noisy regions
  double slope_threshold = 0.01;
  
  /// Minimum number of samples between consecutive zero crossings
  /// Prevents spurious detection from oscillations
  /// At 60 Hz: 0.15 seconds ≈ 9 samples
  int min_zero_spacing_samples = 9;
  
  /// Half-window size for local amplitude calculation during zero crossing detection
  int amplitude_window_half_size = 7;
};

// ============================================================================
// DETECTED FEATURES
// ============================================================================

/**
 * @brief Information about a detected signal peak
 * 
 * Peaks are detected with sub-sample precision through parabolic interpolation.
 * Both positive peaks (acceleration max) and negative peaks (deceleration min).
 */
struct PeakInfo {
  /// Fractional sample index where peak occurs (e.g., 123.45)
  double sample_index;
  
  /// Peak magnitude (value at the peak)
  double value;
  
  /// Timestamp (ms) corresponding to this peak
  uint64_t timestamp_ms;
  
  /// Whether this is a local maximum (true) or local minimum (false)
  bool is_maximum;
};

/**
 * @brief Information about a signal zero crossing
 * 
 * Zero crossings mark transitions between phases (acceleration ↔ deceleration).
 * Detected with sub-sample precision through linear interpolation.
 */
struct ZeroCrossing {
  /// Fractional sample index where crossing occurs
  double sample_index;
  
  /// Timestamp (ms) of this crossing
  uint64_t timestamp_ms;
  
  /// true = crossing from negative to positive (onset of acceleration phase)
  /// false = crossing from positive to negative (onset of deceleration phase)
  bool is_positive_direction;
  
  /// Sequential zero crossing ID within the session (for debugging)
  uint32_t sequence_id;
};

// ============================================================================
// PHASE METRICS
// ============================================================================

/**
 * @brief Computed metrics for a single phase (acceleration or deceleration)
 * 
 * A phase is the time between two consecutive zero crossings in the ACC-Y signal.
 * Metrics capture the magnitude, timing, and energy of that phase.
 */
struct PhaseMetrics {
  /// Duration of this phase in milliseconds
  double duration_ms;
  
  /// Peak value (maximum for acceleration, minimum magnitude for deceleration)
  double peak_value;
  
  /// Time from phase start to peak in milliseconds
  double time_to_peak_ms;
  
  /// Percentage of phase duration at which peak occurs (0-100)
  double time_to_peak_pct;
  
  /// Rate of Acceleration Development = peak_value / time_to_peak_ms
  /// Indicates how quickly the force is applied
  double rate_of_acceleration_development;
  
  /// Velocity change = integral of acceleration over this phase
  /// Computed via trapezoidal integration
  double velocity_change;
  
  /// Mean Absolute Change per axis
  /// MAP = Σ|x[i+1] - x[i]| / (n-1)
  /// Computed for each acceleration and gyroscope axis
  std::map<std::string, double> mean_absolute_changes;
  // Keys: "acc_x", "acc_y", "acc_z", "gyr_x", "gyr_y", "gyr_z"
};

/**
 * @brief Complete metrics for one full stroke cycle
 * 
 * A stroke consists of three consecutive phases:
 * 1. Acceleration phase (z1 → z2, positive peak at z2)
 * 2. Deceleration phase (z2 → z3, negative peak in range)
 * 3. Full stroke phase (z1 → z3, combined metrics)
 */
struct StrokeMetrics {
  /// Unique stroke ID within the recording session
  uint32_t stroke_id;
  
  /// Timestamp when this stroke started (at z1 zero crossing)
  uint64_t start_time_ms;
  
  /// Timestamp when this stroke ended (at z3 zero crossing)
  uint64_t end_time_ms;
  
  /// Total stroke duration in milliseconds
  double total_duration_ms;
  
  /// Metrics for acceleration phase (z1 → z2)
  PhaseMetrics acceleration_phase;
  
  /// Metrics for deceleration phase (z2 → z3)
  PhaseMetrics deceleration_phase;
  
  /// Combined metrics for full stroke (z1 → z3)
  PhaseMetrics stroke_phase;
  
  /// Whether this stroke is finalized (complete) or partial (in-progress)
  bool is_complete;
};

// ============================================================================
// STREAMING STATE & UPDATES
// ============================================================================

/**
 * @brief Output from processing a single sample
 * 
 * When a sample is processed, the engine returns an update with:
 * - Current phase state
 * - Provisional metrics (updated each sample during active phase)
 * - Finalized metrics (emitted when phase/stroke boundary detected)
 */
struct MetricsUpdate {
  /// Current recording timestamp
  uint64_t timestamp_ms;
  
  /// Current sample index
  uint32_t sample_index;
  
  /// Current phase: "idle" | "acceleration" | "deceleration"
  std::string current_phase;
  
  /// Progress through current phase as percentage (0-100)
  /// null if idle
  std::optional<double> phase_progress_pct;
  
  /// Provisional metrics for in-progress phase
  /// Updated every sample, represents best guess so far
  /// null if idle
  std::optional<PhaseMetrics> provisional_metrics;
  
  /// Finalized stroke when phase boundary is detected
  /// null if no new stroke completed
  std::optional<StrokeMetrics> completed_stroke;
  
  /// Diagnostic info (number of buffered samples, filter state, etc.)
  std::string debug_info;
};

// ============================================================================
// PROCESSING STATE
// ============================================================================

/**
 * @brief Internal state for phase detection
 * 
 * The processor tracks which phase is currently active to decide how to
 * interpret new zero crossings and peaks.
 */
enum class PhaseState {
  IDLE,              // No active stroke (waiting for first positive zero crossing)
  ACCELERATION,      // Between z1 (positive crossing) and z2 (negative crossing)
  DECELERATION,      // Between z2 and z3 (next positive crossing)
};

/**
 * @brief Optional: FFT analysis result
 * 
 * Used to report the auto-cutoff frequency selection (debugging/diagnostics)
 */
struct FrequencyAnalysisResult {
  /// Optimal cutoff frequency selected by FFT analysis (Hz)
  double optimal_cutoff_hz;
  
  /// Signal band power (0.1-5 Hz region)
  double signal_power;
  
  /// Noise floor estimate (high frequency region)
  double noise_power;
  
  /// Signal-to-noise ratio in dB
  double snr_db;
};

} // namespace engine::core

#endif // ENGINE_CORE_TYPES_H
