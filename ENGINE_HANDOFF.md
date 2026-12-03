# Canoe racing: engine handoff

This is context for continuing the C++ engine work in a new VS Code/WSL
workspace. It records the user's goals and decisions, and separates existing
code from proposals. Inspect the current checkout and ask the user before
making design choices; the WSL and Windows copies may have diverged.

## How the user wants to work

- The user wants to learn to build the engine, not merely receive a finished
  implementation. Explain the purpose of each step, teach the concepts, and
  guide them through writing and testing small pieces themselves.
- The user explicitly said: "just walk me through it for now and I will
  manually building the parts with your assistance." Do not create large
  components or commit changes on their behalf without checking first.
- The new engine belongs in **canoe-racing**, under `engine/`. The separate
  `dragon-boat/webapp/engine/` is a prototype for reference only. Do not edit
  the prototype. Inspect relevant code before reusing ideas or code.
- The user wants a professional software engineering and data analysis
  workflow: a reproducible build, meaningful tests, evidence-based signal
  processing, explicit assumptions, and incremental validation.
- The immediate topic was getting CMake and the C++ development environment
  running in WSL and understanding a red squiggle under `<optional>`. Help
  verify the environment and build before proposing the next implementation.

## Product and capture context

The app's original purpose is an Xsens DOT capture prototype: the browser,
not the Ubuntu server, connects to the sensor over Web Bluetooth. The browser
collects raw readings and sends acknowledged batches to a Python server. The
server persists sessions in SQLite. A user can also import supported Movella
DOT CSV exports and retrieve or export recorded sessions.

See the repository's [README](README.md) for the actual capture contract,
setup, and hardware-validation status; inspect the code as well. In particular:

- The v1 sample contract uses a session ID and a monotonically increasing
  client `sampleIndex`, separate `deviceTimestamp` and `elapsedMs`, three
  acceleration axes, three gyroscope axes, and optional packet metadata.
- Axes and timestamps may be missing. Missing values must not silently become
  zero; a measured zero is different from an unavailable value.
- For live DOT, `elapsedMs` is browser notification receipt time relative to
  recording start, not the sensor's own elapsed measurement time. The raw
  device timestamp is preserved separately. The README describes the 1 MHz
  device clock, wrap, and import-time reconstruction; verify the precise
  semantics for each source before using it as a time base.
- The repository documents DOT acceleration in m/s² and angular velocity in
  degrees/second and the sensor's body-fixed axis frame. A sensor axis is not
  automatically a boat- or world-frame axis. Validate placement, orientation,
  gravity and the intended interpretation before making physical claims.
- A Windows/Edge sensor probe and short capture are documented in the README.
  That is not proof of iPhone/Bluefy support, complete BLE delivery, accurate
  physical metrics, or correct engine behavior.
- Raw storage and safe upload must remain independent of analysis. Processing
  must not silently discard or alter the durable raw recording.

Useful current entry points: `app.py`, `storage.py`, `contract.py`,
`dot_export.py`, `web/app.js`, `web/`, `tests/`, and the repository README.
Inspect the current versions rather than assuming old descriptions remain
accurate.

## Engine objectives agreed with the user

The engine must be implemented in C++. The longer-term goal is to provide a
smoothed signal and meaningful stroke metrics both:

1. **Live**, as samples arrive during a recording, with a tolerated delay of
   up to approximately **5 seconds**.
2. **Offline/post-processing**, for recordings imported from a sensor used
   without an internet connection and for saved-session analysis.

The user suggested a modular processing core with separate live and offline
data-feeding adapters. That is a useful direction, not yet a fixed interface
or deployment decision. They chose the earlier **Path B**: an initial live
streaming-capable approach with automatic filter cutoff, later improved toward
the more robust/optimized Path C. Do not postpone the auto-cutoff requirement
indefinitely or treat offline support as optional.

The requested processing capabilities are:

