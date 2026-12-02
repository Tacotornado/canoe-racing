import csv
import io
import json
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from urllib.parse import urlencode

from app import create_server
from migrate import migrate


DOT_CSV = """DeviceTag:,Movella DOT
FirmwareVersion:,2.1.0
AppVersion:,2023.6.0
StartTime: ,2026-05-22_12:00:00_000 GMT+8

PacketCounter,SampleTimeFine,Euler_X,Euler_Y,Euler_Z,Acc_X,Acc_Y,Acc_Z,Gyr_X,Gyr_Y,Gyr_Z
0,1000,1.25,2.5,3.75,0,-0.5,9.8,0.1,0.2,0.3
2,9333,,,,-0.1,,9.6,,-0.4,-0.5
"""


def session_body():
    return {
        "schemaVersion": 1,
        "source": "simulation",
        "measurementSemantics": {
            "accelerationUnit": "unverified",
            "gyroscopeUnit": "unverified",
            "axisConvention": "unverified",
            "deviceTimestampUnit": "unavailable",
            "deviceTimestampMeaning": "not provided",
            "elapsedMsMeaning": "browser monotonic clock",
        },
        "sensorName": "DOT fixture",
        "firmwareVersion": "2.4.0",
        "productCode": "XS-T01",
    }


def sample(index):
    return {
        "sampleIndex": index,
        "deviceTimestamp": None,
        "elapsedMs": float(index * 50),
        "acceleration": {"x": 0.0, "y": None, "z": -1.0},
        "gyroscope": {"x": 0.1, "y": 0.2, "z": 0.3},
    }


class ApiTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.database_path = Path(self.temp_dir.name) / "captures.sqlite3"
        migrate(self.database_path)
        self.server = create_server("127.0.0.1", 0, self.database_path)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.base_url = f"http://127.0.0.1:{self.server.server_port}"

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)
        self.temp_dir.cleanup()

    def request(self, method, path, body=None):
        data = None if body is None else json.dumps(body, allow_nan=True).encode()
        request = urllib.request.Request(
            self.base_url + path,
            data=data,
            method=method,
            headers={"Content-Type": "application/json"} if data is not None else {},
        )
        try:
            response = urllib.request.urlopen(request, timeout=3)
        except urllib.error.HTTPError as error:
            response = error
        try:
            return response.code, json.loads(response.read().decode("utf-8"))
        finally:
            response.close()

    def create_session(self):
        status, response = self.request("POST", "/api/sessions", session_body())
        self.assertEqual(status, 201)
        return response["sessionId"]

    def create_athlete(self, name):
        status, response = self.request(
            "POST", "/api/athletes", {"name": name}
        )
        self.assertEqual(status, 201)
        return response

    def complete_session(self, session_id, athlete_id, count, note=""):
        return self.request(
            "POST",
            f"/api/sessions/{session_id}/complete",
            {
                "expectedSampleCount": count,
                "athleteId": athlete_id,
                "note": note,
            },
        )

    def restart_server(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)
        self.server = create_server("127.0.0.1", 0, self.database_path)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.base_url = f"http://127.0.0.1:{self.server.server_port}"

    def post_batch(self, session_id, samples, batch_id=None):
        return self.request(
            "POST",
            f"/api/sessions/{session_id}/batches",
            {
                "batchId": batch_id or str(uuid.uuid4()),
                "samples": samples,
            },
        )

    def test_batch_is_idempotent_and_retrievable_after_database_reopen(self):
        session_id = self.create_session()
        batch_id = "12345678-1234-5678-1234-567812345678"
        payload = [sample(0), sample(1)]
        status, first = self.post_batch(session_id, payload, batch_id)
        self.assertEqual(status, 200)
        self.assertEqual(first["acceptedSampleCount"], 2)
        self.assertFalse(first["idempotent"])

        status, replay = self.post_batch(session_id, payload, batch_id)
        self.assertEqual(status, 200)
        self.assertTrue(replay["idempotent"])
        self.assertEqual(replay["acceptedSampleCount"], 2)

        self.restart_server()
        status, stored = self.request("GET", f"/api/sessions/{session_id}")
        self.assertEqual(status, 200)
        self.assertEqual(stored["acceptedSampleCount"], 2)
        self.assertEqual(stored["metadata"]["productCode"], "XS-T01")
        self.assertEqual(stored["metadata"]["firmwareVersion"], "2.4.0")
        self.assertEqual(stored["samples"][0]["acceleration"]["x"], 0.0)
        self.assertIsNone(stored["samples"][0]["acceleration"]["y"])
        self.assertEqual([item["sampleIndex"] for item in stored["samples"]], [0, 1])

    def test_batch_id_conflict_and_reused_sample_index_are_rejected(self):
        session_id = self.create_session()
        batch_id = "12345678-1234-5678-1234-567812345678"
        self.assertEqual(self.post_batch(session_id, [sample(0)], batch_id)[0], 200)

        changed = sample(1)
        status, response = self.post_batch(session_id, [changed], batch_id)
        self.assertEqual(status, 409)
        self.assertEqual(response["error"], "conflict")

        status, response = self.post_batch(session_id, [sample(0)])
        self.assertEqual(status, 409)
        self.assertIn("must advance", response["message"])

    def test_gaps_are_reported_and_prevent_completion(self):
        session_id = self.create_session()
        athlete = self.create_athlete("Alex")
        status, accepted = self.post_batch(session_id, [sample(0), sample(2)])
        self.assertEqual(status, 200)
        self.assertEqual(accepted["gaps"], [{"start": 1, "end": 1}])

        status, response = self.complete_session(session_id, athlete["athleteId"], 3)
        self.assertEqual(status, 409)
        self.assertEqual(response["missingRanges"], [{"start": 1, "end": 1}])

        status, stored = self.request("GET", f"/api/sessions/{session_id}")
        self.assertEqual(status, 200)
        self.assertEqual(stored["status"], "recording")
        self.assertEqual(stored["missingRanges"], [{"start": 1, "end": 1}])

    def test_oversized_batches_and_non_finite_values_are_rejected(self):
        session_id = self.create_session()
        status, response = self.post_batch(session_id, [sample(i) for i in range(51)])
        self.assertEqual(status, 400)
        self.assertIn("at most 50", response["message"])

        item = sample(0)
        item["acceleration"]["x"] = float("nan")
        status, response = self.post_batch(session_id, [item])
        self.assertEqual(status, 400)
        self.assertIn("finite", response["message"])

    def test_completed_session_rejects_new_batches(self):
        session_id = self.create_session()
        athlete = self.create_athlete("Jamie")
        self.assertEqual(self.post_batch(session_id, [sample(0)])[0], 200)
        status, result = self.complete_session(
            session_id, athlete["athleteId"], 1, "warm-up"
        )
        self.assertEqual(status, 200)
        self.assertEqual(result["status"], "complete")
        self.assertEqual(result["athleteId"], athlete["athleteId"])
        self.assertEqual(result["athleteName"], "Jamie")
        self.assertEqual(result["note"], "warm-up")
        self.assertIsNotNone(result["completedAt"])

        status, response = self.post_batch(session_id, [sample(1)])
        self.assertEqual(status, 409)
        self.assertIn("not recording", response["message"])

    def test_athlete_registry_rejects_case_insensitive_duplicates(self):
        created = self.create_athlete("  Morgan Lee ")
        self.assertEqual(created["name"], "Morgan Lee")
        status, athletes = self.request("GET", "/api/athletes")
        self.assertEqual(status, 200)
        self.assertEqual([athlete["name"] for athlete in athletes["athletes"]], ["Morgan Lee"])
        status, response = self.request(
            "POST", "/api/athletes", {"name": "morgan lee"}
        )
        self.assertEqual(status, 409)
        self.assertIn("already exists", response["message"])

    def test_completed_sessions_can_be_filtered_by_athlete_and_date(self):
        athlete = self.create_athlete("Taylor")
        other_athlete = self.create_athlete("Riley")
        session_id = self.create_session()
        self.assertEqual(self.post_batch(session_id, [sample(0)])[0], 200)
        status, completed = self.complete_session(
            session_id, athlete["athleteId"], 1, "race practice"
        )
        self.assertEqual(status, 200)
        completion_date = completed["completedAt"][:10]
        query = urlencode(
            {
                "athleteId": athlete["athleteId"],
                "fromDate": completion_date,
                "toDate": completion_date,
            }
        )
        status, response = self.request("GET", f"/api/sessions?{query}")
        self.assertEqual(status, 200)
        self.assertEqual(
            [item["sessionId"] for item in response["sessions"]], [session_id]
        )
        self.assertEqual(response["sessions"][0]["note"], "race practice")
        self.restart_server()
        status, stored = self.request("GET", f"/api/sessions/{session_id}")
        self.assertEqual(status, 200)
        self.assertEqual(stored["athleteName"], "Taylor")
        self.assertEqual(stored["note"], "race practice")
        self.assertEqual(stored["completedAt"], completed["completedAt"])

        query = urlencode({"athleteId": other_athlete["athleteId"]})
        status, response = self.request("GET", f"/api/sessions?{query}")
        self.assertEqual(status, 200)
        self.assertEqual(response["sessions"], [])

    def test_completed_session_csv_export_preserves_metadata_and_null_axes(self):
        athlete = self.create_athlete("=Taylor")
        session_id = self.create_session()
        self.assertEqual(self.post_batch(session_id, [sample(0)])[0], 200)
        status, _ = self.complete_session(
            session_id, athlete["athleteId"], 1, "=1+1"
        )
        self.assertEqual(status, 200)

        request = urllib.request.Request(
            f"{self.base_url}/api/sessions/{session_id}/export.csv"
        )
        response = urllib.request.urlopen(request, timeout=3)
        self.assertEqual(response.status, 200)
        self.assertEqual(response.headers.get_content_type(), "text/csv")
        self.assertIn(
            f'filename="session-{session_id}.csv"',
            response.headers["Content-Disposition"],
        )
        text = response.read().decode("utf-8-sig")
        response.close()
        rows = list(csv.DictReader(io.StringIO(text)))
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["session_id"], session_id)
        self.assertEqual(rows[0]["athlete_name"], "'=Taylor")
        self.assertEqual(rows[0]["note"], "'=1+1")
        self.assertEqual(rows[0]["device_timestamp"], "null")
        self.assertEqual(rows[0]["acceleration_x"], "0.0")
        self.assertEqual(rows[0]["acceleration_y"], "null")
        self.assertEqual(rows[0]["gyroscope_z"], "0.3")
        self.assertEqual(rows[0]["acceleration_unit"], "unverified")

    def test_dot_csv_import_is_idempotent_and_retrievable_after_restart(self):
        athlete = self.create_athlete("Jordan")
        payload = {
            "athleteId": athlete["athleteId"],
            "note": "  imported practice  ",
            "csvText": DOT_CSV,
        }
        status, imported = self.request("POST", "/api/sessions/import", payload)
        self.assertEqual(status, 201)
        self.assertEqual(imported["status"], "complete")
        self.assertEqual(imported["source"], "xsens-dot")
        self.assertEqual(imported["athleteName"], "Jordan")
        self.assertEqual(imported["note"], "imported practice")
        self.assertEqual(imported["sampleCount"], 2)
        self.assertEqual(imported["createdAt"], "2026-05-22T04:00:00.000Z")
        self.assertEqual(imported["completedAt"], "2026-05-22T04:00:00.008Z")
        self.assertEqual(
            imported["packetCounterGaps"], [{"start": 1, "end": 1}]
        )

        status, replay = self.request("POST", "/api/sessions/import", payload)
        self.assertEqual(status, 200)
        self.assertTrue(replay["idempotent"])
        self.assertEqual(replay["sessionId"], imported["sessionId"])

        query = urlencode(
            {
                "athleteId": athlete["athleteId"],
                "fromDate": "2026-05-22",
                "toDate": "2026-05-22",
            }
        )
        status, sessions = self.request("GET", f"/api/sessions?{query}")
        self.assertEqual(status, 200)
        self.assertEqual(len(sessions["sessions"]), 1)
        self.assertEqual(sessions["sessions"][0]["captureMethod"], "sensor-csv-import")
        self.assertEqual(
            sessions["sessions"][0]["packetCounterGaps"],
            [{"start": 1, "end": 1}],
        )

        self.restart_server()
        status, stored = self.request(
            "GET", f"/api/sessions/{imported['sessionId']}"
        )
        self.assertEqual(status, 200)
        self.assertEqual(stored["status"], "complete")
        self.assertEqual(stored["metadata"]["appVersion"], "2023.6.0")
        self.assertEqual(
            stored["metadata"]["packetCounterGaps"], [{"start": 1, "end": 1}]
        )
        self.assertEqual(stored["samples"][1]["sampleIndex"], 1)
        self.assertIsNone(stored["samples"][1]["acceleration"]["y"])
        self.assertEqual(
            stored["samples"][0]["packetMetadata"]["euler"],
            {"x": 1.25, "y": 2.5, "z": 3.75},
        )

        request = urllib.request.Request(
            f"{self.base_url}/api/sessions/{imported['sessionId']}/export.csv"
        )
        response = urllib.request.urlopen(request, timeout=3)
        rows = list(csv.DictReader(io.StringIO(response.read().decode("utf-8-sig"))))
        response.close()
        self.assertEqual(rows[0]["capture_method"], "sensor-csv-import")
        self.assertEqual(rows[0]["app_version"], "2023.6.0")
        self.assertEqual(
            json.loads(rows[0]["packet_counter_gaps_json"]),
            [{"start": 1, "end": 1}],
        )

    def test_dot_csv_import_rejects_unsupported_headers_and_unknown_athlete(self):
        athlete = self.create_athlete("Casey")
        payload = {
            "athleteId": athlete["athleteId"],
            "note": "",
            "csvText": "DeviceTag:,Movella DOT\n",
        }
        status, response = self.request("POST", "/api/sessions/import", payload)
        self.assertEqual(status, 400)
        self.assertIn("Unsupported DOT CSV columns", response["message"])

        payload["csvText"] = DOT_CSV
        payload["athleteId"] = str(uuid.uuid4())
        status, response = self.request("POST", "/api/sessions/import", payload)
        self.assertEqual(status, 404)
        self.assertEqual(response["message"], "athlete not found")

    def test_complete_rejects_unknown_athlete_and_invalid_query_date(self):
        session_id = self.create_session()
        self.assertEqual(self.post_batch(session_id, [sample(0)])[0], 200)
        status, response = self.request(
            "POST",
            f"/api/sessions/{session_id}/complete",
            {
                "expectedSampleCount": 1,
                "athleteId": str(uuid.uuid4()),
                "note": "",
            },
        )
        self.assertEqual(status, 404)
        self.assertEqual(response["message"], "athlete not found")

        status, response = self.request(
            "GET", "/api/sessions?fromDate=2026-02-31"
        )
        self.assertEqual(status, 400)
        self.assertIn("YYYY-MM-DD", response["message"])

    def test_request_body_size_is_bounded(self):
        request = urllib.request.Request(
            self.base_url + "/api/sessions",
            data=b" " * (256 * 1024 + 1),
            method="POST",
            headers={
                "Content-Type": "application/json",
                "Content-Length": str(256 * 1024 + 1),
            },
        )
        try:
            response = urllib.request.urlopen(request, timeout=3)
        except urllib.error.HTTPError as error:
            response = error
        body = json.loads(response.read().decode("utf-8"))
        self.assertEqual(response.code, 400)
        self.assertEqual(body["error"], "invalid_request")
        response.close()

    def test_history_page_resources_are_served(self):
        for path, expected in (
            ("/history.html", b"Find completed sessions"),
            ("/history.js", b"/api/sessions?"),
        ):
            request = urllib.request.Request(self.base_url + path)
            response = urllib.request.urlopen(request, timeout=3)
            body = response.read()
            self.assertEqual(response.status, 200)
            self.assertIn(expected, body)
            response.close()


if __name__ == "__main__":
    unittest.main()
