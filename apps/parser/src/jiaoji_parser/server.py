import asyncio
import base64
import hmac
import io
import os
import socket
import struct
import zipfile
from pathlib import Path

import cv2
import numpy as np
import pypdfium2
import pytesseract
import uvicorn
from fastapi import FastAPI, HTTPException, Request
from markitdown import MarkItDown, StreamInfo
from PIL import Image, ImageOps, UnidentifiedImageError
from pypdf import PdfReader

MAX_BYTES = 20 * 1024 * 1024
MAX_TEXT = 240_000
MAX_PAGES = 100
Image.MAX_IMAGE_PIXELS = 24_000_000
DOC_EXTENSIONS = {
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": (".docx", "word/document.xml"),
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": (".pptx", "ppt/presentation.xml"),
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": (".xlsx", "xl/workbook.xml"),
    "text/html": (".html", ""),
    "text/markdown": (".md", ""),
    "text/plain": (".txt", ""),
}
PHOTO_TYPES = {"image/jpeg": "JPEG", "image/png": "PNG", "image/webp": "WEBP"}
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
worker_slots = asyncio.Semaphore(2)


def scan(content: bytes):
    host = os.environ.get("CLAMAV_HOST", "127.0.0.1")
    port = int(os.environ.get("CLAMAV_PORT", "3310"))
    try:
        with socket.create_connection((host, port), timeout=20) as connection:
            connection.sendall(b"zINSTREAM\x00")
            for offset in range(0, len(content), 64 * 1024):
                chunk = content[offset : offset + 64 * 1024]
                connection.sendall(struct.pack(">I", len(chunk)) + chunk)
            connection.sendall(struct.pack(">I", 0))
            response = connection.makefile("rb").read(4096).rstrip(b"\x00")
    except OSError as exc:
        raise HTTPException(503, "文件扫描服务不可用") from exc
    if response.endswith(b" FOUND"):
        raise HTTPException(422, "文件未通过安全扫描")
    if response != b"stream: OK":
        raise HTTPException(503, "扫描结果不可用")


async def read_upload(request: Request):
    token = os.environ.get("MATERIAL_PARSER_TOKEN")
    received = request.headers.get("authorization", "")
    if not token or not hmac.compare_digest(received.encode(), f"Bearer {token}".encode()):
        raise HTTPException(401, "缺少解析服务凭据")
    mime = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if mime not in DOC_EXTENSIONS and mime not in PHOTO_TYPES and mime != "application/pdf":
        raise HTTPException(415, "文件类型不受支持")
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > MAX_BYTES:
            raise HTTPException(413, "文件太大")
        body.extend(chunk)
    if not body:
        raise HTTPException(422, "文件是空的")
    return bytes(body), mime


def pdf_pages(content: bytes):
    if not content.startswith(b"%PDF-"):
        raise ValueError("incorrect PDF signature")
    source = PdfReader(io.BytesIO(content), strict=False)
    if source.is_encrypted or len(source.pages) > MAX_PAGES:
        raise ValueError("encrypted or too many PDF pages")
    pages = []
    remaining = MAX_TEXT
    with pypdfium2.PdfDocument(content) as rendered:
        for index, page in enumerate(source.pages):
            text = (page.extract_text() or "").strip()
            if len(text) < 12:
                image = rendered[index].render(scale=1.5).to_pil()
                text = pytesseract.image_to_string(
                    image, lang=os.environ.get("MATERIAL_OCR_LANG", "eng+chi_sim"), timeout=15
                ).strip()
            pages.append({"page": index + 1, "text": text[:remaining]})
            remaining -= min(len(text), remaining)
            if remaining <= 0:
                break
    return pages


def parse_document(content: bytes, mime: str):
    scan(content)
    if mime == "application/pdf":
        return {"pages": pdf_pages(content)}
    extension, container_entry = DOC_EXTENSIONS[mime]
    if container_entry:
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            entries = archive.infolist()
            if len(entries) > 1500 or sum(entry.file_size for entry in entries) > 75 * 1024 * 1024:
                raise ValueError("document container too large")
            if container_entry not in archive.namelist():
                raise ValueError("incorrect document container")
    else:
        content.decode("utf-8-sig")
    text = MarkItDown(enable_plugins=False).convert_stream(
        io.BytesIO(content), stream_info=StreamInfo(extension=extension, mimetype=mime)
    ).markdown
    return {"pages": [{"page": 1, "text": text[:MAX_TEXT]}]}


def encode_photo(content: bytes, mime: str):
    scan(content)
    with Image.open(io.BytesIO(content)) as source:
        if source.format != PHOTO_TYPES[mime] or source.width * source.height > Image.MAX_IMAGE_PIXELS:
            raise ValueError("incorrect image format or image too large")
        if getattr(source, "is_animated", False):
            raise ValueError("animated image")
        image = ImageOps.exif_transpose(source).convert("RGB")
    clean = Image.new("RGB", image.size)
    clean.paste(image)
    sample = clean.copy()
    sample.thumbnail((900, 900))
    gray = cv2.cvtColor(np.asarray(sample), cv2.COLOR_RGB2GRAY)
    cascade = cv2.CascadeClassifier(str(Path(cv2.data.haarcascades) / "haarcascade_frontalface_default.xml"))
    face_count = len(cascade.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=5, minSize=(24, 24)))
    variants = []
    for size in (320, 720, 1440):
        scaled = clean.copy()
        scaled.thumbnail((size, size))
        output = io.BytesIO()
        scaled.save(output, format="WEBP", quality=85, method=4)
        variants.append({"width": scaled.width, "webp": base64.b64encode(output.getvalue()).decode("ascii")})
    return {"width": clean.width, "height": clean.height, "face_count": face_count, "variants": variants}


async def run_parser(request, allowed, transform):
    content, mime = await read_upload(request)
    if mime not in allowed:
        raise HTTPException(415, "文件类型不受支持")
    async with worker_slots:
        try:
            return await asyncio.to_thread(transform, content, mime)
        except HTTPException:
            raise
        except (ValueError, UnicodeError, UnidentifiedImageError, OSError, zipfile.BadZipFile) as exc:
            raise HTTPException(422, "无法解析该文件") from exc


@app.get("/health")
async def health():
    return {"ok": True}


@app.post("/document")
async def document(request: Request):
    return await run_parser(request, {*DOC_EXTENSIONS, "application/pdf"}, parse_document)


@app.post("/image")
async def image(request: Request):
    return await run_parser(request, PHOTO_TYPES, encode_photo)


def main():
    uvicorn.run(app, host=os.environ.get("MATERIAL_PARSER_HOST", "127.0.0.1"), port=int(os.environ.get("MATERIAL_PARSER_PORT", "4052")))
