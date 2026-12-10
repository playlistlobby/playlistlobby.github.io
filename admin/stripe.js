// playlist.mag admin · Stripe numbers for the Finance page: balance, payouts and the money split by site (all read-only; the numbers come from the Worker's /api/stripe/summary)
// stripeParts() gives the pieces the Finance page needs:
//   status  one line when Stripe isn't reachable / still loading (or null)
//   alerts  things that need attention (open disputes)
//   kpis    the two numbers that matter: available now, on its way
//   main    when the money arrives + payouts to the bank (always shown)
//   more    everything else (fees, instant payout, latest payments), shown under "Show details"
export const STRIPE_RANGE_OF = { "7d": "7d", "30d": "30d", "90d": "90d", month: "30d", year: "all", all: "all" };      // the Finance page's period -> what the Worker can summarise
const num = (n) => Number(n || 0) / 100;                                                        // Stripe counts in øre
const kr = (ore, cur = "dkk") => { const v = num(ore), s = v.toLocaleString("da-DK", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }); return String(cur).toLowerCase() === "dkk" ? s + " kr" : s + " " + String(cur).toUpperCase(); };
const sum = (list, cur) => (list || []).filter((x) => x.currency === cur).reduce((t, x) => t + x.amount, 0);
const when = (sec) => { try { return new Date(sec * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }); } catch { return ""; } };
const day = (sec) => { try { return new Date(sec * 1000).toLocaleDateString([], { dateStyle: "medium" }); } catch { return ""; } };
const PAYOUT = { paid: "paid out", in_transit: "on its way", pending: "scheduled", canceled: "cancelled", failed: "failed" };

