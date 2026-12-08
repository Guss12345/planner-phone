"use strict";
// Health (health.json, about 1 MB, loaded only when this section opens): energy, symptoms, alcohol, daily activity and
// medication ticks, plus a read view of blood pressure, blood tests, visits and records.
// Shape (C# HealthData): { Entries, Goals, BloodPressure, Labs, Medications, Doses, Targets, Visits, Checkups, Workouts, Records, Symptoms, Energy, LastAppleImport }
// Drinks live in the Food log (food.json), as on the PC, so they're counted once.

const HEALTH = "health.json";
const health = () => data(HEALTH);
const ENERGY = ["", "Drained", "Low", "Okay", "Good", "Full of energy"];
const SEVERITY = ["", "Mild", "Moderate", "Bad"];
const QUICK_SYMPTOMS = ["Dizzy", "Low energy", "Headache", "Nausea", "Acid reflux", "Diarrhoea", "Constipated", "Haemorrhoids",
  "Short of breath", "Palpitations", "Chest discomfort", "Muscle aches", "Cut / injury"];
/** name, ml, alcohol %, carbs (g), sodium (mg): the PC's quick drinks. */
const QUICK_DRINKS = [
  ["Red wine, glass", 150, 13, 3.8, 6], ["White wine, glass", 150, 12, 3.8, 7], ["Beer, 340 ml", 340, 5, 12, 14], ["Lager, 440 ml can", 440, 5, 15, 18],
  ["Guinness, 440 ml can", 440, 4.2, 13, 18], ["Belgian beer, 330 ml", 330, 7, 14, 13], ["Cider, 330 ml", 330, 4.5, 15, 10],
  ["Whisky, tot", 25, 40, 0, 0], ["Whisky, double", 50, 40, 0, 0], ["Rum and coke, 1 tot", 25, 40, 21, 10], ["Tequila, shot", 25, 38, 0, 0],
];
let hDay = today(), hSeg = "today";

// ---------- drinks, read from the Food log the same way the PC does ----------
const NOT_A_DRINK = /wine gum|vinegar|ginger beer|root beer|non-alcoholic|alcohol-free|\b0[.,]0\b|rum and raisin|brandy snap/i;
const ML_IN_NAME = /(\d+(?:[.,]\d+)?)\s*ml\b/i, ABV_IN_NAME = /(\d+(?:[.,]\d+)?)\s*%/i;
const numIn_ = m => { if (!m) return null; const v = parseFloat(m[1].replace(",", ".")); return v > 0 ? v : null; };
/** { ml, abv } if a Food log item is an alcoholic drink (from "Name (150 ml, 13%)", or guessed from words in it). */
function drinkFromName(name) {
  if (NOT_A_DRINK.test(name)) return null;
  const ml = numIn_(ML_IN_NAME.exec(name)), abv = numIn_(ABV_IN_NAME.exec(name));
  if (ml != null && abv != null && abv <= 100) return { ml, abv };
  const has = p => new RegExp(`\\b(?:${p})\\b`, "i").test(name);
  let g = has("red wine") ? [150, 13] : has("wine|ros[eé]|champagne|bubbly|prosecco|sparkling wine") ? [150, 12]
    : has("guinness|stout") ? [440, 4.2] : has("belgian") ? [330, 7] : has("lager") ? [440, 5] : has("beers?|ale|pilsner|ipa") ? [340, 5]
    : has("cider") ? [330, 4.5] : has("tequila") ? [25, 38] : has("whisky|whiskey|rum|gin|vodka|brandy|cognac|bourbon|jägermeister|sambuca|shooter") ? [25, 40] : null;
  if (!g) return null;
  if (has("double")) g = [g[0] * 2, g[1]];
  return { ml: ml ?? g[0], abv: abv != null && abv <= 100 ? abv : g[1] };
}
const stdDrinks = (ml, abv) => ml * abv / 100 * 0.789 / 10;
const drinkKcal = (ml, abv, carbs) => ml * abv / 100 * 0.789 * 7 + carbs * 4;
function drinksOn(day) {
  return (food()?.Items || []).filter(i => dayKey(i.Date) === ymd(day)).map(i => {
    const d = drinkFromName(i.Name || ""); return d ? { item: i, sd: stdDrinks(d.ml, d.abv) } : null; }).filter(Boolean);
}
const sdBetween = (from, to) => { let s = 0; for (let d = from; d <= to; d = addDays(d, 1)) s += drinksOn(d).reduce((t, x) => t + x.sd, 0); return s; };

