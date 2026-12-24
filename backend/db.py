"""SQLite (WAL mode) persistence layer with strict uniqueness & atomic transactions.

Designed so the exact same schema and transactional guarantees map 1:1 to PostgreSQL
(via DATABASE_URL) in production. See ARCHITECTURE.md for the Postgres DDL equivalent.
"""

from __future__ import annotations

import json
import sqlite3
import threading
import time
import uuid
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

from backend.config import settings
from backend.cricket import TEAMS

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('fan', 'admin')),
    created_at REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS matches (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    team_a TEXT NOT NULL,
    team_b TEXT NOT NULL,
    max_overs INTEGER NOT NULL DEFAULT 6,
    status TEXT NOT NULL DEFAULT 'live',
    current_cycle INTEGER NOT NULL DEFAULT 1,
    last_seq INTEGER NOT NULL DEFAULT 0,
    is_demo INTEGER NOT NULL DEFAULT 0,
    simulator_running INTEGER NOT NULL DEFAULT 1,
    created_at REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS balls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    match_id TEXT NOT NULL,
    cycle INTEGER NOT NULL,
    seq INTEGER NOT NULL,
    innings INTEGER NOT NULL,
    over INTEGER NOT NULL,
    ball_in_over INTEGER NOT NULL,
    ball_label TEXT NOT NULL,
    batter TEXT NOT NULL,
    bowler TEXT NOT NULL,
    batter_runs INTEGER NOT NULL,
    extra_runs INTEGER NOT NULL DEFAULT 0,
    extra_type TEXT NOT NULL DEFAULT 'none',
    total_runs INTEGER NOT NULL,
    is_wicket INTEGER NOT NULL DEFAULT 0,
    wicket_type TEXT,
    score_runs INTEGER NOT NULL,
    score_wickets INTEGER NOT NULL,
    score_overs TEXT NOT NULL,
    run_rate REAL NOT NULL,
    commentary TEXT,
    created_at REAL NOT NULL,
    UNIQUE(match_id, seq),
    FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls(match_id, seq);
CREATE INDEX IF NOT EXISTS idx_balls_match_cycle ON balls(match_id, cycle, innings, seq);

CREATE TABLE IF NOT EXISTS predictions (
    id TEXT PRIMARY KEY,
    match_id TEXT NOT NULL,
    cycle INTEGER NOT NULL,
    user_id TEXT NOT NULL,
    innings INTEGER NOT NULL,
    over INTEGER NOT NULL,
    bucket TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'scored')),
    actual_runs INTEGER,
    actual_bucket TEXT,
    points INTEGER,
    outcome TEXT,
    created_at REAL NOT NULL,
    scored_at REAL,
    UNIQUE(user_id, match_id, cycle, innings, over),
    FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_predictions_lookup ON predictions(match_id, cycle, innings, over, status);

