# Krikbuzz Live — Real-Time Cricket Match Centre with AI

Built for **India AI Open · Round 2 · Full Stack Developer (Build)**.

- **Live App (Always-On, Single Origin):** https://krikbuzz-live-production-1251114c.up.railway.app
- **Swagger / OpenAPI Docs:** https://krikbuzz-live-production-1251114c.up.railway.app/docs
- **Health Telemetry:** https://krikbuzz-live-production-1251114c.up.railway.app/api/health

### Verified Production Benchmarks (Railway `ams`, 50 Concurrent `wss://` Clients)

| Metric | Measured Result | Requirement SLA |
|---|---|---|
| Concurrent WebSocket clients | `50 / 50` connected (`0` errors) | `50` clients |
| Delivery completeness & order | `min=24, max=24` balls/client (`True`) | Strict increasing `seq` |
| Live fan-out latency (`p50` / `p95` / `p99` / `max`) | **`108.4 ms` / `178.4 ms` / `256.0 ms` / `433.0 ms`** | `< 1000 ms` |
| Redis Pub/Sub (**G1**) | `true` (managed Redis 8.2) | Optional bonus |
| LLM Failover Chain | `["gemini", "openrouter"]` → deterministic fallback | Grounded, non-blocking |
| Automated Test Suite | `19 passed` (`pytest -q`) | Contract + unit coverage |

Krikbuzz Live is a mobile-first, **Emerald & Ivory** cricket match centre modelled on Google Sports' symmetrical scorecard layout. It features a **10-team IPL-format tournament** (Points Table, Playoffs Bracket, Orange & Purple Caps, 110 players), rotating always-live fixtures (`id: "demo"`), **gap-free WebSocket reconnect replay** (`since=<seq>`), atomic over predictions with live leaderboard, rate-limited & AI-moderated fan chat, detailed 2-sentence non-blocking AI commentary, strictly DB-grounded **"Ask the match"** Q&A with a numeric citation verifier, **23 languages** (English + all 22 Eighth Schedule Indian languages), **short voice ball callouts** (`"1st ball, zero"`, `"2nd ball, Four!"`), and **VAPID Web Push wicket alerts**.

---

## Feature Status

| Requirement | Status | Implementation |
|---|---|---|
| **M1** Auth & Roles | Done | `bcrypt` hashing, HS256 JWT Bearer auth, public signup forced to `fan`, server-side `401`/`403` RBAC (`backend/auth.py`). Also supports profile updates (`PATCH /api/auth/me`) and password changes (`POST /api/auth/change-password`). |
| **M2** Live Feed & Cricket Math | Done | Monotonic `seq` (`UNIQUE(match_id, seq)`), legal-ball overs math (wides/no-balls excluded from overs), exact RR/RRR, rotating 10-team `demo` match (`≤ 3.0s` default contract interval; admin pace pills `3s / 15s / 30s` for demos). |
| **M3** Realtime & Reconnect Replay | Done | Native async WebSocket hub (`/ws?matchId=<id>&since=<seq>`) with buffer-during-replay queue preventing gaps & duplicates (`backend/ws_hub.py`). |
| **M4** Predictions & Leaderboard | Done | Atomic `BEGIN IMMEDIATE` over-lock check + `UNIQUE(user_id, match_id, cycle, innings, over)`; `10 / 3 / 0` scoring; live leaderboard WS updates. |
| **M5** Fan Chat & Moderation | Done | Realtime room chat, sliding-window rate limiter (`5 msgs / 10s` → HTTP `429`), rule + optional LLM moderation blocking abuse (HTTP `422`), optimistic UI with rollback. |
| **M6a** Async AI Commentary | Done | Broadcasts `type: "ball"` immediately, then generates detailed 2-sentence fact-grounded commentary asynchronously (`backend/ai.py`) with Gemini → OpenRouter → Groq failover and smart cooldown. |
| **M6b** Grounded "Ask the match" | Done | Computes verified `MatchFacts` from DB → LLM answer → post-generation numeric citation verifier → explicit refusal for out-of-scope questions. |
| **M7** Product Quality & UX | Done | Emerald & Ivory Google Sports UI (`Match Centre`, `Matches`, `Table`, `Stats & Players`, `Teams & News`), symmetrical duel scoreboard, 2-row match carousel, mobile bottom nav, skeletons, empty/error/offline states, ARIA live regions, keyboard navigation, Settings modal (`Account` + `Preferences`). |
| **G1** Redis Pub/Sub Scaling | Done | Multi-instance WS fan-out via Redis channel `krikbuzz:match:<id>` (active on Railway Redis 8.2) + `docker-compose.yml` (2 instances + Nginx + Redis). |
| **G2** AI Innings Summary | Done | 3 grounded highlights emitted and saved automatically when an innings concludes. |
| **Bonus 1** Wicket Push Alerts | Done | Browser Notification API + **VAPID Web Push** (`pywebpush` + `/api/push/public-key`, `/api/push/subscribe`) + in-app wicket flash. |
| **Bonus 2** Offline PWA Scorecard | Done | `manifest.webmanifest` + network-first Service Worker (`sw.js`, `krikbuzz-live-v31`) + `localStorage` snapshot fallback. |
| **Bonus 3** Voice Ask + Live Callouts | Done | Web Speech API (`SpeechRecognition`) one-tap mic input in "Ask the match" + 1-click **`Voice`** top-bar speaker button announcing short ball callouts with synthesized event chimes. |
| **Extra** 10-Team Tournament + i18n | Done | 10 franchises (`110` players), unified 10-team Points Table, Playoffs Bracket (`Q1 → Eliminator → Q2 → Final`), Orange/Purple Caps, 17 fixtures, 6 match reports, English + all **22 official Indian languages** (`frontend/i18n.js`, RTL for Urdu/Sindhi, BCP-47 voice tags). |

