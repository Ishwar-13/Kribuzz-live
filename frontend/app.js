/* =========================================================================
   Krikbuzz Live — Broadcast Stadium Edition Client
   Realtime WS Replay · Win Probability · Worm + Manhattan Charts · Audio SFX
   Reactions · Optimistic Chat Rollback · Offline PWA · Web Push · Voice AI
   ========================================================================= */

const MATCH_ID = "demo";
const SNAPSHOT_KEY = "krikbuzz_scorecard_snapshot_v1";
const TOKEN_KEY = "krikbuzz_token";
const USER_KEY = "krikbuzz_user";
const THEME_KEY = "krikbuzz_theme_v2";

const THEMES = [
  { id: "stadium-emerald", name: "Stadium Emerald", cat: "dark", mode: "dark", swatches: ["#050a0e", "#0ea5e9", "#f59e0b", "#22c55e"], desc: "Floodlit emerald-carbon · BLR vs MUM" },
  { id: "sofascore-obsidian", name: "Sofascore Neon", cat: "dark", mode: "dark", swatches: ["#0b0d14", "#141824", "#3b82f6", "#00e676"], desc: "Data-analyst obsidian & neon mint" },
  { id: "espn-midnight", name: "Midnight Editorial", cat: "dark", mode: "dark", swatches: ["#0a101d", "#111b2e", "#00a3e0", "#f97316"], desc: "Deep navy ESPNcricinfo night vibe" },
  { id: "ipl-gold", name: "Championship Gold", cat: "dark", mode: "dark", swatches: ["#0d0718", "#170f2b", "#fbbf24", "#8b5cf6"], desc: "Royal indigo & IPL trophy gold" },
  { id: "oled-carbon", name: "True OLED Black", cat: "dark", mode: "dark", swatches: ["#000000", "#121215", "#38bdf8", "#22c55e"], desc: "Pure pitch black battery saver" },
  { id: "cyber-pulse", name: "Cyber Arena", cat: "dark", mode: "dark", swatches: ["#070514", "#110c2a", "#22d3ee", "#e879f9"], desc: "Electric cyan & magenta esports" },
  { id: "crimson-clash", name: "Blood & Fire", cat: "dark", mode: "dark", swatches: ["#110709", "#1d0c10", "#f43f5e", "#fbbf24"], desc: "Intense scarlet rivalry night" },
  { id: "sapphire-tv", name: "Sapphire TV", cat: "dark", mode: "dark", swatches: ["#041024", "#081c3c", "#38bdf8", "#fb923c"], desc: "Classic Star Sports cobalt & orange" },
  { id: "monochrome-pro", name: "Swiss Mono Pro", cat: "dark", mode: "dark", swatches: ["#09090b", "#18181b", "#fafafa", "#22c55e"], desc: "Minimal architectural zinc & live green" },
  { id: "aurora-teal", name: "Aurora Glass", cat: "dark", mode: "dark", swatches: ["#041517", "#092428", "#2dd4bf", "#38bdf8"], desc: "Frosted seafoam teal & glacier sky" },
  { id: "retro-scoreboard", name: "Floodlight Retro", cat: "dark", mode: "dark", swatches: ["#120e0a", "#221911", "#fbbf24", "#84cc16"], desc: "LED amber matrix scoreboard digits" },
  { id: "high-contrast-dark", name: "High Contrast AAA", cat: "dark", mode: "dark", swatches: ["#000000", "#ffffff", "#00e5ff", "#ffff00"], desc: "Accessible low-vision dark mode" },
  { id: "cricbuzz-day", name: "Cricbuzz Crisp Day", cat: "light", mode: "light", swatches: ["#f1f5f4", "#ffffff", "#009270", "#0284c7"], desc: "Fast daylight emerald scannability" },
  { id: "lords-classic", name: "Lord's Pavilion", cat: "light", mode: "light", swatches: ["#f8f6ef", "#ffffff", "#14532d", "#881337"], desc: "Heritage ivory, forest & maroon" },
  { id: "sky-daylight", name: "Sky Sports Day", cat: "light", mode: "light", swatches: ["#eef2f8", "#ffffff", "#0284c7", "#ea580c"], desc: "Crisp ice-white broadcast blue" },
  { id: "solar-sand", name: "Test Match Linen", cat: "light", mode: "light", swatches: ["#f5f0e6", "#fffbf4", "#b45309", "#0369a1"], desc: "Warm low-glare daylight sand" },
  { id: "high-contrast-light", name: "Sunlight AAA", cat: "light", mode: "light", swatches: ["#ffffff", "#000000", "#0044cc", "#007722"], desc: "Maximum outdoor stadium contrast" },
  { id: "compact-ticker", name: "Compact Pro Ticker", cat: "layout", mode: "dark", swatches: ["#080d12", "#111b24", "#22c55e", "#38bdf8"], desc: "High-density Flashscore table rows" },
  { id: "minimal-zen", name: "Zen Editorial", cat: "layout", mode: "dark", swatches: ["#0f1419", "#151c24", "#58a6ff", "#3fb950"], desc: "Airy generous rounded reading mode" },
  { id: "broadcast-cinema", name: "Broadcast Cinema", cat: "layout", mode: "dark", swatches: ["#03060c", "#090f1d", "#00c2ff", "#ffb800"], desc: "Extra-large TV lower-third scorebug" },
];

const DEFAULT_THEME = "cricbuzz-day";
let activeThemeFilter = "all";
let lastScoreKey = "";

