/* =========================================================================
   Krikbuzz Live v11 — Emerald & Ivory Match Centre Client
   Follows Cricket Central UI/UX Design Specification v1.0
   Realtime WS Replay · Grounded AI · Atomic Predictions · Optimistic Chat
   ========================================================================= */

const MATCH_ID = "demo";
const SNAPSHOT_KEY = "krikbuzz_scorecard_snapshot_v1";
const TOKEN_KEY = "krikbuzz_token";
const USER_KEY = "krikbuzz_user";

const SQUADS = {
  BLR: {
    name: "Bengaluru Blasters",
    players: [
      ["Aarav Kulkarni", "Opening Batter"],
      ["Rohan Deshmukh", "Opening Batter"],
      ["Vihaan Nair", "Top-Order Batter"],
      ["Kabir Shetty", "Wicket-Keeper"],
      ["Siddharth Rao", "Middle-Order"],
      ["Devansh Patil", "All-Rounder"],
      ["Arjun Menon", "All-Rounder"],
      ["Nikhil Joshi", "Spin Bowler"],
      ["Pranav Gowda", "Fast Bowler"],
      ["Karan Bhat", "Fast Bowler"],
      ["Varun Iyer", "Fast Bowler"],
    ],
  },
  MUM: {
    name: "Mumbai Titans",
    players: [
      ["Ishan Verma", "Opening Batter"],
      ["Vivaan Sharma", "Opening Batter"],
      ["Aditya Sawant", "Top-Order Batter"],
      ["Raghav Kapoor", "Wicket-Keeper"],
      ["Tanmay Kulkarni", "Middle-Order"],
      ["Yashwant More", "All-Rounder"],
      ["Harshvardhan Rane", "All-Rounder"],
      ["Shreyas Pawar", "Spin Bowler"],
      ["Anirudh Mehta", "Fast Bowler"],
      ["Tejas Naik", "Fast Bowler"],
      ["Sahil Khan", "Fast Bowler"],
    ],
  },
};

const state = {
  token: localStorage.getItem(TOKEN_KEY) || "",
  user: safeJsonParse(localStorage.getItem(USER_KEY)),
  ws: null,
  lastSeq: 0,
  seenSeqs: new Set(),
  balls: [],
  chat: [],
  leaderboard: [],
  matches: [],
  scorecard: null,
  summaries: [],
  selectedInnings: 1,
  selectedBucket: null,
  myPredictions: [],
  reconnectAttempt: 0,
  reconnectTimer: null,
  authMode: "login",
  simRunning: true,
  alertsEnabled: false,
  lastScoreKey: "",
  momentTimer: null,
  platform: null,
  fixtureFilter: "all",
  fixtureSearch: "",
  playerTeam: "ALL",
  playerSearch: "",
};

const $ = (id) => document.getElementById(id);

function safeJsonParse(raw) {
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function toast(text, kind = "info", duration = 4200) {
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.textContent = text;
  $("toast-container").appendChild(el);
  setTimeout(() => el.remove(), duration);
}

function showInline(el, text, kind = "error") {
  el.textContent = text;
  el.className = `inline-msg ${kind}`;
  el.hidden = false;
}

function hideInline(el) {
  el.hidden = true;
  el.textContent = "";
}

function setConnStatus(mode, label) {
  $("conn-pill").className = `conn-pill ${mode}`;
  $("conn-label").textContent = label;
}

async function apiFetch(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  if (state.token) headers["Authorization"] = `Bearer ${state.token}`;
  const resp = await fetch(path, { ...options, headers });
  let data = null;
  try { data = await resp.json(); } catch { data = null; }
  if (!resp.ok) {
    const err = new Error(data?.detail || `Request failed (${resp.status})`);
    err.status = resp.status;
    err.data = data;
    throw err;
  }
  return data;
}

function speakText(text) {
  if (!("speechSynthesis" in window) || !text) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-IN";
    u.rate = 1.02;
    window.speechSynthesis.speak(u);
  } catch { /* ignore */ }
}

function showMomentBanner(kind, text, duration = 700) {
  const banner = $("moment-banner");
  banner.className = `moment-banner ${kind}`;
  banner.textContent = text;
  banner.hidden = false;
  clearTimeout(state.momentTimer);
  state.momentTimer = setTimeout(() => { banner.hidden = true; }, duration + 900);
}

function ballBadgeInfo(b) {
  if (b.is_wicket) return { token: "W", cls: "b-W" };
  if (b.extra_type === "wide") return { token: b.total_runs > 1 ? `${b.total_runs}wd` : "Wd", cls: "b-extra" };
  if (b.extra_type === "no-ball") return { token: b.total_runs > 1 ? `${b.total_runs}nb` : "Nb", cls: "b-extra" };
  if (b.extra_type === "bye") return { token: `${b.extra_runs}b`, cls: "b-extra" };
  if (b.extra_type === "leg-bye") return { token: `${b.extra_runs}lb`, cls: "b-extra" };
  const r = Number(b.batter_runs || 0);
  if (r === 6) return { token: "6", cls: "b-6" };
  if (r === 4) return { token: "4", cls: "b-4" };
  return { token: String(r), cls: r === 0 ? "b-0" : "" };
}

function computeWinProbability(sc) {
  if (!sc) return { blr: 50, mum: 50 };
  if (sc.result) {
    if (sc.result.includes("Bengaluru")) return { blr: 100, mum: 0 };
    if (sc.result.includes("Mumbai")) return { blr: 0, mum: 100 };
    return { blr: 50, mum: 50 };
  }
  const cur = sc.current_score;
  if (sc.current_innings === 1) {
    const oversDone = Math.max(0.16, parseFloat(cur.overs) || 0.16);
    const rateDelta = (cur.run_rate - 9.0) * Math.min(1, oversDone / 2);
    const wktPenalty = cur.wickets * 5.2;
    const blr = Math.max(18, Math.min(84, Math.round(50 + rateDelta * 4.2 - wktPenalty)));
    return { blr, mum: 100 - blr };
  }
  if (cur.target != null) {
    const rrr = cur.required_rate ?? 0;
    const wktsInHand = 10 - cur.wickets;
    let mum = 50 + (cur.run_rate - rrr) * 5.5 + (wktsInHand - 5) * 3.8;
    if ((cur.runs_needed ?? 1) <= 0) mum = 99;
    else if ((cur.balls_remaining ?? 1) <= 0) mum = 1;
    mum = Math.max(4, Math.min(96, Math.round(mum)));
    return { blr: 100 - mum, mum };
  }
  return { blr: 50, mum: 50 };
}

/* ---------------- Rendering ---------------- */
function renderAuthUI() {
  const signedIn = Boolean(state.user && state.token);
  $("auth-open-btn").hidden = signedIn;
  $("logout-btn").hidden = !signedIn;
  const chip = $("user-badge-chip");
  if (signedIn) {
    chip.hidden = false;
    chip.innerHTML = `${escapeHtml(state.user.name)} · <strong>${escapeHtml(state.user.role)}</strong>`;
    $("chat-input").placeholder = "Write a message to fans…";
  } else {
    chip.hidden = true;
    $("chat-input").placeholder = "Sign in to join fan chat…";
  }
  $("admin-bar").hidden = !(signedIn && state.user.role === "admin");
  updatePredSubmitState();
}

function renderPlayingXI() {
  $("xi-body").innerHTML = Object.entries(SQUADS)
    .map(
      ([code, squad]) => `
      <div>
        <div class="section-label">${escapeHtml(squad.name)} (${escapeHtml(code)})</div>
        <ul class="xi-list">
          ${squad.players.map(([name, role]) => `<li><strong>${escapeHtml(name)}</strong><span class="xi-role">${escapeHtml(role)}</span></li>`).join("")}
        </ul>
      </div>`
    )
    .join("");
}

