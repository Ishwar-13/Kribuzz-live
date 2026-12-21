# Krikbuzz Live — Real-Time Cricket Match Centre with AI

Built for **India AI Open · Round 2 · Full Stack Developer (Build)**.

- **Live App (Always-On, Single Origin):** https://krikbuzz-live-production-1251114c.up.railway.app
- **Swagger / OpenAPI Docs:** https://krikbuzz-live-production-1251114c.up.railway.app/docs
- **Health Telemetry:** https://krikbuzz-live-production-1251114c.up.railway.app/api/health

### Verified Production Benchmarks (Railway `ams`, 50 Concurrent `wss://` Clients)

| Metric | Measured Result | Requirement SLA |
|---|---|---|
| Concurrent WebSocket clients | `50 / 50` connected (`0` errors) | `50` clients |
| Delivery completeness & order | `min=57, max=57` balls/client (`True`) | Zero gaps / dupes |
| Live latency (`p50` / `p95` / `p99` / `max`) | **`138.3 ms` / `271.2 ms` / `274.0 ms` / `274.7 ms`** | `< 1000 ms` |
| Redis Pub/Sub (**G1**) | `true` (live managed Redis 8.2) | Optional bonus |
| LLM Failover Chain | `["gemini", "openrouter"]` → deterministic fallback | Grounded, non-blocking |

Krikbuzz Live is a mobile-first, always-live cricket match centre featuring sub-second WebSocket fan-out, **gap-free reconnect replay** (`since=<seq>`), atomic over predictions with live leaderboard, rate-limited & AI-moderated fan chat, non-blocking AI commentary, and strictly DB-grounded **"Ask the match"** Q&A with a post-generation numeric verifier.

---

## Feature Status

| Requirement | Status | Implementation |
|---|---|---|
| **M1** Auth & Roles | Done | `bcrypt` hashing, HS256 JWT Bearer auth, public signup forced to `fan`, server-side `401`/`403` RBAC (`backend/auth.py`) |
| **M2** Live Feed & Cricket Math | Done | Monotonic `seq` (`UNIQUE(match_id, seq)`), legal-ball overs math, exact RR/RRR, looping always-live `demo` match ≤2.5s/ball (`backend/cricket.py`, `backend/simulator.py`) |
| **M3** Realtime & Reconnect Replay | Done | Native async WebSocket hub (`/ws?matchId=<id>&since=<seq>`), buffer-during-replay queue preventing gaps & duplicates (`backend/ws_hub.py`) |
| **M4** Predictions & Leaderboard | Done | Atomic `BEGIN IMMEDIATE` over-lock check + `UNIQUE(user_id, match_id, cycle, innings, over)` preventing double predictions; 10/3/0 scoring; live leaderboard WS updates |
| **M5** Fan Chat & Moderation | Done | Realtime room chat, sliding-window rate limiter (`5 msgs / 10s` → HTTP `429`), rule + optional LLM moderation blocking abuse (HTTP `422`) |
| **M6a** Async AI Commentary | Done | Broadcasts `type: "ball"` first (<50ms), generates 1-line commentary asynchronously from ball JSON only (`backend/ai.py`) |
| **M6b** Grounded "Ask the match" | Done | Computes verified `MatchFacts` from DB → LLM answer → numeric citation verifier → refuses unanswerable questions |
| **M7** Product Quality | Done | Mobile-first dark stadium UI, bottom nav / 3-col desktop, loading skeletons, empty/error/offline states, ARIA live regions, keyboard navigation |
| **G1** Redis Pub/Sub Scaling | Done | Multi-instance WS fan-out via Redis channel `krikbuzz:match:<id>` + `docker-compose.yml` (2 instances + Nginx + Redis) |
| **G2** AI Innings Summary | Done | 3 grounded highlights emitted and saved automatically when an innings concludes |
| **Bonus 1** Wicket Push Alerts | Done | Browser Notification API + VAPID Web Push endpoint (`/api/push/subscribe`) + in-app wicket flash banner |
| **Bonus 2** Offline PWA Scorecard | Done | `manifest.webmanifest` + Service Worker (`sw.js`) + `localStorage` snapshot fallback |
| **Bonus 3** Voice "Ask the match" | Done | Web Speech API (`SpeechRecognition`) one-tap mic input in "Ask the match" |

