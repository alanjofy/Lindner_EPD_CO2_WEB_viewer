# ARCHITECTURE.md — Lindner Leistungsportfolio (NB Platform Service Hub)

`services/` is the canonical application. There is no other implementation.

## Development vs Production

| | Development | Production |
|---|---|---|
| Entry point | `start.bat` | `python -m backend.server` (direct) |
| Frontend build | Automatic, every run | Manual/deliberate, only when `src/` changes |
| DB seeding | Automatic if `backend/data/app.db` missing | One-time, already done |
| Process lifetime | Foreground console, human-attended | Windows Task Scheduler, unattended, auto-restart |
| Credentials | Falls back to `APP_DEBUG=1` (admin/admin) if unset | Must be explicitly configured, `APP_DEBUG` unset |

These are two different operating modes of the same runtime (`backend/server.py`) — not two different codebases.

## Component Responsibilities

### `build.py` — build tool
Compiles `src/template.html` + `src/styles.css` + `src/app.js` + `src/font.js`/`src/logo.js` + webfont binaries into `dist/index.html`. Pure build step: reads `src/`, writes `dist/`. No knowledge of the backend, the database, or a running server. Never invoked automatically by anything at runtime.

Run it only when `src/` changes.

### `deploy.py` — deployment tool
Orchestration layer above `build.py`. Runs the build, verifies the output exists and looks sane, then prints the next manual step for the operator. Does not restart anything, does not require elevated privileges, does not touch the running server process. See Phase 2 for full behavior.

### `backend/server.py` — runtime
The actual application: HTTP routing, the `/api/*` endpoints, `/admin/*`, and static file serving (`dist/index.html`, `/svg/*`). Reads `dist/index.html` from disk if present; if absent, returns a 404 with a message pointing at `build.py` — it never builds it itself. Reads all service content from `backend/data/app.db` at request time via `backend/db.py`. Has no dependency on `build.py` and must never gain one.

### `start.bat` — developer convenience only
Local iteration helper: rebuilds the frontend, seeds the DB on first run, launches the server in the foreground. Convenient for a developer working on `src/` or `backend/` who wants one command that always reflects the latest source. **Not the production startup mechanism** — never referenced as such, never scheduled, never run unattended.

### Windows Task Scheduler — production startup
Launches `python -m backend.server` directly at machine boot, without `start.bat`, without a rebuild step, without a login session. Owns process supervision (auto-start, restart on failure) for the always-on deployment. See `PRODUCTION_SETUP.md` (Phase 4) for the concrete task configuration.

## Deployment Workflow

```
                         ┌─────────────────────┐
                         │   src/ changes       │
                         │ (template/css/js/    │
                         │  fonts)               │
                         └──────────┬───────────┘
                                    │
                                    ▼
                         ┌─────────────────────┐
                         │  python deploy.py     │
                         │  (runs build.py,       │
                         │   verifies dist/)       │
                         └──────────┬───────────┘
                                    │
                                    ▼
                         ┌─────────────────────┐
                         │  dist/index.html        │
                         │  (build artifact)        │
                         └──────────┬───────────┘
                                    │
                     operator restarts the scheduled task
                                    │
                                    ▼
                         ┌─────────────────────┐
                         │ Task Scheduler          │
                         │ python -m backend.server│
                         │ (runtime, unattended)   │
                         └──────────┬───────────┘
                                    │
                    reads dist/index.html (static) +
                    backend/data/app.db (live data)
                                    │
                                    ▼
                         ┌─────────────────────┐
                         │  Internal Lindner users  │
                         │  http://<pc>:8080/       │
                         └─────────────────────┘

Service content changes (new/edited Leistungen, translations, group/dept
labels) go through /admin at runtime and land directly in app.db — no
build step, no restart needed. Only src/ changes require the path above.
```

## Backend content changes (no rebuild needed)

Adding/editing a service, translation, group label, or dept label goes through `/admin` while the server is already running and writes straight to `backend/data/app.db`. This path never touches `build.py`, `dist/`, or the Task Scheduler entry — the running server picks it up on the next `/api/leistungen` request, no restart required.
