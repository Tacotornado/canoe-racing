# Xsens DOT live-capture prototype

This repository contains a small, single-process web prototype for testing the capture-to-server path. It uses Python's standard-library HTTP server and a durable SQLite database; there are no Python package dependencies. The phone/browser connects to the sensor. The server does not use Bluetooth.

## Current milestone status

The app implements both a visibly labeled synthetic capture path and a Web Bluetooth adapter based on the official Xsens specification. It creates a session, streams samples, uploads acknowledged batches, completes a session, and retrieves it from SQLite.

**The desktop Edge physical probe and one short live recording have been tested with a physical XS-T02 sensor.** The intended iPhone/Bluefy combination remains untested. The adapter follows the official *Movella DOT BLE Service Specification*, document XD0506P revision C (July 2023): configuration service `0x1000`, measurement service `0x2000`, control characteristic `0x2001`, and medium-payload characteristic `0x2003`. The browser picker filters by observed `Movella Dot`/`Movella DOT` and `Xsens Dot`/`Xsens DOT` advertised-name prefixes, then validates the selected device's XS-T01/XS-T02 product code and reads device information. It enables notifications before starting measurement, requests Rate quantities mode 21, and sends the documented stop action. The prominent simulator path is synthetic and cannot be mistaken for real sensor data.

The user-supplied *Movella DOT User Manual* XD0502P revision A (July 2023) confirms that the sensor frame is right-handed and body-fixed; Figure 12 depicts +X up, +Y left, and +Z outward from the shown sensor face. It defines `SampleTimeFine` as a 1 MHz device-local clock that begins at power-on and wraps; the adapter preserves the four timestamp bytes as hex and does not convert them to elapsed time. The BLE specification identifies acceleration in `m/s^2`, angular velocity in `dps` (degrees per second), the four-byte timestamp field in microseconds, and little-endian fields. `elapsedMs` for DOT samples is the browser-monotonic receipt time relative to recording start.

The reported sensor is XS-T02 firmware 3.0.0. The supplied 2023.6 release notes confirm firmware 3.0.0 is compatible with v1/v2 sensor hardware, but also state that older SDKs/apps are no longer backward-compatible and report small packet loss during streaming on firmware 3.0.0 and below. A successful browser probe now enables normal session capture for firmware 3.0.0 only after valid mode-21 notifications and a written stop have been observed in that browser. The confirmation is persisted in browser local storage, so reload requires the probe only once. This does not prove sample-loss-free streaming or mobile support. The intended iPhone/Bluefy/iOS 27.2.1 combination remains untested.

## Data contract v1

The athlete selector is a convenience label, not authentication: anyone with access to this prototype can select or add a name. Do not treat athlete names as private or use this as an access-control boundary.

`POST /api/sessions` creates a session with `schemaVersion: 1`, a `source` (`simulation` or `xsens-dot`), and required `measurementSemantics` strings for acceleration units, gyroscope units, axis convention, device-timestamp unit/meaning, and elapsed-time meaning. The simulator uses `"unverified"` sensor units and `"unavailable"` device timestamps. DOT sessions use values documented in XD0506P and the user manual's sensor-frame diagram.

Each sample has:

- `sampleIndex`: zero-based, monotonically increasing client index within the session.
- `deviceTimestamp`: original device value as a number, string, or `null`; it is not interpreted as elapsed time. The DOT adapter retains the four timestamp bytes verbatim as a hex string.
- `elapsedMs`: nullable recording-relative time. For DOT, this is the monotonic browser time when a notification arrives relative to measurement start; it is not inferred from the sensor timestamp.
- `acceleration` and `gyroscope`: `{x, y, z}`, each axis a finite number or `null`. `null` means unavailable; zero is a measured zero.
- Session metadata also retains the advertised sensor name, firmware version, and documented product code when available.
- Optional `packetMetadata` for diagnostic packet details. DOT samples include payload mode 21 and the 40-byte notification length.

DOT uses the documented Rate quantities mode because it includes timestamp, calibrated acceleration, and angular velocity without requiring the SDK-only high-fidelity payload. The 28-byte data structure is read from the 40-byte medium notification; the twelve reserved trailing bytes must be zero. Decoding uses little-endian 32-bit floats and rejects malformed/non-finite frames.

The history page can import the Movella DOT CSV layout present in the supplied export: its metadata preamble and exact `PacketCounter,SampleTimeFine,Euler_X,...,Gyr_Z` columns are checked, and other layouts are rejected rather than guessed. The import stores the sensor `PacketCounter` and Euler values as packet metadata, keeps blank axis fields as `null`, and assigns contiguous `sampleIndex` values by exported row order. It retains `DeviceTag`, firmware/app versions, and the original `StartTime`. Imported session `createdAt` uses the timestamp and timezone in `StartTime`; `completedAt` is derived by adding elapsed time computed from successive 1 MHz `SampleTimeFine` values (including the documented 32-bit wrap) to that start. Packet-counter gaps are retained and reported; they do not get replaced with synthetic samples. Import requests are limited to 10 MiB and 100,000 samples. Repeating an identical CSV import for the same athlete and note returns the same saved session.

