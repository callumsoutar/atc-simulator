#!/usr/bin/env python3
"""
Tiny local STT helper for the ATC simulator.

Default endpoint:
  POST http://127.0.0.1:8765/transcribe

Backends (in priority order):
  1) faster-whisper (fully local/free)
  2) OpenAI API (optional, requires OPENAI_API_KEY)
"""

from __future__ import annotations

import json
import os
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Optional


HOST = os.getenv("STT_HOST", "127.0.0.1")
PORT = int(os.getenv("STT_PORT", "8765"))
MODEL_NAME = os.getenv("STT_MODEL", "tiny.en")
FORCE_BACKEND = os.getenv("STT_BACKEND", "").strip().lower() or None

_fw_model = None
_backend_cache: Optional[str] = None
_backend_error: Optional[str] = None


def _try_init_faster_whisper():
    global _fw_model
    if _fw_model is not None:
        return _fw_model
    from faster_whisper import WhisperModel  # type: ignore

    compute_type = os.getenv("STT_COMPUTE_TYPE", "int8")
    device = os.getenv("STT_DEVICE", "auto")
    _fw_model = WhisperModel(MODEL_NAME, device=device, compute_type=compute_type)
    return _fw_model


def _transcribe_faster_whisper(audio_path: str) -> str:
    model = _try_init_faster_whisper()
    segments, _ = model.transcribe(audio_path, language="en", vad_filter=True)
    return " ".join(segment.text.strip() for segment in segments if segment.text.strip())


def _transcribe_openai(audio_path: str) -> str:
    from openai import OpenAI  # type: ignore

    api_key = os.getenv("OPENAI_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("OPENAI_API_KEY is not set.")
    model = os.getenv("OPENAI_STT_MODEL", "gpt-4o-mini-transcribe")
    client = OpenAI(api_key=api_key)
    with open(audio_path, "rb") as handle:
        response = client.audio.transcriptions.create(model=model, file=handle)
    text = getattr(response, "text", "") or ""
    return text.strip()


def _choose_backend() -> str:
    global _backend_cache, _backend_error
    if _backend_cache:
        return _backend_cache

    preferred = [FORCE_BACKEND] if FORCE_BACKEND else ["faster-whisper", "openai"]
    errors = []
    for backend in preferred:
        if backend == "faster-whisper":
            try:
                _try_init_faster_whisper()
                _backend_cache = backend
                return backend
            except Exception as exc:  # pragma: no cover - defensive
                errors.append(f"faster-whisper unavailable: {exc}")
        elif backend == "openai":
            try:
                if not os.getenv("OPENAI_API_KEY", "").strip():
                    raise RuntimeError("OPENAI_API_KEY missing")
                _backend_cache = backend
                return backend
            except Exception as exc:  # pragma: no cover - defensive
                errors.append(f"openai unavailable: {exc}")
        elif backend:
            errors.append(f"unknown backend '{backend}'")

    _backend_error = "; ".join(errors) if errors else "No backend configured."
    raise RuntimeError(
        _backend_error
        + " Install faster-whisper (pip install faster-whisper) or set OPENAI_API_KEY."
    )


def _transcribe(audio_path: str) -> str:
    backend = _choose_backend()
    if backend == "faster-whisper":
        return _transcribe_faster_whisper(audio_path)
    if backend == "openai":
        return _transcribe_openai(audio_path)
    raise RuntimeError(f"Unsupported backend: {backend}")


class Handler(BaseHTTPRequestHandler):
    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "POST, GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def _json(self, status: int, payload: dict):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self._cors()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):  # noqa: N802
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):  # noqa: N802
        if self.path != "/health":
            self._json(404, {"error": "Not found"})
            return
        try:
            backend = _choose_backend()
            self._json(200, {"ok": True, "backend": backend, "model": MODEL_NAME})
        except Exception as exc:
            self._json(503, {"ok": False, "error": str(exc)})

    def do_POST(self):  # noqa: N802
        if self.path != "/transcribe":
            self._json(404, {"error": "Not found"})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0:
            self._json(400, {"error": "Empty body"})
            return

        data = self.rfile.read(length)
        suffix = ".wav"
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as temp:
            temp.write(data)
            temp_path = temp.name

        try:
            text = _transcribe(temp_path)
            self._json(200, {"text": text})
        except Exception as exc:
            self._json(500, {"error": str(exc)})
        finally:
            try:
                os.unlink(temp_path)
            except FileNotFoundError:
                pass

    def log_message(self, format: str, *args):  # noqa: A003
        return


def main():
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"[stt] listening on http://{HOST}:{PORT}")
    try:
        backend = _choose_backend()
        print(f"[stt] backend: {backend} (model={MODEL_NAME})")
    except Exception as exc:
        print(f"[stt] backend not ready: {exc}")
    server.serve_forever()


if __name__ == "__main__":
    main()
