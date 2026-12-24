"""Krikbuzz Live FastAPI application — exact REST/WS contract + single-origin PWA host."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Literal

from fastapi import Depends, FastAPI, HTTPException, Query, Request, WebSocket, WebSocketDisconnect, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from backend.ai import AIService
from backend.auth import (
    create_access_token,
    get_current_user,
    get_optional_user,
    hash_password,
    require_admin,
    verify_password,
)
from backend.config import BASE_DIR, settings
from backend.cricket import BUCKETS, TEAMS, build_match_facts, get_next_fixture_pair
from backend.db import ConflictError, Database, DuplicateError
from backend.moderation import moderate_chat_message
from backend.platform_data import build_platform_overview
from backend.push import PushService
from backend.rate_limit import SlidingWindowRateLimiter
from backend.simulator import MatchSimulator
from backend.ws_hub import WSHub

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("krikbuzz.api")

FRONTEND_DIR = BASE_DIR / "frontend"


# --- Pydantic Schemas ---

class SignupRequest(BaseModel):
    email: str = Field(min_length=3, max_length=160)
    password: str = Field(min_length=6, max_length=128)
    name: str = Field(min_length=1, max_length=80)


class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=160)
    password: str = Field(min_length=1, max_length=128)


class UpdateProfileRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=6, max_length=128)


class PredictionRequest(BaseModel):
    innings: int = Field(ge=1, le=2)
    over: int = Field(ge=1, le=50)
    bucket: Literal["0-5", "6-10", "11+"]


class ChatRequest(BaseModel):
    text: str = Field(min_length=1, max_length=500)


class AskRequest(BaseModel):
    question: str = Field(min_length=1, max_length=400)


class SimulateRequest(BaseModel):
    action: Literal["step", "start", "stop", "reset", "set_speed"] = "step"
    count: int = Field(default=1, ge=1, le=12)
    interval_sec: float | None = Field(default=None, ge=1.0, le=60.0)
    batter_runs: int | None = Field(default=None, ge=0, le=6)
    extra_type: Literal["none", "wide", "no-ball", "bye", "leg-bye"] | None = None
    extra_runs: int | None = Field(default=None, ge=0, le=5)
    is_wicket: bool | None = None
    wicket_type: str | None = None


class PushSubscriptionRequest(BaseModel):
    endpoint: str = Field(min_length=5, max_length=1000)
    keys: dict[str, str]


def _seed_accounts(db: Database) -> None:
    if db.get_user_by_email(settings.admin_email) is None:
        db.create_user(
            email=settings.admin_email,
            name=settings.admin_name,
            password_hash=hash_password(settings.admin_password),
            role="admin",
        )
        logger.info("Seeded admin account: %s", settings.admin_email)
    if db.get_user_by_email(settings.demo_fan_email) is None:
        db.create_user(
            email=settings.demo_fan_email,
            name=settings.demo_fan_name,
            password_hash=hash_password(settings.demo_fan_password),
            role="fan",
        )
        logger.info("Seeded demo fan account: %s", settings.demo_fan_email)


def _parse_since(raw: str | None) -> int:
    if raw is None or raw.strip() == "":
        return 0
    try:
        return max(0, int(raw))
    except ValueError:
        return 0


def _public_user(user: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": user["id"],
        "email": user["email"],
        "name": user["name"],
        "role": user["role"],
    }


def create_app(
    *,
    sqlite_path: str | None = None,
    enable_simulator: bool | None = None,
    redis_url: str | None = None,
) -> FastAPI:
    """App factory (also allows isolated test instances)."""

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if settings.environment.lower() == "production" and settings.jwt_secret.startswith("dev-only"):
            logger.warning("SECURITY WARNING: Default JWT_SECRET detected in production! Set a strong JWT_SECRET env var.")
        db = Database(path=sqlite_path or settings.sqlite_path)
        db.ensure_demo_match(max_overs=settings.demo_overs_per_innings)
        _seed_accounts(db)

        r_url = settings.redis_url if redis_url is None else redis_url
        ws_hub = WSHub(redis_url=r_url)
        await ws_hub.start()

        rate_limiter = SlidingWindowRateLimiter(
            max_requests=settings.chat_rate_limit_max,
            window_sec=settings.chat_rate_limit_window_sec,
            redis_url=r_url,
        )
        await rate_limiter.connect()

        ai_service = AIService()
        push_service = PushService(db=db, ws_hub=ws_hub)
        simulator = MatchSimulator(db=db, ws_hub=ws_hub, ai_service=ai_service, push_service=push_service)

        app.state.db = db
        app.state.ws_hub = ws_hub
        app.state.rate_limiter = rate_limiter
        app.state.ai_service = ai_service
        app.state.push_service = push_service
        app.state.simulator = simulator

        run_sim = settings.enable_simulator if enable_simulator is None else enable_simulator
        if run_sim:
            simulator.start()

        yield

        await simulator.stop()
        await ai_service.close()
        await rate_limiter.close()
        await ws_hub.stop()
        db.close()

    app = FastAPI(
        title="Krikbuzz Live API",
        description="Real-time cricket match centre with grounded AI commentary, Q&A, predictions, and fan chat.",
        version="1.0.0",
        lifespan=lifespan,
    )

    origins = [o.strip() for o in settings.allowed_origins.split(",") if o.strip()] or ["*"]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=False if "*" in origins else True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # ------------------------------------------------------------------
    # Health
    # ------------------------------------------------------------------
    @app.get("/api/health")
    async def health(request: Request) -> dict[str, Any]:
        return {
            "status": "ok",
            "instance_id": request.app.state.ws_hub.instance_id,
            "llm_provider": request.app.state.ai_service.provider,
            "llm_providers": request.app.state.ai_service.configured_providers,
            "redis_pubsub": request.app.state.ws_hub.redis_active,
            "db_mode": "postgres" if settings.use_postgres else "sqlite-wal",
            "ws_connections": request.app.state.ws_hub.connection_count(),
            "simulator_interval_sec": request.app.state.simulator.interval_sec,
        }

    # ------------------------------------------------------------------
    # Auth (M1)
    # ------------------------------------------------------------------
    @app.post("/api/auth/signup", status_code=status.HTTP_201_CREATED)
    async def signup(body: SignupRequest, request: Request) -> dict[str, Any]:
        email = body.email.strip().lower()
        if "@" not in email or "." not in email.split("@")[-1]:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please enter a valid email address")
        name = body.name.strip()
        if not name:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Name is required")
        # Always enforce role='fan' on public signup (never trust client-supplied role)
        try:
            user = request.app.state.db.create_user(
                email=email,
                name=name,
                password_hash=hash_password(body.password),
                role="fan",
            )
        except DuplicateError as exc:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
        token = create_access_token(user)
        return {"token": token, "user": _public_user(user)}

    @app.post("/api/auth/login")
    async def login(body: LoginRequest, request: Request) -> dict[str, Any]:
        user = request.app.state.db.get_user_by_email(body.email)
        if user is None or not verify_password(body.password, user["password_hash"]):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")
        token = create_access_token(user)
        return {"token": token, "user": _public_user(user)}

    @app.get("/api/auth/me")
    async def me(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
        return {"user": _public_user(user)}

    @app.patch("/api/auth/me")
    async def update_me(
        body: UpdateProfileRequest,
        request: Request,
        user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        name = body.name.strip()
        if not name:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Name cannot be empty")
        updated = request.app.state.db.update_user_name(user["id"], name)
        if updated is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
        token = create_access_token(updated)
        return {"token": token, "user": _public_user(updated)}

    @app.post("/api/auth/change-password")
    async def change_password(
        body: ChangePasswordRequest,
        request: Request,
        user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        db = request.app.state.db
        full = db.get_user_by_email(user["email"])
        if full is None or not verify_password(body.current_password, full["password_hash"]):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Current password is incorrect")
        db.update_user_password(user["id"], hash_password(body.new_password))
        return {"status": "ok", "message": "Password updated successfully"}

    # ------------------------------------------------------------------
    # Matches & Live Feed (M2)
    # ------------------------------------------------------------------
    @app.get("/api/matches")
    async def list_matches(request: Request) -> dict[str, Any]:
        db = request.app.state.db
        matches = db.list_matches()
        enriched: list[dict[str, Any]] = []
        for m in matches:
            balls = db.get_cycle_balls(m["id"], int(m["current_cycle"]))
            lb = db.get_leaderboard(m["id"], limit=5)
            facts = build_match_facts(m, balls, lb)
            enriched.append(
                {
                    **m,
                    "viewers": request.app.state.ws_hub.connection_count(m["id"]),
                    "current_score": facts["current_score"],
                    "result": facts["result"],
                }
            )
        return {"matches": enriched}

    @app.get("/api/matches/{match_id}")
    async def get_match_detail(match_id: str, request: Request) -> dict[str, Any]:
        db = request.app.state.db
        match = db.get_match(match_id)
        if match is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match not found")
        balls = db.get_cycle_balls(match_id, int(match["current_cycle"]))
        leaderboard = db.get_leaderboard(match_id)
        facts = build_match_facts(match, balls, leaderboard)
        summaries = db.get_innings_summaries(match_id, int(match["current_cycle"]))
        return {
            "match": match,
            "scorecard": facts,
            "summaries": summaries,
            "viewers": request.app.state.ws_hub.connection_count(match_id),
            "last_seq": int(match["last_seq"]),
        }

    @app.get("/api/matches/{match_id}/balls")
    async def get_balls(
        match_id: str,
        request: Request,
        since: str | None = Query(default="0"),
    ) -> dict[str, Any]:
        db = request.app.state.db
        if db.get_match(match_id) is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match not found")
        since_seq = _parse_since(since)
        balls = db.get_balls_since(match_id, since_seq)
        return {"balls": balls}

    # ------------------------------------------------------------------
    # Platform Overview (Live/Upcoming/Past, Points Table, Teams, Players)
    # ------------------------------------------------------------------
    @app.get("/api/platform/overview")
    async def platform_overview(request: Request) -> dict[str, Any]:
        db = request.app.state.db
        match = db.get_match("demo")
        if match is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Demo match not found")
        balls = db.get_cycle_balls("demo", int(match["current_cycle"]))
        leaderboard = db.get_leaderboard("demo")
        facts = build_match_facts(match, balls, leaderboard)
        viewers = request.app.state.ws_hub.connection_count("demo")
        return build_platform_overview(match, facts, viewers)

    # ------------------------------------------------------------------
    # Predictions & Leaderboard (M4)
    # ------------------------------------------------------------------
    @app.post("/api/matches/{match_id}/predictions", status_code=status.HTTP_201_CREATED)
    async def create_prediction(
        match_id: str,
        body: PredictionRequest,
        request: Request,
        user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        if body.bucket not in BUCKETS:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid bucket")
        try:
            pred = request.app.state.db.create_prediction_atomic(
                match_id=match_id,
                user_id=user["id"],
                innings=body.innings,
                over=body.over,
                bucket=body.bucket,
            )
        except KeyError as exc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match not found") from exc
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
        except (DuplicateError, ConflictError) as exc:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
        return {"prediction": pred}

    @app.get("/api/matches/{match_id}/predictions/me")
    async def my_predictions(
        match_id: str,
        request: Request,
        user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        preds = request.app.state.db.get_user_predictions(match_id, user["id"])
        return {"predictions": preds}

    @app.get("/api/matches/{match_id}/leaderboard")
    async def get_leaderboard(match_id: str, request: Request) -> dict[str, Any]:
        db = request.app.state.db
        if db.get_match(match_id) is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match not found")
        entries = db.get_leaderboard(match_id)
        return {"leaderboard": entries, "entries": entries}

    # ------------------------------------------------------------------
    # Fan Chat (M5: realtime + 5/10s rate limit + AI moderation HTTP 422)
    # ------------------------------------------------------------------
    @app.get("/api/matches/{match_id}/chat")
    async def get_chat_history(match_id: str, request: Request) -> dict[str, Any]:
        db = request.app.state.db
        if db.get_match(match_id) is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match not found")
        return {"messages": db.get_recent_chat(match_id)}

    @app.post("/api/matches/{match_id}/chat", status_code=status.HTTP_201_CREATED)
    async def post_chat(
        match_id: str,
        body: ChatRequest,
        request: Request,
        user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        db = request.app.state.db
        if db.get_match(match_id) is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match not found")

        # 1) Sliding-window rate limit: 5 messages per 10 seconds per user
        rl_key = f"chat:{match_id}:{user['id']}"
        allowed, retry_after = await request.app.state.rate_limiter.check(rl_key)
        if not allowed:
            return JSONResponse(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                content={"detail": f"Rate limit exceeded (5 messages per 10 seconds). Retry in {retry_after}s."},
                headers={"Retry-After": str(max(1, int(retry_after) + 1))},
            )

        # 2) AI + rule-based moderation (HTTP 422 on abuse)
        clean_text = body.text.strip()
        is_ok, reason = await moderate_chat_message(clean_text, request.app.state.ai_service)
        if not is_ok:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=f"Message blocked by AI moderation ({reason}). Please keep fan chat respectful.",
            )

        # 3) Persist and fan out realtime
        msg = db.save_chat_message(match_id, user, clean_text)
        await request.app.state.ws_hub.publish(match_id, msg)
        return {"message": msg}

    # ------------------------------------------------------------------
    # Ask the Match (M6b: strictly grounded DB Q&A + guardrails)
    # ------------------------------------------------------------------
    @app.post("/api/matches/{match_id}/ask")
    async def ask_match(match_id: str, body: AskRequest, request: Request) -> dict[str, Any]:
        db = request.app.state.db
        match = db.get_match(match_id)
        if match is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match not found")
        balls = db.get_cycle_balls(match_id, int(match["current_cycle"]))
        leaderboard = db.get_leaderboard(match_id)
        facts = build_match_facts(match, balls, leaderboard)
        result = await request.app.state.ai_service.ask_match(body.question, facts)
        return result

    # ------------------------------------------------------------------
    # Admin Simulator Control (M1/M2: admin only!)
    # ------------------------------------------------------------------
    @app.post("/api/matches/{match_id}/simulate")
    async def simulate(
        match_id: str,
        request: Request,
        body: SimulateRequest | None = None,
        _admin: dict[str, Any] = Depends(require_admin),
    ) -> dict[str, Any]:
        db = request.app.state.db
        if db.get_match(match_id) is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match not found")

        req = body or SimulateRequest()
        if req.action == "start":
            db.set_simulator_running(match_id, True)
            return {"status": "started", "match_id": match_id}
        if req.action == "stop":
            db.set_simulator_running(match_id, False)
            return {"status": "stopped", "match_id": match_id}
        if req.action == "set_speed":
            new_sec = request.app.state.simulator.set_interval(req.interval_sec or 3.0)
            return {"status": "speed_updated", "match_id": match_id, "interval_sec": new_sec}
        if req.action == "reset":
            cur_match = db.get_match(match_id)
            next_team_a, next_team_b = get_next_fixture_pair(int(cur_match["current_cycle"]) + 1)
            next_title = f"{TEAMS[next_team_a]['name']} vs {TEAMS[next_team_b]['name']}"
            next_venue = TEAMS[next_team_a].get("venue", "")
            new_cycle = db.start_new_cycle(
                match_id, team_a=next_team_a, team_b=next_team_b, title=next_title
            )
            await request.app.state.ws_hub.publish(
                match_id,
                {
                    "type": "cycle_reset",
                    "match_id": match_id,
                    "cycle": new_cycle,
                    "team_a": next_team_a,
                    "team_b": next_team_b,
                    "title": next_title,
                    "venue": next_venue,
                    "message": f"Next live fixture: {next_title}!",
                },
            )
            return {
                "status": "reset",
                "match_id": match_id,
                "cycle": new_cycle,
                "team_a": next_team_a,
                "team_b": next_team_b,
                "title": next_title,
            }

        custom: dict[str, Any] | None = None
        if any(
            v is not None
            for v in (req.batter_runs, req.extra_type, req.extra_runs, req.is_wicket, req.wicket_type)
        ):
            custom = {
                "batter_runs": req.batter_runs or 0,
                "extra_type": req.extra_type or "none",
                "extra_runs": req.extra_runs
                if req.extra_runs is not None
                else (1 if (req.extra_type or "none") in ("wide", "no-ball", "bye", "leg-bye") else 0),
                "is_wicket": bool(req.is_wicket),
                "wicket_type": req.wicket_type,
            }

        for _ in range(req.count):
            await request.app.state.simulator.step_match(match_id, custom=custom)
        match = db.get_match(match_id)
        return {"status": "ok", "match_id": match_id, "last_seq": int(match["last_seq"]), "steps": req.count}

    # ------------------------------------------------------------------
    # Push Notifications (Bonus)
    # ------------------------------------------------------------------
    @app.get("/api/push/public-key")
    async def push_public_key() -> dict[str, Any]:
        return {"public_key": settings.vapid_public_key or None}

    @app.post("/api/push/subscribe", status_code=status.HTTP_201_CREATED)
    async def push_subscribe(
        body: PushSubscriptionRequest,
        request: Request,
        user: dict[str, Any] | None = Depends(get_optional_user),
    ) -> dict[str, Any]:
        p256dh = body.keys.get("p256dh", "")
        auth = body.keys.get("auth", "")
        if not p256dh or not auth:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Missing push keys")
        request.app.state.db.save_push_subscription(
            endpoint=body.endpoint,
            p256dh=p256dh,
            auth=auth,
            user_id=user["id"] if user else None,
        )
        return {"status": "subscribed"}

    # ------------------------------------------------------------------
    # Realtime WebSocket Hub (M3: /ws?matchId=<id>&since=<seq>)
    # ------------------------------------------------------------------
    @app.websocket("/ws")
    async def websocket_endpoint(websocket: WebSocket) -> None:
        match_id = websocket.query_params.get("matchId") or websocket.query_params.get("match_id") or "demo"
        since = _parse_since(websocket.query_params.get("since"))
        db = websocket.app.state.db
        ws_hub = websocket.app.state.ws_hub

        if db.get_match(match_id) is None:
            await websocket.close(code=1008, reason="Match not found")
            return

        conn = await ws_hub.connect_and_replay(websocket, match_id, since, db)
        try:
            while True:
                msg = await websocket.receive_text()
                # Lightweight client ping/pong keepalive
                if msg.strip().lower() == "ping":
                    await websocket.send_text('{"type":"pong"}')
        except WebSocketDisconnect:
            pass
        except Exception:
            pass
        finally:
            ws_hub.disconnect(conn)

    # ------------------------------------------------------------------
    # Static Frontend / PWA (single origin!)
    # ------------------------------------------------------------------
    if FRONTEND_DIR.exists():
        app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")

        @app.get("/sw.js")
        async def service_worker() -> FileResponse:
            return FileResponse(FRONTEND_DIR / "sw.js", media_type="application/javascript")

        @app.get("/manifest.webmanifest")
        async def manifest() -> FileResponse:
            return FileResponse(FRONTEND_DIR / "manifest.webmanifest", media_type="application/manifest+json")

        @app.get("/icon.svg")
        async def icon_svg() -> FileResponse:
            return FileResponse(FRONTEND_DIR / "icon.svg", media_type="image/svg+xml")

        @app.get("/")
        async def index() -> FileResponse:
            return FileResponse(FRONTEND_DIR / "index.html")

    return app


app = create_app()
