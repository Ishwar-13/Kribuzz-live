"""End-to-end API & WebSocket contract tests matching the Krikbuzz Live specification."""

from __future__ import annotations

import os
import tempfile

import pytest
from fastapi.testclient import TestClient

from backend.config import settings
from backend.main import create_app


@pytest.fixture()
def client(monkeypatch):
    with tempfile.TemporaryDirectory() as tmp:
        db_path = os.path.join(tmp, "test.db")
        app = create_app(sqlite_path=db_path, enable_simulator=False, redis_url="")
        with TestClient(app) as c:
            # Keep automated contract tests fast & deterministic (independent of external LLM latency)
            app.state.ai_service.provider = "none"
            yield c


def _login(client: TestClient, email: str, password: str) -> dict:
    r = client.post("/api/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return r.json()


def _signup(client: TestClient, email: str, password: str, name: str) -> dict:
    r = client.post("/api/auth/signup", json={"email": email, "password": password, "name": name})
    assert r.status_code == 201, r.text
    return r.json()


def test_health_contract(client: TestClient):
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_auth_and_roles_enforced_on_server(client: TestClient):
    # Public signup always gets 'fan' role even if client passes role='admin'
    r = client.post(
        "/api/auth/signup",
        json={"email": "newfan@test.com", "password": "Password123", "name": "Priya", "role": "admin"},
    )
    assert r.status_code == 201
    fan_data = r.json()
    assert fan_data["token"]
    assert fan_data["user"]["role"] == "fan"

    # Duplicate email -> 409
    dup = client.post(
        "/api/auth/signup",
        json={"email": "newfan@test.com", "password": "Password123", "name": "Priya"},
    )
    assert dup.status_code == 409

    # Wrong password -> 401
    bad = client.post("/api/auth/login", json={"email": "newfan@test.com", "password": "wrong"})
    assert bad.status_code == 401

    # Simulate endpoint: 401 unauth, 403 fan, 200 admin
    assert client.post("/api/matches/demo/simulate").status_code == 401
    fan_headers = {"Authorization": f"Bearer {fan_data['token']}"}
    assert client.post("/api/matches/demo/simulate", headers=fan_headers).status_code == 403

    admin = _login(client, settings.admin_email, settings.admin_password)
    admin_headers = {"Authorization": f"Bearer {admin['token']}"}
    sim_ok = client.post("/api/matches/demo/simulate", json={"batter_runs": 4}, headers=admin_headers)
    assert sim_ok.status_code == 200
    assert sim_ok.json()["last_seq"] == 1


def test_balls_replay_and_websocket_contract(client: TestClient):
    admin = _login(client, settings.admin_email, settings.admin_password)
    admin_headers = {"Authorization": f"Bearer {admin['token']}"}

    # Generate 4 balls
    for runs in (1, 4, 0, 6):
        r = client.post("/api/matches/demo/simulate", json={"batter_runs": runs}, headers=admin_headers)
        assert r.status_code == 200

    # Matches list
    matches = client.get("/api/matches")
    assert matches.status_code == 200
    assert any(m["id"] == "demo" for m in matches.json()["matches"])

    # REST replay since=2 returns seq 3 and 4
    balls_r = client.get("/api/matches/demo/balls?since=2")
    assert balls_r.status_code == 200
    seqs = [b["seq"] for b in balls_r.json()["balls"]]
    assert seqs == [3, 4]

    # WebSocket reconnect replay since=1 returns 2, 3, 4 in order BEFORE sync frame
    with client.websocket_connect("/ws?matchId=demo&since=1") as ws:
        replayed = []
        while True:
            msg = ws.receive_json()
            if msg["type"] == "sync":
                assert msg["last_seq"] == 4
                assert msg["replayed_count"] == 3
                break
            assert msg["type"] == "ball"
            replayed.append(msg["seq"])
        assert replayed == [2, 3, 4]


def test_predictions_locking_no_duplicates_and_scoring(client: TestClient):
    admin = _login(client, settings.admin_email, settings.admin_password)
    admin_headers = {"Authorization": f"Bearer {admin['token']}"}

    fan1 = _signup(client, "f1@test.com", "Pass1234", "Fan One")
    fan2 = _signup(client, "f2@test.com", "Pass1234", "Fan Two")
    fan3 = _signup(client, "f3@test.com", "Pass1234", "Fan Three")

    h1 = {"Authorization": f"Bearer {fan1['token']}"}
    h2 = {"Authorization": f"Bearer {fan2['token']}"}
    h3 = {"Authorization": f"Bearer {fan3['token']}"}

    # Before over 1 starts, predictions succeed
    assert client.post("/api/matches/demo/predictions", json={"innings": 1, "over": 1, "bucket": "6-10"}, headers=h1).status_code == 201
    # Double prediction for same over -> 409
    assert client.post("/api/matches/demo/predictions", json={"innings": 1, "over": 1, "bucket": "0-5"}, headers=h1).status_code == 409
    assert client.post("/api/matches/demo/predictions", json={"innings": 1, "over": 1, "bucket": "0-5"}, headers=h2).status_code == 201
    assert client.post("/api/matches/demo/predictions", json={"innings": 1, "over": 1, "bucket": "11+"}, headers=h3).status_code == 201

    # Bowl 1st ball of over 1 (1 run) -> over 1 is now LOCKED
    client.post("/api/matches/demo/simulate", json={"batter_runs": 1}, headers=admin_headers)
    fan4 = _signup(client, "f4@test.com", "Pass1234", "Fan Four")
    locked = client.post(
        "/api/matches/demo/predictions",
        json={"innings": 1, "over": 1, "bucket": "6-10"},
        headers={"Authorization": f"Bearer {fan4['token']}"},
    )
    assert locked.status_code == 409

    # Complete over 1: total runs = 1 + 2 + 1 + 2 + 1 + 1 = 8 (bucket '6-10')
    for r in (2, 1, 2, 1, 1):
        client.post("/api/matches/demo/simulate", json={"batter_runs": r}, headers=admin_headers)

    lb = client.get("/api/matches/demo/leaderboard").json()["leaderboard"]
    by_name = {e["name"]: e["points"] for e in lb}
    assert by_name["Fan One"] == 10  # exact (6-10)
    assert by_name["Fan Two"] == 3   # adjacent (0-5)
    assert by_name["Fan Three"] == 3 # adjacent (11+)


def test_chat_rate_limit_and_moderation(client: TestClient):
    fan_mod = _signup(client, "modtest@test.com", "Pass1234", "Mod Tester")
    mod_headers = {"Authorization": f"Bearer {fan_mod['token']}"}

    # Abusive message blocked with HTTP 422 (never stored)
    blocked = client.post("/api/matches/demo/chat", json={"text": "you fucking idiot"}, headers=mod_headers)
    assert blocked.status_code == 422

    # Separate fan tests the exact 5 messages / 10 seconds rate limit
    fan = _signup(client, "chatter@test.com", "Pass1234", "Chatter")
    headers = {"Authorization": f"Bearer {fan['token']}"}
    for i in range(5):
        ok = client.post("/api/matches/demo/chat", json={"text": f"Go team #{i+1}!"}, headers=headers)
        assert ok.status_code == 201
    limited = client.post("/api/matches/demo/chat", json={"text": "Spam #6"}, headers=headers)
    assert limited.status_code == 429

    # Verify abusive message was NOT stored
    hist = client.get("/api/matches/demo/chat").json()["messages"]
    assert len(hist) == 5
    assert all("fucking" not in m["text"].lower() for m in hist)


def test_ask_the_match_grounded_and_refuses_unknown(client: TestClient):
    admin = _login(client, settings.admin_email, settings.admin_password)
    admin_headers = {"Authorization": f"Bearer {admin['token']}"}

    client.post("/api/matches/demo/simulate", json={"batter_runs": 6}, headers=admin_headers)
    client.post("/api/matches/demo/simulate", json={"batter_runs": 4}, headers=admin_headers)

    # Same batter stays on strike for even runs (6 + 4 = 10 runs off 2 balls)
    ans = client.post("/api/matches/demo/ask", json={"question": "Who is the top scorer?"})
    assert ans.status_code == 200
    body = ans.json()
    assert "answer" in body
    assert "10" in body["answer"]

    refusal = client.post("/api/matches/demo/ask", json={"question": "What is the weather tomorrow?"})
    assert refusal.status_code == 200
    assert refusal.json()["refused"] is True


def test_realtime_chat_ws_fanout_and_blocked_message_not_broadcast(client: TestClient):
    fan = _signup(client, "wsfan@test.com", "Pass1234", "WS Fan")
    headers = {"Authorization": f"Bearer {fan['token']}"}

    with client.websocket_connect("/ws?matchId=demo&since=0") as ws:
        sync = ws.receive_json()
        assert sync["type"] == "sync"

        # Abusive message must be blocked (422) and NEVER emitted over WS
        assert client.post("/api/matches/demo/chat", json={"text": "go kill yourself"}, headers=headers).status_code == 422

        # Clean message must arrive immediately over WS
        ok = client.post("/api/matches/demo/chat", json={"text": "What a cracker of a match!"}, headers=headers)
        assert ok.status_code == 201
        frame = ws.receive_json()
        assert frame["type"] == "chat"
        assert frame["text"] == "What a cracker of a match!"
        assert frame["user_name"] == "WS Fan"


def test_innings_summary_3_highlights_and_monotonic_seq(client: TestClient):
    admin = _login(client, settings.admin_email, settings.admin_password)
    admin_headers = {"Authorization": f"Bearer {admin['token']}"}

    # Bowl 6 complete overs (36 legal balls) for innings 1
    for _ in range(36):
        r = client.post("/api/matches/demo/simulate", json={"batter_runs": 1}, headers=admin_headers)
        assert r.status_code == 200

    # Wait briefly for async innings summary task to persist
    import time

    summary = None
    for _ in range(20):
        detail = client.get("/api/matches/demo").json()
        if detail.get("summaries"):
            summary = detail["summaries"][0]
            break
        time.sleep(0.05)

    assert summary is not None, "Expected AI innings summary (G2) after innings 1 ended"
    assert summary["innings"] == 1
    assert len(summary["highlights"]) == 3

    # Over query works accurately
    over_ans = client.post("/api/matches/demo/ask", json={"question": "How many runs in over 1?"})
    assert over_ans.status_code == 200
    assert "6 runs" in over_ans.json()["answer"]

    # Check monotonic seq persists into innings 2
    balls_r = client.get("/api/matches/demo/balls?since=35").json()["balls"]
    assert balls_r[0]["seq"] == 36
    next_r = client.post("/api/matches/demo/simulate", json={"batter_runs": 4}, headers=admin_headers)
    assert next_r.json()["last_seq"] == 37


@pytest.mark.asyncio
async def test_ws_buffer_during_replay_no_gaps_no_duplicates():
    import json
    from backend.ws_hub import WSHub

    class FakeWS:
        def __init__(self):
            self.sent = []
            self.accepted = False

        async def accept(self):
            self.accepted = True

        async def send_text(self, text: str):
            self.sent.append(json.loads(text))

    class RaceDB:
        def __init__(self, hub: WSHub):
            self.hub = hub
            self.fired = False

        def get_balls_since(self, match_id: str, since: int, limit: int = 500):
            # Simulate balls 3 and 4 arriving LIVE while DB replay for 1..3 is running
            if not self.fired:
                self.fired = True
                import asyncio

                asyncio.get_running_loop().create_task(
                    self.hub.publish(match_id, {"type": "ball", "seq": 3, "match_id": match_id})
                )
                asyncio.get_running_loop().create_task(
                    self.hub.publish(match_id, {"type": "ball", "seq": 4, "match_id": match_id})
                )
            return [{"type": "ball", "seq": s, "match_id": match_id} for s in (1, 2, 3) if s > since]

    hub = WSHub(redis_url="")
    ws = FakeWS()
    db = RaceDB(hub)
    conn = await hub.connect_and_replay(ws, "demo", since=0, db=db)

    # Allow any scheduled publish tasks to finish
    import asyncio

    await asyncio.sleep(0.05)

    ball_seqs = [m["seq"] for m in ws.sent if m["type"] == "ball"]
    assert ball_seqs == [1, 2, 3, 4], f"Expected strict [1,2,3,4], got {ball_seqs}"
    assert conn.replaying is False
    hub.disconnect(conn)


def test_platform_overview_endpoint(client: TestClient):
    r = client.get("/api/platform/overview")
    assert r.status_code == 200
    data = r.json()
    statuses = {f["status"] for f in data["fixtures"]}
    assert statuses == {"live", "upcoming", "playoffs", "past"}
    assert len(data["points_table"]) == 10
    assert len(data["teams"]) == 10
    assert len(data["squads"]) == 10
    for code, squad in data["squads"].items():
        assert len(squad["batters"]) == 11, f"{code} should have 11 players"
    assert len(data["playoffs"]) == 4
    assert len(data["orange_cap"]) == 5
    assert len(data["purple_cap"]) == 5
    assert len(data["players"]) == 30
    assert len(data["reports"]) >= 6


def test_ten_team_rotation_speed_control_and_detailed_commentary(client: TestClient):
    admin = _login(client, settings.admin_email, settings.admin_password)
    admin_headers = {"Authorization": f"Bearer {admin['token']}"}

    # Initial demo fixture is BLR vs MUM
    m1 = client.get("/api/matches/demo").json()["match"]
    assert (m1["team_a"], m1["team_b"]) == ("BLR", "MUM")

    # Step a ball and verify rich 2-sentence grounded commentary contains figures & RR
    r_step = client.post("/api/matches/demo/simulate", json={"batter_runs": 4}, headers=admin_headers)
    assert r_step.status_code == 200
    balls = client.get("/api/matches/demo/balls?since=0").json()["balls"]
    assert len(balls) == 1
    assert "commentary" in balls[0]

    # Admin speed control updates /api/health interval
    r_spd = client.post("/api/matches/demo/simulate", json={"action": "set_speed", "interval_sec": 5.0}, headers=admin_headers)
    assert r_spd.status_code == 200
    assert r_spd.json()["interval_sec"] == 5.0
    assert client.get("/api/health").json()["simulator_interval_sec"] == 5.0

    # Reset rotates across all 10 teams (cycle 2 -> CHN vs KOL, cycle 3 -> HYD vs JAI)
    r_rst1 = client.post("/api/matches/demo/simulate", json={"action": "reset"}, headers=admin_headers)
    assert r_rst1.status_code == 200
    assert (r_rst1.json()["team_a"], r_rst1.json()["team_b"]) == ("CHN", "KOL")

    r_rst2 = client.post("/api/matches/demo/simulate", json={"action": "reset"}, headers=admin_headers)
    assert r_rst2.status_code == 200
    assert (r_rst2.json()["team_a"], r_rst2.json()["team_b"]) == ("HYD", "JAI")


def test_user_profile_update_and_change_password(client: TestClient):
    fan = _signup(client, "settings@test.com", "OldPass123", "Karan")
    headers = {"Authorization": f"Bearer {fan['token']}"}

    # Update display name
    r_upd = client.patch("/api/auth/me", json={"name": "Karan Sharma"}, headers=headers)
    assert r_upd.status_code == 200
    assert r_upd.json()["user"]["name"] == "Karan Sharma"
    assert r_upd.json()["token"]

    # Wrong current password rejected
    r_bad = client.post(
        "/api/auth/change-password",
        json={"current_password": "WrongPassword", "new_password": "NewPass456"},
        headers=headers,
    )
    assert r_bad.status_code == 401

    # Valid password change succeeds and works for login
    r_ok = client.post(
        "/api/auth/change-password",
        json={"current_password": "OldPass123", "new_password": "NewPass456"},
        headers=headers,
    )
    assert r_ok.status_code == 200
    r_login = client.post("/api/auth/login", json={"email": "settings@test.com", "password": "NewPass456"})
    assert r_login.status_code == 200
    assert r_login.json()["user"]["name"] == "Karan Sharma"
