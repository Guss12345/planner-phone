"use strict";
// Travel (travel.json): trips with flights, stays, the itinerary (tick off) and the packing list (tick items, add items).
// Shape (C# TravelData): { Trips: [{ Id, Name, Destination, Start, End, Currency, Budget, Notes, Flights, Stays, Itinerary, Packing, Expenses, CalendarIds }] }

const TRAVEL = "travel.json";
const PACK_CATS = ["Documents", "Clothes", "Toiletries", "Electronics", "Health", "Other"];
const trips = () => data(TRAVEL)?.Trips || [];
const tripById = id => trips().find(t => t.Id === id);
let trSeg = "overview";
const tripMoney = (t, v) => `${t.Currency || "R"} ${num(v, 2)}`;
const nights = t => Math.max(0, Math.round((dayOnly(parseLocal(t.End)) - dayOnly(parseLocal(t.Start))) / DAY));
function tripWhen(t) {
  const s = dayOnly(parseLocal(t.Start)), e = dayOnly(parseLocal(t.End)), now = today();
  if (now >= s && now <= e) return "On now";
  if (now < s) { const n = Math.round((s - now) / DAY); return n === 1 ? "Tomorrow" : `In ${n} days`; }
  return "";
}

PAGES.travel = {
  title: "Travel",
  files: [TRAVEL],
  render() {
    if (!data(TRAVEL)) return `<div class="center">No travel.json in OneDrive yet. Plan a trip on the PC and it shows here.</div>`;
    const now = today();
    const upcoming = trips().filter(t => dayOnly(parseLocal(t.End)) >= now).sort((a, b) => dayKey(a.Start).localeCompare(dayKey(b.Start)));
    const past = trips().filter(t => dayOnly(parseLocal(t.End)) < now).sort((a, b) => dayKey(b.Start).localeCompare(dayKey(a.Start)));
    const tripRow = t => row({ act: "go", arg: `trip:${t.Id}`, title: esc(t.Name || t.Destination || "Trip"),
      sub: `${t.Destination && t.Name ? esc(t.Destination) + " · " : ""}${niceDay(parseLocal(t.Start))} – ${niceDay(parseLocal(t.End))} · ${plural(nights(t), "night")}`, right: tripWhen(t), chev: true });
    let html = `<h2>Coming up</h2><div class="list">${upcoming.length ? upcoming.map(tripRow).join("") : empty("No trips planned.", " New trips are made on the PC.")}</div>`;
    if (past.length) html += `<h2>Past trips</h2><div class="list">${past.slice(0, 20).map(tripRow).join("")}</div>`;
    return html;
  },
};

PAGES.trip = {
  title: id => tripById(id)?.Name || "Trip",
  files: [TRAVEL],
  render(id) {
    const t = tripById(id);
    if (!t) return empty("This trip isn't there any more.", " It may have been deleted on the PC.");
    let html = `<p class="lede">${esc(t.Destination || "")}${t.Destination ? " · " : ""}${niceDate(parseLocal(t.Start))} – ${niceDate(parseLocal(t.End))} · ${plural(nights(t), "night")}${tripWhen(t) ? ` · ${tripWhen(t)}` : ""}</p>`;
    const packed = (t.Packing || []).filter(p => p.Packed).length;
    html += seg([["overview", "Overview"], ["itinerary", "Itinerary"], ["packing", `Packing ${packed}/${(t.Packing || []).length}`]], trSeg, "trSeg");
    if (trSeg === "itinerary") return html + itineraryHtml(t);
    if (trSeg === "packing") return html + packingHtml(t);

    const flights = [...(t.Flights || [])].sort((a, b) => String(a.Depart).localeCompare(String(b.Depart)));
    html += `<h2>Flights</h2><div class="list">${flights.length ? flights.map(f => {
      const d = parseLocal(f.Depart), a = parseLocal(f.Arrive);
      return row({ title: `${esc(f.From)} → ${esc(f.To)}`, sub: `${niceDay(d)} · ${time12(d)} – ${time12(a)} · ${esc([f.Airline, f.Number].filter(Boolean).join(" "))}${f.Confirmation ? `<br>Booking ${esc(f.Confirmation)}` : ""}${f.Seat ? ` · seat ${esc(f.Seat)}` : ""}${f.Notes ? `<br>${esc(f.Notes)}` : ""}` });
    }).join("") : empty("No flights added.")}</div>`;
    const stays = [...(t.Stays || [])].sort((a, b) => dayKey(a.CheckIn).localeCompare(dayKey(b.CheckIn)));
    html += `<h2>Stays</h2><div class="list">${stays.length ? stays.map(s => {
      const n = Math.max(0, Math.round((dayOnly(parseLocal(s.CheckOut)) - dayOnly(parseLocal(s.CheckIn))) / DAY));
      return row({ title: esc(s.Name || "Stay"), sub: `${niceDay(parseLocal(s.CheckIn))} – ${niceDay(parseLocal(s.CheckOut))} · ${plural(n, "night")}${s.Address ? `<br>${esc(s.Address)}` : ""}${s.Confirmation ? `<br>Booking ${esc(s.Confirmation)}` : ""}`,
        right: s.Cost != null ? tripMoney(t, s.Cost) : "" });
    }).join("") : empty("No stays added.")}</div>`;
    // Nights with nowhere booked (as the PC warns)
    const start = dayOnly(parseLocal(t.Start)), open = [];
    for (let i = 0; i < nights(t); i++) { const n = addDays(start, i); if (!stays.some(s => n >= dayOnly(parseLocal(s.CheckIn)) && n < dayOnly(parseLocal(s.CheckOut)))) open.push(n); }
    if (open.length && stays.length) html += `<p class="lede warn" style="margin-top:8px">No stay booked for ${plural(open.length, "night")}: ${open.slice(0, 4).map(niceDay).join(", ")}${open.length > 4 ? "…" : ""}</p>`;
    const spent = (t.Expenses || []).reduce((s, e) => s + (+e.Amount || 0), 0) + stays.reduce((s, x) => s + (+x.Cost || 0), 0);
    html += `<h2>Money</h2><div class="card"><div class="split"><b class="num">${tripMoney(t, spent)} spent</b><span class="muted num">${t.Budget ? `budget ${tripMoney(t, t.Budget)}` : "no budget set"}</span></div>
      ${t.Budget ? meter(spent / t.Budget, spent > t.Budget ? "over" : "") : ""}</div>`;
    if (t.Notes) html += `<h2>Notes</h2><div class="card prose">${esc(t.Notes)}</div>`;
    return html;
  },
};
ACT.trSeg = s => { trSeg = s; render(); };

