import csv
import io
import math
import re
from datetime import datetime, timedelta, timezone

from contract import ContractError


DOT_EXPORT_COLUMNS = (
    "PacketCounter",
    "SampleTimeFine",
    "Euler_X",
    "Euler_Y",
    "Euler_Z",
    "Acc_X",
    "Acc_Y",
    "Acc_Z",
    "Gyr_X",
    "Gyr_Y",
    "Gyr_Z",
)
MAX_DOT_EXPORT_SAMPLES = 100_000
SAMPLE_TIME_MODULUS = 2**32
MEASUREMENT_SEMANTICS = {
    "accelerationUnit": "m/s^2",
    "gyroscopeUnit": "degrees per second",
    "axisConvention": "right-handed sensor body frame; +X up, +Y left, +Z outward",
    "deviceTimestampUnit": "microseconds",
    "deviceTimestampMeaning": "1 MHz device-local clock since power-on; wraps at 2^32 ticks",
    "elapsedMsMeaning": "derived from SampleTimeFine deltas relative to the first exported sample",
}


def _parse_integer(value, field, minimum=0, maximum=None):
    value = value.strip()
    if len(value) > 20 or not re.fullmatch(r"\d+", value):
        raise ContractError(f"{field} must be a non-negative integer")
    number = int(value)
    if number < minimum or (maximum is not None and number > maximum):
        raise ContractError(f"{field} is outside the supported range")
    return number


def _parse_number(value, field):
    value = value.strip()
    if not value:
        return None
    try:
        number = float(value)
    except ValueError as exc:
        raise ContractError(f"{field} must be numeric or blank") from exc
    if not math.isfinite(number):
        raise ContractError(f"{field} must be finite")
    return number


def _parse_start_time(value):
    match = re.fullmatch(
        r"(\d{4}-\d{2}-\d{2})_(\d{2}:\d{2}:\d{2})_(\d{3}) GMT([+-])(\d{1,2})(?::?(\d{2}))?",
        value.strip(),
    )
    if match is None:
        raise ContractError(
            "StartTime must use the DOT export format YYYY-MM-DD_HH:MM:SS_mmm GMT±H"
        )

    date_part, time_part, millis, sign, hours, minutes = match.groups()
    offset_hours = int(hours)
    offset_minutes = int(minutes or "0")
    if offset_hours > 23 or offset_minutes > 59:
        raise ContractError("StartTime has an invalid GMT offset")

    try:
        local_time = datetime.strptime(
            f"{date_part}_{time_part}_{millis}", "%Y-%m-%d_%H:%M:%S_%f"
        )
    except ValueError as exc:
        raise ContractError("StartTime is not a valid date and time") from exc
    offset = timedelta(hours=offset_hours, minutes=offset_minutes)
    if sign == "-":
        offset = -offset
    return local_time.replace(tzinfo=timezone(offset))


