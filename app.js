"use strict";
// Personal Planner for iPhone: reads and writes the same files as the PC app, in OneDrive\PersonalPlanner,
// through Microsoft Graph. Nothing is stored anywhere else; a copy is kept on the phone for offline viewing.
// This file is the core (sign-in, files, navigation, sheets) plus Today, Calendar and the Food diary.
// Each other section lives in its own file and registers itself in PAGES and ACT.

const CFG = Object.assign({ folder: "PersonalPlanner", authority: "https://login.microsoftonline.com/consumers" }, window.PLANNER_CONFIG || {});
const SCOPES = ["Files.ReadWrite"];
const GRAPH = "https://graph.microsoft.com/v1.0";

const TYPES = {
  Work: ["#4C8DF6", "💼"], Meeting: ["#8E7CF0", "👥"], Personal: ["#3FB27F", "🏠"], Event: ["#F2994A", "🎉"],
  Holiday: ["#00838F", "🏖️"], Birthday: ["#EC6FB0", "🎁"], Health: ["#D6336C", "❤️"], Travel: ["#D4B13A", "✈️"], Reminder: ["#8B949E", "🔔"],
};
const MEALS = ["Breakfast", "Lunch", "Dinner", "Snack"];
const NUTRIENTS = [["Calories", "kcal"], ["Protein", "g"], ["Carbs", "g"], ["Fat", "g"], ["SatFat", "g"], ["Fibre", "g"], ["Sodium", "mg"]];
const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = n => String(n).padStart(2, "0");

// ---------- dates and .NET formats ----------
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayOnly = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const sameDay = (a, b) => ymd(a) === ymd(b);
const today = () => dayOnly(new Date());
/** A .NET DateTime string as local time (the offset, if any, is ignored: the PC writes local times). */
function parseLocal(s) {
  const m = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d)(?::(\d\d))?)?/.exec(s || "");
  return m ? new Date(+m[1], m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) : null;
}
/** The "yyyy-MM-dd" part of a .NET DateTime string. */
const dayKey = s => String(s || "").slice(0, 10);
const localStamp = d => `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
function offsetStamp(d) {
  const o = -d.getTimezoneOffset(), sign = o >= 0 ? "+" : "-", a = Math.abs(o);
  return `${localStamp(d)}${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}
/** Midnight of a day, written the way .NET writes a date with no time zone. */
const dateStamp = d => `${ymd(d)}T00:00:00`;
/**
 * Writes a DateTime in the same style as the file already uses for that field: with an offset ("…+02:00", what .NET
 * writes for DateTime.Now / Today) or without (what it writes for a date picked in the PC app). Falls back to `fallback`.
 */
function stampLike(samples, d, fallback = "local") {
  const s = (samples || []).find(x => typeof x === "string" && x.length >= 10);
  const offset = s ? /(Z|[+-]\d\d:\d\d)$/.test(s) : fallback === "offset";
  return offset ? offsetStamp(d) : localStamp(d);
}
/** TimeSpan "d.hh:mm:ss" or "hh:mm:ss" to milliseconds. */
function parseSpan(s) {
  const m = /^(-)?(?:(\d+)\.)?(\d+):(\d+)(?::(\d+))?(?:\.\d+)?$/.exec(s || "");
  if (!m) return 0;
  const ms = (((+(m[2] || 0)) * 24 + +m[3]) * 60 + +m[4]) * 60000 + (+(m[5] || 0)) * 1000;
  return m[1] ? -ms : ms;
}
function formatSpan(ms) {
  let s = Math.max(0, Math.round(ms / 1000));
  const d = Math.floor(s / 86400); s %= 86400;
  const t = `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s % 3600 / 60))}:${pad(s % 60)}`;
  return d ? `${d}.${t}` : t;
}
const MIN = 60000, HOUR = 3600000, DAY = 86400000;
/** "HH:mm" from a time input to a TimeSpan string, and back. */
const hmToSpan = hm => { const [h, m] = (hm || "0:0").split(":"); return formatSpan((+h * 60 + +m) * MIN); };
const spanToHm = s => { const ms = parseSpan(s); return `${pad(Math.floor(ms / HOUR) % 24)}:${pad(Math.floor(ms % HOUR / MIN))}`; };
const time12 = d => { const h = d.getHours() % 12 || 12; return `${h}:${pad(d.getMinutes())} ${d.getHours() < 12 ? "AM" : "PM"}`; };
const spanTime12 = s => time12(new Date(2000, 0, 1, 0, 0, parseSpan(s) / 1000));
const niceDay = d => `${DOW[(d.getDay() + 6) % 7]}, ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`;
const niceDate = d => `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)} ${d.getFullYear()}`;
const durText = ms => { const m = Math.round(ms / MIN), h = Math.floor(m / 60); return h ? (m % 60 ? `${h}h ${m % 60}m` : `${h}h`) : `${m}m`; };
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
  const r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 3 | 8)).toString(16); }));
const round1 = n => Math.round((+n || 0) * 10) / 10;
const num = (v, dp = 0) => (+v || 0).toLocaleString("en-GB", { minimumFractionDigits: 0, maximumFractionDigits: dp });
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

