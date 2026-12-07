// playlist.mag · Admin: the Inbox. Every mail sent to the shop's address (customers and everybody else), read and answered here, plus the messages from the site's contact form.
// The shop's own mails (order confirmations, "package is on its way") never show up here. Customers are recognised by the email address of their orders.
// admin.js hands in `ctx`: { h, api, toast, fmt, data: { orders, inquiries }, openOrder(no), onCount(n), redraw() }.
export function createMail(ctx) {
  const { h } = ctx;
  const st = { rows: [], address: "", loaded: false, err: "", busy: false, at: 0, filter: "all", open: null, thread: null };
  const emailOf = (from) => { const m = /<([^>]+)>/.exec(String(from || "")); return (m ? m[1] : String(from || "")).trim().toLowerCase(); };
  const nameOf = (from) => { const m = /^\s*"?([^"<]*?)"?\s*<.+>\s*$/.exec(String(from || "")); return m && m[1].trim() ? m[1].trim() : emailOf(from); };
  const ordersOf = (email) => ctx.data.orders.filter((o) => String(o.email || "").toLowerCase() === email);
  const unread = () => st.rows.filter((r) => r.unread).length + ctx.data.inquiries.filter((q) => !q.done).length;
  const count = () => ctx.onCount(unread());

  async function load(force = false) {
    if (st.busy || (!force && st.loaded && Date.now() - st.at < 60000)) return;
    st.busy = true; st.err = "";
    try { const j = await ctx.api("/api/mail/list"); st.rows = j.rows; st.address = j.address; st.loaded = true; st.at = Date.now(); }
    catch (e) { if (e.message === "Logged out") { st.busy = false; return; } st.err = e.message; st.loaded = true; }
    st.busy = false; count(); ctx.redraw();
  }
  /** the mail threads that belong to this customer (to show a "Thread" button on the order) */
  const forEmail = (email) => { email = String(email || "").toLowerCase(); return email ? st.rows.filter((r) => emailOf(r.from) === email) : []; };

  async function openThread(row) {
    st.open = { kind: "mail", row }; st.thread = null; ctx.goInbox(); ctx.redraw();
    try { const t = await ctx.api("/api/mail/thread?id=" + encodeURIComponent(row.id)); st.thread = t; row.unread = false; count(); }
    catch (e) { ctx.toast(e.message, true); st.open = null; }
    ctx.redraw();
  }
  const close = () => { st.open = null; st.thread = null; ctx.redraw(); load(true); };

  function replyBox(label, send) {
    const text = h("textarea", { class: "inb-reply", rows: "5", maxlength: "6000", placeholder: "Write your answer…", "aria-label": "Your answer" });
    const btn = h("button", { class: "btn primary", type: "button", onclick: async () => {
      const v = text.value.trim(); if (!v) { ctx.toast("Write the answer first.", true); return; }
      if (!confirm(`Send this answer to ${label}?`)) return;
      btn.disabled = true;
      try { await send(v); ctx.toast("Answer sent."); } catch (e) { ctx.toast(e.message, true); btn.disabled = false; }
    } }, "Send answer");
    return h("div", { class: "inb-write" }, text, h("div", { class: "inb-writebar" }, btn, h("span", { class: "muted tiny" }, "To: " + label)));
  }

  function threadView() {
    const r = st.open.row, em = emailOf(r.from), mine = ordersOf(em);
    const back = h("button", { class: "btn small", type: "button", onclick: close }, "← Back");
    const arch = h("button", { class: "btn small danger", type: "button", onclick: async () => {
      if (!confirm("Take this conversation out of the inbox? It stays in Gmail's archive.")) return;
      try { await ctx.api("/api/mail/archive", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: r.id }) }); st.rows = st.rows.filter((x) => x.id !== r.id); ctx.toast("Archived."); st.open = null; count(); ctx.redraw(); }
      catch (e) { ctx.toast(e.message, true); }
    } }, "Archive");
    const orderBtns = mine.map((o) => h("button", { class: "btn small ghost", type: "button", onclick: () => ctx.openOrder(o.no) }, "Order #" + o.no));
    const head = h("div", { class: "inb-bar" }, back, ...orderBtns, h("span", { class: "grow" }), arch);
    if (!st.thread) return [head, h("div", { class: "card empty-note muted" }, "Loading…")];
    return [head, h("h3", { class: "inb-title" }, st.thread.subject),
      ...st.thread.messages.map((m) => h("div", { class: "card inb-msg" + (m.mine ? " mine" : "") },
        h("div", { class: "top" }, h("b", {}, m.mine ? "You" : nameOf(m.from)), h("span", { class: "when" }, ctx.fmt(new Date(m.at).toISOString()))),
        h("div", { class: "body" }, m.body), m.files ? h("div", { class: "muted tiny" }, `${m.files} attachment${m.files > 1 ? "s" : ""}: open Gmail to see them`) : null)),
      replyBox(em, async (v) => { await ctx.api("/api/mail/reply", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: r.id, text: v }) }); r.replied = true; await openThread(r); })];
  }

  function formView() {
    const q = st.open.item, back = h("button", { class: "btn small", type: "button", onclick: close }, "← Back");
    const orderBtns = ordersOf(String(q.email).toLowerCase()).map((o) => h("button", { class: "btn small ghost", type: "button", onclick: () => ctx.openOrder(o.no) }, "Order #" + o.no));
    return [h("div", { class: "inb-bar" }, back, ...orderBtns, h("span", { class: "grow" }),
        h("button", { class: "btn small ghost", type: "button", onclick: () => mark(q, !q.done) }, q.done ? "Mark as new" : "Mark as read"),
        h("button", { class: "btn small danger", type: "button", onclick: () => removeForm(q) }, "Delete")),
      h("h3", { class: "inb-title" }, "Message from the contact form"),
      h("div", { class: "card inb-msg" }, h("div", { class: "top" }, h("b", {}, q.email), h("span", { class: "when" }, ctx.fmt(q.at))), h("div", { class: "body" }, q.message)),
      ...(q.repliedAt ? [h("p", { class: "muted tiny" }, "✉ Answered " + ctx.fmt(q.repliedAt))] : []),
      replyBox(q.email, async (v) => { await ctx.api("/api/inquiry-reply", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: q.key, text: v }) }); q.done = true; q.repliedAt = new Date().toISOString(); count(); ctx.redraw(); })];
  }
  async function mark(q, done) { try { await ctx.api("/api/inbox/" + encodeURIComponent(q.key), { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ done }) }); q.done = done; count(); ctx.redraw(); } catch (e) { ctx.toast(e.message, true); } }
  async function removeForm(q) {
    if (!confirm("Delete this message for good?")) return;
    try { await ctx.api("/api/inbox/" + encodeURIComponent(q.key), { method: "DELETE" }); ctx.data.inquiries.splice(ctx.data.inquiries.indexOf(q), 1); st.open = null; count(); ctx.redraw(); } catch (e) { ctx.toast(e.message, true); }
  }

  /** the whole Inbox screen */
  function view() {
    if (st.open) return st.open.kind === "mail" ? threadView() : formView();
    const customers = new Set(ctx.data.orders.map((o) => String(o.email || "").toLowerCase()));
    const items = [
      ...st.rows.map((r) => ({ kind: "mail", r, at: r.at, email: emailOf(r.from), cust: customers.has(emailOf(r.from)), unread: r.unread })),
      ...ctx.data.inquiries.map((q) => ({ kind: "form", q, at: Date.parse(q.at) || 0, email: String(q.email).toLowerCase(), cust: customers.has(String(q.email).toLowerCase()), unread: !q.done })),
    ].sort((a, b) => b.at - a.at);
    const n = (fn) => items.filter(fn).length;
    const tabs = [["all", "All", n(() => true)], ["unread", "Unread", n((x) => x.unread)], ["customers", "Customers", n((x) => x.cust)], ["others", "Others", n((x) => !x.cust)], ["form", "Contact form", n((x) => x.kind === "form")]];
    const chips = h("div", { class: "stagechips" }, ...tabs.map(([k, l, c]) => h("button", { type: "button", class: "schip" + (st.filter === k ? " on" : ""), onclick: () => { st.filter = k; ctx.redraw(); } }, l, h("b", {}, String(c)))));
    const keep = items.filter((x) => st.filter === "all" ? true : st.filter === "unread" ? x.unread : st.filter === "customers" ? x.cust : st.filter === "others" ? !x.cust : x.kind === "form");
    const note = st.err ? h("p", { class: "ord-warn" }, "Could not load the mailbox: " + st.err + (ctx.data.inquiries.length ? " (the contact form messages below still work)" : ""))
      : h("p", { class: "muted tiny" }, `Every mail sent to ${st.address || "the shop's address"}. The shop's own order mails are not shown.`);
    const list = keep.length ? keep.map((x) => {
      const chipsOf = [x.unread ? h("span", { class: "tag new" }, "NEW") : null, x.kind === "mail" && x.r.replied ? h("span", { class: "tag ok" }, "ANSWERED") : null, x.kind === "form" && x.q.repliedAt ? h("span", { class: "tag ok" }, "ANSWERED") : null,
        x.kind === "form" ? h("span", { class: "tag" }, "FORM") : null, ...(x.cust ? ordersOf(x.email).slice(0, 3).map((o) => h("span", { class: "tag cust" }, "#" + o.no)) : [])];
      const name = x.kind === "mail" ? nameOf(x.r.from) : x.q.email, subject = x.kind === "mail" ? x.r.subject : "Contact form", snippet = x.kind === "mail" ? x.r.snippet : x.q.message;
      return h("button", { type: "button", class: "card msg inb-row" + (x.unread ? " unread" : ""), onclick: () => (x.kind === "mail" ? openThread(x.r) : ((st.open = { kind: "form", item: x.q }), ctx.redraw())) },
        h("div", { class: "top" }, h("span", { class: "who" }, name), h("span", {}, ...chipsOf), h("span", { class: "when" }, x.at ? ctx.fmt(new Date(x.at).toISOString()) : "")),
        h("div", { class: "inb-subj" }, subject), h("div", { class: "inb-snip" }, snippet));
    }) : [h("div", { class: "card empty-note muted" }, !st.loaded ? "Loading…" : "No mails here.")];
    return [chips, note, h("div", { class: "inbox-list" }, ...list)];
  }
  return { load, view, forEmail, openThread, unread, st };
}
