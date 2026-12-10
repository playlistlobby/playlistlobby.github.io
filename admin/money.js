// playlist.mag · Admin: the Finance page. Simple on top (what came in, what is left, what Stripe holds), everything else behind "Show details".
// admin.js hands in: orders (paid and unpaid, no tests), fin (settings, costs, expenses), products, state { range, dirty, advanced },
// the Stripe summary (data / err / busy), and callbacks: onPeriod(range), onRefresh(), onToggle(), onChange(structural), onSave(), saving.
import { RANGES, computeStats, kr, pct, download, dayKey, ordersCsv, renderEditors } from "./finance.js?v=3";
import { stripeParts } from "./stripe.js?v=10";

export function renderMoney(h, { orders, fin, products, state, stripe, onPeriod, onRefresh, onToggle, onChange, onSave, saving }) {
  const S = computeStats(orders, fin, state.range), c = S.cur;
  const sp = stripeParts(h, stripe);
  const kpi = (label, value, sub, cls = "") => h("div", { class: "kpi " + cls }, h("span", { class: "k" }, label), h("b", {}, value), sub || null);
  const rangeSel = h("select", { class: "sel", "aria-label": "Period", onchange: (e) => onPeriod(e.target.value) }, ...RANGES.map(([v, l]) => h("option", { value: v, selected: v === state.range }, l)));
  const bar = h("div", { class: "fin-bar top" }, h("label", { class: "tiny muted" }, "Period ", rangeSel),
    h("a", { class: "btn small ghost", href: "https://dashboard.stripe.com/", target: "_blank", rel: "noopener" }, "Open Stripe ↗"));

  const simple = [bar, ...sp.alerts,
    h("div", { class: "kpis" },
      kpi("Revenue", kr(c.gross), h("small", { class: "dl" }, `${c.orders} paid ${c.orders === 1 ? "order" : "orders"}`)),
      kpi("Profit (estimate)", kr(c.profit), h("small", { class: "dl" }, c.margin == null ? "after VAT, fees, costs, expenses" : `${c.margin.toFixed(0)}% margin`), c.profit < 0 ? "neg" : "good"),
      kpi("Awaiting payment", String(S.status.awaiting), h("small", { class: "dl" }, kr(S.status.awaitingValue) + " on hold")),
      ...sp.kpis),
    sp.status,
    h("div", { class: "card sect" }, h("h3", {}, "Where the money goes"),
      h("table", { class: "tbl waterfall" }, h("tbody", {},
        ...[["Revenue (what buyers paid" + (c.shipIn ? ", incl. " + kr(c.shipIn) + " shipping" : "") + ")", c.gross, ""], ["VAT (" + fin.settings.vat + "% included in prices)", -c.vat, "neg"], ["Stripe fees (estimate)", -c.fee, "neg"], ["Product cost", -c.cogs, "neg"], ["Shipping", -c.ship, "neg"], ["Expenses", -c.expenses, "neg"]]
          .map(([l, v, cls]) => h("tr", {}, h("td", {}, l), h("td", { class: "r " + cls }, kr(v)))),
        h("tr", { class: "sum" }, h("td", {}, "Profit"), h("td", { class: "r" + (c.profit < 0 ? " neg" : " good") }, kr(c.profit))))),
      !Object.keys(fin.costs).length ? h("p", { class: "muted tiny" }, "Tip: add what each product costs to make under “Show details”, so the profit is real.") : null),
    ...sp.main].filter(Boolean);

  const toggle = h("button", { class: "btn morebtn", type: "button", "aria-expanded": state.advanced ? "true" : "false", onclick: onToggle }, state.advanced ? "▴ Hide details" : "▾ Show details");
  const parts = [...simple, h("div", { class: "morebar" }, toggle, state.advanced ? null : h("span", { class: "muted tiny" }, "Sales breakdown, costs, expenses and Stripe's details"))];
  if (!state.advanced) return h("div", { class: "fin" }, ...parts);

  const breakdown = (title, rows, withProfit) => h("div", { class: "card sect" }, h("h3", {}, title),
    rows.length ? h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, h("th", {}, ""), h("th", { class: "r" }, "Units"), h("th", { class: "r" }, "Revenue"), withProfit ? h("th", { class: "r" }, "Profit") : null)),
      h("tbody", {}, ...rows.slice(0, 12).map((r) => h("tr", {}, h("td", {}, h("span", { class: "nm2" }, r.label), h("span", { class: "share" }, h("i", { style: `width:${pct(r.gross, c.gross) || 0}%` }))), h("td", { class: "r" }, r.units), h("td", { class: "r" }, kr(r.gross)), withProfit ? h("td", { class: "r" + (r.profit < 0 ? " neg" : "") }, kr(r.profit)) : null))))
      : h("p", { class: "muted tiny" }, "No paid orders in this period."));
  const cats = Object.entries(S.categories).sort((a, z) => z[1] - a[1]);
  const section = (title, ...kids) => h("h3", { class: "morehead" }, title);
  parts.push(
    section("Sales"),
    h("div", { class: "two" }, breakdown("By product", S.byProduct, true), breakdown("By size", S.bySize, false)),
    h("div", { class: "two" }, breakdown("By colour", S.byColor, false), breakdown("By country", S.byCountry, false)),
    cats.length ? h("div", { class: "card sect" }, h("h3", {}, "Expenses by category"), h("table", { class: "tbl" }, h("tbody", {}, ...cats.map(([k, v]) => h("tr", {}, h("td", {}, k), h("td", { class: "r" }, kr(v))))))) : null,
    h("div", { class: "row-end" }, h("button", { class: "btn small", type: "button", onclick: () => download("orders-" + dayKey(new Date()) + ".csv", ordersCsv(orders, fin)) }, "Export orders (CSV)")),
    section("Costs and expenses"),
    renderEditors(h, { fin, products, state, onChange, onSave, saving }),
    section("Stripe"),
    ...(sp.more.length ? sp.more : [h("p", { class: "muted tiny" }, "Stripe's details show here once Stripe has loaded.")]));
  return h("div", { class: "fin" }, ...parts.filter(Boolean));
}