// ---------- icons (simple line icons, drawn with the text colour) ----------
const ICON = {
  chev: '<path d="M9 5l7 7-7 7"/>', left: '<path d="M15 5l-7 7 7 7"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  wallet: '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18M16 15h2"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 21V5"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  plane: '<path d="M3 13l18-7-5 15-4-6-6-2z"/>',
  board: '<rect x="3" y="4" width="5" height="16" rx="1"/><rect x="10" y="4" width="5" height="10" rx="1"/><rect x="17" y="4" width="4" height="13" rx="1"/>',
  recipe: '<path d="M6 3h10l3 3v15H6z"/><path d="M9 9h7M9 13h7M9 17h4"/>',
  cart: '<path d="M3 4h2l2.5 11h11L21 8H7"/><circle cx="9" cy="19" r="1.5"/><circle cx="17" cy="19" r="1.5"/>',
  alarm: '<circle cx="12" cy="13" r="7"/><path d="M12 9v4l2.5 2M5 4L3 6M19 4l2 2"/>',
};
const icon = (n, cls = "i") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICON[n] || ""}</svg>`;

// ---------- small HTML builders shared by every section ----------
/** A list row. With `act` it's a button. */
function row({ act, arg, title, sub, right, dot, lead, chev, cls = "", html } = {}) {
  const tag = act ? "button" : "div";
  const attrs = act ? ` data-act="${esc(act)}"${arg != null ? ` data-arg="${esc(arg)}"` : ""}` : "";
  return `<${tag} class="row ${cls}"${attrs}>${dot ? `<span class="dot" style="background:${esc(dot)}"></span>` : ""}${lead || ""}
    <div class="main">${title != null ? `<div class="title">${title}</div>` : ""}${sub ? `<div class="sub">${sub}</div>` : ""}${html || ""}</div>
    ${right != null ? `<div class="right">${right}</div>` : ""}${chev ? icon("chev", "i chev") : ""}</${tag}>`;
}
const tickBox = on => `<span class="tick ${on ? "on" : ""}" role="checkbox" aria-checked="${!!on}">${icon("check")}</span>`;
const empty = (title, text = "") => `<div class="empty"><b>${esc(title)}</b>${esc(text)}</div>`;
const meter = (ratio, cls = "") => `<div class="meter ${cls}"><i style="width:${Math.max(0, Math.min(100, (ratio || 0) * 100)).toFixed(1)}%"></i></div>`;
const seg = (items, current, act) => `<div class="seg" role="tablist">${items.map(([v, label]) =>
  `<button role="tab" aria-selected="${v === current}" class="${v === current ? "on" : ""}" data-act="${act}" data-arg="${esc(v)}">${esc(label)}</button>`).join("")}</div>`;
/** The day being shown, big, with labelled Previous / Today / Next buttons under it. */
const dateBar = (d, act) => {
  const rel = sameDay(d, today()) ? "Today" : sameDay(d, addDays(today(), 1)) ? "Tomorrow" : sameDay(d, addDays(today(), -1)) ? "Yesterday" : "";
  return `<div class="datebar"><div class="when">${rel ? `${rel}, ` : ""}${niceDay(d)}</div><div class="navbtns">
    <button data-act="${act}" data-arg="-1">‹ Previous</button>${rel === "Today" ? "" : `<button data-act="${act}" data-arg="0">Today</button>`}<button data-act="${act}" data-arg="1">Next ›</button></div></div>`;
};
/** Same for a month. */
const monthBar = (d, act, nowLabel = "This month") => {
  const isNow = d.getFullYear() === new Date().getFullYear() && d.getMonth() === new Date().getMonth();
  return `<div class="datebar"><div class="when">${MONTHS[d.getMonth()]} ${d.getFullYear()}</div><div class="navbtns">
    <button data-act="${act}" data-arg="-1">‹ Previous</button>${isNow ? "" : `<button data-act="${act}" data-arg="0">${nowLabel}</button>`}<button data-act="${act}" data-arg="1">Next ›</button></div></div>`;
};
const field = (label, inner) => `<div class="field"><label>${esc(label)}</label>${inner}</div>`;
const numIn = (id, value, { decimal = true, unit = "", min = 0, max } = {}) =>
  `<div class="unit"><input id="${id}" type="number" ${decimal ? 'inputmode="decimal" step="any"' : 'inputmode="numeric" step="1"'} min="${min}"${max != null ? ` max="${max}"` : ""} value="${value ?? ""}">${unit ? `<span>${esc(unit)}</span>` : ""}</div>`;
const val = id => $("#" + id)?.value ?? "";
const numVal = id => { const v = parseFloat(val(id)); return Number.isFinite(v) ? v : null; };
const skeleton = () => `<div style="height:12px"></div>${'<div class="skel"></div>'.repeat(5)}`;

// ---------- sign-in ----------
let pca, account;
async function initAuth() {
  if (!CFG.clientId || CFG.clientId.startsWith("PASTE")) throw new Error("setup");
  pca = new msal.PublicClientApplication({
    auth: { clientId: CFG.clientId, authority: CFG.authority, redirectUri: location.origin + location.pathname.replace(/index\.html$/, "") },
    cache: { cacheLocation: "localStorage" },
  });
  await pca.initialize();
  const result = await pca.handleRedirectPromise();
  account = result?.account || pca.getAllAccounts()[0] || null;
}
async function token() {
  if (!account) { await pca.loginRedirect({ scopes: SCOPES }); throw new Error("redirecting"); }
  try { return (await pca.acquireTokenSilent({ scopes: SCOPES, account })).accessToken; }
  catch (e) { await pca.acquireTokenRedirect({ scopes: SCOPES, account }); throw new Error("redirecting"); }
}

// ---------- OneDrive files ----------
/** name -> { data, etag, fresh } (fresh = read from OneDrive this session; data is null when the file doesn't exist yet) */
const files = {};
const NO_COPY = new Set(["health.json"]); // too big to keep a phone copy of
const itemUrl = name => `${GRAPH}/me/drive/root:/${encodeURIComponent(CFG.folder)}/${name.split("/").map(encodeURIComponent).join("/")}`;
/** What a file starts as when the phone is the first to write it. Files not listed here are only created by the PC. */
const DEFAULTS = {
  "appointments.json": () => [],
  "alarms.json": () => ({ FocusBell: true, Alarms: [] }),
  "day-plans.json": () => ({ Templates: [], Plans: [], MonthTemplates: [] }),
};

async function load(name, optional = false) {
  const auth = { Authorization: `Bearer ${await token()}` };
  const meta = await fetch(itemUrl(name), { headers: auth });
  if (meta.status === 404 && optional) { files[name] = { data: null, etag: null, fresh: true }; return null; }
  if (!meta.ok) throw new Error(`Couldn't open ${name} in OneDrive (${meta.status}).`);
  const item = await meta.json();
  const body = await fetch(item["@microsoft.graph.downloadUrl"]);
  if (!body.ok) throw new Error(`Couldn't download ${name} (${body.status}).`);
  let text = await body.text();
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const data = JSON.parse(text);
  files[name] = { data, etag: item.eTag, fresh: true };
  keepCopy(name);
  return data;
}
function keepCopy(name) {
  if (NO_COPY.has(name)) return;
  try { localStorage.setItem("copy:" + name, JSON.stringify({ data: files[name].data })); } catch { /* full: offline copy is optional */ }
}