1. Denoise with a Butterworth filter. Select a cutoff automatically for each
   session using FFT and power spectral density, because conditions, equipment,
   and athletes vary.
2. Detect ACC-Y zero crossings accurately enough to analyze acceleration and
   deceleration phases. The prototype's positive/negative half-cycle model is
   a starting hypothesis, not a validated biomechanical definition.
3. Identify complete strokes and exclude incomplete strokes and non-stroking
   periods (including idle time at the beginning/end and mid-session breaks)
   from aggregate stroke calculations.
4. Compute the requested metrics below and eventually show them with the
   waveform. The user wants to highlight a portion of a waveform and obtain
   metrics for the selected portion, in both capture and session history views.
   The interface already has analysis-oriented controls, but the engine is not
   yet integrated.

### Requested metrics

- **Overall:** stroke count and average phase durations.
- **Acceleration phase:** duration; ACC-Y positive peak; time to that peak as
  a percentage of the acceleration phase; rate of acceleration development
  (RAD = ACC-Y positive peak / time to peak); change in velocity from the
  ACC-Y acceleration integral; mean absolute change (MAC) of ACC-X, GYR-X,
  GYR-Y and GYR-Z.
- **Deceleration phase:** duration; ACC-Y negative peak; time to that peak as a
  percentage of the deceleration phase; change in velocity from the ACC-Y
  deceleration integral; MAC of ACC-X, GYR-X, GYR-Y and GYR-Z.
- **Complete stroke phase:** GYR-X positive and negative peaks; MAC of ACC-X,
  GYR-X, GYR-Y and GYR-Z.
- Show MACs for the selected axis. Clarify exact display/aggregation behavior
  with the user before connecting the UI.

The prototype analysis used MAC as
`sum(abs(x[i] - x[i-1])) / (n - 1)` for `n >= 2`. The user supplied a formula
image; compare against that image and the prototype before treating the exact
boundary behavior and units as final. MAC is unavailable for fewer than two
valid points; a missing result is not the same as zero.

## Agreed inputs and placeholder settings

- User stated acceleration units are **m/s²** and gyroscope units are
  **degrees/second**.
- The intended sensor sampling rate is **60 Hz**. Verify the actual rate,
  timing stability, and the rate of each imported source rather than assuming
  every file or notification is exactly 60 Hz. The processing configuration
  should be fully configurable.
- A **3-second buffer** was suggested only as a temporary placeholder; the
  user was unsure how much history would be needed. It has not been validated
  against the 5-second latency allowance, frequency resolution, pauses, stroke
  durations, or offline analysis.
- Existing numeric cutoff and detection defaults in the scaffold are
  placeholders, not experimentally validated recommendations.

## What exists in this checkout

At the time this handoff was written, the Windows checkout contained:

- `engine/src/core/types.h`: proposed structs including `SamplePacket`,
  `ProcessingConfig`, `PeakInfo`, `ZeroCrossing`, `PhaseMetrics`,
  `StrokeMetrics`, `MetricsUpdate`, and `PhaseState`.
- `engine/CMakeLists.txt`: C++17 project configuration and subdirectories.
- `engine/src/CMakeLists.txt`: an interface target for the header.
- `engine/tests/CMakeLists.txt` and `engine/tests/test_core_types.cpp`: an
  initial smoke-test executable.
- `engine/.gitignore` and `engine/README.md`.

These are **scaffolding, not a completed or validated engine**. The engine
README currently describes several components as though they exist; the
circular buffer, Butterworth implementation, FFT/PSD cutoff selection, stroke
segmentation, metric calculations, and app integration are not implemented
by this scaffold. Do not infer completion from that README.

The prior assistant created the scaffold and committed it despite the user's
preference to build it manually. The user has also edited `types.h`; preserve
their work. Check `git status` in the active WSL checkout before any changes.
The last Windows commit observed while preparing this handoff was `059f9c3`;
the WSL checkout may differ. Do not assume that ignored local databases,
`.env` files, sensor exports, or other untracked files were copied by Git.

