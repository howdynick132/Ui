#!/usr/bin/env python3
"""
Start the Local Chat Next.js app on 0.0.0.0:9090 for LAN access.
Prerequisites: Node.js 20+, npm install, Prisma migrate (see README).
"""

from __future__ import annotations

import os
import socket
import subprocess
import sys
import time
from pathlib import Path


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


def restart_ollama() -> None:
    """Restart Ollama service to ensure clean GPU initialization."""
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
    if not searxng_port_open() and os.environ.get("SKIP_LOCAL_SEARXNG_AUTOSTART") != "1" and local_searx_script.is_file():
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

    # Keep Prisma client + SQLite in sync with schema (avoids stale client / missing columns).
    gen = subprocess.run(["npx", "prisma", "generate"], cwd=root, check=False)
    if gen.returncode != 0:
        print("Warning: prisma generate failed — chat DB calls may error until you run: npx prisma generate", file=sys.stderr)
    subprocess.run(["npx", "prisma", "db", "push", "--skip-generate"], cwd=root, check=False)

    # Delegate to npm so package.json controls next dev / flags
    try:
        subprocess.run(
            ["npm", "run", "dev"],
            cwd=root,
            check=False,
        )
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
