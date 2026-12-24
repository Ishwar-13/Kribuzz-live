"""Always-live cricket ball simulator driving the `demo` match (looping, monotonic seq)."""

from __future__ import annotations

import asyncio
import logging
import random
from dataclasses import dataclass
from typing import Any

from backend.config import settings
from backend.cricket import (
    TEAMS,
    bucket_for_runs,
    build_innings_scorecard,
    calc_run_rate,
    format_overs,
    get_next_fixture_pair,
    is_legal_ball,
    score_prediction,
)

logger = logging.getLogger("krikbuzz.sim")

# Weighted T20 outcomes: (batter_runs, extra_runs, extra_type, is_wicket, wicket_type, weight)
OUTCOMES = [
    (0, 0, "none", False, None, 26),
    (1, 0, "none", False, None, 28),
    (2, 0, "none", False, None, 10),
    (3, 0, "none", False, None, 2),
    (4, 0, "none", False, None, 13),
    (6, 0, "none", False, None, 7),
    (0, 1, "wide", False, None, 4),
    (0, 1, "no-ball", False, None, 2),
    (0, 1, "leg-bye", False, None, 2),
    (0, 0, "none", True, "bowled", 2),
    (0, 0, "none", True, "caught", 3),
    (0, 0, "none", True, "lbw", 1),
]
_WEIGHTS = [o[5] for o in OUTCOMES]


@dataclass
class InningsRuntime:
    striker_idx: int = 0
    non_striker_idx: int = 1
    next_batter_idx: int = 2
    wickets: int = 0
    runs: int = 0
    legal_balls: int = 0


