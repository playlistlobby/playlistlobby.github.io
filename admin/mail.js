// playlist.mag · Admin: the Mail tab. Every mail sent to the shop's address (customers and everybody else), read and answered here, plus the messages from the site's contact form.
// - A conversation shows the WHOLE thread: also the shop's own order mails a customer is answering, and everything we wrote.
// - "New mail" writes a fresh mail from the shop's address.
// - Sorting: All / Unread / Important / Customers / Others / Contact form, and a separate Spam tab (Google, Revolut... go there on their own; the rules can be edited; customers never land there on their own).
// - ★ marks a conversation as important; Spam / Not spam moves one by hand. These notes are kept by the Worker, not in Gmail.
// The shop's own order mails (confirmations, "package is on its way") never get a line of their own in the list.
// admin.js hands in `ctx`: { h, api, toast, fmt, data: { orders, inquiries }, openOrder(no), onCount(n), redraw(), goInbox() }.
export function createMail(ctx) {
  const { h } = ctx;
  const spinner = (text) => h("span", { class: "loading", role: "status" }, h("i", { class: "spin", "aria-hidden": "true" }), text);
  const st = { rows: [], address: "", meta: { important: {}, spam: {}, ham: {}, rules: [] }, loaded: false, err: "", busy: false, at: 0, filter: "all", open: null, thread: null, sending: false };
  const post = (path, body) => ctx.api(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const emailOf = (from) => { const m = /<([^>]+)>/.exec(String(from || "")); return (m ? m[1] : String(from || "")).trim().toLowerCase(); };
  const nameOf = (from) => { const m = /^\s*"?([^"<]*?)"?\s*<.+>\s*$/.exec(String(from || "")); return m && m[1].trim() ? m[1].trim() : emailOf(from); };
  const ordersOf = (email) => ctx.data.orders.filter((o) => String(o.email || "").toLowerCase() === email);
  const customers = () => new Set(ctx.data.orders.map((o) => String(o.email || "").toLowerCase()).filter(Boolean));
  const ruleHit = (email) => { const host = email.split("@")[1] || ""; return st.meta.rules.some((r) => (r.includes("@") ? email === r : host === r || host.endsWith("." + r))); };
  /** spam = moved there by hand, or the sender matches a rule (customers only by hand) */
  const isSpam = (r) => { if (st.meta.spam[r.id]) return true; if (st.meta.ham[r.id]) return false; const em = emailOf(r.from); return !customers().has(em) && ruleHit(em); };
  const isImportant = (id) => !!st.meta.important[id];
  const unread = () => st.rows.filter((r) => r.unread && !isSpam(r)).length + ctx.data.inquiries.filter((q) => !q.done).length;
  const count = () => ctx.onCount(unread());

  async function load(force = false) {
    if (st.busy || (!force && st.loaded && Date.now() - st.at < 60000)) return;
    st.busy = true; st.err = ""; if (force) ctx.redraw();                     // show the "loading" bar right away
    try { const j = await ctx.api("/api/mail/list"); st.rows = j.rows; st.address = j.address; if (j.meta) st.meta = j.meta; st.loaded = true; st.at = Date.now(); }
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
  /** a new mail from the shop's address; `pre` can hold { to, subject } */
  function compose(pre = {}) { st.open = { kind: "compose", to: pre.to || "", subject: pre.subject || "", text: "" }; st.thread = null; ctx.goInbox(); ctx.redraw(); }

  async function flag(id, patch) {
    try { const j = await post("/api/mail/flag", { id, ...patch }); st.meta = j.meta; count(); ctx.redraw(); }
    catch (e) { ctx.toast(e.message, true); }
  }
  async function rule(body) {
    try { const j = await post("/api/mail/rule", body); st.meta = j.meta; count(); ctx.redraw(); return true; }
    catch (e) { ctx.toast(e.message, true); return false; }
  }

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

  const starBtn = (id, cls = "") => h("button", { type: "button", class: "star " + cls + (isImportant(id) ? " on" : ""), title: isImportant(id) ? "Important: click to remove" : "Mark as important", "aria-label": "Important", "aria-pressed": isImportant(id) ? "true" : "false",
    onclick: (e) => { e.stopPropagation(); flag(id, { important: !isImportant(id) }); } }, isImportant(id) ? "★" : "☆");

  function threadView() {
    const r = st.open.row, em = emailOf(r.from), mine = ordersOf(em), spam = isSpam(r);
    const back = h("button", { class: "btn small", type: "button", onclick: close }, "← Back");
    const arch = h("button", { class: "btn small danger", type: "button", onclick: async () => {
      if (!confirm("Take this conversation out of the mailbox? It stays in Gmail's archive.")) return;
      try { await post("/api/mail/archive", { id: r.id }); st.rows = st.rows.filter((x) => x.id !== r.id); ctx.toast("Archived."); st.open = null; count(); ctx.redraw(); }
      catch (e) { ctx.toast(e.message, true); }
    } }, "Archive");
    const spamBtn = h("button", { class: "btn small ghost", type: "button", title: spam ? "Move this back to the mailbox" : "Move this to Spam", onclick: async () => {
      await flag(r.id, { spam: !spam });
      if (!spam && em && !customers().has(em) && !st.meta.rules.includes(em) && confirm(`Moved to Spam. Also send every future mail from ${em} to Spam?`)) await rule({ add: em });
    } }, spam ? "Not spam" : "Spam");
    const orderBtns = mine.map((o) => h("button", { class: "btn small ghost", type: "button", onclick: () => ctx.openOrder(o.no) }, "Order #" + o.no));
    const head = h("div", { class: "inb-bar" }, back, ...orderBtns, h("span", { class: "grow" }), starBtn(r.id, "big"), spamBtn, arch);
    if (!st.thread) return [head, h("div", { class: "card empty-note muted" }, spinner("Opening the conversation…"))];
    return [head, h("h3", { class: "inb-title" }, st.thread.subject, spam ? h("span", { class: "tag" }, "SPAM") : null),
      ...st.thread.messages.map((m) => h("div", { class: "card inb-msg" + (m.mine ? " mine" : "") + (m.auto ? " auto" : "") },
        h("div", { class: "top" }, h("b", {}, m.auto ? "Order mail from the shop" : m.mine ? "You" : nameOf(m.from)), m.auto ? h("span", { class: "tag" }, "AUTOMATIC") : null, h("span", { class: "when" }, ctx.fmt(new Date(m.at).toISOString()))),
        h("div", { class: "body" }, m.body), m.files ? h("div", { class: "muted tiny" }, `${m.files} attachment${m.files > 1 ? "s" : ""}: open Gmail to see them`) : null)),
      replyBox(em, async (v) => { await post("/api/mail/reply", { id: r.id, text: v }); r.replied = true; await openThread(r); })];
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
      replyBox(q.email, async (v) => { await post("/api/inquiry-reply", { key: q.key, text: v }); q.done = true; q.repliedAt = new Date().toISOString(); count(); ctx.redraw(); })];
  }
  async function mark(q, done) { try { await ctx.api("/api/inbox/" + encodeURIComponent(q.key), { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ done }) }); q.done = done; count(); ctx.redraw(); } catch (e) { ctx.toast(e.message, true); } }
  async function removeForm(q) {
    if (!confirm("Delete this message for good?")) return;
    try { await ctx.api("/api/inbox/" + encodeURIComponent(q.key), { method: "DELETE" }); ctx.data.inquiries.splice(ctx.data.inquiries.indexOf(q), 1); st.open = null; count(); ctx.redraw(); } catch (e) { ctx.toast(e.message, true); }
  }

  function composeView() {
    const c = st.open, seen = new Set();
    const known = ctx.data.orders.filter((o) => o.email && !seen.has(o.email.toLowerCase()) && seen.add(o.email.toLowerCase()));
    const to = h("input", { type: "email", list: "mailToList", class: "inb-field", value: c.to, placeholder: "name@example.com", maxlength: "200", "aria-label": "To", autocomplete: "off", oninput: (e) => { c.to = e.target.value; } });
    const subject = h("input", { type: "text", class: "inb-field", value: c.subject, placeholder: "Subject", maxlength: "200", "aria-label": "Subject", oninput: (e) => { c.subject = e.target.value; } });
    const body = h("textarea", { class: "inb-reply", rows: "12", maxlength: "6000", placeholder: "Write your mail…", "aria-label": "Mail text", oninput: (e) => { c.text = e.target.value; } }); body.value = c.text;
    const send = h("button", { class: "btn primary", type: "button", disabled: st.sending, onclick: async () => {
      const t = c.to.trim(), s = c.subject.trim(), b = c.text.trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(t)) { ctx.toast("Write a valid email address.", true); to.focus(); return; }
      if (!s) { ctx.toast("Write a subject.", true); subject.focus(); return; }
      if (!b) { ctx.toast("Write the mail first.", true); body.focus(); return; }
      if (!confirm(`Send this mail to ${t}?`)) return;
      st.sending = true; send.disabled = true;
      try { await post("/api/mail/send", { to: t, subject: s, text: b }); ctx.toast("Mail sent to " + t + "."); st.open = null; st.sending = false; ctx.redraw(); load(true); }
      catch (e) { st.sending = false; send.disabled = false; ctx.toast(e.message, true); }
    } }, st.sending ? "Sending…" : "Send mail");
    return [h("div", { class: "inb-bar" }, h("button", { class: "btn small", type: "button", onclick: () => { if ((c.text.trim() || c.subject.trim()) && !confirm("Throw this mail away?")) return; st.open = null; ctx.redraw(); } }, "← Back")),
      h("h3", { class: "inb-title" }, "New mail"),
      h("div", { class: "card inb-compose" },
        h("label", { class: "inb-lab" }, "To", to), h("datalist", { id: "mailToList" }, ...known.map((o) => h("option", { value: o.email }, o.name || ""))),
        h("label", { class: "inb-lab" }, "Subject", subject), body,
        h("div", { class: "inb-writebar" }, send, h("span", { class: "muted tiny" }, "Sent from " + (st.address || "the shop's address") + ". Replies come back to the Mail tab."))
      )];
  }

  /** the senders that go to Spam on their own */
  function rulesPanel() {
    const input = h("input", { type: "text", class: "inb-field", placeholder: "domain or address, e.g. revolut.com", maxlength: "100", "aria-label": "Add a sender to Spam" });
    const add = async () => { const v = input.value.trim(); if (!v) return; if (await rule({ add: v })) input.value = ""; };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); add(); } });
    return h("div", { class: "card rules" }, h("div", { class: "olabel" }, "These senders go to Spam on their own"),
      h("div", { class: "rulelist" }, ...(st.meta.rules.length ? st.meta.rules.map((r) => h("span", { class: "rule" }, r, h("button", { type: "button", class: "rm", title: "Stop sending " + r + " to Spam", "aria-label": "Remove " + r, onclick: () => rule({ remove: r }) }, "×"))) : [h("span", { class: "muted tiny" }, "No rules yet.")])),
      h("div", { class: "noteadd" }, input, h("button", { class: "btn small", type: "button", onclick: add }, "Add")),
      h("p", { class: "muted tiny" }, "A domain (like google.com) also covers its subdomains. Customers, anyone who has ordered, never go to Spam on their own. You can also press “Spam” inside a conversation."));
  }

  /** the whole Mail screen */
  function view() {
    if (st.open) return st.open.kind === "mail" ? threadView() : st.open.kind === "compose" ? composeView() : formView();
    const cust = customers();
    const items = [
      ...st.rows.map((r) => ({ kind: "mail", r, id: r.id, at: r.at, email: emailOf(r.from), cust: cust.has(emailOf(r.from)), unread: r.unread, spam: isSpam(r), imp: isImportant(r.id) })),
      ...ctx.data.inquiries.map((q) => ({ kind: "form", q, at: Date.parse(q.at) || 0, email: String(q.email).toLowerCase(), cust: cust.has(String(q.email).toLowerCase()), unread: !q.done, spam: false, imp: false })),
    ].sort((a, b) => b.at - a.at);
    const inbox = items.filter((x) => !x.spam);
    const FILTERS = { all: () => true, unread: (x) => x.unread, important: (x) => x.imp, customers: (x) => x.cust, others: (x) => !x.cust, form: (x) => x.kind === "form" };
    const f = (k) => inbox.filter(FILTERS[k]);
    const chip = (k, label, list, extra = "") => h("button", { type: "button", class: "schip" + extra + (st.filter === k ? " on" : ""), onclick: () => { st.filter = k; ctx.redraw(); } }, label, h("b", {}, String(list.length)));
    const spamItems = items.filter((x) => x.spam);
    const chips = h("div", { class: "stagechips", role: "group", "aria-label": "Sort the mails" },
      h("div", { class: "cgroup" }, chip("all", "All", f("all")), chip("unread", "Unread", f("unread")), chip("important", "★ Important", f("important"))),
      h("div", { class: "cgroup" }, chip("customers", "Customers", f("customers")), chip("others", "Others", f("others")), chip("form", "Contact form", f("form"))),
      h("div", { class: "cgroup" }, chip("spam", "Spam", spamItems, " dim")));
    const top = h("div", { class: "mailtop" }, chips, h("button", { class: "btn primary", type: "button", onclick: () => compose() }, "✎ New mail"));
    const keep = st.filter === "spam" ? spamItems : f(st.filter in FILTERS ? st.filter : "all");
    const note = st.err ? h("p", { class: "ord-warn" }, "Could not load the mailbox: " + st.err + (ctx.data.inquiries.length ? " (the contact form messages below still work)" : ""))
      : h("p", { class: "muted tiny" }, `Every mail sent to ${st.address || "the shop's address"}. The shop's own order mails only show inside a conversation.`);
    const list = keep.length ? keep.map((x) => {
      const tags = [x.unread ? h("span", { class: "tag new" }, "NEW") : null, x.kind === "mail" && x.r.replied ? h("span", { class: "tag ok" }, "ANSWERED") : null, x.kind === "form" && x.q.repliedAt ? h("span", { class: "tag ok" }, "ANSWERED") : null,
        x.kind === "form" ? h("span", { class: "tag" }, "FORM") : null, ...(x.cust ? ordersOf(x.email).slice(0, 3).map((o) => h("span", { class: "tag cust" }, "#" + o.no)) : [])];
      const name = x.kind === "mail" ? nameOf(x.r.from) : x.q.email, subject = x.kind === "mail" ? x.r.subject : "Contact form", snippet = x.kind === "mail" ? x.r.snippet : x.q.message;
      const open = () => (x.kind === "mail" ? openThread(x.r) : ((st.open = { kind: "form", item: x.q }), ctx.redraw()));
      return h("div", { class: "card msg inb-row" + (x.unread ? " unread" : ""), role: "button", tabindex: "0", onclick: open, onkeydown: (e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); open(); } } },
        h("div", { class: "top" }, h("span", { class: "who" }, x.kind === "mail" ? starBtn(x.id) : null, name), h("span", {}, ...tags), h("span", { class: "when" }, x.at ? ctx.fmt(new Date(x.at).toISOString()) : "")),
        h("div", { class: "inb-subj" }, subject), h("div", { class: "inb-snip" }, snippet));
    }) : [h("div", { class: "card empty-note muted" }, !st.loaded ? spinner("Loading mails…") : st.filter === "spam" ? "Nothing in Spam." : st.filter === "important" ? "Nothing marked as important yet. Press the star on a mail." : "No mails here.")];
    return [top, st.busy && st.loaded ? h("div", { class: "loadbar", role: "status" }, spinner("Checking for new mails…")) : null, note, st.filter === "spam" ? rulesPanel() : null, h("div", { class: "inbox-list" }, ...list)].filter(Boolean);
  }
  return { load, view, forEmail, openThread, compose, unread, st };
}
