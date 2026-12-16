"""ColdLink HTTP Server — serves static frontend assets and /api/* SQLite REST endpoints."""

from __future__ import annotations

import json
import mimetypes
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from backend.db import init_db
from backend.handlers import ApiError, handle_api_request

ROOT_DIR = Path(__file__).resolve().parent
BLOCKED_TOP_LEVEL = {"backend", "server.py", "coldlink.db", ".git", ".gitignore", ".coldlink_secret"}


class ColdLinkRequestHandler(BaseHTTPRequestHandler):
    server_version = "ColdLinkHTTP/1.0"

    def log_message(self, fmt: str, *args: object) -> None:
        # Clean concise request logs
        print(f"[{self.log_date_time_string()}] {self.address_string()} - {fmt % args}")

    def _send_cors_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")

    def _send_json(self, status: int, payload: dict) -> None:
        data = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self._send_cors_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def _read_json_body(self) -> dict:
        length = int(self.headers.get("Content-Length", "0") or 0)
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        try:
            parsed = json.loads(raw.decode("utf-8"))
        except Exception:
            raise ApiError(400, "Invalid JSON request body.")
        if not isinstance(parsed, dict):
            raise ApiError(400, "JSON body must be an object.")
        return parsed

    def _dispatch_api(self, method: str) -> None:
        parsed = urlparse(self.path)
        query = parse_qs(parsed.query)
        try:
            body = self._read_json_body() if method in {"POST", "PUT", "PATCH"} else {}
            status, payload = handle_api_request(method, parsed.path, query, self.headers, body)
            self._send_json(status, payload)
        except ApiError as err:
            self._send_json(err.status, {"error": err.message})
        except Exception as exc:
            print(f"Internal error on {method} {parsed.path}: {exc}")
            self._send_json(500, {"error": "Internal server error."})

    def _serve_static(self) -> None:
        parsed = urlparse(self.path)
        rel = parsed.path.lstrip("/") or "index.html"
        target = (ROOT_DIR / rel).resolve()

        # Prevent directory traversal & hide backend/db/git files
        if ROOT_DIR not in target.parents and target != ROOT_DIR:
            self.send_error(403, "Forbidden")
            return

        rel_parts = target.relative_to(ROOT_DIR).parts
        if not rel_parts or rel_parts[0] in BLOCKED_TOP_LEVEL or rel_parts[0].startswith("."):
            self.send_error(404, "Not Found")
            return

        if target.is_dir():
            target = target / "index.html"

        if not target.is_file():
            self.send_error(404, "Not Found")
            return

        mime, _ = mimetypes.guess_type(str(target))
        content = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", f"{mime or 'application/octet-stream'}; charset=utf-8" if (mime or "").startswith("text/") or mime in {"application/javascript", "image/svg+xml"} else (mime or "application/octet-stream"))
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self._send_cors_headers()
        self.end_headers()

    def do_GET(self) -> None:
        if urlparse(self.path).path.startswith("/api/"):
            self._dispatch_api("GET")
        else:
            self._serve_static()

    def do_POST(self) -> None:
        if urlparse(self.path).path.startswith("/api/"):
            self._dispatch_api("POST")
        else:
            self.send_error(405, "Method Not Allowed")

    def do_PUT(self) -> None:
        if urlparse(self.path).path.startswith("/api/"):
            self._dispatch_api("PUT")
        else:
            self.send_error(405, "Method Not Allowed")

    def do_PATCH(self) -> None:
        if urlparse(self.path).path.startswith("/api/"):
            self._dispatch_api("PATCH")
        else:
            self.send_error(405, "Method Not Allowed")

    def do_DELETE(self) -> None:
        if urlparse(self.path).path.startswith("/api/"):
            self._dispatch_api("DELETE")
        else:
            self.send_error(405, "Method Not Allowed")


def run() -> None:
    init_db()
    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "8000"))
    server = ThreadingHTTPServer((host, port), ColdLinkRequestHandler)
    print(f"ColdLink server running at http://localhost:{port} (SQLite DB initialized)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down ColdLink server.")
        server.server_close()


if __name__ == "__main__":
    run()
