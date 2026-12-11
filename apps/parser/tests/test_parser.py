import base64
import io
import unittest
from unittest.mock import patch

from PIL import Image
from PIL.ExifTags import IFD

from jiaoji_parser.server import encode_photo, parse_document


class ParserTests(unittest.TestCase):
    def test_photo_variants_drop_gps(self):
        original = Image.new("RGB", (1500, 900), (128, 20, 50))
        exif = original.getexif()
        exif[IFD.GPSInfo] = {1: "N", 2: (31, 10, 0), 3: "E", 4: (121, 30, 0)}
        jpeg = io.BytesIO()
        original.save(jpeg, format="JPEG", exif=exif)
        with Image.open(io.BytesIO(jpeg.getvalue())) as source:
            self.assertIn(IFD.GPSInfo, source.getexif())
        with patch("jiaoji_parser.server.scan") as scanned:
            result = encode_photo(jpeg.getvalue(), "image/jpeg")
        scanned.assert_called_once()
        self.assertEqual([320, 720, 1440], [item["width"] for item in result["variants"]])
        for item in result["variants"]:
            with Image.open(io.BytesIO(base64.b64decode(item["webp"]))) as variant:
                self.assertEqual("WEBP", variant.format)
                self.assertFalse(variant.getexif())

    def test_document_uses_markitdown_after_scan(self):
        with patch("jiaoji_parser.server.scan") as scanned:
            result = parse_document(b"<main><h1>Example</h1><p>Text.</p></main>", "text/html")
        scanned.assert_called_once()
        self.assertIn("Example", result["pages"][0]["text"])
