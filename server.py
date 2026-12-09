import argparse
import base64
import binascii
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import traceback

import cv2
import numpy as np

from pipeline import LANGUAGES, MAX_BLOCKS, MAX_BYTES, ROOT, PipelineError, b64, detect, open_image, rebuild, translate

FILES = {
    "/": ("web/index.html", "text/html; charset=utf-8"),
    "/style.css": ("web/style.css", "text/css; charset=utf-8"),
    "/app.js": ("web/app.js", "text/javascript; charset=utf-8"),
    "/samples/os.png": ("samples/os.png", "image/png"),
    "/samples/data.jpg": ("samples/data.jpg", "image/jpeg"),
}


def validate_regions(regions, size):
    if not isinstance(regions, list) or not 1 <= len(regions) <= MAX_BLOCKS:
        raise PipelineError("文字區塊數量無效。")
    checked = []
    for number, region in enumerate(regions, 1):
        expected = f"T{number:02d}"
        if not isinstance(region, dict) or region.get("id") != expected:
            raise PipelineError("文字區塊 ID 無效，請重新辨識。")
        text, translation, polygon = (region.get(field) for field in ("text", "translation", "polygon"))
        if not isinstance(text, str) or not isinstance(translation, str) or len(text) > 500 or len(translation) > 300:
            raise PipelineError("原文或譯文長度超出上限。")
        if not isinstance(polygon, list) or len(polygon) != 4 or any(
            not isinstance(point, list) or len(point) != 2 or
            any(type(value) is not int or not 0 <= value < limit for value, limit in zip(point, size))
            for point in polygon
        ):
            raise PipelineError("文字座標無效。")
        if abs(cv2.contourArea(np.asarray(polygon, np.int32))) < 16:
            raise PipelineError("文字區域太小。")
        checked.append({"id": expected, "text": text, "translation": translation, "polygon": polygon})
    return checked


def image_from(payload):
    data = payload.get("image")
    if not isinstance(data, str) or len(data) > 4 * ((MAX_BYTES + 2) // 3):
        raise PipelineError("請選擇 10 MB 以內的圖片。")
    return open_image(base64.b64decode(data, validate=True))


class Handler(BaseHTTPRequestHandler):
    def send(self, status, body, content_type):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'self'; img-src 'self' data: blob:; base-uri 'none'; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, status, payload):
        self.send(status, json.dumps(payload, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8")

    def do_GET(self):
        if self.path == "/api/config":
            self.send_json(200, {"gemini": bool(os.getenv("GEMINI_API_KEY")), "windows": os.name == "nt"})
        elif self.path in FILES:
            file, mime = FILES[self.path]
            self.send(200, (ROOT / file).read_bytes(), mime)
        else:
            self.send_json(404, {"error": "找不到頁面。"})

    def do_POST(self):
        if self.path not in ("/api/ocr", "/api/translate", "/api/rebuild"):
            self.send_json(404, {"error": "找不到端點。"})
            return
        try:
            if self.headers.get_content_type() != "application/json":
                raise PipelineError("請以 JSON 傳送資料。")
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length < 15 * 1024 * 1024:
                raise PipelineError("上傳內容為空或超過上限。")
            payload = json.loads(self.rfile.read(length))
            if not isinstance(payload, dict):
                raise PipelineError("請求格式錯誤。")
            if self.path == "/api/translate":
                source, target, mode = (payload.get(key) for key in ("source", "target", "mode"))
                regions = payload.get("regions")
                if not isinstance(regions, list) or not 1 <= len(regions) <= MAX_BLOCKS or any(
                    not isinstance(r, dict) or r.get("id") != f"T{number:02d}" or
                    not isinstance(r.get("text"), str) or not 1 <= len(r["text"]) <= 500
                    for number, r in enumerate(regions, 1)
                ):
                    raise PipelineError("無效的翻譯區塊。")
                if not all(isinstance(value, str) for value in (source, target, mode)):
                    raise PipelineError("請選擇翻譯模式及語言。")
                translations, evidence = translate(regions, source, target, mode)
                response = {"translations": translations, "evidence": evidence}
            else:
                image = image_from(payload)
                if self.path == "/api/ocr":
                    source, engine = payload.get("source"), payload.get("engine")
                    if not isinstance(source, str) or source not in LANGUAGES or not isinstance(engine, str):
                        raise PipelineError("請選擇原文語言及 OCR 引擎。")
                    response = {"regions": detect(image, source, engine), "original": b64(image),
                                "width": image.width, "height": image.height}
                else:
                    regions = validate_regions(payload.get("regions"), image.size)
                    mask_style = payload.get("mask")
                    if mask_style not in ("ink", "box"):
                        raise PipelineError("遮罩模式無效。")
                    result, repaired, mask, warnings, count = rebuild(image, regions, mask_style)
                    response = {"result": b64(result), "repaired": b64(repaired), "mask": b64(mask),
                                "warnings": warnings, "count": count}
        except PipelineError as exc:
            self.send_json(400, {"error": str(exc)})
        except (UnicodeError, ValueError, binascii.Error):
            self.send_json(400, {"error": "請求格式錯誤或圖片無法解碼。"})
        except Exception:
            traceback.print_exc()
            self.send_json(500, {"error": "系統處理失敗，請確認圖片與伺服器設定。"})
        else:
            self.send_json(200, response)


def main():
    parser = argparse.ArgumentParser(description="LayoutAI image translation")
    parser.add_argument("--port", type=int, default=8765)
    options = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", options.port), Handler) as server:
        print(f"LayoutAI  http://127.0.0.1:{options.port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
