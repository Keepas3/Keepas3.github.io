// My Hub: a personal home page. Sports is the first section: my teams across every sport, today's
// games, and a card per league.
//
// Each forecaster is its own site and repository; this page only reads the static JSON each one
// publishes under <site>/data/ (GitHub Pages lets any page read it): meta.json (the teams),
// teams/{ABBR}.json, standings.json, ratings.json, track-record.json, days/{date}.json and
// seasons/index.json. To add a sport, add it to SPORTS below and to the sport switcher in each
// forecaster (web/src/sports.ts).
//
// Favourite teams are kept in this browser's localStorage; nothing is sent anywhere.
// Local testing: ?nfl=http://localhost:5174/ points a sport at a dev server instead.

"use strict";

const SPORTS = [
  {
    key: "nba",
    espn: "basketball/nba",
    label: "NBA",
    name: "NBA Forecaster",
    url: "https://keepas3.github.io/NBA-Predictor/",
    logos: "nba",
    units: "points per 100 possessions",
    blurb: "Team ratings plus injuries, lineups, roster moves and rest.",
  },
  {
    key: "nfl",
    espn: "football/nfl",
    label: "NFL",
    name: "NFL Forecaster",
    url: "https://keepas3.github.io/NFL-Predictor/",
    logos: "nfl",
    units: "points per game",
    blurb: "Points-based team ratings and home field, with each team's injury report beside the forecast.",
  },
  {
    key: "mlb",
    espn: "baseball/mlb",
    label: "MLB",
    name: "MLB Forecaster",
    url: "https://keepas3.github.io/MLB-Predictor/",
    logos: "mlb",
    units: "runs per game",
    blurb: "Baseball, with the starting pitchers in the forecast.",
  },
];

const params = new URLSearchParams(location.search);
for (const s of SPORTS) {
  const override = params.get(s.key);
  if (override && /^https?:\/\//.test(override)) s.url = override.endsWith("/") ? override : `${override}/`;
}

const ET = "America/New_York";
const etDate = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: ET, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const today = etDate(new Date());

// ---- small helpers ----

async function getJSON(url) {
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw Object.assign(new Error(`${res.status} ${url}`), { status: res.status });
  return res.json();
}

/** Each data file is fetched once per page view, however many cards use it. */
const fetched = new Map();
function data(sport, path) {
  const url = `${sport.url}data/${path}`;
  if (!fetched.has(url)) {
    const p = getJSON(url);
    p.catch(() => {}); // handled where it is awaited
    fetched.set(url, p);
  }
  return fetched.get(url);
}

/** A DOM element; text goes in as text, never as HTML. */
function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "text") e.textContent = v;
    else e.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null && c !== false) e.append(c);
  return e;
}