### Build status and likely issues to investigate

The earlier assistant did **not** successfully build or run the C++ tests:
CMake was not on the Windows terminal's PATH at that time. The previous claim
that the setup was production-ready was premature. Check actual WSL tools and
configuration first; do not assume CMake or a compiler is installed there.

Specific things worth verifying together:

- `engine/src/CMakeLists.txt` adds the engine directory as an include
  directory, while the test includes `"engine/core/types.h"` and the header
  resides under `engine/src/core/types.h`. These paths appear inconsistent.
- `enable_testing()` is currently in the tests subdirectory. Verify whether
  running CTest from the top-level build directory discovers the test; zero
  discovered tests is not a successful test run.
- `types.h` uses `std::abs` without directly including `<cmath>`. Test a
  standalone include on the selected compiler instead of relying on
  transitive includes.
- Tests use `assert`, which may be disabled in builds defining `NDEBUG`, and
  much of the test currently checks struct setup rather than computed
  behavior.
- The current CMake files apply optimization and warnings-as-errors globally,
  including debug builds. Discuss build types and target-scoped settings before
  making broader changes.
- A red squiggle under `<optional>` does not by itself prove the C++ standard
  is too old: it could also be missing compiler discovery, include paths, or
  extension configuration. `std::optional` is standard C++17. Check the
  actual VS Code diagnostic and WSL C++ extension configuration.

Use the smallest build/test reproduction first, explain results and guide the
user through fixes. For example, from the WSL clone's repository root:

```bash
cmake --version
g++ --version
cmake -S engine -B engine/build
cmake --build engine/build
ctest --test-dir engine/build --output-on-failure
```

Confirm that CTest actually lists and executes the expected test. If tools
are missing, installation discussed with the user was:

```bash
sudo apt update
sudo apt install cmake build-essential
```

Do not claim these commands were executed successfully unless verified in WSL.
For VS Code, select the top-level `engine/CMakeLists.txt`, not a vendored
library's CMake file or the prototype project, and select a WSL compiler.

## Current type-design caveats

`types.h` is a draft and should not be treated as an established scientific
or ingestion contract. Discuss changes with the user as teaching exercises:

- `SamplePacket` only has a single required integer `timestamp_ms` and required
  numeric axes, whereas the app contract preserves original device timestamps,
  nullable elapsed time, and nullable axes. Define an explicit mapping and gap
  policy rather than losing information or replacing missing values with zero.
  A `uint32_t` sample index is also narrower than the server's allowed range.
- The validation thresholds (currently ±200 m/s² and ±2000 degrees/second)
  are not established sensor limits. Verify authoritative documentation and
  distinguish malformed data from physical plausibility; don't silently drop
  valid samples based on invented thresholds.
- Several primitive fields can be left uninitialized under default
  initialization. Missing or undefined metrics require an explicit
  representation, not arbitrary numbers.
- A current phase cannot generally have a known percentage of its final
  duration before its ending boundary is known. Any forecast must be clearly
  identified and validated or omitted.
- A complete stroke consists of acceleration and deceleration phases, not
  three sequential phases. The positive peak is generally *within* the
  positive phase, not necessarily at its ending zero crossing. Define how
  fractional crossing times and peak positions are represented.
- RAD and integration must use consistent, documented time units. Integrating
  m/s² over seconds yields m/s; dividing by milliseconds without conversion
  gives a different scale. If peak time is zero or data is missing, represent
  the result as unavailable and explain why.
- The types do not yet explicitly represent all requested outputs, notably
  full-stroke GYR-X positive/negative peaks and valid aggregate counts.

## Scientific and engineering decisions still open

- **Automatic cutoff:** FFT/PSD can inform a cutoff, but a spectral peak or a
  fixed 10% power threshold does not automatically identify noise or prove an
  optimal cutoff. Establish and validate a selection method, minimum usable
  active-data duration, sample-rate/Nyquist constraints, PSD windowing and
  frequency resolution. If there is not enough usable active data, explicitly
  report that analysis is not ready rather than presenting a guessed result as
  optimal. Early idle time is not necessarily representative.
