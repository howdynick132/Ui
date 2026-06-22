# Local Chat

A self-hosted, Open WebUI–inspired chat interface for **Ollama**. It runs as a single **Next.js** app with **SQLite** + **Prisma**, session login, first-user setup, streaming replies, and a collapsible sidebar.

## Requirements

- **Node.js** 20 or newer
- **npm**
- **Python 3** (for `launch.py` only)
- **Ollama** running and reachable from this machine (default `http://127.0.0.1:11434`)

## First-time setup

```bash
cd /opt/userinterface
cp .env.example .env
# Edit .env if needed (especially DATABASE_URL and OLLAMA_BASE_URL)

npm install
npx prisma migrate dev
```

`npm install` runs `prisma generate` via the `postinstall` script.

## Run

```bash
python launch.py
```

Or directly:

```bash
npm run dev
```

The app listens on **`0.0.0.0:9090`** so other devices on your LAN can open it. The launcher prints **local** and **network** URLs.

**Note:** `python launch.py` automatically restarts the Ollama service on startup to ensure GPU detection works correctly. This works around a race condition in Ollama's initialization where GPU discovery can fail intermittently. If you want to skip this behavior, set `SKIP_OLLAMA_RESTART=1 python launch.py`.

### Production-style run

```bash
npm run build
npm run start
```

(Same host and port as `package.json` scripts.)

## Configuration

| Variable | Description |
|----------|-------------|
| `DATABASE_URL` | SQLite file URL relative to `prisma/schema.prisma`, e.g. `file:./dev.db` |
| `OLLAMA_BASE_URL` | Ollama server base URL (no trailing slash) |
| `SESSION_SECRET` | Reserved for future use; set a long random value in production |
| `DEFAULT_OLLAMA_MODEL` | Optional default model name for **new** chats only (no hardcoded fallback) |
| `ENABLE_HOST_POWER_CONTROLS` | Optional: set to `0` to disable **Admin → Server** reboot/shutdown and scheduled auto-reboot. Default is enabled; the process needs permission to run host `shutdown`/`reboot` (often root). |

The Ollama server URL is set with **`OLLAMA_BASE_URL`** (see table above). Users can set a **default model** from **Settings** (account menu → Settings modal).

### Settings and prompts

- **Personal system prompt** (Settings → Personalization) applies only to your account and is combined with chat history when calling Ollama.
- **Global system prompt** (Admin → Settings → General) applies to **every user’s** chats, before personal prompts and optional memories.
- **Memories** (Settings → Personalization) can be listed and edited in the Memory manager; when enabled, they are injected into the system context for your requests only.

### Admin panel

The first registered user is an **admin**. Admins see **Admin** in the account menu and can open **`/admin`**: **Users**, **Settings** (sub-sections General, Connections, Models, Web Search), and **Server** (stats, power actions, auto-reboot). Legacy URLs `/admin/models`, `/admin/connections`, and `/admin/web-search` redirect into Settings with the matching tab. Non-admins are redirected away from `/admin`.

Host **Reboot** / **Shutdown** and **auto-reboot** call the system `shutdown` command when enabled. Set `ENABLE_HOST_POWER_CONTROLS=0` if you must disable that (e.g. restricted environments).

### Web search (SearXNG)

