"use strict";
// Personal Planner for iPhone: reads and writes the same files as the PC app, in OneDrive\PersonalPlanner,
// through Microsoft Graph. Nothing is stored anywhere else; a copy is kept on the phone for offline viewing.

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
/** A .NET DateTime string as local time (the offset, if any, is ignored: the PC writes local times). */
function parseLocal(s) {
  const m = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d)(?::(\d\d))?)?/.exec(s || "");
  return m ? new Date(+m[1], m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) : null;
}
const localStamp = d => `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
function offsetStamp(d) {
  const o = -d.getTimezoneOffset(), sign = o >= 0 ? "+" : "-", a = Math.abs(o);
  return `${localStamp(d)}${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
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
const time12 = d => { let h = d.getHours() % 12 || 12; return `${h}:${pad(d.getMinutes())} ${d.getHours() < 12 ? "AM" : "PM"}`; };
const niceDay = d => `${DOW[(d.getDay() + 6) % 7]}, ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`;
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
  const r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 3 | 8)).toString(16); }));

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
const files = {}; // name -> { data, etag }
const itemUrl = name => `${GRAPH}/me/drive/root:/${encodeURIComponent(CFG.folder)}/${name.split("/").map(encodeURIComponent).join("/")}`;

async function load(name, optional = false) {
  const auth = { Authorization: `Bearer ${await token()}` };
  const meta = await fetch(itemUrl(name), { headers: auth });
  if (meta.status === 404 && optional) { files[name] = { data: null, etag: null }; return null; }
  if (!meta.ok) throw new Error(`Couldn't open ${name} in OneDrive (${meta.status}).`);
  const item = await meta.json();
  const body = await fetch(item["@microsoft.graph.downloadUrl"]);
  if (!body.ok) throw new Error(`Couldn't download ${name} (${body.status}).`);
  let text = await body.text();
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const data = JSON.parse(text);
  files[name] = { data, etag: item.eTag };
  try { localStorage.setItem("copy:" + name, JSON.stringify(files[name])); } catch { /* full: offline copy is optional */ }
  return data;
}

/**
 * Changes a file safely: applies the change to the latest copy and saves it only if nobody (the PC) has saved
 * in between; if they have, it re-reads the file and applies the change again, so neither side's edit is lost.
 */
async function update(name, change) {
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt > 0 || !files[name]?.etag) await load(name);
    const data = structuredClone(files[name].data);
    change(data);
    const res = await fetch(`${itemUrl(name)}:/content`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${await token()}`, "Content-Type": "application/json", "If-Match": files[name].etag },
      body: JSON.stringify(data, null, 2),
    });
    if (res.status === 412 || res.status === 409) continue; // the PC saved first: reload and redo
    if (!res.ok) throw new Error(`Couldn't save ${name} (${res.status}).`);
    const item = await res.json();
    files[name] = { data, etag: item.eTag };
    try { localStorage.setItem("copy:" + name, JSON.stringify(files[name])); } catch { }
    return data;
  }
  throw new Error(`${name} keeps changing on the PC. Try again in a moment.`);
}

function offlineCopy(name) {
  try { const c = JSON.parse(localStorage.getItem("copy:" + name)); if (c) { files[name] = { data: c.data, etag: null }; return true; } } catch { }
  return false;
}

// ---------- calendar logic (matches the PC app) ----------
const appts = () => files["appointments.json"]?.data || [];
const dayCount = a => a.AllDay ? Math.min(366, Math.max(1, Math.round(parseSpan(a.Duration) / 86400000))) : 1;
const typeOf = a => TYPES[a.Type] || TYPES.Personal;
const withEmoji = a => /^[\p{Extended_Pictographic}\p{So}]/u.test(a.Title) ? a.Title : `${typeOf(a)[1]} ${a.Title}`;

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

const holidays = {};
function holidayOn(day) {
  const list = holidays[day.getFullYear()];
  if (!Array.isArray(list)) return null;
  const key = ymd(day);
  const h = list.find(h => String(h.date || h.Date || "").slice(0, 10) === key);
  return h ? (h.localName || h.LocalName || h.name || h.Name || "Public holiday") : null;
}

