// playlist.mag · Admin: things to print or save as PDF (a new window with a "Print / Save as PDF" button; the browser's print dialog does the rest).
//   orderListHtml  the order list as a table (what the Orders filter shows)
//   pickListHtml   what to take from the shelf: the totals per product / size / colour, and which orders they belong to
//   slipsHtml      one page per order: who it goes to, what is in it, the staff notes (use it as packing slip and address label)
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const dkk = (n) => Number(n || 0).toLocaleString("da-DK") + " DKK";
const when = (iso) => { try { return new Date(iso).toLocaleString("da-DK", { dateStyle: "medium", timeStyle: "short" }); } catch { return String(iso || ""); } };
export const STAGE_LABEL = { new: "Bought", printed: "Printed", packed: "Packed", sent: "Sent" };
const stageOf = (o) => (STAGE_LABEL[o.stage] ? o.stage : o.done ? "sent" : "new");
const itemsOf = (o) => (Array.isArray(o.items) && o.items.length ? o.items : [{ product: o.product, size: o.size, color: o.color, qty: 1, price: o.price }]);
const itemText = (i) => `${i.product}${i.color ? " · " + i.color : ""}${i.size ? " · size " + i.size : ""}`;
const state = (o) => (o.paid ? STAGE_LABEL[stageOf(o)] : o.status === "pending" ? "Awaiting payment" : "Not paid");

const CSS = `
*{box-sizing:border-box}body{margin:0;font:13px/1.45 Helvetica,Arial,sans-serif;color:#111;background:#eef0f3}
.bar{position:sticky;top:0;display:flex;gap:10px;align-items:center;padding:10px 16px;background:#2f4f86;color:#fff}
.bar b{flex:1;font-size:15px}.bar button{padding:7px 16px;border:0;border-radius:6px;font:700 14px Helvetica,Arial,sans-serif;cursor:pointer}
.bar .go{background:#fff;color:#2f4f86}.bar .x{background:transparent;color:#fff;border:1px solid #fff}
.sheet{max-width:1000px;margin:14px auto;background:#fff;padding:22px 26px;box-shadow:0 2px 10px rgba(0,0,0,.18)}
h1{font-size:20px;margin:0 0 2px}.sub{color:#555;margin:0 0 14px}
table{width:100%;border-collapse:collapse}th,td{padding:6px 8px;border-bottom:1px solid #d6dbe3;text-align:left;vertical-align:top}
th{font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:#555;border-bottom:2px solid #222}
td.n,th.n{text-align:right;white-space:nowrap}.no{font-weight:700;white-space:nowrap}.small{font-size:11px;color:#555}
.slip{page-break-after:always;break-after:page;min-height:250mm}.slip:last-child{page-break-after:auto;break-after:auto}
.slip h2{font-size:26px;margin:0}.slip .meta{color:#555;margin:2px 0 16px}
.ship{border:2px solid #111;border-radius:6px;padding:14px 18px;margin:0 0 16px;font-size:20px;line-height:1.35}
.ship small{display:block;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#555;margin-bottom:4px}
.box{display:inline-block;width:13px;height:13px;border:1.5px solid #111;margin-right:8px;vertical-align:-2px}
.notes{border:1px dashed #888;border-radius:6px;padding:8px 12px;margin-top:14px}.notes b{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#555}
.tot td{border-top:2px solid #222;font-weight:700}
@media print{body{background:#fff}.bar{display:none}.sheet{max-width:none;margin:0;padding:0;box-shadow:none}.slip{min-height:0}tr{page-break-inside:avoid}}
@page{margin:12mm}
`;

