import base64
import io
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from PIL import Image
from PIL.ExifTags import IFD

from jiaoji_parser.server import encode_photo, parse_document, pdf_pages


class ParserTests(unittest.TestCase):
    def test_pdf_reads_text_layer_and_ocr_for_image_pages(self):
        class Page:
            def __init__(self, text):
                self.text = text

            def extract_text(self):
                return self.text

        class Reader:
            is_encrypted = False
            pages = [Page("A résumé with embedded text."), Page("")]

        class Rendered:
            def __enter__(self):
                return self

            def __exit__(self, *_):
                return None

            def __getitem__(self, index):
                return SimpleNamespace(
                    render=lambda scale: SimpleNamespace(to_pil=lambda: f"page-{index}")
                )

        with (
            patch("jiaoji_parser.server.PdfReader", return_value=Reader()),
            patch("jiaoji_parser.server.pypdfium2.PdfDocument", return_value=Rendered()),
            patch(
                "jiaoji_parser.server.pytesseract.image_to_string",
                return_value="识别出的扫描件正文",
            ) as ocr,
        ):
            pages = pdf_pages(b"%PDF-test")

        self.assertEqual(
            [
                {"page": 1, "text": "A résumé with embedded text."},
                {"page": 2, "text": "识别出的扫描件正文"},
            ],
            pages,
        )
        ocr.assert_called_once()

    def test_pdf_rejects_encrypted_and_oversized_documents(self):
        for encrypted, count in ((True, 0), (False, 101)):
            reader = SimpleNamespace(is_encrypted=encrypted, pages=[None] * count)
            with self.subTest(encrypted=encrypted, pages=count):
                with patch("jiaoji_parser.server.PdfReader", return_value=reader):
                    with self.assertRaisesRegex(ValueError, "encrypted or too many PDF pages"):
                        pdf_pages(b"%PDF-test")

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
