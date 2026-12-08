"use strict";
// Plans: a day's running order (day-plans.json), the same blocks the PC's day planner and clock use.
// Shape (C# DayPlanStore): { Templates: [{ Id, Name, Blocks }], Plans: [{ Date, TemplateName, Blocks }], MonthTemplates: [...] }
// PlanBlock: { Title, Start: TimeSpan, Duration: TimeSpan, Type, SoundOnEnd, Notes, Extensions, Source }

const PLANS = "day-plans.json";
const planData = () => data(PLANS);
const planFor = day => (planData()?.Plans || []).find(p => dayKey(p.Date) === ymd(day)) || null;
const blockEnd = b => parseSpan(b.Start) + parseSpan(b.Duration);
let planDay = today();

/** Puts the block list for a day through `mutate`, keeping it sorted, and drops the day's plan when it's empty (like the PC's SetPlan). */
function changeDay(d, day, mutate, templateName = null) {
  d.Plans ||= [];
  let p = d.Plans.find(x => dayKey(x.Date) === ymd(day));
  if (!p) { p = { Date: stampLike(d.Plans.map(x => x.Date), dayOnly(day)), TemplateName: templateName, Blocks: [] }; d.Plans.push(p); }
  p.Blocks ||= [];
  if (mutate(p) === false) return false;
  p.Blocks.sort((a, b) => parseSpan(a.Start) - parseSpan(b.Start));
  if (!p.Blocks.length) d.Plans.splice(d.Plans.indexOf(p), 1);
}

/** The timed calendar event that takes priority over a block (the PC shows the event instead where they overlap). */
function overriddenBy(b, day) {
  const s = day.getTime() + parseSpan(b.Start), e = day.getTime() + blockEnd(b);
  return eventsOn(day).find(o => !o.a.AllDay && o.start.getTime() < e && o.start.getTime() + parseSpan(o.a.Duration) > s)?.a || null;
}

function blockRow(b, i, day, compact = false) {
  const nowMs = Date.now() - day.getTime();
  const isNow = sameDay(day, today()) && nowMs >= parseSpan(b.Start) && nowMs < blockEnd(b);
  const over = overriddenBy(b, day);
  const end = spanTime12(formatSpan(blockEnd(b) % DAY));
  let sub = `${spanTime12(b.Start)} – ${end} · ${durText(parseSpan(b.Duration))}`;
  if (b.Extensions) sub += ` · extended ${b.Extensions}×`;
  if (over) sub += ` · ${esc(over.Title)} takes priority`;
  else if (!compact && b.Notes) sub += `<br>${esc(String(b.Notes).split("\n")[0])}`;
  return row({ act: compact ? "goTab" : "editBlock", arg: compact ? "plans" : i, dot: (TYPES[b.Type] || TYPES.Personal)[0],
    title: esc(withEmoji(b.Title, b.Type)), sub, cls: isNow && !over ? "now" : "" });
}

/** Today's plan for the Today tab. */
function planSummary(day) {
  if (!(PLANS in files)) return "";
  const p = planFor(day);
  if (!p?.Blocks?.length) return `<h2>Plan</h2><div class="list">${row({ act: "goTab", arg: "plans", title: "No plan for today", sub: "Add blocks or apply a template", chev: true })}</div>`;
  const nowMs = Date.now() - day.getTime();
  const left = p.Blocks.filter(b => blockEnd(b) > nowMs);
  const shown = (left.length ? left : p.Blocks).slice(0, 4);
  return `<h2>Plan<span class="aside">${left.length ? `${plural(left.length, "block")} to go` : "all done"}</span></h2><div class="list">${shown.map(b => blockRow(b, 0, day, true)).join("")}
    ${p.Blocks.length > shown.length ? row({ act: "goTab", arg: "plans", title: "See the whole day", chev: true }) : ""}</div>`;
}

PAGES.plans = {
  title: "Plans",
  files: [PLANS],
  render() {
    let html = dateBar(planDay, "pday");
    const p = planFor(planDay);
    html += `<h2>${p?.TemplateName ? esc(p.TemplateName) : "Running order"}${p ? `<span class="aside">${plural(p.Blocks.length, "block")}</span>` : ""}</h2><div class="list">`;
    html += p?.Blocks?.length ? p.Blocks.map((b, i) => blockRow(b, i, planDay)).join("") : empty("No plan for this day.", " Add a block, or apply one of your templates.");
    html += `<button class="row add" data-act="addBlock">${icon("plus")}Add block</button></div>`;
    html += `<button class="btn secondary" data-act="applyTemplate">Apply a template…</button>`;
    if (p) html += `<button class="btn danger" data-act="clearDay">Clear this day</button>`;
    return html;
  },
};
ACT.pday = n => { planDay = +n === 0 ? today() : addDays(planDay, +n); render(); };

