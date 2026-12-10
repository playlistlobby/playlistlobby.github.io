// playlist.mag · Admin: the order list. Each paid order moves  Bought -> Printed -> Packed -> Sent  (click a step, or select several and move them together);
// "Sent" asks for the package number and mails it to the customer. Staff notes sit on every order, and a mail thread button shows up when the customer has written to us.
// The page itself (admin.js) hands in `ctx`: { h, api, toast, fmt, data: { orders }, redraw(), staff(), pickStaff(), mailFor(email), openMail(row), counts() }.
import { orderListHtml, pickListHtml, slipsHtml, printDoc, STAGE_LABEL } from "./print.js";

export const STAGES = [["new", "Bought"], ["printed", "Printed"], ["packed", "Packed"], ["sent", "Sent"]];
export const stageOf = (o) => (STAGE_LABEL[o.stage] ? o.stage : o.done ? "sent" : "new");
const idx = (s) => STAGES.findIndex((x) => x[0] === s);
const FILTERS = [["todo", "To do"], ["new", "Bought"], ["printed", "Printed"], ["packed", "Packed"], ["sent", "Sent"], ["unpaid", "Not paid"], ["all", "All"]];
const f = { status: "todo", q: "" };
const sel = new Set();                      // keys of the selected orders
const notesOpen = new Set();                // keys whose notes are unfolded