function applyTheme(themeId) {
  const t = THEMES.find((x) => x.id === themeId) || THEMES.find((x) => x.id === DEFAULT_THEME) || THEMES[0];
  document.documentElement.setAttribute("data-theme", t.id);
  document.documentElement.setAttribute("data-theme-mode", t.mode);
  localStorage.setItem(THEME_KEY, t.id);
  if ($("theme-grid")) renderThemeGrid();
}

function renderThemeGrid() {
  const grid = $("theme-grid");
  if (!grid) return;
  const current = localStorage.getItem(THEME_KEY) || DEFAULT_THEME;
  const list = activeThemeFilter === "all" ? THEMES : THEMES.filter((t) => t.cat === activeThemeFilter);
  grid.innerHTML = list
    .map(
      (t) => `
      <button type="button" class="theme-card ${t.id === current ? "active" : ""}" data-theme-id="${t.id}">
        <div class="theme-swatches">${t.swatches.map((c) => `<span style="background:${c}"></span>`).join("")}</div>
        <div class="theme-name">
          <span>${escapeHtml(t.name)}</span>
          <span class="theme-tag">${t.id === current ? "ON" : t.cat}</span>
        </div>
        <div class="theme-desc">${escapeHtml(t.desc)}</div>
      </button>`
    )
    .join("");
  grid.querySelectorAll("[data-theme-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      applyTheme(btn.dataset.themeId);
      toast(`Theme switched: ${THEMES.find((x) => x.id === btn.dataset.themeId)?.name}`, "info", 2200);
    });
  });
}

function updateTicker(sc) {
  const track = $("ticker-track");
  if (!track || !sc) return;
  const cur = sc.current_score;
  const activeInn = sc.current_innings === 2 && sc.innings_2 ? sc.innings_2 : sc.innings_1;
  const items = [
    `${sc.title}: ${cur.team} ${cur.runs}/${cur.wickets} (${cur.overs} ov) · CRR ${Number(cur.run_rate).toFixed(2)}`,
    activeInn?.top_scorer ? `Top Batter: ${activeInn.top_scorer.name} ${activeInn.top_scorer.runs}(${activeInn.top_scorer.balls})` : "Opening spell underway",
    activeInn?.best_bowler ? `Top Bowler: ${activeInn.best_bowler.name} ${activeInn.best_bowler.wickets}/${activeInn.best_bowler.runs} (${activeInn.best_bowler.overs})` : "First over in progress",
    `Boundaries: ${activeInn?.fours || 0} fours · ${activeInn?.sixes || 0} sixes · ${activeInn?.dots || 0} dot balls`,
    cur.target != null ? `Chase: Need ${cur.runs_needed} off ${cur.balls_remaining} balls (RRR ${cur.required_rate})` : `Powerplay: ${activeInn?.powerplay_runs || 0} runs`,
    `Try 20 UI/UX presets via Themes (20) in topbar`,
  ];
  const html = items.map((t) => `<span class="ticker-item">${escapeHtml(t)}<span class="ticker-sep">•</span></span>`).join("");
  // Duplicate once for seamless infinite CSS translate3d(-50%) scrolling
  track.innerHTML = html + html;
}

function renderOutcomeBar(inn) {
  const total = Math.max(1, inn.legal_balls || 1);
  const wkts = inn.wickets || 0;
  const fours = inn.fours || 0;
  const sixes = inn.sixes || 0;
  const dots = inn.dots || 0;
  const others = Math.max(0, total - wkts - fours - sixes - dots);
  const pct = (n) => ((n / total) * 100).toFixed(1);
  return `
    <div class="outcome-bar-wrap" aria-label="Ball outcome distribution">
      <div class="manhattan-title" style="margin-bottom:4px;"><span>Ball Outcome Mix</span><span>${total} legal balls</span></div>
      <div class="outcome-bar">
        <div class="outcome-seg dots" style="width:${pct(dots)}%" title="Dots: ${dots}"></div>
        <div class="outcome-seg run" style="width:${pct(others)}%" title="1s/2s/3s: ${others}"></div>
        <div class="outcome-seg fours" style="width:${pct(fours)}%" title="Fours: ${fours}"></div>
        <div class="outcome-seg sixes" style="width:${pct(sixes)}%" title="Sixes: ${sixes}"></div>
        <div class="outcome-seg wkts" style="width:${pct(wkts)}%" title="Wickets: ${wkts}"></div>
      </div>
      <div class="outcome-legend tabular">
        <span><b style="color:#94a3b8">●</b> ${dots} Dots</span>
        <span><b style="color:#22c55e">●</b> ${others} 1–3s</span>
        <span><b style="color:#fbbf24">●</b> ${fours} 4s</span>
        <span><b style="color:#a78bfa">●</b> ${sixes} 6s</span>
        <span><b style="color:#f43f5e">●</b> ${wkts} Wkts</span>
      </div>
    </div>`;
}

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
  soundEnabled: false,
  activeTab: "feed",
  audioCtx: null,
  momentTimer: null,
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

/* ---------------- Synthesized Stadium SFX (Web Audio API) ---------------- */
function ensureAudioCtx() {
  if (!state.audioCtx && (window.AudioContext || window.webkitAudioContext)) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    state.audioCtx = new Ctx();
  }
  if (state.audioCtx && state.audioCtx.state === "suspended") {
    state.audioCtx.resume().catch(() => {});
  }
  return state.audioCtx;
}

