import unittest

from contract import ContractError
from dot_export import parse_dot_export_csv


DOT_CSV = """DeviceTag:,Movella DOT
FirmwareVersion:,2.1.0
AppVersion:,2023.6.0
StartTime: ,2026-05-22_12:00:00_000 GMT+8
© Movella Technologies

PacketCounter,SampleTimeFine,Euler_X,Euler_Y,Euler_Z,Acc_X,Acc_Y,Acc_Z,Gyr_X,Gyr_Y,Gyr_Z
0,1000,1.25,2.5,3.75,0,-0.5,9.8,0.1,0.2,0.3
2,9333,,,,-0.1,,9.6,,-0.4,-0.5
"""


class DotExportTests(unittest.TestCase):
    def test_parses_documented_export_and_preserves_missing_axes(self):
        parsed = parse_dot_export_csv(DOT_CSV)

        self.assertEqual(parsed["createdAt"], "2026-05-22T04:00:00.000Z")
        self.assertEqual(parsed["completedAt"], "2026-05-22T04:00:00.008Z")
        self.assertEqual(parsed["metadata"]["sensorName"], "Movella DOT")
        self.assertEqual(parsed["metadata"]["firmwareVersion"], "2.1.0")
        self.assertEqual(parsed["metadata"]["appVersion"], "2023.6.0")
        self.assertEqual(parsed["packetCounterGaps"], [{"start": 1, "end": 1}])
        self.assertEqual(parsed["samples"][0]["sampleIndex"], 0)
        self.assertEqual(parsed["samples"][0]["deviceTimestamp"], 1000)
        self.assertEqual(parsed["samples"][0]["elapsedMs"], 0)
        self.assertEqual(
            parsed["samples"][0]["acceleration"],
            {"x": 0.0, "y": -0.5, "z": 9.8},
        )
        self.assertEqual(parsed["samples"][0]["packetMetadata"]["packetCounter"], 0)
        self.assertIsNone(parsed["samples"][1]["acceleration"]["y"])
        self.assertEqual(parsed["samples"][1]["acceleration"]["x"], -0.1)
        self.assertIsNone(parsed["samples"][1]["gyroscope"]["x"])

    def test_rejects_unsupported_columns_and_non_finite_measurements(self):
        with self.assertRaisesRegex(ContractError, "Unsupported DOT CSV columns"):
            parse_dot_export_csv("DeviceTag:,Movella DOT\n")

        bad_csv = DOT_CSV.replace(",0,-0.5,9.8,", ",NaN,-0.5,9.8,")
        with self.assertRaisesRegex(ContractError, "must be finite"):
            parse_dot_export_csv(bad_csv)

    def test_rejects_duplicate_counters_and_invalid_start_time(self):
        duplicate_counter = DOT_CSV.replace(
            "2,9333", "0,9333"
        )
        with self.assertRaisesRegex(ContractError, "PacketCounter values"):
            parse_dot_export_csv(duplicate_counter)

        invalid_start = DOT_CSV.replace(
            "2026-05-22_12:00:00_000 GMT+8",
            "2026-02-31_12:00:00_000 GMT+8",
        )
        with self.assertRaisesRegex(ContractError, "valid date and time"):
            parse_dot_export_csv(invalid_start)

    def test_derives_elapsed_time_across_sample_timefine_wrap(self):
        wrap_csv = DOT_CSV.replace(
            "0,1000,1.25", "0,4294967290,1.25"
        ).replace("2,9333", "2,3")
        parsed = parse_dot_export_csv(wrap_csv)
        self.assertEqual(parsed["samples"][1]["elapsedMs"], 0.009)


if __name__ == "__main__":
    unittest.main()
