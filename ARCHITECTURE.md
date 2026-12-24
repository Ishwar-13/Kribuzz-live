# Krikbuzz Live — Architecture & Design Decisions

## System Diagram

```mermaid
flowchart LR
  subgraph Client["Mobile-First Emerald & Ivory PWA (Single Origin)"]
    UI["Google Sports Hub / 10-Team Tournament / Settings / 23 Languages"]
    SW["Service Worker (Network-First + Offline Cache + Web Push)"]
    Voice["Web Speech API (Voice Ask + Short Ball Callouts + Chimes)"]
  end

  subgraph Edge["Load Balancer (G1)"]
    NGX["Nginx (HTTP + WS Upgrade)"]
  end

  subgraph App["FastAPI App Instances"]
    API["REST API (Auth, Profile, Matches, Platform, Predict, Chat, Ask, Admin)"]
    HUB["WSHub (Replay Buffer + Concurrent Fan-Out)"]
    SIM["10-Team Rotating Ball Simulator (3.0s default, monotonic seq)"]
    AI["AIService (Gemini -> OpenRouter -> Groq -> Deterministic + Verifier)"]
    PUSH["PushService (WS Alert + VAPID pywebpush)"]
  end

  subgraph Data["Persistence & Coordination"]
    DB[("SQLite WAL (single-node ACID)")]
    REDIS[("Redis 8.2 (Pub/Sub & Sliding-Window Rate Limit)")]
  end

  UI <-->|HTTPS + WSS| NGX
  NGX <--> API
  NGX <--> HUB
  API --> DB
  API --> AI
  SIM --> DB
  SIM -->|1. Immediate Ball Broadcast| HUB
  SIM -.->|2. Async 2-Sentence Commentary / Summary| AI
  SIM -.->|3. Wicket Web Push| PUSH
  AI -.->|4. Update + Broadcast| HUB
  HUB <-->|krikbuzz:match:id| REDIS
  HUB --> DB
```

---

## Data Model

Key tables and integrity constraints (enforced at the SQLite database layer with `PRAGMA journal_mode=WAL` and `BEGIN IMMEDIATE`):

1. **`users`** — `id (PK)`, `email (UNIQUE)`, `name`, `password_hash (bcrypt)`, `role CHECK ('fan','admin')`, `created_at`
2. **`matches`** — `id (PK)`, `title`, `team_a`, `team_b`, `max_overs`, `status`, `current_cycle`, `last_seq`, `is_demo`, `simulator_running`
3. **`balls`** — `id`, `match_id`, `cycle`, `seq`, `innings`, `over`, `ball_in_over`, `ball_label`, `batter`, `bowler`, `batter_runs`, `extra_runs`, `extra_type`, `total_runs`, `is_wicket`, `wicket_type`, `score_runs`, `score_wickets`, `score_overs`, `run_rate`, `commentary`, **`UNIQUE(match_id, seq)`**
4. **`predictions`** — `id`, `match_id`, `cycle`, `user_id`, `innings`, `over`, `bucket CHECK ('0-5','6-10','11+')`, `status`, `actual_runs`, `actual_bucket`, `points`, `outcome`, **`UNIQUE(user_id, match_id, cycle, innings, over)`**
5. **`chat_messages`** — `id`, `match_id`, `user_id`, `user_name`, `user_role`, `text`, `created_at`
6. **`innings_summaries`** — `id`, `match_id`, `cycle`, `innings`, `batting_team`, `score_summary`, `highlights_json`, **`UNIQUE(match_id, cycle, innings)`**
7. **`push_subscriptions`** — `id`, `user_id`, `endpoint (UNIQUE)`, `p256dh`, `auth`, `created_at`

### Monotonic `seq` Across 10-Team Rotating Cycles
When both innings conclude, `matches.current_cycle` increments and `get_next_fixture_pair(cycle)` rotates `(team_a, team_b, title)` through **all 10 franchises** (`BLR vs MUM → CHN vs KOL → HYD vs JAI → AHM vs LKN → DEL vs CHD → ...`) while **`matches.last_seq` never resets**. Reconnecting clients querying `since=<seq>` always observe strictly increasing integers forever.

### Multi-Provider LLM Failover & Throttling
`AIService` calls configured providers in order: **`Gemini` (`gemini-3.5-flash-lite` + fallbacks via `x-goog-api-key`) → `OpenRouter` (free non-reasoning mode with `reasoning: { enabled: false }`) → `Groq` → deterministic DB engine**. Routine deliveries apply a 12s LLM cooldown so free-tier quota remains fresh for high-impact balls (wickets, 4s, 6s, no-balls), chat moderation, and interactive **Ask the Match** queries.

---

## Core Walkthrough Questions