const isPaid = (o) => !!o.paid;
function matches(o, q) {
  q = q.trim().toLowerCase(); if (!q) return true;
  const num = q.replace(/^(order|ord|no|nr)?\.?\s*#?\s*/, "");                      // "#1042", "1042", "order 1042" all find order 1042
  if (/^\d+$/.test(num) && o.no != null && String(o.no).startsWith(num) && num.length >= 3) return true;
  return [o.name, o.email, o.product, o.color, o.size, o.city, o.country, o.phone, o.tracking, o.no != null ? "#" + o.no : "", ...(Array.isArray(o.items) ? o.items.map((i) => i.product) : []), ...(o.notes || []).map((n) => n.text)].some((v) => String(v || "").toLowerCase().includes(q));
}
export function visibleOrders(orders) {
  return orders.filter((o) => {
    const st = isPaid(o) ? stageOf(o) : "unpaid";
    if (f.status === "todo" ? !(isPaid(o) && st !== "sent") : f.status === "all" ? false : f.status !== st) return false;
    return matches(o, f.q);
  });
}
/** how many orders are waiting for work (paid, not sent yet): the number on the Orders tab */
export const todoCount = (orders) => orders.filter((o) => isPaid(o) && stageOf(o) !== "sent").length;
const countOf = (orders, key) => orders.filter((o) => (key === "todo" ? isPaid(o) && stageOf(o) !== "sent" : key === "all" ? true : key === "unpaid" ? !isPaid(o) : isPaid(o) && stageOf(o) === key)).length;

const dkk = (n) => Number(n || 0).toLocaleString("da-DK");
const money = (o) => `${dkk(o.total ?? o.price)} ${o.currency || "DKK"}`;

async function post(ctx, o, what, body) {
  return ctx.api("/api/inbox/" + encodeURIComponent(o.key) + "/" + what, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}
function applyLocal(o, stage) {                                       // the same moves the Worker makes
  const at = idx(stage), t = new Date().toISOString();
  o.stage = stage; o.done = stage === "sent";
  if (at >= 1) o.printedAt = o.printedAt || t; else delete o.printedAt;
  if (at >= 2) o.packedAt = o.packedAt || t; else delete o.packedAt;
  if (at >= 3) o.shippedAt = o.shippedAt || t; else delete o.shippedAt;
}
export async function moveOrders(ctx, list, stage) {
  const todo = list.filter((o) => isPaid(o) && stageOf(o) !== stage);
  if (!todo.length) return;
  let bad = 0;
  for (const o of todo) { try { await post(ctx, o, "stage", { stage }); applyLocal(o, stage); } catch (e) { bad++; if (bad === 1) ctx.toast(e.message, true); } }
  ctx.redraw();
}

/* ---------- the toolbar: step filters with counts, search, printing, selection ---------- */
export function ordersToolbar(ctx) {
  const { h } = ctx, orders = ctx.data.orders;
  const chip = (k, cls = "") => { const label = FILTERS.find((x) => x[0] === k)[1];
    return h("button", { type: "button", class: "schip" + cls + (f.status === k ? " on" : "") + (k === "unpaid" ? " dim" : ""), onclick: () => { f.status = k; sel.clear(); ctx.redraw(); } }, label, h("b", {}, String(countOf(orders, k)))); };
  // three groups with room between them: everything still to do | the four steps as arrows | the rest
  // "Not paid" only shows while there are such orders (if you were looking at it and the last one is gone, you land on "To do")
  const hasUnpaid = countOf(orders, "unpaid") > 0;
  if (!hasUnpaid && f.status === "unpaid") f.status = "todo";
  const chips = h("div", { class: "stagechips", role: "group", "aria-label": "Order steps" },
    h("div", { class: "cgroup" }, chip("todo")),
    h("div", { class: "cgroup flow" }, ...["new", "printed", "packed", "sent"].map((k) => chip(k, " arr"))),
    h("div", { class: "cgroup" }, ...(hasUnpaid ? [chip("unpaid")] : []), chip("all")));
  const q = h("input", { type: "search", id: "ordQ", placeholder: "Search number, name, email, product, note…", value: f.q, "aria-label": "Search orders", oninput: (e) => { f.q = e.target.value; ctx.redraw(); const n = document.getElementById("ordQ"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); } });
  const shown = visibleOrders(orders), picked = orders.filter((o) => sel.has(o.key));
  const target = () => (picked.length ? picked : shown);                               // print what is selected, else what is shown
  const label = () => (picked.length ? `${picked.length} selected` : FILTERS.find((x) => x[0] === f.status)[1]);
  const doPrint = (kind) => {
    const list = target().filter((o) => kind === "list" || isPaid(o));
    if (!list.length) { ctx.toast("Nothing to print here.", true); return; }
    const ok = kind === "list" ? printDoc("Orders", orderListHtml(list, label())) : kind === "pick" ? printDoc("Pick list", pickListHtml(list, label())) : printDoc("Packing slips", slipsHtml(list));
    if (!ok) ctx.toast("The browser blocked the print window. Allow pop-ups for this page and try again.", true);
  };
  const print = h("div", { class: "printbtns" },
    h("button", { class: "btn small", type: "button", title: "The order list, to print or save as PDF", onclick: () => doPrint("list") }, "Order list"),
    h("button", { class: "btn small", type: "button", title: "What to take from the shelf", onclick: () => doPrint("pick") }, "Pick list"),
    h("button", { class: "btn small", type: "button", title: "One page per order: address, items, notes", onclick: () => doPrint("slips") }, "Packing slips"));
  const group = (title, hint, ...kids) => h("div", { class: "ogroup" }, h("div", { class: "olabel" }, title, hint ? h("span", {}, " · " + hint) : null), ...kids);
  const ids = shown.filter(isPaid).map((o) => o.key), allPicked = ids.length > 0 && ids.every((k) => sel.has(k));
  const selectAll = h("label", { class: "selrow" }, h("input", { type: "checkbox", checked: allPicked, disabled: !ids.length, onchange: () => { ids.forEach((k) => (allPicked ? sel.delete(k) : sel.add(k))); ctx.redraw(); } }),
    " Select all");
  const bulk = picked.length
    ? h("div", { class: "bulkbar" }, h("b", {}, `${picked.length} selected`), h("span", { class: "grow" }),
        ...STAGES.slice(0, 3).map(([k, l]) => h("button", { class: "btn small", type: "button", onclick: () => moveOrders(ctx, picked, k) }, "Move to " + l)),
        h("button", { class: "btn small ghost", type: "button", onclick: () => { sel.clear(); ctx.redraw(); } }, "Clear"))
    : selectAll;
  const panel = h("div", { class: "otool" },
    group("Show", "", chips),
    h("div", { class: "orow" },
      group("Find an order", "", q),
      group("Print or save as PDF", "", print),
      group("Spreadsheet", "", h("button", { class: "btn small", type: "button", onclick: () => ctx.exportCsv() }, "Export CSV"))));
  return [panel, bulk];
}

/* ---------- the cards ---------- */
function stepper(ctx, o) {
  const { h } = ctx, cur = idx(stageOf(o));
  return h("div", { class: "stepper", role: "group", "aria-label": "Order step" }, ...STAGES.map(([k, label], i) => h("button", {
    type: "button", class: "step" + (i < cur ? " past" : i === cur ? " now" : ""), "aria-pressed": i === cur ? "true" : "false",
    title: i === cur ? "This is where the order is" : i < cur ? "Move back to " + label : "Move to " + label,
    onclick: async () => {
      if (i === cur) return;
      if (k === "sent") { const t = document.getElementById("trk-" + o.key); if (t) { t.focus(); ctx.toast("Write the package number, then press SENT + MAIL."); } return; }
      if (cur === 3 && !confirm(`Move #${o.no} back to ${label}? The customer keeps the mail they got.`)) return;
      try { await post(ctx, o, "stage", { stage: k }); applyLocal(o, k); ctx.redraw(); } catch (e) { ctx.toast(e.message, true); }
    } }, h("span", { class: "dot" }, i < cur ? "✓" : String(i + 1)), label)));
}

function mailLine(ctx, o, label, n, wanted) {
  if (!n && !wanted) return null;
  return ctx.h("span", { class: "ord-mail " + (n ? (n.ok ? "ok" : "bad") : "") }, n ? (n.ok ? `✉ ${label} sent ${ctx.fmt(n.at)}` : `✉ ${label} FAILED (${n.error || "?"})`) : `✉ ${label} not sent`);
}

function notesBox(ctx, o) {
  const { h } = ctx, notes = Array.isArray(o.notes) ? o.notes : [], open = notesOpen.has(o.key);
  const head = h("button", { type: "button", class: "linkbtn", onclick: () => { open ? notesOpen.delete(o.key) : notesOpen.add(o.key); ctx.redraw(); } }, (open ? "▾ " : "▸ ") + (notes.length ? `Notes (${notes.length})` : "Add a note"));
  if (!open) return h("div", { class: "notebox" }, head, notes.length ? h("span", { class: "notepeek" }, " " + notes[notes.length - 1].by + ": " + notes[notes.length - 1].text.slice(0, 70)) : null);
  const input = h("input", { type: "text", class: "noteinp", maxlength: "1000", placeholder: "Write a note for the team…", "aria-label": "New note" });
  const add = async () => {
    const by = ctx.staff(); if (!by) { ctx.toast("Pick your name next to “Add” first.", true); return; }
    const text = input.value.trim(); if (!text) return;
    input.disabled = true;
    try { const r = await post(ctx, o, "note", { by, text }); (o.notes = o.notes || []).push(r.note); ctx.redraw(); } catch (e) { ctx.toast(e.message, true); input.disabled = false; }
  };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); add(); } });
  return h("div", { class: "notebox open" }, head,
    ...notes.map((n) => h("div", { class: "note" }, h("b", {}, n.by[0].toUpperCase() + n.by.slice(1)), h("span", { class: "when" }, " " + ctx.fmt(n.at)), h("div", {}, n.text),
      h("button", { type: "button", class: "linkbtn rm", title: "Remove this note", onclick: async () => { const by = ctx.staff(); if (!by) { ctx.toast("Pick who you are first.", true); return; } if (!confirm("Remove this note?")) return; try { await post(ctx, o, "note", { by, remove: n.id }); o.notes = o.notes.filter((x) => x.id !== n.id); ctx.redraw(); } catch (e) { ctx.toast(e.message, true); } } }, "remove"))),
    h("div", { class: "noteadd" }, input,
      h("select", { class: "sel", "aria-label": "Write the note as", title: "Who is writing this note", onchange: (e) => { ctx.pickStaff(e.target.value); ctx.redraw(); } },
        h("option", { value: "" }, "as…"), ...ctx.staffNames.map((n) => h("option", { value: n, selected: ctx.staff() === n }, n[0].toUpperCase() + n.slice(1)))),
      h("button", { class: "btn small", type: "button", onclick: add }, "Add")));
}