function renderMatchStrip() {
  const strip = $("match-strip");
  const fixtures = state.platform?.fixtures || [];
  if (!fixtures.length) return;
  const order = { live: 0, upcoming: 1, past: 2 };
  const sorted = [...fixtures].sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9));
  const sc = state.scorecard;

  strip.innerHTML = sorted
    .map((f) => {
      const isLive = f.status === "live";
      const badgeCls = isLive ? "live" : f.status === "past" ? "final" : "upcoming";
      const metaLabel = isLive ? "LIVE" : f.status === "past" ? "FINAL" : f.date_label;
      let scoreA = f.score_a || "";
      let scoreB = f.score_b || "";
      let summary = f.summary;

      if (isLive && sc) {
        scoreA = sc.innings_1 ? `${sc.innings_1.runs}/${sc.innings_1.wickets} (${sc.innings_1.overs})` : "";
        scoreB = sc.innings_2 ? `${sc.innings_2.runs}/${sc.innings_2.wickets} (${sc.innings_2.overs})` : "—";
        summary = sc.result || (sc.current_score?.target != null
          ? `Need ${sc.current_score.runs_needed} in ${sc.current_score.balls_remaining}b`
          : `Inn ${sc.current_innings} · CRR ${Number(sc.current_score?.run_rate || 0).toFixed(2)}`);
      }

      return `
        <button type="button" class="gs-match-card ${isLive ? "active" : ""}" data-jump-fixture="${escapeHtml(f.status)}" title="${escapeHtml(summary)}">
          <div class="gs-mc-top">
            <span class="gs-mc-meta ${badgeCls}">${isLive ? '<span class="gs-live-dot" aria-hidden="true"></span>' : ""}${escapeHtml(metaLabel)}</span>
            <span class="gs-mc-format">${escapeHtml(f.format || "T20")}</span>
          </div>
          <div class="gs-mc-row">
            <span class="gs-mc-team"><span class="gs-mc-code ${f.team_a === "MUM" ? "mum" : ""}">${escapeHtml(f.team_a)}</span><span class="gs-mc-name">${escapeHtml(f.team_a_name)}</span></span>
            <span class="gs-mc-score tabular">${escapeHtml(scoreA || "—")}</span>
          </div>
          <div class="gs-mc-row">
            <span class="gs-mc-team"><span class="gs-mc-code ${f.team_b === "MUM" ? "mum" : ""}">${escapeHtml(f.team_b)}</span><span class="gs-mc-name">${escapeHtml(f.team_b_name)}</span></span>
            <span class="gs-mc-score tabular">${escapeHtml(scoreB || "—")}</span>
          </div>
          <div class="gs-mc-foot">${escapeHtml(summary)}</div>
        </button>`;
    })
    .join("");
  strip.querySelectorAll("[data-jump-fixture]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const st = btn.dataset.jumpFixture;
      if (st === "live") {
        setPlatformPage("centre");
      } else {
        state.fixtureFilter = st;
        document.querySelectorAll("[data-fixture-filter]").forEach((p) => p.classList.toggle("active", p.dataset.fixtureFilter === st));
        renderFixtures();
        setPlatformPage("fixtures");
      }
    });
  });
}