// ---------- medication schedule (matches Medication.IsDueOn) ----------
const EVERY = { Daily: 1, Weekly: 7, Fortnightly: 14, FourWeekly: 28 };
function medDue(m, day) {
  day = dayOnly(day);
  if (day < dayOnly(parseLocal(m.Started) || day)) return false;
  if (m.Stopped && day >= dayOnly(parseLocal(m.Stopped))) return false;
  if (!m.Schedule?.length) return true;
  return m.Schedule.some(p => {
    const from = dayOnly(parseLocal(p.From)); if (day < from) return false;
    if (p.Until && day > dayOnly(parseLocal(p.Until))) return false;
    return Math.round((day - from) / DAY) % (EVERY[p.Frequency] || 28) === 0;
  });
}
function nextDue(m, from) { for (let i = 0; i <= 366; i++) { const d = addDays(from, i); if (medDue(m, d)) return d; } return null; }
function scheduleText(m) {
  if (!m.Schedule?.length) return "Every day";
  const dow = d => ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][d.getDay()];
  const t = [...m.Schedule].sort((a, b) => dayKey(a.From).localeCompare(dayKey(b.From))).map(p => {
    const f = parseLocal(p.From);
    const how = p.Frequency === "Daily" ? "every day" : p.Frequency === "Weekly" ? `weekly on ${dow(f)}s` : p.Frequency === "Fortnightly" ? `every 2 weeks on ${dow(f)}s` : `every 4 weeks on ${dow(f)}s`;
    return `${how}, ${p.Until ? `${f.getDate()} ${MONTHS[f.getMonth()].slice(0, 3)} – ${niceDate(parseLocal(p.Until))}` : `from ${niceDate(f)}`}`;
  }).join("; then ");
  return t[0].toUpperCase() + t.slice(1);
}
const taken = (h, m, day) => (h.Doses || []).some(d => d.MedicationId === m.Id && dayKey(d.Date) === ymd(day));

/** The time to log something at: now, on the day being viewed. */
const nowOn = day => { const n = new Date(); return new Date(day.getFullYear(), day.getMonth(), day.getDate(), n.getHours(), n.getMinutes()); };
const entryFor = (h, day) => (h.Entries || []).find(e => dayKey(e.Date) === ymd(day));

PAGES.health = {
  title: "Health",
  files: [HEALTH],
  render() {
    const h = health();
    let html = seg([["today", "Daily"], ["meds", "Meds"], ["records", "Records"]], hSeg, "hSeg");
    if (!h) return html + `<div class="center">No health.json in OneDrive yet. Open Health on the PC once to set it up.</div>`;
    if (hSeg === "records") return html + recordsHtml(h);
    html += dateBar(hDay, "hday");
    if (hSeg === "meds") return html + medsHtml(h);
    return html + dailyHtml(h);
  },
};
ACT.hSeg = s => { hSeg = s; render(); };
ACT.hday = n => { hDay = +n === 0 ? today() : addDays(hDay, +n); render(); };

