// playlist.mag · Picture adjustments (levels + contrast), set per product in the admin and applied live here.
// The picture files are never changed: the browser just draws them through a filter.
//   adj = { bk: black point 0..90 (%), wh: white point 10..100 (%), g: midtones/gamma 0.2..3 (1 = unchanged), c: contrast 0.2..3 (1 = unchanged) }
export const NEUTRAL = Object.freeze({ bk: 0, wh: 100, g: 1, c: 1 });

const num = (v, d) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : d);
export const norm = (a) => ({ bk: num(a?.bk, 0), wh: num(a?.wh, 100), g: num(a?.g, 1), c: num(a?.c, 1) });
export const isNeutral = (a) => { const n = norm(a); return n.bk === 0 && n.wh === 100 && n.g === 1 && n.c === 1; };

let defs = null;
const made = new Set();
const NS = "http://www.w3.org/2000/svg";
function ensureDefs() {
  if (defs && defs.isConnected) return defs;
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("width", "0"); svg.setAttribute("height", "0"); svg.setAttribute("aria-hidden", "true");
  svg.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;pointer-events:none";
  defs = document.createElementNS(NS, "defs"); svg.append(defs);
  document.body.append(svg);
  made.clear();
  return defs;
}

/* the CSS filter for a set of numbers ("none" when nothing is changed); the SVG part does the levels, CSS contrast() the contrast */
export function filterFor(a) {
  if (isNeutral(a)) return "none";
  const { bk, wh, g, c } = norm(a);
  const lo = Math.min(bk, 90) / 100, hi = Math.max(wh, lo * 100 + 5) / 100;
  const id = `pmfx-${bk}-${wh}-${String(g).replace(".", "_")}`;
  const d = ensureDefs();
  if (!made.has(id) || !d.querySelector("#" + id)) {
    const slope = 1 / (hi - lo), icpt = -lo / (hi - lo), exp = 1 / Math.max(0.05, g);
    const f = document.createElementNS(NS, "filter");
    f.setAttribute("id", id); f.setAttribute("color-interpolation-filters", "sRGB");
    f.setAttribute("x", "0"); f.setAttribute("y", "0"); f.setAttribute("width", "100%"); f.setAttribute("height", "100%");
    const step = (fn) => {
      const t = document.createElementNS(NS, "feComponentTransfer");
      for (const ch of ["R", "G", "B"]) { const e = document.createElementNS(NS, "feFunc" + ch); for (const [k, v] of Object.entries(fn)) e.setAttribute(k, v); t.append(e); }
      return t;
    };
    f.append(step({ type: "linear", slope: slope.toFixed(5), intercept: icpt.toFixed(5) }));   // black point + white point
    if (g !== 1) f.append(step({ type: "gamma", amplitude: 1, exponent: exp.toFixed(5), offset: 0 })); // midtones
    d.append(f); made.add(id);
    while (d.childElementCount > 60) { made.delete(d.firstElementChild.id); d.firstElementChild.remove(); }   // dragging a slider makes many; forget the oldest
  }
  return `url(#${id})` + (c !== 1 ? ` contrast(${c})` : "");
}

/* put the adjustment on a picture element (an <img>, or any element with a background picture) */
export function fx(el, a) {
  if (!el) return el;
  const f = filterFor(a);
  el.style.filter = f === "none" ? "" : f;
  return el;
}