function setPlatformPage(page) {
  document.querySelectorAll("[data-page]").forEach((btn) => {
    const active = btn.dataset.page === page;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
  });
  ["centre", "fixtures", "table", "players", "teams"].forEach((id) => {
    const el = $(`page-${id}`);
    if (el) el.hidden = id !== page;
  });
  if (page === "fixtures") renderFixtures();
  else if (page === "table") renderPointsTable();
  else if (page === "players") renderPlayersAndStats();
  else if (page === "teams") renderTeamsAndReports();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function fixtureCardHtml(f) {
  const badgeText = f.status === "live" ? "Live" : f.status === "upcoming" ? "Upcoming" : "Final";
  const badgeCls = f.status === "live" ? "live" : "upcoming";
  const sc = state.scorecard;
  let scoreA = f.score_a || "—";
  let scoreB = f.score_b || "—";
  let summary = f.summary;
  if (f.status === "live" && sc) {
    scoreA = sc.innings_1 ? `${sc.innings_1.runs}/${sc.innings_1.wickets} (${sc.innings_1.overs})` : "—";
    scoreB = sc.innings_2 ? `${sc.innings_2.runs}/${sc.innings_2.wickets} (${sc.innings_2.overs})` : "Yet to bat";
    summary = sc.result || (sc.current_score?.target != null ? `Target ${sc.current_score.target} · Need ${sc.current_score.runs_needed} from ${sc.current_score.balls_remaining}b` : `Live · CRR ${Number(sc.current_score?.run_rate || 0).toFixed(2)}`);
  }
  return `
    <article class="fixture-card ${f.status === "live" ? "is-live" : ""}">
      <div class="fixture-meta">
        <span>${escapeHtml(f.series)} · ${escapeHtml(f.format)}</span>
        <span class="status-badge ${badgeCls}">${badgeText}</span>
      </div>
      <div>
        <div class="fixture-team-row">
          <span class="fixture-team-left"><span class="fixture-code">${escapeHtml(f.team_a)}</span><span>${escapeHtml(f.team_a_name)}</span></span>
          <span class="tabular">${escapeHtml(scoreA)}</span>
        </div>
        <div class="fixture-team-row" style="margin-top:8px;">
          <span class="fixture-team-left"><span class="fixture-code">${escapeHtml(f.team_b)}</span><span>${escapeHtml(f.team_b_name)}</span></span>
          <span class="tabular">${escapeHtml(scoreB)}</span>
        </div>
      </div>
      <div style="font-size:12px;color:var(--sage);">${escapeHtml(f.venue)} · ${escapeHtml(f.date_label)}</div>
      <div class="fixture-summary">
        <span>${f.status === "live" ? `<strong>${escapeHtml(summary)}</strong>` : escapeHtml(summary)}</span>
        ${f.status === "live" ? `<button type="button" class="btn-sm btn-primary" data-open-live="1">Open Centre</button>` : ""}
      </div>
    </article>`;
}

function renderFixtures() {
  const grid = $("fixtures-grid");
  const all = state.platform?.fixtures || [];
  const q = state.fixtureSearch.trim().toLowerCase();
  const filtered = all.filter((f) => {
    if (state.fixtureFilter !== "all" && f.status !== state.fixtureFilter) return false;
    if (!q) return true;
    return `${f.team_a} ${f.team_b} ${f.team_a_name} ${f.team_b_name} ${f.venue} ${f.series} ${f.format}`.toLowerCase().includes(q);
  });
  if (!filtered.length) {
    grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1;">No matches match your current filter.</div>';
    return;
  }
  if (state.fixtureFilter === "all" && !q) {
    const groups = [
      ["live", "Live Now"],
      ["upcoming", "Upcoming"],
      ["past", "Recent Results"],
    ];
    grid.innerHTML = groups
      .map(([st, label]) => {
        const items = filtered.filter((f) => f.status === st);
        if (!items.length) return "";
        return `<div class="gs-fixture-group-head">${label} <span class="chip">${items.length}</span></div>${items.map(fixtureCardHtml).join("")}`;
      })
      .join("");
  } else {
    grid.innerHTML = filtered.map(fixtureCardHtml).join("");
  }
  grid.querySelectorAll("[data-open-live]").forEach((btn) => btn.addEventListener("click", () => setPlatformPage("centre")));
}

function renderPointsTable() {
  const box = $("points-table-body");
  const rows = state.platform?.points_table || [];
  if (!rows.length) { box.innerHTML = '<div class="empty-state">Standings loading…</div>'; return; }
  box.innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th class="num">#</th>
          <th>Team</th>
          <th class="num">P</th>
          <th class="num">W</th>
          <th class="num">L</th>
          <th class="num">T</th>
          <th class="num">NRR</th>
          <th class="num">Pts</th>
          <th>Form</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map(
            (t, i) => `
          <tr>
            <td class="num">${i + 1}</td>
            <td>${t.qualified ? '<span class="q-dot" title="Qualification spot"></span>' : ""}<strong>${escapeHtml(t.name)}</strong> <span style="color:var(--sage);font-size:12px;">(${escapeHtml(t.code)})</span></td>
            <td class="num">${t.matches}</td>
            <td class="num">${t.won}</td>
            <td class="num">${t.lost}</td>
            <td class="num">${t.tied}</td>
            <td class="num">${escapeHtml(t.nrr)}</td>
            <td class="num"><strong>${t.points}</strong></td>
            <td><span class="form-pills">${(t.form || []).map((f) => `<span class="form-pill ${f}">${f}</span>`).join("")}</span></td>
          </tr>`
          )
          .join("")}
      </tbody>
    </table>`;
}

function renderPlayersAndStats() {
  const p = state.platform;
  if (!p) return;

  const liveBat = p.live_batting_leaders || [];
  $("live-bat-leaders").innerHTML = liveBat.length
    ? `<table class="data-table"><thead><tr><th>Batter</th><th class="num">R</th><th class="num">B</th><th class="num">4s</th><th class="num">6s</th><th class="num">SR</th></tr></thead><tbody>${liveBat
        .map((b) => `<tr><td><strong>${escapeHtml(b.name)}</strong> <span style="font-size:11px;color:var(--sage);">(${escapeHtml(b.team)})</span></td><td class="num"><strong>${b.runs}</strong></td><td class="num">${b.balls}</td><td class="num">${b.fours}</td><td class="num">${b.sixes}</td><td class="num">${Number(b.strike_rate).toFixed(1)}</td></tr>`)
        .join("")}</tbody></table>`
    : '<div class="empty-state">Waiting for live batting stats…</div>';

  const liveBowl = p.live_bowling_leaders || [];
  $("live-bowl-leaders").innerHTML = liveBowl.length
    ? `<table class="data-table"><thead><tr><th>Bowler</th><th class="num">O</th><th class="num">R</th><th class="num">W</th><th class="num">Econ</th></tr></thead><tbody>${liveBowl
        .map((b) => `<tr><td><strong>${escapeHtml(b.name)}</strong> <span style="font-size:11px;color:var(--sage);">(${escapeHtml(b.team)})</span></td><td class="num">${escapeHtml(b.overs)}</td><td class="num">${b.runs}</td><td class="num"><strong>${b.wickets}</strong></td><td class="num">${Number(b.economy).toFixed(2)}</td></tr>`)
        .join("")}</tbody></table>`
    : '<div class="empty-state">Waiting for live bowling stats…</div>';

  const q = state.playerSearch.trim().toLowerCase();
  const list = (p.players || []).filter((pl) => {
    if (state.playerTeam !== "ALL" && pl.team !== state.playerTeam) return false;
    if (!q) return true;
    return `${pl.name} ${pl.team} ${pl.role}`.toLowerCase().includes(q);
  });
  $("players-table-body").innerHTML = list.length
    ? `<table class="data-table"><thead><tr><th>Player</th><th>Team</th><th>Role</th><th class="num">Mat</th><th class="num">Runs</th><th class="num">Avg</th><th class="num">SR</th><th class="num">HS</th><th class="num">Wkts</th><th class="num">Econ</th></tr></thead><tbody>${list
        .map((pl) => `<tr><td><strong>${escapeHtml(pl.name)}</strong></td><td>${escapeHtml(pl.team)}</td><td style="color:var(--sage);">${escapeHtml(pl.role)}</td><td class="num">${pl.matches}</td><td class="num"><strong>${pl.runs}</strong></td><td class="num">${pl.avg}</td><td class="num">${pl.sr}</td><td class="num">${escapeHtml(pl.hs)}</td><td class="num"><strong>${pl.wickets}</strong></td><td class="num">${pl.econ || "—"}</td></tr>`)
        .join("")}</tbody></table>`
    : '<div class="empty-state">No players match your search.</div>';
}

function renderTeamsAndReports() {
  const p = state.platform;
  if (!p) return;
  $("teams-grid").innerHTML = (p.teams || [])
    .map(
      (t) => `
      <article class="team-profile-card">
        <div class="team-profile-head">
          <div class="team-crest ${t.code === "MUM" ? "mum" : ""}">${escapeHtml(t.code)}</div>
          <div>
            <div style="font-size:16px;font-weight:600;color:var(--forest);">${escapeHtml(t.name)}</div>
            <div style="font-size:12px;color:var(--sage);">${escapeHtml(t.venue)}, ${escapeHtml(t.city)}</div>
          </div>
        </div>
        <div class="team-profile-meta">
          <div>Captain<strong>${escapeHtml(t.captain)}</strong></div>
          <div>Coach<strong>${escapeHtml(t.coach)}</strong></div>
          <div>Record<strong class="tabular">${t.won}W · ${t.lost}L (${t.points} pts)</strong></div>
          <div>Titles<strong class="tabular">${t.titles}</strong></div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;color:var(--sage);">
          <span>Recent Form</span>
          <span class="form-pills">${(t.form || []).map((f) => `<span class="form-pill ${f}">${f}</span>`).join("")}</span>
        </div>
      </article>`
    )
    .join("");

  $("reports-grid").innerHTML = (p.reports || [])
    .map(
      (r) => `
      <article class="report-card">
        <span class="chip accent">${escapeHtml(r.tag)}</span>
        <h3>${escapeHtml(r.title)}</h3>
        <p>${escapeHtml(r.summary)}</p>
        <div style="font-size:12px;color:var(--sage);margin-top:10px;">${escapeHtml(r.date)}</div>
      </article>`
    )
    .join("");
}

function renderScoreboard(sc) {
  if (!sc) return;
  $("match-title").textContent = sc.title || "Bengaluru Blasters vs Mumbai Titans";
  const cur = sc.current_score;
  const inn1 = sc.innings_1;
  const inn2 = sc.innings_2;
  const isInn2 = sc.current_innings === 2 && Boolean(inn2);

  // Symmetrical Google Sports dual-team header
  const blrScoreEl = $("duel-blr-score");
  const blrOversEl = $("duel-blr-overs");
  const mumScoreEl = $("duel-mum-score");
  const mumOversEl = $("duel-mum-overs");

  const blrTxt = inn1 ? `${inn1.runs}/${inn1.wickets}` : "0/0";
  const blrOvTxt = inn1 ? `(${inn1.overs} ov)` : "(0.0 ov)";
  const mumTxt = inn2 ? `${inn2.runs}/${inn2.wickets}` : "Yet to bat";
  const mumOvTxt = inn2 ? `(${inn2.overs} ov)` : "";

  blrScoreEl.textContent = blrTxt;
  blrOversEl.textContent = blrOvTxt;
  blrScoreEl.classList.toggle("muted", Boolean(isInn2 && !sc.result));
  mumScoreEl.textContent = mumTxt;
  mumOversEl.innerHTML = mumOvTxt ? escapeHtml(mumOvTxt) : "&nbsp;";
  mumScoreEl.classList.toggle("muted", !inn2);

  $("duel-blr-card").classList.toggle("is-batting", !isInn2 && !sc.result);
  $("duel-mum-card").classList.toggle("is-batting", isInn2 && !sc.result);
  $("duel-blr-flag").textContent = sc.result ? "1st Inn" : (!isInn2 ? "Batting" : "Bowling");
  $("duel-mum-flag").textContent = sc.result ? "2nd Inn" : (isInn2 ? "Batting" : "Bowling");

  const nextKey = `${cur.team}:${cur.runs}/${cur.wickets}`;
  if (state.lastScoreKey && state.lastScoreKey !== nextKey) {
    const activeEl = cur.team === "MUM" ? mumScoreEl : blrScoreEl;
    activeEl.classList.remove("score-updated");
    void activeEl.offsetWidth;
    activeEl.classList.add("score-updated");
  }
  state.lastScoreKey = nextKey;

  $("score-rr").textContent = Number(cur.run_rate).toFixed(2);
  $("score-inn").textContent = sc.current_innings;
  $("seq-badge").textContent = `seq #${state.lastSeq}`;

  const statusBadge = $("match-status-badge");
  if (sc.result) {
    statusBadge.textContent = "Final";
    statusBadge.className = "status-badge upcoming";
  } else {
    statusBadge.textContent = "Live";
    statusBadge.className = "status-badge live";
  }

  const rrrBox = $("rrr-box");
  const chaseBar = $("chase-bar");
  if (sc.result) {
    rrrBox.hidden = true;
    chaseBar.hidden = false;
    chaseBar.textContent = sc.result;
  } else if (cur.target != null) {
    rrrBox.hidden = false;
    $("score-rrr").textContent = cur.required_rate != null ? Number(cur.required_rate).toFixed(2) : "—";
    chaseBar.hidden = false;
    chaseBar.textContent = `Target ${cur.target} · Need ${cur.runs_needed} from ${cur.balls_remaining}b`;
  } else {
    rrrBox.hidden = true;
    chaseBar.hidden = false;
    chaseBar.textContent = `${cur.team_name || "Bengaluru Blasters"} batting first`;
  }

  const wp = computeWinProbability(sc);
  $("wp-blr-pct").textContent = `${wp.blr}%`;
  $("wp-mum-pct").textContent = `${wp.mum}%`;
  $("wp-blr-bar").style.width = `${wp.blr}%`;
  $("wp-mum-bar").style.width = `${wp.mum}%`;

  // Google Sports compact 2-part active crease mini-table
  const activeInn = isInn2 ? inn2 : inn1;
  const creaseBar = $("crease-bar");
  const batters = [activeInn?.striker && { ...activeInn.striker, onStrike: true }, activeInn?.non_striker && { ...activeInn.non_striker, onStrike: false }].filter(Boolean);
  const bowler = activeInn?.current_bowler;
  if (!batters.length && !bowler) {
    creaseBar.hidden = true;
  } else {
    creaseBar.hidden = false;
    creaseBar.innerHTML = `
      <div class="gs-crease-table-wrap">
        <table class="gs-crease-table">
          <thead>
            <tr><th>Batter</th><th class="num">R</th><th class="num">B</th><th class="num">4s</th><th class="num">6s</th><th class="num">SR</th></tr>
          </thead>
          <tbody>
            ${batters.map((b) => `<tr class="${b.onStrike ? "on-strike" : ""}"><td><strong>${escapeHtml(b.name)}${b.onStrike ? "*" : ""}</strong></td><td class="num"><strong>${b.runs}</strong></td><td class="num">${b.balls}</td><td class="num">${b.fours ?? 0}</td><td class="num">${b.sixes ?? 0}</td><td class="num">${Number(b.strike_rate).toFixed(1)}</td></tr>`).join("") || '<tr><td colspan="6" style="color:var(--sage);">Waiting for batters…</td></tr>'}
          </tbody>
        </table>
      </div>
      <div class="gs-crease-table-wrap">
        <table class="gs-crease-table">
          <thead>
            <tr><th>Bowler</th><th class="num">O</th><th class="num">R</th><th class="num">W</th><th class="num">Econ</th></tr>
          </thead>
          <tbody>
            ${bowler ? `<tr><td><strong>${escapeHtml(bowler.name)}</strong></td><td class="num">${escapeHtml(bowler.overs)}</td><td class="num">${bowler.runs}</td><td class="num"><strong>${bowler.wickets}</strong></td><td class="num">${Number(bowler.economy).toFixed(2)}</td></tr>` : '<tr><td colspan="5" style="color:var(--sage);">Waiting for bowler…</td></tr>'}
          </tbody>
        </table>
      </div>`;
  }

  // Keep Google Sports match carousel synced with live DB score
  renderMatchStrip();

  const recent = activeInn?.recent_balls || [];
  const strip = $("recent-balls");
  if (!recent.length) {
    strip.innerHTML = '<span class="empty-state" style="padding:0;">Waiting for the first delivery…</span>';
  } else {
    strip.innerHTML = recent
      .map((r) => {
        let cls = "";
        if (r.token === "W") cls = "b-W";
        else if (r.token === "6") cls = "b-6";
        else if (r.token === "4") cls = "b-4";
        else if (r.token === "0") cls = "b-0";
        else if (/[a-z]/i.test(r.token)) cls = "b-extra";
        return `<span class="ball-pill tabular ${cls}" title="Over ${escapeHtml(r.ball_label)}">${escapeHtml(r.token)}</span>`;
      })
      .join("");
  }

  $("over-pills-strip").innerHTML = (activeInn?.overs_breakdown || [])
    .map((o) => `<span class="over-chip tabular ${o.bucket === "11+" ? "hot" : ""}">Over ${o.over}: ${o.runs} runs</span>`)
    .join("");

  const hasInn2 = Boolean(sc.innings_2);
  $("sc-inn2-btn").disabled = !hasInn2;
  if (state.selectedInnings === 2 && !hasInn2) state.selectedInnings = 1;

  renderScorecardTable();
  renderGraphs(sc);
  updatePredictionTarget(activeInn, sc.current_innings);
}

