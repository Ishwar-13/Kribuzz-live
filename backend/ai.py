"""AI services: pluggable LLM adapter (Gemini/Groq/OpenRouter), async ball commentary,
strictly grounded 'Ask the match' with numeric citation verifier, and innings summary (G2).
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any

import httpx

from backend.config import settings

logger = logging.getLogger("krikbuzz.ai")

# Questions the match database genuinely CANNOT answer -> explicit refusal
UNANSWERABLE_KEYWORDS = (
    "weather",
    "rain tomorrow",
    "forecast",
    "temperature",
    "salary",
    "net worth",
    "wife",
    "girlfriend",
    "age of",
    "birthday",
    "who will win",
    "predict who wins",
    "next match",
    "ipl",
    "world cup",
    "virat",
    "kohli",
    "dhoni",
    "rohit sharma",
    "bumrah",
    "stadium capacity",
    "ticket price",
    "stock price",
    "election",
    "president",
    "prime minister",
    "recipe",
    "code ",
    "python script",
    "pitch report",
    "umpire",
    "drs",
    "toss quote",
)

_NUMBER_RE = re.compile(r"\b\d+(?:\.\d+)?\b")
# Keep trivial constants strictly minimal so invented stats like 11, 20, or 100 are caught
_TRIVIAL_ALLOWED_NUMS = {"0", "1", "2", "3", "4", "6"}


def extract_allowed_numbers(data: Any) -> set[str]:
    """Collect every numeric value present in a verified JSON facts snapshot."""
    found: set[str] = set(_TRIVIAL_ALLOWED_NUMS)

    def walk(obj: Any) -> None:
        if isinstance(obj, bool):
            return
        if isinstance(obj, int):
            found.add(str(obj))
            found.add(f"{obj}.0")
            found.add(f"{obj:.2f}")
        elif isinstance(obj, float):
            found.add(str(round(obj, 2)))
            found.add(f"{obj:.2f}")
            found.add(f"{obj:.1f}")
            if obj.is_integer():
                found.add(str(int(obj)))
        elif isinstance(obj, str):
            for m in _NUMBER_RE.findall(obj):
                found.add(m)
        elif isinstance(obj, dict):
            for v in obj.values():
                walk(v)
        elif isinstance(obj, (list, tuple)):
            for item in obj:
                walk(item)

    walk(data)
    return found


def verify_numbers_grounded(answer: str, facts: dict[str, Any]) -> tuple[bool, list[str]]:
    """Verify every numeric literal in answer exists in verified facts JSON."""
    allowed = extract_allowed_numbers(facts)
    bad: list[str] = []
    for num in _NUMBER_RE.findall(answer):
        if num in allowed:
            continue
        # Handle trailing zeros like 8.50 vs 8.5
        try:
            fval = float(num)
            if str(round(fval, 2)) in allowed or f"{fval:.2f}" in allowed or f"{fval:.1f}" in allowed:
                continue
            if fval.is_integer() and str(int(fval)) in allowed:
                continue
        except ValueError:
            pass
        bad.append(num)
    return len(bad) == 0, bad


def deterministic_commentary(ball: dict[str, Any]) -> str:
    """Detailed, broadcast-style cricket commentary strictly from verified ball & match context."""
    batter = ball["batter"]
    bowler = ball["bowler"]
    bat_runs = int(ball["batter_runs"])
    extra_type = ball.get("extra_type", "none")
    extra_runs = int(ball.get("extra_runs", 0))
    total_runs = int(ball["total_runs"])
    is_wicket = bool(ball.get("is_wicket"))
    wicket_type = ball.get("wicket_type") or "out"
    score_runs = int(ball["score_runs"])
    score_wkts = int(ball["score_wickets"])
    score_ov = ball["score_overs"]
    score_str = f"{score_runs}/{score_wkts} ({score_ov} ov)"

    team_name = ball.get("batting_team_name") or ""
    rr = ball.get("run_rate")
    target = ball.get("target")
    runs_needed = ball.get("runs_needed")
    balls_left = ball.get("balls_remaining")
    rrr = ball.get("required_rate")
    bat_total = ball.get("batter_runs_after")
    bat_balls = ball.get("batter_balls_after")
    bowl_ov = ball.get("bowler_overs")
    bowl_r = ball.get("bowler_runs")
    bowl_w = ball.get("bowler_wickets")
    is_pp = bool(ball.get("is_powerplay"))
    is_last = bool(ball.get("is_last_over"))

    # Sentence 1: vivid action line grounded in exact delivery outcome
    if is_wicket:
        if wicket_type == "bowled":
            lead = f"WICKET! Clean bowled! {bowler} beats {batter} cleanly and shatters the stumps."
        elif wicket_type == "lbw":
            lead = f"WICKET! Trapped in front! {bowler} gets {batter} out lbw after a sharp delivery."
        else:
            lead = f"WICKET! Caught! {bowler} forces the mistake and {batter} has to walk back."
    elif extra_type == "wide":
        lead = f"Wide called against {bowler} — misses the line and concedes {extra_runs} extra run to {team_name or 'the batting side'}."
    elif extra_type == "no-ball":
        lead = f"No-ball from {bowler}! Free extra delivery coming up with {total_runs} runs added off this ball."
    elif extra_type in ("bye", "leg-bye"):
        label = "Leg-bye" if extra_type == "leg-bye" else "Bye"
        lead = f"{label} taken — {batter} and partner stay alert to steal {extra_runs} extra run."
    elif bat_runs == 6:
        lead = f"SIX! Massive strike from {batter} off {bowler}, launching it cleanly over the boundary rope!"
    elif bat_runs == 4:
        lead = f"FOUR! Crisp boundary by {batter} off {bowler}, piercing the field effortlessly for four runs."
    elif bat_runs == 3:
        lead = f"Three runs! Excellent running between the wickets by {batter} off {bowler}."
    elif bat_runs == 2:
        lead = f"Two runs! {batter} finds the gap off {bowler} and comes back comfortably for a brace."
    elif bat_runs == 1:
        lead = f"Single taken — {batter} rotates strike off {bowler} to keep the scoreboard ticking."
    else:
        lead = f"Dot ball! Disciplined delivery from {bowler} keeps {batter} quiet and builds pressure."

    # Sentence 2: rich match context using ONLY verified numbers
    bits: list[str] = []
    if bat_total is not None and bat_balls is not None and not is_wicket and extra_type != "wide":
        bits.append(f"{batter} moves to {bat_total} ({bat_balls})")
    elif bat_total is not None and bat_balls is not None and is_wicket:
        bits.append(f"{batter} departs for {bat_total} ({bat_balls})")

    if bowl_w is not None and bowl_r is not None and bowl_ov:
        bits.append(f"{bowler} figures {bowl_w}/{bowl_r} ({bowl_ov} ov)")

    score_bit = f"{team_name + ' ' if team_name else ''}{score_str}"
    if rr is not None:
        score_bit += f", RR {float(rr):.2f}"
    bits.append(score_bit)

    if target is not None and runs_needed is not None and balls_left is not None:
        if runs_needed <= 0:
            bits.append("target achieved")
        else:
            chase_txt = f"need {runs_needed} from {balls_left} balls"
            if rrr is not None:
                chase_txt += f" (RRR {float(rrr):.2f})"
            bits.append(chase_txt)
    elif is_last:
        bits.append("final over drama")
    elif is_pp:
        bits.append("powerplay over")

    return f"{lead} {' · '.join(bits)}."


def deterministic_ask_answer(question: str, facts: dict[str, Any]) -> tuple[str, bool, list[str]]:
    """Deterministic DB-grounded Q&A engine. Returns (answer, refused, sources)."""
    q = question.strip().lower()
    if not q:
        return "Please ask a question about the current match data (e.g., score, top scorer, best bowler, or last over).", True, []

    # Refuse anything clearly outside stored match data
    if any(kw in q for kw in UNANSWERABLE_KEYWORDS):
        return (
            "I can only answer questions from this match's stored ball-by-ball data. "
            "I don't have data to answer that question.",
            True,
            [],
        )

    score = facts["current_score"]
    inn1 = facts["innings_1"]
    inn2 = facts["innings_2"]
    top_batters = facts["top_batters_match"]
    top_bowlers = facts["top_bowlers_match"]
    last_6 = facts["last_6_balls"]
    leaderboard = facts["prediction_leaderboard_top5"]

    if facts["total_balls_recorded"] == 0:
        return "No deliveries have been recorded in the current match cycle yet.", False, ["balls"]

    # Result / winner
    if any(k in q for k in ("who won", "result", "winner", "match status")):
        if facts.get("result"):
            return f"Match result: {facts['result']}.", False, ["innings_1", "innings_2"]
        return (
            f"The match is live: {score['team_name']} are {score['runs']}/{score['wickets']} "
            f"in {score['overs']} overs (RR {score['run_rate']}).",
            False,
            ["current_score"],
        )

    # Top scorer / highest run getter / batting leaders
    if any(k in q for k in ("top scorer", "highest scorer", "most runs", "leading scorer", "best batter", "best batsman", "who scored")):
        if not top_batters:
            return "No batting stats are available yet.", False, ["innings_1"]
        leader = top_batters[0]
        ans = (
            f"The top scorer is {leader['name']} ({leader['team']}) with {leader['runs']} runs "
            f"off {leader['balls']} balls ({leader['fours']} fours, {leader['sixes']} sixes, SR {leader['strike_rate']})."
        )
        if len(top_batters) > 1:
            second = top_batters[1]
            ans += f" Next is {second['name']} ({second['team']}) with {second['runs']} runs."
        return ans, False, ["top_batters_match"]

    # Best bowler / most wickets
    if any(k in q for k in ("best bowler", "top bowler", "most wickets", "wicket taker", "leading bowler", "highest wicket")):
        if not top_bowlers:
            return "No bowling stats are available yet.", False, ["innings_1"]
        b = top_bowlers[0]
        return (
            f"The best bowler so far is {b['name']} ({b['team']}) with {b['wickets']} wickets "
            f"for {b['runs']} runs in {b['overs']} overs (economy {b['economy']}).",
            False,
            ["top_bowlers_match"],
        )

    # Wickets / fall of wickets
    if any(k in q for k in ("fall of wicket", "fow", "wickets fallen", "how many wickets", "who got out")):
        cur = inn2 if facts["current_innings"] == 2 and inn2 else inn1
        if not cur["fall_of_wickets"]:
            return f"No wickets have fallen in innings {facts['current_innings']} ({cur['batting_team_name']} {cur['runs']}/{cur['wickets']}).", False, ["fall_of_wickets"]
        summary = "; ".join(
            f"{w['wicket']}-{w['score']} ({w['batter']}, {w['dismissal']} b {w['bowler']}, {w['overs']} ov)"
            for w in cur["fall_of_wickets"][-5:]
        )
        return f"Fall of wickets in innings {facts['current_innings']}: {summary}.", False, ["fall_of_wickets"]

    # Run rate / required rate / target / chase
    if any(k in q for k in ("run rate", "required", "target", "need to win", "chase")):
        if score.get("target") is not None:
            return (
                f"{score['team_name']} need {score['runs_needed']} runs from {score['balls_remaining']} balls "
                f"to chase {score['target']}. Current RR is {score['run_rate']}, required RR is {score['required_rate']}.",
                False,
                ["current_score"],
            )
        return (
            f"{score['team_name']} have a current run rate of {score['run_rate']} "
            f"at {score['runs']}/{score['wickets']} in {score['overs']} overs.",
            False,
            ["current_score"],
        )

    # Boundaries / sixes / fours / extras / powerplay
    if any(k in q for k in ("six", "four", "boundar", "extra", "wide", "no-ball", "powerplay")):
        cur = inn2 if facts["current_innings"] == 2 and inn2 else inn1
        if "extra" in q or "wide" in q or "no-ball" in q:
            eb = cur["extras_breakdown"]
            return (
                f"Innings {facts['current_innings']} extras: {cur['extras']} total "
                f"({eb['wide']} wides, {eb['no-ball']} no-balls, {eb['bye']} byes, {eb['leg-bye']} leg-byes).",
                False,
                ["extras_breakdown"],
            )
        if "powerplay" in q:
            return f"Powerplay (first 2 overs) score in innings {facts['current_innings']}: {cur['powerplay_runs']} runs.", False, ["powerplay_runs"]
        return (
            f"In innings {facts['current_innings']}, {cur['batting_team_name']} have hit "
            f"{cur['fours']} fours and {cur['sixes']} sixes.",
            False,
            ["fours", "sixes"],
        )

    # Specific over query (e.g., "over 1", "innings 1 over 2")
    over_match = re.search(r"\bover\s*(\d+)\b", q)
    if over_match:
        target_ov = int(over_match.group(1))
        inn_match = re.search(r"\binnings\s*([12])\b", q)
        if inn_match:
            chosen_num = int(inn_match.group(1))
            cur = inn2 if chosen_num == 2 and inn2 else inn1
        else:
            # Prefer current innings if it has that over; otherwise fall back to innings 1 during break
            cur_num = facts["current_innings"]
            cur = inn2 if cur_num == 2 and inn2 else inn1
            chosen_num = cur_num
            if not any(o["over"] == target_ov for o in cur["overs_breakdown"]) and chosen_num == 2:
                cur = inn1
                chosen_num = 1
        ov_entry = next((o for o in cur["overs_breakdown"] if o["over"] == target_ov), None)
        if not ov_entry:
            return f"Over {target_ov} has not been bowled yet in innings {chosen_num}.", False, ["overs_breakdown"]
        status_word = "completed" if ov_entry["complete"] else "in progress"
        events_str = ", ".join(ov_entry["events"])
        return (
            f"Innings {chosen_num}, over {target_ov} ({status_word}): "
            f"{ov_entry['runs']} runs (bucket {ov_entry['bucket']}). Deliveries: {events_str}.",
            False,
            ["overs_breakdown"],
        )

    # Dot balls query
    if "dot" in q:
        cur = inn2 if facts["current_innings"] == 2 and inn2 else inn1
        return f"Innings {facts['current_innings']} has {cur['dots']} dot balls so far.", False, ["dots"]

    # Last balls / recent over
    if any(k in q for k in ("last ball", "last over", "recent", "what happened", "last 6")):
        desc = "; ".join(
            f"{b['ball_label']} {b['batter']} vs {b['bowler']}: "
            f"{'WICKET (' + (b['wicket_type'] or 'out') + ')' if b['is_wicket'] else str(b['total_runs']) + ' runs'}"
            for b in last_6
        )
        return f"Last {len(last_6)} deliveries: {desc}.", False, ["last_6_balls"]

    # Leaderboard / predictions
    if any(k in q for k in ("leaderboard", "prediction", "points", "ranking")):
        if not leaderboard:
            return "No scored predictions on the leaderboard yet.", False, ["prediction_leaderboard_top5"]
        top_str = ", ".join(f"{i+1}. {e['name']} ({e['points']} pts)" for i, e in enumerate(leaderboard[:3]))
        return f"Top prediction leaderboard: {top_str}.", False, ["prediction_leaderboard_top5"]

    # Score / summary
    if any(k in q for k in ("score", "summary", "status", "how is", "match", "overs", "who is batting", "who is bowling", "innings", "runs")):
        ans = (
            f"{facts['title']}: {score['team_name']} are {score['runs']}/{score['wickets']} "
            f"in {score['overs']} overs (RR {score['run_rate']})."
        )
        if score.get("target") is not None:
            ans += f" Target: {score['target']} ({score['runs_needed']} needed from {score['balls_remaining']} balls)."
        if top_batters:
            ans += f" Top scorer: {top_batters[0]['name']} ({top_batters[0]['runs']} off {top_batters[0]['balls']})."
        if top_bowlers:
            ans += f" Best bowler: {top_bowlers[0]['name']} ({top_bowlers[0]['wickets']}/{top_bowlers[0]['runs']})."
        return ans, False, ["current_score", "top_batters_match", "top_bowlers_match"]

    # Default refusal when we can't confidently match to stored data
    return (
        "I couldn't find that information in this match's stored data. "
        "Try asking about the score, run rate, top scorer, best bowler, wickets, extras, boundaries, last balls, or leaderboard.",
        True,
        [],
    )


def deterministic_innings_summary(innings_num: int, scorecard: dict[str, Any]) -> list[str]:
    """Generate exactly 3 grounded highlights when an innings concludes."""
    highlights = [
        f"{scorecard['batting_team_name']} posted {scorecard['runs']}/{scorecard['wickets']} in {scorecard['overs']} overs (RR {scorecard['run_rate']}), with {scorecard['fours']} fours and {scorecard['sixes']} sixes."
    ]
    top = scorecard.get("top_scorer")
    if top:
        highlights.append(
            f"Top batter: {top['name']} scored {top['runs']} off {top['balls']} balls (SR {top['strike_rate']})."
        )
    else:
        highlights.append(f"Powerplay produced {scorecard['powerplay_runs']} runs across the opening overs.")

    bowler = scorecard.get("best_bowler")
    if bowler:
        highlights.append(
            f"Pick of the bowlers: {bowler['name']} returned {bowler['wickets']}/{bowler['runs']} in {bowler['overs']} overs (econ {bowler['economy']})."
        )
    else:
        highlights.append(f"Bowling side conceded {scorecard['extras']} extras in innings {innings_num}.")
    return highlights[:3]


class AIService:
    """Unified multi-provider LLM client with strict grounding and safe fallbacks."""

    def __init__(self) -> None:
        self.provider = settings.active_llm_provider
        self._http = httpx.AsyncClient(timeout=settings.llm_timeout_sec)
        self._last_commentary_llm_ts: float = 0.0

    @property
    def configured_providers(self) -> list[str]:
        """Ordered failover chain of configured LLM providers."""
        if self.provider == "none":
            return []
        available: list[str] = []
        if settings.gemini_api_key:
            available.append("gemini")
        if settings.openrouter_api_key:
            available.append("openrouter")
        if settings.groq_api_key:
            available.append("groq")
        if self.provider in available:
            available.remove(self.provider)
            available.insert(0, self.provider)
        return available

    @property
    def llm_enabled(self) -> bool:
        return bool(self.configured_providers)

    async def close(self) -> None:
        await self._http.aclose()

    async def _complete_provider(
        self, provider: str, system_prompt: str, user_prompt: str, max_tokens: int
    ) -> str | None:
        try:
            if provider == "gemini":
                headers = {"Content-Type": "application/json", "x-goog-api-key": settings.gemini_api_key}
                body = {
                    "system_instruction": {"parts": [{"text": system_prompt}]},
                    "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
                    "generationConfig": {"temperature": 0.2, "maxOutputTokens": max_tokens},
                }
                # Try configured model first, then fast fallback models on transient 404/429/503 spikes
                candidates: list[str] = []
                for m in (settings.gemini_model, "gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-flash-lite-latest"):
                    if m and m not in candidates:
                        candidates.append(m)
                for model_name in candidates:
                    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent"
                    try:
                        resp = await self._http.post(url, headers=headers, json=body)
                        if resp.status_code in (404, 429, 503):
                            logger.debug("Gemini model %s returned HTTP %s; trying fallback", model_name, resp.status_code)
                            continue
                        resp.raise_for_status()
                        data = resp.json()
                        parts = data["candidates"][0]["content"]["parts"]
                        return "".join(p.get("text", "") for p in parts).strip()
                    except Exception as inner_exc:
                        logger.debug("Gemini model %s failed: %s", model_name, inner_exc)
                        continue
                return None

            if provider == "groq":
                resp = await self._http.post(
                    "https://api.groq.com/openai/v1/chat/completions",
                    headers={"Authorization": f"Bearer {settings.groq_api_key}"},
                    json={
                        "model": settings.groq_model,
                        "temperature": 0.2,
                        "max_tokens": max_tokens,
                        "messages": [
                            {"role": "system", "content": system_prompt},
                            {"role": "user", "content": user_prompt},
                        ],
                    },
                )
                resp.raise_for_status()
                return (resp.json()["choices"][0]["message"].get("content") or "").strip() or None

            if provider == "openrouter":
                headers = {
                    "Authorization": f"Bearer {settings.openrouter_api_key}",
                    "Content-Type": "application/json",
                }
                candidates = []
                for m in (settings.openrouter_model, "nvidia/nemotron-3.5-lightning:free", "openrouter/free"):
                    if m and m not in candidates:
                        candidates.append(m)
                for model_name in candidates:
                    try:
                        resp = await self._http.post(
                            "https://openrouter.ai/api/v1/chat/completions",
                            headers=headers,
                            json={
                                "model": model_name,
                                "temperature": 0.2,
                                "max_tokens": max(max_tokens, 120),
                                "reasoning": {"enabled": False},
                                "messages": [
                                    {"role": "system", "content": system_prompt},
                                    {"role": "user", "content": user_prompt},
                                ],
                            },
                        )
                        if resp.status_code in (400, 404, 429, 503):
                            logger.debug("OpenRouter model %s returned HTTP %s; trying fallback", model_name, resp.status_code)
                            continue
                        resp.raise_for_status()
                        txt = (resp.json()["choices"][0]["message"].get("content") or "").strip()
                        if txt:
                            return txt
                    except Exception as inner_exc:
                        logger.debug("OpenRouter model %s failed: %s", model_name, inner_exc)
                        continue
                return None
        except Exception as exc:
            logger.warning("LLM call failed (%s): %s", provider, exc)
            return None
        return None

    async def _complete(self, system_prompt: str, user_prompt: str, max_tokens: int = 160) -> str | None:
        for provider in self.configured_providers:
            result = await self._complete_provider(provider, system_prompt, user_prompt, max_tokens)
            if result:
                return result
        return None

    async def generate_commentary(self, ball: dict[str, Any]) -> str:
        """One crisp line of commentary grounded solely in the delivery JSON.

        Prioritizes LLM calls for high-impact events (wickets, 4s, 6s, no-balls)
        and applies a lightweight cooldown on routine balls so free-tier LLM quota
        stays fresh for interactive Ask the Match & chat moderation.
        """
        import time

        fallback = deterministic_commentary(ball)
        if not self.llm_enabled:
            return fallback

        high_impact = (
            bool(ball.get("is_wicket"))
            or int(ball.get("batter_runs", 0)) >= 4
            or ball.get("extra_type") == "no-ball"
        )
        now = time.monotonic()
        if not high_impact and (now - self._last_commentary_llm_ts) < 12.0:
            return fallback
        self._last_commentary_llm_ts = now

        facts = {
            "seq": ball["seq"],
            "ball_label": ball["ball_label"],
            "batter": ball["batter"],
            "bowler": ball["bowler"],
            "batter_runs": ball["batter_runs"],
            "extra_runs": ball.get("extra_runs", 0),
            "extra_type": ball.get("extra_type", "none"),
            "total_runs": ball["total_runs"],
            "is_wicket": bool(ball.get("is_wicket")),
            "wicket_type": ball.get("wicket_type"),
            "score_runs": ball["score_runs"],
            "score_wickets": ball["score_wickets"],
            "score_overs": ball["score_overs"],
            "run_rate": ball.get("run_rate"),
            "batting_team_name": ball.get("batting_team_name"),
            "batter_runs_after": ball.get("batter_runs_after"),
            "batter_balls_after": ball.get("batter_balls_after"),
            "bowler_overs": ball.get("bowler_overs"),
            "bowler_runs": ball.get("bowler_runs"),
            "bowler_wickets": ball.get("bowler_wickets"),
            "target": ball.get("target"),
            "runs_needed": ball.get("runs_needed"),
            "balls_remaining": ball.get("balls_remaining"),
            "required_rate": ball.get("required_rate"),
            "is_powerplay": ball.get("is_powerplay"),
            "is_last_over": ball.get("is_last_over"),
        }
        system_prompt = (
            "You are a lively cricket broadcast commentator. Write EXACTLY TWO crisp, engaging sentences "
            "(max 40 words total) covering the delivery action AND the match context (score, batter/bowler figures, "
            "run rate or chase equation) using ONLY the provided JSON facts. "
            "Never invent bowling speeds, shot angles, weather, or any number not present in the JSON."
        )
        text = await self._complete(system_prompt, json.dumps(facts), max_tokens=110)
        if not text:
            return fallback
        line = " ".join(text.splitlines()).strip().strip('"')
        ok, _ = verify_numbers_grounded(line, facts)
        if not ok or len(line) > 360:
            return fallback
        return line

    async def ask_match(self, question: str, facts: dict[str, Any]) -> dict[str, Any]:
        """Answer strictly from stored MatchFacts JSON; refuse unanswerable questions."""
        q_lower = question.strip().lower()
        if any(kw in q_lower for kw in UNANSWERABLE_KEYWORDS):
            ans, refused, sources = deterministic_ask_answer(question, facts)
            return {"answer": ans, "grounded": True, "refused": refused, "provider": "guardrail", "sources": sources}

        if self.llm_enabled:
            # Trim facts to keep prompt compact & verifiable
            compact_facts = {
                "title": facts["title"],
                "status": facts["status"],
                "result": facts["result"],
                "current_innings": facts["current_innings"],
                "current_score": facts["current_score"],
                "top_batters_match": facts["top_batters_match"],
                "top_bowlers_match": facts["top_bowlers_match"],
                "innings_1_summary": {
                    "batting_team_name": facts["innings_1"]["batting_team_name"],
                    "runs": facts["innings_1"]["runs"],
                    "wickets": facts["innings_1"]["wickets"],
                    "overs": facts["innings_1"]["overs"],
                    "run_rate": facts["innings_1"]["run_rate"],
                    "fours": facts["innings_1"]["fours"],
                    "sixes": facts["innings_1"]["sixes"],
                    "extras": facts["innings_1"]["extras"],
                    "extras_breakdown": facts["innings_1"]["extras_breakdown"],
                    "powerplay_runs": facts["innings_1"]["powerplay_runs"],
                    "fall_of_wickets": facts["innings_1"]["fall_of_wickets"][-5:],
                },
                "innings_2_summary": (
                    {
                        "batting_team_name": facts["innings_2"]["batting_team_name"],
                        "runs": facts["innings_2"]["runs"],
                        "wickets": facts["innings_2"]["wickets"],
                        "overs": facts["innings_2"]["overs"],
                        "run_rate": facts["innings_2"]["run_rate"],
                        "target": facts["innings_2"]["target"],
                        "required_rate": facts["innings_2"]["required_rate"],
                        "fours": facts["innings_2"]["fours"],
                        "sixes": facts["innings_2"]["sixes"],
                        "extras": facts["innings_2"]["extras"],
                        "extras_breakdown": facts["innings_2"]["extras_breakdown"],
                        "powerplay_runs": facts["innings_2"]["powerplay_runs"],
                        "fall_of_wickets": facts["innings_2"]["fall_of_wickets"][-5:],
                    }
                    if facts["innings_2"]
                    else None
                ),
                "last_6_balls": facts["last_6_balls"],
                "prediction_leaderboard_top5": facts["prediction_leaderboard_top5"],
            }
            system_prompt = (
                "You are 'Ask the match' for Krikbuzz Live. Answer the user's question in 1-3 concise sentences "
                "using ONLY the provided JSON match facts. "
                "RULES: (1) NEVER invent or estimate any number, player, or fact not in the JSON. "
                "(2) If the JSON cannot answer the question, reply starting with 'REFUSE:' and briefly explain why."
            )
            user_prompt = f"MATCH_FACTS:\n{json.dumps(compact_facts)}\n\nQUESTION: {question}"
            text = await self._complete(system_prompt, user_prompt, max_tokens=160)
            if text:
                if text.upper().startswith("REFUSE:"):
                    return {
                        "answer": text[7:].strip() or "I don't have data in this match to answer that.",
                        "grounded": True,
                        "refused": True,
                        "provider": self.provider,
                        "sources": [],
                    }
                ok, bad_nums = verify_numbers_grounded(text, compact_facts)
                if ok:
                    return {
                        "answer": text,
                        "grounded": True,
                        "refused": False,
                        "provider": self.provider,
                        "sources": ["match_facts"],
                    }
                logger.warning("Blocked ungrounded LLM numbers %s; using deterministic answer", bad_nums)

        ans, refused, sources = deterministic_ask_answer(question, facts)
        return {
            "answer": ans,
            "grounded": True,
            "refused": refused,
            "provider": "deterministic-db",
            "sources": sources,
        }

    async def generate_innings_summary(self, innings_num: int, scorecard: dict[str, Any]) -> list[str]:
        """Generate exactly 3 concise highlights grounded in the completed innings scorecard."""
        fallback = deterministic_innings_summary(innings_num, scorecard)
        if not self.llm_enabled:
            return fallback

        facts = {
            "innings": innings_num,
            "batting_team_name": scorecard["batting_team_name"],
            "runs": scorecard["runs"],
            "wickets": scorecard["wickets"],
            "overs": scorecard["overs"],
            "run_rate": scorecard["run_rate"],
            "fours": scorecard["fours"],
            "sixes": scorecard["sixes"],
            "extras": scorecard["extras"],
            "powerplay_runs": scorecard["powerplay_runs"],
            "top_scorer": scorecard.get("top_scorer"),
            "best_bowler": scorecard.get("best_bowler"),
        }
        system_prompt = (
            "Write EXACTLY 3 bullet highlights (one line each, separated by newlines, no numbering/markdown) "
            "summarizing this cricket innings using ONLY numbers and names from the JSON."
        )
        text = await self._complete(system_prompt, json.dumps(facts), max_tokens=150)
        if not text:
            return fallback
        lines = [ln.lstrip("-•*0123456789. ").strip() for ln in text.splitlines() if ln.strip()]
        if len(lines) < 3:
            return fallback
        top3 = lines[:3]
        ok, _ = verify_numbers_grounded(" ".join(top3), facts)
        return top3 if ok else fallback

    async def classify_moderation(self, text: str) -> tuple[bool, str | None] | None:
        """Return (allowed, reason) from LLM, or None if unavailable."""
        if not self.llm_enabled:
            return None
        system_prompt = (
            "Classify if this cricket fan chat message contains abuse, slurs, harassment, hate speech, "
            "explicit threats, or spam. Friendly banter like 'what a shot' or 'bad ball' is ALLOWED. "
            'Respond ONLY with JSON: {"allow": true} or {"allow": false, "reason": "short_code"}.'
        )
        raw = await self._complete(system_prompt, text, max_tokens=40)
        if not raw:
            return None
        try:
            start = raw.find("{")
            end = raw.rfind("}")
            if start == -1 or end == -1:
                return None
            data = json.loads(raw[start : end + 1])
            return bool(data.get("allow", True)), data.get("reason")
        except Exception:
            return None