/** opens a window with the document and a print button (returns false when the browser blocked the window) */
export function printDoc(title, body) {
  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.open();
  w.document.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>
<div class="bar"><b>${esc(title)}</b><button class="go" onclick="window.print()">Print / Save as PDF</button><button class="x" onclick="window.close()">Close</button></div>
<div class="sheet">${body}</div></body></html>`);
  w.document.close();
  return true;
}

export function orderListHtml(orders, label) {
  const rows = orders.map((o) => `<tr>
<td class="no">${o.no ? "#" + esc(o.no) : ""}</td><td>${esc(when(o.at))}</td>
<td><b>${esc(o.name)}</b><br><span class="small">${esc(o.street)}, ${esc(o.zip)} ${esc(o.city)}, ${esc(o.country)}<br>${esc(o.phone)} · ${esc(o.email)}</span></td>
<td>${itemsOf(o).map((i) => `${i.qty > 1 ? esc(i.qty) + "× " : ""}${esc(itemText(i))}`).join("<br>")}</td>
<td class="n">${esc(dkk(o.total ?? o.price))}</td><td>${esc(state(o))}${o.tracking ? `<br><span class="small">${esc(o.tracking)}</span>` : ""}</td>
<td class="small">${(o.notes || []).map((n) => `${esc(n.by)}: ${esc(n.text)}`).join("<br>")}</td></tr>`).join("");
  return `<h1>Orders${label ? " · " + esc(label) : ""}</h1><p class="sub">${orders.length} order${orders.length === 1 ? "" : "s"} · printed ${esc(when(new Date().toISOString()))}</p>
<table><thead><tr><th>#</th><th>Date</th><th>Customer</th><th>Items</th><th class="n">Total</th><th>Status</th><th>Notes</th></tr></thead><tbody>${rows || `<tr><td colspan="7">No orders.</td></tr>`}</tbody></table>`;
}

export function pickListHtml(orders, label) {
  const lines = new Map();
  for (const o of orders) for (const i of itemsOf(o)) {
    const k = itemText(i), l = lines.get(k) || { text: k, qty: 0, nos: [] };
    l.qty += Number(i.qty) || 1; l.nos.push(o.no ? "#" + o.no : "?"); lines.set(k, l);
  }
  const list = [...lines.values()].sort((a, b) => a.text.localeCompare(b.text));
  const total = list.reduce((t, l) => t + l.qty, 0);
  const rows = list.map((l) => `<tr><td><span class="box"></span>${esc(l.text)}</td><td class="n"><b>${esc(l.qty)}</b></td><td class="small">${esc(l.nos.join(", "))}</td></tr>`).join("");
  return `<h1>Pick list${label ? " · " + esc(label) : ""}</h1><p class="sub">${orders.length} order${orders.length === 1 ? "" : "s"}, ${total} piece${total === 1 ? "" : "s"} · printed ${esc(when(new Date().toISOString()))}</p>
<table><thead><tr><th>Item</th><th class="n">Pieces</th><th>Orders</th></tr></thead><tbody>${rows || `<tr><td colspan="3">Nothing to pick.</td></tr>`}
${list.length ? `<tr class="tot"><td>Total</td><td class="n">${esc(total)}</td><td></td></tr>` : ""}</tbody></table>`;
}

export function slipsHtml(orders) {
  return orders.map((o) => {
    const its = itemsOf(o);
    const rows = its.map((i) => `<tr><td><span class="box"></span>${esc(itemText(i))}</td><td class="n">${esc(i.qty || 1)}</td><td class="n">${esc(dkk((Number(i.price) || 0) * (i.qty || 1)))}</td></tr>`).join("");
    const notes = (o.notes || []).length ? `<div class="notes"><b>Notes</b><br>${o.notes.map((n) => `${esc(n.by)}: ${esc(n.text)}`).join("<br>")}</div>` : "";
    return `<section class="slip"><h2>ORDER ${o.no ? "#" + esc(o.no) : ""}</h2><p class="meta">${esc(when(o.at))} · ${esc(state(o))}</p>
<div class="ship"><small>Ship to</small><b>${esc(o.name)}</b><br>${esc(o.street)}<br>${esc(o.zip)} ${esc(o.city)}<br>${esc(o.country)}</div>
<p>${esc(o.phone)} · ${esc(o.email)}</p>
<table><thead><tr><th>Item</th><th class="n">Qty</th><th class="n">Price</th></tr></thead><tbody>${rows}
${Number(o.shipping) > 0 ? `<tr><td>Shipping</td><td class="n">1</td><td class="n">${esc(dkk(o.shipping))}</td></tr>` : ""}
<tr class="tot"><td>Total</td><td></td><td class="n">${esc(dkk(o.total ?? o.price))}</td></tr></tbody></table>${notes}</section>`;
  }).join("") || "<p>No orders.</p>";
}