function whenText(o) {
  const a = o.a;
  if (a.AllDay) { const n = dayCount(a); return n > 1 ? `All day · ${n} days` : "All day"; }
  const end = new Date(o.start.getTime() + parseSpan(a.Duration));
  return `${time12(o.start)} – ${time12(end)}`;
}

function eventRow(o) {
  return `<div class="row" data-edit="${esc(o.a.Id)}">
    <div class="bar" style="background:${typeOf(o.a)[0]}"></div>
    <div class="main"><div class="title">${esc(withEmoji(o.a))}</div><div class="sub">${esc(whenText(o))}${o.a.Notify ? " · 🔔" : ""}</div></div></div>`;
}

// ---------- views ----------
let tab = "today", calMonth = dayOnly(new Date()), calSel = dayOnly(new Date()), foodDay = dayOnly(new Date());

function render() {
  document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === tab));
  ({ today: renderToday, calendar: renderCalendar, food: renderFood })[tab]();
}

function renderToday() {
  $("#heading").textContent = "Today";
  const today = dayOnly(new Date());
  let html = `<p class="big">${niceDay(today)} ${today.getFullYear()}</p><h2>Today</h2><div class="list">`;
  const hol = holidayOn(today);
  if (hol) html += `<div class="row"><div class="bar" style="background:#00838F"></div><div class="main"><div class="title">🇿🇦 ${esc(hol)}</div><div class="sub">Public holiday</div></div></div>`;
  const evs = eventsOn(today);
  html += evs.length ? evs.map(eventRow).join("") : (hol ? "" : `<div class="empty">Nothing planned today.</div>`);
  html += `</div><button class="btn" data-add="${ymd(today)}">Add event</button>`;

  const eaten = foodTotals(today);
  if (eaten) html += `<h2>Food today</h2><div class="list"><div class="row" data-go="food"><div class="main"><div class="title">${Math.round(eaten.Calories)} kcal</div><div class="sub">of ${Math.round(goals().Calories)} kcal goal</div></div><div class="right">›</div></div></div>`;

  html += `<h2>Coming up</h2><div class="list">`;
  let any = false;
  for (let i = 1; i <= 30; i++) {
    const d = addDays(today, i);
    const evs = eventsOn(d).filter(o => o.first);
    const h = holidayOn(d);
    if (!evs.length && !h) continue;
    any = true;
    html += `<div class="row" style="background:#1b1d23"><div class="main"><div class="sub"><b>${i === 1 ? "Tomorrow" : niceDay(d)}</b></div></div></div>`;
    if (h) html += `<div class="row"><div class="bar" style="background:#00838F"></div><div class="main"><div class="title">🇿🇦 ${esc(h)}</div></div></div>`;
    html += evs.map(eventRow).join("");
  }
  if (!any) html += `<div class="empty">Nothing in the next 30 days.</div>`;
  $("#view").innerHTML = html + "</div>";
}

function renderCalendar() {
  $("#heading").textContent = "Calendar";
  const y = calMonth.getFullYear(), m = calMonth.getMonth();
  const first = new Date(y, m, 1), startOffset = (first.getDay() + 6) % 7, today = dayOnly(new Date());
  let html = `<div class="month"><div class="bar2"><button class="icon" data-month="-1">‹</button><b>${MONTHS[m]} ${y}</b><button class="icon" data-month="1">›</button></div><div class="grid">`;
  html += DOW.map(d => `<div class="dow">${d[0]}</div>`).join("");
  for (let i = 0; i < 42; i++) {
    const d = addDays(first, i - startOffset);
    if (i >= 35 && d.getMonth() !== m) break;
    const evs = eventsOn(d), hol = holidayOn(d);
    const cls = ["d", d.getMonth() !== m && "out", sameDay(d, today) && "today", sameDay(d, calSel) && "sel", hol && "hol"].filter(Boolean).join(" ");
    html += `<div class="${cls}" data-day="${ymd(d)}"><span class="n">${d.getDate()}</span><div class="dots">${evs.slice(0, 4).map(o => `<i style="background:${typeOf(o.a)[0]}"></i>`).join("")}</div></div>`;
  }
  html += `</div></div><h2>${niceDay(calSel)}</h2><div class="list">`;
  const hol = holidayOn(calSel), evs = eventsOn(calSel);
  if (hol) html += `<div class="row"><div class="bar" style="background:#00838F"></div><div class="main"><div class="title">🇿🇦 ${esc(hol)}</div><div class="sub">Public holiday</div></div></div>`;
  html += evs.length ? evs.map(eventRow).join("") : (hol ? "" : `<div class="empty">Nothing planned.</div>`);
  $("#view").innerHTML = html + `</div><button class="btn" data-add="${ymd(calSel)}">Add event</button>`;
}