function dailyHtml(h) {
  const g = h.Goals || {}, e = entryFor(h, hDay) || {};
  let html = "";
  // Energy
  const energy = (h.Energy || []).filter(x => dayKey(x.Time) === ymd(hDay)).sort((a, b) => String(a.Time).localeCompare(String(b.Time)));
  html += `<h2>Energy</h2><div class="chips">${[1, 2, 3, 4, 5].map(v => `<button class="chip" data-act="logEnergy" data-arg="${v}">${ENERGY[v]}</button>`).join("")}</div>`;
  if (energy.length) html += `<div class="list" style="margin-top:8px">${energy.map(x => row({ act: "editLog", arg: `Energy|${x.Id}`, title: ENERGY[x.Level] || x.Level,
    sub: time12(parseLocal(x.Time)) + (x.Note ? ` · ${esc(x.Note)}` : ""), html: meter(x.Level / 5, "quiet") })).join("")}</div>`;
  // Symptoms
  const sym = (h.Symptoms || []).filter(x => dayKey(x.Time) === ymd(hDay)).sort((a, b) => String(a.Time).localeCompare(String(b.Time)));
  html += `<h2>How I'm feeling</h2><div class="chips">${QUICK_SYMPTOMS.map(s => `<button class="chip" data-act="logSymptom" data-arg="${esc(s)}">${esc(s)}</button>`).join("")}
    <button class="chip" data-act="logSymptom" data-arg="">Other…</button></div>`;
  if (sym.some(s => /chest/i.test(s.Kind) || (s.Kind === "Short of breath" && s.Severity === 3)))
    html += `<div class="card" style="margin-top:8px;border:1px solid var(--danger)">Chest pain or bad breathlessness can be serious. If it's severe or doesn't settle, get medical help now.</div>`;
  if (sym.length) html += `<div class="list" style="margin-top:8px">${sym.map(x => row({ act: "editLog", arg: `Symptoms|${x.Id}`, title: esc(x.Kind),
    sub: [time12(parseLocal(x.Time)), SEVERITY[x.Severity] || "", x.Note ? esc(x.Note) : ""].filter(Boolean).join(" · ") })).join("")}</div>`;
  // Alcohol
  const drinks = drinksOn(hDay), dayTotal = drinks.reduce((t, x) => t + x.sd, 0), week = sdBetween(addDays(hDay, -6), hDay);
  const dayLim = g.AlcoholDayLimit ?? 4, weekLim = g.AlcoholWeekLimit ?? 10;
  const free = [0, 1, 2, 3, 4, 5, 6].filter(i => !drinksOn(addDays(hDay, -i)).length).length;
  html += `<h2>Alcohol<span class="aside">standard drinks</span></h2><div class="card">
    <div class="split"><b class="num ${dayTotal > dayLim ? "bad" : ""}">${round1(dayTotal)} ${sameDay(hDay, today()) ? "today" : "that day"}</b><span class="muted num">limit ${dayLim}</span></div>${meter(dayTotal / dayLim, dayTotal > dayLim ? "over" : "")}
    <div class="split"><span class="num ${week > weekLim ? "bad" : ""}">${round1(week)} in the last 7 days</span><span class="muted num">limit ${weekLim}</span></div>${meter(week / weekLim, week > weekLim ? "over" : "quiet")}
    <div class="muted" style="font-size:var(--t-sub)">${free} of the last 7 days alcohol-free</div></div>
    <div class="chips" style="margin-top:8px">${QUICK_DRINKS.map((d, i) => `<button class="chip" data-act="logDrink" data-arg="${i}">${esc(d[0])}</button>`).join("")}<button class="chip" data-act="otherDrink">Other…</button></div>`;
  if (drinks.length) html += `<div class="list" style="margin-top:8px">${drinks.map(x => row({ act: "foodItem", arg: x.item.Id, title: esc(x.item.Name),
    sub: `${esc(mealLabel(x.item.Meal, x.item.Slot || 0))} in the Food log`, right: `${round1(x.sd)} sd` })).join("")}</div>`;
  // Activity and daily numbers
  const tile = (key, label, v, goal, unit) => `<button class="stat" data-act="editDaily" data-arg="${key}" style="text-align:left"><span>${label}</span><b>${v != null ? num(v, 1) : "–"}</b><small>${goal ? `goal ${num(goal, 1)} ${unit}` : unit}</small></button>`;
  const water = e.Water ?? 0, wGoal = g.Water ?? 8;
  html += `<h2>Activity and daily</h2><div class="card" style="margin-bottom:8px"><div class="water"><div class="grow"><b class="num">Water ${water} / ${wGoal}</b>
      <div class="muted" style="font-size:var(--t-sub)">${water >= wGoal ? "Goal reached" : `${wGoal - water} glasses to go`}</div></div>
      <button class="chip" data-act="water" data-arg="-1" aria-label="One glass less">−</button><button class="chip on" data-act="water" data-arg="1">+ Glass</button></div>
      ${meter(water / wGoal)}</div><div class="stats">
    ${tile("Steps", "Steps", e.Steps, g.Steps, "steps")}${tile("ExerciseMinutes", "Exercise", e.ExerciseMinutes, g.ExerciseMinutes, "min")}
    ${tile("SleepHours", "Sleep", e.SleepHours, g.SleepHours, "hours")}${tile("WeightKg", "Weight", e.WeightKg, g.TargetWeightKg, "kg")}${tile("DistanceKm", "Distance", e.DistanceKm, null, "km")}</div>`;
  const monday = addDays(hDay, -((hDay.getDay() + 6) % 7));
  const workouts = (h.Workouts || []).filter(w => { const s = parseLocal(w.Start); return s >= monday && s < addDays(monday, 7); }).sort((a, b) => String(b.Start).localeCompare(String(a.Start)));
  html += `<h2>Workouts this week<span class="aside">${num(workouts.reduce((t, w) => t + (+w.Minutes || 0), 0))} min</span></h2><div class="list">`;
  html += workouts.length ? workouts.map(w => row({ title: esc(w.Type || "Workout"), sub: `${niceDay(parseLocal(w.Start))} · ${num(w.Minutes)} min${w.DistanceKm ? ` · ${num(w.DistanceKm, 1)} km` : ""}` })).join("")
    : empty("No workouts this week.", " They come in from Apple Health on the PC.");
  return html + `</div>`;
}

