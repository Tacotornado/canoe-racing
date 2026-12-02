import csv
import hashlib
import io
import json
import logging
import os
import sqlite3
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from contract import (
    ContractError,
    validate_athlete_payload,
    validate_batch_payload,
    validate_completion_payload,
    validate_dot_csv_import_payload,
    validate_session_query,
    validate_session_payload,
)
from dot_export import parse_dot_export_csv
from storage import CaptureStore, StoreConflict, StoreNotFound


ROOT = Path(__file__).resolve().parent
WEB_ROOT = ROOT / "web"
MAX_REQUEST_BYTES = 256 * 1024
MAX_IMPORT_REQUEST_BYTES = 10 * 1024 * 1024
logger = logging.getLogger("capture")

SESSION_CSV_FIELDS = (
    "session_id",
    "status",
    "schema_version",
    "source",
    "athlete_id",
    "athlete_name",
    "created_at",
    "completed_at",
    "note",
    "accepted_sample_count",
    "expected_sample_count",
    "acceleration_unit",
    "gyroscope_unit",
    "axis_convention",
    "device_timestamp_unit",
    "device_timestamp_meaning",
    "elapsed_ms_meaning",
    "sensor_name",
    "firmware_version",
    "product_code",
    "capture_method",
    "app_version",
    "export_start_time",
    "packet_counter_gaps_json",
    "sample_index",
    "device_timestamp",
    "elapsed_ms",
    "acceleration_x",
    "acceleration_y",
    "acceleration_z",
    "gyroscope_x",
    "gyroscope_y",
    "gyroscope_z",
    "packet_metadata_json",
    "batch_id",
    "received_at",
)


def _csv_value(value):
    if value is None:
        return "null"
    if isinstance(value, (dict, list)):
        value = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    if isinstance(value, str) and value.lstrip(" \t\r\n")[:1] in (
        "=",
        "+",
        "-",
        "@",
    ):
        return "'" + value
    return value


def session_csv(session):
    semantics = session["measurementSemantics"]
    metadata = session["metadata"]
    output = io.StringIO(newline="")
    writer = csv.writer(output, lineterminator="\r\n")
    writer.writerow(SESSION_CSV_FIELDS)
    for sample in session["samples"]:
        writer.writerow(
            _csv_value(value)
            for value in (
                session["sessionId"],
                session["status"],
                session["schemaVersion"],
                session["source"],
                session["athleteId"],
                session["athleteName"],
                session["createdAt"],
                session["completedAt"],
                session["note"],
                session["acceptedSampleCount"],
                session["expectedSampleCount"],
                semantics["accelerationUnit"],
                semantics["gyroscopeUnit"],
                semantics["axisConvention"],
                semantics["deviceTimestampUnit"],
                semantics["deviceTimestampMeaning"],
                semantics["elapsedMsMeaning"],
                metadata["sensorName"],
                metadata["firmwareVersion"],
                metadata["productCode"],
                metadata.get("captureMethod"),
                metadata.get("appVersion"),
                metadata.get("exportStartTime"),
                metadata.get("packetCounterGaps"),
                sample["sampleIndex"],
                sample["deviceTimestamp"],
                sample["elapsedMs"],
                sample["acceleration"]["x"],
                sample["acceleration"]["y"],
                sample["acceleration"]["z"],
                sample["gyroscope"]["x"],
                sample["gyroscope"]["y"],
                sample["gyroscope"]["z"],
                sample["packetMetadata"],
                sample["batchId"],
                sample["receivedAt"],
            )
        )
    return "\ufeff" + output.getvalue()


class CaptureHTTPServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


