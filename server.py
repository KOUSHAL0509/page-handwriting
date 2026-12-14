"""Zero-dependency web server for PageHand with Render health endpoint and 40s self-ping."""

from __future__ import annotations

import argparse
import functools
import http.server
import os
import socketserver
import threading
import urllib.error
import urllib.request
import webbrowser
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
DEFAULT_PING_INTERVAL = 40


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    """Static file handler with explicit MIME types and lightweight health routes."""

    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".woff2": "font/woff2",
        ".woff": "font/woff",
        ".ttf": "font/ttf",
        ".js": "application/javascript; charset=utf-8",
        ".mjs": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".html": "text/html; charset=utf-8",
        ".svg": "image/svg+xml",
        ".json": "application/json; charset=utf-8",
    }

    def do_GET(self) -> None:
        if self.path.split("?", 1)[0] in ("/health", "/ping"):
            body = b'{"status":"ok"}\n'
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()

    def do_HEAD(self) -> None:
        if self.path.split("?", 1)[0] in ("/health", "/ping"):
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", "16")
            self.end_headers()
            return
        super().do_HEAD()

    def log_message(self, format: str, *args: object) -> None:
        # Keep health/self-ping requests quiet so Render logs remain readable
        if args and isinstance(args[0], str) and ("/health" in args[0] or "/ping" in args[0]):
            return
        super().log_message(format, *args)

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


class ReusableTCPServer(socketserver.ThreadingMixIn, socketserver.TCPServer):
    allow_reuse_address = os.name != "nt"
    daemon_threads = True


def _resolve_ping_url(explicit_url: str | None) -> str | None:
    raw = (explicit_url or os.environ.get("KEEP_ALIVE_URL") or os.environ.get("RENDER_EXTERNAL_URL") or "").strip()
    if not raw or not (raw.startswith("http://") or raw.startswith("https://")):
        return None
    base = raw.rstrip("/")
    if base.endswith("/health") or base.endswith("/ping"):
        return base
    return f"{base}/health"


def _self_ping_loop(ping_url: str, interval_seconds: int, stop_event: threading.Event) -> None:
    """Periodically ping the external service URL while the server is running."""
    while not stop_event.wait(interval_seconds):
        req = urllib.request.Request(
            ping_url,
            headers={"User-Agent": "PageHand-KeepAlive/1.0"},
            method="GET",
        )
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                resp.read(64)
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            print(f"[keep-alive] Ping failed ({ping_url}): {exc}")


def serve(
    host: str = "127.0.0.1",
    port: int = 8080,
    open_browser: bool = False,
    ping_url: str | None = None,
    ping_interval: int = DEFAULT_PING_INTERVAL,
) -> None:
    handler = functools.partial(QuietHandler, directory=str(ROOT_DIR))
    stop_event = threading.Event()
    ping_thread: threading.Thread | None = None

    with ReusableTCPServer((host, port), handler) as httpd:
        url = f"http://{host}:{port}/"
        print(f"PageHand server running at {url}", flush=True)

        target_ping_url = _resolve_ping_url(ping_url)
        safe_interval = max(10, int(ping_interval))
        if target_ping_url:
            print(f"Keep-alive self-ping enabled: {target_ping_url} every {safe_interval}s", flush=True)
            ping_thread = threading.Thread(
                target=_self_ping_loop,
                args=(target_ping_url, safe_interval, stop_event),
                daemon=True,
                name="keep-alive-ping",
            )
            ping_thread.start()

        print("Press Ctrl+C to stop.", flush=True)
        if open_browser:
            webbrowser.open(url)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nShutting down PageHand server.")
        finally:
            stop_event.set()
            if ping_thread is not None:
                ping_thread.join(timeout=1.0)


def main() -> None:
    env_port = os.environ.get("PORT")
    default_port = int(env_port) if env_port and env_port.isdigit() else 8080
    default_host = "0.0.0.0" if (env_port or os.environ.get("RENDER")) else "127.0.0.1"
    env_interval = os.environ.get("KEEP_ALIVE_INTERVAL")
    default_interval = int(env_interval) if env_interval and env_interval.isdigit() else DEFAULT_PING_INTERVAL

    parser = argparse.ArgumentParser(description="Run the PageHand handwriting web app.")
    parser.add_argument("--host", default=default_host, help=f"Bind address (default: {default_host})")
    parser.add_argument("--port", type=int, default=default_port, help=f"Port number (default: {default_port})")
    parser.add_argument("--open", action="store_true", help="Open the app in your default browser")
    parser.add_argument(
        "--ping-url",
        default=None,
        help="Optional URL to self-ping (defaults to KEEP_ALIVE_URL or RENDER_EXTERNAL_URL)",
    )
    parser.add_argument(
        "--ping-interval",
        type=int,
        default=default_interval,
        help=f"Seconds between keep-alive pings (default: {default_interval})",
    )
    args = parser.parse_args()
    serve(
        host=args.host,
        port=args.port,
        open_browser=args.open,
        ping_url=args.ping_url,
        ping_interval=args.ping_interval,
    )


if __name__ == "__main__":
    main()
