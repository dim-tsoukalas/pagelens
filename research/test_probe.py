import os
import unittest
from pathlib import Path
from unittest.mock import patch
import probe


class ProbeTest(unittest.TestCase):
    def test_pdf(self):
        path = Path(__file__).with_name("sample.pdf")
        r = probe.match(path, "The median delay fell")
        self.assertEqual(r["matching_pages"][0]["pdf_page"], 2)
        self.assertTrue(r["unique_page"])
        self.assertFalse(probe.match(path, "ten minutes")["unique_page"])
        self.assertFalse(probe.match(path, "No such result")["matching_pages"])

    @patch("probe.get")
    def test_doi(self, get):
        get.side_effect = [{"message":{"title":["Test"]}},
                           {"locations":[{"is_oa":True,"pdf_url":"https://example.org/a.pdf"},
                                         {"is_oa":False,"pdf_url":"https://example.org/b.pdf"}]}]
        self.assertEqual(len(probe.discover("10.1234/abc")["open_access_candidates"]), 1)

    @patch.dict(os.environ, {"NOTEBOOK_TOKEN":"test"})
    @patch("probe.get")
    def test_google_endpoint(self, get):
        probe.google("example")
        self.assertTrue(get.call_args.args[0].endswith("/notebooks/example/sources"))


if __name__ == "__main__":
    unittest.main()