CREATE TABLE IF NOT EXISTS chat_messages (
    id TEXT PRIMARY KEY,
    match_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    user_name TEXT NOT NULL,
    user_role TEXT NOT NULL,
    text TEXT NOT NULL,
    created_at REAL NOT NULL,
    FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_chat_match_time ON chat_messages(match_id, created_at);

CREATE TABLE IF NOT EXISTS innings_summaries (
    id TEXT PRIMARY KEY,
    match_id TEXT NOT NULL,
    cycle INTEGER NOT NULL,
    innings INTEGER NOT NULL,
    batting_team TEXT NOT NULL,
    score_summary TEXT NOT NULL,
    highlights_json TEXT NOT NULL,
    created_at REAL NOT NULL,
    UNIQUE(match_id, cycle, innings),
    FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    endpoint TEXT UNIQUE NOT NULL,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at REAL NOT NULL
);
"""


class DuplicateError(Exception):
    """Raised when a UNIQUE constraint is violated."""


class ConflictError(Exception):
    """Raised when a domain rule rejects a concurrent/locked mutation."""


class Database:
    """Thread-safe SQLite database wrapper with WAL mode and IMMEDIATE transactions."""

    def __init__(self, path: str | None = None) -> None:
        self.path = path or settings.sqlite_path
        if self.path != ":memory:":
            Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(self.path, check_same_thread=False, timeout=30.0, isolation_level=None)
        self._conn.row_factory = sqlite3.Row
        with self._lock:
            self._conn.execute("PRAGMA journal_mode=WAL;")
            self._conn.execute("PRAGMA synchronous=NORMAL;")
            self._conn.execute("PRAGMA foreign_keys=ON;")
            self._conn.execute("PRAGMA busy_timeout=10000;")
            self._conn.executescript(SCHEMA_SQL)

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    @contextmanager
    def transaction(self) -> Iterator[sqlite3.Connection]:
        """Acquire write lock and execute an atomic BEGIN IMMEDIATE transaction."""
        with self._lock:
            self._conn.execute("BEGIN IMMEDIATE;")
            try:
                yield self._conn
                self._conn.execute("COMMIT;")
            except Exception:
                self._conn.execute("ROLLBACK;")
                raise

    def query_all(self, sql: str, params: tuple[Any, ...] = ()) -> list[dict[str, Any]]:
        with self._lock:
            cur = self._conn.execute(sql, params)
            return [dict(row) for row in cur.fetchall()]

    def query_one(self, sql: str, params: tuple[Any, ...] = ()) -> dict[str, Any] | None:
        with self._lock:
            cur = self._conn.execute(sql, params)
            row = cur.fetchone()
            return dict(row) if row is not None else None

    def execute(self, sql: str, params: tuple[Any, ...] = ()) -> int:
        with self.transaction() as conn:
            cur = conn.execute(sql, params)
            return cur.rowcount

    # --- Users ---

    def create_user(self, email: str, name: str, password_hash: str, role: str = "fan") -> dict[str, Any]:
        user_id = str(uuid.uuid4())
        now = time.time()
        try:
            with self.transaction() as conn:
                conn.execute(
                    "INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                    (user_id, email.strip().lower(), name.strip(), password_hash, role, now),
                )
        except sqlite3.IntegrityError as exc:
            raise DuplicateError("Email already registered") from exc
        return {"id": user_id, "email": email.strip().lower(), "name": name.strip(), "role": role, "created_at": now}

    def get_user_by_email(self, email: str) -> dict[str, Any] | None:
        return self.query_one("SELECT * FROM users WHERE email = ?", (email.strip().lower(),))

    def get_user_by_id(self, user_id: str) -> dict[str, Any] | None:
        return self.query_one(
            "SELECT id, email, name, role, created_at FROM users WHERE id = ?",
            (user_id,),
        )

    def update_user_name(self, user_id: str, new_name: str) -> dict[str, Any] | None:
        cleaned = new_name.strip()
        with self.transaction() as conn:
            conn.execute("UPDATE users SET name = ? WHERE id = ?", (cleaned, user_id))
            row = conn.execute(
                "SELECT id, email, name, role, created_at FROM users WHERE id = ?",
                (user_id,),
            ).fetchone()
            return dict(row) if row is not None else None

    def update_user_password(self, user_id: str, password_hash: str) -> None:
        self.execute("UPDATE users SET password_hash = ? WHERE id = ?", (password_hash, user_id))

    # --- Matches ---

    def ensure_demo_match(self, max_overs: int = 6) -> dict[str, Any]:
        now = time.time()
        with self.transaction() as conn:
            existing = conn.execute("SELECT * FROM matches WHERE id = 'demo'").fetchone()
            if existing is None:
                conn.execute(
                    """INSERT INTO matches
                       (id, title, team_a, team_b, max_overs, status, current_cycle, last_seq, is_demo, simulator_running, created_at)
                       VALUES (?, ?, ?, ?, ?, 'live', 1, 0, 1, 1, ?)""",
                    ("demo", "Bengaluru Blasters vs Mumbai Titans", "BLR", "MUM", max_overs, now),
                )
            # Also seed a second match for list realism
            existing_classic = conn.execute("SELECT * FROM matches WHERE id = 'final-2026'").fetchone()
            if existing_classic is None:
                conn.execute(
                    """INSERT INTO matches
                       (id, title, team_a, team_b, max_overs, status, current_cycle, last_seq, is_demo, simulator_running, created_at)
                       VALUES (?, ?, ?, ?, ?, 'upcoming', 1, 0, 0, 0, ?)""",
                    ("final-2026", "Mumbai Titans vs Bengaluru Blasters (Final)", "MUM", "BLR", 6, now),
                )
            row = conn.execute("SELECT * FROM matches WHERE id = 'demo'").fetchone()
            return dict(row)

    def list_matches(self) -> list[dict[str, Any]]:
        rows = self.query_all("SELECT * FROM matches ORDER BY is_demo DESC, created_at ASC")
        for r in rows:
            r["team_a_name"] = TEAMS.get(r["team_a"], {}).get("name", r["team_a"])
            r["team_b_name"] = TEAMS.get(r["team_b"], {}).get("name", r["team_b"])
        return rows

    def get_match(self, match_id: str) -> dict[str, Any] | None:
        r = self.query_one("SELECT * FROM matches WHERE id = ?", (match_id,))
        if r:
            r["team_a_name"] = TEAMS.get(r["team_a"], {}).get("name", r["team_a"])
            r["team_b_name"] = TEAMS.get(r["team_b"], {}).get("name", r["team_b"])
        return r

    def set_simulator_running(self, match_id: str, running: bool) -> None:
        self.execute("UPDATE matches SET simulator_running = ? WHERE id = ?", (1 if running else 0, match_id))

    def start_new_cycle(
        self,
        match_id: str,
        team_a: str | None = None,
        team_b: str | None = None,
        title: str | None = None,
    ) -> int:
        with self.transaction() as conn:
            if team_a and team_b and title:
                conn.execute(
                    "UPDATE matches SET current_cycle = current_cycle + 1, team_a = ?, team_b = ?, title = ?, status = 'live' WHERE id = ?",
                    (team_a, team_b, title, match_id),
                )
            else:
                conn.execute(
                    "UPDATE matches SET current_cycle = current_cycle + 1, status = 'live' WHERE id = ?",
                    (match_id,),
                )
            row = conn.execute("SELECT current_cycle FROM matches WHERE id = ?", (match_id,)).fetchone()
            return int(row["current_cycle"])

    # --- Balls ---

    def get_balls_since(self, match_id: str, since: int, limit: int = 1000) -> list[dict[str, Any]]:
        rows = self.query_all(
            "SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?",
            (match_id, since, limit),
        )
        for r in rows:
            r["type"] = "ball"
            r["is_wicket"] = bool(r["is_wicket"])
        return rows

    def get_cycle_balls(self, match_id: str, cycle: int | None = None) -> list[dict[str, Any]]:
        if cycle is None:
            match = self.get_match(match_id)
            if not match:
                return []
            cycle = int(match["current_cycle"])
        rows = self.query_all(
            "SELECT * FROM balls WHERE match_id = ? AND cycle = ? ORDER BY seq ASC",
            (match_id, cycle),
        )
        for r in rows:
            r["type"] = "ball"
            r["is_wicket"] = bool(r["is_wicket"])
        return rows

    def get_innings_over_balls(self, match_id: str, cycle: int, innings: int, over: int) -> list[dict[str, Any]]:
        return self.query_all(
            "SELECT * FROM balls WHERE match_id = ? AND cycle = ? AND innings = ? AND over = ? ORDER BY seq ASC",
            (match_id, cycle, innings, over),
        )

    def insert_ball_atomic(self, match_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        """Atomically allocate next monotonic seq for match_id and persist the delivery."""
        now = time.time()
        with self.transaction() as conn:
            row = conn.execute("SELECT last_seq, current_cycle FROM matches WHERE id = ?", (match_id,)).fetchone()
            if row is None:
                raise KeyError(f"Match {match_id} not found")
            next_seq = int(row["last_seq"]) + 1
            cycle = int(payload.get("cycle", row["current_cycle"]))
            conn.execute("UPDATE matches SET last_seq = ?, status = 'live' WHERE id = ?", (next_seq, match_id))
            conn.execute(
                """INSERT INTO balls (
                    match_id, cycle, seq, innings, over, ball_in_over, ball_label,
                    batter, bowler, batter_runs, extra_runs, extra_type, total_runs,
                    is_wicket, wicket_type, score_runs, score_wickets, score_overs,
                    run_rate, commentary, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    match_id,
                    cycle,
                    next_seq,
                    int(payload["innings"]),
                    int(payload["over"]),
                    int(payload["ball_in_over"]),
                    str(payload["ball_label"]),
                    str(payload["batter"]),
                    str(payload["bowler"]),
                    int(payload["batter_runs"]),
                    int(payload.get("extra_runs", 0)),
                    str(payload.get("extra_type", "none")),
                    int(payload["total_runs"]),
                    1 if payload.get("is_wicket") else 0,
                    payload.get("wicket_type"),
                    int(payload["score_runs"]),
                    int(payload["score_wickets"]),
                    str(payload["score_overs"]),
                    float(payload["run_rate"]),
                    payload.get("commentary"),
                    now,
                ),
            )
            saved = dict(
                conn.execute(
                    "SELECT * FROM balls WHERE match_id = ? AND seq = ?", (match_id, next_seq)
                ).fetchone()
            )
            saved["type"] = "ball"
            saved["is_wicket"] = bool(saved["is_wicket"])
            return saved

    def update_ball_commentary(self, match_id: str, seq: int, commentary: str) -> None:
        self.execute(
            "UPDATE balls SET commentary = ? WHERE match_id = ? AND seq = ?",
            (commentary, match_id, seq),
        )

    # --- Predictions (Atomic Locking + No Double Predictions) ---

    def create_prediction_atomic(
        self,
        match_id: str,
        user_id: str,
        innings: int,
        over: int,
        bucket: str,
    ) -> dict[str, Any]:
        """Atomically verify over has not started yet and insert unique prediction."""
        now = time.time()
        pred_id = str(uuid.uuid4())
        with self.transaction() as conn:
            match = conn.execute("SELECT * FROM matches WHERE id = ?", (match_id,)).fetchone()
            if match is None:
                raise KeyError(f"Match {match_id} not found")
            cycle = int(match["current_cycle"])
            max_overs = int(match["max_overs"])
            if innings not in (1, 2):
                raise ValueError("innings must be 1 or 2")
            if over < 1 or over > max_overs:
                raise ValueError(f"over must be between 1 and {max_overs}")

            # Check if target innings/over has already started in this cycle
            started = conn.execute(
                "SELECT 1 FROM balls WHERE match_id = ? AND cycle = ? AND innings = ? AND over >= ? LIMIT 1",
                (match_id, cycle, innings, over),
            ).fetchone()
            if started is not None:
                raise ConflictError(f"Predictions for innings {innings}, over {over} are locked (over already started)")

            # Also block predicting innings 1 if innings 2 has already started
            if innings == 1:
                inn2_started = conn.execute(
                    "SELECT 1 FROM balls WHERE match_id = ? AND cycle = ? AND innings = 2 LIMIT 1",
                    (match_id, cycle),
                ).fetchone()
                if inn2_started is not None:
                    raise ConflictError("Innings 1 has already finished")

            try:
                conn.execute(
                    """INSERT INTO predictions
                       (id, match_id, cycle, user_id, innings, over, bucket, status, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)""",
                    (pred_id, match_id, cycle, user_id, innings, over, bucket, now),
                )
            except sqlite3.IntegrityError as exc:
                raise DuplicateError("You already submitted a prediction for this over") from exc

            return {
                "id": pred_id,
                "match_id": match_id,
                "cycle": cycle,
                "user_id": user_id,
                "innings": innings,
                "over": over,
                "bucket": bucket,
                "status": "pending",
                "created_at": now,
            }

    def score_over_predictions(
        self,
        match_id: str,
        cycle: int,
        innings: int,
        over: int,
        actual_runs: int,
        actual_bucket: str,
        scorer_fn: Any,
    ) -> list[dict[str, Any]]:
        """Atomically score all pending predictions for a completed over."""
        now = time.time()
        scored_records: list[dict[str, Any]] = []
        with self.transaction() as conn:
            pending = conn.execute(
                """SELECT * FROM predictions
                   WHERE match_id = ? AND cycle = ? AND innings = ? AND over = ? AND status = 'pending'""",
                (match_id, cycle, innings, over),
            ).fetchall()
            for row in pending:
                pts, outcome = scorer_fn(row["bucket"], actual_bucket)
                conn.execute(
                    """UPDATE predictions
                       SET status = 'scored', actual_runs = ?, actual_bucket = ?, points = ?, outcome = ?, scored_at = ?
                       WHERE id = ?""",
                    (actual_runs, actual_bucket, pts, outcome, now, row["id"]),
                )
                scored_records.append(
                    {
                        "id": row["id"],
                        "user_id": row["user_id"],
                        "innings": innings,
                        "over": over,
                        "predicted_bucket": row["bucket"],
                        "actual_runs": actual_runs,
                        "actual_bucket": actual_bucket,
                        "points": pts,
                        "outcome": outcome,
                    }
                )
        return scored_records

    def get_user_predictions(self, match_id: str, user_id: str) -> list[dict[str, Any]]:
        match = self.get_match(match_id)
        if not match:
            return []
        return self.query_all(
            """SELECT id, match_id, cycle, innings, over, bucket, status, actual_runs, actual_bucket, points, outcome, created_at
               FROM predictions
               WHERE match_id = ? AND user_id = ? AND cycle = ?
               ORDER BY innings DESC, over DESC""",
            (match_id, user_id, int(match["current_cycle"])),
        )

    def get_leaderboard(self, match_id: str, limit: int = 50) -> list[dict[str, Any]]:
        return self.query_all(
            """SELECT
                   u.id AS user_id,
                   u.name AS name,
                   COALESCE(SUM(CASE WHEN p.status = 'scored' THEN p.points ELSE 0 END), 0) AS points,
                   COALESCE(SUM(CASE WHEN p.outcome = 'exact' THEN 1 ELSE 0 END), 0) AS exact_hits,
                   COALESCE(SUM(CASE WHEN p.outcome = 'close' THEN 1 ELSE 0 END), 0) AS close_hits,
                   COUNT(p.id) AS total_predictions
               FROM predictions p
               JOIN users u ON u.id = p.user_id
               WHERE p.match_id = ?
               GROUP BY u.id, u.name
               ORDER BY points DESC, exact_hits DESC, close_hits DESC, u.name ASC
               LIMIT ?""",
            (match_id, limit),
        )

    # --- Chat ---

    def save_chat_message(self, match_id: str, user: dict[str, Any], text: str) -> dict[str, Any]:
        msg_id = str(uuid.uuid4())
        now = time.time()
        with self.transaction() as conn:
            conn.execute(
                """INSERT INTO chat_messages (id, match_id, user_id, user_name, user_role, text, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (msg_id, match_id, user["id"], user["name"], user["role"], text, now),
            )
        return {
            "type": "chat",
            "id": msg_id,
            "match_id": match_id,
            "user_id": user["id"],
            "user_name": user["name"],
            "user_role": user["role"],
            "text": text,
            "created_at": now,
        }

    def get_recent_chat(self, match_id: str, limit: int = 50) -> list[dict[str, Any]]:
        rows = self.query_all(
            """SELECT id, match_id, user_id, user_name, user_role, text, created_at
               FROM chat_messages
               WHERE match_id = ?
               ORDER BY created_at DESC
               LIMIT ?""",
            (match_id, limit),
        )
        rows.reverse()
        for r in rows:
            r["type"] = "chat"
        return rows

    # --- Innings Summaries (G2) ---

    def save_innings_summary(
        self,
        match_id: str,
        cycle: int,
        innings: int,
        batting_team: str,
        score_summary: str,
        highlights: list[str],
    ) -> dict[str, Any]:
        sid = str(uuid.uuid4())
        now = time.time()
        with self.transaction() as conn:
            conn.execute(
                """INSERT OR REPLACE INTO innings_summaries
                   (id, match_id, cycle, innings, batting_team, score_summary, highlights_json, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                (sid, match_id, cycle, innings, batting_team, score_summary, json.dumps(highlights), now),
            )
        return {
            "type": "innings_summary",
            "id": sid,
            "match_id": match_id,
            "cycle": cycle,
            "innings": innings,
            "batting_team": batting_team,
            "score_summary": score_summary,
            "highlights": highlights,
            "created_at": now,
        }

    def get_innings_summaries(self, match_id: str, cycle: int | None = None) -> list[dict[str, Any]]:
        if cycle is None:
            match = self.get_match(match_id)
            if not match:
                return []
            cycle = int(match["current_cycle"])
        rows = self.query_all(
            "SELECT * FROM innings_summaries WHERE match_id = ? AND cycle = ? ORDER BY innings ASC",
            (match_id, cycle),
        )
        for r in rows:
            r["type"] = "innings_summary"
            r["highlights"] = json.loads(r.pop("highlights_json"))
        return rows

    # --- Push Subscriptions (Bonus) ---

    def save_push_subscription(self, endpoint: str, p256dh: str, auth: str, user_id: str | None = None) -> None:
        now = time.time()
        with self.transaction() as conn:
            conn.execute(
                """INSERT OR REPLACE INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at)
                   VALUES (?, ?, ?, ?, ?, ?)""",
                (str(uuid.uuid4()), user_id, endpoint, p256dh, auth, now),
            )

    def list_push_subscriptions(self) -> list[dict[str, Any]]:
        return self.query_all("SELECT endpoint, p256dh, auth, user_id FROM push_subscriptions")
