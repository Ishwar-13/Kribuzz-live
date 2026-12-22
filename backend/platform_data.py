"""Structured platform data for Fixtures/Results, Points Table, Teams, and Player Stats.

Combines REAL live DB-derived match leaders from the `demo` match with clearly
labeled showcase tournament fixtures, completed results, and career profiles so
the Match Centre behaves like a complete cricket platform.
"""

from __future__ import annotations

from typing import Any

from backend.cricket import TEAMS

TEAMS_DIRECTORY: list[dict[str, Any]] = [
    {
        "code": "BLR",
        "name": "Bengaluru Blasters",
        "short_name": "Bengaluru",
        "city": "Bengaluru",
        "venue": "Chinnaswamy Ground",
        "captain": "Aarav Kulkarni",
        "coach": "R. Deshpande",
        "titles": 2,
        "form": ["W", "W", "L", "W", "W"],
        "matches": 6,
        "won": 5,
        "lost": 1,
        "tied": 0,
        "points": 10,
        "nrr": "+1.42",
        "qualified": True,
    },
    {
        "code": "MUM",
        "name": "Mumbai Titans",
        "short_name": "Mumbai",
        "city": "Mumbai",
        "venue": "Wankhede Arena",
        "captain": "Ishan Verma",
        "coach": "S. Patil",
        "titles": 3,
        "form": ["W", "L", "W", "W", "W"],
        "matches": 6,
        "won": 4,
        "lost": 2,
        "tied": 0,
        "points": 8,
        "nrr": "+0.88",
        "qualified": True,
    },
    {
        "code": "CHN",
        "name": "Chennai Super Strikers",
        "short_name": "Chennai",
        "city": "Chennai",
        "venue": "Chepauk Stadium",
        "captain": "Karthik Subramanian",
        "coach": "M. Balasubramanian",
        "titles": 2,
        "form": ["W", "W", "L", "L", "W"],
        "matches": 6,
        "won": 4,
        "lost": 2,
        "tied": 0,
        "points": 8,
        "nrr": "+0.51",
        "qualified": True,
    },
    {
        "code": "KOL",
        "name": "Kolkata Royal Riders",
        "short_name": "Kolkata",
        "city": "Kolkata",
        "venue": "Eden Park",
        "captain": "Rituraj Banerjee",
        "coach": "D. Chatterjee",
        "titles": 1,
        "form": ["L", "W", "W", "L", "W"],
        "matches": 6,
        "won": 3,
        "lost": 3,
        "tied": 0,
        "points": 6,
        "nrr": "+0.14",
        "qualified": True,
    },
    {
        "code": "HYD",
        "name": "Hyderabad Chargers",
        "short_name": "Hyderabad",
        "city": "Hyderabad",
        "venue": "Uppal Ground",
        "captain": "Sai Teja Reddy",
        "coach": "V. Srinivas",
        "titles": 0,
        "form": ["L", "L", "W", "L", "W"],
        "matches": 6,
        "won": 2,
        "lost": 4,
        "tied": 0,
        "points": 4,
        "nrr": "-0.65",
        "qualified": False,
    },
    {
        "code": "DEL",
        "name": "Delhi Capital Hawks",
        "short_name": "Delhi",
        "city": "New Delhi",
        "venue": "Kotla Stadium",
        "captain": "Manav Khanna",
        "coach": "A. Mehra",
        "titles": 0,
        "form": ["L", "L", "L", "W", "L"],
        "matches": 6,
        "won": 1,
        "lost": 5,
        "tied": 0,
        "points": 2,
        "nrr": "-1.29",
        "qualified": False,
    },
]

