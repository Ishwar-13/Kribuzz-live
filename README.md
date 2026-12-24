# 🏏 Krikbuzz Live — Real-Time Cricket Match Centre with AI

> Built for **India AI Open · Round 2 · Full Stack Developer (Build)**  
> A mobile-first, **Emerald & Ivory** cricket match centre inspired by Google Sports, featuring sub-second WebSocket fan-out, **gap-free reconnect replay** (`since=<seq>`), a **10-team IPL-format tournament**, atomic over predictions, AI-moderated fan chat, non-blocking 2-sentence commentary, strictly DB-grounded **"Ask the match"** Q&A, **English + all 22 official Indian languages**, short **Voice ball callouts**, and **VAPID Web Push wicket alerts**.

[![Live App](https://img.shields.io/badge/Live-Railway%20Production-167A55?style=flat-square)](https://krikbuzz-live-production-1251114c.up.railway.app)
[![Tests](https://img.shields.io/badge/Tests-19%20passed-167A55?style=flat-square)](#running-tests--benchmarks)
[![WS Latency](https://img.shields.io/badge/WS%20p95-178.4%20ms-167A55?style=flat-square)](#verified-production-benchmarks)
[![Redis](https://img.shields.io/badge/G1%20Redis%20Pub%2FSub-Active-0F766E?style=flat-square)](#system-architecture)
[![Languages](https://img.shields.io/badge/Languages-23%20(EN%20%2B%2022%20Indian)-203A30?style=flat-square)](#highlights--extras)

- **Live Application (Single Origin, Always-On):** https://krikbuzz-live-production-1251114c.up.railway.app
- **Interactive OpenAPI / Swagger Docs:** https://krikbuzz-live-production-1251114c.up.railway.app/docs
- **Live Health & Telemetry Endpoint:** https://krikbuzz-live-production-1251114c.up.railway.app/api/health
- **Deep Architecture & Walkthrough Guide:** [`ARCHITECTURE.md`](ARCHITECTURE.md)

---

## Interface Gallery

*Captured directly from the live Railway production deployment:*

### Live Match Centre (Desktop — Google Sports Symmetrical Scoreboard)
![Krikbuzz Live Match Centre Desktop](docs/screenshots/01-match-centre-desktop.png)

### Match Analytics — Scoring Distribution Field, Manhattan & Worm Graphs
![Krikbuzz Live Match Graphs and Breakdown](docs/screenshots/02-stats-graphs-desktop.png)

| Fixtures & Results (10 Teams) | Points Table & Playoffs Bracket |
| :---: | :---: |
| ![Fixtures and Results](docs/screenshots/03-fixtures-results.png) | ![Points Table and Playoffs Bracket](docs/screenshots/04-points-table-playoffs.png) |

| Stats, Orange & Purple Caps & Players | Multilingual UI — Kannada (22 Indian Languages) |
| :---: | :---: |
| ![Stats Orange Purple Caps and Players](docs/screenshots/05-players-caps.png) | ![Kannada Multilingual Interface](docs/screenshots/06-kannada-ui.png) |

### Mobile-First Responsive View
<p align="center">
  <img src="docs/screenshots/07-mobile-match-centre.png" alt="Krikbuzz Live Mobile View" width="320" />
</p>

---

## Verified Production Benchmarks

Measured against the live Railway deployment (`ams` region) using [`tests/load_test_ws.py`](tests/load_test_ws.py) with **50 concurrent `wss://` clients**:

| Metric | Measured Result | Requirement SLA |
|---|---|---|
| Concurrent WebSocket clients | **`50 / 50`** connected (`0` errors) | `50` clients |
| Delivery completeness & strict order | **`min=24, max=24`** balls/client (`True`) | Zero gaps / duplicates |
| Live fan-out latency (`p50`) | **`108.4 ms`** | `< 1000 ms` |
| Live fan-out latency (`p95`) | **`178.4 ms`** *(5.6× faster than SLA)* | `< 1000 ms` |
| Live fan-out latency (`p99` / `max`) | **`256.0 ms` / `433.0 ms`** | `< 1000 ms` |
| Demo simulator cadence | **`3.00–3.01 s`** per ball (verified live) | `≥ 1 ball / 3 s` |
| Redis Pub/Sub (**G1**) | **`true`** (managed Redis 8.2) | Optional bonus |
| LLM Failover Chain | **`["gemini", "openrouter"]`** → deterministic fallback | Grounded, non-blocking |
| Automated Test Suite | **`19 passed`** (`pytest -q`) | Unit + contract coverage |

---

## System Architecture

```mermaid
flowchart LR
  subgraph Client["Mobile-First Emerald & Ivory PWA (Single Origin)"]
    UI["Google Sports Hub · 10-Team League · Settings · 23 Languages"]
    SW["Service Worker (Network-First + Offline Cache + Web Push)"]
    Voice["Web Speech API (Voice Ask + Short Ball Callouts + Chimes)"]
  end

  subgraph Edge["Load Balancer (G1 Scaling)"]
    NGX["Nginx (HTTP + WebSocket Upgrade)"]
  end

  subgraph App["FastAPI Application Instances"]
    API["REST API (Auth, Profile, Matches, Platform, Predict, Chat, Ask, Admin)"]
    HUB["WSHub (Replay Buffer + Dedupe + Fan-Out)"]
    SIM["10-Team Rotating Simulator (3.0s default, monotonic seq)"]
    AI["AIService (Gemini → OpenRouter → Groq → Deterministic + Verifier)"]
    MOD["Moderation + Sliding-Window Rate Limiter (5 / 10s)"]
    PUSH["PushService (WS Alert + VAPID pywebpush)"]
  end

  subgraph Data["Persistence & Coordination"]
    DB[("SQLite WAL (BEGIN IMMEDIATE, UNIQUE constraints)")]
    REDIS[("Redis 8.2 (Pub/Sub & Distributed Rate Limit)")]
  end

  UI <-->|HTTPS + WSS| NGX
  NGX <--> API
  NGX <--> HUB
  API --> DB
  API --> MOD
  MOD --> AI
  API --> AI
  SIM --> DB
  SIM -->|1. Immediate Ball Broadcast| HUB
  SIM -.->|2. Async 2-Sentence Commentary / Summary| AI
  SIM -.->|3. Wicket Web Push| PUSH
  AI -.->|4. Persist + Broadcast Patch| HUB
  HUB <-->|krikbuzz:match:id| REDIS
  HUB --> DB
```

### Gap-Free Reconnect Replay (`since=<seq>`)

```mermaid
sequenceDiagram
  participant C as Reconnecting Client
  participant H as WSHub (ws_hub.py)
  participant DB as SQLite WAL
  participant S as Live Simulator

  C->>H: Connect WSS /ws?matchId=demo&since=40
  Note over H: Register socket with replaying = true<br/>Enable per-connection buffer
  par Concurrent DB Read & Live Ball
    H->>DB: SELECT * FROM balls WHERE seq > 40 ORDER BY seq ASC
    S-->>H: Publish live ball seq=43
    Note over H: Live ball buffered (not sent out of order)
  end
  DB-->>H: Return missed balls [41, 42, 43]
  H-->>C: Stream [41, 42, 43] in strict order
  Note over H: Drain buffer, drop seq <= last_sent_seq (43)<br/>Set replaying = false
  H-->>C: Send { type: "sync", replayed_count: 3, last_seq: 43 }
  S-->>H: Publish live ball seq=44
  H-->>C: Stream live ball seq=44
```

---

## Core Requirements & Bonus Status

| Requirement | Status | Implementation |
|---|---|---|
| **M1** Auth & Roles (10 pts) | ✅ Done | `bcrypt` password hashing, HS256 JWT Bearer auth with expiry, public signup forced to `fan`, server-side `401`/`403` RBAC ([`backend/auth.py`](backend/auth.py)). Also supports profile updates (`PATCH /api/auth/me`) and password changes (`POST /api/auth/change-password`). |
| **M2** Live Feed & Data Model (12 pts) | ✅ Done | Atomic monotonic `seq` (`UNIQUE(match_id, seq)`), legal-ball overs math (wides/no-balls excluded from overs), exact RR/RRR, rotating 10-team `demo` match (`3.0s` contract cadence; admin pace pills `3s / 15s / 30s` for demos). |
| **M3** Realtime & Reconnect Replay (20 pts) | ✅ Done | Native async WebSocket hub (`/ws?matchId=<id>&since=<seq>`) with buffer-during-replay queue guaranteeing zero gaps and zero duplicates ([`backend/ws_hub.py`](backend/ws_hub.py)). |
| **M4** Predictions & Leaderboard (15 pts) | ✅ Done | Atomic `BEGIN IMMEDIATE` over-lock check + `UNIQUE(user_id, match_id, cycle, innings, over)`; `10` exact / `3` adjacent / `0` miss scoring; live WS leaderboard updates. |
| **M5** Fan Chat & Moderation (10 pts) | ✅ Done | Realtime match chat, sliding-window rate limiter (`5 msgs / 10s` → HTTP `429`), synchronous rule + LLM moderation blocking abuse (HTTP `422`), optimistic UI with rollback on error. |
| **M6a** Non-blocking AI Commentary (18 pts) | ✅ Done | Emits `type: "ball"` immediately, then generates detailed 2-sentence commentary asynchronously ([`backend/ai.py`](backend/ai.py)) with Gemini → OpenRouter → Groq failover and smart cooldown. |
| **M6b** Grounded "Ask the match" | ✅ Done | Computes verified `MatchFacts` from DB → LLM answer → post-generation numeric citation verifier → explicit refusal for out-of-scope questions. |
| **M7** Product Quality & UX (15 pts) | ✅ Done | Mobile-first Emerald & Ivory Google Sports UI, skeleton loaders, empty/error/offline states, ARIA live regions, keyboard navigation (`Esc`), 0 duplicate/missing DOM IDs. |
| **G1** Redis Pub/Sub Scaling | ✅ Done | Multi-instance WS fan-out via Redis channel `krikbuzz:match:<id>` (live on Railway Redis 8.2) + [`docker-compose.yml`](docker-compose.yml) (2 instances + Nginx + Redis). |
| **G2** AI Innings Summary | ✅ Done | 3 grounded highlights emitted and saved automatically when an innings concludes. |
| **Bonus 1** Wicket Push Alerts | ✅ Done | Browser Notification API + **VAPID Web Push** (`pywebpush` + `/api/push/public-key`, `/api/push/subscribe`) + in-app wicket flash banner. |
| **Bonus 2** Offline PWA Scorecard | ✅ Done | [`manifest.webmanifest`](frontend/manifest.webmanifest) + network-first Service Worker ([`sw.js`](frontend/sw.js), `krikbuzz-live-v31`) + `localStorage` snapshot fallback. |
| **Bonus 3** Voice Ask + Live Callouts | ✅ Done | Web Speech API (`SpeechRecognition`) mic input in "Ask the match" + 1-click top-bar **`Voice`** speaker button with short ball callouts (`"1st ball, zero"`, `"2nd ball, Four!"`) & synthesized event chimes. |

### Highlights & Extras
- **10-Team IPL-Format Tournament:** Full franchises across India (`BLR`, `MUM`, `CHN`, `KOL`, `HYD`, `DEL`, `JAI`, `AHM`, `LKN`, `CHD`) with 11-player squads (**110 players**), rotating live matchups on `demo`, unified **10-team Points Table**, **Playoffs Bracket** (`Qualifier 1 → Eliminator → Qualifier 2 → Grand Final`), **Orange Cap & Purple Cap** races, 17 fixtures, 30 star player profiles, and 6 match reports.
- **23 Languages (`frontend/i18n.js`):** Instant client-side switching between **English** and **all 22 Eighth Schedule official Indian languages** (*Hindi, Kannada, Tamil, Telugu, Malayalam, Marathi, Bengali, Gujarati, Punjabi, Odia, Assamese, Urdu, Sanskrit, Maithili, Santali, Kashmiri, Nepali, Konkani, Sindhi, Dogri, Manipuri, Bodo*), with RTL direction for Urdu/Sindhi and dynamic BCP-47 voice tags. *(Dynamic commentary, team names, and player names remain English so stats stay exact.)*
- **Clean 2-Tab User Settings:** **Account** (avatar, edit display name, change password, log out) and **Preferences** (Language, Favorite Team, Wicket Alerts, Slide Messages toggle, Voice Commentary toggle).

---

## API & WebSocket Contract

| Method / Protocol | Path | Description |
|---|---|---|
| `GET` | `/api/health` | `{ "status": "ok", "redis_pubsub": true, "llm_providers": [...], ... }` |
| `POST` | `/api/auth/signup` | `{ email, password, name }` → `201 { token, user }` *(always `role: "fan"`)* |
| `POST` | `/api/auth/login` | `{ email, password }` → `200 { token, user }` |
| `GET` | `/api/auth/me` | Current user profile (Bearer JWT) |
| `PATCH` | `/api/auth/me` | Update display name → refreshed `{ token, user }` |
| `POST` | `/api/auth/change-password` | Verify current password (`bcrypt`) & update |
| `GET` | `/api/matches` | Lists matches with live score summary |
| `GET` | `/api/matches/:id` | Full scorecard, innings summaries, viewers, `last_seq` |
| `GET` | `/api/matches/:id/balls?since=<seq>` | `{ "balls": [...] }` every ball strictly after `seq` |
| `GET` | `/api/platform/overview` | 10-team fixtures, standings, playoffs, caps, players, squads, reports |
| `WS` | `/ws?matchId=<id>&since=<seq>` | Replays missed `type: "ball"` frames in strict order before live stream |
| `POST` | `/api/matches/:id/predictions` | Auth required; `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`) |
| `GET` | `/api/matches/:id/predictions/me` | Authenticated fan's own predictions & scores |
| `GET` | `/api/matches/:id/leaderboard` | Ranked fan prediction leaderboard |
| `GET` / `POST` | `/api/matches/:id/chat` | History / send `{ text }` (`429` >5/10s; `422` on abuse) |
| `POST` | `/api/matches/:id/ask` | `{ question }` → `{ answer, grounded, refused, sources }` |
| `POST` | `/api/matches/:id/simulate` | **Admin only** (`401` unauth, `403` fan); `step`, `start`, `stop`, `reset`, `set_speed` |
| `GET` / `POST` | `/api/push/public-key`, `/api/push/subscribe` | VAPID Web Push public key & subscription storage |

---

## Project Structure

```text
Kribuzz-live/
├── backend/
│   ├── main.py             # FastAPI app, REST/WS routes, static PWA host
│   ├── config.py           # Environment configuration
│   ├── auth.py             # bcrypt hashing, HS256 JWT, RBAC guards
│   ├── db.py               # SQLite WAL, BEGIN IMMEDIATE transactions, UNIQUE constraints
│   ├── cricket.py          # 10 teams (110 players), legal-ball math, MatchFacts builder
│   ├── simulator.py        # Always-live rotating demo ball generator
│   ├── ws_hub.py           # Buffer-during-replay WS hub + Redis pub/sub
│   ├── ai.py               # Multi-provider LLM chain + commentary + numeric verifier
│   ├── moderation.py       # Rule pre-filter + LLM abuse moderation
│   ├── rate_limit.py       # Sliding-window rate limiter (Redis / memory)
│   ├── platform_data.py    # 10-team fixtures, table, playoffs, caps, 30 stars, reports
│   └── push.py             # WebSocket alert + VAPID pywebpush dispatcher
├── frontend/
│   ├── index.html          # Emerald & Ivory Google Sports PWA shell
│   ├── styles.css          # Design system & responsive layout
│   ├── animations.css      # Restrained transitions & score highlight
│   ├── app.js              # Realtime WS client, charts, Settings, Voice callouts
│   ├── i18n.js             # English + all 22 official Indian languages
│   ├── sw.js               # Network-first Service Worker (offline fallback + push)
│   ├── manifest.webmanifest
│   └── icon.svg
├── docs/screenshots/       # Real live production screenshots
├── tests/
│   ├── test_contract.py    # 12 end-to-end API, WS, RBAC, rotation & profile tests
│   ├── test_cricket.py     # 7 unit tests (cricket math, buckets, grounding, moderation)
│   └── load_test_ws.py     # 50-client concurrent WebSocket load & latency harness
├── docker-compose.yml      # G1 scaling demo: 2 FastAPI instances + Redis + Nginx
├── nginx.conf              # HTTP + WebSocket upgrade reverse proxy config
├── Dockerfile              # Single-origin container build
├── railway.json / render.yaml
├── requirements.txt
├── .env.example
├── ARCHITECTURE.md         # Data model, 3 walkthrough answers & 100k scaling plan
└── README.md
```

---

## Test Logins

Seeded automatically on startup (configurable via `.env`; intentionally omitted from the login modal UI):

| Role | Email | Password |
|---|---|---|
| **Fan** | `fan@krikbuzz.live` | `Fan@Krikbuzz2026` |
| **Admin** | `admin@krikbuzz.live` | `Admin@Krikbuzz2026` |

*(Public signup via `POST /api/auth/signup` always assigns `role: "fan"` — client-supplied roles are ignored.)*

---

## Local Setup & Multi-Instance Scaling

```bash
# 1. Create virtualenv & install dependencies
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

# 2. Configure environment (works out of the box with SQLite WAL + deterministic AI fallback)
cp .env.example .env
# Optional: set GEMINI_API_KEY / OPENROUTER_API_KEY / GROQ_API_KEY
# Optional: set VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY for background Web Push

# 3. Start single-origin server (API + WebSocket + PWA)
uvicorn backend.main:app --host 0.0.0.0 --port 8000 --reload
```

Open `http://localhost:8000`.

### G1 Multi-Instance Scaling (2 WS Instances + Redis + Nginx)

```bash
cp .env.example .env
docker compose up --build
```

---

## Running Tests & Benchmarks

```bash
# Run all 19 unit + API/WS contract tests
pytest -v

# Run 50-client concurrent WebSocket load & latency test
python tests/load_test_ws.py --url http://127.0.0.1:8000 --clients 50 --duration 12
```

---

## Deployment & Persistence Trade-Off

Production runs on **Railway** (single-origin FastAPI/Uvicorn service + managed **Redis 8.2**). Persistence currently uses **SQLite WAL** (`db_mode: "sqlite-wal"`) with `BEGIN IMMEDIATE` write locks and strict `UNIQUE` constraints — ACID-safe and zero-setup for a single-node deployment. For multi-node 100k-fan horizontal write scaling, the migration path to **PostgreSQL + PgBouncer + Redis Streams** is detailed in [`ARCHITECTURE.md`](ARCHITECTURE.md).

---

## AI Usage Log

- **Tools used:** Antigravity (AI pair-programming assistant) for architecture review, backend/frontend scaffolding, unit/contract test suites, multilingual Indian-language UI pack drafting, and documentation.
- **Verified manually:** Exact REST/WS contract shapes, JWT RBAC (`401`/`403`), SQLite `BEGIN IMMEDIATE` + `UNIQUE` constraints for double-prediction locking, buffer-during-replay WS concurrency, cricket legal-ball math, numeric citation verifier guardrails, full Git history secret scan, live screenshot captures, fresh 50-client `wss://` production latency benchmark, and all 19 automated tests.
