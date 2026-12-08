"use strict";
// Spiritual (spiritual.json): journal, gratitude and prayer entries with mood and a prompt; the dream journal; the life review (read).
// Shape (C# SpiritualData): { Entries: [JournalEntry], Reviews: [LifeReview], Areas: [string], ReviewMonths }
// JournalEntry: { Id, Date, Kind: Journal|Gratitude|Prayer|Dream, Title, Body, Mood (1-5|null), Feelings, Tags, Vividness, Lucid, Recurring, Updated }

const SPIRIT = "spiritual.json";
const MOODS = ["", "Awful", "Low", "Okay", "Good", "Great"];
const JOURNAL_PROMPTS = [
  "What gave you energy today, and what drained it?", "Where did you notice grace or kindness today?", "What's one thing you'd like to let go of?",
  "What are you learning about yourself at the moment?", "Who would you like to thank, and for what?", "What would make tomorrow a good day?",
  "When did you feel most at peace this week?", "What's weighing on your mind, and what's in your control?", "What small win are you proud of?",
  "What does your body need from you right now?", "Where are you being invited to grow?", "What did you avoid today, and why?",
  "Describe a moment today you'd like to remember.", "What are you hoping for in the next month?",
];
const dayOfYear = d => Math.round((dayOnly(d) - new Date(d.getFullYear(), 0, 1)) / DAY) + 1;
/** The same prompt the PC shows for this kind of entry on this day. */
function promptFor(kind, day) {
  if (kind === "Gratitude") return "Three things you're grateful for today, big or small.";
  if (kind === "Prayer") return "What's on your heart? Hopes, worries, people to hold in prayer.";
  if (kind === "Dream") return "Write the dream down as soon as you wake, before it fades: people, places, feelings, colours.";
  return JOURNAL_PROMPTS[dayOfYear(day) % JOURNAL_PROMPTS.length];
}
const spirit = () => data(SPIRIT);
let spSeg = "journal", spKind = null, draft = null;

function entryRow(e) {
  const dream = e.Kind === "Dream";
  const title = e.Title || (dream ? "Untitled dream" : `${e.Kind} entry`);
  const marks = [niceDate(parseLocal(e.Date)), !dream && e.Kind !== "Journal" ? e.Kind : "", e.Mood ? MOODS[e.Mood] : "", e.Lucid ? "lucid" : "", e.Recurring ? "recurring" : ""].filter(Boolean).join(" · ");
  const first = String(e.Body || "").replace(/\s+/g, " ").trim().slice(0, 90);
  return row({ act: "openEntry", arg: e.Id, title: esc(title), sub: esc(marks) + (first ? `<br>${esc(first)}` : ""), chev: true });
}

PAGES.spiritual = {
  title: "Spiritual",
  files: [SPIRIT],
  render() {
    const s = spirit();
    let html = seg([["journal", "Journal"], ["dreams", "Dreams"], ["review", "Life review"]], spSeg, "spSeg");
    if (!s) return html + `<div class="center">No spiritual.json in OneDrive yet. Open Spiritual on the PC once to set it up.</div>`;
    const entries = [...(s.Entries || [])].sort((a, b) => dayKey(b.Date).localeCompare(dayKey(a.Date)) || String(b.Updated).localeCompare(String(a.Updated)));
    if (spSeg === "review") return html + reviewHtml(s);
    if (spSeg === "dreams") {
      const dreams = entries.filter(e => e.Kind === "Dream");
      const month = dreams.filter(d => parseLocal(d.Date) >= addDays(today(), -30)).length;
      html += `<button class="btn" data-act="newEntry" data-arg="Dream">New dream</button>`;
      if (dreams.length) html += `<p class="lede">${plural(dreams.length, "dream")} · ${dreams.filter(d => d.Lucid).length} lucid · ${dreams.filter(d => d.Recurring).length} recurring · ${month} this month</p>`;
      return html + `<h2>Dreams</h2><div class="list">${dreams.length ? dreams.slice(0, 150).map(entryRow).join("") : empty("No dreams written down yet.", " Best done as soon as you wake.")}</div>`;
    }
    const kinds = ["Journal", "Gratitude", "Prayer"];
    html += `<div class="chips"><button class="chip ${spKind ? "" : "on"}" data-act="spKind" data-arg="">All</button>${kinds.map(k =>
      `<button class="chip ${spKind === k ? "on" : ""}" data-act="spKind" data-arg="${k}">${k}</button>`).join("")}</div>`;
    html += `<button class="btn" data-act="newEntry" data-arg="${spKind || "Journal"}">New ${(spKind || "journal").toLowerCase()} entry</button>`;
    const t = today();
    const onThisDay = entries.filter(e => e.Kind !== "Dream" && (() => { const d = parseLocal(e.Date); return d.getMonth() === t.getMonth() && d.getDate() === t.getDate() && d.getFullYear() < t.getFullYear(); })());
    if (onThisDay.length && !spKind) html += `<h2>On this day</h2><div class="list">${onThisDay.slice(0, 3).map(entryRow).join("")}</div>`;
    const list = entries.filter(e => e.Kind !== "Dream" && (!spKind || e.Kind === spKind));
    return html + `<h2>Entries<span class="aside">${list.length}</span></h2><div class="list">${list.length ? list.slice(0, 150).map(entryRow).join("") : empty("Nothing written yet.", " Today's prompt is waiting.")}</div>`;
  },
};
ACT.spSeg = s => { spSeg = s; render(); };
ACT.spKind = k => { spKind = k || null; render(); };