class MatchSimulator:
    """Drives realistic cricket deliveries and broadcasts every ball in <50ms."""

    def __init__(self, db: Any, ws_hub: Any, ai_service: Any, push_service: Any) -> None:
        self.db = db
        self.ws_hub = ws_hub
        self.ai_service = ai_service
        self.push_service = push_service
        self._task: asyncio.Task[None] | None = None
        self._running = False
        self._step_lock = asyncio.Lock()
        self._rng = random.Random()
        self._bg_tasks: set[asyncio.Task[None]] = set()
        self.interval_sec: float = max(1.0, float(settings.simulator_interval_sec))
        self.interval_max_sec: float = max(self.interval_sec, float(settings.simulator_interval_max_sec))
        self.event_pause_min_sec: float = max(self.interval_sec, float(settings.event_pause_min_sec))
        self.event_pause_max_sec: float = max(self.event_pause_min_sec, float(settings.event_pause_max_sec))
        self._next_delay_sec: float = self.interval_sec

    def set_interval(self, seconds: float) -> float:
        """Dynamically adjust ball-by-ball delay (admin control)."""
        self.interval_sec = max(1.0, min(60.0, round(float(seconds), 1)))
        self.interval_max_sec = self.interval_sec
        logger.info("Simulator interval updated to %.1fs", self.interval_sec)
        return self.interval_sec

    def start(self) -> None:
        if self._task is not None and not self._task.done():
            return
        self._running = True
        self._task = asyncio.create_task(self._loop())

    async def stop(self) -> None:
        self._running = False
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
        for t in list(self._bg_tasks):
            t.cancel()
        self._bg_tasks.clear()

    def _spawn_bg(self, coro: Any) -> None:
        task = asyncio.create_task(coro)
        self._bg_tasks.add(task)
        task.add_done_callback(self._bg_tasks.discard)

    async def _loop(self) -> None:
        logger.info(
            "Demo match simulator started (ball=%.1f-%.1fs, wicket/over=%.1f-%.1fs)",
            self.interval_sec,
            self.interval_max_sec,
            self.event_pause_min_sec,
            self.event_pause_max_sec,
        )
        try:
            while self._running:
                match = self.db.get_match("demo")
                delay = self._rng.uniform(self.interval_sec, self.interval_max_sec)
                if match and bool(match.get("simulator_running", 1)):
                    try:
                        paused = await self.step_match("demo")
                        if paused:
                            await asyncio.sleep(settings.cycle_pause_sec)
                            continue
                        delay = self._next_delay_sec
                    except Exception as exc:
                        logger.exception("Simulator step error: %s", exc)
                await asyncio.sleep(delay)
        except asyncio.CancelledError:
            raise

    def _derive_innings_state(self, balls: list[dict[str, Any]]) -> InningsRuntime:
        st = InningsRuntime()
        for b in balls:
            total = int(b["total_runs"])
            bat_runs = int(b["batter_runs"])
            extra_type = b["extra_type"]
            st.runs += total
            if b["is_wicket"]:
                st.wickets += 1
                st.striker_idx = st.next_batter_idx
                st.next_batter_idx = min(st.next_batter_idx + 1, 10)
            if is_legal_ball(extra_type):
                st.legal_balls += 1
                # Strike rotates on odd runs for normal deliveries, byes, and leg-byes
                if extra_type in ("none", "bye", "leg-bye") and total % 2 == 1:
                    st.striker_idx, st.non_striker_idx = st.non_striker_idx, st.striker_idx
                # End of over swaps striker and non-striker
                if st.legal_balls % 6 == 0:
                    st.striker_idx, st.non_striker_idx = st.non_striker_idx, st.striker_idx
            elif extra_type == "no-ball" and bat_runs % 2 == 1:
                st.striker_idx, st.non_striker_idx = st.non_striker_idx, st.striker_idx
        return st

    async def step_match(self, match_id: str, custom: dict[str, Any] | None = None) -> bool:
        """Advance match by one delivery. Returns True if a completed cycle rolled over."""
        async with self._step_lock:
            match = self.db.get_match(match_id)
            if not match:
                raise KeyError(f"Match {match_id} not found")

            cycle = int(match["current_cycle"])
            max_overs = int(match["max_overs"])
            team_a = match["team_a"]
            team_b = match["team_b"]

            cycle_balls = self.db.get_cycle_balls(match_id, cycle)
            inn1_balls = [b for b in cycle_balls if int(b["innings"]) == 1]
            inn2_balls = [b for b in cycle_balls if int(b["innings"]) == 2]

            inn1_card = build_innings_scorecard(inn1_balls, team_a, team_b, max_overs)
            if inn1_card["completed"]:
                target = inn1_card["runs"] + 1
                inn2_card = build_innings_scorecard(inn2_balls, team_b, team_a, max_overs, target=target)
                if inn2_card["completed"]:
                    # Match over -> rotate to the next 2 teams across ALL 10 franchises while keeping seq monotonic!
                    if custom is None:
                        next_team_a, next_team_b = get_next_fixture_pair(cycle + 1)
                        next_title = f"{TEAMS[next_team_a]['name']} vs {TEAMS[next_team_b]['name']}"
                        next_venue = TEAMS[next_team_a].get("venue", "")
                        new_cycle = self.db.start_new_cycle(
                            match_id, team_a=next_team_a, team_b=next_team_b, title=next_title
                        )
                        await self.ws_hub.publish(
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
                        return True
                    return True
                innings_num = 2
                batting_team, bowling_team = team_b, team_a
                current_balls = inn2_balls
                target_val: int | None = target
            else:
                innings_num = 1
                batting_team, bowling_team = team_a, team_b
                current_balls = inn1_balls
                target_val = None

            rt = self._derive_innings_state(current_balls)
            batters_pool = TEAMS[batting_team]["batters"]
            bowlers_pool = TEAMS[bowling_team]["bowlers"]

            over_num = (rt.legal_balls // 6) + 1
            ball_in_over = (rt.legal_balls % 6) + 1
            batter = batters_pool[min(rt.striker_idx, len(batters_pool) - 1)]
            bowler = bowlers_pool[(over_num - 1) % len(bowlers_pool)]

            if custom:
                batter_runs = int(custom.get("batter_runs", 0))
                extra_type = str(custom.get("extra_type", "none"))
                extra_runs = int(custom.get("extra_runs", 1 if extra_type in ("wide", "no-ball", "bye", "leg-bye") else 0))
                is_wicket = bool(custom.get("is_wicket", False))
                wicket_type = custom.get("wicket_type") or ("bowled" if is_wicket else None)
            else:
                batter_runs, extra_runs, extra_type, is_wicket, wicket_type, _ = self._rng.choices(
                    OUTCOMES, weights=_WEIGHTS, k=1
                )[0]

            total_runs = batter_runs + extra_runs
            legal = is_legal_ball(extra_type)
            new_runs = rt.runs + total_runs
            new_wickets = rt.wickets + (1 if is_wicket else 0)
            new_legal = rt.legal_balls + (1 if legal else 0)
            new_overs = format_overs(new_legal)
            new_rr = calc_run_rate(new_runs, new_legal)
            ball_label = f"{over_num - 1}.{ball_in_over}" if legal else f"{over_num - 1}.{ball_in_over}*"

            saved = self.db.insert_ball_atomic(
                match_id,
                {
                    "cycle": cycle,
                    "innings": innings_num,
                    "over": over_num,
                    "ball_in_over": ball_in_over,
                    "ball_label": ball_label,
                    "batter": batter,
                    "bowler": bowler,
                    "batter_runs": batter_runs,
                    "extra_runs": extra_runs,
                    "extra_type": extra_type,
                    "total_runs": total_runs,
                    "is_wicket": is_wicket,
                    "wicket_type": wicket_type,
                    "score_runs": new_runs,
                    "score_wickets": new_wickets,
                    "score_overs": new_overs,
                    "run_rate": new_rr,
                    "commentary": None,
                },
            )

            # 1) Broadcast ball immediately — NEVER block on AI commentary!
            await self.ws_hub.publish(match_id, saved)

            # 2) Build rich verified post-ball context & spawn async non-blocking commentary
            updated_inn_balls = current_balls + [saved]
            post_card = build_innings_scorecard(
                updated_inn_balls, batting_team, bowling_team, max_overs, target=target_val
            )
            batter_stats = next((b for b in post_card["batters"] if b["name"] == batter), None)
            bowler_stats = next((bw for bw in post_card["bowlers"] if bw["name"] == bowler), None)
            comm_payload = {
                **saved,
                "batting_team": batting_team,
                "batting_team_name": TEAMS[batting_team]["name"],
                "bowling_team_name": TEAMS[bowling_team]["name"],
                "venue": TEAMS[team_a].get("venue", ""),
                "max_overs": max_overs,
                "target": target_val,
                "runs_needed": post_card["runs_needed"],
                "balls_remaining": post_card["balls_remaining"],
                "required_rate": post_card["required_rate"],
                "batter_runs_after": batter_stats["runs"] if batter_stats else batter_runs,
                "batter_balls_after": batter_stats["balls"] if batter_stats else (1 if legal else 0),
                "batter_fours_after": batter_stats["fours"] if batter_stats else 0,
                "batter_sixes_after": batter_stats["sixes"] if batter_stats else 0,
                "bowler_overs": bowler_stats["overs"] if bowler_stats else ("0.1" if legal else "0.0"),
                "bowler_runs": bowler_stats["runs"] if bowler_stats else total_runs,
                "bowler_wickets": bowler_stats["wickets"] if bowler_stats else (1 if is_wicket else 0),
                "is_powerplay": over_num <= 2,
                "is_last_over": over_num == max_overs,
                "team_fours": post_card["fours"],
                "team_sixes": post_card["sixes"],
            }
            self._spawn_bg(self._generate_and_broadcast_commentary(match_id, comm_payload))

            # 3) If wicket, fire Web Push notification asynchronously (Bonus)
            if is_wicket:
                self._spawn_bg(
                    self.push_service.notify_wicket(
                        match_id=match_id,
                        title=f"WICKET! {batting_team} {new_runs}/{new_wickets}",
                        body=f"{batter} ({wicket_type}) b {bowler} • {new_overs} ov",
                    )
                )

            # 4) If an over completed (6th legal ball), score predictions atomically & update leaderboard
            if legal and (new_legal % 6 == 0):
                over_balls = self.db.get_innings_over_balls(match_id, cycle, innings_num, over_num)
                actual_runs = sum(int(b["total_runs"]) for b in over_balls)
                actual_bucket = bucket_for_runs(actual_runs)
                scored = self.db.score_over_predictions(
                    match_id=match_id,
                    cycle=cycle,
                    innings=innings_num,
                    over=over_num,
                    actual_runs=actual_runs,
                    actual_bucket=actual_bucket,
                    scorer_fn=score_prediction,
                )
                leaderboard = self.db.get_leaderboard(match_id)
                await self.ws_hub.publish(
                    match_id,
                    {
                        "type": "over_complete",
                        "match_id": match_id,
                        "innings": innings_num,
                        "over": over_num,
                        "actual_runs": actual_runs,
                        "actual_bucket": actual_bucket,
                        "scored_count": len(scored),
                        "scored": scored,
                    },
                )
                await self.ws_hub.publish(
                    match_id,
                    {"type": "leaderboard", "match_id": match_id, "entries": leaderboard},
                )

            # 5) If innings ended, generate AI innings summary (3 highlights, G2)
            innings_done = (
                new_wickets >= 10
                or new_legal >= max_overs * 6
                or (target_val is not None and new_runs >= target_val)
            )
            if innings_done:
                updated_inn_balls = current_balls + [saved]
                card = build_innings_scorecard(
                    updated_inn_balls, batting_team, bowling_team, max_overs, target=target_val
                )
                self._spawn_bg(self._generate_and_broadcast_summary(match_id, cycle, innings_num, card))

            # Realistic broadcast pacing: 30-40s on wicket or end-of-over, 15-20s on regular delivery
            over_completed = bool(legal and (new_legal % 6 == 0))
            if is_wicket or over_completed or innings_done:
                self._next_delay_sec = round(
                    self._rng.uniform(self.event_pause_min_sec, self.event_pause_max_sec), 1
                )
            else:
                self._next_delay_sec = round(
                    self._rng.uniform(self.interval_sec, self.interval_max_sec), 1
                )

            return False

    async def _generate_and_broadcast_commentary(self, match_id: str, ball: dict[str, Any]) -> None:
        try:
            line = await self.ai_service.generate_commentary(ball)
            self.db.update_ball_commentary(match_id, int(ball["seq"]), line)
            await self.ws_hub.publish(
                match_id,
                {
                    "type": "commentary",
                    "match_id": match_id,
                    "seq": int(ball["seq"]),
                    "commentary": line,
                },
            )
        except Exception as exc:
            logger.warning("Commentary task error: %s", exc)

    async def _generate_and_broadcast_summary(
        self, match_id: str, cycle: int, innings_num: int, scorecard: dict[str, Any]
    ) -> None:
        try:
            highlights = await self.ai_service.generate_innings_summary(innings_num, scorecard)
            score_summary = f"{scorecard['batting_team_name']} {scorecard['runs']}/{scorecard['wickets']} ({scorecard['overs']} ov)"
            saved = self.db.save_innings_summary(
                match_id=match_id,
                cycle=cycle,
                innings=innings_num,
                batting_team=scorecard["batting_team"],
                score_summary=score_summary,
                highlights=highlights,
            )
            await self.ws_hub.publish(match_id, saved)
        except Exception as exc:
            logger.warning("Innings summary task error: %s", exc)
