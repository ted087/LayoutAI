from io import BytesIO
import json
from pathlib import Path
import unittest
from unittest.mock import patch

import numpy as np
from PIL import Image

from pipeline import PipelineError, open_image, rebuild, translate

SAMPLES = Path(__file__).resolve().parents[1] / "samples"


class TestPipeline(unittest.TestCase):
    def setUp(self):
        self.region = {
            "id": "T01", "text": "Operating System", "translation": "作業系統",
            "polygon": [[315, 43], [783, 43], [783, 96], [315, 96]],
        }

    def test_rejects_wrong_formats(self):
        stream = BytesIO()
        Image.new("RGB", (20, 20)).save(stream, "GIF")
        for data in (b"invalid", stream.getvalue()):
            with self.subTest(data=data[:8]), self.assertRaises(PipelineError):
                open_image(data)

    def test_mask_limits_repair_and_empty_translation_keeps_original(self):
        original = open_image((SAMPLES / "os.png").read_bytes())
        result, repaired, ink, warnings, count = rebuild(original, [self.region])
        _, _, box, _, _ = rebuild(original, [self.region], "box")
        self.assertEqual((result.size, count, warnings), (original.size, 1, []))
        self.assertLess(np.count_nonzero(ink), np.count_nonzero(box))
        outside = np.asarray(ink) == 0
        np.testing.assert_array_equal(np.asarray(repaired)[outside], np.asarray(original)[outside])
        self.region["translation"] = ""
        preserved, _, _, _, count = rebuild(original, [self.region])
        self.assertEqual(count, 0)
        np.testing.assert_array_equal(np.asarray(preserved), np.asarray(original))

    def test_unfitted_translation_keeps_original(self):
        original = open_image((SAMPLES / "os.png").read_bytes())
        self.region.update(translation="翻譯" * 150, polygon=[[315, 43], [328, 43], [328, 52], [315, 52]])
        result, _, mask, warnings, count = rebuild(original, [self.region])
        self.assertEqual(count, 0)
        self.assertEqual(np.count_nonzero(mask), 0)
        self.assertTrue(warnings)
        np.testing.assert_array_equal(np.asarray(result), np.asarray(original))

    def test_gemini_contract_checks_identity_with_mock_response(self):
        with patch.dict("os.environ", {"GEMINI_API_KEY": "test-key"}), patch("urllib.request.urlopen") as connection:
            def set_response(items):
                message = {"candidates": [{"content": {"parts": [{"text": json.dumps(items)}]}}]}
                connection.return_value.__enter__.return_value = BytesIO(json.dumps(message).encode())

            set_response([{"id": "T02", "translation": "錯誤的 ID"}])
            with self.assertRaises(PipelineError):
                translate([self.region], "en", "zh-TW", "gemini")
            set_response([{"id": "T01", "translation": "作業系統"}])
            result, evidence = translate([self.region], "en", "zh-TW", "gemini")
            self.assertEqual(result, {"T01": "作業系統"})
            self.assertEqual(evidence["input"], [{"id": "T01", "text": "Operating System"}])
            body = json.loads(connection.call_args.args[0].data)
            self.assertIn("responseJsonSchema", body["generationConfig"])


if __name__ == "__main__":
    unittest.main()