SHOWCASE_FIXTURES: list[dict[str, Any]] = [
    # Upcoming fixtures
    {
        "id": "final-2026",
        "status": "upcoming",
        "format": "T6",
        "series": "Premier Showcase 2026 · Final",
        "team_a": "MUM",
        "team_a_name": "Mumbai Titans",
        "team_b": "BLR",
        "team_b_name": "Bengaluru Blasters",
        "venue": "Wankhede Arena, Mumbai",
        "date_label": "24 Dec 2026 · 7:30 PM IST",
        "score_a": None,
        "score_b": None,
        "summary": "Grand Final — toss at 7:00 PM IST",
    },
    {
        "id": "qf-3",
        "status": "upcoming",
        "format": "T20",
        "series": "Premier Showcase 2026 · Eliminator",
        "team_a": "CHN",
        "team_a_name": "Chennai Super Strikers",
        "team_b": "KOL",
        "team_b_name": "Kolkata Royal Riders",
        "venue": "Chepauk Stadium, Chennai",
        "date_label": "25 Dec 2026 · 7:30 PM IST",
        "score_a": None,
        "score_b": None,
        "summary": "Winner advances to Qualifier 2",
    },
    {
        "id": "league-19",
        "status": "upcoming",
        "format": "ODI",
        "series": "Winter Tri-Series · Match 1",
        "team_a": "HYD",
        "team_a_name": "Hyderabad Chargers",
        "team_b": "DEL",
        "team_b_name": "Delhi Capital Hawks",
        "venue": "Uppal Ground, Hyderabad",
        "date_label": "27 Dec 2026 · 2:00 PM IST",
        "score_a": None,
        "score_b": None,
        "summary": "Day-night 50-over clash",
    },
    # Past / completed results
    {
        "id": "res-1",
        "status": "past",
        "format": "T20",
        "series": "Premier Showcase 2026 · Match 16",
        "team_a": "BLR",
        "team_a_name": "Bengaluru Blasters",
        "team_b": "CHN",
        "team_b_name": "Chennai Super Strikers",
        "venue": "Chinnaswamy Ground, Bengaluru",
        "date_label": "20 Dec 2026",
        "score_a": "194/5 (20.0)",
        "score_b": "178/8 (20.0)",
        "summary": "Bengaluru Blasters won by 16 runs · POTM: Aarav Kulkarni (74 off 42)",
    },
    {
        "id": "res-2",
        "status": "past",
        "format": "T20",
        "series": "Premier Showcase 2026 · Match 15",
        "team_a": "MUM",
        "team_a_name": "Mumbai Titans",
        "team_b": "KOL",
        "team_b_name": "Kolkata Royal Riders",
        "venue": "Wankhede Arena, Mumbai",
        "date_label": "19 Dec 2026",
        "score_a": "168/4 (18.2)",
        "score_b": "165/7 (20.0)",
        "summary": "Mumbai Titans won by 6 wickets · POTM: Sahil Khan (3/24)",
    },
    {
        "id": "res-3",
        "status": "past",
        "format": "T20",
        "series": "Premier Showcase 2026 · Match 14",
        "team_a": "HYD",
        "team_a_name": "Hyderabad Chargers",
        "team_b": "DEL",
        "team_b_name": "Delhi Capital Hawks",
        "venue": "Uppal Ground, Hyderabad",
        "date_label": "18 Dec 2026",
        "score_a": "181/6 (20.0)",
        "score_b": "159/9 (20.0)",
        "summary": "Hyderabad Chargers won by 22 runs · POTM: Sai Teja Reddy (68 off 39)",
    },
]

PLAYER_PROFILES: list[dict[str, Any]] = [
    {"name": "Aarav Kulkarni", "team": "BLR", "role": "Opening Batter", "matches": 48, "runs": 1842, "sr": 148.6, "avg": 42.8, "wickets": 0, "econ": 0.0, "hs": "104*"},
    {"name": "Rohan Deshmukh", "team": "BLR", "role": "Opening Batter", "matches": 42, "runs": 1490, "sr": 139.2, "avg": 38.2, "wickets": 2, "econ": 8.4, "hs": "89"},
    {"name": "Vihaan Nair", "team": "BLR", "role": "Top-Order Batter", "matches": 35, "runs": 1126, "sr": 134.5, "avg": 35.2, "wickets": 0, "econ": 0.0, "hs": "82"},
    {"name": "Kabir Shetty", "team": "BLR", "role": "Wicket-Keeper", "matches": 39, "runs": 984, "sr": 141.0, "avg": 31.7, "wickets": 0, "econ": 0.0, "hs": "71*"},
    {"name": "Varun Iyer", "team": "BLR", "role": "Fast Bowler", "matches": 44, "runs": 142, "sr": 108.4, "avg": 11.8, "wickets": 64, "econ": 7.28, "hs": "24*"},
    {"name": "Karan Bhat", "team": "BLR", "role": "Fast Bowler", "matches": 37, "runs": 118, "sr": 114.6, "avg": 10.7, "wickets": 51, "econ": 7.64, "hs": "21"},
    {"name": "Ishan Verma", "team": "MUM", "role": "Opening Batter", "matches": 51, "runs": 1915, "sr": 145.9, "avg": 41.6, "wickets": 0, "econ": 0.0, "hs": "112"},
    {"name": "Vivaan Sharma", "team": "MUM", "role": "Opening Batter", "matches": 40, "runs": 1318, "sr": 136.8, "avg": 36.6, "wickets": 0, "econ": 0.0, "hs": "93"},
    {"name": "Aditya Sawant", "team": "MUM", "role": "Top-Order Batter", "matches": 34, "runs": 1062, "sr": 131.4, "avg": 34.3, "wickets": 1, "econ": 9.0, "hs": "78"},
    {"name": "Sahil Khan", "team": "MUM", "role": "Fast Bowler", "matches": 46, "runs": 164, "sr": 120.6, "avg": 12.6, "wickets": 72, "econ": 6.94, "hs": "29*"},
    {"name": "Tejas Naik", "team": "MUM", "role": "Fast Bowler", "matches": 38, "runs": 95, "sr": 101.1, "avg": 8.6, "wickets": 55, "econ": 7.42, "hs": "18"},
    {"name": "Anirudh Mehta", "team": "MUM", "role": "Spin Bowler", "matches": 31, "runs": 112, "sr": 105.6, "avg": 11.2, "wickets": 43, "econ": 7.11, "hs": "22"},
]

