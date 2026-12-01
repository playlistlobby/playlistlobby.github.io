// playlist.mag admin · the Stripe tab: balance, payouts and the money split by site (all read-only; the numbers come from the Worker's /api/stripe/summary)
const RANGES = [["7d", "Last 7 days"], ["30d", "Last 30 days"], ["90d", "Last 90 days"], ["all", "Everything"]];
const num = (n) => Number(n || 0) / 100;                                                        // Stripe counts in øre
const kr = (ore, cur = "dkk") => { const v = num(ore), s = v.toLocaleString("da-DK", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }); return String(cur).toLowerCase() === "dkk" ? s + " kr" : s + " " + String(cur).toUpperCase(); };
const sum = (list, cur) => (list || []).filter((x) => x.currency === cur).reduce((t, x) => t + x.amount, 0);
const when = (sec) => { try { return new Date(sec * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }); } catch { return ""; } };
const day = (sec) => { try { return new Date(sec * 1000).toLocaleDateString([], { dateStyle: "medium" }); } catch { return ""; } };
const PAYOUT = { paid: "paid out", in_transit: "on its way", pending: "scheduled", canceled: "cancelled", failed: "failed" };

export function renderStripe(h, { data, err, busy, range, onRange, onRefresh }) {
  const bar = h("div", { class: "fin-bar" },
    h("label", { class: "tiny muted" }, "Period ", h("select", { class: "sel", "aria-label": "Period", onchange: (e) => onRange(e.target.value) }, ...RANGES.map(([v, l]) => h("option", { value: v, selected: v === range }, l)))),
    h("span", {}, h("a", { class: "btn small ghost", href: "https://dashboard.stripe.com/", target: "_blank", rel: "noopener" }, "Open Stripe ↗"), " ", h("button", { class: "btn small", type: "button", disabled: busy, onclick: onRefresh }, busy ? "Loading…" : "Refresh")));
  if (err) return h("div", { class: "fin" }, bar, h("div", { class: "card sect" }, h("h3", {}, "Stripe isn't reachable"), h("p", { class: "neg" }, err), h("p", { class: "muted tiny" }, "If it says Stripe isn't connected, the Worker has no Stripe key yet (see the setup note in the admin-worker folder).")));
  if (!data) return h("div", { class: "fin" }, bar, h("div", { class: "card empty-note muted" }, "Loading Stripe…"));
  const D = data, cur = (D.balance?.available?.[0] || D.balance?.pending?.[0] || {}).currency || "dkk", T = D.total || { count: 0, gross: 0, fees: 0, refunded: 0, net: 0 };
  const kpi = (label, value, sub, cls = "") => h("div", { class: "kpi " + cls }, h("span", { class: "k" }, label), h("b", {}, value), sub ? h("small", { class: "dl" }, sub) : null);
  const mode = D.livemode === false ? h("span", { class: "tag" }, "TEST MODE") : D.livemode ? h("span", { class: "tag ok" }, "LIVE") : null;
  const parts = [bar];
  if (mode || D.keyKind) parts.push(h("p", { class: "muted tiny" }, mode, " ", D.keyKind === "read" ? "Using the read-only Stripe key: it can look, never move money." : "Using the main Stripe key. It only ever reads here, but a read-only key is safer (see the setup note in the admin-worker folder)."));
  for (const w of D.warnings || []) parts.push(h("div", { class: "card sect" }, h("p", { class: "neg tiny" }, "Not available: " + w)));
  if (D.disputes?.open) parts.push(h("div", { class: "card sect" }, h("p", { class: "neg" }, `${D.disputes.open} open dispute${D.disputes.open === 1 ? "" : "s"}: Stripe needs an answer. `, h("a", { href: "https://dashboard.stripe.com/disputes", target: "_blank", rel: "noopener" }, "Open disputes ↗"))));
  parts.push(h("div", { class: "kpis" },
    kpi("Available balance", D.balance ? kr(sum(D.balance.available, cur), cur) : "-", "can be paid out"),
    kpi("Pending balance", D.balance ? kr(sum(D.balance.pending, cur), cur) : "-", "on its way to available"),
    kpi("Revenue", kr(T.gross, cur), `${T.count} payment${T.count === 1 ? "" : "s"} in this period`),
    kpi("Stripe fees", kr(T.fees, cur), T.gross ? ((T.fees / T.gross) * 100).toFixed(1) + "% of revenue" : ""),
    kpi("Refunded", kr(T.refunded, cur), "", T.refunded ? "neg" : ""),
    kpi("Net to you", kr(T.net, cur), "after fees and refunds", "good")));
  // when the money arrives: what is available now, and the pending money by the day it becomes available (the same list as Stripe's Balances page)
  const longDay = (iso) => { try { return new Date(iso + "T12:00:00").toLocaleDateString([], { dateStyle: "long" }); } catch { return iso; } };
  if (D.balance) {
    const days = D.incoming?.days || [], availNow = sum(D.balance.available, cur);
    parts.push(h("div", { class: "card sect" }, h("h3", {}, "When the money arrives"),
      h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, h("th", {}, "Payments type"), h("th", { class: "r" }, "Amount"))),
        h("tbody", {},
          h("tr", { class: "sum" }, h("td", {}, "Incoming"), h("td", { class: "r" }, kr(days.length ? D.incoming.total : sum(D.balance.pending, cur), cur))),
          ...days.map((d) => h("tr", {}, h("td", { class: "sub" }, longDay(d.date)), h("td", { class: "r" }, kr(d.amount, d.currency)))),
          h("tr", { class: "sum" }, h("td", {}, "Available now"), h("td", { class: "r good" }, kr(availNow, cur))))),
      h("p", { class: "muted tiny" }, "Incoming is money Stripe is still holding; each day is when it becomes available (and, with automatic payouts, goes to your bank). It covers all the money in the Stripe account, from every site." + (D.incoming && !D.incoming.complete ? " The days add up to a little less than the pending balance: a few older payments are not itemised here." : ""))));
  }
  const sites = D.sites || [];
  parts.push(h("div", { class: "card sect" }, h("h3", {}, "Money by site"),
    sites.length ? h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, h("th", {}, "Site"), h("th", { class: "r" }, "Payments"), h("th", { class: "r" }, "Revenue"), h("th", { class: "r" }, "Fees"), h("th", { class: "r" }, "Net"))),
      h("tbody", {}, ...sites.map((r) => h("tr", {}, h("td", {}, h("span", { class: "nm2" }, r.site), h("span", { class: "share" }, h("i", { style: `width:${T.gross ? Math.round((r.gross / T.gross) * 100) : 0}%` }))), h("td", { class: "r" }, String(r.count)), h("td", { class: "r" }, kr(r.gross, cur)), h("td", { class: "r" }, kr(r.fees, cur)), h("td", { class: "r" }, kr(r.net, cur)))),
        h("tr", { class: "sum" }, h("td", {}, "Total"), h("td", { class: "r" }, String(T.count)), h("td", { class: "r" }, kr(T.gross, cur)), h("td", { class: "r" }, kr(T.fees, cur)), h("td", { class: "r" }, kr(T.net, cur)))))
      : h("p", { class: "muted tiny" }, "No payments in this period."),
    h("p", { class: "muted tiny" }, "Stripe doesn't record the site, so each payment is sorted by the address its checkout sends the buyer back to: playlistmag.studio/shop = Shop, /hotel = Hotel, and other sites by their name. A checkout can also set metadata.site to name itself." + (D.tests?.count ? ` ${D.tests.count} test payment${D.tests.count === 1 ? "" : "s"} (${kr(D.tests.gross, cur)}) are not counted.` : "") + (D.hiddenSites?.length ? ` Payments from ${D.hiddenSites.join(", ")} are left out of this tab; the balance and payouts above still include all the money in the Stripe account.` : "") + (D.truncated ? " Very many payments: only the newest ones are included." : ""))));
  parts.push(h("div", { class: "card sect" }, h("h3", {}, "Payouts to your bank"),
    (D.payouts || []).length ? h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, h("th", {}, "Arrives"), h("th", {}, "Status"), h("th", { class: "r" }, "Amount"))),
      h("tbody", {}, ...D.payouts.map((p) => h("tr", {}, h("td", {}, day(p.arrival || p.created)), h("td", {}, PAYOUT[p.status] || p.status), h("td", { class: "r" }, kr(p.amount, p.currency))))))
      : h("p", { class: "muted tiny" }, "No payouts yet.")));
  parts.push(h("div", { class: "card sect" }, h("h3", {}, "Latest payments"),
    (D.recent || []).length ? h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, h("th", {}, "When"), h("th", {}, "Site"), h("th", {}, "What"), h("th", { class: "r" }, "Amount"))),
      h("tbody", {}, ...D.recent.map((p) => h("tr", {}, h("td", {}, when(p.at)), h("td", {}, p.site, p.test ? [" ", h("span", { class: "tag test" }, "TEST")] : null), h("td", {}, p.items || "-", h("span", { class: "muted tiny" }, p.name ? " · " + p.name : "")), h("td", { class: "r" }, kr(p.amount, p.currency))))))
      : h("p", { class: "muted tiny" }, "No payments yet.")));
  return h("div", { class: "fin" }, ...parts);
}