Samples are sent to `POST /api/sessions/{id}/batches` in batches of at most 50, each with a UUID `batchId`. The client keeps unsent samples in IndexedDB (bounded at 2,000), persists an in-flight batch ID before upload, retries it safely, serializes flushes, and removes local samples only after server acknowledgement. The server validates the contract, persists samples and the batch record in one SQLite transaction, then acknowledges the batch. SQLite uses WAL journaling and full synchronization for durable commits. A uniqueness constraint prevents duplicate `(session_id, sample_index)` rows; replaying the same batch ID and body is idempotent. Batch indices must advance; gaps are reported, not silently filled. `POST /api/sessions/{id}/complete` requires the expected sample count and refuses to complete a session with missing samples. It also requires an existing `athleteId` and accepts an optional note (up to 1,000 characters). On successful completion, the server records the athlete, note, and UTC completion date/time atomically with the completed status. `GET /api/sessions/{id}` returns the saved session and ordered raw samples.

The acceleration and gyroscope charts show X, Y, and Z axes with consistent per-axis colors. Each chart has an independent axis selector and range navigator: drag the highlighted range to scroll through the recording, resize either end to zoom, or choose **Latest** to follow live samples. The full chart history for the current/retrieved session is kept in browser memory; long recordings therefore use more browser memory. This display is separate from the durable upload queue and server-side sample store. A browser restart restores queued samples. The DOT manual notes that the sensor can continue streaming after BLE disconnect. For a documented firmware, the app flags an interrupted stream and offers a stop command after reconnecting; otherwise, use the official DOT app. An interrupted recording remains incomplete and cannot be finalized. Client `sampleIndex` numbers notifications received by the browser; it is not a sensor packet counter and cannot by itself prove that the BLE stream had no dropped packets.

Before the firmware 3.0.0 experimental probe sends its start command, it stores a recovery reminder in browser local storage. If stop is not confirmed or the page is closed, the reminder is restored on reload and blocks new recordings and probes until the user stops the sensor with the official DOT app and confirms it in the page. A successful stop command clears the reminder. This is a conservative recovery aid, not sensor-state verification.

The simulator's axis values are arbitrary synthetic values. They do not represent DOT measurements and have no physical units or sensor coordinate frame.

## Run locally

Requires Python 3.11 or newer. From the repository root:

```powershell
python migrate.py
python app.py
```

Open <http://127.0.0.1:8000>. Select or add an athlete, start a simulated recording, stop it, wait for the server acknowledgement, add an optional note above **Finalize saved session**, then finalize. Use **Session history** to filter completed sessions and load their raw samples. The default database is `data/captures.sqlite3`; set `DATABASE_PATH` to use another file. By default the local server binds only to `127.0.0.1`.

Run tests:

```powershell
python -m unittest discover -s tests -v
```

The tests cover contract validation, null-versus-zero values, invalid/non-finite values, request-size limits, batch size and ordering, idempotency, gaps, completion, and retrieval after reopening the database. The protocol decoder fixture can be checked in a browser at <http://127.0.0.1:8000/tests/protocol_test.html>; it verifies the documented packet structure with generated bytes, not a real DOT packet.

## API

| Method and path | Behavior |
| --- | --- |
| `GET /healthz` | Process health check. |
| `GET /api/athletes` | List athletes available to the shared selector. |
| `POST /api/athletes` | Add an athlete by name; names are trimmed and case-insensitive duplicates are rejected. |
| `POST /api/sessions` | Create a recording session; returns `201` and the session metadata. |
| `POST /api/sessions/import` | Validate and atomically save a supported Movella DOT CSV with athlete and optional note; returns `201`, or `200` for an idempotent retry. |
| `POST /api/sessions/{id}/batches` | Validate and durably accept an idempotent batch; returns accepted count and gaps. |
| `POST /api/sessions/{id}/complete` | Complete only if sample indices match `expectedSampleCount`; requires `athleteId` and accepts `note`. |
| `GET /api/sessions?athleteId=…&fromDate=YYYY-MM-DD&toDate=YYYY-MM-DD` | List up to 100 completed sessions filtered by athlete and/or inclusive UTC dates. |
| `GET /api/sessions/{id}` | Return session status, athlete, note, completion time, gaps, and samples ordered by `sampleIndex`. |
| `GET /api/sessions/{id}/export.csv` | Download session metadata and raw samples as UTF-8 CSV. |

Batch requests are limited to 256 KiB and 50 samples. CSV import requests are limited to 10 MiB and 100,000 samples. Invalid requests return `400`, missing sessions or athletes `404`, state/index/name conflicts `409`, and database errors `503`. The history page displays completion timestamps in the browser's local time; its date filters use UTC calendar dates.

Session history provides an **Export CSV** download for each completed session. The CSV repeats session metadata on each sample row, includes measurement units and timestamp semantics, and serializes packet metadata as JSON. Imported DOT app/start-time and packet-counter-gap metadata are also retained in the export. Unavailable values are written as `null`, distinct from measured zero. Text cells that could be interpreted as spreadsheet formulas are prefixed with an apostrophe.

## Docker