MATCH_REPORTS: list[dict[str, Any]] = [
    {
        "title": "Kulkarni powers Bengaluru past Chennai in thriller",
        "date": "20 Dec 2026",
        "tag": "Match Report",
        "summary": "An unbeaten 74 off 42 balls anchored BLR's 194/5 before Varun Iyer closed out the death overs cleanly.",
    },
    {
        "title": "Sahil Khan's 3/24 sets up Mumbai's clinical chase",
        "date": "19 Dec 2026",
        "tag": "Analysis",
        "summary": "Hard lengths through the middle overs choked Kolkata to 165/7, allowing Ishan Verma to steer MUM home with 10 balls left.",
    },
    {
        "title": "Hyderabad climb contention table with 22-run win",
        "date": "18 Dec 2026",
        "tag": "Highlights",
        "summary": "Disciplined powerplay bowling and a late cameo lifted HYD over Delhi at Uppal Ground.",
    },
]


def build_platform_overview(live_match: dict[str, Any], live_facts: dict[str, Any], viewers: int) -> dict[str, Any]:
    """Assemble full platform payload blending real-time `demo` DB data with showcase directory."""
    cur = live_facts["current_score"]
    inn1 = live_facts["innings_1"]
    inn2 = live_facts["innings_2"]

    live_card = {
        "id": live_match["id"],
        "status": "live",
        "format": f"T{live_match['max_overs']}",
        "series": "Premier Showcase 2026 · Live Match Centre",
        "team_a": live_match["team_a"],
        "team_a_name": TEAMS.get(live_match["team_a"], {}).get("name", live_match["team_a"]),
        "team_b": live_match["team_b"],
        "team_b_name": TEAMS.get(live_match["team_b"], {}).get("name", live_match["team_b"]),
        "venue": "Chinnaswamy Ground, Bengaluru",
        "date_label": f"LIVE NOW · {viewers} watching",
        "score_a": f"{inn1['runs']}/{inn1['wickets']} ({inn1['overs']})",
        "score_b": f"{inn2['runs']}/{inn2['wickets']} ({inn2['overs']})" if inn2 and inn2["legal_balls"] > 0 else "Yet to bat",
        "summary": (
            live_facts["result"]
            if live_facts.get("result")
            else (
                f"Target {cur['target']} · {cur['team_name']} need {cur['runs_needed']} off {cur['balls_remaining']} balls"
                if cur.get("target") is not None
                else f"{cur['team_name']} {cur['runs']}/{cur['wickets']} ({cur['overs']} ov) · CRR {cur['run_rate']}"
            )
        ),
    }

    return {
        "fixtures": [live_card] + SHOWCASE_FIXTURES,
        "points_table": TEAMS_DIRECTORY,
        "teams": TEAMS_DIRECTORY,
        "players": PLAYER_PROFILES,
        "live_batting_leaders": live_facts.get("top_batters_match", []),
        "live_bowling_leaders": live_facts.get("top_bowlers_match", []),
        "reports": MATCH_REPORTS,
    }