function reviewHtml(s) {
  const reviews = [...(s.Reviews || [])].sort((a, b) => dayKey(b.Date).localeCompare(dayKey(a.Date)));
  const r = reviews[0];
  if (!r) return empty("No life review yet.", " Reviews are done on the PC, every few months. They show here to read.");
  const date = parseLocal(r.Date), due = new Date(date.getFullYear(), date.getMonth() + (s.ReviewMonths || 6), date.getDate());
  const ratings = Object.entries(r.Ratings || {});
  const avg = ratings.length ? ratings.reduce((t, [, v]) => t + v, 0) / ratings.length : null;
  let html = `<p class="lede">Latest: ${niceDate(date)}${avg != null ? ` · average ${round1(avg)} of 5` : ""}. Next one ${due <= today() ? `<span class="warn">is due now</span>` : `due ${niceDate(due)}`}.</p>`;
  const areas = [...new Set([...(s.Areas || []), ...ratings.map(([k]) => k)])];
  html += `<h2>How each area is going</h2><div class="list">${areas.map(a => {
    const v = r.Ratings?.[a], note = r.Notes?.[a];
    return row({ title: esc(a), sub: note ? esc(note) : "", right: v ? `${v} / 5` : "–", html: v ? meter(v / 5) : "" });
  }).join("")}</div>`;
  const ach = String(r.Achievements || "").split("\n").map(x => x.trim()).filter(Boolean);
  if (ach.length) html += `<h2>Achieved</h2><div class="list">${ach.map(a => row({ title: esc(a) })).join("")}</div>`;
  if (r.Goals?.length) html += `<h2>Goals for the next stretch</h2><div class="list">${r.Goals.map(g =>
    row({ lead: tickBox(g.Achieved === true), title: esc(g.Text), sub: g.Achieved === true ? "Achieved" : g.Achieved === false ? "Not achieved" : "Not reviewed yet" })).join("")}</div>`;
  if (r.Reflection) html += `<h2>Reflection</h2><div class="card prose">${esc(r.Reflection)}</div>`;
  if (reviews.length > 1) html += `<p class="lede" style="margin-top:14px">${plural(reviews.length - 1, "earlier review")} on the PC.</p>`;
  return html;
}