function playTone(freq, duration, type = "sine", gainVal = 0.08, delay = 0) {
  const ctx = ensureAudioCtx();
  if (!ctx) return;
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(gainVal, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

function playSfx(kind) {
  if (!state.soundEnabled) return;
  if (kind === "six") {
    playTone(523.25, 0.25, "triangle", 0.09, 0);
    playTone(659.25, 0.28, "triangle", 0.09, 0.08);
    playTone(783.99, 0.38, "triangle", 0.1, 0.16);
  } else if (kind === "four") {
    playTone(440, 0.16, "triangle", 0.08, 0);
    playTone(587.33, 0.22, "triangle", 0.08, 0.07);
  } else if (kind === "wicket") {
    playTone(220, 0.26, "sawtooth", 0.07, 0);
    playTone(146.83, 0.42, "sawtooth", 0.07, 0.12);
  }
}

function speakText(text) {
  if (!("speechSynthesis" in window) || !text) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-IN";
    u.rate = 1.04;
    window.speechSynthesis.speak(u);
  } catch { /* ignore */ }
}

/* ---------------- Visual Helpers ---------------- */
function showMomentBanner(kind, text) {
  const banner = $("moment-banner");
  banner.className = `moment-banner ${kind}`;
  banner.textContent = text;
  banner.hidden = false;
  clearTimeout(state.momentTimer);
  state.momentTimer = setTimeout(() => { banner.hidden = true; }, 1900);
}

function spawnFloatingEmoji(emoji) {
  const layer = $("float-reactions");
  const el = document.createElement("span");
  el.className = "float-emoji";
  el.textContent = emoji;
  el.style.left = `${Math.floor(Math.random() * 58)}px`;
  layer.appendChild(el);
  setTimeout(() => el.remove(), 1700);
}

function spawnConfetti(kind) {
  const layer = $("confetti-layer");
  if (!layer) return;
  const palettes = {
    six: ["#7c3aed", "#0284c7", "#38bdf8", "#a78bfa", "#fde047"],
    four: ["#f59e0b", "#fbbf24", "#fde047", "#10b981"],
    wicket: ["#e11d48", "#f43f5e", "#fda4af", "#0f172a"],
  };
  const colors = palettes[kind] || palettes.four;
  const count = kind === "six" ? 24 : 14;
  for (let i = 0; i < count; i++) {
    const p = document.createElement("span");
    p.className = "confetti-piece";
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
    const dist = 80 + Math.random() * 190;
    p.style.setProperty("--dx", `${Math.cos(angle) * dist}px`);
    p.style.setProperty("--dy", `${Math.sin(angle) * dist * 0.55 - 35}px`);
    p.style.setProperty("--rot", `${Math.floor(Math.random() * 540 - 270)}deg`);
    p.style.background = colors[i % colors.length];
    layer.appendChild(p);
    setTimeout(() => p.remove(), 1250);
  }
}

function updateGauge(rr) {
  const arc = $("rr-gauge-arc");
  if (!arc) return;
  const circ = 138.2;
  const pct = Math.max(0, Math.min(1, Number(rr || 0) / 18));
  arc.style.strokeDashoffset = (circ * (1 - pct)).toFixed(1);
  arc.style.stroke = rr >= 11 ? "#7c3aed" : rr >= 8 ? "#059669" : "#f59e0b";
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

/* Compute win probability strictly from live match state */
function computeWinProbability(sc) {
  if (!sc) return { blr: 50, mum: 50 };
  if (sc.result) {
    if (sc.result.includes("Bengaluru")) return { blr: 100, mum: 0 };
    if (sc.result.includes("Mumbai")) return { blr: 0, mum: 100 };
    return { blr: 50, mum: 50 };
  }
  const cur = sc.current_score;
  const maxOvers = sc.max_overs || 6;
  if (sc.current_innings === 1) {
    const oversDone = Math.max(0.16, parseFloat(cur.overs) || 0.16);
    const parRate = 9.0;
    const rateDelta = (cur.run_rate - parRate) * Math.min(1, oversDone / 2);
    const wktPenalty = cur.wickets * 5.2;
    let blr = Math.round(50 + rateDelta * 4.2 - wktPenalty);
    blr = Math.max(18, Math.min(84, blr));
    return { blr, mum: 100 - blr };
  }
  // Chasing (MUM batting in innings 2)
  if (cur.target != null) {
    const runsNeeded = cur.runs_needed ?? 0;
    const ballsLeft = cur.balls_remaining ?? 0;
    const rrr = cur.required_rate ?? 0;
    const wktsInHand = 10 - cur.wickets;
    let mum = 50 + (cur.run_rate - rrr) * 5.5 + (wktsInHand - 5) * 3.8;
    if (runsNeeded <= 0) mum = 99;
    else if (ballsLeft <= 0) mum = 1;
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
    $("chat-input").placeholder = "Cheer in the Fan Stand…";
  } else {
    chip.hidden = true;
    $("chat-input").placeholder = "Sign in to cheer with fans…";
  }
  $("admin-bar").hidden = !(signedIn && state.user.role === "admin");
  updatePredSubmitState();
}

function renderMatchStrip() {
  const strip = $("match-strip");
  if (!state.matches.length) return;
  strip.innerHTML = state.matches
    .map((m) => {
      const isLive = m.id === MATCH_ID;
      const sc = m.current_score;
      const sub = isLive && sc
        ? `${sc.team} ${sc.runs}/${sc.wickets} (${sc.overs} ov) · ${m.viewers || 0} watching`
        : `${m.team_a} vs ${m.team_b} · ${m.max_overs} ov scheduled`;
      return `
        <div class="match-card-mini ${isLive ? "active" : ""}">
          <div>
            <div class="teams">${escapeHtml(m.team_a)} vs ${escapeHtml(m.team_b)}</div>
            <div class="sub tabular">${escapeHtml(sub)}</div>
          </div>
          <span class="badge-mini ${isLive ? "live" : "upcoming"}">${isLive ? "LIVE" : "SOON"}</span>
        </div>`;
    })
    .join("");
}

function renderScoreboard(sc) {
  if (!sc) return;
  $("match-title").textContent = sc.title || "Bengaluru Blasters vs Mumbai Titans";
  const cur = sc.current_score;
  const isMum = cur.team === "MUM";
  const crest = $("team-crest");
  crest.textContent = cur.team;
  crest.className = `team-crest ${isMum ? "mum" : "blr"}`;
  const teamCode = $("score-team");
  teamCode.textContent = cur.team;
  teamCode.className = `team-code ${isMum ? "mum" : ""}`;

  const scoreValEl = $("score-value");
  const nextScoreKey = `${cur.runs}/${cur.wickets}`;
  scoreValEl.textContent = nextScoreKey;
  if (lastScoreKey && lastScoreKey !== nextScoreKey) {
    scoreValEl.classList.remove("reel-flip");
    void scoreValEl.offsetWidth;
    scoreValEl.classList.add("reel-flip");
  }
  lastScoreKey = nextScoreKey;
  updateTicker(sc);
  $("score-overs").textContent = `(${cur.overs} ov)`;
  $("score-rr").textContent = Number(cur.run_rate).toFixed(2);
  updateGauge(cur.run_rate);
  $("score-inn").textContent = sc.current_innings;
  $("score-max-ov").textContent = sc.max_overs;
  $("seq-badge").textContent = `seq #${state.lastSeq}`;

  // Win probability bar
  const wp = computeWinProbability(sc);
  $("wp-blr-pct").textContent = `${wp.blr}%`;
  $("wp-mum-pct").textContent = `${wp.mum}%`;
  $("wp-blr-bar").style.width = `${wp.blr}%`;
  $("wp-mum-bar").style.width = `${wp.mum}%`;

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
        <span class="crease-stat">${s.runs} (${s.balls}) · SR ${Number(s.strike_rate).toFixed(0)}</span>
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
      <div class="crease-tile bowler">
        <div><span class="crease-role">Bowler</span><span class="crease-name">${escapeHtml(bw.name)}</span></div>
        <span class="crease-stat">${bw.wickets}-${bw.runs} (${escapeHtml(bw.overs)})</span>
      </div>`);
  }
  creaseBar.hidden = !tiles.length;
  if (tiles.length) creaseBar.innerHTML = tiles.join("");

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

  // Over-by-over quick momentum strip inside Feed
  const ovStrip = $("over-pills-strip");
  const ovList = activeInn?.overs_breakdown || [];
  ovStrip.innerHTML = ovList
    .map((o) => {
      const cls = o.bucket === "11+" ? "hot" : o.bucket === "0-5" ? "tight" : "";
      return `<span class="over-chip tabular ${cls}">Ov ${o.over}: ${o.runs}r</span>`;
    })
    .join("");

  const hasInn2 = Boolean(sc.innings_2);
  $("sc-inn2-btn").disabled = !hasInn2;
  if (state.selectedInnings === 2 && !hasInn2) state.selectedInnings = 1;
  renderScorecardTable();
  updatePredictionTarget(activeInn, sc.current_innings);
}

function renderManhattanSvg(overs, maxOvers) {
  if (!overs.length) return "";
  const w = 360, h = 114, padL = 26, padB = 22, padT = 16;
  const plotW = w - padL - 10, plotH = h - padB - padT;
  const slots = Math.max(maxOvers, overs.length);
  const maxRuns = Math.max(12, ...overs.map((o) => o.runs));
  const barW = Math.min(34, (plotW / slots) * 0.62);
  const stepX = plotW / slots;

  const bars = overs
    .map((o, i) => {
      const x = padL + i * stepX + (stepX - barW) / 2;
      const bh = Math.max(4, (o.runs / maxRuns) * plotH);
      const y = padT + (plotH - bh);
      const fill = o.bucket === "11+" ? "#38bdf8" : o.bucket === "6-10" ? "#22c55e" : "#64748b";
      const hasWkt = (o.events || []).includes("W");
      const wktDot = hasWkt ? `<circle cx="${(x + barW / 2).toFixed(1)}" cy="${Math.max(7, y - 7).toFixed(1)}" r="3.5" fill="#f43f5e" />` : "";
      return `
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="4" fill="${fill}" opacity="0.92">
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
        <span><span style="color:#64748b">■</span> 0–5 &nbsp;<span style="color:#22c55e">■</span> 6–10 &nbsp;<span style="color:#38bdf8">■</span> 11+ &nbsp;<span style="color:#f43f5e">●</span> Wkt</span>
      </div>
      <svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Over by over runs bar chart">
        <line x1="${padL}" y1="${padT + plotH}" x2="${w - 8}" y2="${padT + plotH}" stroke="rgba(148,197,214,0.28)" stroke-width="1" />
        <text x="${padL - 5}" y="${padT + 6}" text-anchor="end" fill="#64748b" font-size="8">${maxRuns}</text>
        <text x="${padL - 5}" y="${padT + plotH}" text-anchor="end" fill="#64748b" font-size="8">0</text>
        ${bars}
      </svg>
    </div>`;
}

function renderWormSvg(sc) {
  const inn1 = sc.innings_1;
  const inn2 = sc.innings_2;
  if (!inn1 || !(inn1.overs_breakdown || []).length) return "";
  const w = 360, h = 112, padL = 26, padB = 22, padT = 14;
  const plotW = w - padL - 12, plotH = h - padB - padT;
  const maxOv = sc.max_overs || 6;

  function cumPoints(inn) {
    let sum = 0;
    const pts = [{ x: 0, y: 0 }];
    for (const o of inn.overs_breakdown || []) {
      sum += o.runs;
      pts.push({ x: o.over, y: sum });
    }
    return pts;
  }
  const p1 = cumPoints(inn1);
  const p2 = inn2 ? cumPoints(inn2) : [];
  const maxY = Math.max(20, ...p1.map((p) => p.y), ...p2.map((p) => p.y));
  const sx = (ov) => padL + (ov / maxOv) * plotW;
  const sy = (runs) => padT + plotH - (runs / maxY) * plotH;
  const pathOf = (pts) => pts.map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(" ");

  const labels = Array.from({ length: maxOv + 1 }, (_, i) =>
    `<text x="${sx(i).toFixed(1)}" y="${h - 7}" text-anchor="middle" fill="#64748b" font-size="8">${i}</text>`
  ).join("");

  return `
    <div class="manhattan-wrap">
      <div class="manhattan-title">
        <span>Cumulative Score Worm</span>
        <span><span style="color:#38bdf8">━</span> BLR &nbsp;${p2.length > 1 ? '<span style="color:#fbbf24">━</span> MUM' : ""}</span>
      </div>
      <svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Cumulative score worm chart">
        <line x1="${padL}" y1="${padT + plotH}" x2="${w - 10}" y2="${padT + plotH}" stroke="rgba(148,197,214,0.28)" stroke-width="1" />
        <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="rgba(148,197,214,0.2)" stroke-width="1" />
        <text x="${padL - 5}" y="${padT + 5}" text-anchor="end" fill="#64748b" font-size="8">${maxY}</text>
        <path d="${pathOf(p1)}" fill="none" stroke="#38bdf8" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
        ${p2.length > 1 ? `<path d="${pathOf(p2)}" fill="none" stroke="#fbbf24" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />` : ""}
        ${p1.slice(1).map((p) => `<circle cx="${sx(p.x).toFixed(1)}" cy="${sy(p.y).toFixed(1)}" r="2.8" fill="#38bdf8" />`).join("")}
        ${p2.slice(1).map((p) => `<circle cx="${sx(p.x).toFixed(1)}" cy="${sy(p.y).toFixed(1)}" r="2.8" fill="#fbbf24" />`).join("")}
        ${labels}
      </svg>
    </div>`;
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
    ? inn.fall_of_wickets.map((w) => `${w.wicket}-${w.score} (${escapeHtml(w.batter)}, ${escapeHtml(w.overs)})`).join(" · ")
    : "None";

  $("scorecard-body").innerHTML = `
    <div class="section-label">${escapeHtml(inn.batting_team_name)} · ${inn.runs}/${inn.wickets} (${escapeHtml(inn.overs)})</div>
    <table class="data-table">
      <thead><tr><th>Batter</th><th class="num">R</th><th class="num">B</th><th class="num">4s</th><th class="num">6s</th><th class="num">SR</th></tr></thead>
      <tbody>${batRows}</tbody>
    </table>
    <div style="font-size:0.73rem;color:var(--text-muted);margin-top:8px;">
      Extras: <strong>${inn.extras}</strong> (wd ${inn.extras_breakdown.wide}, nb ${inn.extras_breakdown["no-ball"]}, b ${inn.extras_breakdown.bye}, lb ${inn.extras_breakdown["leg-bye"]}) · Dots: <strong>${inn.dots}</strong>
    </div>
    ${renderOutcomeBar(inn)}
    <div class="charts-stack">
      ${renderManhattanSvg(inn.overs_breakdown || [], inn.max_overs || 6)}
      ${renderWormSvg(sc)}
    </div>
    <div class="section-label" style="margin-top:14px;">Bowling · ${escapeHtml(inn.bowling_team_name)}</div>
    <table class="data-table">
      <thead><tr><th>Bowler</th><th class="num">O</th><th class="num">R</th><th class="num">W</th><th class="num">Econ</th></tr></thead>
      <tbody>${bowlRows}</tbody>
    </table>
    <div class="section-label" style="margin-top:12px;">Fall of Wickets</div>
    <div style="font-size:0.75rem;color:var(--text-muted);">${fowText}</div>
  `;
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
    .map((b, idx) => {
      const info = ballBadgeInfo(b);
      const cls = b.is_wicket ? "wicket" : b.batter_runs === 6 ? "six" : b.batter_runs === 4 ? "four" : "";
      const animCls = idx === 0 ? "new-ball" : "";
      const commentary = b.commentary
        ? `<div class="feed-commentary">${escapeHtml(b.commentary)}</div>`
        : `<div class="feed-commentary pending">Generating AI commentary…</div>`;
      return `
        <article class="feed-item ${cls} ${animCls}" data-seq="${b.seq}">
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
  $("summary-title").textContent = `AI Innings ${latest.innings} Summary — ${latest.score_summary}`;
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
    box.innerHTML = '<div class="empty-state">No predictions scored yet. Predict the next over!</div>';
    return;
  }
  const rows = state.leaderboard
    .map((e, i) => {
      const isMe = state.user && e.user_id === state.user.id;
      const rankBadge = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : String(i + 1);
      return `
        <tr class="${isMe ? "me-row" : ""}">
          <td class="num">${rankBadge}</td>
          <td><strong>${escapeHtml(e.name)}</strong>${isMe ? " (You)" : ""}</td>
          <td class="num">${e.exact_hits}</td>
          <td class="num">${e.close_hits}</td>
          <td class="num"><strong>${e.points}</strong></td>
        </tr>`;
    })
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
    box.innerHTML = '<div class="empty-state">Join the stand and cheer for your team!</div>';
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
    const data = await apiFetch("/api/matches");
    state.matches = data.matches || [];
    renderMatchStrip();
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
  setConnStatus("reconnecting", state.reconnectAttempt > 0 ? `Replaying #${state.lastSeq}…` : "Connecting…");
  const ws = new WebSocket(wsUrl());
  state.ws = ws;

  let isReplaying = true;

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

      // Celebrations + SFX only on live balls (not flood during initial replay)
      if (!isReplaying) {
        const hero = $("hero-card");
        if (msg.is_wicket) {
          hero.classList.remove("flash-wicket", "flash-four", "flash-six");
          void hero.offsetWidth;
          hero.classList.add("flash-wicket");
          showMomentBanner("wicket", "WICKET!");
          spawnConfetti("wicket");
          playSfx("wicket");
        } else if (msg.batter_runs === 6) {
          hero.classList.remove("flash-wicket", "flash-four", "flash-six");
          void hero.offsetWidth;
          hero.classList.add("flash-six");
          showMomentBanner("six", "MASSIVE SIX!");
          spawnConfetti("six");
          playSfx("six");
        } else if (msg.batter_runs === 4) {
          hero.classList.remove("flash-wicket", "flash-four", "flash-six");
          void hero.offsetWidth;
          hero.classList.add("flash-four");
          showMomentBanner("four", "CRACKING FOUR!");
          spawnConfetti("four");
          playSfx("four");
        }
      }
      refreshMatchDetail();
      return;
    }

    if (msg.type === "commentary") {
      const target = state.balls.find((b) => b.seq === msg.seq);
      if (target) {
        target.commentary = msg.commentary;
        renderFeed();
        if (!isReplaying && state.soundEnabled && (target.is_wicket || target.batter_runs >= 4)) {
          speakText(msg.commentary);
        }
      }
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
      toast(`Over ${msg.over} done: ${msg.actual_runs} runs (${msg.actual_bucket}). ${msg.scored_count} prediction(s) scored!`, "info");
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
        try { new Notification(msg.title, { body: msg.body, icon: "/icon.svg", tag: "krikbuzz-wicket" }); } catch { /* ignore */ }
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
      loadMatches();
      loadMyPredictions();
      toast("New live match cycle started!", "info");
      return;
    }

    if (msg.type === "sync") {
      isReplaying = false;
      $("viewers-count").textContent = `${msg.viewers || 1} watching`;
      if (msg.replayed_count > 0 && state.seenSeqs.size > msg.replayed_count) {
        toast(`Replayed ${msg.replayed_count} missed ball(s) in exact order!`, "info");
      }
      renderMatchStrip();
      return;
    }
  };

  ws.onclose = () => {
    state.ws = null;
    if (!navigator.onLine) { setConnStatus("offline", "Offline"); return; }
    setConnStatus("reconnecting", "Reconnecting…");
    const delay = Math.min(8000, 600 * Math.pow(1.6, state.reconnectAttempt++));
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = setTimeout(connectWS, delay);
  };
  ws.onerror = () => ws.close();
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