// ---------- event editor ----------
function openEditor(appt, dayStr) {
  const isNew = !appt;
  const a = appt || { Title: "", Description: "", Start: `${dayStr}T09:00:00`, Duration: "01:00:00", AllDay: false, Type: "Personal", Repeat: "None", Notify: false };
  const s = parseLocal(a.Start), end = new Date(s.getTime() + parseSpan(a.Duration));
  sheet(`<h3>${isNew ? "New event" : "Edit event"}</h3>
    <div class="field"><label>Title</label><input id="eTitle" value="${esc(a.Title)}" placeholder="What's happening?"></div>
    <div class="field"><label>Type</label><select id="eType">${Object.keys(TYPES).map(t => `<option ${t === a.Type ? "selected" : ""}>${t}</option>`).join("")}</select></div>
    <label class="check"><input type="checkbox" id="eAllDay" ${a.AllDay ? "checked" : ""}> All day</label>
    <div class="field"><label>Date</label><input type="date" id="eDate" value="${ymd(s)}"></div>
    <div class="two" id="eTimes"><div class="field"><label>Starts</label><input type="time" id="eStart" value="${pad(s.getHours())}:${pad(s.getMinutes())}"></div>
      <div class="field"><label>Ends</label><input type="time" id="eEnd" value="${pad(end.getHours())}:${pad(end.getMinutes())}"></div></div>
    <div class="field" id="eDaysBox"><label>Number of days</label><input type="number" id="eDays" min="1" max="366" value="${a.AllDay ? dayCount(a) : 1}"></div>
    <label class="check"><input type="checkbox" id="eYearly" ${a.Repeat === "Yearly" ? "checked" : ""}> Repeats every year</label>
    <label class="check"><input type="checkbox" id="eNotify" ${a.Notify ? "checked" : ""}> Ring the bell on the PC</label>
    <div class="field"><label>Notes</label><textarea id="eDesc">${esc(a.Description)}</textarea></div>
    <button class="btn" id="eSave">Save</button>
    ${isNew ? "" : `<button class="btn danger" id="eDelete">Delete event</button>`}
    <button class="btn secondary" data-close>Cancel</button>`);
  const sync = () => { const all = $("#eAllDay").checked; $("#eTimes").hidden = all; $("#eDaysBox").hidden = !all; };
  $("#eAllDay").onchange = sync; sync();

  $("#eSave").onclick = () => busy(async () => {
    const title = $("#eTitle").value.trim();
    if (!title) { $("#eTitle").focus(); return; }
    const allDay = $("#eAllDay").checked, date = $("#eDate").value;
    let start, duration;
    if (allDay) {
      start = `${date}T00:00:00`;
      duration = formatSpan(Math.min(366, Math.max(1, +$("#eDays").value || 1)) * 86400000);
    } else {
      const st = parseLocal(`${date}T${$("#eStart").value || "09:00"}`);
      let en = parseLocal(`${date}T${$("#eEnd").value || "10:00"}`);
      if (en <= st) en = new Date(en.getTime() + 86400000); // ends after midnight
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
    closeSheet(); toast(isNew ? "Event added" : "Event saved"); render();
  });
  if (!isNew) $("#eDelete").onclick = () => {
    if (!confirm(`Delete "${a.Title}"${a.Repeat === "Yearly" ? " (every year)" : ""}?`)) return;
    busy(async () => {
      await update("appointments.json", list => { const i = list.findIndex(x => x.Id === a.Id); if (i >= 0) list.splice(i, 1); });
      closeSheet(); toast("Event deleted"); render();
    });
  };
}

// ---------- food ----------
const food = () => files["food.json"]?.data;
const goals = () => Object.assign({ Calories: 2200, Protein: 140, Carbs: 250, Fat: 70, SatFat: 20, Fibre: 30, Sodium: 2000 }, food()?.Goals || {});
const itemsOn = d => (food()?.Items || []).filter(i => String(i.Date).slice(0, 10) === ymd(d));
function foodTotals(d) {
  const items = itemsOn(d); if (!items.length) return null;
  const t = {}; for (const [k] of NUTRIENTS) t[k] = items.reduce((s, i) => s + (+i[k] || 0), 0);
  return t;
}
const mealLabel = (meal, slot) => slot ? `${meal} ${slot + 1}` : meal;

function renderFood() {
  $("#heading").textContent = "Food";
  if (!food()) { $("#view").innerHTML = `<div class="center">No food.json found in OneDrive yet.</div>`; return; }
  const g = goals(), t = foodTotals(foodDay) || Object.fromEntries(NUTRIENTS.map(([k]) => [k, 0]));
  const isToday = sameDay(foodDay, new Date());
  let html = `<div class="datebar"><button class="icon" data-fday="-1">‹</button><b>${isToday ? "Today" : niceDay(foodDay)}</b><button class="icon" data-fday="1">›</button></div>
    <h2>Totals</h2><div class="totals"><div style="display:flex;justify-content:space-between"><b>${Math.round(t.Calories)} kcal</b><span class="sub" style="color:var(--muted)">goal ${Math.round(g.Calories)}</span></div>
    <div class="meter ${t.Calories > g.Calories ? "over" : ""}"><i style="width:${Math.min(100, t.Calories / g.Calories * 100)}%"></i></div>
    <div class="macros"><span>Protein ${round1(t.Protein)}/${g.Protein} g</span><span>Carbs ${round1(t.Carbs)}/${g.Carbs} g</span><span>Fat ${round1(t.Fat)}/${g.Fat} g</span></div></div>`;
  const items = itemsOn(foodDay), times = food().MealTimes || {};
  const groups = new Map();
  for (const meal of MEALS) groups.set(`${meal}|0`, []);
  for (const i of items) { const k = `${i.Meal}|${i.Slot || 0}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); }
  for (const [k, list] of groups) {
    const [meal, slot] = k.split("|"); const key = `${ymd(foodDay)} ${meal}${+slot ? "#" + slot : ""}`;
    const at = times[key] ? ` · ${time12(new Date(2000, 0, 1, 0, 0, parseSpan(times[key]) / 1000))}` : "";
    const kcal = list.reduce((s, i) => s + (+i.Calories || 0), 0);
    html += `<h2>${esc(mealLabel(meal, +slot))}${at}${list.length ? ` · ${Math.round(kcal)} kcal` : ""}</h2><div class="list">`;
    html += list.map(i => `<div class="row" data-food="${esc(i.Id)}"><div class="main"><div class="title">${esc(i.Name)}</div>
      <div class="sub">P ${round1(i.Protein)} · C ${round1(i.Carbs)} · F ${round1(i.Fat)}</div></div><div class="right">${Math.round(i.Calories)} kcal</div></div>`).join("");
    html += `<div class="row" data-addfood="${esc(meal)}|${slot}"><div class="main" style="color:var(--accent)">+ Add to ${esc(mealLabel(meal, +slot))}</div></div></div>`;
  }
  $("#view").innerHTML = html;
}
const round1 = n => Math.round((+n || 0) * 10) / 10;

function guessMeal() { const h = new Date().getHours(); return h < 11 ? "Breakfast" : h < 15 ? "Lunch" : h < 17 ? "Snack" : "Dinner"; }

function openAddFood(meal, slot) {
  const lib = [...(food().Library || [])].sort((a, b) => (b.Uses || 0) - (a.Uses || 0) || a.Name.localeCompare(b.Name));
  const now = new Date();
  sheet(`<h3>Add to ${esc(mealLabel(meal, slot))}</h3>
    <div class="two"><div class="field"><label>Time eaten</label><input type="time" id="fTime" value="${pad(now.getHours())}:${pad(now.getMinutes())}"></div>
      <div class="field"><label>How many</label><input type="number" id="fQty" min="1" max="20" value="1"></div></div>
    <div class="field"><input id="fSearch" placeholder="Search your foods" autocomplete="off"></div>
    <div class="list pick" id="fList"></div>
    <button class="btn secondary" id="fCustom">Something new…</button>
    <button class="btn secondary" data-close>Cancel</button>`);
  const show = () => {
    const q = $("#fSearch").value.trim().toLowerCase();
    const hits = lib.filter(f => !q || f.Name.toLowerCase().includes(q)).slice(0, 60);
    $("#fList").innerHTML = hits.length ? hits.map((f, i) => `<div class="row" data-pick="${lib.indexOf(f)}"><div class="main"><div class="title">${esc(f.Name)}</div>
      <div class="sub">P ${round1(f.Protein)} · C ${round1(f.Carbs)} · F ${round1(f.Fat)}</div></div><div class="right">${Math.round(f.Calories)} kcal</div></div>`).join("")
      : `<div class="empty">No saved food matches. Use "Something new…".</div>`;
  };
  $("#fSearch").oninput = show; show();
  $("#fList").onclick = e => {
    const row = e.target.closest("[data-pick]"); if (!row) return;
    const f = lib[+row.dataset.pick];
    addFood(meal, slot, f, Math.max(1, Math.min(20, +$("#fQty").value || 1)), $("#fTime").value, false);
  };
  $("#fCustom").onclick = () => openCustomFood(meal, slot, $("#fTime").value, $("#fSearch").value.trim());
}

function openCustomFood(meal, slot, timeStr, name) {
  sheet(`<h3>New food</h3>
    <div class="field"><label>Name</label><input id="cName" value="${esc(name)}" placeholder="e.g. Toast with butter"></div>
    ${NUTRIENTS.map(([k, unit]) => `<div class="field"><label>${k === "SatFat" ? "Saturated fat" : k} (${unit})</label><input type="number" inputmode="decimal" step="any" id="c${k}" value="0"></div>`).join("")}
    <label class="check"><input type="checkbox" id="cSave" checked> Save to my foods for next time</label>
    <button class="btn" id="cAdd">Add</button>
    <button class="btn secondary" data-close>Cancel</button>`);
  $("#cAdd").onclick = () => {
    const n = $("#cName").value.trim(); if (!n) { $("#cName").focus(); return; }
    const f = { Name: n }; for (const [k] of NUTRIENTS) f[k] = +$("#c" + k).value || 0;
    addFood(meal, slot, f, 1, timeStr, $("#cSave").checked);
  };
}

function addFood(meal, slot, f, qty, timeStr, saveNew) {
  busy(async () => {
    const day = foodDay;
    await update("food.json", data => {
      data.Items ||= []; data.Library ||= []; data.MealTimes ||= {};
      for (let i = 0; i < qty; i++) {
        const item = { Id: uuid(), Date: offsetStamp(day), Meal: meal, Slot: slot, Name: f.Name };
        for (const [k] of NUTRIENTS) item[k] = +f[k] || 0;
        data.Items.push(item);
      }
      const saved = data.Library.find(x => x.Name === f.Name);
      if (saved) saved.Uses = (saved.Uses || 0) + qty;
      else if (saveNew) { const s = { Name: f.Name }; for (const [k] of NUTRIENTS) s[k] = +f[k] || 0; s.Uses = qty; data.Library.push(s); }
      const key = `${ymd(day)} ${meal}${slot ? "#" + slot : ""}`;
      if (timeStr && !data.MealTimes[key]) data.MealTimes[key] = `${timeStr}:00`;
    });
    closeSheet(); toast(`${qty > 1 ? qty + " × " : ""}${f.Name} added`); render();
  });
}

function removeFood(id) {
  const i = itemsOn(foodDay).find(x => x.Id === id); if (!i) return;
  if (!confirm(`Remove ${i.Name}?`)) return;
  busy(async () => {
    await update("food.json", data => { const k = data.Items.findIndex(x => x.Id === id); if (k >= 0) data.Items.splice(k, 1); });
    toast("Removed"); render();
  });
}

// ---------- UI helpers ----------
function sheet(html) { $("#sheetBody").innerHTML = html; $("#sheet").hidden = false; $("#sheetBody").scrollTop = 0; }
function closeSheet() { $("#sheet").hidden = true; $("#sheetBody").innerHTML = ""; }
let toastTimer;
function toast(msg, ms = 2500) { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, ms); }
async function busy(fn) {
  document.body.style.opacity = ".7";
  try { await fn(); }
  catch (e) { if (e.message !== "redirecting") toast(navigator.onLine ? e.message : "You're offline. Changes need an internet connection.", 5000); }
  finally { document.body.style.opacity = ""; }
}

document.addEventListener("click", e => {
  const t = e.target.closest("[data-tab],[data-add],[data-edit],[data-month],[data-day],[data-go],[data-fday],[data-addfood],[data-food],[data-close],#refresh,#signin");
  if (!t) { if (e.target.id === "sheet") closeSheet(); return; }
  const d = t.dataset;
  if (d.tab) { tab = d.tab; render(); window.scrollTo(0, 0); }
  else if (d.go) { tab = d.go; foodDay = dayOnly(new Date()); render(); }
  else if (d.add) openEditor(null, d.add);
  else if (d.edit) { const a = appts().find(x => x.Id === d.edit); if (a) openEditor(a); }
  else if (d.month) { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + +d.month, 1); render(); }
  else if (d.day) { calSel = parseLocal(d.day); if (calSel.getMonth() !== calMonth.getMonth()) calMonth = new Date(calSel.getFullYear(), calSel.getMonth(), 1); render(); }
  else if (d.fday) { foodDay = addDays(foodDay, +d.fday); render(); }
  else if (d.addfood) { const [meal, slot] = d.addfood.split("|"); openAddFood(meal, +slot); }
  else if (d.food) removeFood(d.food);
  else if ("close" in d) closeSheet();
  else if (t.id === "refresh") busy(async () => { await loadAll(); toast("Up to date"); });
  else if (t.id === "signin") busy(() => pca.loginRedirect({ scopes: SCOPES }));
});

async function loadAll() {
  await Promise.all([load("appointments.json"), load("food.json", true)]);
  const y = new Date().getFullYear();
  await Promise.all([y, y + 1].map(async yr => { try { holidays[yr] = await load(`holidays/ZA-${yr}.json`, true); } catch { } }));
  render();
}

// Pull the latest from OneDrive when coming back to the app (the PC may have changed things).
document.addEventListener("visibilitychange", () => { if (!document.hidden && account) loadAll().catch(() => { }); });

(async function start() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => { });
  try { await initAuth(); }
  catch (e) {
    $("#view").innerHTML = e.message === "setup"
      ? `<div class="center">Almost there: paste your Microsoft app's client ID into <b>config.js</b> (see SETUP.md).</div>`
      : `<div class="center">Sign-in failed to start: ${esc(e.message)}</div>`;
    return;
  }
  if (!account) {
    $("#view").innerHTML = `<div class="center"><p>Sign in with the Microsoft account your PC uses for OneDrive.</p><button class="btn" id="signin">Sign in</button></div>`;
    return;
  }
  // Show the offline copy straight away, then refresh from OneDrive.
  if (offlineCopy("appointments.json")) { offlineCopy("food.json"); render(); }
  else $("#view").innerHTML = `<div class="center">Loading your planner…</div>`;
  busy(loadAll);
})();
