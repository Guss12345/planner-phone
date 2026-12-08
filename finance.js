"use strict";
// Finances (finance.json): this month's budget per category, what's been spent against it, left to assign, and adding a spend.
// Shape (C# FinanceData): { Currency, Categories: [{ Id, Name, Group, Items }], Months: [{ Month: "yyyy-MM", Planned: { id: n }, Paid }],
//   Standing: { id: n }, StandingFrom: "yyyy-MM" | null, Transactions: [{ Id, Date, CategoryId, Amount, Note, PaidFor }] }

const FIN = "finance.json";
const GROUPS = [["Income", "Income"], ["Bills", "Bills (fixed)"], ["Living", "Living (day to day)"], ["Savings", "Savings & debt"]];
const fin = () => data(FIN);
let finMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
const monthKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const money = v => { const r = Math.round((+v || 0) * 100) / 100; return `${fin()?.Currency || "R"} ${Number.isInteger(r) ? num(r) : r.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; };

/** A month's planned amount for a category: the month's own override, otherwise the standing budget (from StandingFrom on). */
function planned(f, month, c) {
  const own = (f.Months || []).find(m => m.Month === monthKey(month))?.Planned;
  if (own && c.Id in own) return +own[c.Id] || 0;
  const applies = f.StandingFrom == null || monthKey(month) >= f.StandingFrom;
  return applies && f.Standing && c.Id in f.Standing ? +f.Standing[c.Id] || 0 : 0;
}
const txnsIn = (f, month) => (f.Transactions || []).filter(t => dayKey(t.Date).slice(0, 7) === monthKey(month))
  .sort((a, b) => dayKey(b.Date).localeCompare(dayKey(a.Date)));
const actual = (txns, c) => txns.filter(t => t.CategoryId === c.Id).reduce((s, t) => s + (+t.Amount || 0), 0);

/** The month's totals, worked out the same way as the PC's Finances window. */
function finSummary(f, month) {
  const txns = txnsIn(f, month), cats = f.Categories || [];
  const plan = g => cats.filter(c => c.Group === g).reduce((s, c) => s + planned(f, month, c), 0);
  const act = g => cats.filter(c => c.Group === g).reduce((s, c) => s + actual(txns, c), 0);
  const incomePlan = plan("Income"), spendPlan = plan("Bills") + plan("Living"), savePlan = plan("Savings");
  return { txns, incomePlan, incomeActual: act("Income"), spendPlan, spendActual: act("Bills") + act("Living"),
    savePlan, saveActual: act("Savings"), unassigned: incomePlan - spendPlan - savePlan };
}

PAGES.finance = {
  title: "Finances",
  files: [FIN],
  render() {
    const f = fin();
    if (!f) return `<div class="center">No finance.json in OneDrive yet. Open Finances on the PC once to set it up.</div>`;
    const m = finMonth, s = finSummary(f, m), isNow = monthKey(m) === monthKey(new Date());
    let html = `<div class="datebar"><button class="icon" data-act="fmonth" data-arg="-1" aria-label="Previous month">${icon("left")}</button>
      <b>${MONTHS[m.getMonth()]} ${m.getFullYear()}</b>${isNow ? "" : `<button class="today" data-act="fmonth" data-arg="0">This month</button>`}
      <button class="icon" data-act="fmonth" data-arg="1" aria-label="Next month">${icon("chev")}</button></div>`;
    html += `<button class="btn" data-act="addSpend">Add a spend</button>`;
    const left = s.spendPlan - s.spendActual;
    const assign = s.incomePlan <= 0 ? ["–", "Plan your income on the PC to see this", ""]
      : Math.abs(s.unassigned) < 0.5 ? [money(0), "Every rand has a job", "goodtxt"]
      : s.unassigned > 0 ? [money(s.unassigned), "Income not yet given a job", "warn"] : [money(s.unassigned), "Planned more than income", "bad"];
    html += `<div class="stats">
      <div class="stat"><span>Spent</span><b class="${left < 0 ? "bad" : ""}">${money(s.spendActual)}</b><small>${left >= 0 ? `${money(left)} left` : `${money(-left)} over`}</small></div>
      <div class="stat"><span>Income</span><b>${money(s.incomeActual)}</b><small>planned ${money(s.incomePlan)}</small></div>
      <div class="stat"><span>Left to assign</span><b class="${assign[2]}">${assign[0]}</b><small>${assign[1]}</small></div></div>`;
    html += `<div class="card" style="margin-top:8px"><div class="split"><b>Spending</b><span class="muted num">${money(s.spendActual)} of ${money(s.spendPlan)}</span></div>
      ${meter(s.spendPlan > 0 ? s.spendActual / s.spendPlan : 0, s.spendActual > s.spendPlan ? "over" : "")}</div>`;

    for (const [g, label] of GROUPS) {
      const cats = (f.Categories || []).filter(c => c.Group === g);
      if (!cats.length) continue;
      html += `<h2>${esc(label)}</h2><div class="list">`;
      for (const c of cats) {
        const p = planned(f, m, c), a = actual(s.txns, c), spend = g === "Bills" || g === "Living", over = spend && a > p + 0.005;
        const right = p > 0 ? (spend ? (over ? `<span class="bad">${money(a - p)} over</span>` : `${money(p - a)} left`) : `${Math.round(a / p * 100)}%`) : "";
        html += row({ act: "addSpend", arg: c.Id, title: esc(c.Name), sub: `<span class="num">${money(a)}${p > 0 ? ` of ${money(p)}` : ""}</span>`, right,
          html: p > 0 || a > 0 ? meter(p > 0 ? a / p : 1, over ? "over" : spend ? "" : "quiet") : "" });
      }
      html += `</div>`;
    }

    html += `<h2>Transactions<span class="aside">${s.txns.length}</span></h2><div class="list">`;
    const cats = Object.fromEntries((f.Categories || []).map(c => [c.Id, c]));
    html += s.txns.length ? s.txns.slice(0, 200).map(t => {
      const c = cats[t.CategoryId], income = c?.Group === "Income", d = parseLocal(t.Date);
      return row({ act: "txn", arg: t.Id, title: esc(t.Note || c?.Name || "Spend"), sub: `${niceDay(d)} · ${esc(c?.Name || "Removed category")}`,
        right: `<span class="${income ? "goodtxt" : ""}">${income ? "+" : "−"} ${money(t.Amount)}</span>` });
    }).join("") : empty("Nothing logged this month yet.", " Tap Add a spend, or a category.");
    return html + `</div>`;
  },
};
ACT.fmonth = n => { finMonth = +n === 0 ? new Date(new Date().getFullYear(), new Date().getMonth(), 1) : new Date(finMonth.getFullYear(), finMonth.getMonth() + +n, 1); render(); };

ACT.addSpend = catId => {
  const f = fin(); if (!f) return;
  const isNow = monthKey(finMonth) === monthKey(new Date());
  const day = isNow ? today() : finMonth;
  const firstSpend = (f.Categories || []).find(c => c.Group === "Living") || (f.Categories || [])[0];
  const pick = catId || firstSpend?.Id;
  const opts = GROUPS.map(([g, label]) => {
    const cs = (f.Categories || []).filter(c => c.Group === g);
    return cs.length ? `<optgroup label="${esc(label)}">${cs.map(c => `<option value="${esc(c.Id)}" ${c.Id === pick ? "selected" : ""}>${esc(c.Name)}</option>`).join("")}</optgroup>` : "";
  }).join("");
  sheet(catId ? (f.Categories.find(c => c.Id === catId)?.Group === "Income" ? "Add income" : "Add a spend") : "Add a spend", `
    ${field("Amount", numIn("tAmount", "", { unit: f.Currency || "R" }))}
    ${field("Category", `<select id="tCat">${opts}</select>`)}
    ${field("Date", `<input type="date" id="tDate" value="${ymd(day)}">`)}
    ${field("Note", `<input id="tNote" placeholder="e.g. Groceries at the shop" enterkeyhint="done">`)}`, { save: "Add" });
  setTimeout(() => $("#tAmount")?.focus(), 50);
  onSave(async () => {
    const amount = numVal("tAmount");
    if (!amount || amount <= 0) { $("#tAmount").focus(); return false; }
    const date = parseLocal(val("tDate")) || today();
    await update(FIN, d => {
      d.Transactions ||= [];
      d.Transactions.push({ Id: uuid(), Date: stampLike(d.Transactions.map(t => t.Date), date), CategoryId: val("tCat"), Amount: Math.round(amount * 100) / 100, Note: val("tNote").trim(), PaidFor: null });
    });
    finMonth = new Date(date.getFullYear(), date.getMonth(), 1);
    return true;
  }, "Added");
};

ACT.txn = id => {
  const f = fin(), t = (f?.Transactions || []).find(x => x.Id === id); if (!t) return;
  const c = (f.Categories || []).find(x => x.Id === t.CategoryId);
  sheet(t.Note || c?.Name || "Transaction", `<div class="list">
    ${row({ title: money(t.Amount), sub: `${niceDate(parseLocal(t.Date))} · ${esc(c?.Name || "Removed category")}` })}
    ${t.PaidFor ? row({ sub: "Logged by ticking Paid on the PC." }) : ""}</div>
    <button class="btn danger" data-act="removeTxn" data-arg="${esc(id)}">Remove</button>`);
};
ACT.removeTxn = id => {
  const t = (fin()?.Transactions || []).find(x => x.Id === id); if (!t) return;
  if (!confirm(`Remove ${money(t.Amount)}${t.Note ? ` (${t.Note})` : ""}?`)) return;
  busy(async () => {
    let removed = null, at = -1;
    await update(FIN, d => { at = (d.Transactions || []).findIndex(x => x.Id === id); if (at < 0) return false; removed = d.Transactions.splice(at, 1)[0]; });
    closeSheet(); render();
    if (removed) toast("Removed", { undo: () => update(FIN, d => { if (d.Transactions.some(x => x.Id === id)) return false; d.Transactions.splice(Math.min(at, d.Transactions.length), 0, removed); }) });
  });
};

MORE.push(["finance", "Finances", "wallet", "Budget, spending, add a spend"]);