function closeAuthModal() { $("auth-modal").hidden = true; }

function saveSession(token, user) {
  state.token = token;
  state.user = user;
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  renderAuthUI();
  renderLeaderboard();
  renderChat();
  loadMyPredictions();
}

function clearSession() {
  state.token = "";
  state.user = null;
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  renderAuthUI();
  renderLeaderboard();
  renderChat();
  loadMyPredictions();
}

/* ---------------- Stage & Rail Tab Switchers ---------------- */
function setStageTab(tab) {
  document.querySelectorAll("[data-stage-tab]").forEach((b) => {
    const active = b.dataset.stageTab === tab;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", String(active));
  });
  $("pane-feed").hidden = tab !== "feed";
  $("pane-scorecard").hidden = tab !== "scorecard";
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
    if (tab === "feed" || tab === "scorecard") setStageTab(tab);
    else setRailTab(tab);
    return;
  }
  const isStage = tab === "feed" || tab === "scorecard";
  $("main-stage").hidden = !isStage;
  $("rail-stage").hidden = isStage;
  if (isStage) setStageTab(tab);
  else setRailTab(tab);
}

/* ---------------- Event Wiring ---------------- */
function wireEvents() {
  // Desktop stage & rail tabs
  document.querySelectorAll("[data-stage-tab]").forEach((btn) => {
    btn.addEventListener("click", () => setStageTab(btn.dataset.stageTab));
  });
  document.querySelectorAll("[data-rail-tab]").forEach((btn) => {
    btn.addEventListener("click", () => setRailTab(btn.dataset.railTab));
  });

  // Mobile bottom nav
  document.querySelectorAll(".mobile-nav button").forEach((btn) => {
    btn.addEventListener("click", () => syncMobileView(btn.dataset.nav));
  });

  window.addEventListener("resize", () => {
    if (window.innerWidth >= 1024) {
      $("main-stage").hidden = false;
      $("rail-stage").hidden = false;
    }
  });

  // Scorecard innings switch
  $("sc-inn1-btn").addEventListener("click", () => { state.selectedInnings = 1; renderScorecardTable(); });
  $("sc-inn2-btn").addEventListener("click", () => { if (!$("sc-inn2-btn").disabled) { state.selectedInnings = 2; renderScorecardTable(); } });

  // Crowd emoji reactions
  document.querySelectorAll(".react-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const emoji = btn.dataset.emoji;
      spawnFloatingEmoji(emoji);
      spawnFloatingEmoji(emoji);
    });
  });

  // Stadium SFX toggle
  $("sound-btn").addEventListener("click", () => {
    state.soundEnabled = !state.soundEnabled;
    $("sound-btn").setAttribute("aria-pressed", String(state.soundEnabled));
    $("sound-btn").classList.toggle("btn-active-on", state.soundEnabled);
    $("sound-label").textContent = state.soundEnabled ? "SFX On" : "SFX";
    if (state.soundEnabled) {
      ensureAudioCtx();
      playSfx("four");
      toast("Stadium sound FX & highlight commentary audio enabled!", "info");
    }
  });

  // Demo quick-fill buttons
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

  // 20-Theme Live UI/UX Studio modal
  $("themes-open-btn").addEventListener("click", () => {
    renderThemeGrid();
    $("themes-modal").hidden = false;
  });
  $("themes-close-btn").addEventListener("click", () => { $("themes-modal").hidden = true; });
  $("themes-modal").addEventListener("click", (e) => { if (e.target === $("themes-modal")) $("themes-modal").hidden = true; });
  document.querySelectorAll("[data-tfilter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeThemeFilter = btn.dataset.tfilter;
      document.querySelectorAll("[data-tfilter]").forEach((b) => b.classList.toggle("active", b === btn));
      renderThemeGrid();
    });
  });

  // Reviewer Guide modal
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
        <div class="telemetry-tile"><span class="k">WS Clients</span><span class="v">${escapeHtml(h.ws_connections ?? 0)} live</span></div>
      `;
    } catch (err) {
      $("telemetry-grid").innerHTML = `<div class="inline-msg error">Telemetry unavailable: ${escapeHtml(err.message)}</div>`;
    }
  });
  $("reviewer-close-btn").addEventListener("click", () => { $("reviewer-modal").hidden = true; });
  $("reviewer-modal").addEventListener("click", (e) => { if (e.target === $("reviewer-modal")) $("reviewer-modal").hidden = true; });

  // Auth modal
  $("auth-open-btn").addEventListener("click", () => openAuthModal("login"));
  $("auth-close-btn").addEventListener("click", closeAuthModal);
  $("logout-btn").addEventListener("click", () => { clearSession(); toast("Signed out", "info"); });
  $("tab-login").addEventListener("click", () => openAuthModal("login"));
  $("tab-signup").addEventListener("click", () => openAuthModal("signup"));
  $("auth-modal").addEventListener("click", (e) => { if (e.target === $("auth-modal")) closeAuthModal(); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!$("auth-modal").hidden) closeAuthModal();
      if (!$("reviewer-modal").hidden) $("reviewer-modal").hidden = true;
      if (!$("themes-modal").hidden) $("themes-modal").hidden = true;
    } else if (
      (e.key === "t" || e.key === "T") &&
      !["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName) &&
      $("auth-modal").hidden &&
      $("reviewer-modal").hidden
    ) {
      renderThemeGrid();
      $("themes-modal").hidden = !$("themes-modal").hidden;
    }
  });

  $("auth-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    hideInline($("auth-error"));
    const email = $("auth-email").value.trim();
    const password = $("auth-password").value;
    const name = $("auth-name").value.trim();
    if (state.authMode === "signup" && !name) return showInline($("auth-error"), "Please enter your display name.");
    if (!email || !email.includes("@")) return showInline($("auth-error"), "Please enter a valid email address.");
    if (password.length < 6) return showInline($("auth-error"), "Password must be at least 6 characters.");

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
    if (!state.user) return openAuthModal("login");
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

  // Optimistic Fan Stand Chat with automatic rollback on HTTP 422 / 429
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
      if (state.chat.some((c) => c.id === confirmed.id)) {
        if (optIdx !== -1) state.chat.splice(optIdx, 1);
      } else if (optIdx !== -1) {
        state.chat[optIdx] = confirmed;
      } else {
        state.chat.push(confirmed);
      }
      renderChat();
    } catch (err) {
      state.chat = state.chat.filter((c) => c.id !== tempId);
      renderChat();
      $("chat-input").value = text;
      showInline($("chat-msg"), err.message, "error");
    } finally {
      $("chat-send-btn").disabled = false;
    }
  });

  // Ask the Match AI (with Listen & Refusal tags)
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
      const metaText = data.refused ? "Refused · outside stored data" : `Grounded DB facts · ${escapeHtml(data.provider || "verified")}`;
      item.innerHTML = `
        <div class="ask-q">Q: ${escapeHtml(question)}</div>
        <div class="ask-a ${data.refused ? "refused" : ""}">
          <div>${escapeHtml(data.answer)}</div>
          <div class="ask-meta-row">
            <span class="ask-meta">${metaText}</span>
            <button type="button" class="btn-sm btn-ghost listen-btn" style="padding:2px 7px;font-size:0.66rem;">Listen</button>
          </div>
        </div>`;
      item.querySelector(".listen-btn").addEventListener("click", () => speakText(data.answer));
      hist.appendChild(item);
      hist.scrollTop = hist.scrollHeight;
      $("ask-input").value = "";
    } catch (err) {
      showInline($("ask-msg"), err.message, "error");
    } finally {
      $("ask-send-btn").disabled = false;
    }
  }

  $("ask-form").addEventListener("submit", (e) => { e.preventDefault(); submitAsk($("ask-input").value); });
  document.querySelectorAll(".ask-chip").forEach((c) => c.addEventListener("click", () => { $("ask-input").value = c.dataset.q; submitAsk(c.dataset.q); }));

  // Voice Ask (Web Speech API)
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const voiceBtn = $("voice-btn");
  if (!SpeechRec) {
    voiceBtn.title = "Voice input not supported in this browser";
    voiceBtn.disabled = true;
  } else {
    const rec = new SpeechRec();
    rec.lang = "en-IN"; rec.interimResults = false; rec.maxAlternatives = 1;
    rec.onstart = () => voiceBtn.classList.add("listening");
    rec.onend = () => voiceBtn.classList.remove("listening");
    rec.onresult = (event) => {
      const spoken = event.results?.[0]?.[0]?.transcript || "";
      if (spoken) { $("ask-input").value = spoken; submitAsk(spoken); }
    };
    rec.onerror = () => showInline($("ask-msg"), "Could not capture voice input. Try typing.");
    voiceBtn.addEventListener("click", () => { try { rec.start(); } catch { /* ignore */ } });
  }

  // Web Push Wicket Alerts
  function urlBase64ToUint8Array(base64String) {
    const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    const rawData = atob(base64);
    return Uint8Array.from([...rawData].map((c) => c.charCodeAt(0)));
  }

  $("push-btn").addEventListener("click", async () => {
    if (!("Notification" in window)) return toast("Browser notifications not supported on this device.", "warn");
    if (state.alertsEnabled) {
      state.alertsEnabled = false;
      $("push-btn").setAttribute("aria-pressed", "false");
      $("push-btn").classList.remove("btn-active-on");
      $("push-label").textContent = "Alerts";
      return toast("Wicket alerts muted.", "info");
    }
    const perm = await Notification.requestPermission();
    if (perm !== "granted") return toast("Permission denied — in-app wicket banners stay active.", "warn");
    if ("serviceWorker" in navigator && "PushManager" in window) {
      try {
        const { public_key } = await apiFetch("/api/push/public-key");
        if (public_key) {
          const reg = await navigator.serviceWorker.ready;
          const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(public_key) }));
          await apiFetch("/api/push/subscribe", { method: "POST", body: JSON.stringify(sub.toJSON()) });
        }
      } catch { /* fallback to WS Notification API */ }
    }
    state.alertsEnabled = true;
    $("push-btn").setAttribute("aria-pressed", "true");
    $("push-btn").classList.add("btn-active-on");
    $("push-label").textContent = "Alerts On";
    toast("Wicket push alerts enabled!", "info");
  });

  // Live Replay Test button
  $("reconnect-demo-btn").addEventListener("click", () => {
    if (!state.ws) return connectWS();
    const prevSeq = state.lastSeq;
    toast(`Dropping socket at seq #${prevSeq} for 3.5s to prove replay…`, "warn", 3500);
    setConnStatus("reconnecting", `Paused #${prevSeq}`);
    state.ws.onclose = null;
    state.ws.close();
    state.ws = null;
    setTimeout(() => connectWS(), 3500);
  });

  // Admin Simulator Controls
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
          toast(`Auto simulator ${state.simRunning ? "resumed" : "paused"}`, "info");
        }
      } catch (err) {
        toast(err.message, "warn");
      }
    });
  });

  window.addEventListener("offline", () => { $("offline-banner").hidden = false; setConnStatus("offline", "Offline"); });
  window.addEventListener("online", () => { $("offline-banner").hidden = true; connectWS(); refreshMatchDetail(); });
  document.addEventListener("visibilitychange", () => {
    const track = $("ticker-track");
    if (track) track.style.animationPlayState = document.hidden ? "paused" : "running";
  });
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