function renderScorecardTable() {
  const sc = state.scorecard;
  if (!sc) return;
  $("sc-inn1-btn").className = state.selectedInnings === 1 ? "btn-sm btn-soft" : "btn-sm";
  $("sc-inn2-btn").className = state.selectedInnings === 2 ? "btn-sm btn-soft" : "btn-sm";
  const inn = state.selectedInnings === 2 && sc.innings_2 ? sc.innings_2 : sc.innings_1;
  if (!inn || (!inn.batters.length && !inn.bowlers.length)) {
    $("scorecard-body").innerHTML = '<div class="empty-state">No deliveries recorded in this innings yet.</div>';
    return;
  }

  const batRows = inn.batters
    .map(
      (b) => `
      <tr>
        <td><strong>${escapeHtml(b.name)}</strong>${b.out ? "" : " *"}<span class="dismissal">${escapeHtml(b.dismissal)}</span></td>
        <td class="num"><strong>${b.runs}</strong></td>
        <td class="num">${b.balls}</td>
        <td class="num">${b.fours}</td>
        <td class="num">${b.sixes}</td>
        <td class="num">${Number(b.strike_rate).toFixed(1)}</td>
      </tr>`
    )
    .join("");

  const bowlRows = inn.bowlers
    .map(
      (bw) => `
      <tr>
        <td><strong>${escapeHtml(bw.name)}</strong></td>
        <td class="num">${escapeHtml(bw.overs)}</td>
        <td class="num">${bw.runs}</td>
        <td class="num"><strong>${bw.wickets}</strong></td>
        <td class="num">${Number(bw.economy).toFixed(2)}</td>
      </tr>`
    )
    .join("");

  const fowText = inn.fall_of_wickets.length
    ? inn.fall_of_wickets.map((w) => `${w.wicket}-${w.score} (${escapeHtml(w.batter)}, ${escapeHtml(w.overs)} ov)`).join(" · ")
    : "No wickets fallen";

  const battedSet = new Set(inn.batters.map((b) => b.name));
  const squadKey = inn.batting_team === "MUM" ? "MUM" : "BLR";
  const didNotBat = (SQUADS[squadKey]?.players || []).map(([n]) => n).filter((n) => !battedSet.has(n));

  $("scorecard-body").innerHTML = `
    <div class="section-label">${escapeHtml(inn.batting_team_name)} Innings · ${inn.runs}/${inn.wickets} (${escapeHtml(inn.overs)} ov)</div>
    <div class="table-scroll">
      <table class="data-table">
        <thead><tr><th>Batter</th><th class="num">R</th><th class="num">B</th><th class="num">4s</th><th class="num">6s</th><th class="num">SR</th></tr></thead>
        <tbody>${batRows}</tbody>
      </table>
    </div>
    <div style="font-size:13px;color:var(--sage);margin-top:10px;">
      <strong>Extras:</strong> ${inn.extras} (wd ${inn.extras_breakdown.wide}, nb ${inn.extras_breakdown["no-ball"]}, b ${inn.extras_breakdown.bye}, lb ${inn.extras_breakdown["leg-bye"]})
      · <strong>Total:</strong> ${inn.runs}/${inn.wickets} (${escapeHtml(inn.overs)} ov, RR ${Number(inn.run_rate).toFixed(2)})
    </div>
    ${didNotBat.length ? `<div style="font-size:12px;color:var(--sage);margin-top:8px;"><strong>Did not bat:</strong> ${didNotBat.map(escapeHtml).join(", ")}</div>` : ""}
    <div class="section-label">Bowling · ${escapeHtml(inn.bowling_team_name)}</div>
    <div class="table-scroll">
      <table class="data-table">
        <thead><tr><th>Bowler</th><th class="num">O</th><th class="num">R</th><th class="num">W</th><th class="num">Econ</th></tr></thead>
        <tbody>${bowlRows}</tbody>
      </table>
    </div>
    <div class="section-label">Fall of Wickets</div>
    <div style="font-size:13px;color:var(--sage);">${fowText}</div>
  `;
}