def _utc_iso(value):
    return (
        value.astimezone(timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )


def parse_dot_export_csv(csv_text):
    if not isinstance(csv_text, str):
        raise ContractError("CSV content must be text")

    reader = csv.reader(io.StringIO(csv_text.lstrip("\ufeff"), newline=""), strict=True)
    metadata_rows = {}
    header = None
    try:
        for row in reader:
            if row and row[0].strip() == "PacketCounter":
                header = tuple(cell.strip() for cell in row)
                break
            if len(row) >= 2:
                key = row[0].strip().rstrip(":").strip()
                if key in {"DeviceTag", "FirmwareVersion", "AppVersion", "StartTime"}:
                    if key in metadata_rows:
                        raise ContractError(f"CSV contains duplicate {key} metadata")
                    metadata_rows[key] = row[1].strip()
    except csv.Error as exc:
        raise ContractError(f"CSV is malformed near line {reader.line_num}") from exc

    if header != DOT_EXPORT_COLUMNS:
        raise ContractError(
            "Unsupported DOT CSV columns; expected the Movella DOT export schema "
            "with PacketCounter, SampleTimeFine, Euler, Acc, and Gyr columns"
        )

    device_tag = metadata_rows.get("DeviceTag", "")
    firmware_version = metadata_rows.get("FirmwareVersion", "")
    app_version = metadata_rows.get("AppVersion", "")
    start_time_text = metadata_rows.get("StartTime", "")
    if not device_tag:
        raise ContractError("CSV is missing DeviceTag metadata")
    if len(device_tag) > 120 or len(firmware_version) > 120:
        raise ContractError("device metadata exceeds 120 characters")
    if len(app_version) > 120:
        raise ContractError("AppVersion exceeds 120 characters")
    if not start_time_text:
        raise ContractError("CSV is missing StartTime metadata")
    recording_start = _parse_start_time(start_time_text)

    samples = []
    packet_counter_gaps = []
    previous_counter = None
    previous_time = None
    elapsed_microseconds = 0
    try:
        for row in reader:
            if not row or all(not cell.strip() for cell in row):
                continue
            if len(row) != len(DOT_EXPORT_COLUMNS):
                raise ContractError(
                    f"CSV line {reader.line_num} must contain {len(DOT_EXPORT_COLUMNS)} columns"
                )
            if len(samples) >= MAX_DOT_EXPORT_SAMPLES:
                raise ContractError(
                    f"CSV may contain at most {MAX_DOT_EXPORT_SAMPLES} samples"
                )

            counter = _parse_integer(
                row[0], "PacketCounter", maximum=2**63 - 1
            )
            device_timestamp = _parse_integer(
                row[1], "SampleTimeFine", maximum=SAMPLE_TIME_MODULUS - 1
            )
            if previous_counter is not None:
                if counter <= previous_counter:
                    raise ContractError("PacketCounter values must strictly increase")
                if counter > previous_counter + 1:
                    packet_counter_gaps.append(
                        {
                            "start": previous_counter + 1,
                            "end": counter - 1,
                        }
                    )

                delta_microseconds = (
                    device_timestamp - previous_time
                ) % SAMPLE_TIME_MODULUS
                if delta_microseconds <= 0:
                    raise ContractError("SampleTimeFine values must advance")
                elapsed_microseconds += delta_microseconds

            values = [
                _parse_number(value, f"CSV line {reader.line_num} {column}")
                for column, value in zip(DOT_EXPORT_COLUMNS[2:], row[2:])
            ]
            samples.append(
                {
                    "sampleIndex": len(samples),
                    "deviceTimestamp": device_timestamp,
                    "elapsedMs": elapsed_microseconds / 1000,
                    "acceleration": {
                        "x": values[3],
                        "y": values[4],
                        "z": values[5],
                    },
                    "gyroscope": {
                        "x": values[6],
                        "y": values[7],
                        "z": values[8],
                    },
                    "packetMetadata": {
                        "packetCounter": counter,
                        "euler": {
                            "x": values[0],
                            "y": values[1],
                            "z": values[2],
                        },
                    },
                }
            )
            previous_counter = counter
            previous_time = device_timestamp
    except csv.Error as exc:
        raise ContractError(f"CSV is malformed near line {reader.line_num}") from exc

    if not samples:
        raise ContractError("CSV does not contain any sensor samples")

    recording_end = recording_start + timedelta(
        milliseconds=samples[-1]["elapsedMs"]
    )
    return {
        "createdAt": _utc_iso(recording_start),
        "completedAt": _utc_iso(recording_end),
        "measurementSemantics": MEASUREMENT_SEMANTICS.copy(),
        "metadata": {
            "sensorName": device_tag,
            "firmwareVersion": firmware_version or None,
            "productCode": None,
            "captureMethod": "sensor-csv-import",
            "appVersion": app_version or None,
            "exportStartTime": start_time_text,
            "packetCounterGaps": packet_counter_gaps,
        },
        "packetCounterGaps": packet_counter_gaps,
        "samples": samples,
    }