---

## Test Logins

Seeded automatically on startup (configurable via `.env`):

| Role | Email | Password |
|---|---|---|
| **Fan** | `fan@krikbuzz.live` | `Fan@Krikbuzz2026` |
| **Admin** | `admin@krikbuzz.live` | `Admin@Krikbuzz2026` |

*(Public signup via `POST /api/auth/signup` always creates a `fan` account — client-supplied roles are ignored.)*

---

## Local Setup

```bash
# 1. Create virtualenv & install dependencies
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

# 2. Configure environment (optional — works out of the box with SQLite + deterministic AI fallback)
cp .env.example .env
# Optional: set GEMINI_API_KEY, GROQ_API_KEY, or OPENROUTER_API_KEY in .env

# 3. Run the server (serves API + WebSocket + PWA frontend on one origin)
uvicorn backend.main:app --host 0.0.0.0 --port 8000 --reload
```

Open `http://localhost:8000`.

### Multi-Instance Scaling (G1: 2 WS instances + Redis + Nginx)

```bash
cp .env.example .env
docker compose up --build
```

---

## Required API & WebSocket Contract

| Method / Protocol | Path | Notes |
|---|---|---|
| `GET` | `/api/health` | `{ "status": "ok", ... }` |
| `POST` | `/api/auth/signup` | `{ email, password, name }` → `201 { token, user }` |
| `POST` | `/api/auth/login` | `{ email, password }` → `200 { token, user }` |
| `GET` | `/api/matches` | Lists matches with live score summary |
| `GET` | `/api/matches/:id/balls?since=<seq>` | `{ "balls": [...] }` every ball strictly after `seq` |
| `WS` | `/ws?matchId=<id>&since=<seq>` | Replays missed `type: "ball"` frames in order before live stream |
| `POST` | `/api/matches/:id/predictions` | Auth required; `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`) |
| `GET` | `/api/matches/:id/leaderboard` | Ranked fan prediction leaderboard |
| `POST` | `/api/matches/:id/chat` | Auth required; `{ text }`; `429` at >5/10s; `422` on abuse |
| `POST` | `/api/matches/:id/ask` | `{ question }` → `{ answer, grounded, refused, sources }` |
| `POST` | `/api/matches/:id/simulate` | **Admin only** (`401` unauth, `403` fan) |

---

## Running Tests

```bash
# Unit + full API/WS contract tests
pytest -v

# 50-client concurrent WebSocket load & latency test (server running)
python tests/load_test_ws.py --url http://127.0.0.1:8000 --clients 50 --duration 12
```

---

## Deployment (Single-Origin Always-On)

Host with Docker on **Railway**, **Fly.io**, or **Render** (avoid serverless functions for WebSockets/background loops). The container runs `uvicorn` serving `/api/*`, `/ws`, and the built PWA frontend from one origin, with automatic `demo` match simulation.

Required production env vars:
- `JWT_SECRET` (strong random string)
- `GEMINI_API_KEY` or `GROQ_API_KEY` or `OPENROUTER_API_KEY`
- Optional: `REDIS_URL` (enables G1 pub/sub fan-out & shared rate limiter)

---

## AI Usage Log

- **Tools used:** Antigravity (AI pair-programming assistant) for architecture review, scaffolding backend/frontend modules, generating unit/contract test suites, and documentation drafts.
- **What was reviewed & verified manually:** Required REST/WS contract shapes, JWT RBAC enforcement, SQLite `BEGIN IMMEDIATE` transaction semantics for double-prediction prevention, buffer-during-replay concurrency handling, cricket legal-ball math, numeric citation verifier guardrails, and all test results.
