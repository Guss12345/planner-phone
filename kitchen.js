"use strict";
// Recipes and the shopping list, both inside food.json (FoodData.Recipes and FoodData.Shopping).
// Recipe: { Id, Name, Category, Serves, PrepMinutes, CookMinutes, Ingredients (one per line), Method, Notes, Source, Rating, Files, PerServing, Added }
// ShoppingItem: { Id, Text, Done, DoneAt, Recipe, Added }

const RECIPE_CATS = ["Breakfast", "Main", "Side", "Dessert", "Baking", "Sauce", "Other"];
let recipeQuery = "", recipeCat = null;
const recipes = () => food()?.Recipes || [];
const stars = n => n > 0 ? `<span class="stars" aria-label="${n} of 5 stars">${"★".repeat(n)}<span class="muted">${"★".repeat(Math.max(0, 5 - n))}</span></span>` : "";
const recipeTime = r => { const t = (r.PrepMinutes || 0) + (r.CookMinutes || 0); return t ? durText(t * MIN) : ""; };

// ---------- recipes ----------
function recipeListHtml() {
  const q = recipeQuery.trim().toLowerCase();
  const list = recipes().filter(r => (!recipeCat || r.Category === recipeCat) && (!q || r.Name.toLowerCase().includes(q) || String(r.Ingredients || "").toLowerCase().includes(q)))
    .sort((a, b) => (b.Rating || 0) - (a.Rating || 0) || a.Name.localeCompare(b.Name));
  return list.length ? list.map(r => row({ act: "go", arg: `recipe:${r.Id}`, title: esc(r.Name),
    sub: [r.Category, r.Serves ? `serves ${r.Serves}` : "", recipeTime(r)].filter(Boolean).join(" · "), right: stars(r.Rating), chev: true })).join("")
    : empty(recipes().length ? "No recipe matches." : "No recipes yet.", recipes().length ? "" : " Recipes are added on the PC.");
}
function renderRecipes() {
  const used = RECIPE_CATS.filter(c => recipes().some(r => r.Category === c));
  return `<div class="field" style="margin-top:4px"><input id="rSearch" type="search" placeholder="Search recipes or ingredients" value="${esc(recipeQuery)}" autocomplete="off" enterkeyhint="search"></div>
    ${used.length > 1 ? `<div class="chips" style="margin-bottom:10px"><button class="chip ${recipeCat ? "" : "on"}" data-act="recipeCat" data-arg="">All</button>${used.map(c =>
      `<button class="chip ${recipeCat === c ? "on" : ""}" data-act="recipeCat" data-arg="${c}">${c}</button>`).join("")}</div>` : ""}
    <div class="list" id="rList">${recipeListHtml()}</div>`;
}
/** Search as you type without redrawing the box (keeps the keyboard up). */
function wireRecipeSearch() {
  const box = $("#rSearch"); if (!box) return;
  box.oninput = () => { recipeQuery = box.value; $("#rList").innerHTML = recipeListHtml(); };
}
ACT.recipeCat = c => { recipeCat = c || null; render(); };

PAGES.recipes = { title: "Recipes", render: () => food() ? renderRecipes() : `<div class="center">No food.json in OneDrive yet.</div>`, after: wireRecipeSearch };
const foodAfter = PAGES.food.after;
PAGES.food.after = arg => { foodAfter?.(arg); if (foodSeg === "recipes") wireRecipeSearch(); if (foodSeg === "shopping") wireShopping(); };