function renderGraphs(sc) {
  const box = $("graphs-body");
  const inn = sc.current_innings === 2 && sc.innings_2 ? sc.innings_2 : sc.innings_1;
  const inn1 = sc.innings_1;
  const inn2 = sc.innings_2;
  if (!inn1 || !(inn1.overs_breakdown || []).length) {
    box.innerHTML = '<div class="empty-state">Graphs update automatically as overs are completed.</div>';
    return;
  }

  // 1) Manhattan chart
  const overs = inn.overs_breakdown || [];
  const maxOvers = sc.max_overs || 6;
  const maxRuns = Math.max(12, ...overs.map((o) => o.runs));
  const w = 480, h = 150, padL = 32, padB = 26, padT = 18;
  const plotW = w - padL - 12, plotH = h - padB - padT;
  const slots = Math.max(maxOvers, overs.length);
  const barW = Math.min(44, (plotW / slots) * 0.6);
  const stepX = plotW / slots;

  const bars = overs
    .map((o, i) => {
      const x = padL + i * stepX + (stepX - barW) / 2;
      const bh = Math.max(4, (o.runs / maxRuns) * plotH);
      const y = padT + (plotH - bh);
      const hasWkt = (o.events || []).includes("W");
      const fill = o.bucket === "11+" ? "#167a55" : o.bucket === "6-10" ? "#4e9d7d" : "#a3b5ac";
      return `
        <rect class="chart-bar-anim" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="4" fill="${fill}">
          <title>Over ${o.over}: ${o.runs} runs (bucket ${o.bucket})${hasWkt ? " · Wicket" : ""}</title>
        </rect>
        <text x="${(x + barW / 2).toFixed(1)}" y="${h - 8}" text-anchor="middle" fill="#69766f" font-size="10">Ov ${o.over}</text>
        <text x="${(x + barW / 2).toFixed(1)}" y="${Math.max(11, y - 4).toFixed(1)}" text-anchor="middle" fill="#203a30" font-size="10" font-weight="600">${o.runs}</text>
        ${hasWkt ? `<circle cx="${(x + barW / 2).toFixed(1)}" cy="${Math.max(6, y - 14).toFixed(1)}" r="4" fill="#c84646" />` : ""}`;
    })
    .join("");

  // 2) Worm chart
  const cumPts = (card) => {
    let sum = 0;
    const pts = [{ x: 0, y: 0 }];
    for (const o of card.overs_breakdown || []) { sum += o.runs; pts.push({ x: o.over, y: sum }); }
    return pts;
  };
  const p1 = cumPts(inn1);
  const p2 = inn2 ? cumPts(inn2) : [];
  const maxY = Math.max(20, ...p1.map((p) => p.y), ...p2.map((p) => p.y));
  const sx = (ov) => padL + (ov / maxOvers) * plotW;
  const sy = (runs) => padT + plotH - (runs / maxY) * plotH;
  const pathOf = (pts) => pts.map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(" ");

  // 3) Ball outcome breakdown + Partnership & Scoring-Zone radial visual
  const total = Math.max(1, inn.legal_balls || 1);
  const wkts = inn.wickets || 0, fours = inn.fours || 0, sixes = inn.sixes || 0, dots = inn.dots || 0;
  const singles = Math.max(0, total - wkts - fours - sixes - dots);
  const pct = (n) => ((n / total) * 100).toFixed(1);
  const pRuns = (inn.striker?.runs || 0) + (inn.non_striker?.runs || 0);
  const pBalls = (inn.striker?.balls || 0) + (inn.non_striker?.balls || 0);
  const bdryRuns = fours * 4 + sixes * 6;
  const bdryPct = inn.runs > 0 ? ((bdryRuns / inn.runs) * 100).toFixed(0) : "0";

  // Radial Scoring-Zone wheel built strictly from actual ball outcome distribution
  const rays = [];
  const sampleOutcomes = [
    ...Array(fours).fill({ r: 58, c: "#167a55", w: 2.2 }),
    ...Array(sixes).fill({ r: 70, c: "#203a30", w: 2.8 }),
    ...Array(Math.min(singles, 18)).fill({ r: 34, c: "#64a588", w: 1.4 }),
  ];
  sampleOutcomes.forEach((s, idx) => {
    const angle = ((idx * 137.5) % 360) * (Math.PI / 180);
    const x2 = 80 + Math.cos(angle) * s.r;
    const y2 = 80 + Math.sin(angle) * s.r;
    rays.push(`<line x1="80" y1="80" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${s.c}" stroke-width="${s.w}" stroke-linecap="round" opacity="0.88" />`);
  });

  box.innerHTML = `
    <div class="charts-stack">
      <div class="analytics-row">
        <div class="kpi-tile">
          <div class="k">Active Pair Combined</div>
          <div class="v tabular">${pRuns} <span style="font-size:13px;font-weight:500;color:var(--sage);">(${pBalls} balls)</span></div>
          <div class="s">Current crease batters</div>
        </div>
        <div class="kpi-tile">
          <div class="k">Boundary Runs</div>
          <div class="v tabular">${bdryRuns} <span style="font-size:13px;font-weight:500;color:var(--emerald);">${bdryPct}%</span></div>
          <div class="s">${fours} fours · ${sixes} sixes</div>
        </div>
        <div class="kpi-tile">
          <div class="k">Powerplay Score</div>
          <div class="v tabular">${inn.powerplay_runs || 0}</div>
          <div class="s">First 2 overs</div>
        </div>
      </div>

      <div class="chart-box">
        <div class="chart-title">
          <span>Scoring Distribution Field</span>
          <span class="chart-legend">
            <span><b style="color:#64a588">━</b> 1–3s</span>
            <span><b style="color:#167a55">━</b> 4s</span>
            <span><b style="color:#203a30">━</b> 6s</span>
          </span>
        </div>
        <p class="chart-caption">Illustrative radial layout of actual recorded scoring deliveries (${fours} fours, ${sixes} sixes, ${singles} rotating balls).</p>
        <div style="display:flex;justify-content:center;">
          <svg viewBox="0 0 160 160" width="190" height="190" role="img" aria-label="Scoring distribution field diagram">
            <circle cx="80" cy="80" r="70" fill="#f3faf6" stroke="#b7dec7" stroke-width="1.5" />
            <circle cx="80" cy="80" r="44" fill="none" stroke="#dce5e0" stroke-width="1" stroke-dasharray="4 3" />
            <rect x="76" y="69" width="8" height="22" rx="2" fill="#e9ece8" stroke="#9fb8ac" stroke-width="0.8" />
            ${rays.join("")}
          </svg>
        </div>
      </div>

      <div class="chart-box">
        <div class="chart-title">
          <span>Manhattan Chart — Runs per Over</span>
          <span class="chart-legend">
            <span><b style="color:#a3b5ac">■</b> 0–5</span>
            <span><b style="color:#4e9d7d">■</b> 6–10</span>
            <span><b style="color:#167a55">■</b> 11+</span>
            <span><b style="color:#c84646">●</b> Wicket</span>
          </span>
        </div>
        <p class="chart-caption">${escapeHtml(inn.batting_team_name)} scored ${inn.runs} runs across ${escapeHtml(inn.overs)} overs (${inn.run_rate} runs per over).</p>
        <svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Manhattan chart showing runs scored per over">
          <line x1="${padL}" y1="${padT + plotH}" x2="${w - 8}" y2="${padT + plotH}" stroke="#e9ece8" stroke-width="1" />
          <text x="${padL - 6}" y="${padT + 5}" text-anchor="end" fill="#69766f" font-size="9">${maxRuns}</text>
          <text x="${padL - 6}" y="${padT + plotH}" text-anchor="end" fill="#69766f" font-size="9">0</text>
          ${bars}
        </svg>
      </div>

      <div class="chart-box">
        <div class="chart-title">
          <span>Worm Graph — Innings Progression</span>
          <span class="chart-legend">
            <span><b style="color:#167a55">━</b> Bengaluru (BLR)</span>
            ${p2.length > 1 ? `<span><b style="color:#203a30">━</b> Mumbai (MUM)</span>` : ""}
          </span>
        </div>
        <p class="chart-caption">Cumulative runs over ${maxOvers} overs comparing scoring momentum.</p>
        <svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Worm graph comparing cumulative innings scores">
          <line x1="${padL}" y1="${padT + plotH}" x2="${w - 8}" y2="${padT + plotH}" stroke="#e9ece8" stroke-width="1" />
          <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="#e9ece8" stroke-width="1" />
          <text x="${padL - 6}" y="${padT + 5}" text-anchor="end" fill="#69766f" font-size="9">${maxY}</text>
          <path class="chart-line-anim" d="${pathOf(p1)}" fill="none" stroke="#167a55" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
          ${p2.length > 1 ? `<path class="chart-line-anim" d="${pathOf(p2)}" fill="none" stroke="#203a30" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="6 4" />` : ""}
          ${p1.slice(1).map((p) => `<circle cx="${sx(p.x).toFixed(1)}" cy="${sy(p.y).toFixed(1)}" r="3" fill="#167a55" />`).join("")}
          ${p2.slice(1).map((p) => `<circle cx="${sx(p.x).toFixed(1)}" cy="${sy(p.y).toFixed(1)}" r="3" fill="#203a30" />`).join("")}
          ${Array.from({ length: maxOvers + 1 }, (_, i) => `<text x="${sx(i).toFixed(1)}" y="${h - 8}" text-anchor="middle" fill="#69766f" font-size="9">${i}</text>`).join("")}
        </svg>
      </div>

      <div class="chart-box">
        <div class="chart-title">
          <span>Ball Outcome Distribution</span>
          <span class="chip tabular">${total} legal balls</span>
        </div>
        <div class="outcome-bar">
          <div class="outcome-seg dots" style="width:${pct(dots)}%"></div>
          <div class="outcome-seg run" style="width:${pct(singles)}%"></div>
          <div class="outcome-seg fours" style="width:${pct(fours)}%"></div>
          <div class="outcome-seg sixes" style="width:${pct(sixes)}%"></div>
          <div class="outcome-seg wkts" style="width:${pct(wkts)}%"></div>
        </div>
        <div class="outcome-legend tabular">
          <span><b style="color:#94a39c">●</b> ${dots} Dots (${pct(dots)}%)</span>
          <span><b style="color:#64a588">●</b> ${singles} 1–3s (${pct(singles)}%)</span>
          <span><b style="color:#167a55">●</b> ${fours} Fours</span>
          <span><b style="color:#203a30">●</b> ${sixes} Sixes</span>
          <span><b style="color:#c84646">●</b> ${wkts} Wickets</span>
        </div>
      </div>
    </div>`;
}

function renderFeed() {
  const list = $("feed-list");
  $("feed-count").textContent = `${state.balls.length} balls`;
  if (!state.balls.length) {
    list.innerHTML = '<div class="empty-state">Waiting for the next delivery from the live simulator…</div>';
    return;
  }
  const latest = [...state.balls].reverse().slice(0, 60);
  list.innerHTML = latest
    .map((b) => {
      const info = ballBadgeInfo(b);
      const cls = b.is_wicket ? "wicket" : b.batter_runs === 6 ? "six" : b.batter_runs === 4 ? "four" : "";
      const commentary = b.commentary
        ? `<div class="feed-commentary">${escapeHtml(b.commentary)}</div>`
        : `<div class="feed-commentary pending">Generating AI commentary…</div>`;
      return `
        <article class="feed-item ${cls}" data-seq="${b.seq}">
          <div class="feed-left">
            <span class="ball-pill tabular ${info.cls}">${escapeHtml(info.token)}</span>
            <span class="feed-over tabular">${escapeHtml(b.ball_label)}</span>
          </div>
          <div>
            <div class="feed-headline">
              ${escapeHtml(b.bowler)} to ${escapeHtml(b.batter)}
              <span class="score tabular">${b.score_runs}/${b.score_wickets} (${escapeHtml(b.score_overs)})</span>
            </div>
            ${commentary}
          </div>
        </article>`;
    })
    .join("");
}

function renderSummaries() {
  const banner = $("summary-banner");
  if (!state.summaries.length) { banner.hidden = true; return; }
  const latest = state.summaries[state.summaries.length - 1];
  banner.hidden = false;
  $("summary-title").textContent = `Innings ${latest.innings} Summary — ${latest.score_summary}`;
  $("summary-list").innerHTML = (latest.highlights || []).map((h) => `<li>${escapeHtml(h)}</li>`).join("");
}

function updatePredictionTarget(activeInn, currentInningsNum) {
  if (!activeInn) return;
  const nextOv = activeInn.next_predictable_over;
  const label = $("pred-next-label");
  if (nextOv) {
    label.textContent = `Inn ${currentInningsNum} · Over ${nextOv}`;
    label.dataset.innings = String(currentInningsNum);
    label.dataset.over = String(nextOv);
  } else {
    label.textContent = "Innings concluding";
    delete label.dataset.innings;
    delete label.dataset.over;
  }
  updatePredSubmitState();
}