function medsHtml(h) {
  const meds = (h.Medications || []).filter(m => m.Active !== false && !(m.Stopped && dayOnly(parseLocal(m.Stopped)) <= dayOnly(hDay)));
  const due = meds.filter(m => medDue(m, hDay)), notDue = meds.filter(m => !medDue(m, hDay));
  const done = due.filter(m => taken(h, m, hDay)).length;
  let html = `<h2>Due ${sameDay(hDay, today()) ? "today" : niceDay(hDay)}<span class="aside">${done} of ${due.length} taken</span></h2><div class="list">`;
  html += due.length ? due.map(m => row({ act: "toggleDose", arg: m.Id, lead: tickBox(taken(h, m, hDay)), title: esc(m.Name),
    sub: [m.Dose, m.Time ? spanTime12(m.Time) : "", m.Kind === "Supplement" ? "supplement" : ""].filter(Boolean).map(esc).join(" · "), cls: taken(h, m, hDay) ? "done" : "" })).join("")
    : empty("Nothing due.");
  html += `</div>`;
  if (notDue.length) html += `<h2>Not due ${sameDay(hDay, today()) ? "today" : "that day"}</h2><div class="list">${notDue.map(m => {
    const n = nextDue(m, hDay); return row({ title: esc(m.Name), sub: `${esc(scheduleText(m))}${n ? ` · next ${niceDay(n)}` : ""}` }); }).join("")}</div>`;
  return html;
}