/**
 * Changes a file safely: applies the change to the latest copy and saves it only if nobody (the PC) has saved
 * in between; if they have, it re-reads the file and applies the change again, so neither side's edit is lost.
 * The whole file goes back as it came, so fields this app doesn't know about are kept.
 * `change` may return false to say there's nothing to save.
 */
async function update(name, change) {
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt > 0 || !files[name]?.fresh) await load(name, true);
    const f = files[name];
    const data = f.data != null ? structuredClone(f.data) : DEFAULTS[name]?.();
    if (data == null) throw new Error(`${name} isn't in OneDrive yet. Open that section on the PC first.`);
    if (change(data) === false) return f.data;
    const res = await fetch(`${itemUrl(name)}:/content`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${await token()}`, "Content-Type": "application/json", ...(f.etag ? { "If-Match": f.etag } : { "If-None-Match": "*" }) },
      body: JSON.stringify(data, null, 2),
    });
    if (res.status === 412 || res.status === 409) continue; // the PC saved first: reload and redo
    if (!res.ok) throw new Error(`Couldn't save ${name} (${res.status}).`);
    const item = await res.json();
    files[name] = { data, etag: item.eTag, fresh: true };
    keepCopy(name);
    return data;
  }
  throw new Error(`${name} keeps changing on the PC. Try again in a moment.`);
}

function offlineCopy(name) {
  try { const c = JSON.parse(localStorage.getItem("copy:" + name)); if (c && "data" in c) { files[name] = { data: c.data, etag: null, fresh: false }; return true; } } catch { }
  return false;
}
const data = name => files[name]?.data ?? null;

// ---------- navigation ----------
/** id -> { title: string | arg => string, files: [file names to load first], render: arg => html, fab?: arg => { label, act, arg }, after?: arg => void } */
const PAGES = {};
/** Page -> [colour (the PC tracker's colour, --sec-*), icon] shown beside the title. */
const SECTION = { finance: ["fin", "wallet"], spiritual: ["spi", "book"], health: ["hea", "heart"], travel: ["tra", "plane"], trip: ["tra", "plane"],
  projects: ["pro", "board"], project: ["pro", "board"], recipes: ["foo", "recipe"], recipe: ["foo", "recipe"], shopping: ["foo", "cart"], alarms: ["pla", "alarm"] };
/** data-act name -> (arg, element, event) => void */
const ACT = {};
let tab = "today", stack = [];
const cur = () => stack[stack.length - 1] || { page: tab };
function go(page, arg) { stack.push({ page, arg }); render(); window.scrollTo(0, 0); }

function render() {
  document.querySelectorAll("#tabs button").forEach(b => { const on = b.dataset.tab === tab; b.classList.toggle("on", on); b.setAttribute("aria-current", on ? "page" : "false"); });
  const { page, arg } = cur();
  const p = PAGES[page];
  if (!p) { stack = []; tab = "today"; return render(); }
  $("#back").hidden = !stack.length;
  if (stack.length) { const prev = stack[stack.length - 2] || { page: tab }, pp = PAGES[prev.page]; $("#backLabel").textContent = typeof pp.title === "function" ? pp.title(prev.arg) : pp.title; }
  const title = typeof p.title === "function" ? p.title(arg) : p.title, sec = SECTION[page];
  $("#heading").innerHTML = (sec ? `<span style="color:var(--sec-${sec[0]});display:flex">${icon(sec[1])}</span>` : "") + esc(title);
  const fab = $("#fab");
  fab.hidden = true;
  const need = (p.files || []).filter(n => !(n in files));
  if (need.length) {
    $("#view").innerHTML = skeleton();
    ensure(need).then(ok => { if (ok && cur().page === page) render(); });
    return;
  }
  const html = p.render(arg);
  if (typeof html === "string") $("#view").innerHTML = html;
  // The page's main action, as a big button in thumb reach.
  const f = p.fab?.(arg);
  if (f) { fab.innerHTML = `${icon("plus")}<span>${esc(f.label)}</span>`; fab.dataset.act = f.act; if (f.arg != null) fab.dataset.arg = f.arg; else delete fab.dataset.arg; fab.hidden = false; }
  p.after?.(arg);
}

/** Loads files a page needs (on first visit), falling back to the phone's copy when offline. */
async function ensure(names) {
  pending(1);
  try {
    await Promise.all(names.map(n => load(n, true)));
    return true;
  } catch (e) {
    if (e.message === "redirecting") return false;
    const all = names.every(n => n in files || offlineCopy(n));
    if (all) { banner("You're seeing the copy saved on this phone. Couldn't reach OneDrive.", () => refreshAll(true)); return true; }
    $("#view").innerHTML = `<div class="center"><p>${esc(errMessage(e))}</p><button class="btn" data-act="retry">Try again</button></div>`;
    return false;
  } finally { pending(-1); }
}
ACT.retry = () => render();

// ---------- feedback: progress bar, banner, toast ----------
let busyCount = 0;
function pending(n) { busyCount = Math.max(0, busyCount + n); $("#progress").hidden = busyCount === 0; }
const errMessage = e => navigator.onLine ? e.message : "You're offline. Changes need an internet connection.";
/** Runs a OneDrive task with the progress bar showing; a failure shows as a red toast. */
async function busy(fn) {
  pending(1);
  try { return await fn(); }
  catch (e) { if (e.message !== "redirecting") toast(errMessage(e), { error: true }); }
  finally { pending(-1); }
}
let bannerRetry = null;
function banner(msg, retry) {
  bannerRetry = retry;
  $("#banner").innerHTML = `<span>${esc(msg)}</span>${retry ? `<button data-act="bannerRetry">Retry</button>` : ""}<button data-act="bannerClose" aria-label="Dismiss">Dismiss</button>`;
  $("#banner").hidden = false;
}
const hideBanner = () => { $("#banner").hidden = true; };
ACT.bannerRetry = () => { hideBanner(); bannerRetry?.(); };
ACT.bannerClose = hideBanner;

