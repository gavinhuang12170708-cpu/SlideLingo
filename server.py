"""Serve only the player assets and the optional explicitly selected video."""

import argparse
import json
import mimetypes
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re
import secrets
import threading
import webbrowser
from engine import Engine

WEB = Path(__file__).with_name("web")
ASSETS = {
    "/links.js": "links.js",
    "/": "index.html",
    "/app.js": "app.js",
    "/style.css": "style.css",
}


def byte_range(header, length):
    if not header:
        return 0, length - 1
    match = re.fullmatch(r"bytes=(\d*)-(\d*)", header)
    if not match or not any(match.groups()):
        raise ValueError
    a, b = match.groups()
    start = int(a) if a else max(0, length - int(b))
    end = min(length - 1, int(b)) if a and b else length - 1
    if not 0 <= start <= end:
        raise ValueError
    return start, end


def subtitle_files(movie, library):
    """Expose only indexed SRT files, never a path from an HTTP request."""
    files = {}
    if library.is_dir():
        for path in library.iterdir():
            if (
                path.suffix.lower() == ".srt"
                and path.is_file()
                and not path.is_symlink()
            ):
                files[path.name] = path
    if movie:
        for suffix in (
            ".zh.srt",
            ".zh-CN.srt",
            ".zh-cn.srt",
            ".chs.srt",
            ".srt",
            ".en.srt",
        ):
            path = movie.with_suffix(suffix)
            if path.is_file() and not path.is_symlink():
                files[path.name] = path
    return {
        "/subtitles/" + secrets.token_hex(16): p
        for p in files.values()
        if p.stat().st_size <= 8000000
    }


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def allowed(self):
        return self.headers.get("Host") == self.server.host and self.headers.get(
            "Sec-Fetch-Site"
        ) in (None, "none", "same-origin")

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; style-src 'self' 'unsafe-inline'; media-src 'self' blob: https:; frame-src https://www.youtube.com; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'",
        )
        super().end_headers()

    def respond(self, data):
        body = json.dumps(data).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if not self.allowed():
            return self.send_error(403)
        if self.path == "/config":
            return self.respond(self.server.config)
        if self.path in ASSETS:
            path = WEB / ASSETS[self.path]
        elif self.path in self.server.subtitles:
            path = self.server.subtitles[self.path]
        elif self.server.movie and self.path == self.server.config["src"]:
            path = self.server.movie
        else:
            return self.send_error(404)
        size = path.stat().st_size
        header = self.headers.get("Range")
        try:
            a, b = byte_range(header, size)
        except ValueError:
            return self.send_error(416)
        self.send_response(206 if header else 200)
        if header:
            self.send_header("Content-Range", f"bytes {a}-{b}/{size}")
        remaining = b - a + 1
        self.send_header("Content-Length", str(remaining))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header(
            "Content-Type",
            mimetypes.guess_type(path.name)[0] or "application/octet-stream",
        )
        self.end_headers()
        try:
            with path.open("rb") as f:
                f.seek(a)
                while remaining:
                    chunk = f.read(min(262144, remaining))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    remaining -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_POST(self):
        if (
            not self.allowed()
            or self.headers.get("Origin") != "http://" + self.server.host
        ):
            return self.send_error(403)
        if self.path != "/scan" or self.headers.get("Content-Type") != "image/jpeg":
            return self.send_error(400)
        length = self.headers.get("Content-Length", "")
        if not length.isdigit() or not 1 <= int(length) <= 4000000:
            return self.send_error(413)
        try:
            result = self.server.engine.scan(
                self.rfile.read(int(length)),
                cache=self.headers.get("X-Private-Frame") != "1",
            )
        except Exception as err:
            print("OCR error", type(err).__name__, flush=True)
            return self.send_error(422)
        self.respond(result)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--video", type=Path)
    parser.add_argument("--at", type=float, default=0)
    parser.add_argument("--no-open", action="store_true")
    args = parser.parse_args()
    app = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    app.host = f"127.0.0.1:{app.server_port}"
    app.engine = Engine()
    app.movie = args.video
    app.config = {}
    if app.movie:
        if not app.movie.is_file() or app.movie.suffix.lower() not in (
            ".mp4",
            ".m4v",
            ".mov",
            ".webm",
        ):
            parser.error("请选择本地视频文件")
        app.config = dict(
            src="/media/" + secrets.token_hex(16), name=app.movie.name, at=args.at
        )
    app.subtitles = subtitle_files(app.movie, WEB.parent / ".local" / "subtitles")
    app.config["subtitles"] = [
        {"name": path.name, "url": url} for url, path in app.subtitles.items()
    ]
    url = "http://" + app.host
    print(f"映译 SlideLingo  {url}  按 Control-C 停止", flush=True)
    if not args.no_open:
        threading.Timer(0.3, webbrowser.open, args=[url]).start()
    try:
        app.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        app.server_close()


if __name__ == "__main__":
    main()
