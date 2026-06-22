#!/usr/bin/env python3
"""
Start the Local Chat Next.js app on 0.0.0.0:9090 for LAN access.
Prerequisites: Node.js 20+, npm install, Prisma migrate (see README).

On Windows, if `python launch.py` fails (broken Python on PATH), use:
  launch.bat
or:
  py -3.12 launch.py
"""

from __future__ import annotations

import os
import platform
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path

IS_WINDOWS = platform.system() == "Windows"


def run_cmd(cmd: list[str], *, cwd: Path, timeout: int | None = None, check: bool = False) -> subprocess.CompletedProcess:
    """Run npm/npx reliably on Windows (.cmd shims need shell=True)."""
    kwargs: dict = {"cwd": cwd, "check": check}
    if timeout is not None:
        kwargs["timeout"] = timeout
    if IS_WINDOWS:
        kwargs["shell"] = True
        return subprocess.run(subprocess.list2cmdline(cmd), **kwargs)
    return subprocess.run(cmd, **kwargs)


def primary_lan_ip() -> str | None:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except OSError:
        return None


def ollama_port_open() -> bool:
    """Check if Ollama is listening on port 11434."""
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        s.settimeout(0.5)
        s.connect(("127.0.0.1", 11434))
        s.close()
        return True
    except OSError:
        return False


def stop_dev_server(port: int) -> None:
    """Release port and Prisma engine DLL locks before regenerate (Windows EPERM)."""
    if IS_WINDOWS:
        run_cmd(
            [
                "powershell",
                "-NoProfile",
                "-Command",
                (
                    f"Get-NetTCPConnection -LocalPort {port} -ErrorAction SilentlyContinue "
                    "| ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }"
                ),
            ],
            cwd=Path.cwd(),
        )
        time.sleep(2)
        return
    run_cmd(["fuser", "-k", f"{port}/tcp"], cwd=Path.cwd())


def restart_ollama() -> None:
    """Restart Ollama service to ensure clean GPU initialization (Linux systemd only)."""
    if IS_WINDOWS or shutil.which("systemctl") is None:
        return
    print()
    print("  Restarting Ollama service for GPU initialization...")
    try:
        subprocess.run(["sudo", "systemctl", "restart", "ollama"], check=False, timeout=30)
        print("  Waiting for Ollama to come online...")
        for attempt in range(30):
            if ollama_port_open():
                print("  Ollama is ready.")
                return
            time.sleep(1)
        print("  Warning: Ollama did not respond after restart.", file=sys.stderr)
    except Exception as e:
        print(f"  Warning: Failed to restart Ollama: {e}", file=sys.stderr)


def main() -> None:
    root = Path(__file__).resolve().parent
    os.chdir(root)
    pkg = root / "package.json"
    if not pkg.is_file():
        print("Error: package.json not found. Run from project root.", file=sys.stderr)
        sys.exit(1)

    env_file = root / ".env"
    env_example = root / ".env.example"
    if not env_file.is_file() and env_example.is_file():
        env_file.write_text(env_example.read_text(encoding="utf-8"), encoding="utf-8")
        print("  Created .env from .env.example")

    port = 9090
    host = "0.0.0.0"

    lan = primary_lan_ip()
    print()
    print("Starting Local Chat (Next.js)")
    print(f"  Binding: {host}:{port}")
    print()
    print("  Local:   http://127.0.0.1:%d" % port)
    if lan:
        print("  Network: http://%s:%d" % (lan, port))
    else:
        print("  Network: (could not detect LAN IP — use this machine's IP):%d" % port)
    print()
    print("Press Ctrl+C to stop.")
    print()

    def searxng_port_open() -> bool:
        try:
            s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            s.settimeout(0.4)
            s.connect(("127.0.0.1", 8000))
            s.close()
            return True
        except OSError:
            return False

    local_searx_script = root / "scripts" / "searxng" / "run-local.sh"
    if (
        not IS_WINDOWS
        and not searxng_port_open()
        and os.environ.get("SKIP_LOCAL_SEARXNG_AUTOSTART") != "1"
        and local_searx_script.is_file()
        and shutil.which("bash") is not None
    ):
        print()
        print(
            "  No SearXNG on 127.0.0.1:8000 — starting local instance "
            "(scripts/searxng/run-local.sh). First run may take a few minutes.",
            flush=True,
        )
        subprocess.run(
            ["bash", str(local_searx_script)],
            cwd=root,
            timeout=600,
            check=False,
        )

    if not searxng_port_open():
        print()
        print(
            "  NOTE: Nothing is accepting connections on 127.0.0.1:8000 (SearXNG).",
            file=sys.stderr,
        )
        print(
            "  Web search in chat will fail until SearXNG is running. Typical fix:",
            file=sys.stderr,
        )
        print(
            "    bash scripts/searxng/run-local.sh",
            file=sys.stderr,
        )
        print(
            "  With systemd: sudo bash scripts/searxng/install-searxng.sh && sudo systemctl enable --now searxng",
            file=sys.stderr,
        )
        print(
            "  Or set SEARXNG_BASE_URL in .env if SearXNG runs elsewhere.",
            file=sys.stderr,
        )
        print(
            "  Disable auto-start: SKIP_LOCAL_SEARXNG_AUTOSTART=1 python3 launch.py",
            file=sys.stderr,
        )
        print()

    # Restart Ollama to ensure GPU detection works correctly.
    # This works around a race condition in Ollama's startup where GPU detection
    # can fail intermittently if runners don't initialize in the right sequence.
    if os.environ.get("SKIP_OLLAMA_RESTART") != "1":
        restart_ollama()

    # Stale .next copied from Linux/macOS can break Turbopack junction creation on Windows.
    next_cache = root / ".next"
    migrated_marker = root / ".next-windows-migrated"
    if IS_WINDOWS and next_cache.is_dir() and not migrated_marker.is_file():
        shutil.rmtree(next_cache, ignore_errors=True)
        migrated_marker.write_text("ok", encoding="utf-8")

    # Keep Prisma client + SQLite in sync with schema (avoids stale client / missing columns).
    stop_dev_server(port)
    run_cmd(["npx", "prisma", "db", "push", "--skip-generate"], cwd=root)

    # Delegate to npm so package.json controls next dev / flags (predev runs prisma generate once).
    try:
        run_cmd(["npm", "run", "dev"], cwd=root)
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