function openBlock(b, index) {
  const isNew = !b;
  const p = planFor(planDay);
  const lastEnd = p?.Blocks?.length ? Math.max(...p.Blocks.map(blockEnd)) : 9 * HOUR;
  b ||= { Title: "", Start: formatSpan(Math.min(lastEnd, DAY - 30 * MIN)), Duration: "00:30:00", Type: "Personal", SoundOnEnd: true, Notes: "", Extensions: 0, Source: null };
  const endHm = spanToHm(formatSpan(blockEnd(b) % DAY));
  sheet(isNew ? "New block" : "Edit block", `
    ${field("What", `<input id="bTitle" value="${esc(b.Title)}" placeholder="e.g. Exercise">`)}
    <div class="two">${field("Starts", `<input type="time" id="bStart" value="${spanToHm(b.Start)}">`)}${field("Ends", `<input type="time" id="bEnd" value="${endHm}">`)}</div>
    ${field("Type", `<select id="bType">${Object.keys(TYPES).map(t => `<option value="${t}" ${t === b.Type ? "selected" : ""}>${TYPES[t][1]} ${t}</option>`).join("")}</select>`)}
    ${field("Details", `<textarea id="bNotes" placeholder="e.g. sets and reps">${esc(b.Notes)}</textarea>`)}
    <label class="check"><input type="checkbox" id="bSound" ${b.SoundOnEnd !== false ? "checked" : ""}> Ping on the PC when it ends</label>
    ${b.Source ? `<p class="lede" style="margin-bottom:12px">From the month plan "${esc(b.Source)}".</p>` : ""}
    ${isNew ? "" : `<button class="btn danger" data-act="deleteBlock" data-arg="${index}">Remove block</button>`}`, { save: isNew ? "Add block" : "Save" });
  const key = isNew ? null : { Start: b.Start, Title: b.Title };
  onSave(async () => {
    const title = val("bTitle").trim(); if (!title) { $("#bTitle").focus(); return false; }
    const s = parseSpan(hmToSpan(val("bStart") || "09:00"));
    let e = parseSpan(hmToSpan(val("bEnd") || "09:30"));
    if (e <= s) e += DAY;
    const dur = Math.min(e - s, DAY - s) || 30 * MIN;
    const fields = { Title: title, Start: formatSpan(s), Duration: formatSpan(dur), Type: val("bType"), Notes: val("bNotes"), SoundOnEnd: $("#bSound").checked };
    const day = planDay;
    await update(PLANS, d => changeDay(d, day, p => {
      if (isNew) { p.Blocks.push({ ...b, ...fields }); return; }
      const hit = p.Blocks.find(x => x.Start === key.Start && x.Title === key.Title);
      if (!hit) throw new Error("That block was changed on the PC. Pull down to refresh.");
      Object.assign(hit, fields);
    }));
    return true;
  }, isNew ? "Block added" : "Block saved");
}
ACT.addBlock = () => openBlock(null);
ACT.editBlock = i => { const b = planFor(planDay)?.Blocks?.[+i]; if (b) openBlock(structuredClone(b), +i); };
ACT.deleteBlock = i => {
  const b = planFor(planDay)?.Blocks?.[+i]; if (!b) return;
  if (!confirm(`Remove "${b.Title}" from this day?`)) return;
  const day = planDay, copy = structuredClone(b);
  busy(async () => {
    await update(PLANS, d => changeDay(d, day, p => {
      const k = p.Blocks.findIndex(x => x.Start === b.Start && x.Title === b.Title);
      if (k < 0) return false;
      p.Blocks.splice(k, 1);
    }));
    closeSheet(); render();
    toast("Block removed", { undo: () => update(PLANS, d => changeDay(d, day, p => { p.Blocks.push(copy); })) });
  });
};

ACT.applyTemplate = () => {
  const ts = [...(planData()?.Templates || [])].sort((a, b) => a.Name.localeCompare(b.Name));
  sheet("Apply a template", ts.length
    ? `<p class="lede" style="margin:0 16px 10px">${planFor(planDay) ? "This replaces the plan already on " : "Puts the template's blocks on "}${sameDay(planDay, today()) ? "today" : niceDay(planDay)}.</p>
       <div class="list">${ts.map(t => row({ act: "useTemplate", arg: t.Id, title: esc(t.Name),
         sub: `${plural((t.Blocks || []).length, "block")}${t.Blocks?.length ? ` · ${spanTime12(t.Blocks[0].Start)} – ${spanTime12(formatSpan(Math.max(...t.Blocks.map(blockEnd)) % DAY))}` : ""}`, chev: true })).join("")}</div>`
    : empty("No templates yet.", " Save a day as a template in the PC's day planner, then it shows here."));
};
ACT.useTemplate = id => {
  const t = (planData()?.Templates || []).find(x => x.Id === id); if (!t) return;
  const day = planDay;
  busy(async () => {
    let before = null;
    await update(PLANS, d => {
      d.Plans ||= [];
      const k = d.Plans.findIndex(x => dayKey(x.Date) === ymd(day));
      before = k >= 0 ? d.Plans.splice(k, 1)[0] : null;
      const blocks = structuredClone(t.Blocks || []).sort((a, b) => parseSpan(a.Start) - parseSpan(b.Start));
      if (blocks.length) d.Plans.push({ Date: before?.Date ?? stampLike(d.Plans.map(x => x.Date), dayOnly(day)), TemplateName: t.Name, Blocks: blocks });
    });
    closeSheet(); render();
    toast(`${t.Name} applied`, { undo: () => update(PLANS, d => { d.Plans = d.Plans.filter(x => dayKey(x.Date) !== ymd(day)); if (before) d.Plans.push(before); }) });
  });
};
ACT.clearDay = () => {
  const day = planDay;
  if (!confirm(`Clear every block from ${sameDay(day, today()) ? "today" : niceDay(day)}?`)) return;
  busy(async () => {
    let before = null;
    await update(PLANS, d => { const k = (d.Plans || []).findIndex(x => dayKey(x.Date) === ymd(day)); if (k < 0) return false; before = d.Plans.splice(k, 1)[0]; });
    render();
    if (before) toast("Day cleared", { undo: () => update(PLANS, d => { if (d.Plans.some(x => dayKey(x.Date) === ymd(day))) return false; d.Plans.push(before); }) });
  });
};