export function orderCards(ctx) {
  const { h } = ctx, list = visibleOrders(ctx.data.orders);
  if (!list.length) return [h("div", { class: "card empty-note muted" }, ctx.data.orders.length ? "No orders here." : "No orders yet.")];
  return list.map((it) => {
    const paid = isPaid(it), st = stageOf(it);
    const acts = h("div", { class: "acts" });
    const btn = (label, cls, fn) => h("button", { class: "btn small " + cls, type: "button", onclick: fn }, label);
    if (paid && ctx.data.mail !== false) {
      acts.append(btn(it.mail?.ok ? "Resend confirmation" : "Send confirmation", "ghost", async (ev) => {
        if (!confirm("Send the order confirmation to " + it.email + (it.mail?.ok ? " again?" : "?"))) return;
        const b = ev.currentTarget; b.disabled = true; b.textContent = "Sending…";
        try { await ctx.api("/api/inbox/" + encodeURIComponent(it.key) + "/mail", { method: "POST" }); it.mail = { ok: true, at: new Date().toISOString() }; ctx.toast("Confirmation mail sent to " + it.email); }
        catch (e) { it.mail = { ok: false, at: new Date().toISOString(), error: e.message }; ctx.toast("Could not send: " + e.message, true); }
        ctx.redraw();
      }));
      if (it.tracking) acts.append(btn(it.shipMail?.ok ? "Resend shipping mail" : "Send shipping mail", "ghost", async (ev) => {
        if (!confirm("Send the “your package is on its way” mail with package number " + it.tracking + " to " + it.email + "?")) return;
        const b = ev.currentTarget; b.disabled = true; b.textContent = "Sending…";
        try { const r = await post(ctx, it, "ship", { tracking: it.tracking, mail: true }); it.shipMail = { ok: !!r.mail?.ok, at: new Date().toISOString(), ...(r.mail?.ok ? {} : { error: r.mail?.error }) }; ctx.toast(r.mail?.ok ? "Shipping mail sent." : "Could not send: " + (r.mail?.error || "?"), !r.mail?.ok); }
        catch (e) { ctx.toast(e.message, true); }
        ctx.redraw();
      }));
    }
    const threads = ctx.mailFor(it.email);
    if (threads.length) acts.append(btn(`✉ Thread${threads.length > 1 ? ` (${threads.length})` : ""}${threads.some((t) => t.unread) ? " •" : ""}`, "ghost", () => ctx.openMail(threads[0])));
    if (it.email) acts.append(btn("✉ Write", "ghost", () => ctx.compose({ to: it.email, subject: "Your order #" + it.no })));
    if (paid) acts.append(btn("Print slip", "ghost", () => { if (!printDoc("Packing slip #" + it.no, slipsHtml([it]))) ctx.toast("The browser blocked the print window. Allow pop-ups and try again.", true); }));
    acts.append(btn("Delete", "danger", async () => {
      if (!confirm("Delete this order for good?")) return;
      try { await ctx.api("/api/inbox/" + encodeURIComponent(it.key), { method: "DELETE" }); ctx.data.orders.splice(ctx.data.orders.indexOf(it), 1); sel.delete(it.key); ctx.redraw(); } catch (e) { ctx.toast(e.message, true); }
    }));

    const row = (k, v) => [h("dt", {}, k), h("dd", {}, v)];
    const items = Array.isArray(it.items) && it.items.length
      ? [...it.items.flatMap((i) => row(i.qty > 1 ? i.qty + " × item" : "Item", `${i.product}${i.color ? " · " + i.color : ""}${i.size ? " · size " + i.size : ""} · ${dkk(i.price * i.qty)} ${it.currency}`)),
         ...row("Shipping", `${dkk(it.shipping || 0)} ${it.currency}`), ...row("Order total", money(it))]
      : row("Item", `${it.product}${it.color ? " · " + it.color : ""}${it.size ? " · size " + it.size : ""} · ${dkk(it.price)} ${it.currency}`);
    const marks = [mailLine(ctx, it, "confirmation", it.mail, paid), mailLine(ctx, it, "shipping mail", it.shipMail, st === "sent" && !!it.tracking)].filter(Boolean);

    const ship = paid ? h("div", { class: "ord-ship" },
      h("input", { type: "text", id: "trk-" + it.key, class: "trk", maxlength: "40", placeholder: "package number", "aria-label": "Package number", value: it.tracking || "" }),
      h("button", { class: "btn small primary", type: "button", onclick: async (ev) => {
        const t = document.getElementById("trk-" + it.key).value.trim();
        if (t.length < 3) { ctx.toast("Write the package number first.", true); return; }
        if (!confirm(`Mark #${it.no} as sent with package number ${t} and mail it to ${it.email}?`)) return;
        const b = ev.currentTarget; b.disabled = true;
        try { const r = await post(ctx, it, "ship", { tracking: t, mail: true }); applyLocal(it, "sent"); it.tracking = t; it.shipMail = { ok: !!r.mail?.ok, at: new Date().toISOString(), ...(r.mail?.ok ? {} : { error: r.mail?.error }) };
          ctx.toast(r.mail?.ok ? "Saved. The customer got the mail." : "Saved, but the mail failed: " + (r.mail?.error || "?") + ". Press “Resend shipping mail”.", !r.mail?.ok); }
        catch (e) { ctx.toast(e.message, true); }
        ctx.redraw();
      } }, st === "sent" ? "UPDATE + MAIL" : "SENT + MAIL"),
      st !== "sent" ? h("button", { class: "linkbtn", type: "button", title: "Mark it sent without writing a number or mailing the customer", onclick: async () => { if (!confirm(`Mark #${it.no} as sent WITHOUT mailing the customer?`)) return; try { await post(ctx, it, "stage", { stage: "sent" }); applyLocal(it, "sent"); ctx.redraw(); } catch (e) { ctx.toast(e.message, true); } } }, "sent, no mail") : null) : null;

    const state = paid ? null : h("span", { class: "tag" }, it.status === "pending" ? "AWAITING PAYMENT" : it.status === "cancelled" || it.status === "expired" ? "NOT PAID" : "UNPAID");
    return h("div", { class: "card msg ord" + (paid && st === "sent" ? " done" : "") + (sel.has(it.key) ? " picked" : "") },
      h("div", { class: "top" },
        h("span", { class: "who" }, paid ? h("input", { type: "checkbox", class: "pick", checked: sel.has(it.key), "aria-label": "Select order " + (it.no || ""), onchange: (e) => { e.target.checked ? sel.add(it.key) : sel.delete(it.key); ctx.redraw(); } }) : null,
          it.no ? h("span", { class: "ono", title: "Order number" }, "#" + it.no) : null, it.name),
        h("span", {}, state, it.test ? h("span", { class: "tag test" }, "TEST") : null),
        h("span", { class: "when" }, ctx.fmt(it.at))),
      paid ? stepper(ctx, it) : null,
      h("dl", { class: "grid" }, ...items,
        ...row("Email", h("a", { href: "mailto:" + it.email }, it.email)),
        ...row("Phone", h("a", { href: "tel:" + String(it.phone).replace(/[^+0-9]/g, "") }, it.phone)),
        ...row("Address", `${it.street}, ${it.zip} ${it.city}, ${it.country}`),
        ...(paid ? row("Payment", it.intent ? h("a", { href: "https://dashboard.stripe.com/payments/" + encodeURIComponent(it.intent), target: "_blank", rel: "noopener" }, `${dkk((it.amount ?? it.price * 100) / 100)} ${it.currency} · open in Stripe`) : "Paid") : []),
        ...(it.late ? row("Note", "Paid after the item was released: check that it is still in stock.") : [])),
      ship, marks.length && ctx.data.mail !== false ? h("div", { class: "ord-marks" }, ...marks) : null, notesBox(ctx, it), acts);
  });
}