function recordsHtml(h) {
  let html = "";
  const visits = [...(h.Visits || [])].sort((a, b) => dayKey(b.Date).localeCompare(dayKey(a.Date)));
  const last = visits[0] ? parseLocal(visits[0].Date) : null, months = h.Checkups?.IntervalMonths || 6;
  const due = last ? new Date(last.getFullYear(), last.getMonth() + months, last.getDate()) : today();
  const booked = h.Checkups?.Booked ? parseLocal(h.Checkups.Booked) : null;
  html += `<h2>Check-up</h2><div class="list">${row({ title: booked ? `Booked ${niceDate(booked)}` : due <= today() ? "Due now" : `Due ${niceDate(due)}`,
    sub: booked ? esc(h.Checkups.BookedWith || "") : `Every ${months} months${last ? `, last on ${niceDate(last)}` : ""}` })}</div>`;
  const bp = [...(h.BloodPressure || [])].sort((a, b) => String(b.Time).localeCompare(String(a.Time))).slice(0, 5);
  const target = h.Targets?.Systolic ?? 130;
  html += `<h2>Blood pressure<span class="aside">target under ${target}</span></h2><div class="list">${bp.length ? bp.map(r => row({ title: `<span class="num ${r.Systolic >= target ? "warn" : ""}">${r.Systolic}/${r.Diastolic}</span>`,
    sub: `${niceDate(parseLocal(r.Time))}${r.Pulse ? ` · pulse ${r.Pulse}` : ""}${r.Note ? ` · ${esc(r.Note)}` : ""}` })).join("") : empty("No readings yet.")}</div>`;
  const lab = [...(h.Labs || [])].sort((a, b) => dayKey(b.Date).localeCompare(dayKey(a.Date)))[0];
  if (lab) {
    const v = (k, label, unit) => lab[k] != null ? row({ title: label, right: `${round1(lab[k])} ${unit}` }) : "";
    const nonHdl = lab.TotalChol != null && lab.Hdl != null ? row({ title: "Non-HDL", right: `${round1(lab.TotalChol - lab.Hdl)} mmol/L` }) : "";
    html += `<h2>Latest blood test<span class="aside">${niceDate(parseLocal(lab.Date))}</span></h2><div class="list">${v("TotalChol", "Total cholesterol", "mmol/L")}${v("Ldl", "LDL", "mmol/L")}${v("Hdl", "HDL", "mmol/L")}${nonHdl}
      ${v("Triglycerides", "Triglycerides", "mmol/L")}${v("VitaminD", "Vitamin D", "ng/mL")}${v("B12", "B12", "pmol/L")}${lab.Note ? row({ sub: esc(lab.Note) }) : ""}</div>`;
  }
  if (visits.length) html += `<h2>Doctor visits</h2><div class="list">${visits.slice(0, 5).map(x => row({ title: esc(x.Reason || "Visit"),
    sub: `${niceDate(parseLocal(x.Date))}${x.Doctor ? ` · ${esc(x.Doctor)}` : ""}${x.Notes ? `<br>${esc(x.Notes)}` : ""}` })).join("")}</div>`;
  const recs = [...(h.Records || [])].sort((a, b) => dayKey(b.Date).localeCompare(dayKey(a.Date)));
  const KIND = { BloodTest: "Blood test", Imaging: "Imaging", Prescription: "Prescription", Procedure: "Procedure", Letter: "Letter", Other: "Other" };
  html += `<h2>Medical records<span class="aside">${recs.length}</span></h2><div class="list">${recs.length ? recs.slice(0, 20).map(r => row({ title: esc(r.Title || KIND[r.Kind] || "Record"),
    sub: `${niceDate(parseLocal(r.Date))} · ${KIND[r.Kind] || r.Kind}${r.Doctor ? ` · ${esc(r.Doctor)}` : ""}${r.Summary ? `<br>${esc(r.Summary)}` : ""}${r.Files?.length ? `<br>${plural(r.Files.length, "file")} on the PC` : ""}` })).join("")
    : empty("No records yet.")}</div>`;
  return html;
}

