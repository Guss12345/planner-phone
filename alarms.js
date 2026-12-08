"use strict";
// Alarms (alarms.json): one-off alarms that the PC rings (and shows on the TV). Set or remove them from the phone.
// Shape (C# AlarmService.Saved): { FocusBell, Alarms: [{ Id, At }] }. At is a local time with its offset, as the PC writes DateTime.Now.

const ALARMS = "alarms.json";
const alarmList = () => [...(data(ALARMS)?.Alarms || [])].sort((a, b) => parseLocal(a.At) - parseLocal(b.At));
function alarmWhen(at) {
  const d = dayOnly(at), t = today();
  const day = sameDay(d, t) ? "Today" : sameDay(d, addDays(t, 1)) ? "Tomorrow" : niceDay(at);
  const mins = Math.round((at - new Date()) / MIN);
  const left = mins < 0 ? "waiting for the PC" : mins < 60 ? `in ${plural(mins, "minute")}` : mins < 24 * 60 ? `in ${durText(mins * MIN)}` : "";
  return { day, left };
}

PAGES.alarms = {
  title: "Alarms",
  files: [ALARMS],
  render() {
    const list = alarmList();
    let html = `<p class="lede">Alarms ring on the PC (and show on the TV). The PC needs to be on.</p>`;
    html += `<h2>Set</h2><div class="list">${list.length ? list.map(a => {
      const at = parseLocal(a.At), w = alarmWhen(at);
      return row({ act: "alarm", arg: a.Id, title: `<span class="num">${time12(at)}</span>`, sub: `${w.day}${w.left ? ` · ${w.left}` : ""}`, chev: true });
    }).join("") : empty("No alarms set.")}</div>`;
    html += `<h2>New alarm</h2><div class="chips">${[10, 20, 30, 45, 60, 90].map(m => `<button class="chip" data-act="alarmIn" data-arg="${m}">In ${m < 60 ? m + " min" : durText(m * MIN)}</button>`).join("")}</div>`;
    const soon = new Date(Date.now() + HOUR);
    html += `<div class="two" style="margin-top:12px">${field("At", `<input type="time" id="alTime" value="${pad(soon.getHours())}:00">`)}${field("On", `<input type="date" id="alDate" value="">`)}</div>
      <p class="lede" style="margin:-4px 16px 0">Leave the date empty for the next time it comes round.</p>
      <button class="btn" data-act="alarmAt">Set alarm</button>`;
    return html;
  },
};

function addAlarm(at) {
  if (at <= new Date()) { toast("That time has already passed.", { error: true }); return; }
  busy(async () => {
    const id = uuid();
    await update(ALARMS, d => { d.Alarms ||= []; d.Alarms.push({ Id: id, At: stampLike(d.Alarms.map(a => a.At), at, "offset") }); });
    render();
    const w = alarmWhen(at);
    toast(`Alarm set for ${time12(at)} ${w.day.toLowerCase()}`, { undo: () => update(ALARMS, d => { const k = (d.Alarms || []).findIndex(a => a.Id === id); if (k < 0) return false; d.Alarms.splice(k, 1); }) });
  });
}
ACT.alarmIn = m => { const at = new Date(Date.now() + +m * MIN); at.setSeconds(0, 0); addAlarm(at); };
ACT.alarmAt = () => {
  const [h, m] = (val("alTime") || "").split(":").map(Number);
  if (!Number.isFinite(h)) { $("#alTime").focus(); return; }
  const date = val("alDate") ? parseLocal(val("alDate")) : null, now = new Date();
  let at = date ? new Date(date.getFullYear(), date.getMonth(), date.getDate(), h, m) : new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m);
  if (!date && at <= now) at = addDays(at, 1), at.setHours(h, m, 0, 0); // like the PC: tomorrow if it's already passed today
  addAlarm(at);
};
ACT.alarm = id => {
  const a = (data(ALARMS)?.Alarms || []).find(x => x.Id === id); if (!a) return;
  const at = parseLocal(a.At), w = alarmWhen(at);
  sheet(`Alarm at ${time12(at)}`, `<div class="list">${row({ title: `${w.day}, ${niceDate(at)}`, sub: w.left })}</div>
    <button class="btn danger" data-act="removeAlarm" data-arg="${esc(id)}">Remove this alarm</button>`);
};
ACT.removeAlarm = id => {
  const a = (data(ALARMS)?.Alarms || []).find(x => x.Id === id); if (!a) return;
  const at = parseLocal(a.At);
  if (!confirm(`Remove the ${time12(at)} alarm?`)) return;
  busy(async () => {
    let removed = null;
    await update(ALARMS, d => { const k = (d.Alarms || []).findIndex(x => x.Id === id); if (k < 0) return false; removed = d.Alarms.splice(k, 1)[0]; });
    closeSheet(); render();
    if (removed) toast("Alarm removed", { undo: () => update(ALARMS, d => { if (d.Alarms.some(x => x.Id === id)) return false; d.Alarms.push(removed); }) });
  });
};

MORE.push(["alarms", "Alarms", "alarm", "Set alarms the PC rings"]);
