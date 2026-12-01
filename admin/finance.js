// playlist.mag · Admin: orders overview, finances and budget.
//   - computeStats(): all the numbers (pure, so it can be tested without a page)
//   - renderOverview() / renderFinances(): the two screens under Orders (the list of orders itself stays in admin.js)
// What counts: only PAID orders are revenue. VAT is taken out of the price (prices include it), Stripe's fee is estimated from the
// settings, product cost and shipping come from the Finances screen. "Spend" = manual expenses + product cost + shipping + fees.

export const RANGES = [["7d", "Last 7 days"], ["30d", "Last 30 days"], ["90d", "Last 90 days"], ["month", "This month"], ["year", "This year"], ["all", "All time"]];
export const CATS = ["Production", "Shipping", "Marketing", "Fees", "Equipment", "Software", "Other"];
export const DEFAULT_FIN = () => ({ settings: { vat: 25, feePct: 1.5, feeFixed: 1.8, shipping: 0 }, costs: {}, expenses: [], budget: { revenue: 0, spend: 0 } });

const DAY = 86400000;
const pad = (n) => String(n).padStart(2, "0");
export const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
export const money = (n, dec = 0) => Number(n || 0).toLocaleString("da-DK", { minimumFractionDigits: dec, maximumFractionDigits: dec });
export const kr = (n, dec = 0) => money(n, dec) + " DKK";
const pct = (a, b) => (b > 0 ? (a / b) * 100 : null);

/* the window [from, to) of a range, and the window of the same length right before it (to compare with) */
export function windowOf(range, now = new Date()) {
  const today = startOfDay(now), to = new Date(today.getTime() + DAY);
  let from;
  if (range === "7d") from = new Date(to.getTime() - 7 * DAY);
  else if (range === "30d") from = new Date(to.getTime() - 30 * DAY);
  else if (range === "90d") from = new Date(to.getTime() - 90 * DAY);
  else if (range === "month") from = new Date(now.getFullYear(), now.getMonth(), 1);
  else if (range === "year") from = new Date(now.getFullYear(), 0, 1);
  else from = null;
  const prev = from ? { from: new Date(from.getTime() - (to - from)), to: from } : null;
  return { from, to, prev };
}

/* the items of an order: a cart order lists them, an older order is one item */
export const itemsOf = (o) => (Array.isArray(o.items) && o.items.length ? o.items : [{ productId: o.productId, product: o.product, size: o.size, color: o.color, qty: 1, price: o.price }]);

/* the money of one paid order, in DKK */
export function orderMoney(o, fin) {
  const s = fin.settings, gross = num(o.amount != null ? o.amount / 100 : o.total ?? o.price);
  const vat = gross - gross / (1 + s.vat / 100);
  const fee = o.intent ? gross * (s.feePct / 100) + s.feeFixed : 0;             // only card payments through Stripe have a fee
  const cogs = itemsOf(o).reduce((t, i) => t + num(fin.costs[i.productId]) * (num(i.qty) || 1), 0);
  const ship = num(s.shipping);                                                 // what the parcel costs you; the fee the buyer paid is part of the revenue
  return { gross, vat, fee, cogs, ship, shipIn: num(o.shipping), profit: gross - vat - fee - cogs - ship };
}

const inWin = (iso, w) => { const t = new Date(iso).getTime(); return Number.isFinite(t) && (!w.from || t >= w.from.getTime()) && t < w.to.getTime(); };

function totals(orders, fin, w, expenses) {
  const paid = orders.filter((o) => o.paid && inWin(o.paidAt || o.at, w));
  const t = { orders: paid.length, gross: 0, vat: 0, fee: 0, cogs: 0, ship: 0, shipIn: 0, expenses: 0 };
  for (const o of paid) { const m = orderMoney(o, fin); t.gross += m.gross; t.vat += m.vat; t.fee += m.fee; t.cogs += m.cogs; t.ship += m.ship; t.shipIn += m.shipIn; }
  t.expenses = expenses.filter((e) => inWin(e.date + "T12:00:00", w)).reduce((a, e) => a + num(e.amount), 0);
  t.net = t.gross - t.vat;
  t.spend = t.expenses + t.cogs + t.ship + t.fee;
  t.profit = t.net - t.spend;
  t.aov = t.orders ? t.gross / t.orders : 0;
  t.margin = pct(t.profit, t.net);
  return t;
}