function initMotionEffects() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  // 1) Cursor-tracking spotlight glow on Hero Scorebug
  const hero = $("hero-card");
  if (hero) {
    hero.addEventListener("pointermove", (e) => {
      const rect = hero.getBoundingClientRect();
      hero.style.setProperty("--mx", `${(e.clientX - rect.left).toFixed(1)}px`);
      hero.style.setProperty("--my", `${(e.clientY - rect.top).toFixed(1)}px`);
    });
  }

  // 2) Magnetic spring pull on primary CTAs (desktop pointer devices)
  if (window.matchMedia("(pointer: fine)").matches) {
    document.querySelectorAll(".btn-primary, #auth-open-btn").forEach((btn) => {
      btn.classList.add("magnetic");
      btn.addEventListener("pointermove", (e) => {
        const r = btn.getBoundingClientRect();
        const dx = (e.clientX - (r.left + r.width / 2)) * 0.18;
        const dy = (e.clientY - (r.top + r.height / 2)) * 0.22;
        btn.style.setProperty("--mag-x", `${dx.toFixed(1)}px`);
        btn.style.setProperty("--mag-y", `${dy.toFixed(1)}px`);
      });
      btn.addEventListener("pointerleave", () => {
        btn.style.setProperty("--mag-x", "0px");
        btn.style.setProperty("--mag-y", "0px");
      });
    });
  }
}

async function boot() {
  applyTheme(localStorage.getItem(THEME_KEY) || DEFAULT_THEME);
  renderAuthUI();
  wireEvents();
  initMotionEffects();
  if (window.innerWidth < 1024) syncMobileView("feed");
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  $("offline-banner").hidden = navigator.onLine;
  await validateSessionOnBoot();
  await loadInitialData();
  connectWS();
}

boot();
