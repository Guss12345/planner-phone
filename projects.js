"use strict";
// Projects (projects.json): the board view of a project's tasks; add a task; move a task to another status.
// Shape (C# ProjectData): { Projects: [{ Id, Name, Description, Color, Status, Created, Start, Target, Epics: [{ Id, Title, Color, Features: [{ Id, Title, Priority, Status, Tasks }] }] }] }
// WorkTask: { Id, Title, Description, Kind: Task|Bug, Status: ToDo|InProgress|Review|Done, Priority: Low|Normal|High|Urgent, EstimateHours, Due, Created, Completed }

const PROJ = "projects.json";
const STATUSES = [["ToDo", "To do"], ["InProgress", "In progress"], ["Review", "Review"], ["Done", "Done"]];
const PRIORITIES = ["Low", "Normal", "High", "Urgent"];
const projects = () => data(PROJ)?.Projects || [];
const projectById = id => projects().find(p => p.Id === id);
let boardStatus = "ToDo";

/** Every task in a project with its epic and feature. */
const allTasks = p => (p.Epics || []).flatMap(e => (e.Features || []).flatMap(f => (f.Tasks || []).map(t => ({ e, f, t }))));
/** Progress as the PC counts it: a feature is done tasks / tasks, or one unit by its own status when it has no tasks. */
function units(p) {
  let done = 0, total = 0;
  for (const e of p.Epics || []) for (const f of e.Features || []) {
    if (f.Tasks?.length) { done += f.Tasks.filter(t => t.Status === "Done").length; total += f.Tasks.length; }
    else { done += f.Status === "Done" ? 1 : 0; total += 1; }
  }
  return { done, total };
}

PAGES.projects = {
  title: "Projects",
  files: [PROJ],
  render() {
    if (!data(PROJ)) return `<div class="center">No projects.json in OneDrive yet. Start a project on the PC and it shows here.</div>`;
    const order = { Active: 0, Planning: 1, OnHold: 2, Done: 3 };
    const list = [...projects()].sort((a, b) => (order[a.Status] ?? 9) - (order[b.Status] ?? 9) || a.Name.localeCompare(b.Name));
    if (!list.length) return empty("No projects yet.", " Projects are set up on the PC.");
    return `<div style="height:8px"></div><div class="list">${list.map(p => {
      const u = units(p), open = allTasks(p).filter(x => x.t.Status !== "Done").length;
      return row({ act: "go", arg: `project:${p.Id}`, dot: p.Color, title: esc(p.Name),
        sub: `${{ OnHold: "On hold" }[p.Status] || p.Status} · ${plural(open, "open task")}`, right: u.total ? `${Math.round(u.done / u.total * 100)}%` : "",
        html: u.total ? meter(u.done / u.total, p.Status === "Active" ? "" : "quiet") : "", chev: true });
    }).join("")}</div>`;
  },
};

PAGES.project = {
  title: id => projectById(id)?.Name || "Project",
  files: [PROJ],
  render(id) {
    const p = projectById(id);
    if (!p) return empty("This project isn't there any more.", " It may have been deleted on the PC.");
    const tasks = allTasks(p);
    let html = `<div class="seg" role="tablist" style="overflow-x:auto">${STATUSES.map(([s, label]) => {
      const n = tasks.filter(x => x.t.Status === s).length;
      return `<button role="tab" class="${s === boardStatus ? "on" : ""}" data-act="boardStatus" data-arg="${s}">${label} <span class="num">${n}</span></button>`;
    }).join("")}</div>`;
    html += `<button class="btn" data-act="addTask" data-arg="${esc(p.Id)}">Add a task</button>`;
    const shown = tasks.filter(x => x.t.Status === boardStatus)
      .sort((a, b) => PRIORITIES.indexOf(b.t.Priority) - PRIORITIES.indexOf(a.t.Priority) || String(b.t.Completed || b.t.Created).localeCompare(String(a.t.Completed || a.t.Created)));
    html += `<div class="list">${shown.length ? shown.slice(0, 200).map(({ e, f, t }) => row({ act: "task", arg: `${p.Id}|${t.Id}`, dot: e.Color || p.Color,
      title: `${t.Kind === "Bug" ? "🐞 " : ""}${esc(t.Title)}`,
      sub: `${esc(e.Title)} › ${esc(f.Title)}${t.Priority !== "Normal" ? ` · <span class="${t.Priority === "Urgent" ? "bad" : t.Priority === "High" ? "warn" : ""}">${t.Priority}</span>` : ""}${t.Due ? ` · due ${niceDay(parseLocal(t.Due))}` : ""}`, chev: true })).join("")
      : empty(`Nothing in ${STATUSES.find(s => s[0] === boardStatus)[1].toLowerCase()}.`)}</div>`;
    return html;
  },
};
ACT.boardStatus = s => { boardStatus = s; render(); };

