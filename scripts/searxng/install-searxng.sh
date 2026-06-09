#!/usr/bin/env bash
# Native SearXNG install for Debian/Ubuntu (no Docker).
# Run with sudo: sudo bash scripts/searxng/install-searxng.sh
set -euo pipefail

SEARX_HOME="/usr/local/searxng"
SEARX_SRC="${SEARX_HOME}/searxng-src"
VENV="${SEARX_HOME}/searx-pyenv"
REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SETTINGS_SRC="${REPO_ROOT}/scripts/searxng/settings.yml"
SETTINGS_DST="/etc/searxng/settings.yml"
UNIT_SRC="${REPO_ROOT}/scripts/searxng/searxng.service"
UNIT_DST="/etc/systemd/system/searxng.service"

if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
  echo "Run as root: sudo $0" >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y \
  python3-dev python3-babel python3-venv python-is-python3 \
  git build-essential libxslt-dev zlib1g-dev libffi-dev libssl-dev

if ! id -u searxng &>/dev/null; then
  useradd --shell /bin/bash --system \
    --home-dir "${SEARX_HOME}" \
    --comment 'SearXNG metasearch' searxng
fi

mkdir -p "${SEARX_HOME}"
chown -R searxng:searxng "${SEARX_HOME}"

if [[ ! -d "${SEARX_SRC}/.git" ]]; then
  sudo -u searxng git clone --depth 1 "https://github.com/searxng/searxng.git" "${SEARX_SRC}"
else
  sudo -u searxng git -C "${SEARX_SRC}" pull --ff-only || true
fi

if [[ ! -x "${VENV}/bin/python" ]]; then
  sudo -u searxng python3 -m venv "${VENV}"
fi

sudo -u searxng bash -c "
  set -e
  source '${VENV}/bin/activate'
  pip install -q -U pip setuptools wheel
  pip install -q -U pyyaml msgspec typing-extensions pybind11
  cd '${SEARX_SRC}'
  pip install -q --use-pep517 --no-build-isolation -e .
"

mkdir -p /etc/searxng
SECRET="$(openssl rand -hex 32)"
install -m 0644 "${SETTINGS_SRC}" "${SETTINGS_DST}"
sed -i "s/CHANGE_ME_RUN_INSTALL_SCRIPT/${SECRET}/" "${SETTINGS_DST}"
chown root:root "${SETTINGS_DST}"

install -m 0644 "${UNIT_SRC}" "${UNIT_DST}"
systemctl daemon-reload
systemctl enable searxng.service
systemctl restart searxng.service

echo "Waiting for SearXNG to listen on 0.0.0.0:8000…"
READY=0
for i in $(seq 1 60); do
  if curl -sf -o /dev/null --max-time 2 "http://127.0.0.1:8000/healthz" \
    || curl -sf -o /dev/null --max-time 2 "http://127.0.0.1:8000/"; then
    READY=1
    break
  fi
  sleep 1
done
if [[ "$READY" -ne 1 ]]; then
  echo "Warning: SearXNG did not respond on port 8000 yet. Check logs: journalctl -u searxng -e --no-pager" >&2
fi

echo "SearXNG installed. Status:"
systemctl --no-pager -l status searxng.service || true
echo ""
echo "Health: curl -sS -o /dev/null -w '%{http_code}' 'http://127.0.0.1:8000/healthz'"
echo "Search: curl -sS 'http://127.0.0.1:8000/search?q=test&format=json' | head -c 400"