// ---------- logging ----------
function logTimed(list, item, done) {
  busy(async () => {
    await update(HEALTH, d => { d[list] ||= []; item.Time = stampLike(d[list].map(x => x.Time), nowOn(hDay)); d[list].push(item); });
    render();
    toast(done, { undo: () => update(HEALTH, d => { const k = (d[list] || []).findIndex(x => x.Id === item.Id); if (k < 0) return false; d[list].splice(k, 1); }) });
  });
}
ACT.logEnergy = v => logTimed("Energy", { Id: uuid(), Time: "", Level: +v, Note: "" }, `Energy logged: ${ENERGY[+v]}`);
ACT.logSymptom = kind => {
  if (kind) return logTimed("Symptoms", { Id: uuid(), Time: "", Kind: kind, Severity: null, Note: "" }, `${kind} logged. Tap it to add how bad.`);
  sheet("Something else", `${field("What is it?", `<input id="sKind" placeholder="e.g. Sore throat">`)}`, { save: "Log it" });
  onSave(async () => {
    const k = val("sKind").trim(); if (!k) { $("#sKind").focus(); return false; }
    await update(HEALTH, d => { d.Symptoms ||= []; d.Symptoms.push({ Id: uuid(), Time: stampLike(d.Symptoms.map(x => x.Time), nowOn(hDay)), Kind: k, Severity: null, Note: "" }); });
    return true;
  }, "Logged");
};
/** Edit or remove an energy or symptom log ("List|Id"). */
ACT.editLog = arg => {
  const [list, id] = arg.split("|"), x = (health()?.[list] || []).find(y => y.Id === id); if (!x) return;
  const sym = list === "Symptoms";
  let level = sym ? x.Severity : x.Level;
  const t = parseLocal(x.Time);
  sheet(sym ? x.Kind : "Energy", `
    <div class="field"><span class="label">${sym ? "How bad" : "Level"}</span><div class="chips" id="lvl">${(sym ? [1, 2, 3] : [1, 2, 3, 4, 5]).map(v =>
      `<button class="chip ${level === v ? "on" : ""}" data-act="pickLevel" data-arg="${v}">${sym ? SEVERITY[v] : ENERGY[v]}</button>`).join("")}</div></div>
    ${field("Time", `<input type="time" id="lTime" value="${pad(t.getHours())}:${pad(t.getMinutes())}">`)}
    ${field("Note", `<input id="lNote" value="${esc(x.Note)}">`)}
    <button class="btn danger" data-act="removeLog" data-arg="${esc(arg)}">Remove</button>`, { save: "Save" });
  ACT.pickLevel = v => { level = sym && level === +v ? null : +v; document.querySelectorAll("#lvl .chip").forEach(c => c.classList.toggle("on", +c.dataset.arg === level)); };
  onSave(async () => {
    await update(HEALTH, d => {
      const y = (d[list] || []).find(z => z.Id === id); if (!y) throw new Error("That log was removed on the PC.");
      const [hh, mm] = (val("lTime") || "12:00").split(":");
      const day = parseLocal(y.Time);
      y.Time = stampLike([y.Time], new Date(day.getFullYear(), day.getMonth(), day.getDate(), +hh, +mm));
      if (sym) y.Severity = level; else if (level) y.Level = level;
      y.Note = val("lNote").trim();
    });
    return true;
  }, "Saved");
};
ACT.removeLog = arg => {
  const [list, id] = arg.split("|");
  if (!confirm("Remove this log?")) return;
  busy(async () => {
    let removed = null;
    await update(HEALTH, d => { const k = (d[list] || []).findIndex(x => x.Id === id); if (k < 0) return false; removed = d[list].splice(k, 1)[0]; });
    closeSheet(); render();
    if (removed) toast("Removed", { undo: () => update(HEALTH, d => { if (d[list].some(x => x.Id === id)) return false; d[list].push(removed); }) });
  });
};