class CaptureHandler(BaseHTTPRequestHandler):
    server_version = "CapturePrototype/1"

    @property
    def store(self):
        return self.server.store

    def _send_json(self, status, payload):
        body = json.dumps(payload, allow_nan=False, separators=(",", ":")).encode(
            "utf-8"
        )
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _send_csv(self, status, filename, content):
        body = content.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "text/csv; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self, max_bytes=MAX_REQUEST_BYTES):
        raw_length = self.headers.get("Content-Length")
        try:
            length = int(raw_length)
        except (TypeError, ValueError) as exc:
            raise ContractError("Content-Length must be a valid integer") from exc
        if length < 0 or length > max_bytes:
            raise ContractError(
                f"request body must be no larger than {max_bytes} bytes"
            )
        try:
            body = self.rfile.read(length)
            if len(body) != length:
                raise ContractError("request body ended before Content-Length")
            return json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise ContractError("request body must be valid UTF-8 JSON") from exc

    def _handle_store_error(self, error):
        if isinstance(error, StoreNotFound):
            self._send_json(404, {"error": "not_found", "message": str(error)})
        elif isinstance(error, StoreConflict):
            self._send_json(
                409,
                {"error": "conflict", "message": str(error), **error.details},
            )
        elif isinstance(error, ContractError):
            self._send_json(400, {"error": "invalid_request", "message": str(error)})
        elif isinstance(error, sqlite3.Error):
            logger.exception("SQLite operation failed")
            self._send_json(
                503,
                {
                    "error": "storage_unavailable",
                    "message": "The session store is temporarily unavailable",
                },
            )
        else:
            raise error

    def do_GET(self):
        parsed_url = urlsplit(self.path)
        path = parsed_url.path
        if path == "/healthz":
            self._send_json(200, {"status": "ok"})
            return

        if path == "/api/athletes":
            try:
                self._send_json(200, {"athletes": self.store.list_athletes()})
            except sqlite3.Error as exc:
                self._handle_store_error(exc)
            return

        if path == "/api/sessions":
            try:
                raw_query = parse_qs(parsed_url.query, keep_blank_values=True)
                if any(len(values) != 1 for values in raw_query.values()):
                    raise ContractError("session query fields must not be repeated")
                query = {key: values[0] for key, values in raw_query.items()}
                filters = validate_session_query(query)
                self._send_json(
                    200,
                    {"sessions": self.store.list_completed_sessions(filters)},
                )
            except (ContractError, sqlite3.Error) as exc:
                self._handle_store_error(exc)
            return

        parts = path.strip("/").split("/")
        if (
            len(parts) == 4
            and parts[:2] == ["api", "sessions"]
            and parts[3] == "export.csv"
        ):
            try:
                session = self.store.get_session(parts[2])
                self._send_csv(
                    200,
                    f"session-{session['sessionId']}.csv",
                    session_csv(session),
                )
            except (StoreNotFound, StoreConflict, ContractError, sqlite3.Error) as exc:
                self._handle_store_error(exc)
            return

        if len(parts) == 3 and parts[:2] == ["api", "sessions"]:
            try:
                self._send_json(200, self.store.get_session(parts[2]))
            except (StoreNotFound, StoreConflict, ContractError, sqlite3.Error) as exc:
                self._handle_store_error(exc)
            return

        static_files = {
            "/": ("index.html", "text/html; charset=utf-8"),
            "/index.html": ("index.html", "text/html; charset=utf-8"),
            "/history": ("history.html", "text/html; charset=utf-8"),
            "/history.html": ("history.html", "text/html; charset=utf-8"),
            "/styles.css": ("styles.css", "text/css; charset=utf-8"),
            "/app.js": ("app.js", "text/javascript; charset=utf-8"),
            "/history.js": ("history.js", "text/javascript; charset=utf-8"),
            "/capture-queue.js": (
                "capture-queue.js",
                "text/javascript; charset=utf-8",
            ),
            "/dot-protocol.js": ("dot-protocol.js", "text/javascript; charset=utf-8"),
            "/tests/protocol_test.html": (
                "tests/protocol_test.html",
                "text/html; charset=utf-8",
            ),
            "/tests/protocol_test.js": (
                "tests/protocol_test.js",
                "text/javascript; charset=utf-8",
            ),
        }
        entry = static_files.get(path)
        if entry is None:
            self._send_json(404, {"error": "not_found", "message": "resource not found"})
            return
        filename, content_type = entry
        body = (WEB_ROOT / filename).read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        path = urlsplit(self.path).path
        try:
            if path == "/api/sessions/import":
                payload = validate_dot_csv_import_payload(
                    self._read_json(MAX_IMPORT_REQUEST_BYTES)
                )
                parsed = parse_dot_export_csv(payload["csvText"])
                content_sha256 = hashlib.sha256(
                    payload["csvText"].encode("utf-8")
                ).hexdigest()
                result = self.store.import_dot_csv(
                    payload["athleteId"],
                    payload["note"],
                    parsed,
                    content_sha256,
                )
                self._send_json(200 if result["idempotent"] else 201, result)
                return

            payload = self._read_json()
            if path == "/api/athletes":
                normalized = validate_athlete_payload(payload)
                self._send_json(201, self.store.create_athlete(normalized))
                return
            if path == "/api/sessions":
                normalized = validate_session_payload(payload)
                self._send_json(201, self.store.create_session(normalized))
                return

            parts = path.strip("/").split("/")
            if len(parts) == 4 and parts[:2] == ["api", "sessions"]:
                session_id = parts[2]
                if parts[3] == "batches":
                    normalized = validate_batch_payload(payload)
                    result = self.store.ingest_batch(session_id, normalized)
                    self._send_json(200, result)
                    return
                if parts[3] == "complete":
                    normalized = validate_completion_payload(payload)
                    result = self.store.complete_session(session_id, normalized)
                    self._send_json(200, result)
                    return
            self._send_json(404, {"error": "not_found", "message": "resource not found"})
        except (StoreNotFound, StoreConflict, ContractError, sqlite3.Error) as exc:
            self._handle_store_error(exc)

    def log_message(self, format_string, *args):
        logger.info("%s - %s", self.address_string(), format_string % args)


def create_server(host, port, database_path):
    server = CaptureHTTPServer((host, port), CaptureHandler)
    server.store = CaptureStore(database_path)
    return server


def main():
    logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO"))
    host = os.environ.get("APP_HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "8000"))
    database_path = os.environ.get(
        "DATABASE_PATH", str(ROOT / "data" / "captures.sqlite3")
    )
    server = create_server(host, port, database_path)
    logger.info("Capture prototype listening on http://%s:%s", host, port)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        logger.info("Stopping capture prototype")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
