import math
import uuid
from datetime import date


MAX_BATCH_SAMPLES = 50
MAX_SAMPLE_INDEX = 2**63 - 1
MEASUREMENT_FIELDS = (
    "accelerationUnit",
    "gyroscopeUnit",
    "axisConvention",
    "deviceTimestampUnit",
    "deviceTimestampMeaning",
    "elapsedMsMeaning",
)


class ContractError(ValueError):
    pass


def validate_athlete_payload(payload):
    payload = _require_object(payload, "request")
    if set(payload) != {"name"}:
        raise ContractError("request must contain only name")
    name = payload["name"]
    if not isinstance(name, str):
        raise ContractError("name must be a string")
    name = name.strip()
    if not name or len(name) > 80:
        raise ContractError("name must be between 1 and 80 characters")
    return {"name": name}


def validate_session_query(query):
    allowed = {"athleteId", "fromDate", "toDate"}
    if set(query) - allowed:
        raise ContractError("session query contains unsupported fields")

    athlete_id = query.get("athleteId")
    if athlete_id:
        try:
            athlete_id = str(uuid.UUID(athlete_id))
        except ValueError as exc:
            raise ContractError("athleteId must be a UUID") from exc
    else:
        athlete_id = None

    dates = {}
    for field in ("fromDate", "toDate"):
        value = query.get(field)
        if value in (None, ""):
            dates[field] = None
            continue
        if not isinstance(value, str) or len(value) != 10:
            raise ContractError(f"{field} must use YYYY-MM-DD format")
        try:
            parsed = date.fromisoformat(value)
        except ValueError as exc:
            raise ContractError(f"{field} must use YYYY-MM-DD format") from exc
        if parsed.isoformat() != value:
            raise ContractError(f"{field} must use YYYY-MM-DD format")
        dates[field] = value
    if dates["fromDate"] and dates["toDate"]:
        if dates["fromDate"] > dates["toDate"]:
            raise ContractError("fromDate must not be after toDate")
    return {"athleteId": athlete_id, **dates}