let toastTimer;
/** A short message above the tab bar; with `undo`, offers an Undo button for a few seconds. */
function toast(msg, { error = false, undo = null } = {}) {
  const t = $("#toast");
  t.innerHTML = `<span>${esc(msg)}</span>${undo ? `<button id="undoBtn">Undo</button>` : ""}`;
  t.classList.toggle("err", error);
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.hidden = true, undo ? 6000 : error ? 5000 : 2500);
  if (undo) $("#undoBtn").onclick = () => { t.hidden = true; busy(async () => { await undo(); render(); toast("Put back"); }); };
}

// ---------- bottom sheet ----------
/**
 * Opens a sheet. `save` puts a sticky Save button at the bottom; wire it with onSave(). Close with Cancel,
 * a tap above the sheet, or a swipe down on the handle.
 */
function sheet(title, body, { save = null, cancel } = {}) {
  $("#sheetBody").innerHTML = `<div class="sheet-head"><h3>${esc(title)}</h3><button data-act="close">${esc(cancel || (save ? "Cancel" : "Done"))}</button></div>${body}`;
  $("#sheetFoot").innerHTML = save ? `<button class="btn" id="sheetSave">${esc(save)}</button>` : "";
  $("#sheet").hidden = false;
  $("#sheetBody").scrollTop = 0;
}
function closeSheet() { $("#sheet").hidden = true; $("#sheetBody").innerHTML = ""; $("#sheetFoot").innerHTML = ""; $("#sheetPanel").style.transform = ""; }
ACT.close = closeSheet;
/** Runs `fn` when Save is tapped, showing "Saving…" and stopping double taps. `fn` returns false to stay open (e.g. a missing field). */
function onSave(fn, done) {
  const b = $("#sheetSave"); if (!b) return;
  b.onclick = async () => {
    if (b.disabled) return;
    const label = b.textContent; b.disabled = true; b.textContent = "Saving…";
    let ok;
    await busy(async () => { ok = await fn(); });
    if (ok !== false && ok !== undefined) { closeSheet(); if (done) toast(done); render(); }
    else if (document.body.contains(b)) { b.disabled = false; b.textContent = label; }
  };
}
// Swipe the sheet down by its handle or title bar to close it.
(function sheetSwipe() {
  const panel = $("#sheetPanel"); let y0 = null, dy = 0;
  panel.addEventListener("touchstart", e => { if (!e.target.closest(".grab, .sheet-head")) return; y0 = e.touches[0].clientY; dy = 0; panel.style.transition = "none"; }, { passive: true });
  panel.addEventListener("touchmove", e => { if (y0 == null) return; dy = Math.max(0, e.touches[0].clientY - y0); panel.style.transform = `translateY(${dy}px)`; }, { passive: true });
  panel.addEventListener("touchend", () => {
    if (y0 == null) return; y0 = null;
    panel.style.transition = "transform .18s ease-out";
    if (dy > 90) closeSheet(); else panel.style.transform = "";
  });
})();
// Pull down at the top of a page to reload from OneDrive.
(function pullToRefresh() {
  const ptr = $("#ptr"); let y0 = null, h = 0;
  document.addEventListener("touchstart", e => { if (!$("#sheet").hidden || window.scrollY > 0 || e.target.closest("nav")) return; y0 = e.touches[0].clientY; h = 0; }, { passive: true });
  document.addEventListener("touchmove", e => {
    if (y0 == null) return;
    h = Math.max(0, Math.min(64, (e.touches[0].clientY - y0) / 2.5));
    ptr.style.height = h + "px"; ptr.textContent = h >= 52 ? "Release to refresh" : h > 16 ? "Pull to refresh" : "";
  }, { passive: true });
  document.addEventListener("touchend", () => { if (y0 == null) return; y0 = null; ptr.style.height = "0"; ptr.textContent = ""; if (h >= 52) refreshAll(true); });
})();

document.addEventListener("click", e => {
  const tabBtn = e.target.closest("[data-tab]");
  if (tabBtn) { const same = tab === tabBtn.dataset.tab && !stack.length; tab = tabBtn.dataset.tab; stack = []; render(); if (!same) window.scrollTo(0, 0); else window.scrollTo({ top: 0, behavior: "smooth" }); return; }
  const t = e.target.closest("[data-act]");
  if (!t) { if (e.target.id === "sheet") closeSheet(); return; }
  ACT[t.dataset.act]?.(t.dataset.arg, t, e);
});
ACT.back = () => { stack.pop(); render(); };
ACT.go = arg => { const i = arg.indexOf(":"); go(i < 0 ? arg : arg.slice(0, i), i < 0 ? undefined : arg.slice(i + 1)); };
ACT.refresh = () => refreshAll(true);
ACT.signin = () => busy(() => pca.loginRedirect({ scopes: SCOPES }));

// ---------- loading ----------
const CORE = ["appointments.json", "food.json", "day-plans.json"];
const holidays = {};
async function loadHolidays() {
  const y = new Date().getFullYear();
  await Promise.all([y, y + 1].map(async yr => { try { holidays[yr] = await load(`holidays/ZA-${yr}.json`, true); } catch { } }));
}
/** Reloads everything the phone has open (the PC may have changed it). health.json only when Health is showing. */
async function refreshAll(say = false) {
  const p = PAGES[cur().page];
  const names = new Set(CORE);
  for (const n of Object.keys(files)) if (!n.startsWith("holidays/") && (n !== "health.json" || p?.files?.includes(n))) names.add(n);
  pending(1);
  try {
    await Promise.all([...names].map(n => load(n, true)));
    await loadHolidays();
    hideBanner();
    if ($("#sheet").hidden) render();
    if (say) toast("Up to date");
  } catch (e) {
    if (e.message !== "redirecting") banner(navigator.onLine ? e.message : "You're offline. Showing the copy saved on this phone.", () => refreshAll(true));
  } finally { pending(-1); }
}
// Pull the latest from OneDrive when coming back to the app.
document.addEventListener("visibilitychange", () => { if (!document.hidden && account) refreshAll(); });