const SVG = "http://www.w3.org/2000/svg";
function svgEl(tag, attrs = {}) {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

// ESPN draws each logo for light and for dark backgrounds; the theme button swaps them (refreshLogos).
function logoSrc(img) {
  const { league, abbr, px } = img.dataset;
  return `https://a.espncdn.com/combiner/i?img=/i/teamlogos/${league}/${isDark() ? "500-dark" : "500"}/${abbr}.png&w=${px}&h=${px}`;
}

function logo(league, abbr, size = 20) {
  const img = el("img", { width: size, height: size, alt: "", loading: "lazy",
    "data-league": league, "data-abbr": abbr.toLowerCase(), "data-px": size > 32 ? 160 : 64 });
  img.src = logoSrc(img);
  const pic = el("picture", { class: "logo", style: `width:${size}px;height:${size}px` }, img);
  img.addEventListener("error", () => pic.replaceWith(el("span", { class: "logo logo-dot" })));
  return pic;
}

const pct = (p) => `${Math.round(p * 100)}%`;
const signed = (n) => (n == null || !Number.isFinite(n) ? "–" : `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(1)}`);
const ordinal = (n) => `${n}${["th", "st", "nd", "rd"][(n % 100 > 10 && n % 100 < 14) || n % 10 > 3 ? 0 : n % 10]}`;
const shortDate = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString([], { month: "short", day: "numeric", timeZone: "UTC" });

function ago(iso) {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (!Number.isFinite(min)) return "";
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

/** "Today · 8:15 PM", "Tomorrow · 7:30 PM" or "Sun, Dec 13 · 4:25 PM", in the viewer's time zone. */
function when(tipIso) {
  const tip = new Date(tipIso);
  const time = tip.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const day = etDate(tip);
  if (day === today) return `Today · ${time}`;
  if (day === etDate(new Date(Date.now() + 86400000))) return `Tomorrow · ${time}`;
  return `${tip.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })} · ${time}`;
}

// ---- live scores, straight from ESPN (as the forecasters do) ----

/** Today's games from ESPN's scoreboard: id -> {state, detail, home_pts, away_pts}. */
async function liveScores(sport) {
  const day = today.replaceAll("-", "");
  const res = await fetch(`https://site.api.espn.com/apis/site/v2/sports/${sport.espn}/scoreboard?dates=${day}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`scoreboard ${res.status}`);
  const out = new Map();
  for (const e of (await res.json()).events || []) {
    const comp = e.competitions?.[0];
    const side = (h) => comp?.competitors?.find((c) => c.homeAway === h);
    const num = (c) => (c?.score != null && c.score !== "" ? Number(c.score) : null);
    out.set(String(e.id), {
      state: e.status?.type?.state,
      detail: e.status?.type?.shortDetail || e.status?.type?.detail || "",
      home_pts: num(side("home")),
      away_pts: num(side("away")),
    });
  }
  return out;
}

const live = new Map(); // sport key -> Map of game id -> live line
const liveListeners = new Set();

/** Poll each live sport's scoreboard: every minute while a game is on or about to start. */
async function pollLive() {
  let busy = false;
  for (const sport of SPORTS.filter((s) => s.url && s.espn)) {
    try {
      live.set(sport.key, await liveScores(sport));
    } catch {
      continue; // keep the last scores
    }
    for (const g of live.get(sport.key).values()) if (g.state === "in") busy = true;
  }
  for (const f of liveListeners) f();
  const soon = [...document.querySelectorAll(".game[data-tip]")].some((r) => {
    const t = Number(r.dataset.tip);
    return r.dataset.state === "pre" && t - Date.now() < 15 * 60000 && Date.now() - t < 6 * 3600000;
  });
  setTimeout(pollLive, busy || soon ? 60000 : 10 * 60000);
}

const liveOf = (sport, id) => live.get(sport.key)?.get(String(id));

// ---- favourite teams, kept in this browser ----

const FAV_KEY = "sports-forecaster:favorites";
let favs = loadFavs();
let editing = false;
let pickerSport = null;

function loadFavs() {
  try {
    const v = JSON.parse(localStorage.getItem(FAV_KEY) || "[]");
    return Array.isArray(v) ? v.filter((f) => typeof f === "string" && /^[a-z]+:[A-Z0-9]{1,5}$/.test(f)) : [];
  } catch {
    return [];
  }
}

function saveFavs() {
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify(favs));
  } catch {
    // private browsing or storage full: the choice lasts for this page view only
  }
}

const favKey = (sport, abbr) => `${sport.key}:${abbr}`;
const isFav = (sport, abbr) => favs.includes(favKey(sport, abbr));

function toggleFav(sport, abbr) {
  const k = favKey(sport, abbr);
  favs = favs.includes(k) ? favs.filter((f) => f !== k) : [...favs, k];
  saveFavs();
  renderMine();
  markTodayFavs();
  if (sharing) setSharing(true);
  document.querySelectorAll(`[data-fav="${k}"]`).forEach((b) => b.setAttribute("aria-pressed", String(favs.includes(k))));
  document.querySelectorAll(`[data-fav-mark="${k}"]`).forEach((m) => (m.hidden = !favs.includes(k)));
}

// ---- a share link: the same teams in another browser (your phone) ----
//
// ?teams=nba-BOS,nfl-SEA follows those teams. The link holds only the team list.

const SHARE_PARAM = "teams";
let sharing = false;

const encodeTeams = (list) => list.map((f) => f.replace(":", "-")).join(",");

function decodeTeams(raw) {
  const out = [];
  for (const part of (raw || "").split(",")) {
    const m = /^([a-z]+)-([a-z0-9]{1,5})$/i.exec(part.trim());
    if (!m) continue;
    const key = `${m[1].toLowerCase()}:${m[2].toUpperCase()}`;
    if (SPORTS.some((s) => s.key === m[1].toLowerCase()) && !out.includes(key)) out.push(key);
  }
  return out.slice(0, 30);
}

const sameTeams = (a, b) => a.length === b.length && a.every((f) => b.includes(f));
const shareUrl = () => `${location.origin}${location.pathname}?${SHARE_PARAM}=${encodeTeams(favs)}`;

/** The teams in this page's link, if any; the parameter is then dropped from the address bar,
 * so a reload or a bookmark doesn't bring the question back. */
function teamsFromLink() {
  const raw = params.get(SHARE_PARAM);
  if (raw == null) return [];
  const clean = new URL(location.href);
  clean.searchParams.delete(SHARE_PARAM);
  history.replaceState(null, "", clean);
  return decodeTeams(raw);
}

/** "Boston Celtics and Seattle Seahawks" (abbreviations until the team lists load). */
async function teamNames(list) {
  const names = await Promise.all(list.map(async (f) => {
    const [key, abbr] = f.split(":");
    const sport = SPORTS.find((s) => s.key === key);
    try {
      const meta = await data(sport, "meta.json");
      return meta.teams.find((t) => t.abbr === abbr)?.name || `${sport.label} ${abbr}`;
    } catch {
      return `${sport.label} ${abbr}`;
    }
  }));
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
}

/** After opening a share link: say what was followed, or ask when this browser already had other teams. */
function showIncoming(list, asked) {
  const box = document.getElementById("incoming");
  const words = el("span", { text: list.map((f) => f.replace(":", " ").toUpperCase()).join(", ") });
  teamNames(list).then((n) => (words.textContent = n));
  const close = () => {
    box.hidden = true;
    box.replaceChildren();
  };
  const button = (label, action, primary = false) => {
    const b = el("button", { type: "button", class: primary ? "button primary" : "button" }, label);
    b.addEventListener("click", () => {
      action();
      close();
    });
    return b;
  };
  const apply = (next) => {
    favs = next;
    saveFavs();
    setEditing(false);
    renderMine();
    markTodayFavs();
  };
  if (asked) {
    const here = favs.length;
    box.replaceChildren(
      el("p", {}, "This link follows ", words, `. This browser already follows ${here} team${here === 1 ? "" : "s"}.`),
      el("div", { class: "notice-buttons" },
        button("Use the link's teams", () => apply(list), true),
        button("Add them to mine", () => apply([...favs, ...list.filter((f) => !favs.includes(f))])),
        button("Keep mine", () => {})),
    );
  } else {
    box.replaceChildren(el("p", {}, "Now following ", words, " from your link."), el("div", { class: "notice-buttons" }, button("OK", () => {})));
  }
  box.hidden = false;
}

function setSharing(on) {
  sharing = on && favs.length > 0;
  document.getElementById("share-teams").setAttribute("aria-expanded", String(sharing));
  const panel = document.getElementById("share");
  panel.hidden = !sharing;
  if (sharing) renderShare(panel);
}

function renderShare(panel) {
  const url = shareUrl();
  const input = el("input", { type: "text", readonly: "", value: url, class: "share-url", "aria-label": "Link to your teams" });
  input.addEventListener("focus", () => input.select());
  const copy = el("button", { type: "button", class: "button primary" }, "Copy link");
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(url);
      copy.textContent = "Copied";
    } catch {
      input.focus();
      input.select();
      copy.textContent = "Selected: copy it";
    }
    setTimeout(() => (copy.textContent = "Copy link"), 2500);
  });
  const buttons = [copy];
  if (navigator.share) {
    const send = el("button", { type: "button", class: "button" }, "Send…");
    send.addEventListener("click", () => navigator.share({ title: "My teams · Sports Hub", url }).catch(() => {}));
    buttons.push(send);
  }
  panel.replaceChildren(
    el("p", { class: "small", text: "Open this link on your phone, or in any other browser, to follow the same teams there. It holds only your team list." }),
    el("div", { class: "share-row" }, input, buttons),
  );
}

// ---- the sport menu: this page is Home; each sport opens its own forecaster ----

// The menu's groups. Sports is the first; to link something else from the hub, add a group here:
// { title, links: [{ label, detail, url }] }. A link without a url shows as "Coming soon".
const MENU_GROUPS = [{ title: "Sports", links: SPORTS.map((s) => ({ label: s.label, detail: s.name, url: s.url })) }];

function renderSwitch() {
  const nav = document.getElementById("switch");
  const entry = (name, detail) => [el("span", { class: "sport-menu-name", text: name }), el("span", { class: "sport-menu-detail", text: detail })];
  const list = el("ul", { class: "sport-menu-list", id: "sport-menu-list", hidden: "" },
    el("li", {}, el("a", { href: "./", class: "active", "aria-current": "page" }, entry("Home", "This page"))),
    MENU_GROUPS.flatMap((g) => [
      el("li", { class: "sport-menu-group", role: "presentation", text: g.title }),
      ...g.links.map((l) => el("li", {}, l.url
        ? el("a", { href: l.url }, entry(l.label, l.detail))
        : el("span", { class: "sport-menu-soon", "aria-disabled": "true" }, entry(l.label, "Coming soon")))),
    ]));
  const button = el("button", { type: "button", class: "sport-menu-button", "aria-expanded": "false", "aria-controls": "sport-menu-list" },
    "Home", el("span", { class: "chev", "aria-hidden": "true", text: "▾" }));
  const links = () => [...list.querySelectorAll("a")];
  const setOpen = (open) => {
    list.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
  };
  button.addEventListener("click", () => setOpen(list.hidden));
  button.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      links()[0]?.focus();
    }
  });
  list.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const all = links();
    const i = all.indexOf(document.activeElement);
    all[(i + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus();
  });
  nav.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !list.hidden) {
      setOpen(false);
      button.focus();
    }
  });
  nav.addEventListener("focusout", (e) => {
    if (!nav.contains(e.relatedTarget)) setOpen(false);
  });
  document.addEventListener("click", (e) => {
    if (!nav.contains(e.target)) setOpen(false);
  });
  nav.append(button, list);
}

// ---- light or dark: the system's, unless this browser picked the other ----

const THEME_KEY = "sports-forecaster:theme";
const darkQuery = matchMedia("(prefers-color-scheme: dark)");
const systemTheme = () => (darkQuery.matches ? "dark" : "light");
function isDark() {
  return (document.documentElement.dataset.theme ?? systemTheme()) === "dark";
}

function refreshLogos() {
  for (const img of document.querySelectorAll("img[data-abbr]")) img.src = logoSrc(img);
}

function themeIcon(dark) {
  const svg = svgEl("svg", { viewBox: "0 0 24 24", width: 16, height: 16, fill: "none", stroke: "currentColor",
    "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", focusable: "false" });
  if (dark) {
    // a sun: the way back to light
    svg.append(svgEl("circle", { cx: 12, cy: 12, r: 4 }));
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const at = (r) => [12 + r * Math.cos(a), 12 + r * Math.sin(a)].map((v) => v.toFixed(2));
      const [x1, y1] = at(7);
      const [x2, y2] = at(9.5);
      svg.append(svgEl("line", { x1, y1, x2, y2 }));
    }
  } else {
    svg.append(svgEl("path", { d: "M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z" })); // a moon
  }
  return svg;
}

function renderThemeToggle() {
  const button = el("button", { type: "button", class: "theme-toggle", "aria-label": "Dark mode" });
  const draw = () => {
    const dark = isDark();
    button.replaceChildren(themeIcon(dark));
    button.setAttribute("aria-pressed", String(dark));
    button.title = dark ? "Switch to light mode" : "Switch to dark mode";
  };
  button.addEventListener("click", () => {
    const next = isDark() ? "light" : "dark";
    // picking the system's own theme goes back to following the system
    if (next === systemTheme()) delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = next;
    try {
      if (next === systemTheme()) localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, next);
    } catch {
      // private browsing: the choice lasts for this page view only
    }
    draw();
    refreshLogos();
  });
  darkQuery.addEventListener("change", () => {
    draw();
    refreshLogos();
  });
  document.getElementById("switch").after(button);
  draw();
}

// ---- my teams: the picker ----

function setEditing(on) {
  editing = on;
  const button = document.getElementById("edit-teams");
  button.textContent = on ? "Done" : favs.length ? "Edit teams" : "Pick teams";
  button.setAttribute("aria-expanded", String(on));
  const picker = document.getElementById("picker");
  picker.hidden = !on;
  if (on) renderPicker(picker);
}

async function renderPicker(picker) {
  const live = SPORTS.filter((s) => s.url);
  const sport = live.find((s) => s.key === pickerSport) || live[0];
  pickerSport = sport.key;
  const tabs = el("div", { class: "segmented", role: "group", "aria-label": "Sport" },
    SPORTS.map((s) => {
      const b = el("button", { type: "button", "aria-pressed": String(s.key === sport.key), disabled: s.url ? null : "" },
        s.label, !s.url && el("span", { class: "soon", text: " soon" }));
      b.addEventListener("click", () => {
        pickerSport = s.key;
        renderPicker(picker);
      });
      return b;
    }));
  const panel = el("div", { class: "picker-panel" }, el("p", { class: "muted small", text: "Loading teams…" }));
  picker.replaceChildren(
    el("p", { class: "small muted", text: "Tap a team to follow it; tap again to stop. A team or two per sport keeps this page quick to read." }),
    tabs,
    panel,
  );

  let meta;
  try {
    meta = await data(sport, "meta.json");
  } catch {
    panel.replaceChildren(el("p", { class: "muted small", text: `${sport.name} isn't live yet.` }));
    return;
  }
  if (pickerSport !== sport.key) return; // switched sport while loading
  const groups = new Map();
  for (const t of meta.teams || []) {
    const g = t.conference || "Teams";
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(t);
  }
  panel.replaceChildren();
  for (const [conf, teams] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    panel.append(el("h3", { class: "picker-conf", text: conf }));
    panel.append(el("div", { class: "picker-grid" },
      teams.sort((a, b) => a.name.localeCompare(b.name)).map((t) => {
        const b = el("button", { type: "button", class: "team-toggle", "aria-pressed": String(isFav(sport, t.abbr)),
          "data-fav": favKey(sport, t.abbr), title: t.name },
          logo(sport.logos, t.abbr, 24), el("span", { class: "team-toggle-name", text: t.short || t.abbr }),
          el("span", { class: "star", "aria-hidden": "true", text: "★" }));
        b.addEventListener("click", () => toggleFav(sport, t.abbr));
        return b;
      })));
  }
}

// ---- my teams: a card per team ----

function renderMine() {
  const box = document.getElementById("mine");
  box.replaceChildren();
  const button = document.getElementById("edit-teams");
  if (!editing) button.textContent = favs.length ? "Edit teams" : "Pick teams";
  document.getElementById("share-teams").hidden = !favs.length;
  if (!favs.length && sharing) setSharing(false);
  if (!favs.length) {
    box.append(el("p", { class: "empty muted", text: "Follow a team or two from each sport: their next game and win chance, recent results, ratings and injuries show up here." }));
    return;
  }
  for (const sport of SPORTS) {
    for (const f of favs) {
      const [key, abbr] = f.split(":");
      if (key !== sport.key) continue;
      const card = el("article", { class: "fav-card" });
      box.append(card);
      renderFavCard(sport, abbr, card);
    }
  }
}

const SEVERITY = ["out", "injured reserve", "suspension", "pup", "doubtful", "questionable", "day-to-day"];
const severity = (status) => {
  const s = (status || "").toLowerCase();
  const i = SEVERITY.findIndex((k) => s.includes(k));
  return i < 0 ? SEVERITY.length : i;
};

/** Where the team stands: "2nd in NFC West" (division tables) or "3rd in the East" (conference tables). */
function standingOf(standings, team) {
  for (const c of standings?.conferences || []) {
    for (const d of c.divisions || []) {
      const i = (d.teams || []).findIndex((r) => r.abbr === team.abbr);
      if (i >= 0) return { row: d.teams[i], place: `${ordinal(i + 1)} in ${d.name}` };
    }
    const i = (c.teams || []).findIndex((r) => r.abbr === team.abbr);
    if (i >= 0) {
      const row = c.teams[i];
      return { row, place: `${ordinal(Number(row.seed) || i + 1)} in the ${team.conference || c.name}` };
    }
  }
  return null;
}

async function renderFavCard(sport, abbr, card) {
  const teamUrl = sport.url ? `${sport.url}#/team/${abbr}` : null;
  const unfollow = el("button", { type: "button", class: "unfollow", title: "Stop following", "aria-label": `Stop following ${abbr}` }, "★");
  unfollow.addEventListener("click", () => toggleFav(sport, abbr));
  const title = el("h3", {}, teamUrl ? el("a", { href: teamUrl, text: abbr }) : abbr);
  const sub = el("p", { class: "muted small", text: sport.label });
  card.append(el("header", { class: "fav-head" }, logo(sport.logos, abbr, 44), el("div", { class: "fav-title" }, title, sub), unfollow));
  const body = el("div", { class: "fav-body" }, el("p", { class: "muted small", text: "Loading…" }));
  card.append(body);
  if (!sport.url) {
    body.replaceChildren(el("p", { class: "muted small", text: `${sport.name} isn't live yet.` }));
    return;
  }

  let t;
  try {
    t = await data(sport, `teams/${abbr}.json`);
  } catch {
    body.replaceChildren(el("p", { class: "muted small", text: `${sport.name} couldn't be reached.` }));
    return;
  }
  const standings = await data(sport, "standings.json").catch(() => null);
  const meta = await data(sport, "meta.json").catch(() => null);
  const team = t.team || { abbr, name: abbr };
  const rating = t.rating || {};
  const stand = standingOf(standings, team);
  const row = stand?.row;
  const record = row ? [row.wins, row.losses, Number(row.ties) ? row.ties : null].filter((x) => x != null).join("-") : rating.record;

  title.replaceChildren(el("a", { href: teamUrl, text: team.name }));
  sub.textContent = [sport.label, record, stand?.place, row?.clincher === "e" ? "eliminated" : null].filter(Boolean).join(" · ");

  const schedule = (t.schedule || []).filter((g) => !g.postponed);
  const next = schedule.find((g) => g.state !== "post");
  const done = schedule.filter((g) => g.state === "post" && g.home_pts != null && g.away_pts != null);

  const nextBox = el("div", {}, next ? nextGame(sport, abbr, next) : el("p", { class: "muted small", text: "No games left this season." }));
  if (next) {
    const redraw = () => (card.isConnected ? nextBox.replaceChildren(nextGame(sport, abbr, next)) : liveListeners.delete(redraw));
    liveListeners.add(redraw);
  }
  body.replaceChildren(
    ratingTiles(sport, t, rating, meta?.teams?.length),
    sparkline(t.history || []),
    section("Next", nextBox),
    section("Last 5", form(sport, abbr, done.slice(-5))),
    section("Injuries", injuries(t.injuries || [], teamUrl)),
    el("p", { class: "fav-more small" }, el("a", { href: teamUrl, text: `Schedule, roster and more on ${sport.name} →` })),
  );
}

const section = (label, content) => el("div", { class: "fav-section" }, el("h4", { text: label }), content);

function ratingTiles(sport, t, rating, teams) {
  const tile = (value, label, tip, cls = "") => el("div", { class: "tile", title: tip },
    el("span", { class: `tile-value ${cls}`, text: value }), el("span", { class: "tile-label", text: label }));
  const tone = (n) => (n > 0 ? "pos" : n < 0 ? "neg" : "");
  return el("div", { class: "tiles" },
    tile(t.rank ? `#${t.rank}` : "–", teams ? `Rank of ${teams}` : "Power rank", "Power rank: by net rating across the league"),
    tile(signed(rating.net), "Net", `Points of margin against an average team (${sport.units})`, tone(rating.net)),
    tile(signed(rating.off), "Offense", `Scoring above an average team (${sport.units})`, tone(rating.off)),
    tile(signed(rating.def), "Defense", `Points kept off the board compared with an average team (${sport.units}); higher is better`, tone(rating.def)),
  );
}

/** The net rating through the season, with a dashed line at zero (an average team). */
function sparkline(history) {
  const pts = history.map((h) => h.net).filter((v) => Number.isFinite(v));
  if (pts.length < 2) return null;
  const w = 240, h = 40, pad = 3;
  const lo = Math.min(0, ...pts), hi = Math.max(0, ...pts), span = hi - lo || 1;
  const x = (i) => pad + (i * (w - 2 * pad)) / (pts.length - 1);
  const y = (v) => pad + ((hi - v) * (h - 2 * pad)) / span;
  const svg = svgEl("svg", { viewBox: `0 0 ${w} ${h}`, class: "spark", role: "img", preserveAspectRatio: "none",
    "aria-label": `Net rating this season: from ${signed(pts[0])} to ${signed(pts[pts.length - 1])}` });
  svg.append(svgEl("line", { x1: pad, x2: w - pad, y1: y(0), y2: y(0), class: "spark-zero" }));
  svg.append(svgEl("polyline", { points: pts.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" "), class: "spark-line" }));
  svg.append(svgEl("circle", { cx: x(pts.length - 1), cy: y(pts[pts.length - 1]), r: 2.6, class: "spark-dot" }));
  return el("div", { class: "spark-wrap" }, svg, el("span", { class: "muted small", text: "Net rating this season" }));
}

function nextGame(sport, abbr, g) {
  const home = g.home === abbr;
  const opp = home ? g.away : g.home;
  const l = liveOf(sport, g.id);
  if (l && (l.state === "in" || l.state === "post") && l.home_pts != null) {
    const mine = home ? l.home_pts : l.away_pts;
    const theirs = home ? l.away_pts : l.home_pts;
    return el(g.has_page ? "a" : "div", { class: "next", href: g.has_page ? `${sport.url}#/game/${g.id}` : null },
      el("span", { class: `when ${l.state === "in" ? "live" : ""}`, text: l.state === "in" ? `Live · ${l.detail}` : l.detail || "Final" }),
      el("span", { class: "opp" }, el("span", { class: "muted", text: home ? "vs" : "@" }), logo(sport.logos, opp), el("span", { class: "abbr", text: opp })),
      el("span", { class: "chance" }, el("strong", { class: mine > theirs ? "pos" : mine < theirs ? "neg" : "", text: `${mine}–${theirs}` })));
  }
  const started = g.state === "in" || Date.parse(g.tip) <= Date.now();
  const f = g.forecast;
  const p = f && f.p_home != null ? (home ? f.p_home : 1 - f.p_home) : null;
  const mine = f ? Math.round(home ? f.home_pts : f.away_pts) : null;
  const theirs = f ? Math.round(home ? f.away_pts : f.home_pts) : null;
  const tag = g.has_page ? "a" : "div";
  return el(tag, { class: "next", href: g.has_page ? `${sport.url}#/game/${g.id}` : null },
    el("span", { class: `when ${started ? "live" : ""}`, text: started ? "Starting" : when(g.tip) }),
    el("span", { class: "opp" }, el("span", { class: "muted", text: g.neutral ? "vs" : home ? "vs" : "@" }), logo(sport.logos, opp), el("span", { class: "abbr", text: opp })),
    p != null
      ? el("span", { class: "chance" }, el("strong", { class: p >= 0.5 ? "pos" : "neg", text: pct(p) }), el("span", { class: "muted small", text: ` to win · ${mine}–${theirs}` }))
      : el("span", { class: "muted small", text: "Forecast in the week of the game" }));
}

function form(sport, abbr, games) {
  if (!games.length) return el("p", { class: "muted small", text: "No games yet this season." });
  const boxes = games.map((g) => {
    const home = g.home === abbr;
    const mine = home ? g.home_pts : g.away_pts;
    const theirs = home ? g.away_pts : g.home_pts;
    const res = mine > theirs ? "W" : mine < theirs ? "L" : "T";
    const opp = home ? g.away : g.home;
    const words = `${res} ${mine}-${theirs} ${home ? "vs" : "@"} ${opp}, ${shortDate(g.date)}`;
    return el(g.has_page ? "a" : "span", { class: `form-box form-${res}`, href: g.has_page ? `${sport.url}#/game/${g.id}` : null, title: words, "aria-label": words }, res);
  });
  const last = games[games.length - 1];
  const home = last.home === abbr;
  const mine = home ? last.home_pts : last.away_pts;
  const theirs = home ? last.away_pts : last.home_pts;
  const res = mine > theirs ? "Won" : mine < theirs ? "Lost" : "Tied";
  return el("div", { class: "form" }, el("div", { class: "form-boxes" }, boxes),
    el("span", { class: "muted small", text: `${res} ${mine}–${theirs} ${home ? "vs" : "@"} ${home ? last.away : last.home}` }));
}

function injuries(list, teamUrl) {
  const shown = list.filter((i) => (i.status || "").toLowerCase() !== "active").sort((a, b) => severity(a.status) - severity(b.status));
  if (!shown.length) return el("p", { class: "muted small", text: "Nobody on the injury report." });
  const top = shown.slice(0, 3);
  return el("div", {},
    el("ul", { class: "inj" }, top.map((i) => el("li", {},
      el("span", { class: "inj-name", text: i.name }),
      i.pos && el("span", { class: "muted small", text: ` ${i.pos}` }),
      el("span", { class: `inj-status ${severity(i.status) <= 2 ? "serious" : ""}`, text: i.status || "" })))),
    shown.length > top.length && el("a", { class: "small", href: teamUrl, text: `+${shown.length - top.length} more` }));
}

// ---- today's games ----

function gameRow(sport, saved) {
  const l = liveOf(sport, saved.id);
  const g = l && l.state ? { ...saved, state: l.state, home_pts: l.home_pts ?? saved.home_pts, away_pts: l.away_pts ?? saved.away_pts } : saved;
  const tip = Date.parse(g.tip);
  const started = g.state === "in";
  const final = g.state === "post";
  let status;
  if (g.postponed) status = "Postponed";
  else if (final) status = l?.detail && /OT|\//.test(l.detail) ? l.detail : "Final";
  else if (started) status = l?.detail || "Live";
  else if (tip <= Date.now()) status = "Starting";
  else status = new Date(tip).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

  const showScore = (final || started) && g.home_pts != null && g.away_pts != null;
  const side = (abbr, pts, won) =>
    el("span", { class: "side" }, logo(sport.logos, abbr), el("span", { class: "abbr", text: abbr }),
      showScore && el("span", { class: `pts ${won ? "won" : ""}`, text: String(pts) }));
  const f = g.forecast;
  const pick = f && f.p_home != null ? (f.p_home >= 0.5 ? [g.home, f.p_home] : [g.away, 1 - f.p_home]) : null;
  return el("a", { class: "game", href: `${sport.url}#/game/${g.id}`, title: `${g.away} at ${g.home}: open the game page`,
    "data-sport": sport.key, "data-home": g.home, "data-away": g.away, "data-tip": String(tip), "data-state": g.state },
    el("span", { class: `status ${started && !final ? "live" : ""}`, text: status }),
    el("span", { class: "matchup" },
      side(g.away, g.away_pts, final && g.away_pts > g.home_pts),
      el("span", { class: "at muted", text: "@" }),
      side(g.home, g.home_pts, final && g.home_pts > g.away_pts),
      el("span", { class: "fav-mark", "aria-label": "one of your teams", text: "★" })),
    el("span", { class: "pick" }, pick ? [el("span", { class: "muted small", text: "Forecast " }), `${pick[0]} ${pct(pick[1])}`] : el("span", { class: "muted", text: "–" })),
  );
}

/** Star today's games that involve one of your teams. */
function markTodayFavs() {
  for (const row of document.querySelectorAll(".game[data-sport]")) {
    const key = row.dataset.sport;
    const mine = favs.includes(`${key}:${row.dataset.home}`) || favs.includes(`${key}:${row.dataset.away}`);
    row.classList.toggle("is-fav", mine);
  }
}

async function renderToday(sport, box) {
  const head = el("h3", { class: "sport-head" }, el("a", { href: sport.url, text: sport.label }));
  box.append(head);
  const note = (text) => box.append(el("p", { class: "muted small", text }));
  try {
    await data(sport, "meta.json");
  } catch {
    note(`${sport.name} isn't live yet.`);
    return;
  }
  let games = [];
  try {
    // The site is up, so a day with no file is a day without games (a cross-site 404 reads as a failed fetch).
    games = (await data(sport, `days/${today}.json`)).games || [];
  } catch {
    games = [];
  }
  if (!games.length) {
    note(`No ${sport.label} games today.`);
    return;
  }
  games = games.slice().sort((a, b) => Date.parse(a.tip) - Date.parse(b.tip));
  head.append(el("span", { class: "muted small", text: ` ${games.length} game${games.length === 1 ? "" : "s"}` }));
  const list = el("div", { class: "games" });
  box.append(list);
  const draw = () => {
    list.replaceChildren(...games.map((g) => gameRow(sport, g)));
    markTodayFavs();
  };
  draw();
  liveListeners.add(draw);
}

// ---- around the leagues: a card per forecaster ----

async function renderLeague(sport, card) {
  card.append(el("h3", {}, sport.url ? el("a", { href: sport.url, text: sport.name }) : sport.name));
  card.append(el("p", { class: "muted small", text: sport.blurb }));
  if (!sport.url) {
    card.classList.add("soon");
    card.append(el("p", { class: "badge", text: "Coming soon" }));
    return;
  }
  const facts = el("p", { class: "small muted", text: "Loading…" });
  card.append(facts);

  let m;
  try {
    m = await data(sport, "meta.json");
  } catch {
    facts.textContent = "Not live yet.";
    return;
  }
  facts.textContent = `${m.season_label} season · updated ${ago(m.generated_at)}`;

  const [ratings, track, seasons] = await Promise.allSettled([
    data(sport, "ratings.json"), data(sport, "track-record.json"), data(sport, "seasons/index.json")]);

  const model = track.status === "fulfilled" ? track.value.summary?.model : null;
  card.append(el("p", { class: "small" }, model?.n
    ? [el("strong", { text: pct(model.accuracy) }), ` of locked forecasts right this season (${model.n} game${model.n === 1 ? "" : "s"})`]
    : el("span", { class: "muted", text: "No graded forecasts yet this season." })));

  if (ratings.status === "fulfilled") {
    const top = (ratings.value.teams || []).slice().sort((a, b) => a.rank - b.rank).slice(0, 5);
    card.append(el("h4", { text: "Power ratings" }));
    card.append(el("ol", { class: "top5" }, top.map((r) => el("li", {},
      el("span", { class: "rank muted", text: String(r.rank) }),
      logo(sport.logos, r.abbr),
      el("a", { href: `${sport.url}#/team/${r.abbr}`, class: "abbr", text: r.abbr }),
      el("span", { class: "fav-mark-inline", "data-fav-mark": favKey(sport, r.abbr), hidden: isFav(sport, r.abbr) ? null : "",
        "aria-label": "one of your teams", text: "★" }),
      el("span", { class: "muted small", text: r.record || "" }),
      el("span", { class: `net ${r.net > 0 ? "pos" : r.net < 0 ? "neg" : ""}`, text: signed(r.net) })))));
  }

  card.append(el("p", { class: "links" },
    el("a", { href: sport.url, text: "Games & standings" }),
    el("a", { href: `${sport.url}#/ratings`, text: "All ratings" }),
    el("a", { href: `${sport.url}#/track-record`, text: "Track record" }),
    el("a", { href: `${sport.url}#/methodology`, text: "How it works" })));

  // The archive: every season on file, opening that season's final standings and games.
  if (seasons.status === "fulfilled" && seasons.value.seasons?.length) {
    const list = seasons.value.seasons.slice().sort((a, b) => b.season - a.season);
    const current = seasons.value.current;
    // "Past seasons…" labels the closed list but isn't one of its choices
    const select = el("select", { "aria-label": `${sport.name}: open a past season` },
      el("option", { value: "", text: "Past seasons…", disabled: "", selected: "", hidden: "" }),
      list.filter((s) => s.season !== current).map((s) => el("option", { value: String(s.season), text: s.label })));
    select.addEventListener("change", () => {
      if (select.value) location.href = `${sport.url}#/?season=${select.value}`;
    });
    // coming back to this page (the back button) shows the label again, so the same season can be picked twice
    addEventListener("pageshow", () => { select.value = ""; });
    const oldest = list[list.length - 1].label;
    card.append(el("p", { class: "archive small" }, el("span", { class: "muted", text: `Archive back to ${oldest}` }), select));
  }
}

function main() {
  renderSwitch();
  renderThemeToggle();
  document.getElementById("edit-teams").addEventListener("click", () => setEditing(!editing));
  document.getElementById("share-teams").addEventListener("click", () => setSharing(!sharing));

  const linked = teamsFromLink();
  const differs = linked.length > 0 && !sameTeams(linked, favs);
  const ask = differs && favs.length > 0;
  if (differs && !ask) {
    favs = linked; // nothing followed here yet: just take the link's teams
    saveFavs();
  }
  renderMine();
  if (!favs.length) setEditing(true); // first visit: open the picker
  if (differs) showIncoming(linked, ask);

  const dateWords = new Intl.DateTimeFormat([], { timeZone: ET, weekday: "long", month: "long", day: "numeric" }).format(new Date());
  document.getElementById("today-title").textContent = `Today · ${dateWords}`;
  const todayBox = document.getElementById("today");
  const leagues = document.getElementById("leagues");
  for (const sport of SPORTS) {
    if (sport.url) {
      const box = el("div", { class: "today-sport" });
      todayBox.append(box);
      renderToday(sport, box);
    }
    const card = el("article", { class: "card" });
    leagues.append(card);
    renderLeague(sport, card);
  }
  pollLive();
}

main();
