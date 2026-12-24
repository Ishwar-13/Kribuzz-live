"""Pure cricket scoring math, prediction buckets, and verified MatchFacts builder."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

BUCKETS = ("0-5", "6-10", "11+")
BUCKET_INDEX = {b: i for i, b in enumerate(BUCKETS)}

TEAMS: dict[str, dict[str, Any]] = {
    "BLR": {
        "name": "Bengaluru Blasters",
        "short": "BLR",
        "city": "Bengaluru",
        "venue": "Chinnaswamy Ground, Bengaluru",
        "group": "A",
        "color": "#167a55",
        "soft_bg": "#ddf1e5",
        "text_color": "#167a55",
        "batters": [
            "Aarav Kulkarni", "Rohan Deshmukh", "Vihaan Nair", "Kabir Shetty",
            "Siddharth Rao", "Devansh Patil", "Arjun Menon", "Nikhil Joshi",
            "Pranav Gowda", "Karan Bhat", "Varun Iyer",
        ],
        "bowlers": ["Varun Iyer", "Karan Bhat", "Pranav Gowda", "Nikhil Joshi", "Arjun Menon"],
    },
    "MUM": {
        "name": "Mumbai Titans",
        "short": "MUM",
        "city": "Mumbai",
        "venue": "Wankhede Arena, Mumbai",
        "group": "A",
        "color": "#1d4ed8",
        "soft_bg": "#e0ecff",
        "text_color": "#1e40af",
        "batters": [
            "Ishan Verma", "Vivaan Sharma", "Aditya Sawant", "Raghav Kapoor",
            "Tanmay Kulkarni", "Yashwant More", "Harshvardhan Rane", "Shreyas Pawar",
            "Anirudh Mehta", "Tejas Naik", "Sahil Khan",
        ],
        "bowlers": ["Sahil Khan", "Tejas Naik", "Anirudh Mehta", "Shreyas Pawar", "Harshvardhan Rane"],
    },
    "CHN": {
        "name": "Chennai Super Strikers",
        "short": "CHN",
        "city": "Chennai",
        "venue": "Chepauk Stadium, Chennai",
        "group": "B",
        "color": "#b45309",
        "soft_bg": "#fef3c7",
        "text_color": "#92400e",
        "batters": [
            "Karthik Subramanian", "Surya Venkatesh", "Ashwin Narayanan", "Praveen Sundar",
            "Deepak Krishnan", "Naveen Rajagopal", "Suresh Natarajan", "Harishankar Iyer",
            "Ganesh Pillai", "Vignesh Raman", "Kishore Balan",
        ],
        "bowlers": ["Kishore Balan", "Vignesh Raman", "Ganesh Pillai", "Harishankar Iyer", "Suresh Natarajan"],
    },
    "KOL": {
        "name": "Kolkata Royal Riders",
        "short": "KOL",
        "city": "Kolkata",
        "venue": "Eden Park, Kolkata",
        "group": "A",
        "color": "#6d28d9",
        "soft_bg": "#ede9fe",
        "text_color": "#5b21b6",
        "batters": [
            "Rituraj Banerjee", "Sourav Ghosh", "Ankit Mukherjee", "Subham Chatterjee",
            "Ritwik Sen", "Partha Dasgupta", "Abhishek Roy", "Koushik Bose",
            "Tuhin Chakraborty", "Arindam Dutta", "Sayan Mondal",
        ],
        "bowlers": ["Sayan Mondal", "Arindam Dutta", "Tuhin Chakraborty", "Koushik Bose", "Abhishek Roy"],
    },
    "HYD": {
        "name": "Hyderabad Chargers",
        "short": "HYD",
        "city": "Hyderabad",
        "venue": "Uppal Ground, Hyderabad",
        "group": "B",
        "color": "#c2410c",
        "soft_bg": "#ffedd5",
        "text_color": "#9a3412",
        "batters": [
            "Sai Teja Reddy", "Abhinav Varma", "Nikhilesh Rao", "Sandeep Naidu",
            "Karthikeya Goud", "Rahul Prasad", "Tarun Konda", "Srinivas Raju",
            "Murali Krishna", "Pavan Chary", "Harsha Vardhan",
        ],
        "bowlers": ["Harsha Vardhan", "Pavan Chary", "Murali Krishna", "Srinivas Raju", "Tarun Konda"],
    },
    "DEL": {
        "name": "Delhi Capital Hawks",
        "short": "DEL",
        "city": "New Delhi",
        "venue": "Kotla Stadium, New Delhi",
        "group": "B",
        "color": "#0369a1",
        "soft_bg": "#e0f2fe",
        "text_color": "#075985",
        "batters": [
            "Manav Khanna", "Rishabh Arora", "Kunal Malhotra", "Akshay Sethi",
            "Gaurav Tyagi", "Nitin Bhardwaj", "Yash Tomar", "Himanshu Rawat",
            "Piyush Garg", "Mayank Chawla", "Sumit Sehgal",
        ],
        "bowlers": ["Sumit Sehgal", "Mayank Chawla", "Piyush Garg", "Himanshu Rawat", "Yash Tomar"],
    },
    "JAI": {
        "name": "Jaipur Royal Warriors",
        "short": "JAI",
        "city": "Jaipur",
        "venue": "Sawai Mansingh Stadium, Jaipur",
        "group": "A",
        "color": "#be185d",
        "soft_bg": "#fce7f3",
        "text_color": "#9d174d",
        "batters": [
            "Devraj Rathore", "Yuvraj Shekhawat", "Prateek Jain", "Suryansh Mathur",
            "Abhimanyu Chauhan", "Lakhan Solanki", "Rajeev Agarwal", "Omkar Sharma",
            "Vikramaditya Singh", "Dheeraj Meena", "Ashok Bishnoi",
        ],
        "bowlers": ["Ashok Bishnoi", "Dheeraj Meena", "Vikramaditya Singh", "Omkar Sharma", "Rajeev Agarwal"],
    },
    "AHM": {
        "name": "Ahmedabad Titans",
        "short": "AHM",
        "city": "Ahmedabad",
        "venue": "Motera Cricket Arena, Ahmedabad",
        "group": "B",
        "color": "#0f766e",
        "soft_bg": "#ccfbf1",
        "text_color": "#115e59",
        "batters": [
            "Hardik Solanki", "Parthiv Desai", "Chirag Patel", "Dhruv Mehta",
            "Kishan Jadeja", "Mihir Pandya", "Jayesh Trivedi", "Rohan Vaghela",
            "Meet Shah", "Aarush Gohil", "Krutik Parmar",
        ],
        "bowlers": ["Krutik Parmar", "Aarush Gohil", "Meet Shah", "Rohan Vaghela", "Jayesh Trivedi"],
    },
    "LKN": {
        "name": "Lucknow Super Nawabs",
        "short": "LKN",
        "city": "Lucknow",
        "venue": "Ekana Stadium, Lucknow",
        "group": "A",
        "color": "#047857",
        "soft_bg": "#d1fae5",
        "text_color": "#065f46",
        "batters": [
            "Ayush Srivastava", "Aamir Siddiqui", "Priyank Tiwari", "Shashank Dubey",
            "Vivek Shukla", "Raghvendra Pandey", "Aman Mishra", "Zeeshan Ali",
            "Mohit Saxena", "Saurabh Tripathi", "Imran Qureshi",
        ],
        "bowlers": ["Imran Qureshi", "Saurabh Tripathi", "Mohit Saxena", "Zeeshan Ali", "Aman Mishra"],
    },
    "CHD": {
        "name": "Chandigarh Kings",
        "short": "CHD",
        "city": "Chandigarh",
        "venue": "Mohali Ground, Chandigarh",
        "group": "B",
        "color": "#b91c1c",
        "soft_bg": "#fee2e2",
        "text_color": "#991b1b",
        "batters": [
            "Harpreet Gill", "Simranjeet Sandhu", "Gurpreet Dhillon", "Arshdeep Brar",
            "Jaskaran Bajwa", "Prabhsimran Bedi", "Randeep Grewal", "Anmol Sidhu",
            "Tejinder Mann", "Sukhwinder Sohi", "Navdeep Randhawa",
        ],
        "bowlers": ["Navdeep Randhawa", "Sukhwinder Sohi", "Tejinder Mann", "Anmol Sidhu", "Randeep Grewal"],
    },
}

# Rotating 10-team league fixtures so the always-live `demo` match involves ALL 10 franchises
LEAGUE_ROTATION: list[tuple[str, str]] = [
    ("BLR", "MUM"),
    ("CHN", "KOL"),
    ("HYD", "JAI"),
    ("AHM", "LKN"),
    ("DEL", "CHD"),
    ("MUM", "CHN"),
    ("KOL", "BLR"),
    ("JAI", "AHM"),
    ("LKN", "DEL"),
    ("CHD", "HYD"),
    ("BLR", "CHN"),
    ("MUM", "HYD"),
]


def get_next_fixture_pair(cycle: int) -> tuple[str, str]:
    """Return deterministic rotating (team_a, team_b) across all 10 teams for cycle >= 1."""
    idx = (max(1, cycle) - 1) % len(LEAGUE_ROTATION)
    return LEAGUE_ROTATION[idx]


def is_legal_ball(extra_type: str | None) -> bool:
    """Wides and no-balls do not count toward the 6 legal deliveries in an over."""
    return (extra_type or "none") not in ("wide", "no-ball")


def format_overs(legal_balls: int) -> str:
    """Convert legal delivery count to cricket overs string (e.g., 14 -> '2.2')."""
    if legal_balls < 0:
        raise ValueError("legal_balls must be non-negative")
    return f"{legal_balls // 6}.{legal_balls % 6}"


def calc_run_rate(runs: int, legal_balls: int) -> float:
    """Runs per over to 2 decimal places."""
    if legal_balls <= 0:
        return 0.0
    return round((runs * 6) / legal_balls, 2)


def calc_required_rate(target: int, runs: int, legal_balls: int, max_overs: int) -> float | None:
    """Required run rate during a chase; None if not chasing or innings over."""
    runs_needed = target - runs
    balls_left = max_overs * 6 - legal_balls
    if runs_needed <= 0:
        return 0.0
    if balls_left <= 0:
        return None
    return round((runs_needed * 6) / balls_left, 2)


def bucket_for_runs(runs: int) -> str:
    """Map actual runs conceded in an over to its prediction bucket."""
    if runs <= 5:
        return "0-5"
    if runs <= 10:
        return "6-10"
    return "11+"


def score_prediction(predicted: str, actual: str) -> tuple[int, str]:
    """Score a prediction: 10 for exact bucket, 3 for adjacent bucket, 0 otherwise."""
    if predicted not in BUCKET_INDEX or actual not in BUCKET_INDEX:
        raise ValueError(f"Invalid bucket: {predicted!r} / {actual!r}")
    diff = abs(BUCKET_INDEX[predicted] - BUCKET_INDEX[actual])
    if diff == 0:
        return 10, "exact"
    if diff == 1:
        return 3, "close"
    return 0, "miss"


def build_innings_scorecard(
    balls: list[dict[str, Any]],
    batting_team: str,
    bowling_team: str,
    max_overs: int,
    target: int | None = None,
) -> dict[str, Any]:
    """Derive exact scoreboard, batting card, bowling card, FOW, and overs summary."""
    runs = 0
    wickets = 0
    legal_balls = 0
    extras_total = 0
    extras_breakdown = {"wide": 0, "no-ball": 0, "bye": 0, "leg-bye": 0}

    batters: dict[str, dict[str, Any]] = {}
    bowlers: dict[str, dict[str, Any]] = {}
    fow: list[dict[str, Any]] = []
    over_runs: dict[int, int] = {}
    over_legal: dict[int, int] = {}
    over_events: dict[int, list[str]] = {}
    last_over_balls: list[dict[str, Any]] = []
    fours = 0
    sixes = 0
    dots = 0

    def ensure_batter(name: str) -> dict[str, Any]:
        if name not in batters:
            batters[name] = {
                "name": name,
                "runs": 0,
                "balls": 0,
                "fours": 0,
                "sixes": 0,
                "strike_rate": 0.0,
                "out": False,
                "dismissal": "not out",
            }
        return batters[name]

    def ensure_bowler(name: str) -> dict[str, Any]:
        if name not in bowlers:
            bowlers[name] = {
                "name": name,
                "legal_balls": 0,
                "overs": "0.0",
                "runs": 0,
                "wickets": 0,
                "wides": 0,
                "no_balls": 0,
                "economy": 0.0,
            }
        return bowlers[name]

    for b in balls:
        bat_runs = int(b.get("batter_runs", 0))
        extra_runs = int(b.get("extra_runs", 0))
        extra_type = b.get("extra_type") or "none"
        total_runs = int(b.get("total_runs", bat_runs + extra_runs))
        is_wkt = bool(b.get("is_wicket", False))
        wkt_type = b.get("wicket_type")
        over_num = int(b.get("over", 1))
        batter_name = b.get("batter", "Batter")
        bowler_name = b.get("bowler", "Bowler")

        runs += total_runs
        over_runs[over_num] = over_runs.get(over_num, 0) + total_runs

        bat = ensure_batter(batter_name)
        bowl = ensure_bowler(bowler_name)

        legal = is_legal_ball(extra_type)
        if legal:
            legal_balls += 1
            over_legal[over_num] = over_legal.get(over_num, 0) + 1
            bat["balls"] += 1
            bowl["legal_balls"] += 1
        else:
            if extra_type == "wide":
                bowl["wides"] += 1
            elif extra_type == "no-ball":
                bowl["no_balls"] += 1

        if extra_type in extras_breakdown:
            extras_breakdown[extra_type] += extra_runs
            extras_total += extra_runs

        # Batter runs credited except byes/leg-byes/wides
        if extra_type in ("none", "no-ball"):
            bat["runs"] += bat_runs
            if bat_runs == 4:
                bat["fours"] += 1
                fours += 1
            elif bat_runs == 6:
                bat["sixes"] += 1
                sixes += 1

        if total_runs == 0 and legal and not is_wkt:
            dots += 1

        # Bowler concedes everything except byes/leg-byes
        if extra_type in ("none", "wide", "no-ball"):
            bowl["runs"] += total_runs

        if is_wkt:
            wickets += 1
            bat["out"] = True
            bat["dismissal"] = wkt_type or "out"
            if wkt_type != "run out":
                bowl["wickets"] += 1
            fow.append(
                {
                    "wicket": wickets,
                    "score": runs,
                    "overs": format_overs(legal_balls),
                    "batter": batter_name,
                    "dismissal": wkt_type or "out",
                    "bowler": bowler_name,
                }
            )

        # Compact token for over-ball strip (e.g., '4', 'W', '1wd', '0')
        if is_wkt:
            token = "W"
        elif extra_type == "wide":
            token = f"{total_runs}wd" if total_runs > 1 else "Wd"
        elif extra_type == "no-ball":
            token = f"{total_runs}nb" if total_runs > 1 else "Nb"
        elif extra_type == "bye":
            token = f"{extra_runs}b"
        elif extra_type == "leg-bye":
            token = f"{extra_runs}lb"
        else:
            token = str(bat_runs)
        over_events.setdefault(over_num, []).append(token)
        last_over_balls.append({"token": token, "seq": b.get("seq"), "over": over_num, "ball_label": b.get("ball_label")})

    for bat in batters.values():
        bat["strike_rate"] = round((bat["runs"] * 100) / bat["balls"], 2) if bat["balls"] else 0.0

    for bowl in bowlers.values():
        bowl["overs"] = format_overs(bowl["legal_balls"])
        bowl["economy"] = calc_run_rate(bowl["runs"], bowl["legal_balls"])

    batter_list = sorted(batters.values(), key=lambda x: (-x["runs"], x["balls"], x["name"]))
    bowler_list = sorted(bowlers.values(), key=lambda x: (-x["wickets"], x["economy"], -x["legal_balls"]))

    overs_breakdown = [
        {
            "over": ov,
            "runs": over_runs.get(ov, 0),
            "legal_balls": over_legal.get(ov, 0),
            "bucket": bucket_for_runs(over_runs.get(ov, 0)),
            "complete": over_legal.get(ov, 0) >= 6,
            "events": over_events.get(ov, []),
        }
        for ov in sorted(over_runs.keys())
    ]

    completed = wickets >= 10 or legal_balls >= max_overs * 6 or (target is not None and runs >= target)
    current_over = (legal_balls // 6) + 1
    if completed and legal_balls >= max_overs * 6:
        current_over = max_overs

    # Next over open for predictions (must not have started yet)
    next_predictable_over: int | None = None
    if not completed:
        if legal_balls == 0:
            next_predictable_over = 1
        else:
            # Over (legal_balls // 6) + 1 is currently in progress (unless between overs)
            next_ov = (legal_balls // 6) + 2 if (legal_balls % 6) > 0 else (legal_balls // 6) + 1
            if next_ov <= max_overs:
                next_predictable_over = next_ov

    # Track active crease duo & current bowler from latest ball in innings
    current_batter_name = balls[-1].get("batter") if balls else None
    current_bowler_name = balls[-1].get("bowler") if balls else None
    not_out_batters = [b for b in batters.values() if not b["out"]]
    striker_card = batters.get(current_batter_name) if current_batter_name and not batters.get(current_batter_name, {}).get("out") else (not_out_batters[0] if not_out_batters else None)
    non_striker_card = next((b for b in not_out_batters if striker_card and b["name"] != striker_card["name"]), None)
    current_bowler_card = bowlers.get(current_bowler_name) if current_bowler_name else (bowler_list[0] if bowler_list else None)

    return {
        "batting_team": batting_team,
        "batting_team_name": TEAMS.get(batting_team, {}).get("name", batting_team),
        "bowling_team": bowling_team,
        "bowling_team_name": TEAMS.get(bowling_team, {}).get("name", bowling_team),
        "runs": runs,
        "wickets": wickets,
        "legal_balls": legal_balls,
        "overs": format_overs(legal_balls),
        "max_overs": max_overs,
        "run_rate": calc_run_rate(runs, legal_balls),
        "target": target,
        "required_rate": calc_required_rate(target, runs, legal_balls, max_overs) if target is not None else None,
        "runs_needed": max(0, target - runs) if target is not None else None,
        "balls_remaining": max(0, max_overs * 6 - legal_balls),
        "extras": extras_total,
        "extras_breakdown": extras_breakdown,
        "fours": fours,
        "sixes": sixes,
        "dots": dots,
        "completed": completed,
        "current_over": current_over,
        "next_predictable_over": next_predictable_over,
        "batters": batter_list,
        "bowlers": bowler_list,
        "striker": striker_card,
        "non_striker": non_striker_card,
        "current_bowler": current_bowler_card,
        "top_scorer": batter_list[0] if batter_list else None,
        "best_bowler": bowler_list[0] if bowler_list else None,
        "fall_of_wickets": fow,
        "overs_breakdown": overs_breakdown,
        "recent_balls": last_over_balls[-12:],
        "powerplay_runs": sum(o["runs"] for o in overs_breakdown if o["over"] <= 2),
    }


def build_match_facts(
    match: dict[str, Any],
    all_cycle_balls: list[dict[str, Any]],
    leaderboard: list[dict[str, Any]],
) -> dict[str, Any]:
    """Build complete, verified JSON facts snapshot used strictly to ground AI answers."""
    team_a = match["team_a"]
    team_b = match["team_b"]
    max_overs = int(match["max_overs"])

    inn1_balls = [b for b in all_cycle_balls if int(b["innings"]) == 1]
    inn2_balls = [b for b in all_cycle_balls if int(b["innings"]) == 2]

    inn1 = build_innings_scorecard(inn1_balls, team_a, team_b, max_overs)
    target = inn1["runs"] + 1 if inn1["completed"] else None
    inn2 = build_innings_scorecard(inn2_balls, team_b, team_a, max_overs, target=target) if inn2_balls or inn1["completed"] else None

    current_innings_num = 2 if (inn2 is not None and (inn2_balls or inn1["completed"])) else 1
    current_innings = inn2 if current_innings_num == 2 and inn2 is not None else inn1

    # Aggregate across both innings for match-wide top scorer / best bowler
    agg_batters: dict[str, dict[str, Any]] = {}
    agg_bowlers: dict[str, dict[str, Any]] = {}
    for card in [inn1] + ([inn2] if inn2 else []):
        for b in card["batters"]:
            key = f"{b['name']} ({card['batting_team']})"
            agg_batters[key] = {**b, "team": card["batting_team"]}
        for bw in card["bowlers"]:
            key = f"{bw['name']} ({card['bowling_team']})"
            agg_bowlers[key] = {**bw, "team": card["bowling_team"]}

    top_batters = sorted(agg_batters.values(), key=lambda x: (-x["runs"], x["balls"]))[:5]
    top_bowlers = sorted(agg_bowlers.values(), key=lambda x: (-x["wickets"], x["economy"]))[:5]

    result_text = None
    if inn2 and inn2["completed"]:
        if inn2["runs"] >= (target or 0):
            wkts_left = 10 - inn2["wickets"]
            result_text = f"{inn2['batting_team_name']} won by {wkts_left} wickets"
        elif inn2["runs"] == inn1["runs"]:
            result_text = "Match tied"
        else:
            margin = inn1["runs"] - inn2["runs"]
            result_text = f"{inn1['batting_team_name']} won by {margin} runs"

    last_6 = [
        {
            "seq": b["seq"],
            "innings": b["innings"],
            "ball_label": b["ball_label"],
            "batter": b["batter"],
            "bowler": b["bowler"],
            "total_runs": b["total_runs"],
            "extra_type": b["extra_type"],
            "is_wicket": bool(b["is_wicket"]),
            "wicket_type": b["wicket_type"],
        }
        for b in all_cycle_balls[-6:]
    ]

    return {
        "match_id": match["id"],
        "title": match["title"],
        "cycle": match["current_cycle"],
        "status": "completed" if result_text else match["status"],
        "result": result_text,
        "team_a": team_a,
        "team_a_name": TEAMS.get(team_a, {}).get("name", team_a),
        "team_a_color": TEAMS.get(team_a, {}).get("color", "#167a55"),
        "team_a_soft_bg": TEAMS.get(team_a, {}).get("soft_bg", "#ddf1e5"),
        "team_a_text_color": TEAMS.get(team_a, {}).get("text_color", "#167a55"),
        "team_b": team_b,
        "team_b_name": TEAMS.get(team_b, {}).get("name", team_b),
        "team_b_color": TEAMS.get(team_b, {}).get("color", "#1d4ed8"),
        "team_b_soft_bg": TEAMS.get(team_b, {}).get("soft_bg", "#e0ecff"),
        "team_b_text_color": TEAMS.get(team_b, {}).get("text_color", "#1e40af"),
        "venue": TEAMS.get(team_a, {}).get("venue", "Chinnaswamy Ground, Bengaluru"),
        "max_overs": max_overs,
        "total_balls_recorded": len(all_cycle_balls),
        "current_innings": current_innings_num,
        "current_score": {
            "team": current_innings["batting_team"],
            "team_name": current_innings["batting_team_name"],
            "runs": current_innings["runs"],
            "wickets": current_innings["wickets"],
            "overs": current_innings["overs"],
            "run_rate": current_innings["run_rate"],
            "target": current_innings["target"],
            "required_rate": current_innings["required_rate"],
            "runs_needed": current_innings["runs_needed"],
            "balls_remaining": current_innings["balls_remaining"],
        },
        "innings_1": inn1,
        "innings_2": inn2,
        "top_batters_match": top_batters,
        "top_bowlers_match": top_bowlers,
        "last_6_balls": last_6,
        "prediction_leaderboard_top5": leaderboard[:5],
    }