// ---------- calendar logic (matches the PC app) ----------
const appts = () => data("appointments.json") || [];
const dayCount = a => a.AllDay ? Math.min(366, Math.max(1, Math.round(parseSpan(a.Duration) / DAY))) : 1;
const typeOf = a => TYPES[a.Type] || TYPES.Personal;
const withEmoji = (title, type) => /^[\p{Extended_Pictographic}\p{So}]/u.test(title) ? title : `${(TYPES[type] || TYPES.Personal)[1]} ${title}`;

/** Occurrences on a day: { a, start, first } where first says it's the event's first day. */
function eventsOn(day) {
  const out = [];
  for (const a of appts()) {
    const s = parseLocal(a.Start); if (!s) continue;
    const n = dayCount(a);
    let starts = [s];
    if (a.Repeat === "Yearly") {
      starts = [];
      for (const y of [day.getFullYear() - 1, day.getFullYear()]) {
        if (y < s.getFullYear()) continue;
        let d = s.getDate(); const lastDay = new Date(y, s.getMonth() + 1, 0).getDate(); if (d > lastDay) d = lastDay; // 29 Feb -> 28 Feb
        starts.push(new Date(y, s.getMonth(), d, s.getHours(), s.getMinutes()));
      }
    }
    for (const st of starts) {
      const first = dayOnly(st), last = addDays(first, n - 1);
      if (day >= first && day <= last) out.push({ a, start: st, first: sameDay(day, first) });
    }
  }
  return out.sort((x, y) => (y.a.AllDay - x.a.AllDay) || (x.start - y.start));
}

function holidayOn(day) {
  const list = holidays[day.getFullYear()];
  if (!Array.isArray(list)) return null;
  const key = ymd(day);
  const h = list.find(h => String(h.date || h.Date || "").slice(0, 10) === key);
  return h ? (h.localName || h.LocalName || h.name || h.Name || "Public holiday") : null;
}
const holidayRow = (name, withSub = true) => row({ dot: TYPES.Holiday[0], title: `🇿🇦 ${esc(name)}`, sub: withSub ? "Public holiday" : "" });

function whenText(o) {
  const a = o.a;
  if (a.AllDay) { const n = dayCount(a); return n > 1 ? `All day · ${n} days` : "All day"; }
  const end = new Date(o.start.getTime() + parseSpan(a.Duration));
  return `${time12(o.start)} – ${time12(end)}`;
}
const eventRow = o => row({ act: "editEvent", arg: o.a.Id, dot: typeOf(o.a)[0], title: esc(withEmoji(o.a.Title, o.a.Type)),
  sub: esc(whenText(o)) + (o.a.Notify ? " · bell on" : "") });

// ---------- Today ----------
PAGES.today = {
  title: "Today",
  render() {
    const d = today();
    let html = `<p class="lede">${niceDay(d)} ${d.getFullYear()}</p><h2>Events</h2><div class="list">`;
    const hol = holidayOn(d), evs = eventsOn(d);
    if (hol) html += holidayRow(hol);
    html += evs.length ? evs.map(eventRow).join("") : (hol ? "" : empty("Nothing planned today.", " Tap Add event to put something in."));
    html += `</div>`;

    if (typeof planSummary === "function") html += planSummary(d);

    const eaten = foodTotals(d);
    if (food()) html += `<h2>Food</h2><div class="list">${row({ act: "goTab", arg: "food", title: eaten ? `${Math.round(eaten.Calories)} kcal eaten` : "Nothing logged yet",
      sub: `Goal ${num(goals().Calories)} kcal`, chev: true, html: eaten ? meter(eaten.Calories / goals().Calories, eaten.Calories > goals().Calories ? "over" : "") : "" })}</div>`;

    html += `<h2>Coming up</h2><div class="list">`;
    let any = false;
    for (let i = 1; i <= 30; i++) {
      const day = addDays(d, i), evs = eventsOn(day).filter(o => o.first), h = holidayOn(day);
      if (!evs.length && !h) continue;
      any = true;
      html += `<div class="row day">${i === 1 ? "Tomorrow" : niceDay(day)}</div>`;
      if (h) html += holidayRow(h, false);
      html += evs.map(eventRow).join("");
    }
    if (!any) html += empty("Nothing in the next 30 days.");
    return html + "</div>";
  },
  fab: () => ({ label: "Add event", act: "addEvent", arg: ymd(today()) }),
};
ACT.goTab = t => { tab = t; stack = []; if (t === "food") { foodDay = today(); foodSeg = "diary"; } if (t === "plans") planDay = today(); render(); window.scrollTo(0, 0); };