def _is_finite_number(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    if isinstance(value, int):
        return abs(value) <= 1.7976931348623157e308
    return math.isfinite(value)


def _require_object(value, name):
    if not isinstance(value, dict):
        raise ContractError(f"{name} must be an object")
    return value


def validate_session_payload(payload):
    payload = _require_object(payload, "request")
    allowed = {
        "schemaVersion",
        "source",
        "measurementSemantics",
        "sensorName",
        "firmwareVersion",
        "productCode",
    }
    if set(payload) - allowed:
        unsupported = sorted(set(payload) - allowed)
        raise ContractError(
            f"request contains unsupported fields: {', '.join(unsupported)}"
        )
    if type(payload.get("schemaVersion")) is not int or payload["schemaVersion"] != 1:
        raise ContractError("schemaVersion must be 1")
    if not isinstance(payload.get("source"), str) or payload["source"] not in {
        "simulation",
        "xsens-dot",
    }:
        raise ContractError("source must be simulation or xsens-dot")

    semantics = _require_object(
        payload.get("measurementSemantics"), "measurementSemantics"
    )
    if set(semantics) != set(MEASUREMENT_FIELDS):
        raise ContractError(
            "measurementSemantics must declare units and axis convention"
        )
    for field in MEASUREMENT_FIELDS:
        value = semantics[field]
        if not isinstance(value, str) or not value.strip() or len(value) > 80:
            raise ContractError(f"measurementSemantics.{field} must be a short string")

    metadata = {}
    for field in ("sensorName", "firmwareVersion", "productCode"):
        value = payload.get(field)
        if value is not None and (
            not isinstance(value, str) or len(value) > 120
        ):
            raise ContractError(f"{field} must be a string of at most 120 characters")
        metadata[field] = value

    return {
        "schemaVersion": 1,
        "source": payload["source"],
        "measurementSemantics": {
            field: semantics[field] for field in MEASUREMENT_FIELDS
        },
        **metadata,
    }


def validate_batch_payload(payload):
    payload = _require_object(payload, "request")
    if set(payload) != {"batchId", "samples"}:
        raise ContractError("request must contain only batchId and samples")

    batch_id = payload["batchId"]
    if not isinstance(batch_id, str):
        raise ContractError("batchId must be a UUID")
    try:
        canonical_batch_id = str(uuid.UUID(batch_id))
    except ValueError as exc:
        raise ContractError("batchId must be a UUID") from exc

    samples = payload["samples"]
    if not isinstance(samples, list) or not samples:
        raise ContractError("samples must be a non-empty array")
    if len(samples) > MAX_BATCH_SAMPLES:
        raise ContractError(f"a batch may contain at most {MAX_BATCH_SAMPLES} samples")

    normalized = []
    previous_index = -1
    for position, item in enumerate(samples):
        item = _require_object(item, f"samples[{position}]")
        allowed = {
            "sampleIndex",
            "deviceTimestamp",
            "elapsedMs",
            "acceleration",
            "gyroscope",
            "packetMetadata",
        }
        required = allowed - {"packetMetadata"}
        if not required.issubset(item) or set(item) - allowed:
            raise ContractError(f"samples[{position}] has an invalid shape")

        sample_index = item["sampleIndex"]
        if (
            type(sample_index) is not int
            or sample_index < 0
            or sample_index > MAX_SAMPLE_INDEX
        ):
            raise ContractError(f"samples[{position}].sampleIndex must be a valid index")
        if sample_index <= previous_index:
            raise ContractError("sampleIndex values must be strictly increasing")
        previous_index = sample_index

        device_timestamp = item["deviceTimestamp"]
        if device_timestamp is not None and not (
            isinstance(device_timestamp, str) and len(device_timestamp) <= 128
        ) and not _is_finite_number(device_timestamp):
            raise ContractError(
                f"samples[{position}].deviceTimestamp must be a number, string, or null"
            )

        elapsed_ms = item["elapsedMs"]
        if elapsed_ms is not None and (
            not _is_finite_number(elapsed_ms) or elapsed_ms < 0
        ):
            raise ContractError(
                f"samples[{position}].elapsedMs must be a non-negative number or null"
            )

        axes = {}
        for field in ("acceleration", "gyroscope"):
            axis_values = _require_object(item[field], f"samples[{position}].{field}")
            if set(axis_values) != {"x", "y", "z"}:
                raise ContractError(
                    f"samples[{position}].{field} must contain x, y, and z"
                )
            for axis in ("x", "y", "z"):
                value = axis_values[axis]
                if value is not None and not _is_finite_number(value):
                    raise ContractError(
                        f"samples[{position}].{field}.{axis} must be finite or null"
                    )
            axes[field] = {axis: axis_values[axis] for axis in ("x", "y", "z")}

        packet_metadata = item.get("packetMetadata")
        if packet_metadata is not None and not isinstance(packet_metadata, dict):
            raise ContractError(
                f"samples[{position}].packetMetadata must be an object or null"
            )

        normalized.append(
            {
                "sampleIndex": sample_index,
                "deviceTimestamp": device_timestamp,
                "elapsedMs": (
                    None if elapsed_ms is None else float(elapsed_ms)
                ),
                "acceleration": axes["acceleration"],
                "gyroscope": axes["gyroscope"],
                "packetMetadata": packet_metadata,
            }
        )

    return {"batchId": canonical_batch_id, "samples": normalized}


def validate_completion_payload(payload):
    payload = _require_object(payload, "request")
    if set(payload) != {"expectedSampleCount", "athleteId", "note"}:
        raise ContractError(
            "request must contain expectedSampleCount, athleteId, and note"
        )
    count = payload["expectedSampleCount"]
    if type(count) is not int or count < 0 or count > MAX_SAMPLE_INDEX + 1:
        raise ContractError("expectedSampleCount must be a non-negative integer")
    athlete_id = payload["athleteId"]
    if not isinstance(athlete_id, str):
        raise ContractError("athleteId must be a UUID")
    try:
        athlete_id = str(uuid.UUID(athlete_id))
    except ValueError as exc:
        raise ContractError("athleteId must be a UUID") from exc
    note = payload["note"]
    if not isinstance(note, str) or len(note) > 1000:
        raise ContractError("note must be a string of at most 1000 characters")
    return {
        "expectedSampleCount": count,
        "athleteId": athlete_id,
        "note": note.strip(),
    }


def validate_dot_csv_import_payload(payload):
    payload = _require_object(payload, "request")
    if set(payload) != {"athleteId", "note", "csvText"}:
        raise ContractError("request must contain athleteId, note, and csvText")

    athlete_id = payload["athleteId"]
    if not isinstance(athlete_id, str):
        raise ContractError("athleteId must be a UUID")
    try:
        athlete_id = str(uuid.UUID(athlete_id))
    except ValueError as exc:
        raise ContractError("athleteId must be a UUID") from exc

    note = payload["note"]
    if not isinstance(note, str) or len(note) > 1000:
        raise ContractError("note must be a string of at most 1000 characters")

    csv_text = payload["csvText"]
    if not isinstance(csv_text, str) or not csv_text.strip():
        raise ContractError("csvText must be a non-empty string")
    try:
        csv_text.encode("utf-8")
    except UnicodeEncodeError as exc:
        raise ContractError("csvText must contain valid Unicode text") from exc

    return {
        "athleteId": athlete_id,
        "note": note.strip(),
        "csvText": csv_text,
    }
