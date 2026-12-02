import hashlib
import json
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

from contract import MAX_BATCH_SAMPLES


class StoreNotFound(Exception):
    pass


class StoreConflict(Exception):
    def __init__(self, message, details=None):
        super().__init__(message)
        self.details = details or {}


def utc_now():
    return (
        datetime.now(timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )


def canonical_json(value):
    return json.dumps(
        value, sort_keys=True, separators=(",", ":"), allow_nan=False
    )


def missing_ranges(indices, expected_count):
    ranges = []
    next_index = 0
    for index in indices:
        if index >= expected_count:
            break
        if index > next_index:
            ranges.append({"start": next_index, "end": index - 1})
        next_index = index + 1
    if next_index < expected_count:
        ranges.append({"start": next_index, "end": expected_count - 1})
    return ranges


class CaptureStore:
    def __init__(self, database_path):
        self.database_path = Path(database_path)

    @contextmanager
    def _connection(self):
        self.database_path.parent.mkdir(parents=True, exist_ok=True)
        connection = sqlite3.connect(
            str(self.database_path), timeout=10, isolation_level=None
        )
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        connection.execute("PRAGMA busy_timeout = 10000")
        connection.execute("PRAGMA synchronous = FULL")
        try:
            yield connection
            connection.commit()
        except Exception:
            connection.rollback()
            raise
        finally:
            connection.close()

    def list_athletes(self):
        with self._connection() as connection:
            rows = connection.execute(
                "SELECT id, name, created_at FROM athletes ORDER BY name COLLATE NOCASE"
            ).fetchall()
        return [
            {
                "athleteId": row["id"],
                "name": row["name"],
                "createdAt": row["created_at"],
            }
            for row in rows
        ]

    def create_athlete(self, payload):
        athlete_id = str(uuid.uuid4())
        created_at = utc_now()
        with self._connection() as connection:
            try:
                connection.execute(
                    "INSERT INTO athletes (id, name, created_at) VALUES (?, ?, ?)",
                    (athlete_id, payload["name"], created_at),
                )
            except sqlite3.IntegrityError as exc:
                raise StoreConflict("an athlete with that name already exists") from exc
        return {
            "athleteId": athlete_id,
            "name": payload["name"],
            "createdAt": created_at,
        }

    def list_completed_sessions(self, filters):
        clauses = ["sessions.status = 'complete'"]
        parameters = []
        if filters["athleteId"]:
            clauses.append("sessions.athlete_id = ?")
            parameters.append(filters["athleteId"])
        if filters["fromDate"]:
            clauses.append("date(sessions.completed_at) >= ?")
            parameters.append(filters["fromDate"])
        if filters["toDate"]:
            clauses.append("date(sessions.completed_at) <= ?")
            parameters.append(filters["toDate"])
        with self._connection() as connection:
            rows = connection.execute(
                f"""
                SELECT sessions.id, sessions.source, sessions.created_at,
                    sessions.completed_at, sessions.sample_count,
                    sessions.note, sessions.athlete_id, athletes.name AS athlete_name,
                    sessions.metadata_json
                FROM sessions
                LEFT JOIN athletes ON athletes.id = sessions.athlete_id
                WHERE {' AND '.join(clauses)}
                ORDER BY sessions.completed_at DESC
                LIMIT 100
                """,
                parameters,
            ).fetchall()
        return [
            {
                "sessionId": row["id"],
                "source": row["source"],
                "createdAt": row["created_at"],
                "completedAt": row["completed_at"],
                "sampleCount": row["sample_count"],
                "athleteId": row["athlete_id"],
                "athleteName": row["athlete_name"],
                "note": row["note"],
                "captureMethod": json.loads(row["metadata_json"]).get(
                    "captureMethod"
                ),
                "packetCounterGaps": json.loads(row["metadata_json"]).get(
                    "packetCounterGaps", []
                ),
            }
            for row in rows
        ]

    def create_session(self, payload):
        session_id = str(uuid.uuid4())
        created_at = utc_now()
        with self._connection() as connection:
            connection.execute(
                """
                INSERT INTO sessions (
                    id, created_at, status, source, schema_version,
                    measurement_semantics_json, metadata_json, sample_count
                ) VALUES (?, ?, 'recording', ?, ?, ?, ?, 0)
                """,
                (
                    session_id,
                    created_at,
                    payload["source"],
                    payload["schemaVersion"],
                    canonical_json(payload["measurementSemantics"]),
                    canonical_json(
                        {
                            "sensorName": payload["sensorName"],
                            "firmwareVersion": payload["firmwareVersion"],
                            "productCode": payload["productCode"],
                        }
                    ),
                ),
            )
        return self.get_session(session_id)

    def import_dot_csv(self, athlete_id, note, parsed, content_sha256):
        session_id = str(
            uuid.uuid5(
                uuid.NAMESPACE_URL,
                f"xsens-dot-csv:{content_sha256}:{athlete_id}:{note}",
            )
        )
        samples = parsed["samples"]
        imported_at = utc_now()
        metadata = {
            **parsed["metadata"],
            "importSha256": content_sha256,
        }

        with self._connection() as connection:
            connection.execute("BEGIN IMMEDIATE")
            athlete = connection.execute(
                "SELECT name FROM athletes WHERE id = ?", (athlete_id,)
            ).fetchone()
            if athlete is None:
                raise StoreNotFound("athlete not found")

            existing = connection.execute(
                """
                SELECT id, created_at, completed_at, sample_count
                FROM sessions WHERE id = ?
                """,
                (session_id,),
            ).fetchone()
            if existing is not None:
                return {
                    "sessionId": existing["id"],
                    "status": "complete",
                    "source": "xsens-dot",
                    "athleteId": athlete_id,
                    "athleteName": athlete["name"],
                    "note": note,
                    "createdAt": existing["created_at"],
                    "completedAt": existing["completed_at"],
                    "sampleCount": existing["sample_count"],
                    "packetCounterGaps": parsed["packetCounterGaps"],
                    "idempotent": True,
                }

            connection.execute(
                """
                INSERT INTO sessions (
                    id, created_at, completed_at, status, source, schema_version,
                    measurement_semantics_json, metadata_json, sample_count,
                    expected_sample_count, athlete_id, note
                ) VALUES (?, ?, ?, 'complete', 'xsens-dot', 1, ?, ?, ?, ?, ?, ?)
                """,
                (
                    session_id,
                    parsed["createdAt"],
                    parsed["completedAt"],
                    canonical_json(parsed["measurementSemantics"]),
                    canonical_json(metadata),
                    len(samples),
                    len(samples),
                    athlete_id,
                    note,
                ),
            )

            for offset in range(0, len(samples), MAX_BATCH_SAMPLES):
                batch_samples = samples[offset : offset + MAX_BATCH_SAMPLES]
                batch_id = str(uuid.uuid4())
                batch_payload = {"batchId": batch_id, "samples": batch_samples}
                payload_sha256 = hashlib.sha256(
                    canonical_json(batch_payload).encode("utf-8")
                ).hexdigest()
                connection.execute(
                    """
                    INSERT INTO batches (
                        session_id, batch_id, payload_sha256, first_index, last_index,
                        sample_count, gaps_json, accepted_at
                    ) VALUES (?, ?, ?, ?, ?, ?, '[]', ?)
                    """,
                    (
                        session_id,
                        batch_id,
                        payload_sha256,
                        batch_samples[0]["sampleIndex"],
                        batch_samples[-1]["sampleIndex"],
                        len(batch_samples),
                        imported_at,
                    ),
                )
                for sample in batch_samples:
                    connection.execute(
                        """
                        INSERT INTO samples (
                            session_id, sample_index, batch_id, received_at,
                            device_timestamp_json, elapsed_ms, acceleration_json,
                            gyroscope_json, packet_metadata_json
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            session_id,
                            sample["sampleIndex"],
                            batch_id,
                            imported_at,
                            canonical_json(sample["deviceTimestamp"]),
                            sample["elapsedMs"],
                            canonical_json(sample["acceleration"]),
                            canonical_json(sample["gyroscope"]),
                            canonical_json(sample["packetMetadata"]),
                        ),
                    )

        return {
            "sessionId": session_id,
            "status": "complete",
            "source": "xsens-dot",
            "athleteId": athlete_id,
            "athleteName": athlete["name"],
            "note": note,
            "createdAt": parsed["createdAt"],
            "completedAt": parsed["completedAt"],
            "sampleCount": len(samples),
            "packetCounterGaps": parsed["packetCounterGaps"],
            "idempotent": False,
        }

    def ingest_batch(self, session_id, payload):
        digest = hashlib.sha256(canonical_json(payload).encode("utf-8")).hexdigest()
        samples = payload["samples"]
        first_index = samples[0]["sampleIndex"]
        last_index = samples[-1]["sampleIndex"]
        now = utc_now()

        with self._connection() as connection:
            connection.execute("BEGIN IMMEDIATE")
            session = connection.execute(
                "SELECT status, sample_count FROM sessions WHERE id = ?",
                (session_id,),
            ).fetchone()
            if session is None:
                raise StoreNotFound("session not found")

            existing_batch = connection.execute(
                """
                SELECT payload_sha256, sample_count, gaps_json
                FROM batches WHERE session_id = ? AND batch_id = ?
                """,
                (session_id, payload["batchId"]),
            ).fetchone()
            if existing_batch is not None:
                if existing_batch["payload_sha256"] != digest:
                    raise StoreConflict("batchId was already used with a different body")
                return {
                    "batchId": payload["batchId"],
                    "batchAcceptedCount": existing_batch["sample_count"],
                    "acceptedSampleCount": session["sample_count"],
                    "idempotent": True,
                    "gaps": json.loads(existing_batch["gaps_json"]),
                }

            if session["status"] != "recording":
                raise StoreConflict("session is not recording")

            latest = connection.execute(
                "SELECT MAX(sample_index) AS sample_index FROM samples WHERE session_id = ?",
                (session_id,),
            ).fetchone()["sample_index"]
            if latest is not None and first_index <= latest:
                raise StoreConflict(
                    "batch sample indices must advance beyond previously accepted samples"
                )

            next_index = 0 if latest is None else latest + 1
            gaps = []
            for sample in samples:
                sample_index = sample["sampleIndex"]
                if sample_index > next_index:
                    gaps.append({"start": next_index, "end": sample_index - 1})
                next_index = sample_index + 1

            for sample in samples:
                connection.execute(
                    """
                    INSERT INTO samples (
                        session_id, sample_index, batch_id, received_at,
                        device_timestamp_json, elapsed_ms, acceleration_json,
                        gyroscope_json, packet_metadata_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        session_id,
                        sample["sampleIndex"],
                        payload["batchId"],
                        now,
                        canonical_json(sample["deviceTimestamp"]),
                        sample["elapsedMs"],
                        canonical_json(sample["acceleration"]),
                        canonical_json(sample["gyroscope"]),
                        (
                            None
                            if sample["packetMetadata"] is None
                            else canonical_json(sample["packetMetadata"])
                        ),
                    ),
                )

            connection.execute(
                """
                INSERT INTO batches (
                    session_id, batch_id, payload_sha256, first_index, last_index,
                    sample_count, gaps_json, accepted_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    session_id,
                    payload["batchId"],
                    digest,
                    first_index,
                    last_index,
                    len(samples),
                    canonical_json(gaps),
                    now,
                ),
            )
            accepted_count = session["sample_count"] + len(samples)
            connection.execute(
                "UPDATE sessions SET sample_count = ? WHERE id = ?",
                (accepted_count, session_id),
            )

        return {
            "batchId": payload["batchId"],
            "batchAcceptedCount": len(samples),
            "acceptedSampleCount": accepted_count,
            "idempotent": False,
            "gaps": gaps,
        }

    def complete_session(self, session_id, payload):
        expected_count = payload["expectedSampleCount"]
        athlete_id = payload["athleteId"]
        note = payload["note"]
        with self._connection() as connection:
            connection.execute("BEGIN IMMEDIATE")
            session = connection.execute(
                """
                SELECT status, sample_count, expected_sample_count,
                    athlete_id, note
                FROM sessions WHERE id = ?
                """,
                (session_id,),
            ).fetchone()
            if session is None:
                raise StoreNotFound("session not found")
            athlete = connection.execute(
                "SELECT 1 FROM athletes WHERE id = ?", (athlete_id,)
            ).fetchone()
            if athlete is None:
                raise StoreNotFound("athlete not found")
            if session["status"] == "complete":
                if (
                    session["expected_sample_count"] != expected_count
                    or session["athlete_id"] != athlete_id
                    or session["note"] != note
                ):
                    raise StoreConflict(
                        "session was completed with different details"
                    )
                return self._get_session(connection, session_id)

            rows = connection.execute(
                "SELECT sample_index FROM samples WHERE session_id = ? ORDER BY sample_index",
                (session_id,),
            ).fetchall()
            indices = [row["sample_index"] for row in rows]
            gaps = missing_ranges(indices, expected_count)
            extra = [index for index in indices if index >= expected_count]
            if session["sample_count"] != expected_count or gaps or extra:
                raise StoreConflict(
                    "session is incomplete; sample indices do not match expectedSampleCount",
                    {
                        "acceptedSampleCount": session["sample_count"],
                        "expectedSampleCount": expected_count,
                        "missingRanges": gaps,
                        "unexpectedIndices": extra,
                    },
                )

            connection.execute(
                """
                UPDATE sessions
                SET status = 'complete', expected_sample_count = ?,
                    completed_at = ?, athlete_id = ?, note = ?
                WHERE id = ?
                """,
                (expected_count, utc_now(), athlete_id, note, session_id),
            )
            return self._get_session(connection, session_id)

    def get_session(self, session_id):
        with self._connection() as connection:
            return self._get_session(connection, session_id)

    def _get_session(self, connection, session_id):
        session = connection.execute(
            """
            SELECT sessions.*, athletes.name AS athlete_name
            FROM sessions
            LEFT JOIN athletes ON athletes.id = sessions.athlete_id
            WHERE sessions.id = ?
            """,
            (session_id,),
        ).fetchone()
        if session is None:
            raise StoreNotFound("session not found")

        sample_rows = connection.execute(
            "SELECT * FROM samples WHERE session_id = ? ORDER BY sample_index",
            (session_id,),
        ).fetchall()
        samples = []
        indices = []
        for row in sample_rows:
            indices.append(row["sample_index"])
            samples.append(
                {
                    "sampleIndex": row["sample_index"],
                    "deviceTimestamp": json.loads(row["device_timestamp_json"]),
                    "elapsedMs": row["elapsed_ms"],
                    "acceleration": json.loads(row["acceleration_json"]),
                    "gyroscope": json.loads(row["gyroscope_json"]),
                    "packetMetadata": (
                        None
                        if row["packet_metadata_json"] is None
                        else json.loads(row["packet_metadata_json"])
                    ),
                    "batchId": row["batch_id"],
                    "receivedAt": row["received_at"],
                }
            )

        expected = session["expected_sample_count"]
        if expected is None:
            expected = 0 if not indices else indices[-1] + 1
        return {
            "sessionId": session["id"],
            "schemaVersion": session["schema_version"],
            "source": session["source"],
            "status": session["status"],
            "createdAt": session["created_at"],
            "completedAt": session["completed_at"],
            "athleteId": session["athlete_id"],
            "athleteName": session["athlete_name"],
            "note": session["note"],
            "measurementSemantics": json.loads(
                session["measurement_semantics_json"]
            ),
            "metadata": json.loads(session["metadata_json"]),
            "acceptedSampleCount": session["sample_count"],
            "expectedSampleCount": session["expected_sample_count"],
            "missingRanges": missing_ranges(indices, expected),
            "samples": samples,
        }
