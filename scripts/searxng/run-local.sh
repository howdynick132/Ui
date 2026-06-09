#!/usr/bin/env bash
# Start SearXNG without systemd (dev / containers). Binds 0.0.0.0:8000 (all interfaces).
# Idempotent: reuses clone + venv under .searxng-local/
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
LOCAL="${ROOT}/.searxng-local"
SRC="${LOCAL}/searxng-src"
VENV="${LOCAL}/venv"
SETTINGS="${LOCAL}/settings-runtime.yml"
LOG="${LOCAL}/searxng.log"
PIDFILE="${LOCAL}/searxng.pid"

mkdir -p "${LOCAL}"

if [[ ! -d "${SRC}/.git" ]]; then
  echo "Cloning SearXNG…"
  git clone --depth 1 "https://github.com/searxng/searxng.git" "${SRC}"
fi

if [[ ! -x "${VENV}/bin/python" ]]; then
  echo "Creating venv…"
  python3 -m venv "${VENV}"
fi

echo "Installing Python deps (first run can take a few minutes)…"
"${VENV}/bin/pip" install -q -U pip setuptools wheel
"${VENV}/bin/pip" install -q pyyaml msgspec typing-extensions pybind11
(
  cd "${SRC}"
  # Same as install-searxng.sh: avoid isolated build env missing msgspec
  "${VENV}/bin/pip" install -q --use-pep517 --no-build-isolation -e .
)

SECRET="$(openssl rand -hex 32)"
cp "${ROOT}/scripts/searxng/settings.yml" "${SETTINGS}"
sed -i "s/^  secret_key:.*/  secret_key: \"${SECRET}\"/" "${SETTINGS}"

if [[ -f "${PIDFILE}" ]]; then
  OLD="$(cat "${PIDFILE}" 2>/dev/null || true)"
  if [[ -n "${OLD}" ]] && kill -0 "${OLD}" 2>/dev/null; then
    echo "Stopping previous SearXNG (pid ${OLD})…"
    kill "${OLD}" 2>/dev/null || true
    sleep 1
  fi
fi

echo "Starting SearXNG on http://0.0.0.0:8000 (all interfaces) …"
cd "${SRC}"
nohup env SEARXNG_SETTINGS_PATH="${SETTINGS}" "${VENV}/bin/python" -m searx.webapp >>"${LOG}" 2>&1 &
echo $! >"${PIDFILE}"

for i in $(seq 1 120); do
  if curl -sf -o /dev/null --max-time 2 "http://127.0.0.1:8000/healthz" \
    || curl -sf -o /dev/null --max-time 2 "http://127.0.0.1:8000/"; then
    echo "SearXNG is up (pid $(cat "${PIDFILE}"))."
    exit 0
  fi
  sleep 1
done

echo "SearXNG did not become ready. Last log lines:" >&2
tail -80 "${LOG}" >&2 || true
exit 1
