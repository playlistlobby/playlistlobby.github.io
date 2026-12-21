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

export function stripeParts(h, { data, err, busy, onDpPaid }) {
  if (err) return { status: h("div", { class: "card sect" }, h("h3", {}, "Stripe isn't reachable"), h("p", { class: "neg" }, err), h("p", { class: "muted tiny" }, "If it says Stripe isn't connected, the Worker has no Stripe key yet (see the setup note in the admin-worker folder).")), alerts: [], kpis: [], main: [], more: [] };
  if (!data) return { status: h("p", { class: "muted tiny" }, busy ? "Loading Stripe…" : "Stripe numbers are not loaded yet."), alerts: [], kpis: [], main: [], more: [] };
  const D = data, cur = (D.balance?.available?.[0] || D.balance?.pending?.[0] || {}).currency || "dkk", T = D.total || { count: 0, gross: 0, fees: 0, refunded: 0, net: 0 };
  const kpi = (label, value, sub, cls = "") => h("div", { class: "kpi " + cls }, h("span", { class: "k" }, label), h("b", {}, value), sub ? h("small", { class: "dl" }, sub) : null);
  const alerts = [];
  if (D.disputes?.open) alerts.push(h("div", { class: "card sect" }, h("p", { class: "neg" }, `${D.disputes.open} open dispute${D.disputes.open === 1 ? "" : "s"}: Stripe needs an answer. `, h("a", { href: "https://dashboard.stripe.com/disputes", target: "_blank", rel: "noopener" }, "Open disputes ↗"))));
  // only PLAYLIST's money is shown here (doublepeace shares the Stripe account): every balance line is traced back to the payment it came from
  const SPLIT = D.split, R = (site) => ((SPLIT && SPLIT.rows) || []).find((x) => x.site === site && x.currency === cur) || { available: 0, pending: 0 };
  // payouts since doublepeace started can't be told apart by site: once someone says how much of them was doublepeace's, each site's ready money is reduced by its own share
  const payTot = Math.max(0, -R("payout").available), dpSet = D.dpPaid != null, dpShare = dpSet ? Math.min(D.dpPaid, payTot) : 0, plShare = dpSet ? payTot - dpShare : 0;
  const adj = (site) => { const r = R(site); return { ...r, available: r.available - (site === "playlist" ? plShare : site === "doublepeace" ? dpShare : 0) }; };
  const P = SPLIT ? adj("playlist") : null;
  const kpis = P ? [kpi("In Stripe, ready", kr(P.available, cur), "can be paid out", "good"), kpi("In Stripe, on its way", kr(P.pending, cur), "not available yet")] : [];

  const more = [], main = [];                                   // main = always shown on the Finance page; more = under "Show details"
  const mode = D.livemode === false ? h("span", { class: "tag" }, "TEST MODE") : D.livemode ? h("span", { class: "tag ok" }, "LIVE") : null;
  if (mode || D.keyKind) more.push(h("p", { class: "muted tiny" }, mode, " ", D.keyKind === "read" ? "Using the read-only Stripe key: it can look, never move money." : "Using the main Stripe key. It only ever reads here, but a read-only key is safer (see the setup note in the admin-worker folder)."));
  for (const w of D.warnings || []) more.push(h("div", { class: "card sect" }, h("p", { class: "neg tiny" }, "Not available: " + w)));
  more.push(h("div", { class: "kpis" },
    kpi("Stripe revenue", kr(T.gross, cur), `${T.count} payment${T.count === 1 ? "" : "s"} in this period`),
    kpi("Stripe fees", kr(T.fees, cur), T.gross ? ((T.fees / T.gross) * 100).toFixed(1) + "% of revenue" : ""),
    kpi("Refunded", kr(T.refunded, cur), "", T.refunded ? "neg" : ""),
    kpi("Net to you", kr(T.net, cur), "after fees and refunds", "good")));
  // when the money arrives: Playlist's available money now, and its pending money by the day it becomes available
  const longDay = (iso) => { try { return new Date(iso + "T12:00:00").toLocaleDateString([], { dateStyle: "long" }); } catch { return iso; } };
  if (P) {
    const days = (SPLIT.days || []).filter((d) => d.site === "playlist" && d.currency === cur), paid = ((SPLIT.rows || []).find((x) => x.site === "payout" && x.currency === cur) || {}).available || 0;
    main.push(h("div", { class: "card sect" }, h("h3", {}, "When the money arrives"),
      h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, h("th", {}, "Payments type"), h("th", { class: "r" }, "Amount"))),
        h("tbody", {},
          h("tr", { class: "sum" }, h("td", {}, "Incoming"), h("td", { class: "r" }, kr(P.pending, cur))),
          ...days.map((d) => h("tr", {}, h("td", { class: "sub" }, longDay(d.date)), h("td", { class: "r" }, kr(d.amount, d.currency)))),
          h("tr", { class: "sum" }, h("td", {}, "Available now"), h("td", { class: "r good" }, kr(P.available, cur))))),
      h("p", { class: "muted tiny" }, "Only Playlist's money, net of Stripe's fees and refunds. Incoming is money Stripe is still holding; each day is when it becomes available." + " Payouts made before doublepeace started selling are already taken off." + (paid ? (dpSet ? " Payouts since then are split as set in “Whose money is in the Stripe balance” below." : ` Payouts since then (${kr(-paid, cur)}) can't be told apart by site: if any was Playlist's, take it off “Available now”.`) : "") + (SPLIT.truncated ? " Very many payments: only the newest ones are included, so the numbers may be a little off." : ""))));
    // whose money is whose: the whole Stripe balance, sorted by which site each payment came from (both sites share one Stripe account)
    const lines = [["Playlist", "playlist"], ["doublepeace", "doublepeace"], ["Not sorted by site", "other"], ["Payouts taken since doublepeace started", "payout"]].map(([label, site]) => ({ label, site, ...(site === "playlist" || site === "doublepeace" ? adj(site) : R(site)) }));
    const shown = lines.filter((x) => (x.site === "playlist" || x.site === "doublepeace" || x.available || x.pending) && !(x.site === "payout" && dpSet));
    const tAv = shown.reduce((t, x) => t + x.available, 0), tPe = shown.reduce((t, x) => t + x.pending, 0);
    const bAv = D.balance ? sum(D.balance.available, cur) : null, bPe = D.balance ? sum(D.balance.pending, cur) : null;
    const same = bAv != null && Math.abs(tAv - bAv) < 100 && Math.abs(tPe - bPe) < 100;
    main.push(h("div", { class: "card sect" }, h("h3", {}, "Whose money is in the Stripe balance"),
      h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, h("th", {}, "From"), h("th", { class: "r" }, "Ready"), h("th", { class: "r" }, "On its way"), h("th", { class: "r" }, "Total"))),
        h("tbody", {}, ...shown.map((x) => h("tr", {}, h("td", {}, x.label), h("td", { class: "r" + (x.available < 0 ? " neg" : "") }, kr(x.available, cur)), h("td", { class: "r" + (x.pending < 0 ? " neg" : "") }, kr(x.pending, cur)), h("td", { class: "r" }, kr(x.available + x.pending, cur)))),
          h("tr", { class: "sum" }, h("td", {}, "Stripe balance"), h("td", { class: "r" }, kr(tAv, cur)), h("td", { class: "r" }, kr(tPe, cur)), h("td", { class: "r" }, kr(tAv + tPe, cur))))),
      payTot && onDpPaid ? h("form", { class: "dp-paid", onsubmit: (e) => { e.preventDefault(); const v = String(e.target.elements.amt.value).trim().replace(/\./g, "").replace(",", "."); onDpPaid(v === "" ? null : Math.round(Number(v) * 100)); } },
        h("p", { class: "tiny" }, `Payouts to the bank since doublepeace started selling: ${kr(payTot, cur)}. Stripe can't say whose they were. How much of it was doublepeace's? `,
          h("input", { name: "amt", class: "sel", inputmode: "decimal", size: 8, placeholder: "kr", "aria-label": "Amount of the payouts that was doublepeace's, in kr", value: dpSet ? String(D.dpPaid / 100).replace(".", ",") : "" }), " kr ", h("button", { class: "btn small", type: "submit" }, "Save"),
          dpSet ? ` The rest (${kr(plShare, cur)}) counts as Playlist's.` : " Until you set it, the payouts are shown on their own line.")) : null,
      h("p", { class: "muted tiny" }, "Every payment is traced back to the site it came from, after Stripe's fees and refunds. Ready = can be paid out now, on its way = still held by Stripe. " + (same ? "The lines add up to the balance shown in Stripe." : "The lines don't exactly match Stripe's balance right now (Stripe: " + (bAv == null ? "unknown" : kr(bAv, cur) + " ready, " + kr(bPe, cur) + " on its way") + "); press Refresh."))));
  } else main.push(h("div", { class: "card sect" }, h("h3", {}, "When the money arrives"), h("p", { class: "muted tiny" }, "Couldn't sort the Stripe balance by site just now, so no balance is shown (the account also holds doublepeace's money). Press Refresh to try again.")));
  // instant payouts: Stripe lists "instant_available" in the balance only for accounts that may use them
  if (D.instant) {
    const ia = Math.min(sum(D.instant.available, cur), P ? Math.max(P.available, 0) : 0), fee = Math.ceil(ia * 0.01), usable = D.instant.eligible && ia > 0;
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
