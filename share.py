#!/usr/bin/env python3

import os
import shutil
import signal
import subprocess
import sys
import tempfile


def main() -> int:
    if shutil.which("cloudflared") is None:
        print(
            "Error: cloudflared is not installed or not in PATH.\n"
            "Install it first: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/"
        )
        return 1

    blank_config = tempfile.NamedTemporaryFile(mode="w", suffix=".yml", delete=False)
    blank_config.write("{}\n")
    blank_config.close()

    command = [
        "cloudflared",
        "--config",
        blank_config.name,
        "tunnel",
        "--http-host-header",
        "127.0.0.1:9090",
        "--url",
        "http://127.0.0.1:9090",
    ]
    print("Starting Cloudflare quick tunnel for http://127.0.0.1:9090 ...")
    print("Press Ctrl+C to stop.\n")

    process = subprocess.Popen(command)

    def _shutdown(_signum, _frame) -> None:
        if process.poll() is None:
            process.terminate()

    signal.signal(signal.SIGINT, _shutdown)
    signal.signal(signal.SIGTERM, _shutdown)

    try:
        return process.wait()
    finally:
        try:
            os.unlink(blank_config.name)
        except FileNotFoundError:
            pass


if __name__ == "__main__":
    sys.exit(main())
