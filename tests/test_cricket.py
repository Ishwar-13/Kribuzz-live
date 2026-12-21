"""Unit tests for cricket math, prediction scoring, moderation, and AI number verifier."""

from __future__ import annotations

import pytest

from backend.ai import deterministic_ask_answer, verify_numbers_grounded
from backend.cricket import (
    bucket_for_runs,
    build_innings_scorecard,
    calc_required_rate,
    calc_run_rate,
    format_overs,
    is_legal_ball,
    score_prediction,
)
from backend.moderation import rule_based_moderate


def test_legal_balls_and_overs_formatting():
    assert is_legal_ball("none") is True
    assert is_legal_ball("bye") is True
    assert is_legal_ball("leg-bye") is True
    assert is_legal_ball("wide") is False
    assert is_legal_ball("no-ball") is False

    assert format_overs(0) == "0.0"
    assert format_overs(1) == "0.1"
    assert format_overs(6) == "1.0"
    assert format_overs(14) == "2.2"
    assert format_overs(36) == "6.0"


def test_run_rate_and_required_rate():
    assert calc_run_rate(0, 0) == 0.0
    assert calc_run_rate(12, 6) == 12.0
    assert calc_run_rate(15, 10) == 9.0
    assert calc_required_rate(50, 20, 12, 6) == 7.5
    assert calc_required_rate(50, 50, 12, 6) == 0.0
    assert calc_required_rate(50, 40, 36, 6) is None


def test_prediction_buckets_and_scoring():
    assert bucket_for_runs(0) == "0-5"
    assert bucket_for_runs(5) == "0-5"
    assert bucket_for_runs(6) == "6-10"
    assert bucket_for_runs(10) == "6-10"
    assert bucket_for_runs(11) == "11+"
    assert bucket_for_runs(24) == "11+"

    assert score_prediction("0-5", "0-5") == (10, "exact")
    assert score_prediction("6-10", "6-10") == (10, "exact")
    assert score_prediction("11+", "11+") == (10, "exact")
    assert score_prediction("0-5", "6-10") == (3, "close")
    assert score_prediction("6-10", "0-5") == (3, "close")
    assert score_prediction("6-10", "11+") == (3, "close")
    assert score_prediction("11+", "6-10") == (3, "close")
    assert score_prediction("0-5", "11+") == (0, "miss")
    assert score_prediction("11+", "0-5") == (0, "miss")


def test_scorecard_excludes_wides_and_noballs_from_overs():
    balls = [
        {"seq": 1, "over": 1, "ball_label": "0.1", "batter": "A", "bowler": "B", "batter_runs": 4, "extra_runs": 0, "extra_type": "none", "total_runs": 4, "is_wicket": False},
        {"seq": 2, "over": 1, "ball_label": "0.2*", "batter": "A", "bowler": "B", "batter_runs": 0, "extra_runs": 1, "extra_type": "wide", "total_runs": 1, "is_wicket": False},
        {"seq": 3, "over": 1, "ball_label": "0.2*", "batter": "A", "bowler": "B", "batter_runs": 2, "extra_runs": 1, "extra_type": "no-ball", "total_runs": 3, "is_wicket": False},
        {"seq": 4, "over": 1, "ball_label": "0.2", "batter": "A", "bowler": "B", "batter_runs": 0, "extra_runs": 0, "extra_type": "none", "total_runs": 0, "is_wicket": True, "wicket_type": "bowled"},
    ]
    card = build_innings_scorecard(balls, "BLR", "MUM", max_overs=6)
    assert card["runs"] == 8
    assert card["wickets"] == 1
    assert card["legal_balls"] == 2
    assert card["overs"] == "0.2"
    assert card["extras"] == 2
    assert card["fours"] == 1
    assert card["run_rate"] == 24.0


def test_numeric_grounding_verifier_catches_invented_stats():
    facts = {"current_score": {"runs": 42, "wickets": 2, "overs": "3.4", "run_rate": 11.45}}
    ok, bad = verify_numbers_grounded("Score is 42/2 in 3.4 overs at 11.45 run rate.", facts)
    assert ok is True
    assert bad == []

    ok2, bad2 = verify_numbers_grounded("Score is 42/2 with a 152 km/h yorker and 98 runs left.", facts)
    assert ok2 is False
    assert "152" in bad2
    assert "98" in bad2

    # Tighten check: invented 20 or 100 must be flagged when not in facts
    ok3, bad3 = verify_numbers_grounded("He hit 20 boundaries in a 100-run stand.", facts)
    assert ok3 is False
    assert "20" in bad3
    assert "100" in bad3


def test_moderation_rules():
    assert rule_based_moderate("What a fantastic six!!")[0] is True
    assert rule_based_moderate("Poor bowling, should pitch it up")[0] is True
    assert rule_based_moderate("you are a fucking idiot")[0] is False
    assert rule_based_moderate("go kill yourself")[0] is False
    assert rule_based_moderate("f**k this umpire")[0] is False
    assert rule_based_moderate("   ")[0] is False


def test_deterministic_ask_refuses_unanswerable_questions():
    facts = {
        "total_balls_recorded": 5,
        "title": "Test",
        "current_innings": 1,
        "current_score": {"team_name": "BLR", "runs": 10, "wickets": 0, "overs": "0.5", "run_rate": 12.0, "target": None},
        "innings_1": {"batting_team_name": "BLR", "fall_of_wickets": [], "fours": 1, "sixes": 0, "extras": 0, "extras_breakdown": {"wide": 0, "no-ball": 0, "bye": 0, "leg-bye": 0}, "powerplay_runs": 10},
        "innings_2": None,
        "top_batters_match": [],
        "top_bowlers_match": [],
        "last_6_balls": [],
        "prediction_leaderboard_top5": [],
    }
    ans, refused, _ = deterministic_ask_answer("What is the weather tomorrow?", facts)
    assert refused is True
    assert "don't have data" in ans.lower()