export function computeStats(orders, fin, range, now = new Date()) {
  const w = windowOf(range, now);
  const cur = totals(orders, fin, w, fin.expenses);
  const prev = w.prev ? totals(orders, fin, w.prev, fin.expenses) : null;

  // orders made in the window, by what became of them
  const made = orders.filter((o) => inWin(o.at, w));
  const count = (f) => made.filter(f).length;
  const status = {
    paid: count((o) => o.paid), awaiting: count((o) => !o.paid && o.status === "pending"),
    lost: count((o) => !o.paid && (o.status === "expired" || o.status === "cancelled")), requests: count((o) => !o.paid && o.status === "request"),
  };
  status.awaitingValue = made.filter((o) => !o.paid && o.status === "pending").reduce((a, o) => a + num(o.price), 0);
  status.conversion = pct(status.paid, status.paid + status.awaiting + status.lost);

  // revenue over time: days (weeks when the window is long)
  const paid = orders.filter((o) => o.paid && inWin(o.paidAt || o.at, w));
  let first = w.from;
  if (!first) { const ts = paid.map((o) => new Date(o.paidAt || o.at).getTime()).filter(Number.isFinite); first = ts.length ? startOfDay(new Date(Math.min(...ts))) : startOfDay(now); }
  const days = Math.max(1, Math.round((w.to - first) / DAY)), weekly = days > 70;
  const step = weekly ? 7 * DAY : DAY, n = Math.ceil((w.to - first) / step);
  const series = Array.from({ length: n }, (_, i) => { const d = new Date(first.getTime() + i * step); return { from: d, label: dayKey(d), value: 0, count: 0 }; });
  for (const o of paid) {
    const i = Math.min(n - 1, Math.max(0, Math.floor((new Date(o.paidAt || o.at) - first) / step)));
    series[i].value += orderMoney(o, fin).gross; series[i].count++;
  }

  // breakdowns
  const group = (keyOf, labelOf) => {                                     // every item of an order counts (a cart can hold several)
    const m = new Map();
    for (const o of paid) {
      const mm = orderMoney(o, fin), its = itemsOf(o), sub = its.reduce((t, i) => t + num(i.price) * (num(i.qty) || 1), 0);
      for (const i of its) {
        const q = num(i.qty) || 1, line = o.items ? num(i.price) * q : mm.gross, w = sub > 0 ? (num(i.price) * q) / sub : 1 / its.length;
        const k = keyOf(o, i), g = m.get(k) || { key: k, label: labelOf(o, i), units: 0, gross: 0, profit: 0 };
        g.units += q; g.gross += line; g.profit += mm.profit * w; m.set(k, g);
      }
    }
    return [...m.values()].sort((a, b) => b.gross - a.gross || b.units - a.units);
  };
  const byProduct = group((o, i) => i.productId || i.product, (o, i) => i.product || "?");
  const bySize = group((o, i) => i.size || "-", (o, i) => i.size || "no size");
  const byColor = group((o, i) => i.color || "-", (o, i) => i.color || "no colour");
  const byCountry = group((o) => (o.country || "?").trim().toLowerCase(), (o) => (o.country || "?").trim());
  const byWeekday = Array.from({ length: 7 }, (_, i) => ({ label: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][i], value: 0, count: 0 }));
  for (const o of paid) { const d = (new Date(o.paidAt || o.at).getDay() + 6) % 7; byWeekday[d].value += orderMoney(o, fin).gross; byWeekday[d].count++; }

  // this month against the budget (always the calendar month, whatever range is shown)
  const mw = windowOf("month", now), mt = totals(orders, fin, mw, fin.expenses);
  const dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate(), dayNo = now.getDate();
  const budget = { revenue: mt.gross, spend: mt.spend, goalRevenue: fin.budget.revenue, goalSpend: fin.budget.spend, forecast: dayNo ? (mt.gross / dayNo) * dim : 0, dayNo, dim };

  const categories = {};
  for (const e of fin.expenses) if (inWin(e.date + "T12:00:00", w)) categories[e.category] = (categories[e.category] || 0) + num(e.amount);
  return { w, cur, prev, status, series, weekly, byProduct, bySize, byColor, byCountry, byWeekday, budget, categories, paidOrders: paid };
}