---

## Test Logins

Seeded automatically on startup (configurable via `.env`; removed from the login modal UI for a clean production look):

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

# 2. Configure environment (works out of the box with SQLite WAL + deterministic AI fallback)
cp .env.example .env
# Optional: set GEMINI_API_KEY, OPENROUTER_API_KEY, or GROQ_API_KEY in .env
# Optional: set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY for background Web Push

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
| `GET` | `/api/auth/me` | Current user profile (Bearer JWT) |
| `PATCH` | `/api/auth/me` | Update display name → refreshed `{ token, user }` |
| `POST` | `/api/auth/change-password` | Verify current password (`bcrypt`) & update |
| `GET` | `/api/matches` | Lists matches with live score summary |
| `GET` | `/api/matches/:id/balls?since=<seq>` | `{ "balls": [...] }` every ball strictly after `seq` |
| `GET` | `/api/platform/overview` | 10-team fixtures, standings, playoffs, caps, 30 stars, 10 squads, reports |
| `WS` | `/ws?matchId=<id>&since=<seq>` | Replays missed `type: "ball"` frames in order before live stream |
| `POST` | `/api/matches/:id/predictions` | Auth required; `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`) |
| `GET` | `/api/matches/:id/leaderboard` | Ranked fan prediction leaderboard |
| `POST` | `/api/matches/:id/chat` | Auth required; `{ text }`; `429` at >5/10s; `422` on abuse |
| `POST` | `/api/matches/:id/ask` | `{ question }` → `{ answer, grounded, refused, sources }` |
| `POST` | `/api/matches/:id/simulate` | **Admin only** (`401` unauth, `403` fan); supports `step`, `start`, `stop`, `reset`, `set_speed` |
| `GET` / `POST` | `/api/push/public-key`, `/api/push/subscribe` | VAPID Web Push subscription |

---

## Running Tests

```bash
# Unit + full API/WS contract tests (19 tests)
pytest -v

# 50-client concurrent WebSocket load & latency test
python tests/load_test_ws.py --url http://127.0.0.1:8000 --clients 50 --duration 12
```

---

## Deployment & Persistence Note

Hosted on **Railway** via single-origin FastAPI/Uvicorn container with **managed Redis 8.2**. Production currently uses **SQLite WAL** (`db_mode: "sqlite-wal"`) — zero-setup and ACID-safe via `BEGIN IMMEDIATE` for single-node deployments; Postgres DDL and migration path for 100k-fan horizontal write scaling are documented in [`ARCHITECTURE.md`](ARCHITECTURE.md).

---

## AI Usage Log

- **Tools used:** Antigravity (AI pair-programming assistant) for architecture review, scaffolding backend/frontend modules, generating unit/contract tests, multilingual UI pack drafting, and documentation updates.
- **Verified manually:** Exact REST/WS contract shapes, JWT RBAC (`401`/`403`), SQLite `BEGIN IMMEDIATE` + `UNIQUE` constraints for double-prediction locking, buffer-during-replay WS concurrency, cricket legal-ball math, numeric citation verifier guardrails, secret scan across Git history, live 50-client `wss://` latency test, and all 19 automated tests.
