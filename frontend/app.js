/* Krikbuzz Live — Mobile-First Realtime Client (WS Replay, PWA Offline, Push, Voice AI) */

const MATCH_ID = "demo";
const SNAPSHOT_KEY = "krikbuzz_scorecard_snapshot_v1";
const TOKEN_KEY = "krikbuzz_token";
const USER_KEY = "krikbuzz_user";

const state = {
  token: localStorage.getItem(TOKEN_KEY) || "",
  user: safeJsonParse(localStorage.getItem(USER_KEY)),
  ws: null,
  lastSeq: 0,
  seenSeqs: new Set(),
  balls: [],
  chat: [],
  leaderboard: [],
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
  activeTab: "feed",
};

const $ = (id) => document.getElementById(id);

function safeJsonParse(raw) {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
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
  const pill = $("conn-pill");
  pill.className = `conn-pill ${mode}`;
  $("conn-label").textContent = label;
}

async function apiFetch(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  if (state.token) {
    headers["Authorization"] = `Bearer ${state.token}`;
  }
  const resp = await fetch(path, { ...options, headers });
  let data = null;
  try {
    data = await resp.json();
  } catch {
    data = null;
  }
  if (!resp.ok) {
    const err = new Error(data?.detail || `Request failed (${resp.status})`);
    err.status = resp.status;
    err.data = data;
    throw err;
  }
  return data;
}

/* ---------------- Ball visual helper ---------------- */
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

/* ---------------- Rendering ---------------- */
function renderAuthUI() {
  const signedIn = Boolean(state.user && state.token);
  $("auth-open-btn").hidden = signedIn;
  $("logout-btn").hidden = !signedIn;
  const chip = $("user-badge-chip");
  if (signedIn) {
    chip.hidden = false;
    chip.innerHTML = `${escapeHtml(state.user.name)} · <strong>${escapeHtml(state.user.role)}</strong>`;
    $("chat-input").placeholder = "Cheer for your team…";
  } else {
    chip.hidden = true;
    $("chat-input").placeholder = "Sign in to cheer with fans…";
  }
  $("admin-bar").hidden = !(signedIn && state.user.role === "admin");
  updatePredSubmitState();
}