/* ---------- csv ---------- */
const csvCell = (v) => { v = String(v ?? ""); return /[",\n;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
export const toCsv = (rows) => "﻿" + rows.map((r) => r.map(csvCell).join(";")).join("\r\n");
export function ordersCsv(orders, fin) {
  const head = ["Order no", "Date", "Status", "Paid", "Paid at", "Name", "Email", "Phone", "Street", "Zip", "City", "Country", "Items", "Shipping (buyer paid)", "Order total", "Paid amount (DKK)", "VAT", "Stripe fee (est.)", "Product cost", "Profit (est.)"];
  const rows = orders.map((o) => { const m = o.paid ? orderMoney(o, fin) : null; return [o.no != null ? o.no : "", o.at, o.status || "", o.paid ? "yes" : "no", o.paidAt || "", o.name, o.email, o.phone, o.street, o.zip, o.city, o.country, itemsOf(o).map((i) => `${i.qty || 1}x ${i.product}${i.color ? " " + i.color : ""}${i.size ? " " + i.size : ""}`).join(" + "), o.shipping ?? "", o.total ?? o.price, m ? m.gross.toFixed(2) : "", m ? m.vat.toFixed(2) : "", m ? m.fee.toFixed(2) : "", m ? m.cogs.toFixed(2) : "", m ? m.profit.toFixed(2) : ""]; });
  return toCsv([head, ...rows]);
}
export const expensesCsv = (fin) => toCsv([["Date", "Name", "Category", "Amount (DKK)"], ...fin.expenses.map((e) => [e.date, e.name, e.category, e.amount])]);
export function download(name, text, type = "text/csv;charset=utf-8") {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

/* ---------- small drawing helpers ---------- */
const NS = "http://www.w3.org/2000/svg";
function barChart(h, series, { fmtVal = (v) => kr(v), height = 170 } = {}) {
  const W = 640, H = height, padL = 6, padB = 22, padT = 10, n = series.length;
  const max = Math.max(1, ...series.map((s) => s.value)), bw = (W - padL * 2) / n;
  const svg = document.createElementNS(NS, "svg"); svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("class", "chart"); svg.setAttribute("role", "img");
  const add = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text != null) e.textContent = text; svg.append(e); return e; };
  for (const f of [0.5, 1]) add("line", { x1: padL, x2: W - padL, y1: padT + (H - padT - padB) * (1 - f), y2: padT + (H - padT - padB) * (1 - f), class: "grid" });
  series.forEach((s, i) => {
    const bh = Math.max(s.value > 0 ? 2 : 0, (s.value / max) * (H - padT - padB)), x = padL + i * bw;
    const r = add("rect", { x: x + Math.min(2, bw * 0.12), y: H - padB - bh, width: Math.max(1, bw - Math.min(4, bw * 0.24)), height: bh, rx: 2, class: "bar" + (s.value ? "" : " zero") });
    const t = document.createElementNS(NS, "title"); t.textContent = `${s.label}: ${fmtVal(s.value)}${s.count != null ? " · " + s.count + (s.count === 1 ? " order" : " orders") : ""}`; r.append(t);
  });
  const lab = (i, anchor) => add("text", { x: padL + i * bw + (anchor === "end" ? bw : 0), y: H - 6, "text-anchor": anchor, class: "ax" }, series[i].label.slice(5));
  if (n > 1) { lab(0, "start"); lab(n - 1, "end"); } else lab(0, "start");
  add("text", { x: W - padL, y: padT - 1, "text-anchor": "end", class: "ax" }, "max " + fmtVal(max));
  return svg;
}
const meter = (h, value, goal, { invert = false } = {}) => {
  const p = goal > 0 ? Math.min(100, (value / goal) * 100) : 0, over = goal > 0 && value > goal;
  return h("div", { class: "meter" + (invert && over ? " bad" : "") }, h("i", { style: `width:${p}%` }));
};
const delta = (h, a, b) => {
  if (b == null) return null; if (b === 0) return a > 0 ? h("small", { class: "dl up" }, "new") : null;
  const d = ((a - b) / Math.abs(b)) * 100; return h("small", { class: "dl " + (d >= 0 ? "up" : "down") }, (d >= 0 ? "▲ " : "▼ ") + Math.abs(d).toFixed(0) + "% vs before");
};

/* ---------- the overview screen ---------- */
export function renderOverview(h, { orders, fin, state, rerender }) {
  const S = computeStats(orders, fin, state.range), c = S.cur, p = S.prev;
  const kpi = (label, value, sub, cls = "") => h("div", { class: "kpi " + cls }, h("span", { class: "k" }, label), h("b", {}, value), sub || null);
  const rangeSel = h("select", { class: "sel", "aria-label": "Period", onchange: (e) => { state.range = e.target.value; rerender(); } }, ...RANGES.map(([v, l]) => h("option", { value: v, selected: v === state.range }, l)));
  const breakdown = (title, rows, withProfit) => h("div", { class: "card sect" }, h("h3", {}, title),
    rows.length ? h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, h("th", {}, ""), h("th", { class: "r" }, "Units"), h("th", { class: "r" }, "Revenue"), withProfit ? h("th", { class: "r" }, "Profit") : null)),
      h("tbody", {}, ...rows.slice(0, 12).map((r) => h("tr", {}, h("td", {}, h("span", { class: "nm2" }, r.label), h("span", { class: "share" }, h("i", { style: `width:${pct(r.gross, c.gross) || 0}%` }))), h("td", { class: "r" }, r.units), h("td", { class: "r" }, kr(r.gross)), withProfit ? h("td", { class: "r" + (r.profit < 0 ? " neg" : "") }, kr(r.profit)) : null))))
      : h("p", { class: "muted tiny" }, "No paid orders in this period."));
  const b = S.budget, goalR = b.goalRevenue, goalS = b.goalSpend;
  const budgetCard = h("div", { class: "card sect" }, h("h3", {}, "This month against the budget"),
    h("div", { class: "bud" }, h("div", { class: "row" }, h("span", {}, "Revenue"), h("b", {}, kr(b.revenue) + (goalR ? " of " + kr(goalR) : ""))), goalR ? meter(h, b.revenue, goalR) : h("p", { class: "muted tiny" }, "Set a monthly revenue goal under Finances."),
      goalR ? h("p", { class: "muted tiny" }, `${pct(b.revenue, goalR).toFixed(0)}% of the goal on day ${b.dayNo} of ${b.dim}. At this pace the month ends at about ${kr(b.forecast)}${b.forecast >= goalR ? " (on track)" : " (behind)"}.`) : null),
    h("div", { class: "bud" }, h("div", { class: "row" }, h("span", {}, "Spend (expenses, product cost, shipping, fees)"), h("b", {}, kr(b.spend) + (goalS ? " of " + kr(goalS) : ""))), goalS ? meter(h, b.spend, goalS, { invert: true }) : h("p", { class: "muted tiny" }, "Set a monthly spending limit under Finances."),
      goalS && b.spend > goalS ? h("p", { class: "neg tiny" }, `Over the limit by ${kr(b.spend - goalS)}.`) : null));
  const cats = Object.entries(S.categories).sort((a, z) => z[1] - a[1]);
  return h("div", { class: "fin" },
    h("div", { class: "fin-bar" }, h("label", { class: "tiny muted" }, "Period ", rangeSel), h("button", { class: "btn small", type: "button", onclick: () => download("orders-" + dayKey(new Date()) + ".csv", ordersCsv(orders, fin)) }, "Export orders (CSV)")),
    h("div", { class: "kpis" },
      kpi("Revenue", kr(c.gross), delta(h, c.gross, p && p.gross)),
      kpi("Paid orders", String(c.orders), delta(h, c.orders, p && p.orders)),
      kpi("Average order", kr(c.aov), delta(h, c.aov, p && p.aov)),
      kpi("Profit (estimate)", kr(c.profit), h("small", { class: "dl" }, c.margin == null ? "after VAT, fees, costs, expenses" : `${c.margin.toFixed(0)}% margin`), c.profit < 0 ? "neg" : "good"),
      kpi("Awaiting payment", String(S.status.awaiting), h("small", { class: "dl" }, kr(S.status.awaitingValue) + " on hold")),
      kpi("Checkout conversion", S.status.conversion == null ? "-" : S.status.conversion.toFixed(0) + "%", h("small", { class: "dl" }, `${S.status.paid} paid · ${S.status.lost} not completed`))),
    h("div", { class: "card sect" }, h("h3", {}, S.weekly ? "Revenue per week" : "Revenue per day"), c.orders ? barChart(h, S.series) : h("p", { class: "muted tiny" }, "No paid orders in this period yet."),
      h("p", { class: "muted tiny" }, "Only paid orders count. Hover a bar for the exact amount.")),
    h("div", { class: "card sect" }, h("h3", {}, "Where the money goes"),
      h("table", { class: "tbl waterfall" }, h("tbody", {},
        ...[["Revenue (what buyers paid" + (c.shipIn ? ", incl. " + kr(c.shipIn) + " shipping" : "") + ")", c.gross, ""], ["VAT (" + fin.settings.vat + "% included in prices)", -c.vat, "neg"], ["Stripe fees (estimate)", -c.fee, "neg"], ["Product cost", -c.cogs, "neg"], ["Shipping", -c.ship, "neg"], ["Expenses", -c.expenses, "neg"]]
          .map(([l, v, cls]) => h("tr", {}, h("td", {}, l), h("td", { class: "r " + cls }, kr(v)))),
        h("tr", { class: "sum" }, h("td", {}, "Profit"), h("td", { class: "r" + (c.profit < 0 ? " neg" : " good") }, kr(c.profit))))),
      !Object.keys(fin.costs).length ? h("p", { class: "muted tiny" }, "Tip: add what each product costs to make under Finances, so the profit is real.") : null),
    budgetCard,
    h("div", { class: "two" },
      breakdown("By product", S.byProduct, true), breakdown("By size", S.bySize, false)),
    h("div", { class: "two" },
      breakdown("By colour", S.byColor, false), breakdown("By country", S.byCountry, false)),
    h("div", { class: "card sect" }, h("h3", {}, "Orders by weekday"), c.orders ? barChart(h, S.byWeekday, { height: 130 }) : h("p", { class: "muted tiny" }, "No paid orders in this period.")),
    cats.length ? h("div", { class: "card sect" }, h("h3", {}, "Expenses by category"), h("table", { class: "tbl" }, h("tbody", {}, ...cats.map(([k, v]) => h("tr", {}, h("td", {}, k), h("td", { class: "r" }, kr(v))))))) : null);
}