Copy `.env.example` to `.env` if you want to change the local port, then run:

```powershell
docker compose up --build
```

The app is bound to `127.0.0.1` on the host (default port 8000), applies SQL migrations at startup, and stores the database in the persistent `capture-data` Docker volume. To stop it, use `docker compose down`; the named volume remains. To remove captured data, explicitly remove that volume only after making any required backup.

For a consistent backup, stop the app before copying the database and its SQLite WAL state, or use SQLite's online backup API. Do not copy only the main database file while the app is writing. SQLite is appropriate for this single-instance prototype; do not run multiple app replicas against this file.

This compose configuration is for local development only. Do not expose its unauthenticated API publicly. A remote deployment requires an approved private network/access-control setup and a trusted HTTPS origin for mobile browser BLE. No remote server changes or deployment have been made.

Environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_PATH` | `data/captures.sqlite3` | SQLite database file path. |
| `APP_HOST` | `127.0.0.1` | Bind address; Docker sets this to `0.0.0.0` inside its private container. |
| `PORT` | `8000` | App listen port. |
| `HTTP_PORT` | `8000` | Host loopback port published by Compose. |
| `LOG_LEVEL` | `INFO` | Python server logging level. |

## Browser and device validation

Observed physical validation on 2026-12-01:

- Edge on Windows discovered `Movella Dot D4:22:CD:00:30:3D`, connected, and read product code `XS-T02` and firmware `3.0.0`.
- The guarded experimental probe decoded 277 Rate quantities notifications and wrote the stop command; BLE remained connected.
- After a successful probe run, a short normal capture recorded 772 browser notifications. The server acknowledged all 772 samples with zero pending.
- The server returned the completed session and all 772 raw samples through the API. The validation session ID was `e2f89a59-21f3-4853-9842-0ddbafea7db4`.
- This evidence establishes the current Windows/Edge BLE path and revision-C mode-21 decoding for this sensor. It does not establish iPhone/Bluefy support, a sample-loss-free sensor stream, or correctness against a trusted export.

Web Bluetooth availability is browser- and secure-context-dependent. `localhost` is generally treated as a secure context for local development, but that does not establish support on the intended phone/browser. A remote phone needs an HTTPS origin and a browser that supports Web Bluetooth. Bluefy or another intended iOS browser must be tested directly. The page reports browser API capability, but a desktop result does not establish mobile BLE support.

Before physical capture can be enabled for the reported device, resolve:

1. Provide an updated BLE service specification or SDK reference confirming that XD0506P revision C's control command and Rate quantities mode 21 payload still apply to XS-T02 firmware 3.0.0. The supplied 2023.6 release notes confirm the sensor hardware compatibility but not these byte-level details.
2. Test the intended iPhone/Bluefy/iOS 27.2.1 directly. The app must be served from an appropriate trusted HTTPS origin; desktop support is not evidence of phone support.
3. Record a short real session and compare decoded values, axis directions, timestamps, sample rate, and gaps against a trusted DOT export. Firmware 3.0.0 release notes list small packet loss during streaming; client sample indices alone cannot establish sensor-level completeness.

The five-second probe provides a compatibility signal: a valid decoded notification and a written stop command. It does not save a session or verify sample completeness. Physical Edge/Desktop validation now confirms 277 decoded probe notifications and a 772-sample completed recording for this XS-T02. Current generated decoder fixtures cover packet structure; iPhone/Bluefy, trusted-export comparison, and final sample-loss analysis remain required.

## Project plan and known limits

1. Implement and test the versioned session/sample API and durable storage. **Complete.**
2. Add the bounded live waveform, durable client queue, acknowledgements, retry, and saved-session retrieval. **Implemented; synthetic end-to-end path is tested.**
3. Add the protocol decoder and explicit BLE connect/start/notify/stop flow using the official XD0506P revision C specification. **Normal recording is enabled for documented firmware 2.x; firmware 3.0.0 has a separate experimental five-second probe, pending byte-level compatibility confirmation. Generated packet fixture is tested.**
4. Validate on the intended phone and real DOT, inspect the recording, and document gaps and rate. **Desktop Edge/DOT validation is complete for XS-T02 firmware 3.0.0; iPhone/Bluefy remains untested and is required before accepting the full physical-capture milestone.**

No athlete authentication, stroke detection, cadence, metrics, or historical analytics are included. The athlete selector is only a shared name label; the history page provides basic completed-session lookup, not analytics. After the capture milestone passes, the next smallest step is to define required metrics and compare incremental live analysis with batch analysis on the same saved sensor recording.

## Official references

- [Xsens DOT product and BLE specifications](https://www.xsens.com/wearables/xsens-dot)
- [Movella DOT BLE Service Specification XD0506P (revision C, July 2023)](https://www.xsens.com/hubfs/Downloads/Manuals/Xsens%20DOT%20BLE%20Services%20Specifications.pdf)
- [Movella DOT release notes and change logs](https://base.xsens.com/article?article=Movella-DOT-Release-Notes-and-Change-Logs&lang=en_US)
- [Xsens software and documentation downloads](https://www.xsens.com/support/software-documentation)