export function stripeParts(h, { data, err, busy }) {
  if (err) return { status: h("div", { class: "card sect" }, h("h3", {}, "Stripe isn't reachable"), h("p", { class: "neg" }, err), h("p", { class: "muted tiny" }, "If it says Stripe isn't connected, the Worker has no Stripe key yet (see the setup note in the admin-worker folder).")), alerts: [], kpis: [], main: [], more: [] };
  if (!data) return { status: h("p", { class: "muted tiny" }, busy ? "Loading Stripe…" : "Stripe numbers are not loaded yet."), alerts: [], kpis: [], main: [], more: [] };
  const D = data, cur = (D.balance?.available?.[0] || D.balance?.pending?.[0] || {}).currency || "dkk", T = D.total || { count: 0, gross: 0, fees: 0, refunded: 0, net: 0 };
  const kpi = (label, value, sub, cls = "") => h("div", { class: "kpi " + cls }, h("span", { class: "k" }, label), h("b", {}, value), sub ? h("small", { class: "dl" }, sub) : null);
  const alerts = [];
  if (D.disputes?.open) alerts.push(h("div", { class: "card sect" }, h("p", { class: "neg" }, `${D.disputes.open} open dispute${D.disputes.open === 1 ? "" : "s"}: Stripe needs an answer. `, h("a", { href: "https://dashboard.stripe.com/disputes", target: "_blank", rel: "noopener" }, "Open disputes ↗"))));
  const kpis = D.balance ? [kpi("In Stripe, ready", kr(sum(D.balance.available, cur), cur), "can be paid out", "good"), kpi("In Stripe, on its way", kr(sum(D.balance.pending, cur), cur), "not available yet")] : [];

  const more = [], main = [];                                   // main = always shown on the Finance page; more = under "Show details"
  const mode = D.livemode === false ? h("span", { class: "tag" }, "TEST MODE") : D.livemode ? h("span", { class: "tag ok" }, "LIVE") : null;
  if (mode || D.keyKind) more.push(h("p", { class: "muted tiny" }, mode, " ", D.keyKind === "read" ? "Using the read-only Stripe key: it can look, never move money." : "Using the main Stripe key. It only ever reads here, but a read-only key is safer (see the setup note in the admin-worker folder)."));
  for (const w of D.warnings || []) more.push(h("div", { class: "card sect" }, h("p", { class: "neg tiny" }, "Not available: " + w)));
  more.push(h("div", { class: "kpis" },
    kpi("Stripe revenue", kr(T.gross, cur), `${T.count} payment${T.count === 1 ? "" : "s"} in this period`),
    kpi("Stripe fees", kr(T.fees, cur), T.gross ? ((T.fees / T.gross) * 100).toFixed(1) + "% of revenue" : ""),
    kpi("Refunded", kr(T.refunded, cur), "", T.refunded ? "neg" : ""),
    kpi("Net to you", kr(T.net, cur), "after fees and refunds", "good")));
  // when the money arrives: what is available now, and the pending money by the day it becomes available (the same list as Stripe's Balances page)
  const longDay = (iso) => { try { return new Date(iso + "T12:00:00").toLocaleDateString([], { dateStyle: "long" }); } catch { return iso; } };
  if (D.balance) {
    const days = D.incoming?.days || [], availNow = sum(D.balance.available, cur);
    main.push(h("div", { class: "card sect" }, h("h3", {}, "When the money arrives"),
      h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, h("th", {}, "Payments type"), h("th", { class: "r" }, "Amount"))),
        h("tbody", {},
          h("tr", { class: "sum" }, h("td", {}, "Incoming"), h("td", { class: "r" }, kr(days.length ? D.incoming.total : sum(D.balance.pending, cur), cur))),
          ...days.map((d) => h("tr", {}, h("td", { class: "sub" }, longDay(d.date)), h("td", { class: "r" }, kr(d.amount, d.currency)))),
          h("tr", { class: "sum" }, h("td", {}, "Available now"), h("td", { class: "r good" }, kr(availNow, cur))))),
      h("p", { class: "muted tiny" }, "Incoming is money Stripe is still holding; each day is when it becomes available (and, with automatic payouts, goes to your bank). It covers all the money in the Stripe account, from every site." + (D.incoming && !D.incoming.complete ? " The days add up to a little less than the pending balance: a few older payments are not itemised here." : ""))));
  }
  // whose money is it: doublepeace and playlist share one Stripe account, so every balance line is traced back to the payment it came from
  if (D.split) {
    const R = (D.split.rows || []).filter((x) => x.currency === cur), by = (s) => R.find((x) => x.site === s) || { available: 0, pending: 0 };
    const NAME = { doublepeace: "doublepeace (Fed)", playlist: "Playlist", other: "Unsorted (fees, adjustments…)", payout: "Already paid out to the bank" };
    const line = (s, cls = "") => { const x = by(s); return h("tr", { class: cls }, h("td", {}, NAME[s]), h("td", { class: "r" + (s === "payout" ? "" : " good") }, kr(x.available, cur)), h("td", { class: "r" }, kr(x.pending, cur))); };
    const tot = (k) => R.reduce((t, x) => t + x[k], 0);
    main.push(h("div", { class: "card sect" }, h("h3", {}, "Whose money is it?"),
      h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, h("th", {}, "Site"), h("th", { class: "r" }, "Available now"), h("th", { class: "r" }, "On its way"))),
        h("tbody", {}, line("doublepeace"), line("playlist"), by("other").available || by("other").pending ? line("other") : null, by("payout").available || by("payout").pending ? line("payout") : null,
          h("tr", { class: "sum" }, h("td", {}, "Total in Stripe"), h("td", { class: "r" }, kr(tot("available"), cur)), h("td", { class: "r" }, kr(tot("pending"), cur))))),
      h("p", { class: "muted tiny" }, "Both sites use the same Stripe account, so each payment is traced back to the site it was bought on (net of Stripe's fees and refunds). “Available now” is what you can pay out for each site." + (by("payout").available ? " The sites' lines count everything they have ever earned; payouts you already made are taken off in the “paid out” line (Stripe doesn't say which site a payout was for), so subtract each payout from the site it went to." : "") + (D.split.truncated ? " Very many payments: only the newest ones are included, so the numbers may be a little off." : ""))));
  }
  // instant payouts: Stripe lists "instant_available" in the balance only for accounts that may use them
  if (D.instant) {
    const ia = sum(D.instant.available, cur), fee = Math.ceil(ia * 0.01), usable = D.instant.eligible && ia > 0;
    more.push(h("div", { class: "card sect" }, h("h3", {}, "Instant payout"),
      h("p", {}, D.instant.eligible ? h("span", { class: "tag ok" }, "AVAILABLE") : h("span", { class: "tag" }, "NOT AVAILABLE"), " ",
        D.instant.eligible
          ? (usable ? `You can pay out ${kr(ia, cur)} right now, usually arriving within about 30 minutes. Stripe's fee is about 1% (roughly ${kr(fee, cur)}, check the exact fee in Stripe).` : "Instant payouts are switched on for your account, but there is nothing to pay out instantly right now.")
          : "Your Stripe account can't do instant payouts yet. Stripe decides this per account (newer accounts usually need some history first, and in Denmark it pays out to a debit card)."),
      h("p", { class: "muted tiny" }, D.instant.eligible ? "Make the payout in Stripe (Balances > Pay out); this page only shows the status and never moves money. " : "To ask or check, see Stripe's Balances page, or ask Stripe support. ",
        h("a", { href: "https://dashboard.stripe.com/balance/overview", target: "_blank", rel: "noopener" }, "Open Balances ↗"))));
  }
  const notes = [D.tests?.count ? `${D.tests.count} test payment${D.tests.count === 1 ? "" : "s"} (${kr(D.tests.gross, cur)}) are not counted.` : "", D.hiddenSites?.length ? `Payments from ${D.hiddenSites.join(", ")} are left out of the revenue, fees and payments below; the balance and payouts include all the money in the Stripe account.` : "", D.truncated ? "Very many payments: only the newest ones are included." : ""].filter(Boolean);
  if (notes.length) more.push(h("p", { class: "muted tiny" }, notes.join(" ")));
  main.push(h("div", { class: "card sect" }, h("h3", {}, "Payouts to your bank"),
    (D.payouts || []).length ? h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, h("th", {}, "Arrives"), h("th", {}, "Status"), h("th", { class: "r" }, "Amount"))),
      h("tbody", {}, ...D.payouts.map((p) => h("tr", {}, h("td", {}, day(p.arrival || p.created)), h("td", {}, PAYOUT[p.status] || p.status, p.method === "instant" ? " · instant" : ""), h("td", { class: "r" }, kr(p.amount, p.currency))))))
      : h("p", { class: "muted tiny" }, "No payouts yet.")));
  more.push(h("div", { class: "card sect" }, h("h3", {}, "Latest payments"),
    (D.recent || []).length ? h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, h("th", {}, "When"), h("th", {}, "Site"), h("th", {}, "What"), h("th", { class: "r" }, "Amount"))),
      h("tbody", {}, ...D.recent.map((p) => h("tr", {}, h("td", {}, when(p.at)), h("td", {}, p.site, p.test ? [" ", h("span", { class: "tag test" }, "TEST")] : null), h("td", {}, p.items || "-", h("span", { class: "muted tiny" }, p.name ? " · " + p.name : "")), h("td", { class: "r" }, kr(p.amount, p.currency))))))
      : h("p", { class: "muted tiny" }, "No payments yet.")));
  return { status: null, alerts, kpis, main, more };
}
