// playlist.mag · Shop cart
//   - a liquid-glass basket button (shows once something is in the cart) and a floating menu that pops out of it (not a tab)
//   - the menu shows the cart, the total, and the ONE shipping fee of the order; the buy button carries the final price
//   - "Checkout" turns the same menu into the delivery form (EU countries only), then on to Stripe's payment page
// The cart is kept in localStorage (key "pm-cart") as [{ p: product id, s: size id, c: colour id, q: quantity }]. Prices and names always come from
// the shop's current product list, and the Worker re-checks everything (prices, stock, shipping fee, country) when the order is placed.
import { cleanOrder } from "./order.js";

export const EU = ["Austria", "Belgium", "Bulgaria", "Croatia", "Cyprus", "Czechia", "Denmark", "Estonia", "Finland", "France", "Germany", "Greece", "Hungary", "Ireland", "Italy", "Latvia", "Lithuania", "Luxembourg", "Malta", "Netherlands", "Poland", "Portugal", "Romania", "Slovakia", "Slovenia", "Spain", "Sweden"];
/** where we ship: the EU, and Norway (which has its own shipping fee) */
export const SHIP_TO = [...EU, "Norway"].sort((a, b) => a.localeCompare(b));
const KEY = "pm-cart", MAX_QTY = 10;

const el = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k in e && k !== "list" && k !== "style" && !k.includes("-")) e[k] = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return e;
};
const svg = (d, w = 26) => { const n = document.createElementNS("http://www.w3.org/2000/svg", "svg"); n.setAttribute("viewBox", "0 0 24 24"); n.setAttribute("width", w); n.setAttribute("height", w); n.setAttribute("aria-hidden", "true"); n.innerHTML = d; return n; };
const BASKET = '<path d="M3.2 8.6h17.6l-1.7 9.2a2 2 0 0 1-2 1.7H6.9a2 2 0 0 1-2-1.7Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M8 8.6 10.6 3.8M16 8.6 13.4 3.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M9 12.4v3.4M12 12.4v3.4M15 12.4v3.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>';