function updatePredSubmitState() {
  const hasTarget = Boolean($("pred-next-label").dataset.over);
  $("pred-submit-btn").disabled = !(state.selectedBucket && hasTarget);
  $("pred-submit-btn").textContent = state.user ? "Lock prediction" : "Sign in to predict";
}

function renderMyPredictions() {
  const box = $("my-preds");
  if (!state.user || !state.myPredictions.length) { box.innerHTML = ""; return; }
  box.innerHTML = state.myPredictions
    .slice(0, 5)
    .map((p) => {
      const tagCls = p.status === "pending" ? "tag-pending" : `tag-${p.outcome}`;
      const label = p.status === "pending"
        ? "Locked"
        : `${p.outcome === "exact" ? "+10" : p.outcome === "close" ? "+3" : "0"} pts (${p.actual_runs} runs)`;
      return `
        <div class="pred-row tabular">
          <span>Inn ${p.innings} · Ov ${p.over} → <strong>${escapeHtml(p.bucket)}</strong></span>
          <span class="tag ${tagCls}">${escapeHtml(label)}</span>
        </div>`;
    })
    .join("");
}

function renderLeaderboard() {
  const box = $("leaderboard-body");
  if (!state.leaderboard.length) {
    box.innerHTML = '<div class="empty-state">No predictions scored yet. Predict the next over to appear here.</div>';
    return;
  }
  const rows = state.leaderboard
    .map((e, i) => {
      const isMe = state.user && e.user_id === state.user.id;
      return `
        <tr class="${isMe ? "me-row" : ""}">
          <td class="num">${i + 1}</td>
          <td><strong>${escapeHtml(e.name)}</strong>${isMe ? " (You)" : ""}</td>
          <td class="num">${e.exact_hits}</td>
          <td class="num">${e.close_hits}</td>
          <td class="num"><strong>${e.points}</strong></td>
        </tr>`;
    })
    .join("");
  box.innerHTML = `
    <div class="table-scroll">
      <table class="data-table">
        <thead><tr><th class="num">#</th><th>Fan</th><th class="num">Exact</th><th class="num">Close</th><th class="num">Pts</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

function renderChat() {
  const box = $("chat-list");
  if (!state.chat.length) {
    box.innerHTML = '<div class="empty-state">No messages yet. Start the conversation!</div>';
    return;
  }
  box.innerHTML = state.chat
    .map((m) => {
      const t = m._optimistic
        ? "Sending…"
        : new Date((m.created_at || Date.now() / 1000) * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const roleClass = m.user_role === "admin" ? "role-admin" : "";
      const optClass = m._optimistic ? "optimistic" : "";
      const mineClass = state.user && m.user_id === state.user.id ? "mine" : "";
      return `
        <div class="chat-msg ${optClass} ${mineClass}">
          <div class="chat-msg-head">
            <strong class="${roleClass}">${escapeHtml(m.user_name)}${m.user_role === "admin" ? " · Admin" : ""}</strong>
            <span>${escapeHtml(t)}</span>
          </div>
          <div>${escapeHtml(m.text)}</div>
        </div>`;
    })
    .join("");
  box.scrollTop = box.scrollHeight;
}

/* ---------------- Data Loading & Offline Cache ---------------- */
async function refreshMatchDetail() {
  try {
    const data = await apiFetch(`/api/matches/${MATCH_ID}`);
    state.scorecard = data.scorecard;
    state.summaries = data.summaries || [];
    state.simRunning = Boolean(data.match?.simulator_running);
    $("sim-toggle-btn").textContent = state.simRunning ? "Pause Auto" : "Resume Auto";
    $("viewers-count").textContent = `${data.viewers || 0} watching`;
    if (data.last_seq > state.lastSeq) state.lastSeq = data.last_seq;
    renderScoreboard(state.scorecard);
    renderSummaries();
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify({ scorecard: state.scorecard, lastSeq: state.lastSeq, savedAt: Date.now() }));
  } catch {
    const snap = safeJsonParse(localStorage.getItem(SNAPSHOT_KEY));
    if (snap?.scorecard) {
      state.scorecard = snap.scorecard;
      state.lastSeq = snap.lastSeq || state.lastSeq;
      renderScoreboard(state.scorecard);
    }
  }
}

async function loadMatches() {
  try {
    const data = await apiFetch("/api/platform/overview");
    state.platform = data;
    renderMatchStrip();
    if (!$("page-fixtures").hidden) renderFixtures();
    if (!$("page-table").hidden) renderPointsTable();
    if (!$("page-players").hidden) renderPlayersAndStats();
    if (!$("page-teams").hidden) renderTeamsAndReports();
  } catch { /* ignore */ }
}

async function loadMyPredictions() {
  if (!state.token) { state.myPredictions = []; renderMyPredictions(); return; }
  try {
    const data = await apiFetch(`/api/matches/${MATCH_ID}/predictions/me`);
    state.myPredictions = data.predictions || [];
    renderMyPredictions();
  } catch { /* ignore */ }
}

async function loadInitialData() {
  await Promise.allSettled([
    refreshMatchDetail(),
    loadMatches(),
    (async () => {
      const data = await apiFetch(`/api/matches/${MATCH_ID}/leaderboard`);
      state.leaderboard = data.leaderboard || [];
      renderLeaderboard();
    })(),
    (async () => {
      const data = await apiFetch(`/api/matches/${MATCH_ID}/chat`);
      state.chat = data.messages || [];
      renderChat();
    })(),
    loadMyPredictions(),
  ]);
}

/* ---------------- WebSocket + Reconnect Replay ---------------- */
function wsUrl() {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/ws?matchId=${encodeURIComponent(MATCH_ID)}&since=${state.lastSeq}`;
}

function connectWS() {
  if (state.ws && (state.ws.readyState === WebSocket.OPEN || state.ws.readyState === WebSocket.CONNECTING)) return;
  setConnStatus("reconnecting", state.reconnectAttempt > 0 ? `Syncing #${state.lastSeq}` : "Connecting");
  const ws = new WebSocket(wsUrl());
  state.ws = ws;
  let isReplaying = true;

  ws.onopen = () => {
    state.reconnectAttempt = 0;
    setConnStatus("live", "Live");
  };

  ws.onmessage = (event) => {
    const msg = safeJsonParse(event.data);
    if (!msg) return;

    if (msg.type === "ball") {
      if (state.seenSeqs.has(msg.seq)) return;
      state.seenSeqs.add(msg.seq);
      if (msg.seq > state.lastSeq) state.lastSeq = msg.seq;
      state.balls.push(msg);
      if (state.balls.length > 200) state.balls.shift();
      renderFeed();
      $("seq-badge").textContent = `seq #${state.lastSeq}`;

      if (!isReplaying) {
        if (msg.is_wicket) {
          const hero = $("hero-card");
          hero.classList.remove("flash-wicket");
          void hero.offsetWidth;
          hero.classList.add("flash-wicket");
          showMomentBanner("wicket", `Wicket · ${msg.batter} (${msg.wicket_type || "out"})`, 600);
        } else if (msg.batter_runs === 6) {
          showMomentBanner("six", `Six runs · ${msg.batter}`, 700);
        } else if (msg.batter_runs === 4) {
          showMomentBanner("four", `Four runs · ${msg.batter}`, 700);
        }
      }
      refreshMatchDetail();
      return;
    }

    if (msg.type === "commentary") {
      const target = state.balls.find((b) => b.seq === msg.seq);
      if (target) { target.commentary = msg.commentary; renderFeed(); }
      return;
    }

    if (msg.type === "chat") {
      if (!state.chat.some((c) => c.id === msg.id)) {
        const optIdx = state.chat.findIndex((c) => c._optimistic && c.user_id === msg.user_id && c.text === msg.text);
        if (optIdx !== -1) state.chat[optIdx] = msg;
        else state.chat.push(msg);
        if (state.chat.length > 80) state.chat.shift();
        renderChat();
      }
      return;
    }

    if (msg.type === "leaderboard") {
      state.leaderboard = msg.entries || [];
      renderLeaderboard();
      loadMyPredictions();
      return;
    }

    if (msg.type === "over_complete") {
      toast(`Over ${msg.over} completed: ${msg.actual_runs} runs (${msg.actual_bucket}). ${msg.scored_count} prediction(s) scored.`);
      loadMyPredictions();
      return;
    }

    if (msg.type === "innings_summary") {
      state.summaries = [...state.summaries.filter((s) => s.innings !== msg.innings), msg];
      renderSummaries();
      toast(`Innings ${msg.innings} summary is now available.`);
      return;
    }

    if (msg.type === "wicket_alert") {
      toast(`${msg.title} — ${msg.body}`, "wicket", 5500);
      if (state.alertsEnabled && "Notification" in window && Notification.permission === "granted") {
        try { new Notification(msg.title, { body: msg.body, icon: "/icon.svg", tag: "krikbuzz-wicket" }); } catch { /* ignore */ }
      }
      return;
    }

    if (msg.type === "cycle_reset") {
      state.balls = []; state.summaries = []; state.selectedInnings = 1;
      renderFeed(); renderSummaries(); refreshMatchDetail(); loadMatches(); loadMyPredictions();
      toast("New match cycle started.");
      return;
    }

    if (msg.type === "sync") {
      isReplaying = false;
      $("viewers-count").textContent = `${msg.viewers || 1} watching`;
      if (msg.replayed_count > 0 && state.seenSeqs.size > msg.replayed_count) {
        toast(`Replayed ${msg.replayed_count} missed ball(s) in order.`);
      }
      renderMatchStrip();
      return;
    }
  };

  ws.onclose = () => {
    state.ws = null;
    if (!navigator.onLine) { setConnStatus("offline", "Offline"); return; }
    setConnStatus("reconnecting", "Reconnecting");
    const delay = Math.min(8000, 600 * Math.pow(1.6, state.reconnectAttempt++));
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = setTimeout(connectWS, delay);
  };
  ws.onerror = () => ws.close();
}