- **Live versus offline:** A causal filter has phase delay; an offline
  zero-phase filter can behave differently and requires future samples.
  Specify whether the two modes intentionally match, or clearly report
  differences. Include filter startup, boundary effects, windowing,
  recalibration, data gaps, and total latency in tests.
- **Segmentation and validity:** Specify crossing interpolation, hysteresis,
  noise rejection, pauses and incomplete cycles. Work with the user to define
  what is excluded and what happens when a selected range cuts through a
  stroke. Zero crossings alone can count noise or rest as strokes.
- **Timing:** Determine which time base is suitable for live analysis versus
  imported data. Handle timestamp wrap, missing samples, irregular intervals,
  BLE loss and discontinuities explicitly; client notification indices do not
  prove complete sensor delivery.
- **Coordinate frame:** Establish sensor mounting/orientation and whether
  acceleration includes gravity before interpreting ACC-Y integrals as changes
  in physical velocity. Do not claim biomechanical validity without evidence.
- **Integration:** No engine-to-web transport or C++ library binding has been
  selected. Consider simplicity, bounded memory, error handling, and preserving
  raw upload reliability. Do not introduce WebSockets, native bindings, or
  external dependencies merely because a previous draft proposed them.
- **Measurement validation:** Use synthetic signals with analytically known
  values and independently reviewed/labelled recordings, then compare live
  and offline results under explicitly stated conditions. Agreement with the
  old prototype alone does not establish correctness. Benchmark actual
  end-to-end delay and resource use on target hardware.

The old session plans proposed precise FFT thresholds, tiny latency numbers,
warmup behavior, and pocketfft reuse without sufficient validation; treat those
as exploratory ideas, not requirements or measured results. Libraries in the
separate prototype are not automatically available or approved dependencies in
this repository.

## Suggested immediate sequence for the next assistant

1. Confirm this is the WSL **canoe-racing** checkout and check the Git status,
   branch and relevant files. Avoid overwriting user's work.
2. Help the user verify their WSL compiler, CMake, VS Code WSL connection,
   CMake project selection and exact `<optional>` diagnostic.
3. Reproduce the current configure/build/test behavior; explain and guide
   targeted repairs together. Do not declare success when no tests ran.
4. Review the initial sample contract with the user, including timestamps,
   missing values, units and gaps. Separate confirmed requirements from
   assumptions.
5. Agree on and teach one small first component and its tests. A bounded
   buffer was suggested, but it is not mandatory if input contract or build
   correctness is the better next step. Do not create the next component
   without the user participating.
6. Grow toward a shared live/offline processing core, configurable Butterworth
   filter and evidence-based per-session cutoff, followed by segmentation and
   metrics, synthetic and real-data validation, then UI integration.

## Previous battery diagnosis: correction

Battery is separate from the present engine work. A previous assistant claimed
that the sensor definitively has no battery service after Web Bluetooth
enumerated two services. That conclusion was **not established**: Web
Bluetooth only exposes services authorized by the chooser, so enumeration
does not necessarily show the whole GATT tree. The later change removed the
battery service from `optionalServices` while code still tries to access it,
which can prevent access even if the service exists. Earlier UUID and
hardware-limitation assertions also need authoritative verification. The
identify button was reported by the user to work. Do not change battery code
as part of engine work unless the user asks.

## Operational boundaries

- No remote deployment, public endpoint, or remote server changes without
  explicit user approval.
- Do not commit credentials or secrets. Treat `.env`, local databases and
  sensor recordings as potentially private.
- Do not claim device/browser tests, timing performance, stroke accuracy, or
  production readiness without actual evidence.
- Explain significant decisions and preserve raw data, missing values, and
  uncertainty.