Optional **per-message web search** uses a self-hosted [SearXNG](https://github.com/searxng/searxng) instance. The app talks to it over HTTP (default **`http://127.0.0.1:8000`**); the base URL and behavior are configured in **Admin → Settings → Web Search** (`AppConfig` in the database). You can override the URL with **`SEARXNG_BASE_URL`** in `.env` (wins over the database) — use this when the Next.js app runs in **Docker** and SearXNG runs on the machine hosting Docker, e.g. `http://host.docker.internal:8000` (also settable in Admin).

**`ECONNREFUSED` / “Searched 0 sites”** means nothing is listening on that host and port: start SearXNG (`sudo systemctl start searxng`) and confirm with the `curl` commands below. `python launch.py` warns at startup if port **8000** is closed.

**Install and run (native, no Docker)**

From the app directory (same place you run `npm install`):

```bash
cd /opt/userinterface
sudo bash scripts/searxng/install-searxng.sh
```

The script installs dependencies, clones/updates SearXNG under `/usr/local/searxng/searxng-src`, creates a Python venv, installs the committed `settings.yml` to `/etc/searxng/settings.yml`, installs the bundled `searxng.service`, and enables the unit.

**No systemd (containers, some dev setups):** run a user-space SearXNG on `127.0.0.1:8000` (clone + venv under `.searxng-local/`). `python launch.py` tries this automatically when port 8000 is free; or run manually:

```bash
bash scripts/searxng/run-local.sh
```

```bash
sudo systemctl enable --now searxng
sudo systemctl restart searxng
sudo systemctl status searxng
```

If you installed SearXNG earlier and the service fails to start, reinstall the unit from the repo (the template uses `python -m searx.webapp`, which is more reliable than invoking `searx/webapp.py` directly):

```bash
sudo cp scripts/searxng/searxng.service /etc/systemd/system/searxng.service
sudo systemctl daemon-reload
sudo systemctl restart searxng
```

**Health checks**

```bash
curl -sS 'http://127.0.0.1:8000/healthz' | head
# or
curl -sS 'http://127.0.0.1:8000/search?q=test&format=json' | head
```

**Quick test checklist**

1. `systemctl status searxng` — active, listening on **8000**
2. `curl` JSON search as above returns JSON
3. **Admin → Settings → Web Search** — enable web search; status shows **Connected** when SearXNG is up
4. In chat: **+** → **Web search** (globe armed) → ask something current; you should see **Searching the web** then the reply
5. Turn web search off in admin — the **Web search** menu entry disappears

Regenerating an assistant message does **not** re-run web search.

### Chat behavior

- Opening **Chat** with no conversation selected **creates a new chat** automatically.
- New chats start with **no model** until you pick one in the dropdown (or use **Settings** (modal) → default model / `DEFAULT_OLLAMA_MODEL`).
- Each completion request uses Ollama **`keep_alive: "5m"`** so the model stays loaded for five minutes after a response, then Ollama can unload it automatically.
- **Eject** next to the model selector calls Ollama to **unload that model immediately** (best-effort).
- **File attachments**: text files are inlined into the prompt; images are sent for multimodal models. Prior turns stay text-only in history.
- **Web search** (when enabled by an admin): optional per send via the **+** menu; search runs before the model streams, and a **Searched** block appears in the message (similar to thinking for reasoning models).
- Reasoning models: **thinking** streams when Ollama provides it; it is stored and shown in the UI.

## First user

When the database has **no users**, opening the app sends you to **Create first account**. That user is marked admin. After that, everyone uses normal **Sign in**.

## Project layout

- `src/app` — App Router pages and API routes
- `src/components` — Sidebar, chat shell, etc.
- `src/lib` — Prisma, auth, Ollama helpers
- `prisma/` — Schema and migrations
- `launch.py` — Single entry point to start the dev server

## Troubleshooting

- **Chat area blank / `GET .../messages` returns 500** (`Unknown field thinking`): The Prisma client must match the schema. From the project root run `npx prisma generate` (and `npx prisma migrate dev` if migrations were never applied), then restart the dev server.
- **Stuck loading when using a LAN IP in dev** (`192.168.x.x:9090`): Next.js blocks cross-origin dev assets by default. This project allows common private IPv4 ranges in [`next.config.ts`](next.config.ts). For unusual hostnames, set `ALLOWED_DEV_ORIGINS` in `.env` (comma-separated) and restart `python launch.py`.
- **503 on models / chat errors**: Ollama is not running or `OLLAMA_BASE_URL` is wrong for your setup.
- **Cannot reach from another device**: Check firewall rules for TCP **9090**.
- **Binding `0.0.0.0`**: The UI is exposed on your network; use only on trusted LANs.

## License

Private / use as you like for local hosting.
