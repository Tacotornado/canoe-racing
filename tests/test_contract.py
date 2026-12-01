import math
import unittest

from contract import (
    ContractError,
    validate_athlete_payload,
    validate_batch_payload,
    validate_completion_payload,
    validate_session_query,
    validate_session_payload,
)


def sample(index=0):
    return {
        "sampleIndex": index,
        "deviceTimestamp": None,
        "elapsedMs": 0.0,
        "acceleration": {"x": 0.0, "y": None, "z": -1.0},
        "gyroscope": {"x": None, "y": 2.0, "z": 3.0},
    }


class ContractTests(unittest.TestCase):
    def test_athlete_name_is_trimmed_and_bounded(self):
        self.assertEqual(validate_athlete_payload({"name": "  Alex  "})["name"], "Alex")
        for value in (" ", "x" * 81, 42):
            with self.subTest(value=value), self.assertRaises(ContractError):
                validate_athlete_payload({"name": value})

    def test_completion_requires_athlete_and_bounds_note(self):
        athlete_id = "12345678-1234-5678-1234-567812345678"
        result = validate_completion_payload(
            {
                "expectedSampleCount": 4,
                "athleteId": athlete_id,
                "note": " practice ",
            }
        )
        self.assertEqual(result["note"], "practice")
        self.assertEqual(result["athleteId"], athlete_id)
        with self.assertRaises(ContractError):
            validate_completion_payload(
                {
                    "expectedSampleCount": 4,
                    "athleteId": athlete_id,
                    "note": "x" * 1001,
                }
            )

    def test_session_query_validates_utc_date_range(self):
        filters = validate_session_query(
            {"fromDate": "2026-01-01", "toDate": "2026-01-31"}
        )
        self.assertEqual(filters["fromDate"], "2026-01-01")
        with self.assertRaises(ContractError):
            validate_session_query(
                {"fromDate": "2026-02-01", "toDate": "2026-01-31"}
            )

    def test_session_requires_explicit_measurement_semantics(self):
        payload = {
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
        }
        self.assertEqual(validate_session_payload(payload)["source"], "simulation")
        del payload["measurementSemantics"]["axisConvention"]
        with self.assertRaises(ContractError):
            validate_session_payload(payload)

    def test_null_axis_is_not_replaced_by_zero(self):
        normalized = validate_batch_payload(
            {"batchId": "12345678-1234-5678-1234-567812345678", "samples": [sample()]}
        )
        self.assertIsNone(normalized["samples"][0]["acceleration"]["y"])
        self.assertEqual(normalized["samples"][0]["acceleration"]["x"], 0.0)

    def test_rejects_non_finite_axes_and_timestamps(self):
        for invalid in (math.nan, math.inf, -math.inf):
            with self.subTest(value=invalid):
                item = sample()
                item["gyroscope"]["x"] = invalid
                with self.assertRaises(ContractError):
                    validate_batch_payload(
                        {
                            "batchId": "12345678-1234-5678-1234-567812345678",
                            "samples": [item],
                        }
                    )

        item = sample()
        item["deviceTimestamp"] = math.inf
        with self.assertRaises(ContractError):
            validate_batch_payload(
                {
                    "batchId": "12345678-1234-5678-1234-567812345678",
                    "samples": [item],
                }
            )

    def test_rejects_boolean_and_non_monotonic_indices(self):
        item = sample()
        item["sampleIndex"] = True
        payload = {
            "batchId": "12345678-1234-5678-1234-567812345678",
            "samples": [item],
        }
        with self.assertRaises(ContractError):
            validate_batch_payload(payload)

        with self.assertRaises(ContractError):
            validate_batch_payload(
                {
                    "batchId": "12345678-1234-5678-1234-567812345678",
                    "samples": [sample(2), sample(1)],
                }
            )


if __name__ == "__main__":
    unittest.main()