// ---------- Calendar ----------
let calMonth = today(), calSel = today();
PAGES.calendar = {
  title: "Calendar",
  render() {
    const y = calMonth.getFullYear(), m = calMonth.getMonth();
    const first = new Date(y, m, 1), startOffset = (first.getDay() + 6) % 7, t = today();
    let html = monthBar(calMonth, "month") + `<div class="month"><div class="grid">`;
    html += DOW.map(d => `<div class="dow">${d[0]}</div>`).join("");
    for (let i = 0; i < 42; i++) {
      const d = addDays(first, i - startOffset);
      if (i >= 35 && d.getMonth() !== m) break;
      const evs = eventsOn(d), hol = holidayOn(d);
      const cls = ["d", d.getMonth() !== m && "out", sameDay(d, t) && "today", sameDay(d, calSel) && "sel", hol && "hol"].filter(Boolean).join(" ");
      html += `<button class="${cls}" data-act="calDay" data-arg="${ymd(d)}" aria-label="${niceDay(d)}${evs.length ? `, ${plural(evs.length, "event")}` : ""}"><span class="n">${d.getDate()}</span><div class="dots">${evs.slice(0, 4).map(o => `<i style="background:${typeOf(o.a)[0]}"></i>`).join("")}</div></button>`;
    }
    html += `</div></div><h2>${sameDay(calSel, t) ? "Today" : niceDay(calSel)}</h2><div class="list">`;
    const hol = holidayOn(calSel), evs = eventsOn(calSel);
    if (hol) html += holidayRow(hol);
    html += evs.length ? evs.map(eventRow).join("") : (hol ? "" : empty("Nothing planned."));
    return html + `</div>`;
  },
  fab: () => ({ label: "Add event", act: "addEvent", arg: ymd(calSel) }),
};
ACT.month = n => { if (+n === 0) { calSel = today(); calMonth = new Date(calSel.getFullYear(), calSel.getMonth(), 1); } else calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + +n, 1); render(); };
ACT.calDay = s => { calSel = parseLocal(s); if (calSel.getMonth() !== calMonth.getMonth()) calMonth = new Date(calSel.getFullYear(), calSel.getMonth(), 1); render(); };
ACT.addEvent = s => openEditor(null, s);
ACT.editEvent = id => { const a = appts().find(x => x.Id === id); if (a) openEditor(a); };

// ---------- event editor ----------
function openEditor(appt, dayStr) {
  const isNew = !appt;
  const a = appt || { Title: "", Description: "", Start: `${dayStr}T09:00:00`, Duration: "01:00:00", AllDay: false, Type: "Personal", Repeat: "None", Notify: false };
  const s = parseLocal(a.Start), end = new Date(s.getTime() + parseSpan(a.Duration));
  sheet(isNew ? "New event" : "Edit event", `
    ${field("Title", `<input id="eTitle" value="${esc(a.Title)}" placeholder="What's happening?" enterkeyhint="done">`)}
    ${field("Type", `<select id="eType">${Object.keys(TYPES).map(t => `<option value="${t}" ${t === a.Type ? "selected" : ""}>${TYPES[t][1]} ${t}</option>`).join("")}</select>`)}
    <label class="check"><input type="checkbox" id="eAllDay" ${a.AllDay ? "checked" : ""}> All day</label>
    ${field("Date", `<input type="date" id="eDate" value="${ymd(s)}">`)}
    <div class="two" id="eTimes">${field("Starts", `<input type="time" id="eStart" value="${pad(s.getHours())}:${pad(s.getMinutes())}">`)}
      ${field("Ends", `<input type="time" id="eEnd" value="${pad(end.getHours())}:${pad(end.getMinutes())}">`)}</div>
    <div id="eDaysBox">${field("Number of days", numIn("eDays", a.AllDay ? dayCount(a) : 1, { decimal: false, min: 1, max: 366 }))}</div>
    <label class="check"><input type="checkbox" id="eYearly" ${a.Repeat === "Yearly" ? "checked" : ""}> Repeats every year</label>
    <label class="check"><input type="checkbox" id="eNotify" ${a.Notify ? "checked" : ""}> Ring the bell on the PC</label>
    ${field("Notes", `<textarea id="eDesc">${esc(a.Description)}</textarea>`)}
    ${isNew ? "" : `<button class="btn danger" data-act="deleteEvent" data-arg="${esc(a.Id)}">Delete event</button>`}`, { save: isNew ? "Add event" : "Save" });
  const sync = () => { const all = $("#eAllDay").checked; $("#eTimes").hidden = all; $("#eDaysBox").hidden = !all; };
  $("#eAllDay").onchange = sync; sync();

  onSave(async () => {
    const title = $("#eTitle").value.trim();
    if (!title) { $("#eTitle").focus(); return false; }
    const allDay = $("#eAllDay").checked, date = $("#eDate").value;
    let start, duration;
    if (allDay) {
      start = `${date}T00:00:00`;
      duration = formatSpan(Math.min(366, Math.max(1, +$("#eDays").value || 1)) * DAY);
    } else {
      const st = parseLocal(`${date}T${$("#eStart").value || "09:00"}`);
      let en = parseLocal(`${date}T${$("#eEnd").value || "10:00"}`);
      if (en <= st) en = new Date(en.getTime() + DAY); // ends after midnight
      start = localStamp(st); duration = formatSpan(en - st);
    }
    const fields = { Title: title, Description: $("#eDesc").value, Start: start, Duration: duration, AllDay: allDay,
      Type: $("#eType").value, Repeat: $("#eYearly").checked ? "Yearly" : "None", Notify: $("#eNotify").checked };
    const id = isNew ? uuid() : a.Id;
    await update("appointments.json", list => {
      const i = list.findIndex(x => x.Id === id);
      if (i >= 0) { const { WhenText, TooltipText, ...rest } = list[i]; list[i] = { ...rest, ...fields }; }
      else list.push({ Id: id, ...fields, PinnedFor: null });
    });
    return true;
  }, isNew ? "Event added" : "Event saved");
}
ACT.deleteEvent = id => {
  const a = appts().find(x => x.Id === id); if (!a) return;
  if (!confirm(`Delete "${a.Title}"${a.Repeat === "Yearly" ? " (every year)" : ""}?`)) return;
  busy(async () => {
    let removed = null, at = -1;
    await update("appointments.json", list => { at = list.findIndex(x => x.Id === id); if (at < 0) return false; removed = list.splice(at, 1)[0]; });
    closeSheet(); render();
    if (removed) toast("Event deleted", { undo: () => update("appointments.json", list => { if (list.some(x => x.Id === id)) return false; list.splice(Math.min(at, list.length), 0, removed); }) });
  });
};