/** Adds a drink to the Food log in the meal for the time now, on the day being viewed (as the PC's alcohol card does). */
async function saveDrink(name, ml, abv, carbs, sodium) {
  const at = nowOn(hDay), hrs = at.getHours() + at.getMinutes() / 60;
  const meal = guessMeal(hrs), pct = String(round1(abv));
  const full = ML_IN_NAME.test(name) ? `${name} (${pct}%)` : `${name} (${Math.round(ml)} ml, ${pct}%)`;
  const beer = /beer|lager|guinness/i.test(name);
  await saveFood(meal, 0, { Name: full, Calories: Math.round(drinkKcal(ml, abv, carbs)), Protein: beer ? round1(ml / 100 * 0.4) : 0, Carbs: carbs, Fat: 0, SatFat: 0, Fibre: 0, Sodium: sodium },
    1, `${pad(at.getHours())}:${pad(at.getMinutes())}`, false, hDay);
  return `${full} added to ${meal}`;
}
ACT.logDrink = i => { const d = QUICK_DRINKS[+i]; busy(async () => { const msg = await saveDrink(...d); render(); toast(msg); }); };
ACT.otherDrink = () => {
  sheet("Another drink", `${field("Drink", `<input id="dName" placeholder="e.g. Gin and tonic">`)}
    <div class="two">${field("Amount", numIn("dMl", 330, { unit: "ml", decimal: false }))}${field("Strength", numIn("dAbv", 5, { unit: "% alcohol" }))}</div>
    ${field("Sugar / carbs", numIn("dCarbs", 0, { unit: "g" }))}`, { save: "Add to Food log" });
  onSave(async () => {
    const n = val("dName").trim(), ml = numVal("dMl"), abv = numVal("dAbv");
    if (!n) { $("#dName").focus(); return false; }
    if (!(ml > 0) || !(abv > 0 && abv <= 100)) { $("#dMl").focus(); return false; }
    toast(await saveDrink(n, ml, abv, numVal("dCarbs") || 0, 0));
    return true;
  });
};

function changeEntry(change) {
  return update(HEALTH, d => {
    d.Entries ||= [];
    let e = d.Entries.find(x => dayKey(x.Date) === ymd(hDay));
    if (!e) { e = { Date: stampLike(d.Entries.map(x => x.Date), hDay), WeightKg: null, SleepHours: null, Water: null, Steps: null, ExerciseMinutes: null, Mood: null, DistanceKm: null, RestingHr: null, Notes: "" }; d.Entries.push(e); }
    return change(e);
  });
}
ACT.water = n => busy(async () => { await changeEntry(e => { const w = Math.max(0, (e.Water ?? 0) + +n); if (w === (e.Water ?? 0)) return false; e.Water = w; }); render(); });
const DAILY = { Steps: ["Steps", "steps", false], ExerciseMinutes: ["Exercise", "minutes", false], SleepHours: ["Sleep", "hours", true], WeightKg: ["Weight", "kg", true], DistanceKm: ["Distance walked or run", "km", true] };
ACT.editDaily = key => {
  const [label, unit, dec] = DAILY[key], e = entryFor(health(), hDay) || {};
  sheet(label, `${field(`${label} ${sameDay(hDay, today()) ? "today" : "on " + niceDay(hDay)}`, numIn("dVal", e[key] ?? "", { unit, decimal: dec }))}
    <p class="lede" style="margin:0 16px">Leave it empty to clear it.</p>`, { save: "Save" });
  setTimeout(() => $("#dVal")?.focus(), 50);
  onSave(async () => {
    const v = numVal("dVal");
    if (v != null && v < 0) { $("#dVal").focus(); return false; }
    await changeEntry(x => { x[key] = v == null ? null : dec ? Math.round(v * 10) / 10 : Math.round(v); });
    return true;
  }, `${label} saved`);
};
ACT.toggleDose = id => {
  const h = health(), m = (h?.Medications || []).find(x => x.Id === id); if (!m) return;
  const day = hDay, was = taken(h, m, day);
  busy(async () => {
    await update(HEALTH, d => {
      d.Doses ||= [];
      const sample = d.Doses.map(x => x.Date);
      d.Doses = d.Doses.filter(x => !(x.MedicationId === id && dayKey(x.Date) === ymd(day)));
      if (!was) d.Doses.push({ MedicationId: id, Date: stampLike(sample, day) });
    });
    render(); toast(was ? `${m.Name}: not taken` : `${m.Name}: taken`);
  });
};

MORE.push(["health", "Health", "heart", "Meds, symptoms, energy, alcohol, activity, records"]);