/* ---------------- Tabs & Auth ---------------- */
function setStageTab(tab) {
  document.querySelectorAll("[data-stage-tab]").forEach((b) => {
    const active = b.dataset.stageTab === tab;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", String(active));
  });
  $("pane-feed").hidden = tab !== "feed";
  $("pane-scorecard").hidden = tab !== "scorecard";
  $("pane-graphs").hidden = tab !== "graphs";
  $("pane-xi").hidden = tab !== "xi";
}

function setRailTab(tab) {
  document.querySelectorAll("[data-rail-tab]").forEach((b) => {
    const active = b.dataset.railTab === tab;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", String(active));
  });
  $("pane-predict").hidden = tab !== "predict";
  $("pane-chat").hidden = tab !== "chat";
  $("pane-ask").hidden = tab !== "ask";
}

function syncMobileView(tab) {
  document.querySelectorAll(".mobile-nav button").forEach((b) => b.classList.toggle("active", b.dataset.nav === tab));
  if (window.innerWidth >= 1024) {
    if (["feed", "scorecard", "graphs", "xi"].includes(tab)) setStageTab(tab);
    else setRailTab(tab);
    return;
  }
  const isStage = ["feed", "scorecard", "graphs", "xi"].includes(tab);
  $("main-stage").hidden = !isStage;
  $("rail-stage").hidden = isStage;
  if (isStage) setStageTab(tab);
  else setRailTab(tab);
}

function openAuthModal(mode = "login") {
  state.authMode = mode;
  $("tab-login").className = mode === "login" ? "active" : "";
  $("tab-signup").className = mode === "signup" ? "active" : "";
  $("tab-login").setAttribute("aria-selected", String(mode === "login"));
  $("tab-signup").setAttribute("aria-selected", String(mode === "signup"));
  $("field-name").hidden = mode === "login";
  $("auth-submit-btn").textContent = mode === "login" ? "Log in" : "Create account";
  hideInline($("auth-error"));
  $("auth-modal").hidden = false;
  setTimeout(() => (mode === "signup" ? $("auth-name") : $("auth-email")).focus(), 30);
}

function closeAuthModal() { $("auth-modal").hidden = true; }

function saveSession(token, user) {
  state.token = token; state.user = user;
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  renderAuthUI(); renderLeaderboard(); renderChat(); loadMyPredictions();
}

function clearSession() {
  state.token = ""; state.user = null;
  localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_KEY);
  renderAuthUI(); renderLeaderboard(); renderChat(); loadMyPredictions();
}