function itineraryHtml(t) {
  const items = [...(t.Itinerary || [])].sort((a, b) => dayKey(a.Date).localeCompare(dayKey(b.Date)) || (parseSpan(a.Time || "") - parseSpan(b.Time || "")));
  if (!items.length) return empty("Nothing on the itinerary yet.", " Add plans on the PC; tick them off here.");
  let html = `<div class="list">`, last = "";
  for (const it of items) {
    if (dayKey(it.Date) !== last) { last = dayKey(it.Date); html += `<div class="row day">${niceDay(parseLocal(it.Date))}</div>`; }
    html += row({ act: "tickItin", arg: `${t.Id}|${it.Id}`, lead: tickBox(it.Done), title: esc(it.Title),
      sub: [it.Time ? spanTime12(it.Time) : "", it.Kind && it.Kind !== "Other" ? it.Kind : "", it.Location].filter(Boolean).map(esc).join(" · "), cls: it.Done ? "done" : "" });
  }
  return html + `</div>`;
}

function packingHtml(t) {
  const items = t.Packing || [], packed = items.filter(p => p.Packed).length;
  let html = `<div class="card"><div class="split"><b class="num">${packed} of ${items.length} packed</b>${packed === items.length && items.length ? `<span class="goodtxt">All packed</span>` : ""}</div>${meter(items.length ? packed / items.length : 0)}</div>`;
  html += `<div class="inline" style="margin-top:10px"><input id="pkName" placeholder="Add an item" enterkeyhint="done" autocomplete="off">
    <select id="pkCat" style="flex:0 0 38%">${PACK_CATS.map(c => `<option>${c}</option>`).join("")}</select></div>
    <button class="btn secondary" data-act="addPack" data-arg="${esc(t.Id)}" style="margin-top:0">Add to the list</button>`;
  const cats = [...PACK_CATS, ...new Set(items.map(i => i.Category).filter(c => !PACK_CATS.includes(c)))];
  for (const c of cats) {
    const list = items.filter(i => (i.Category || "Other") === c);
    if (!list.length) continue;
    html += `<h2>${esc(c)}<span class="aside">${list.filter(i => i.Packed).length}/${list.length}</span></h2><div class="list">${list.map(i =>
      row({ act: "tickPack", arg: `${t.Id}|${i.Id}`, lead: tickBox(i.Packed), title: esc(i.Name), right: i.Quantity > 1 ? `× ${i.Quantity}` : "", cls: i.Packed ? "done" : "" })).join("")}</div>`;
  }
  return html;
}

/** Flips a tick on a trip's list item (the whole file is saved, so the PC sees it). */
function tickTrip(arg, list, key) {
  const [tid, iid] = arg.split("|");
  busy(async () => {
    await update(TRAVEL, d => {
      const it = (d.Trips || []).find(t => t.Id === tid)?.[list]?.find(x => x.Id === iid);
      if (!it) throw new Error("That item was changed on the PC. Pull down to refresh.");
      it[key] = !it[key];
    });
    render();
  });
}
ACT.tickPack = arg => tickTrip(arg, "Packing", "Packed");
ACT.tickItin = arg => tickTrip(arg, "Itinerary", "Done");
ACT.addPack = tid => {
  const name = val("pkName").trim(), cat = val("pkCat");
  if (!name) { $("#pkName").focus(); return; }
  busy(async () => {
    await update(TRAVEL, d => {
      const t = (d.Trips || []).find(x => x.Id === tid); if (!t) throw new Error("This trip isn't there any more.");
      (t.Packing ||= []).push({ Id: uuid(), Name: name, Category: cat, Quantity: 1, Packed: false });
    });
    render(); toast(`${name} added`);
  });
};

MORE.push(["travel", "Travel", "plane", "Trips, itinerary, packing list"]);