const TEST_SHIPPING = 2;          // DKK: the admin-only test item (1 DKK) ships for 2, so the payment is above Stripe's 2.50 DKK minimum
export function createCart({ products, fmt, sfx, apiBase, getStock, getShipping, getShipTime, getPayments, onRefresh }) {   // getShipping(country) -> the one fee of an order going there
  const onSizes = (p) => (p.sizes || []).filter((x) => x.on !== false), onColors = (p) => (p.colors || []).filter((x) => x.on !== false);
  const prodOf = (id) => products.find((p) => p.id === id);
  const stockOf = (p, s, c) => (p.track ? Number(getStock()[`${p.id}|${s || "x"}|${c || "x"}`]) || 0 : Infinity);
  const maxQty = (l) => { const p = prodOf(l.p); return p ? Math.min(MAX_QTY, stockOf(p, l.s, l.c)) : 0; };

  let lines = [], view = "cart", isOpen = false, busy = false, doneMsg = "", country = "Denmark";      // (the country picked at checkout decides the shipping fee)
  try { const raw = JSON.parse(localStorage.getItem(KEY) || "[]"); if (Array.isArray(raw)) lines = raw.filter((l) => l && typeof l.p === "string").map((l) => ({ p: l.p, s: l.s || "", c: l.c || "", q: Math.round(Number(l.q)) || 1 })); } catch { /* no storage */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(lines)); } catch { /* no storage */ } };
  /** drop what is no longer for sale, and cut quantities down to what is left */
  function tidy() {
    lines = lines.filter((l) => {
      const p = prodOf(l.p); if (!p) return false;
      if (onSizes(p).length && !onSizes(p).some((x) => x.id === l.s)) return false;
      if (onColors(p).length && !onColors(p).some((x) => x.id === l.c)) return false;
      l.q = Math.min(l.q, maxQty(l)); return l.q >= 1;
    });
    save();
  }

  const subtotal = () => lines.reduce((t, l) => t + prodOf(l.p).price * l.q, 0);
  const isTest = () => lines.some((l) => prodOf(l.p)?.test);
  const shipping = () => (!lines.length ? 0 : isTest() ? TEST_SHIPPING : Math.max(0, Math.round(Number(getShipping(country)) || 0)));
  const total = () => subtotal() + shipping();
  const count = () => lines.reduce((t, l) => t + l.q, 0);
  const shipText = () => (shipping() > 0 ? fmt(shipping()) : "Free");

  /* ---------- the basket button ---------- */
  const badge = el("span", { class: "cart-count", "aria-hidden": "true" });
  const btn = el("button", { class: "cart-btn", type: "button", "aria-label": "Cart", "aria-haspopup": "dialog", "aria-expanded": "false", onclick: () => (isOpen ? close() : openMenu()) }, el("i", { class: "cart-shine", "aria-hidden": "true" }), svg(BASKET), badge);
  /* ---------- the floating menu ---------- */
  const panel = el("div", { class: "cart-panel", role: "dialog", "aria-label": "Your cart", hidden: true });
  document.body.append(btn, panel);

  function openMenu(v) { if (!lines.length) return; if (v) view = v; else if (view === "done") view = "cart"; isOpen = true; panel.hidden = false; render(); requestAnimationFrame(() => panel.classList.add("on")); btn.setAttribute("aria-expanded", "true"); }
  function close() { isOpen = false; panel.classList.remove("on"); btn.setAttribute("aria-expanded", "false"); setTimeout(() => { if (!isOpen) panel.hidden = true; }, 380); if (view === "done") view = "cart"; render(); }
  addEventListener("pointerdown", (e) => { if (isOpen && !panel.contains(e.target) && !btn.contains(e.target) && !busy) close(); }, true);
  addEventListener("keydown", (e) => { if (isOpen && e.key === "Escape") { e.stopImmediatePropagation(); e.preventDefault(); sfx("tock"); close(); btn.focus(); } }, true);   // (before the shop closes its product page)
  addEventListener("pageshow", (e) => { if (e.persisted) { busy = false; render(); } });                                      // "back" from Stripe

  /** the admin's note under a piece (e.g. a longer delivery time), in the colour the admin picked */
  const noteOf = (p, cls = "cl-note") => (p.note && p.note.on && p.note.text ? el("p", { class: cls, style: /^#[0-9a-f]{6}$/i.test(p.note.color || "") ? "color:" + p.note.color : "" }, p.note.text) : null);
  /** the one delivery time of the shop (the admin can switch it off) */
  const etaOf = () => { const t = getShipTime && getShipTime(); return t && t.on !== false && t.text ? el("p", { class: "cart-eta" }, "Estimated delivery time: ", el("b", {}, t.text)) : null; };
  const thumbOf = (l) => { const p = prodOf(l.p), c = onColors(p).find((x) => x.id === l.c); return (c && c.img) || p.img; };
  const optText = (l) => { const p = prodOf(l.p), c = onColors(p).find((x) => x.id === l.c), s = onSizes(p).find((x) => x.id === l.s); return [c && c.name, s && "Size " + s.name].filter(Boolean).join(" · "); };

  function setQty(l, q) {
    const cap = maxQty(l);
    if (q > cap) { sfx("no"); note(cap >= MAX_QTY ? `At most ${MAX_QTY} of the same item per order.` : cap > 0 ? `Only ${cap} left.` : "Sold out."); return; }
    if (q < 1) { remove(l); return; }
    l.q = q; save(); sfx("tink"); render();
  }
  function remove(l) { lines.splice(lines.indexOf(l), 1); save(); sfx("tock"); if (!lines.length) { close(); } render(); }
  let noteEl = null;
  function note(msg) { if (noteEl) { noteEl.textContent = msg; noteEl.classList.remove("nudge"); void noteEl.offsetWidth; noteEl.classList.add("nudge"); } }

  /* ---------- cart view ---------- */
  function cartView() {
    noteEl = el("p", { class: "pp-note", role: "status" });
    const rows = lines.map((l) => {
      const p = prodOf(l.p), opt = optText(l);
      return el("li", { class: "cart-line" },
        el("img", { src: thumbOf(l), alt: "", draggable: false }),
        el("div", { class: "cl-main" }, el("b", {}, p.name), opt ? el("span", { class: "cl-opt" }, opt) : null,
          el("div", { class: "cl-qty" },
            el("button", { type: "button", "aria-label": "One less", onclick: () => setQty(l, l.q - 1) }, "−"), el("span", { "aria-live": "polite" }, String(l.q)),
            el("button", { type: "button", "aria-label": "One more", onclick: () => setQty(l, l.q + 1) }, "+"))),
        el("div", { class: "cl-price" }, el("b", {}, fmt(p.price * l.q)), el("button", { type: "button", class: "cl-x", "aria-label": "Remove " + p.name, onclick: () => remove(l) }, "Remove")),
        noteOf(p));
    });
    return [
      el("ul", { class: "cart-lines" }, rows),
      el("dl", { class: "cart-sum" },
        el("dt", {}, "Subtotal"), el("dd", {}, fmt(subtotal())),
        el("dt", {}, "Shipping", el("small", {}, (country === "Norway" ? "to Norway · " : "") + "one fee for the whole order")), el("dd", {}, shipText()),
        el("dt", { class: "tot" }, "Total"), el("dd", { class: "tot" }, fmt(total()))),
      etaOf(),
      el("p", { class: "cart-eu" }, `We ship within the EU, and to Norway (${fmt(getShipping("Norway"))} shipping there).`),
      noteEl,
      el("button", { class: "gbtn go", type: "button", onclick: () => { sfx("tock"); view = "checkout"; render(); } }, `Checkout · ${fmt(total())}`),
    ];
  }

  /* ---------- checkout view: delivery details, then Stripe ---------- */
  let sending = false;
  function checkoutView() {
    noteEl = el("p", { class: "pp-note", role: "status" });
    const f = (label, props) => el("label", {}, label, el("input", props));
    const sel = el("select", { name: "country", autocomplete: "country-name", "aria-label": "Country", onchange: () => { country = sel.value; sfx("tink"); refreshTotals(); } }, SHIP_TO.map((c) => el("option", { value: c, selected: c === country }, c)));
    const pay = getPayments();
    const submit = el("button", { class: "gbtn go", type: "submit" }, `${pay ? "Pay" : "Send order request"} · ${fmt(total())}`);
    const shipDd = el("dd", {}, shipText()), totDd = el("dd", { class: "tot" }, fmt(total()));
    const shipNote = () => `${shipping() > 0 ? `A shipping fee of ${fmt(shipping())}${country === "Norway" ? " (to Norway)" : ""} is added once to your whole order, however many items it has.` : "Shipping is free on this order."} We ship within the EU and to Norway.`;
    const notice = el("p", { class: "cart-ship" }, shipNote());
    function refreshTotals() { shipDd.textContent = shipText(); totDd.textContent = fmt(total()); notice.textContent = shipNote(); submit.textContent = `${pay ? "Pay" : "Send order request"} · ${fmt(total())}`; }
    const form = el("form", { class: "pp-form", novalidate: true, onsubmit: async (e) => {
      e.preventDefault(); if (sending) return;
      const v = Object.fromEntries(new FormData(form).entries());
      let order;
      try { order = { ...cleanOrder(v), items: lines.map((l) => ({ product: l.p, size: l.s, color: l.c, qty: l.q })) }; } catch (err) { sfx("no"); note(err.message); return; }
      sending = busy = true; submit.disabled = true; note(pay ? "One moment…" : "Sending…");
      try {
        let tok = ""; if (isTest()) { try { tok = localStorage.getItem("pm-admin-token") || ""; } catch { /* */ } }       // (only the admin-only test item needs the login)
        const r = await fetch(apiBase + "/api/order", { method: "POST", headers: tok ? { "content-type": "application/json", authorization: "Bearer " + tok } : { "content-type": "application/json" }, body: JSON.stringify(order) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error ? j.error[0].toUpperCase() + j.error.slice(1) + "." : "Something went wrong. Try again in a moment.");
        if (j.checkout) { sfx("sent"); note("Taking you to the secure payment…"); location.href = j.checkout; return; }     // Stripe: the items are held for 30 minutes while the buyer pays
        sfx("sent"); lines = []; save(); doneMsg = `Thank you, your order request${j.order ? " (order #" + j.order + ")" : ""} is in. Payments aren't switched on yet, so nothing was charged: we'll get in touch to finish it.`; view = "done"; sending = busy = false; render();
      } catch (err) {
        sfx("no"); sending = busy = false; submit.disabled = false;
        note(err.message === "Failed to fetch" ? "Can't reach the shop right now. Try again in a moment." : err.message);
        onRefresh();                                                   // something may have sold out or been switched off meanwhile
      }
    } },
      el("p", { class: "pp-label" }, "Delivery"),
      f("Full name", { name: "name", type: "text", maxLength: 60, autocomplete: "name", placeholder: "Your name, as on the parcel" }),
      f("Email", { name: "email", type: "email", maxLength: 100, autocomplete: "email", placeholder: "you@example.com" }),
      f("Phone number", { name: "phone", type: "tel", maxLength: 20, autocomplete: "tel", placeholder: "+45 12 34 56 78" }),
      f("Street and number", { name: "street", type: "text", maxLength: 80, autocomplete: "address-line1", placeholder: "Street 12, 2. th" }),
      el("div", { class: "row" }, f("Postcode", { name: "zip", type: "text", maxLength: 10, autocomplete: "postal-code", placeholder: "2100" }), f("City", { name: "city", type: "text", maxLength: 50, autocomplete: "address-level2", placeholder: "København" })),
      el("label", {}, "Country (EU or Norway)", sel),
      noteEl, submit);
    return [
      el("button", { class: "cart-back", type: "button", onclick: () => { if (busy) return; sfx("tink"); view = "cart"; render(); } }, el("span", { "aria-hidden": "true" }, "‹ "), "Cart"),
      el("dl", { class: "cart-sum compact" },
        el("dt", {}, `${count()} ${count() === 1 ? "item" : "items"}`), el("dd", {}, fmt(subtotal())),
        el("dt", {}, "Shipping"), shipDd,
        el("dt", { class: "tot" }, "Total"), totDd),
      ...lines.filter((l) => prodOf(l.p)?.note?.on && prodOf(l.p).note.text).map((l) => el("div", { class: "cart-note-line" }, el("b", {}, prodOf(l.p).name + (optText(l) ? " (" + optText(l) + ")" : "")), noteOf(prodOf(l.p), "cl-note"))),
      etaOf(),
      notice,
      form,
    ];
  }

  function doneView() { return [el("p", { class: "cart-done" }, doneMsg), el("button", { class: "gbtn", type: "button", onclick: () => { close(); } }, "Close")]; }

  function render() {
    if (!busy) tidy();
    const n = count();
    btn.classList.toggle("on", n > 0 || view === "done"); badge.textContent = n > 99 ? "99+" : String(n); badge.hidden = !n;
    btn.setAttribute("aria-label", n ? `Cart, ${n} ${n === 1 ? "item" : "items"}` : "Cart");
    if (!isOpen) return;
    if (!lines.length && view !== "done") { close(); return; }
    const title = view === "checkout" ? "Checkout" : view === "done" ? "Order sent" : "Your cart";
    const top = panel.querySelector(".cart-body")?.scrollTop || 0;
    panel.replaceChildren(
      el("div", { class: "cart-head" }, el("h2", {}, title), el("button", { type: "button", class: "cart-close", "aria-label": "Close", onclick: () => { sfx("tock"); close(); } }, "✕")),
      el("div", { class: "cart-body" }, view === "checkout" ? checkoutView() : view === "done" ? doneView() : cartView()));
    const body = panel.querySelector(".cart-body"); if (body && view !== "checkout") body.scrollTop = top;
  }

  /* ---------- what the shop page calls ---------- */
  function add(p, sizeId, colorId) {
    const probe = { p: p.id, s: sizeId || "", c: colorId || "", q: 0 };
    const have = lines.find((l) => l.p === probe.p && l.s === probe.s && l.c === probe.c), cap = maxQty(probe);
    if ((have ? have.q : 0) + 1 > cap) return { ok: false, msg: cap >= MAX_QTY ? `At most ${MAX_QTY} of the same item per order.` : cap > 0 ? `You already have all that are left (${cap}).` : "Sold out." };
    const wasEmpty = lines.length === 0;
    if (have) have.q++; else lines.push({ ...probe, q: 1 });
    save(); view = "cart";
    btn.classList.remove("bump"); void btn.offsetWidth; btn.classList.add("bump");
    render();
    if (wasEmpty) setTimeout(() => openMenu("cart"), 380);                // the first item: the menu pops out of the basket
    else if (isOpen) render();
    return { ok: true };
  }
  function clear() { lines = []; save(); render(); if (isOpen) close(); }
  tidy(); render();
  return { add, clear, open: () => openMenu("cart"), close, count, refresh: () => render() };
}