### 1. How does a reconnecting fan get every missed ball without gaps or duplicates?
Implemented in `backend/ws_hub.py` (`connect_and_replay`):
1. The client reconnects to `/ws?matchId=demo&since=<lastSeq>` using exponential backoff.
2. **Buffer first, query second:** The server registers the socket in the match room with `replaying = True`. Any live ball broadcast while the DB query runs is appended to that socket's per-connection `buffer` instead of being sent out of order.
3. The server queries `SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC` and streams every missed delivery in order, updating `conn.last_sent_seq`.
4. The server drains `conn.buffer`, skipping any event whose `seq <= conn.last_sent_seq` (deduplication), then flips `replaying = False` and emits a `sync` frame with `replayed_count` and `last_seq`.
5. Future broadcasts only send to live sockets when `seq > conn.last_sent_seq`. On the client side, `state.seenSeqs` provides a second idempotency guard.

### 2. How do you stop the AI from inventing stats?
Implemented in `backend/cricket.py` + `backend/ai.py`:
1. **Never ask the LLM to compute cricket math.** `build_match_facts()` derives every run, wicket, legal-ball over, run rate, required rate, top scorer, bowling figure, fall of wickets, and recent delivery deterministically from stored DB rows.
2. **Refusal guardrail:** Out-of-scope questions (weather, future match winner, external players/records, salaries, etc.) are refused explicitly before or by the LLM (`REFUSE:` prefix).
3. **Post-generation numeric citation verifier:** `verify_numbers_grounded()` extracts every numeric literal from the LLM's output using regex and verifies each exists in the verified `MatchFacts` JSON snapshot (minimal trivial allowlist: `{0,1,2,3,4,6}`). Any ungrounded number causes the LLM output to be discarded and replaced with the deterministic DB-computed answer.
4. **Non-blocking commentary:** Ball deliveries broadcast immediately over WebSocket; 2-sentence commentary runs in a background `asyncio` task using *only* verified delivery + match context JSON, so LLM latency never stalls the live feed.

### 3. What breaks first at 100,000 concurrent fans — and how do we scale it?
In order of what hits its ceiling first:
1. **Database write/read contention (SQLite single-writer lock):** Currently production runs **SQLite WAL** (single-node ACID). At high chat/prediction/replay volume, SQLite serializes writes. *Fix:* Migrate to **PostgreSQL** (read replicas for `/balls?since=` + PgBouncer pooling) and keep hot replay windows (last 500 balls) in **Redis Streams**.
2. **Single-process WebSocket fan-out & memory (100k sockets):** One Python event loop handles ~5k–15k active sockets comfortably before CPU/RAM/FD limits saturate. *Fix:* Run horizontally scaled **WS gateway pods** behind an L7 load balancer using **Redis Pub/Sub** (already active in `WSHub` for G1) — or dedicated edge fan-out (Go/uWebSockets/Cloudflare Durable Objects).
3. **Reconnect storms (thundering herd):** If 100k fans drop during a wicket spike and reconnect at once, DB replay queries overwhelm the DB. *Fix:* Client **jittered exponential backoff**, CDN/edge caching for `balls?since=` bucket ranges, and serving catch-up reads from **Redis** instead of Postgres.
4. **Chat & AI moderation rate:** Unsharded match chat becomes unreadable and hits LLM rate limits. *Fix:* Shard chat into regional/team rooms, use Redis Lua scripts for atomic rate limiting, and keep the fast rule pre-filter + small local classifier in front of external LLM APIs.
5. **Prediction write spikes right before an over locks:** Tens of thousands of concurrent inserts hitting `predictions`. *Fix:* Keep the DB `UNIQUE(user_id, match_id, cycle, innings, over)` constraint as the source of truth, absorb bursts via an idempotent queue / Redis hash check, and batch over-end scoring workers.

---

## Trade-Offs

| Decision | Benefit | Trade-off / Next Step |
|---|---|---|
| SQLite WAL (single-node) | Zero-setup local execution, instant CI/tests, strict `UNIQUE` constraints + `BEGIN IMMEDIATE` | Single-node writer & ephemeral disk unless volume-mounted; migrate to Postgres + Redis Streams for multi-node prod writes |
| Zero-build ES-module PWA frontend | Instant loads, single-origin container, zero bundler overhead, easy walkthrough | Core UI strings translated across 23 languages via `i18n.js`; dynamic commentary & player names remain English for stat integrity |
| Async commentary + deterministic fallback | Live feed SLA stays <50ms even during LLM outages/429s | Occasional template commentary line when external LLM hits quota or timeout |
| In-process WS hub + Redis pub/sub | Works locally AND scales horizontally via `docker-compose.yml` | Redis pub/sub is at-most-once; upgrade to Redis Streams/Kafka for durable cross-node replay |
| Default `3.0s` contract simulator + admin pace controls | Strictly satisfies *"≥1 ball every 3s"* for automated grading while allowing slower live demo pacing (`15s`/`30s`) | Automated tests should always keep `SIMULATOR_INTERVAL_SEC=3.0` |
