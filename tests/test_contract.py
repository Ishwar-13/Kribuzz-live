"""End-to-end API & WebSocket contract tests matching the Krikbuzz Live specification."""

from __future__ import annotations

import os
import tempfile

import pytest
from fastapi.testclient import TestClient

from backend.config import settings
from backend.main import create_app


@pytest.fixture()
def client():
    with tempfile.TemporaryDirectory() as tmp:
        db_path = os.path.join(tmp, "test.db")
        app = create_app(sqlite_path=db_path, enable_simulator=False, redis_url="")
        with TestClient(app) as c:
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