/* ---------- the finances screen: settings, product costs, expenses, budget ---------- */
export function renderFinances(h, { fin, products, state, onChange, onSave, saving }) {
  const numIn = (get, set, { min = 0, step = "any", ph = "0", suffix } = {}) => h("span", { class: "numin" }, h("input", { type: "number", inputMode: "decimal", min, step, placeholder: ph, value: get() === 0 ? "" : get(), oninput: (e) => { set(Math.max(min, Number(e.target.value) || 0)); onChange(); } }), suffix ? h("em", {}, suffix) : null);
  const s = fin.settings;
  const settings = h("div", { class: "card sect" }, h("h3", {}, "Settings"),
    h("p", { class: "muted tiny" }, "Used to estimate profit. Prices already include VAT. Stripe's fee for European cards is about 1.5% + 1.80 DKK; check your own rate in Stripe."),
    h("div", { class: "frm" },
      h("label", {}, "VAT included in prices", numIn(() => s.vat, (v) => (s.vat = v), { suffix: "%" })),
      h("label", {}, "Stripe fee, percent", numIn(() => s.feePct, (v) => (s.feePct = v), { suffix: "%" })),
      h("label", {}, "Stripe fee, fixed per payment", numIn(() => s.feeFixed, (v) => (s.feeFixed = v), { suffix: "DKK" })),
      h("label", {}, "Shipping cost per order (what you pay)", numIn(() => s.shipping, (v) => (s.shipping = v), { suffix: "DKK" }))));
  const costRows = products.length ? products.map((p) => {
    const cost = fin.costs[p.id] || 0, net = p.price / (1 + s.vat / 100), fee = s.feePct / 100 * p.price + s.feeFixed, unit = net - fee - cost - s.shipping;
    return h("tr", {}, h("td", {}, p.name || p.id), h("td", { class: "r" }, kr(p.price)),
      h("td", { class: "r" }, numIn(() => fin.costs[p.id] || 0, (v) => { if (v) fin.costs[p.id] = v; else delete fin.costs[p.id]; }, { suffix: "DKK" })),
      h("td", { class: "r" + (unit < 0 ? " neg" : "") }, kr(unit, 0)), h("td", { class: "r" }, net > 0 ? (unit / net * 100).toFixed(0) + "%" : "-"));
  }) : [h("tr", {}, h("td", { colspan: 5, class: "muted tiny" }, "No products yet."))];
  const costs = h("div", { class: "card sect" }, h("h3", {}, "What each product costs you"),
    h("p", { class: "muted tiny" }, "The cost of making one (print, blank, packaging). Profit per unit = price − VAT − Stripe fee − this cost − shipping."),
    h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, h("th", {}, "Product"), h("th", { class: "r" }, "Price"), h("th", { class: "r" }, "Cost per piece"), h("th", { class: "r" }, "Profit per piece"), h("th", { class: "r" }, "Margin"))), h("tbody", {}, ...costRows)));
  const bud = fin.budget;
  const budget = h("div", { class: "card sect" }, h("h3", {}, "Monthly budget"),
    h("p", { class: "muted tiny" }, "A goal for revenue and a limit for spending. The Overview shows how the current month is going."),
    h("div", { class: "frm" },
      h("label", {}, "Revenue goal per month", numIn(() => bud.revenue, (v) => (bud.revenue = v), { suffix: "DKK" })),
      h("label", {}, "Spending limit per month", numIn(() => bud.spend, (v) => (bud.spend = v), { suffix: "DKK" }))));
  // expenses
  const today = dayKey(new Date());
  const nd = h("input", { type: "date", value: today, "aria-label": "Date" }), nn = h("input", { type: "text", placeholder: "What was it for (ads, samples, packaging…)", maxLength: 80, "aria-label": "Name" });
  const nc = h("select", { "aria-label": "Category" }, ...CATS.map((c) => h("option", { value: c }, c))), na = h("input", { type: "number", min: 0, step: "any", placeholder: "Amount (DKK)", inputMode: "decimal", "aria-label": "Amount" });
  const addExpense = () => {
    const amount = Number(na.value); if (!(amount > 0)) { na.focus(); return; }
    fin.expenses.unshift({ id: Math.random().toString(36).slice(2, 10), date: nd.value || today, name: nn.value.trim() || nc.value, category: nc.value, amount }); onChange(true);
  };
  const sorted = [...fin.expenses].sort((a, z) => z.date.localeCompare(a.date));
  const total = fin.expenses.reduce((a, e) => a + (Number(e.amount) || 0), 0);
  const expenses = h("div", { class: "card sect" }, h("h3", {}, "Expenses"),
    h("p", { class: "muted tiny" }, "Everything you spend that is not the product itself: ads, samples, photo shoots, tools. These count against the budget and the profit."),
    h("div", { class: "addexp" }, nd, nn, nc, na, h("button", { class: "btn small", type: "button", onclick: addExpense }, "+ Add")),
    sorted.length ? h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, h("th", {}, "Date"), h("th", {}, "What"), h("th", {}, "Category"), h("th", { class: "r" }, "Amount"), h("th", {}, ""))),
      h("tbody", {}, ...sorted.slice(0, 200).map((e) => h("tr", {}, h("td", {}, e.date), h("td", {}, e.name), h("td", {}, e.category), h("td", { class: "r" }, kr(e.amount, 2)),
        h("td", { class: "r" }, h("button", { class: "btn small ghost danger", type: "button", title: "Remove", onclick: () => { fin.expenses.splice(fin.expenses.indexOf(e), 1); onChange(true); } }, "✕")))))) : h("p", { class: "muted tiny" }, "No expenses yet."),
    h("div", { class: "row-end" }, h("span", { class: "muted tiny" }, `${fin.expenses.length} ${fin.expenses.length === 1 ? "expense" : "expenses"} · ${kr(total, 2)} in total`), h("button", { class: "btn small", type: "button", onclick: () => download("expenses-" + today + ".csv", expensesCsv(fin)) }, "Export expenses (CSV)")));
  return h("div", { class: "fin" },
    h("div", { class: "fin-bar" }, h("span", { class: "muted tiny" }, state.dirty ? "Unsaved changes" : "Saved"), h("button", { class: "btn" + (state.dirty ? " primary" : ""), type: "button", disabled: saving || !state.dirty, onclick: onSave }, saving ? "Saving…" : "Save finances")),
    settings, costs, budget, expenses);
}