function findTask(d, pid, tid) {
  const p = (d.Projects || []).find(x => x.Id === pid);
  for (const e of p?.Epics || []) for (const f of e.Features || []) { const t = (f.Tasks || []).find(x => x.Id === tid); if (t) return t; }
  return null;
}

ACT.task = arg => {
  const [pid, tid] = arg.split("|"), p = projectById(pid);
  const x = p && allTasks(p).find(y => y.t.Id === tid); if (!x) return;
  const { e, f, t } = x;
  sheet(t.Title, `<p class="lede" style="margin:0 16px 10px">${esc(e.Title)} › ${esc(f.Title)} · ${t.Kind === "Bug" ? "Bug" : "Task"} · ${t.Priority} priority</p>
    <div class="field"><span class="label">Move to</span><div class="chips">${STATUSES.map(([s, label]) =>
      `<button class="chip ${t.Status === s ? "on" : ""}" data-act="setStatus" data-arg="${esc(arg)}|${s}">${label}</button>`).join("")}</div></div>
    ${t.Description ? `<div class="card prose" style="margin-bottom:10px">${esc(t.Description)}</div>` : ""}
    <div class="list">${[t.EstimateHours != null ? row({ title: "Estimate", right: `${num(t.EstimateHours, 1)} h` }) : "",
      t.Due ? row({ title: "Due", right: niceDate(parseLocal(t.Due)) }) : "",
      row({ title: "Added", right: niceDate(parseLocal(t.Created)) }),
      t.Completed ? row({ title: "Done", right: niceDate(parseLocal(t.Completed)) }) : ""].join("")}</div>`);
};
ACT.setStatus = arg => {
  const [pid, tid, status] = arg.split("|");
  busy(async () => {
    let title = "";
    await update(PROJ, d => {
      const t = findTask(d, pid, tid); if (!t) throw new Error("That task was changed on the PC. Pull down to refresh.");
      if (t.Status === status) return false;
      title = t.Title;
      t.Status = status;
      // Like WorkTask.SetStatus: stamp when it's done, clear it otherwise.
      t.Completed = status === "Done" ? stampLike([t.Created], new Date(), "offset") : null;
    });
    closeSheet(); render();
    if (title) toast(`Moved to ${STATUSES.find(s => s[0] === status)[1].toLowerCase()}`);
  });
};

ACT.addTask = pid => {
  const p = projectById(pid); if (!p) return;
  const feats = (p.Epics || []).filter(e => e.Features?.length);
  if (!feats.length) { sheet("Add a task", empty("This project has no features yet.", " Tasks belong to a feature: add an epic and a feature on the PC first.")); return; }
  let kind = "Task";
  sheet("Add a task", `
    ${field("Task", `<input id="kTitle" placeholder="What needs doing?">`)}
    ${field("Feature", `<select id="kFeat">${feats.map(e => `<optgroup label="${esc(e.Title)}">${e.Features.map(f => `<option value="${esc(f.Id)}">${esc(f.Title)}</option>`).join("")}</optgroup>`).join("")}</select>`)}
    <div id="kKind">${seg([["Task", "Task"], ["Bug", "Bug"]], kind, "taskKind")}</div>
    <div class="two">${field("Priority", `<select id="kPri">${PRIORITIES.map(x => `<option ${x === "Normal" ? "selected" : ""}>${x}</option>`).join("")}</select>`)}
      ${field("Status", `<select id="kStatus">${STATUSES.map(([s, l]) => `<option value="${s}" ${s === boardStatus ? "selected" : ""}>${l}</option>`).join("")}</select>`)}</div>
    ${field("Details", `<textarea id="kDesc" placeholder="Optional"></textarea>`)}`, { save: "Add task" });
  ACT.taskKind = k => { kind = k; $("#kKind").innerHTML = seg([["Task", "Task"], ["Bug", "Bug"]], kind, "taskKind"); };
  onSave(async () => {
    const title = val("kTitle").trim(); if (!title) { $("#kTitle").focus(); return false; }
    const fid = val("kFeat"), status = val("kStatus"), now = new Date();
    await update(PROJ, d => {
      const proj = (d.Projects || []).find(x => x.Id === pid);
      const f = (proj?.Epics || []).flatMap(e => e.Features || []).find(x => x.Id === fid);
      if (!f) throw new Error("That feature isn't there any more. Pull down to refresh.");
      const created = stampLike([proj.Created], now, "offset");
      (f.Tasks ||= []).push({ Id: uuid(), Title: title, Description: val("kDesc"), Kind: kind, Status: status, Priority: val("kPri"),
        EstimateHours: null, Due: null, Created: created, Completed: status === "Done" ? created : null });
    });
    boardStatus = status;
    return true;
  }, "Task added");
};

MORE.push(["projects", "Projects", "board", "Boards, tasks, status"]);