function openEntry(e) {
  const isNew = !e.Id;
  draft = { ...e };
  const dream = e.Kind === "Dream";
  const date = parseLocal(e.Date) || today();
  const chips = (act, n, cur, label) => `<div class="chips">${Array.from({ length: n }, (_, i) => i + 1).map(v =>
    `<button class="chip ${cur === v ? "on" : ""}" data-act="${act}" data-arg="${v}">${label(v)}</button>`).join("")}</div>`;
  sheet(isNew ? (dream ? "New dream" : "New entry") : (dream ? "Dream" : `${e.Kind} entry`), `
    ${dream ? "" : `<div id="kindSeg">${seg([["Journal", "Journal"], ["Gratitude", "Gratitude"], ["Prayer", "Prayer"]], e.Kind, "draftKind")}</div>`}
    <div class="prompt" id="jPrompt">${dream ? "" : "Prompt: "}${esc(promptFor(e.Kind, date))}</div>
    <div class="two">${field("Date", `<input type="date" id="jDate" value="${ymd(date)}">`)}</div>
    ${field("Title", `<input id="jTitle" value="${esc(e.Title)}" placeholder="${dream ? "A few words to remember it by" : "Optional"}">`)}
    ${field(dream ? "The dream" : "Entry", `<textarea id="jBody" style="min-height:180px">${esc(e.Body)}</textarea>`)}
    ${dream ? `${field("Feelings", `<input id="jFeel" value="${esc(e.Feelings)}" placeholder="e.g. calm, uneasy">`)}
      ${field("Symbols, people, places", `<input id="jTags" value="${esc(e.Tags)}" placeholder="comma separated">`)}
      <div class="field"><span class="label">How vivid</span>${chips("draftVivid", 5, e.Vividness, v => v)}</div>
      <label class="check"><input type="checkbox" id="jLucid" ${e.Lucid ? "checked" : ""}> Lucid (knew I was dreaming)</label>
      <label class="check"><input type="checkbox" id="jRec" ${e.Recurring ? "checked" : ""}> Recurring</label>`
    : `<div class="field"><span class="label">Mood</span>${chips("draftMood", 5, e.Mood, v => MOODS[v])}</div>`}
    ${isNew ? "" : `<button class="btn danger" data-act="deleteEntry" data-arg="${esc(e.Id)}">Delete ${dream ? "dream" : "entry"}</button>`}`, { save: "Save" });
  $("#jDate").onchange = () => { draft.Date = val("jDate"); $("#jPrompt").textContent = (dream ? "" : "Prompt: ") + promptFor(draft.Kind, parseLocal(val("jDate")) || today()); };
  onSave(async () => {
    const fields = { Title: val("jTitle").trim(), Body: val("jBody"), Kind: draft.Kind };
    if (dream) Object.assign(fields, { Feelings: val("jFeel").trim(), Tags: val("jTags").trim(), Vividness: draft.Vividness ?? null, Lucid: $("#jLucid").checked, Recurring: $("#jRec").checked });
    else fields.Mood = draft.Mood ?? null;
    if (isNew && !fields.Title && !fields.Body.replace(/^\s*\d\.\s*$/gm, "").trim()) { $("#jBody").focus(); return false; }
    const day = parseLocal(val("jDate")) || today(), now = new Date(), id = isNew ? uuid() : e.Id;
    await update(SPIRIT, d => {
      d.Entries ||= [];
      const dates = d.Entries.map(x => x.Date), ups = d.Entries.map(x => x.Updated);
      let x = d.Entries.find(y => y.Id === id);
      if (!x) { x = { Id: id, Date: "", Kind: "Journal", Title: "", Body: "", Mood: null, Feelings: "", Tags: "", Vividness: null, Lucid: false, Recurring: false, Updated: "" }; d.Entries.push(x); }
      if (isNew || dayKey(x.Date) !== ymd(day)) x.Date = stampLike(dates, day);
      Object.assign(x, fields);
      x.Updated = stampLike(ups, now, "offset");
    });
    return true;
  }, isNew ? "Saved" : "Saved");
}
ACT.newEntry = kind => openEntry({ Kind: kind, Date: dateStamp(today()), Title: "", Body: kind === "Gratitude" ? "1. \n2. \n3. " : "", Mood: null, Feelings: "", Tags: "", Vividness: null, Lucid: false, Recurring: false });
ACT.openEntry = id => { const e = (spirit()?.Entries || []).find(x => x.Id === id); if (e) openEntry(e); };
function pickChip(el, key, v) {
  draft[key] = draft[key] === v ? null : v;
  el.parentElement.querySelectorAll(".chip").forEach(c => c.classList.toggle("on", +c.dataset.arg === draft[key]));
}
ACT.draftMood = (v, el) => pickChip(el, "Mood", +v);
ACT.draftVivid = (v, el) => pickChip(el, "Vividness", +v);
ACT.draftKind = k => {
  draft.Kind = k;
  $("#kindSeg").innerHTML = seg([["Journal", "Journal"], ["Gratitude", "Gratitude"], ["Prayer", "Prayer"]], k, "draftKind");
  $("#jPrompt").textContent = "Prompt: " + promptFor(k, parseLocal(val("jDate")) || today());
  if (k === "Gratitude" && !val("jBody").trim()) $("#jBody").value = "1. \n2. \n3. ";
};
ACT.deleteEntry = id => {
  const e = (spirit()?.Entries || []).find(x => x.Id === id); if (!e) return;
  if (!confirm(`Delete this ${e.Kind === "Dream" ? "dream" : "entry"}? It can't be got back after the Undo button goes.`)) return;
  busy(async () => {
    let removed = null, at = -1;
    await update(SPIRIT, d => { at = (d.Entries || []).findIndex(x => x.Id === id); if (at < 0) return false; removed = d.Entries.splice(at, 1)[0]; });
    closeSheet(); render();
    if (removed) toast("Deleted", { undo: () => update(SPIRIT, d => { if (d.Entries.some(x => x.Id === id)) return false; d.Entries.splice(Math.min(at, d.Entries.length), 0, removed); }) });
  });
};

MORE.push(["spiritual", "Spiritual", "book", "Journal, gratitude, prayer, dreams, life review"]);