function renderScoreboard(sc) {
  if (!sc) return;
  $("match-title").textContent = sc.title || "Bengaluru Blasters vs Mumbai Titans";
  const cur = sc.current_score;
  $("score-team").textContent = cur.team;
  $("score-value").textContent = `${cur.runs}/${cur.wickets}`;
  $("score-overs").textContent = `(${cur.overs} ov)`;
  $("score-rr").textContent = Number(cur.run_rate).toFixed(2);
  $("score-inn").textContent = sc.current_innings;
  $("score-max-ov").textContent = sc.max_overs;
  $("seq-badge").textContent = `seq #${state.lastSeq}`;

  const rrrChip = $("rrr-chip");
  const chaseBar = $("chase-bar");
  if (sc.result) {
    rrrChip.hidden = true;
    chaseBar.hidden = false;
    chaseBar.textContent = sc.result;
  } else if (cur.target != null) {
    rrrChip.hidden = false;
    $("score-rrr").textContent = cur.required_rate != null ? Number(cur.required_rate).toFixed(2) : "—";
    chaseBar.hidden = false;
    chaseBar.textContent = `Target ${cur.target} · Need ${cur.runs_needed} runs off ${cur.balls_remaining} balls`;
  } else {
    rrrChip.hidden = true;
    chaseBar.hidden = true;
  }

  // Live crease duo & current bowler
  const activeInn = sc.current_innings === 2 && sc.innings_2 ? sc.innings_2 : sc.innings_1;
  const creaseBar = $("crease-bar");
  const tiles = [];
  if (activeInn?.striker) {
    const s = activeInn.striker;
    tiles.push(`
      <div class="crease-tile striker">
        <div><span class="crease-role">Striker *</span><span class="crease-name">${escapeHtml(s.name)}</span></div>
        <span class="crease-stat">${s.runs} (${s.balls})</span>
      </div>`);
  }
  if (activeInn?.non_striker) {
    const ns = activeInn.non_striker;
    tiles.push(`
      <div class="crease-tile">
        <div><span class="crease-role">Non-Striker</span><span class="crease-name">${escapeHtml(ns.name)}</span></div>
        <span class="crease-stat">${ns.runs} (${ns.balls})</span>
      </div>`);
  }
  if (activeInn?.current_bowler) {
    const bw = activeInn.current_bowler;
    tiles.push(`
      <div class="crease-tile">
        <div><span class="crease-role">Bowler</span><span class="crease-name">${escapeHtml(bw.name)}</span></div>
        <span class="crease-stat">${bw.wickets}-${bw.runs} (${escapeHtml(bw.overs)})</span>
      </div>`);
  }
  if (tiles.length) {
    creaseBar.hidden = false;
    creaseBar.innerHTML = tiles.join("");
  } else {
    creaseBar.hidden = true;
  }

  // Recent ball pills
  const recent = activeInn?.recent_balls || [];
  const strip = $("recent-balls");
  if (!recent.length) {
    strip.innerHTML = '<span class="empty-state" style="padding:0;">Waiting for first delivery…</span>';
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

  // Enable innings 2 tab once available
  const hasInn2 = Boolean(sc.innings_2);
  $("sc-inn2-btn").disabled = !hasInn2;
  if (state.selectedInnings === 2 && !hasInn2) state.selectedInnings = 1;
  renderScorecardTable();
  updatePredictionTarget(activeInn, sc.current_innings);
}

function renderScorecardTable() {
  const sc = state.scorecard;
  if (!sc) return;
  $("sc-inn1-btn").className = state.selectedInnings === 1 ? "btn-sm btn-accent" : "btn-sm";
  $("sc-inn2-btn").className = state.selectedInnings === 2 ? "btn-sm btn-accent" : "btn-sm";
  const inn = state.selectedInnings === 2 && sc.innings_2 ? sc.innings_2 : sc.innings_1;
  if (!inn || (!inn.batters.length && !inn.bowlers.length)) {
    $("scorecard-body").innerHTML = '<div class="empty-state">No deliveries bowled in this innings yet.</div>';
    return;
  }

  const batRows = inn.batters
    .map(
      (b) => `
      <tr>
        <td>
          <strong>${escapeHtml(b.name)}</strong>${b.out ? "" : " *"}
          <span class="dismissal">${escapeHtml(b.dismissal)}</span>
        </td>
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
    ? inn.fall_of_wickets
        .map((w) => `${w.wicket}-${w.score} (${escapeHtml(w.batter)}, ${escapeHtml(w.overs)})`)
        .join(" · ")
    : "None";

  const manhattanSvg = renderManhattanSvg(inn.overs_breakdown || [], inn.max_overs || 6);

  $("scorecard-body").innerHTML = `
    <div class="section-label">${escapeHtml(inn.batting_team_name)} · ${inn.runs}/${inn.wickets} (${escapeHtml(inn.overs)})</div>
    <table class="data-table">
      <thead><tr><th>Batter</th><th class="num">R</th><th class="num">B</th><th class="num">4s</th><th class="num">6s</th><th class="num">SR</th></tr></thead>
      <tbody>${batRows}</tbody>
    </table>
    <div style="font-size:0.74rem;color:var(--text-muted);margin-top:8px;">
      Extras: <strong>${inn.extras}</strong> (wd ${inn.extras_breakdown.wide}, nb ${inn.extras_breakdown["no-ball"]}, b ${inn.extras_breakdown.bye}, lb ${inn.extras_breakdown["leg-bye"]})
    </div>
    ${manhattanSvg}
    <div class="section-label" style="margin-top:14px;">Bowling · ${escapeHtml(inn.bowling_team_name)}</div>
    <table class="data-table">
      <thead><tr><th>Bowler</th><th class="num">O</th><th class="num">R</th><th class="num">W</th><th class="num">Econ</th></tr></thead>
      <tbody>${bowlRows}</tbody>
    </table>
    <div class="section-label" style="margin-top:12px;">Fall of Wickets</div>
    <div style="font-size:0.75rem;color:var(--text-muted);">${fowText}</div>
  `;
}

function renderManhattanSvg(overs, maxOvers) {
  if (!overs.length) return "";
  const w = 360;
  const h = 112;
  const padL = 24;
  const padB = 22;
  const padT = 16;
  const plotW = w - padL - 10;
  const plotH = h - padB - padT;
  const slots = Math.max(maxOvers, overs.length);
  const maxRuns = Math.max(12, ...overs.map((o) => o.runs));
  const barW = Math.min(34, (plotW / slots) * 0.62);
  const stepX = plotW / slots;

  const bars = overs
    .map((o, i) => {
      const x = padL + i * stepX + (stepX - barW) / 2;
      const bh = Math.max(4, (o.runs / maxRuns) * plotH);
      const y = padT + (plotH - bh);
      const fill = o.bucket === "11+" ? "#38bdf8" : o.bucket === "6-10" ? "#10b981" : "#64748b";
      const hasWkt = (o.events || []).includes("W");
      const wktDot = hasWkt
        ? `<circle cx="${(x + barW / 2).toFixed(1)}" cy="${Math.max(7, y - 8).toFixed(1)}" r="3.5" fill="#ef4444" />`
        : "";
      return `
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="4" fill="${fill}" opacity="0.9">
          <title>Over ${o.over}: ${o.runs} runs (${o.bucket})</title>
        </rect>
        <text x="${(x + barW / 2).toFixed(1)}" y="${(h - 7).toFixed(1)}" text-anchor="middle" fill="#94a3b8" font-size="9">Ov ${o.over}</text>
        <text x="${(x + barW / 2).toFixed(1)}" y="${(y - 2).toFixed(1)}" text-anchor="middle" fill="#f8fafc" font-size="9" font-weight="700">${hasWkt ? "" : o.runs}</text>
        ${wktDot}`;
    })
    .join("");

  return `
    <div class="manhattan-wrap">
      <div class="manhattan-title">
        <span>Over-by-Over Runs</span>
        <span><span style="color:#64748b">■</span> 0-5 &nbsp; <span style="color:#10b981">■</span> 6-10 &nbsp; <span style="color:#38bdf8">■</span> 11+ &nbsp; <span style="color:#ef4444">●</span> Wkt</span>
      </div>
      <svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Over by over runs chart">
        <line x1="${padL}" y1="${padT + plotH}" x2="${w - 8}" y2="${padT + plotH}" stroke="rgba(148,163,184,0.28)" stroke-width="1" />
        <text x="${padL - 5}" y="${padT + 6}" text-anchor="end" fill="#64748b" font-size="8">${maxRuns}</text>
        <text x="${padL - 5}" y="${padT + plotH}" text-anchor="end" fill="#64748b" font-size="8">0</text>
        ${bars}
      </svg>
    </div>`;
}

function renderFeed() {
  const list = $("feed-list");
  $("feed-count").textContent = `${state.balls.length} balls`;
  if (!state.balls.length) {
    list.innerHTML = '<div class="empty-state">Waiting for the first ball from the live simulator…</div>';
    return;
  }
  const latest = [...state.balls].reverse().slice(0, 60);
  list.innerHTML = latest
    .map((b) => {
      const info = ballBadgeInfo(b);
      const cls = b.is_wicket ? "wicket" : b.batter_runs >= 4 ? "boundary" : "";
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
  if (!state.summaries.length) {
    banner.hidden = true;
    return;
  }
  const latest = state.summaries[state.summaries.length - 1];
  banner.hidden = false;
  $("summary-title").textContent = `AI Innings ${latest.innings} Summary — ${latest.score_summary}`;
  $("summary-list").innerHTML = (latest.highlights || [])
    .map((h) => `<li>${escapeHtml(h)}</li>`)
    .join("");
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
    label.textContent = "Innings ending soon…";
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
  if (!state.user || !state.myPredictions.length) {
    box.innerHTML = "";
    return;
  }
  box.innerHTML = state.myPredictions
    .slice(0, 5)
    .map((p) => {
      const tagCls = p.status === "pending" ? "tag-pending" : `tag-${p.outcome}`;
      const label =
        p.status === "pending"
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
    box.innerHTML = '<div class="empty-state">No predictions scored yet. Predict the next over!</div>';
    return;
  }
  const rows = state.leaderboard
    .map(
      (e, i) => `
      <tr>
        <td class="num">${i + 1}</td>
        <td><strong>${escapeHtml(e.name)}</strong></td>
        <td class="num">${e.exact_hits}</td>
        <td class="num">${e.close_hits}</td>
        <td class="num"><strong>${e.points}</strong></td>
      </tr>`
    )
    .join("");
  box.innerHTML = `
    <table class="data-table">
      <thead><tr><th class="num">#</th><th>Fan</th><th class="num">Exact</th><th class="num">Close</th><th class="num">Pts</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function renderChat() {
  const box = $("chat-list");
  if (!state.chat.length) {
    box.innerHTML = '<div class="empty-state">No messages yet. Say hello to the match room!</div>';
    return;
  }
  box.innerHTML = state.chat
    .map((m) => {
      const t = m._optimistic
        ? "Sending…"
        : new Date((m.created_at || Date.now() / 1000) * 1000).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          });
      const roleClass = m.user_role === "admin" ? "role-admin" : "";
      const optClass = m._optimistic ? "optimistic" : "";
      return `
        <div class="chat-msg ${optClass}">
          <div class="chat-msg-head">
            <strong class="${roleClass}">${escapeHtml(m.user_name)}${m.user_role === "admin" ? " (Admin)" : ""}</strong>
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
    localStorage.setItem(
      SNAPSHOT_KEY,
      JSON.stringify({ scorecard: state.scorecard, lastSeq: state.lastSeq, savedAt: Date.now() })
    );
  } catch (err) {
    // Fallback to offline snapshot if network failed
    const snap = safeJsonParse(localStorage.getItem(SNAPSHOT_KEY));
    if (snap?.scorecard) {
      state.scorecard = snap.scorecard;
      state.lastSeq = snap.lastSeq || state.lastSeq;
      renderScoreboard(state.scorecard);
    }
  }
}

async function loadInitialData() {
  await Promise.allSettled([
    refreshMatchDetail(),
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

async function loadMyPredictions() {
  if (!state.token) {
    state.myPredictions = [];
    renderMyPredictions();
    return;
  }
  try {
    const data = await apiFetch(`/api/matches/${MATCH_ID}/predictions/me`);
    state.myPredictions = data.predictions || [];
    renderMyPredictions();
  } catch {
    // ignore
  }
}

/* ---------------- WebSocket + Reconnect Replay ---------------- */
function wsUrl() {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/ws?matchId=${encodeURIComponent(MATCH_ID)}&since=${state.lastSeq}`;
}

function connectWS() {
  if (state.ws && (state.ws.readyState === WebSocket.OPEN || state.ws.readyState === WebSocket.CONNECTING)) {
    return;
  }
  setConnStatus("reconnecting", state.reconnectAttempt > 0 ? `Replaying from #${state.lastSeq}…` : "Connecting…");
  const ws = new WebSocket(wsUrl());
  state.ws = ws;

  ws.onopen = () => {
    state.reconnectAttempt = 0;
    setConnStatus("live", "LIVE");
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

      // Visual flash for wickets & boundaries
      const hero = $("hero-card");
      if (msg.is_wicket) {
        hero.classList.remove("flash-wicket");
        void hero.offsetWidth;
        hero.classList.add("flash-wicket");
      } else if (msg.batter_runs >= 4) {
        hero.classList.remove("flash-boundary");
        void hero.offsetWidth;
        hero.classList.add("flash-boundary");
      }
      refreshMatchDetail();
      return;
    }

    if (msg.type === "commentary") {
      const target = state.balls.find((b) => b.seq === msg.seq);
      if (target) {
        target.commentary = msg.commentary;
        renderFeed();
      }
      return;
    }

    if (msg.type === "chat") {
      if (!state.chat.some((c) => c.id === msg.id)) {
        // Reconcile optimistic placeholder from this same user & text if WS arrives before HTTP response
        const optIdx = state.chat.findIndex(
          (c) => c._optimistic && c.user_id === msg.user_id && c.text === msg.text
        );
        if (optIdx !== -1) {
          state.chat[optIdx] = msg;
        } else {
          state.chat.push(msg);
        }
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
      toast(
        `Over ${msg.over} done: ${msg.actual_runs} runs (${msg.actual_bucket}). ${msg.scored_count} prediction(s) scored!`,
        "info"
      );
      loadMyPredictions();
      return;
    }

    if (msg.type === "innings_summary") {
      state.summaries = [...state.summaries.filter((s) => s.innings !== msg.innings), msg];
      renderSummaries();
      toast(`AI Summary ready for Innings ${msg.innings}!`, "info");
      return;
    }

    if (msg.type === "wicket_alert") {
      toast(`${msg.title} — ${msg.body}`, "wicket", 5500);
      if (state.alertsEnabled && "Notification" in window && Notification.permission === "granted") {
        try {
          new Notification(msg.title, { body: msg.body, icon: "/icon.svg", tag: "krikbuzz-wicket" });
        } catch {
          // ignore
        }
      }
      return;
    }

    if (msg.type === "cycle_reset") {
      state.balls = [];
      state.summaries = [];
      state.selectedInnings = 1;
      renderFeed();
      renderSummaries();
      refreshMatchDetail();
      loadMyPredictions();
      toast("New live match cycle started!", "info");
      return;
    }

    if (msg.type === "sync") {
      $("viewers-count").textContent = `${msg.viewers || 1} watching`;
      if (msg.replayed_count > 0 && state.seenSeqs.size > msg.replayed_count) {
        toast(`Caught up ${msg.replayed_count} missed ball(s) in order!`, "info");
      }
      return;
    }
  };

  ws.onclose = () => {
    state.ws = null;
    if (!navigator.onLine) {
      setConnStatus("offline", "Offline");
      return;
    }
    setConnStatus("reconnecting", "Reconnecting…");
    const delay = Math.min(8000, 600 * Math.pow(1.6, state.reconnectAttempt++));
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = setTimeout(connectWS, delay);
  };

  ws.onerror = () => {
    ws.close();
  };
}

/* ---------------- Auth Modal ---------------- */
function openAuthModal(mode = "login") {
  state.authMode = mode;
  $("tab-login").className = mode === "login" ? "active" : "";
  $("tab-signup").className = mode === "signup" ? "active" : "";
  $("tab-login").setAttribute("aria-selected", String(mode === "login"));
  $("tab-signup").setAttribute("aria-selected", String(mode === "signup"));
  $("field-name").hidden = mode === "login";
  $("auth-submit-btn").textContent = mode === "login" ? "Log in" : "Create fan account";
  hideInline($("auth-error"));
  $("auth-modal").hidden = false;
  setTimeout(() => (mode === "signup" ? $("auth-name") : $("auth-email")).focus(), 30);
}

function closeAuthModal() {
  $("auth-modal").hidden = true;
}

function saveSession(token, user) {
  state.token = token;
  state.user = user;
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  renderAuthUI();
  loadMyPredictions();
}

function clearSession() {
  state.token = "";
  state.user = null;
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  renderAuthUI();
  loadMyPredictions();
}

/* ---------------- Event Listeners ---------------- */
function wireEvents() {
  // Mobile tab navigation
  document.querySelectorAll(".mobile-nav button").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.nav;
      state.activeTab = tab;
      document.querySelectorAll(".mobile-nav button").forEach((b) => b.classList.toggle("active", b === btn));
      document.querySelectorAll(".panel").forEach((panel) => {
        panel.classList.toggle("mobile-hidden", panel.dataset.tab !== tab);
      });
    });
  });

  // Scorecard innings switch
  $("sc-inn1-btn").addEventListener("click", () => {
    state.selectedInnings = 1;
    renderScorecardTable();
  });
  $("sc-inn2-btn").addEventListener("click", () => {
    if (!$("sc-inn2-btn").disabled) {
      state.selectedInnings = 2;
      renderScorecardTable();
    }
  });

  // Demo credential quick-fill buttons for reviewers
  $("fill-fan-btn").addEventListener("click", () => {
    openAuthModal("login");
    $("auth-email").value = "fan@krikbuzz.live";
    $("auth-password").value = "Fan@Krikbuzz2026";
  });
  $("fill-admin-btn").addEventListener("click", () => {
    openAuthModal("login");
    $("auth-email").value = "admin@krikbuzz.live";
    $("auth-password").value = "Admin@Krikbuzz2026";
  });

  // Reviewer Guide & live telemetry modal
  const openReviewerModal = async () => {
    $("reviewer-modal").hidden = false;
    try {
      const h = await apiFetch("/api/health");
      $("telemetry-grid").innerHTML = `
        <div class="telemetry-tile"><span class="k">API Status</span><span class="v">${escapeHtml(h.status)}</span></div>
        <div class="telemetry-tile"><span class="k">Instance ID</span><span class="v">${escapeHtml(h.instance_id || "single")}</span></div>
        <div class="telemetry-tile"><span class="k">Database</span><span class="v">${escapeHtml(h.db_mode || "sqlite-wal")}</span></div>
        <div class="telemetry-tile"><span class="k">Redis Pub/Sub</span><span class="v">${h.redis_pubsub ? "active" : "in-process"}</span></div>
        <div class="telemetry-tile"><span class="k">LLM Provider</span><span class="v">${escapeHtml(h.llm_provider || "deterministic")}</span></div>
        <div class="telemetry-tile"><span class="k">WS Clients</span><span class="v">${escapeHtml(h.ws_connections ?? 0)} live</span></div>
      `;
    } catch (err) {
      $("telemetry-grid").innerHTML = `<div class="inline-msg error">Failed to read telemetry: ${escapeHtml(err.message)}</div>`;
    }
  };
  $("reviewer-open-btn").addEventListener("click", openReviewerModal);
  $("reviewer-close-btn").addEventListener("click", () => {
    $("reviewer-modal").hidden = true;
  });
  $("reviewer-modal").addEventListener("click", (e) => {
    if (e.target === $("reviewer-modal")) $("reviewer-modal").hidden = true;
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("reviewer-modal").hidden) $("reviewer-modal").hidden = true;
  });

  // Auth modal
  $("auth-open-btn").addEventListener("click", () => openAuthModal("login"));
  $("auth-close-btn").addEventListener("click", closeAuthModal);
  $("logout-btn").addEventListener("click", () => {
    clearSession();
    toast("Signed out", "info");
  });
  $("tab-login").addEventListener("click", () => openAuthModal("login"));
  $("tab-signup").addEventListener("click", () => openAuthModal("signup"));
  $("auth-modal").addEventListener("click", (e) => {
    if (e.target === $("auth-modal")) closeAuthModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("auth-modal").hidden) closeAuthModal();
  });

  $("auth-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    hideInline($("auth-error"));
    const email = $("auth-email").value.trim();
    const password = $("auth-password").value;
    const name = $("auth-name").value.trim();

    if (state.authMode === "signup" && !name) {
      showInline($("auth-error"), "Please enter your display name.");
      return;
    }
    if (!email || !email.includes("@")) {
      showInline($("auth-error"), "Please enter a valid email address.");
      return;
    }
    if (password.length < 6) {
      showInline($("auth-error"), "Password must be at least 6 characters.");
      return;
    }

    $("auth-submit-btn").disabled = true;
    try {
      const path = state.authMode === "signup" ? "/api/auth/signup" : "/api/auth/login";
      const payload = state.authMode === "signup" ? { email, password, name } : { email, password };
      const data = await apiFetch(path, { method: "POST", body: JSON.stringify(payload) });
      saveSession(data.token, data.user);
      closeAuthModal();
      $("auth-form").reset();
      toast(`Welcome, ${data.user.name}!`, "info");
    } catch (err) {
      showInline($("auth-error"), err.message);
    } finally {
      $("auth-submit-btn").disabled = false;
    }
  });

  // Predictions
  document.querySelectorAll(".bucket-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.selectedBucket = btn.dataset.bucket;
      document.querySelectorAll(".bucket-btn").forEach((b) => b.classList.toggle("selected", b === btn));
      updatePredSubmitState();
    });
  });

  $("pred-submit-btn").addEventListener("click", async () => {
    hideInline($("pred-msg"));
    if (!state.user) {
      openAuthModal("login");
      return;
    }
    const label = $("pred-next-label");
    const innings = Number(label.dataset.innings);
    const over = Number(label.dataset.over);
    if (!innings || !over || !state.selectedBucket) return;

    $("pred-submit-btn").disabled = true;
    try {
      await apiFetch(`/api/matches/${MATCH_ID}/predictions`, {
        method: "POST",
        body: JSON.stringify({ innings, over, bucket: state.selectedBucket }),
      });
      showInline($("pred-msg"), `Locked ${state.selectedBucket} runs for Inn ${innings}, Over ${over}!`, "success");
      await loadMyPredictions();
    } catch (err) {
      showInline($("pred-msg"), err.message, "error");
    } finally {
      updatePredSubmitState();
    }
  });

  // Fan chat (optimistic UI with automatic rollback on HTTP 422 / 429 / network failure)
  $("chat-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    hideInline($("chat-msg"));
    if (!state.user) {
      openAuthModal("login");
      return;
    }
    const text = $("chat-input").value.trim();
    if (!text) {
      showInline($("chat-msg"), "Type a message first.");
      return;
    }

    const tempId = `opt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const optimisticMsg = {
      type: "chat",
      id: tempId,
      user_id: state.user.id,
      user_name: state.user.name,
      user_role: state.user.role,
      text,
      created_at: Date.now() / 1000,
      _optimistic: true,
    };
    state.chat.push(optimisticMsg);
    renderChat();
    $("chat-input").value = "";
    $("chat-send-btn").disabled = true;

    try {
      const data = await apiFetch(`/api/matches/${MATCH_ID}/chat`, {
        method: "POST",
        body: JSON.stringify({ text }),
      });
      const confirmed = data.message;
      const optIdx = state.chat.findIndex((c) => c.id === tempId);
      if (state.chat.some((c) => c.id === confirmed.id)) {
        if (optIdx !== -1) state.chat.splice(optIdx, 1);
      } else if (optIdx !== -1) {
        state.chat[optIdx] = confirmed;
      } else {
        state.chat.push(confirmed);
      }
      renderChat();
    } catch (err) {
      // Roll back optimistic bubble on 422 (AI moderation), 429 (rate limit), or error
      state.chat = state.chat.filter((c) => c.id !== tempId);
      renderChat();
      $("chat-input").value = text;
      showInline($("chat-msg"), err.message, "error");
    } finally {
      $("chat-send-btn").disabled = false;
    }
  });

  // Ask the Match
  async function submitAsk(questionText) {
    hideInline($("ask-msg"));
    const question = questionText.trim();
    if (!question) {
      showInline($("ask-msg"), "Enter a question about the match.");
      return;
    }
    $("ask-send-btn").disabled = true;
    try {
      const data = await apiFetch(`/api/matches/${MATCH_ID}/ask`, {
        method: "POST",
        body: JSON.stringify({ question }),
      });
      const hist = $("ask-history");
      if (hist.querySelector(".empty-state")) hist.innerHTML = "";
      const item = document.createElement("div");
      item.innerHTML = `
        <div class="ask-q">Q: ${escapeHtml(question)}</div>
        <div class="ask-a ${data.refused ? "refused" : ""}">
          ${escapeHtml(data.answer)}
          <div class="ask-meta">${data.refused ? "Refused — outside stored data" : `Verified DB facts · ${escapeHtml(data.provider || "grounded")}`}</div>
        </div>`;
      hist.appendChild(item);
      hist.scrollTop = hist.scrollHeight;
      $("ask-input").value = "";
    } catch (err) {
      showInline($("ask-msg"), err.message, "error");
    } finally {
      $("ask-send-btn").disabled = false;
    }
  }

  $("ask-form").addEventListener("submit", (e) => {
    e.preventDefault();
    submitAsk($("ask-input").value);
  });

  document.querySelectorAll(".ask-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      $("ask-input").value = chip.dataset.q;
      submitAsk(chip.dataset.q);
    });
  });

  // Bonus: Voice "Ask the match" (Web Speech API)
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const voiceBtn = $("voice-btn");
  if (!SpeechRec) {
    voiceBtn.title = "Voice input not supported in this browser";
    voiceBtn.disabled = true;
  } else {
    const rec = new SpeechRec();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onstart = () => {
      voiceBtn.classList.add("listening");
      voiceBtn.textContent = "…";
    };
    rec.onend = () => {
      voiceBtn.classList.remove("listening");
      voiceBtn.textContent = "Mic";
    };
    rec.onresult = (event) => {
      const spoken = event.results?.[0]?.[0]?.transcript || "";
      if (spoken) {
        $("ask-input").value = spoken;
        submitAsk(spoken);
      }
    };
    rec.onerror = () => {
      showInline($("ask-msg"), "Could not capture voice input. Try typing your question.");
    };
    voiceBtn.addEventListener("click", () => {
      try {
        rec.start();
      } catch {
        // already listening
      }
    });
  }

  // Bonus: Push notification alerts toggle (wires VAPID Web Push when configured + Notification API fallback)
  function urlBase64ToUint8Array(base64String) {
    const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    const rawData = atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
    return outputArray;
  }

  $("push-btn").addEventListener("click", async () => {
    if (!("Notification" in window)) {
      toast("Browser notifications not supported on this device.", "warn");
      return;
    }
    if (state.alertsEnabled) {
      state.alertsEnabled = false;
      $("push-btn").setAttribute("aria-pressed", "false");
      $("push-btn").textContent = "Alerts";
      toast("Wicket alerts muted.", "info");
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm !== "granted") {
      toast("Notification permission denied. In-app wicket banners remain active.", "warn");
      return;
    }
    // Subscribe to Web Push API if VAPID public key is configured on the server
    if ("serviceWorker" in navigator && "PushManager" in window) {
      try {
        const { public_key } = await apiFetch("/api/push/public-key");
        if (public_key) {
          const reg = await navigator.serviceWorker.ready;
          const sub =
            (await reg.pushManager.getSubscription()) ||
            (await reg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: urlBase64ToUint8Array(public_key),
            }));
          await apiFetch("/api/push/subscribe", {
            method: "POST",
            body: JSON.stringify(sub.toJSON()),
          });
        }
      } catch {
        // Gracefully fall back to live WS Notification API
      }
    }
    state.alertsEnabled = true;
    $("push-btn").setAttribute("aria-pressed", "true");
    $("push-btn").textContent = "Alerts On";
    toast("Wicket push alerts enabled!", "info");
  });

  // Live reconnect/replay demonstration button
  $("reconnect-demo-btn").addEventListener("click", () => {
    if (!state.ws) {
      connectWS();
      return;
    }
    const prevSeq = state.lastSeq;
    toast(`Dropping socket at seq #${prevSeq} for 3.5s to test replay…`, "warn", 3500);
    setConnStatus("reconnecting", `Paused at #${prevSeq}…`);
    state.ws.onclose = null;
    state.ws.close();
    state.ws = null;
    setTimeout(() => connectWS(), 3500);
  });

  // Admin simulator controls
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
        const res = await apiFetch(`/api/matches/${MATCH_ID}/simulate`, {
          method: "POST",
          body: JSON.stringify(payload),
        });
        if (action === "toggle") {
          state.simRunning = res.status === "started";
          $("sim-toggle-btn").textContent = state.simRunning ? "Pause Auto" : "Resume Auto";
          toast(`Auto simulator ${state.simRunning ? "resumed" : "paused"}`, "info");
        }
      } catch (err) {
        toast(err.message, "warn");
      }
    });
  });

  // Online / Offline listeners
  window.addEventListener("offline", () => {
    $("offline-banner").hidden = false;
    setConnStatus("offline", "Offline");
  });
  window.addEventListener("online", () => {
    $("offline-banner").hidden = true;
    connectWS();
    refreshMatchDetail();
  });

  // Periodic keepalive
  setInterval(() => {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
      state.ws.send("ping");
    }
  }, 25000);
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

/* ---------------- Boot ---------------- */
async function boot() {
  renderAuthUI();
  wireEvents();

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }

  $("offline-banner").hidden = navigator.onLine;
  await validateSessionOnBoot();
  await loadInitialData();
  connectWS();
}

boot();