PAGES.recipe = {
  title: id => recipes().find(r => r.Id === id)?.Name || "Recipe",
  render(id) {
    const r = recipes().find(x => x.Id === id);
    if (!r) return empty("This recipe isn't there any more.");
    const lines = String(r.Ingredients || "").split("\n").map(x => x.trim()).filter(Boolean);
    let html = `<p class="lede">${[r.Category, r.Serves ? `serves ${r.Serves}` : "", r.PrepMinutes ? `prep ${durText(r.PrepMinutes * MIN)}` : "", r.CookMinutes ? `cook ${durText(r.CookMinutes * MIN)}` : ""].filter(Boolean).join(" · ")} ${stars(r.Rating)}</p>`;
    html += `<h2>Ingredients<span class="aside">${lines.length}</span></h2><div class="list">${lines.length ? lines.map(l => row({ title: esc(l) })).join("") : empty("No ingredients written down.")}</div>`;
    if (lines.length) html += `<button class="btn secondary" data-act="toShopping" data-arg="${esc(r.Id)}">Add ingredients to the shopping list…</button>`;
    if (r.Method) html += `<h2>Method</h2><div class="card prose">${esc(r.Method)}</div>`;
    if (r.Notes) html += `<h2>Notes</h2><div class="card prose">${esc(r.Notes)}</div>`;
    const ps = r.PerServing;
    if (ps && ps.Calories) html += `<h2>Per serving</h2><div class="card"><div class="macros num"><span>${num(ps.Calories)} kcal</span><span>Protein ${round1(ps.Protein)} g</span><span>Carbs ${round1(ps.Carbs)} g</span><span>Fat ${round1(ps.Fat)} g</span></div></div>`;
    if (r.Source) html += `<p class="lede" style="margin-top:14px">From ${esc(r.Source)}</p>`;
    if (r.Files?.length) html += `<p class="lede">${plural(r.Files.length, "photo or file")} on the PC.</p>`;
    return html;
  },
};
ACT.toShopping = id => {
  const r = recipes().find(x => x.Id === id); if (!r) return;
  const lines = String(r.Ingredients || "").split("\n").map(x => x.trim()).filter(Boolean);
  const have = new Set((food()?.Shopping || []).filter(s => !s.Done).map(s => s.Text.toLowerCase()));
  sheet("Add to the shopping list", `<p class="lede" style="margin:0 16px 10px">Untick what you already have.</p>
    ${lines.map((l, i) => `<label class="check"><input type="checkbox" data-line="${i}" ${have.has(l.toLowerCase()) ? "" : "checked"}> ${esc(l)}${have.has(l.toLowerCase()) ? ` <span class="muted">(on the list)</span>` : ""}</label>`).join("")}`, { save: "Add to list" });
  onSave(async () => {
    const pick = [...document.querySelectorAll("#sheetBody [data-line]")].filter(c => c.checked).map(c => lines[+c.dataset.line]);
    if (!pick.length) return false;
    await update("food.json", d => {
      d.Shopping ||= [];
      const sample = d.Shopping.map(s => s.Added), now = new Date();
      for (const text of pick) d.Shopping.push({ Id: uuid(), Text: text, Done: false, DoneAt: null, Recipe: r.Name, Added: stampLike(sample, now, "offset") });
    });
    toast(`${plural(pick.length, "item")} added to the shopping list`);
    return true;
  });
};

// ---------- shopping list ----------
function renderShopping() {
  const items = food()?.Shopping || [];
  const todo = items.filter(i => !i.Done), done = items.filter(i => i.Done);
  let html = `<div class="inline" style="margin-top:4px"><input id="shopText" placeholder="Add an item" enterkeyhint="done" autocomplete="off" aria-label="New item">
    <button class="btn" data-act="addShop" aria-label="Add">${icon("plus")}</button></div>`;
  const shopRow = i => row({ act: "tickShop", arg: i.Id, lead: tickBox(i.Done), title: esc(i.Text), sub: i.Recipe ? `for ${esc(i.Recipe)}` : "", cls: i.Done ? "done" : "" });
  html += `<h2>To buy<span class="aside">${todo.length}</span></h2><div class="list">${todo.length ? todo.map(shopRow).join("") : empty("Nothing to buy.", " Add items above or from a recipe.")}</div>`;
  if (done.length) html += `<h2>In the basket<span class="aside">${done.length}</span></h2><div class="list">${done.map(shopRow).join("")}</div>
    <button class="btn danger" data-act="clearShop">Clear ${plural(done.length, "ticked item")}</button>`;
  return html;
}
function wireShopping() {
  const box = $("#shopText"); if (!box) return;
  box.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); ACT.addShop(); } };
}
PAGES.shopping = { title: "Shopping list", render: () => food() ? renderShopping() : `<div class="center">No food.json in OneDrive yet.</div>`, after: wireShopping };

ACT.addShop = () => {
  const text = val("shopText").trim();
  if (!text) { $("#shopText")?.focus(); return; }
  busy(async () => {
    await update("food.json", d => {
      d.Shopping ||= [];
      d.Shopping.push({ Id: uuid(), Text: text, Done: false, DoneAt: null, Recipe: null, Added: stampLike(d.Shopping.map(s => s.Added), new Date(), "offset") });
    });
    render();
    $("#shopText")?.focus();
  });
};
ACT.tickShop = id => busy(async () => {
  await update("food.json", d => {
    const i = (d.Shopping || []).find(x => x.Id === id); if (!i) return false;
    i.Done = !i.Done;
    i.DoneAt = i.Done ? stampLike(d.Shopping.map(s => s.DoneAt || s.Added), new Date(), "offset") : null;
  });
  render();
});
ACT.clearShop = () => {
  const n = (food()?.Shopping || []).filter(i => i.Done).length;
  if (!n || !confirm(`Clear ${plural(n, "ticked item")} from the list?`)) return;
  busy(async () => {
    let removed = [];
    await update("food.json", d => { removed = (d.Shopping || []).filter(i => i.Done); if (!removed.length) return false; d.Shopping = d.Shopping.filter(i => !i.Done); });
    render();
    toast(`Cleared ${plural(removed.length, "item")}`, { undo: () => update("food.json", d => { const ids = new Set(d.Shopping.map(i => i.Id)); d.Shopping.push(...removed.filter(i => !ids.has(i.Id))); }) });
  });
};

MORE.push(["recipes", "Recipes", "recipe", "Your recipes, ingredients, method"]);
MORE.push(["shopping", "Shopping list", "cart", "Tick, add and clear items"]);