// ---------- Food diary ----------
const food = () => data("food.json");
const goals = () => Object.assign({ Calories: 2200, Protein: 140, Carbs: 250, Fat: 70, SatFat: 20, Fibre: 30, Sodium: 2000 }, food()?.Goals || {});
const itemsOn = d => (food()?.Items || []).filter(i => dayKey(i.Date) === ymd(d));
function foodTotals(d) {
  const items = itemsOn(d); if (!items.length) return null;
  const t = {}; for (const [k] of NUTRIENTS) t[k] = items.reduce((s, i) => s + (+i[k] || 0), 0);
  return t;
}
const mealLabel = (meal, slot) => slot ? `${meal} ${slot + 1}` : meal;
const mealTimeKey = (day, meal, slot) => `${ymd(day)} ${meal}${slot ? "#" + slot : ""}`;
let foodDay = today(), foodSeg = "diary";

PAGES.food = {
  title: () => ({ diary: "Food", recipes: "Recipes", shopping: "Shopping list" })[foodSeg] || "Food",
  render() {
    const top = seg([["diary", "Diary"], ["recipes", "Recipes"], ["shopping", "Shopping"]], foodSeg, "foodSeg");
    if (!food()) return top + `<div class="center">No food.json in OneDrive yet. Open Food on the PC once to set it up.</div>`;
    if (foodSeg === "recipes") return top + renderRecipes();
    if (foodSeg === "shopping") return top + renderShopping();
    const g = goals(), t = foodTotals(foodDay) || Object.fromEntries(NUTRIENTS.map(([k]) => [k, 0]));
    let html = top + dateBar(foodDay, "fday") + `<h2>Totals</h2><div class="card"><div class="split"><b class="num">${num(t.Calories)} kcal</b><span class="muted num">goal ${num(g.Calories)}</span></div>
      ${meter(t.Calories / g.Calories, t.Calories > g.Calories ? "over" : "")}
      <div class="macros num"><span>Protein ${round1(t.Protein)}/${g.Protein} g</span><span>Carbs ${round1(t.Carbs)}/${g.Carbs} g</span><span>Fat ${round1(t.Fat)}/${g.Fat} g</span></div></div>`;
    const items = itemsOn(foodDay), times = food().MealTimes || {};
    const groups = new Map();
    for (const meal of MEALS) groups.set(`${meal}|0`, []);
    for (const i of items) { const k = `${i.Meal}|${i.Slot || 0}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); }
    for (const [k, list] of groups) {
      const [meal, slot] = k.split("|"); const key = mealTimeKey(foodDay, meal, +slot);
      const at = times[key] ? spanTime12(times[key]) : "";
      const kcal = list.reduce((s, i) => s + (+i.Calories || 0), 0);
      html += `<h2>${esc(mealLabel(meal, +slot))}${at ? ` <span class="muted" style="font-weight:400">${at}</span>` : ""}${list.length ? `<span class="aside">${num(kcal)} kcal</span>` : ""}</h2><div class="list">`;
      html += list.map(i => row({ act: "foodItem", arg: i.Id, title: esc(i.Name), sub: `P ${round1(i.Protein)} · C ${round1(i.Carbs)} · F ${round1(i.Fat)}`, right: `${num(i.Calories)} kcal` })).join("");
      html += `<button class="row add" data-act="addFood" data-arg="${esc(meal)}|${slot}">${icon("plus")}Add to ${esc(mealLabel(meal, +slot))}</button></div>`;
    }
    return html;
  },
};
PAGES.food.fab = () => foodSeg === "diary" && food() ? { label: "Add food", act: "addFood", arg: `${guessMeal()}|0` } : null;
ACT.foodSeg = s => { foodSeg = s; render(); };
ACT.fday = n => { foodDay = +n === 0 ? today() : addDays(foodDay, +n); render(); };
ACT.addFood = s => { const [meal, slot] = s.split("|"); openAddFood(meal, +slot); };
const guessMeal = (h = new Date().getHours() + new Date().getMinutes() / 60) => h < 10.5 ? "Breakfast" : h < 15 ? "Lunch" : h < 17 ? "Snack" : "Dinner";

function openAddFood(meal, slot) {
  const lib = [...(food().Library || [])].sort((a, b) => (b.Uses || 0) - (a.Uses || 0) || a.Name.localeCompare(b.Name));
  const now = new Date();
  sheet(`Add to ${mealLabel(meal, slot)}`, `
    <div class="two">${field("Time eaten", `<input type="time" id="fTime" value="${pad(now.getHours())}:${pad(now.getMinutes())}">`)}
      ${field("How many", numIn("fQty", 1, { decimal: false, min: 1, max: 20 }))}</div>
    <div class="field"><input id="fSearch" type="search" placeholder="Search your foods" autocomplete="off" enterkeyhint="search"></div>
    <div class="list pick" id="fList"></div>
    <button class="btn secondary" id="fCustom">Something new…</button>`);
  const show = () => {
    const q = $("#fSearch").value.trim().toLowerCase();
    const hits = lib.filter(f => !q || f.Name.toLowerCase().includes(q)).slice(0, 60);
    $("#fList").innerHTML = hits.length ? hits.map(f => row({ act: "pickFood", arg: lib.indexOf(f), title: esc(f.Name),
      sub: `P ${round1(f.Protein)} · C ${round1(f.Carbs)} · F ${round1(f.Fat)}`, right: `${num(f.Calories)} kcal` })).join("")
      : empty("No saved food matches.", ` Use "Something new…".`);
  };
  $("#fSearch").oninput = show; show();
  ACT.pickFood = i => addFood(meal, slot, lib[+i], Math.max(1, Math.min(20, +$("#fQty").value || 1)), $("#fTime").value, false);
  $("#fCustom").onclick = () => openCustomFood(meal, slot, $("#fTime").value, $("#fSearch").value.trim());
}

function openCustomFood(meal, slot, timeStr, name) {
  sheet("New food", `
    ${field("Name", `<input id="cName" value="${esc(name)}" placeholder="e.g. Toast with butter">`)}
    <div class="two">${NUTRIENTS.map(([k, unit]) => field(k === "SatFat" ? "Saturated fat" : k, numIn("c" + k, "", { unit }))).join("")}</div>
    <label class="check"><input type="checkbox" id="cSave" checked> Save to my foods for next time</label>`, { save: "Add" });
  onSave(async () => {
    const n = $("#cName").value.trim(); if (!n) { $("#cName").focus(); return false; }
    const f = { Name: n }; for (const [k] of NUTRIENTS) f[k] = numVal("c" + k) || 0;
    await saveFood(meal, slot, f, 1, timeStr, $("#cSave").checked);
    return true;
  }, `${name || "Food"} added`);
}

/** Adds food to a meal on the Food day (also used by the alcohol card, with its own day). */
async function saveFood(meal, slot, f, qty, timeStr, saveNew, day = foodDay) {
  await update("food.json", d => {
    d.Items ||= []; d.Library ||= []; d.MealTimes ||= {};
    const sample = d.Items.map(i => i.Date);
    for (let i = 0; i < qty; i++) {
      const item = { Id: uuid(), Date: stampLike(sample, day, "offset"), Meal: meal, Slot: slot, Name: f.Name };
      for (const [k] of NUTRIENTS) item[k] = +f[k] || 0;
      d.Items.push(item);
    }
    const saved = d.Library.find(x => x.Name === f.Name);
    if (saved) saved.Uses = (saved.Uses || 0) + qty;
    else if (saveNew) { const s = { Name: f.Name }; for (const [k] of NUTRIENTS) s[k] = +f[k] || 0; s.Uses = qty; d.Library.push(s); }
    const key = mealTimeKey(day, meal, slot);
    if (timeStr && !d.MealTimes[key]) d.MealTimes[key] = `${timeStr}:00`;
  });
}
function addFood(meal, slot, f, qty, timeStr, saveNew) {
  busy(async () => { await saveFood(meal, slot, f, qty, timeStr, saveNew); closeSheet(); toast(`${qty > 1 ? qty + " × " : ""}${f.Name} added`); render(); });
}

ACT.foodItem = id => {
  const i = (food()?.Items || []).find(x => x.Id === id); if (!i) return;
  sheet(i.Name, `<div class="card"><div class="split"><b class="num">${num(i.Calories)} kcal</b><span class="muted">${esc(mealLabel(i.Meal, i.Slot || 0))}</span></div>
    <div class="macros num" style="margin-top:6px"><span>Protein ${round1(i.Protein)} g</span><span>Carbs ${round1(i.Carbs)} g</span><span>Fat ${round1(i.Fat)} g</span>
    <span>Sat fat ${round1(i.SatFat)} g</span><span>Fibre ${round1(i.Fibre)} g</span><span>Sodium ${num(i.Sodium)} mg</span></div></div>
    <button class="btn danger" data-act="removeFood" data-arg="${esc(i.Id)}">Remove from ${esc(mealLabel(i.Meal, i.Slot || 0))}</button>`);
};
ACT.removeFood = id => {
  const i = (food()?.Items || []).find(x => x.Id === id); if (!i) return;
  if (!confirm(`Remove ${i.Name}?`)) return;
  busy(async () => {
    let removed = null, at = -1;
    await update("food.json", d => { at = (d.Items || []).findIndex(x => x.Id === id); if (at < 0) return false; removed = d.Items.splice(at, 1)[0]; });
    closeSheet(); render();
    if (removed) toast(`${i.Name} removed`, { undo: () => update("food.json", d => { if (d.Items.some(x => x.Id === id)) return false; d.Items.splice(Math.min(at, d.Items.length), 0, removed); }) });
  });
};

// ---------- More ----------
/** Sections listed under More: [page id, label, icon, what it holds]. Section files add themselves. */
const MORE = [];
PAGES.more = {
  title: "More",
  render: () => `<div style="height:8px"></div><div class="list">${MORE.map(([id, label, ic, sub]) =>
    row({ act: "go", arg: id, lead: `<span style="color:var(--sec-${SECTION[id]?.[0] || "pla"});display:flex">${icon(ic)}</span>`, title: esc(label), sub: esc(sub), chev: true })).join("")}</div>
    <h2>Text size</h2>${seg([["normal", "Normal"], ["large", "Large"], ["xl", "Extra large"]], textSize(), "textSize")}
    <p class="lede">This adds to the text size set in the iPhone's Settings (Display &amp; Brightness, Text Size).</p>
    <h2>OneDrive</h2><button class="btn secondary" data-act="refresh">Reload everything from OneDrive</button>
    <p class="lede">Or pull down on any page.</p>`,
};
/** The app's own text size on top of the iPhone's (Normal / Large / Extra large), kept on this phone. */
function textSize() { try { return localStorage.getItem("textSize") || "large"; } catch { return "large"; } }
function applyTextSize(v) {
  const root = document.documentElement;
  root.classList.remove("ts-normal", "ts-large", "ts-xl"); root.classList.add("ts-" + v);
}
ACT.textSize = v => { try { localStorage.setItem("textSize", v); } catch { } applyTextSize(v); render(); };

// ---------- start ----------
async function start() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => { });
  try { await initAuth(); }
  catch (e) {
    $("#view").innerHTML = e.message === "setup"
      ? `<div class="center">Almost there: paste your Microsoft app's client ID into <b>config.js</b> (see SETUP.md).</div>`
      : `<div class="center">Sign-in failed to start: ${esc(e.message)}</div>`;
    return;
  }
  if (!account) {
    $("#view").innerHTML = `<div class="center"><p>Sign in with the Microsoft account your PC uses for OneDrive.</p><button class="btn" data-act="signin">Sign in</button></div>`;
    return;
  }
  // Show the phone's copy straight away, then refresh from OneDrive.
  if (CORE.map(offlineCopy).some(Boolean)) render();
  else $("#view").innerHTML = skeleton();
  await refreshAll();
  if (!CORE.every(n => n in files)) $("#view").innerHTML = `<div class="center"><p>Couldn't load your planner.</p><button class="btn" data-act="refresh">Try again</button></div>`;
}
// Section files load after this one; start once they've all registered.
window.addEventListener("DOMContentLoaded", start);