function wireEvents() {
  // Top-level platform nav
  document.querySelectorAll("[data-page]").forEach((btn) => btn.addEventListener("click", () => setPlatformPage(btn.dataset.page)));

  // Fixtures filter & search
  document.querySelectorAll("[data-fixture-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.fixtureFilter = btn.dataset.fixtureFilter;
      document.querySelectorAll("[data-fixture-filter]").forEach((b) => b.classList.toggle("active", b === btn));
      renderFixtures();
    });
  });
  $("fixture-search").addEventListener("input", (e) => {
    state.fixtureSearch = e.target.value;
    renderFixtures();
  });

  // Players filter & search
  document.querySelectorAll("[data-player-team]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.playerTeam = btn.dataset.playerTeam;
      document.querySelectorAll("[data-player-team]").forEach((b) => b.classList.toggle("active", b === btn));
      renderPlayersAndStats();
    });
  });
  $("player-search").addEventListener("input", (e) => {
    state.playerSearch = e.target.value;
    renderPlayersAndStats();
  });

  document.querySelectorAll("[data-stage-tab]").forEach((btn) => btn.addEventListener("click", () => setStageTab(btn.dataset.stageTab)));
  document.querySelectorAll("[data-rail-tab]").forEach((btn) => btn.addEventListener("click", () => setRailTab(btn.dataset.railTab)));
  document.querySelectorAll(".mobile-nav button").forEach((btn) => btn.addEventListener("click", () => { setPlatformPage("centre"); syncMobileView(btn.dataset.nav); }));
  window.addEventListener("resize", () => { if (window.innerWidth >= 1024) { $("main-stage").hidden = false; $("rail-stage").hidden = false; } });

  $("sc-inn1-btn").addEventListener("click", () => { state.selectedInnings = 1; renderScorecardTable(); });
  $("sc-inn2-btn").addEventListener("click", () => { if (!$("sc-inn2-btn").disabled) { state.selectedInnings = 2; renderScorecardTable(); } });

  $("fill-fan-btn").addEventListener("click", () => { openAuthModal("login"); $("auth-email").value = "fan@krikbuzz.live"; $("auth-password").value = "Fan@Krikbuzz2026"; });
  $("fill-admin-btn").addEventListener("click", () => { openAuthModal("login"); $("auth-email").value = "admin@krikbuzz.live"; $("auth-password").value = "Admin@Krikbuzz2026"; });

  $("reviewer-open-btn").addEventListener("click", async () => {
    $("reviewer-modal").hidden = false;
    try {
      const h = await apiFetch("/api/health");
      const providers = Array.isArray(h.llm_providers) && h.llm_providers.length ? h.llm_providers.join(" → ") : (h.llm_provider || "deterministic");
      $("telemetry-grid").innerHTML = `
        <div class="telemetry-tile"><span class="k">API Status</span><span class="v">${escapeHtml(h.status)}</span></div>
        <div class="telemetry-tile"><span class="k">Instance ID</span><span class="v">${escapeHtml(h.instance_id || "single")}</span></div>
        <div class="telemetry-tile"><span class="k">Database</span><span class="v">${escapeHtml(h.db_mode || "sqlite-wal")}</span></div>
        <div class="telemetry-tile"><span class="k">Redis Pub/Sub</span><span class="v">${h.redis_pubsub ? "active (G1)" : "in-process"}</span></div>
        <div class="telemetry-tile"><span class="k">LLM Chain</span><span class="v">${escapeHtml(providers)}</span></div>
        <div class="telemetry-tile"><span class="k">WS Clients</span><span class="v">${escapeHtml(h.ws_connections ?? 0)} live</span></div>`;
    } catch (err) {
      $("telemetry-grid").innerHTML = `<div class="inline-msg error">Telemetry unavailable: ${escapeHtml(err.message)}</div>`;
    }
  });
  $("reviewer-close-btn").addEventListener("click", () => { $("reviewer-modal").hidden = true; });
  $("reviewer-modal").addEventListener("click", (e) => { if (e.target === $("reviewer-modal")) $("reviewer-modal").hidden = true; });

  $("auth-open-btn").addEventListener("click", () => openAuthModal("login"));
  $("auth-close-btn").addEventListener("click", closeAuthModal);
  $("logout-btn").addEventListener("click", () => { clearSession(); toast("Signed out."); });
  $("tab-login").addEventListener("click", () => openAuthModal("login"));
  $("tab-signup").addEventListener("click", () => openAuthModal("signup"));
  $("auth-modal").addEventListener("click", (e) => { if (e.target === $("auth-modal")) closeAuthModal(); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!$("auth-modal").hidden) closeAuthModal();
      if (!$("reviewer-modal").hidden) $("reviewer-modal").hidden = true;
    }
  });

  $("auth-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    hideInline($("auth-error"));
    const email = $("auth-email").value.trim(), password = $("auth-password").value, name = $("auth-name").value.trim();
    if (state.authMode === "signup" && !name) return showInline($("auth-error"), "Please enter your display name.");
    if (!email || !email.includes("@")) return showInline($("auth-error"), "Please enter a valid email address.");
    if (password.length < 6) return showInline($("auth-error"), "Password must be at least 6 characters.");
    $("auth-submit-btn").disabled = true;
    try {
      const path = state.authMode === "signup" ? "/api/auth/signup" : "/api/auth/login";
      const data = await apiFetch(path, { method: "POST", body: JSON.stringify(state.authMode === "signup" ? { email, password, name } : { email, password }) });
      saveSession(data.token, data.user);
      closeAuthModal(); $("auth-form").reset();
      toast(`Signed in as ${data.user.name}.`);
    } catch (err) {
      showInline($("auth-error"), err.message);
    } finally { $("auth-submit-btn").disabled = false; }
  });

  document.querySelectorAll(".bucket-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.selectedBucket = btn.dataset.bucket;
      document.querySelectorAll(".bucket-btn").forEach((b) => b.classList.toggle("selected", b === btn));
      updatePredSubmitState();
    });
  });

  $("pred-submit-btn").addEventListener("click", async () => {
    hideInline($("pred-msg"));
    if (!state.user) return openAuthModal("login");
    const label = $("pred-next-label");
    const innings = Number(label.dataset.innings), over = Number(label.dataset.over);
    if (!innings || !over || !state.selectedBucket) return;
    $("pred-submit-btn").disabled = true;
    try {
      await apiFetch(`/api/matches/${MATCH_ID}/predictions`, { method: "POST", body: JSON.stringify({ innings, over, bucket: state.selectedBucket }) });
      showInline($("pred-msg"), `Locked ${state.selectedBucket} runs for Inn ${innings}, Over ${over}.`, "success");
      await loadMyPredictions();
    } catch (err) { showInline($("pred-msg"), err.message, "error"); }
    finally { updatePredSubmitState(); }
  });

  // Optimistic Fan Chat with rollback on 422 / 429
  $("chat-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    hideInline($("chat-msg"));
    if (!state.user) return openAuthModal("login");
    const text = $("chat-input").value.trim();
    if (!text) return showInline($("chat-msg"), "Type a message first.");
    const tempId = `opt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    state.chat.push({ type: "chat", id: tempId, user_id: state.user.id, user_name: state.user.name, user_role: state.user.role, text, created_at: Date.now() / 1000, _optimistic: true });
    renderChat();
    $("chat-input").value = "";
    $("chat-send-btn").disabled = true;
    try {
      const data = await apiFetch(`/api/matches/${MATCH_ID}/chat`, { method: "POST", body: JSON.stringify({ text }) });
      const confirmed = data.message;
      const optIdx = state.chat.findIndex((c) => c.id === tempId);
      if (state.chat.some((c) => c.id === confirmed.id)) { if (optIdx !== -1) state.chat.splice(optIdx, 1); }
      else if (optIdx !== -1) state.chat[optIdx] = confirmed;
      else state.chat.push(confirmed);
      renderChat();
    } catch (err) {
      state.chat = state.chat.filter((c) => c.id !== tempId);
      renderChat();
      $("chat-input").value = text;
      showInline($("chat-msg"), err.message, "error");
    } finally { $("chat-send-btn").disabled = false; }
  });

  async function submitAsk(questionText) {
    hideInline($("ask-msg"));
    const question = questionText.trim();
    if (!question) return showInline($("ask-msg"), "Enter a question about the match.");
    $("ask-send-btn").disabled = true;
    try {
      const data = await apiFetch(`/api/matches/${MATCH_ID}/ask`, { method: "POST", body: JSON.stringify({ question }) });
      const hist = $("ask-history");
      if (hist.querySelector(".empty-state")) hist.innerHTML = "";
      const item = document.createElement("div");
      const meta = data.refused ? "Refused · outside stored match data" : `Verified match data · ${escapeHtml(data.provider || "grounded")}`;
      item.innerHTML = `
        <div class="ask-q">Q: ${escapeHtml(question)}</div>
        <div class="ask-a ${data.refused ? "refused" : ""}">
          <div>${escapeHtml(data.answer)}</div>
          <div class="ask-meta-row">
            <span class="ask-meta">${meta}</span>
            <button type="button" class="btn-sm btn-ghost listen-btn" style="padding:2px 8px;font-size:11px;">Listen</button>
          </div>
        </div>`;
      item.querySelector(".listen-btn").addEventListener("click", () => speakText(data.answer));
      hist.appendChild(item);
      hist.scrollTop = hist.scrollHeight;
      $("ask-input").value = "";
    } catch (err) { showInline($("ask-msg"), err.message, "error"); }
    finally { $("ask-send-btn").disabled = false; }
  }

  $("ask-form").addEventListener("submit", (e) => { e.preventDefault(); submitAsk($("ask-input").value); });
  document.querySelectorAll(".ask-chip").forEach((c) => c.addEventListener("click", () => { $("ask-input").value = c.dataset.q; submitAsk(c.dataset.q); }));

  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const voiceBtn = $("voice-btn");
  if (!SpeechRec) { voiceBtn.disabled = true; voiceBtn.title = "Voice input unavailable in this browser"; }
  else {
    const rec = new SpeechRec();
    rec.lang = "en-IN"; rec.interimResults = false; rec.maxAlternatives = 1;
    rec.onstart = () => voiceBtn.classList.add("listening");
    rec.onend = () => voiceBtn.classList.remove("listening");
    rec.onresult = (e) => { const s = e.results?.[0]?.[0]?.transcript || ""; if (s) { $("ask-input").value = s; submitAsk(s); } };
    rec.onerror = () => showInline($("ask-msg"), "Could not capture voice input.");
    voiceBtn.addEventListener("click", () => { try { rec.start(); } catch { /* ignore */ } });
  }

  function urlBase64ToUint8Array(b64) {
    const pad = "=".repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
  }

  $("push-btn").addEventListener("click", async () => {
    if (!("Notification" in window)) return toast("Browser notifications are not supported here.", "warn");
    if (state.alertsEnabled) {
      state.alertsEnabled = false;
      $("push-btn").setAttribute("aria-pressed", "false");
      $("push-btn").classList.remove("btn-active-on");
      $("push-label").textContent = "Alerts";
      return toast("Wicket alerts muted.");
    }
    const perm = await Notification.requestPermission();
    if (perm !== "granted") return toast("Notification permission denied. In-app alerts remain active.", "warn");
    if ("serviceWorker" in navigator && "PushManager" in window) {
      try {
        const { public_key } = await apiFetch("/api/push/public-key");
        if (public_key) {
          const reg = await navigator.serviceWorker.ready;
          const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(public_key) }));
          await apiFetch("/api/push/subscribe", { method: "POST", body: JSON.stringify(sub.toJSON()) });
        }
      } catch { /* WS Notification API fallback */ }
    }
    state.alertsEnabled = true;
    $("push-btn").setAttribute("aria-pressed", "true");
    $("push-btn").classList.add("btn-active-on");
    $("push-label").textContent = "Alerts on";
    toast("Wicket alerts enabled.");
  });

  $("reconnect-demo-btn").addEventListener("click", () => {
    if (!state.ws) return connectWS();
    const prevSeq = state.lastSeq;
    toast(`Pausing WebSocket at seq #${prevSeq} for 3.5s to verify replay…`, "warn", 3500);
    setConnStatus("reconnecting", `Paused #${prevSeq}`);
    state.ws.onclose = null; state.ws.close(); state.ws = null;
    setTimeout(() => connectWS(), 3500);
  });

  document.querySelectorAll("[data-sim]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const action = btn.dataset.sim;
      let payload = { action: "step" };
      if (action === "four") payload = { action: "step", batter_runs: 4 };
      else if (action === "six") payload = { action: "step", batter_runs: 6 };
      else if (action === "wicket") payload = { action: "step", is_wicket: true, wicket_type: "caught" };
      else if (action === "wide") payload = { action: "step", extra_type: "wide", extra_runs: 1 };
      else if (action === "no-ball") payload = { action: "step", extra_type: "no-ball", extra_runs: 1, batter_runs: 1 };
      else if (action === "reset") payload = { action: "reset" };
      else if (action === "toggle") payload = { action: state.simRunning ? "stop" : "start" };
      try {
        const res = await apiFetch(`/api/matches/${MATCH_ID}/simulate`, { method: "POST", body: JSON.stringify(payload) });
        if (action === "toggle") {
          state.simRunning = res.status === "started";
          $("sim-toggle-btn").textContent = state.simRunning ? "Pause Auto" : "Resume Auto";
          toast(`Auto simulator ${state.simRunning ? "resumed" : "paused"}.`);
        }
      } catch (err) { toast(err.message, "warn"); }
    });
  });

  window.addEventListener("offline", () => { $("offline-banner").hidden = false; setConnStatus("offline", "Offline"); });
  window.addEventListener("online", () => { $("offline-banner").hidden = true; connectWS(); refreshMatchDetail(); });
  setInterval(() => { if (state.ws && state.ws.readyState === WebSocket.OPEN) state.ws.send("ping"); }, 25000);
  setInterval(loadMatches, 15000);
}

async function validateSessionOnBoot() {
  if (!state.token) return;
  try {
    const data = await apiFetch("/api/auth/me");
    state.user = data.user;
    localStorage.setItem(USER_KEY, JSON.stringify(data.user));
    renderAuthUI();
  } catch (err) {
    if (err.status === 401) clearSession();
  }
}

async function boot() {
  renderAuthUI();
  renderPlayingXI();
  wireEvents();
  if (window.innerWidth < 1024) syncMobileView("feed");
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  $("offline-banner").hidden = navigator.onLine;
  await validateSessionOnBoot();
  await loadInitialData();
  connectWS();
}

boot();
