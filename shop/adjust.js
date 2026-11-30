// playlist.mag · Photo adjustments (levels, contrast, saturation, vibrance), set per photo in the admin and applied live here.
// The picture files are never changed: the browser just draws them through a filter.
//   adj = { bk: black point 0..90 (%), wh: white point 10..100 (%), g: midtones/gamma 0.2..3 (1 = unchanged), c: contrast 0.2..3 (1 = unchanged),
//           sat: saturation -100..100 (0 = unchanged, -100 = black and white), vib: vibrance -100..100 (0 = unchanged) }
// Saturation moves every colour the same amount. Vibrance moves the dull colours more than the vivid ones (so skin and already-bright colours
// are not blown out): the filter measures how colourful each pixel is and blends a more (or less) saturated copy in by how dull the pixel is.
export const NEUTRAL = Object.freeze({ bk: 0, wh: 100, g: 1, c: 1, sat: 0, vib: 0 });

const num = (v, d) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : d);
export const norm = (a) => ({ bk: num(a?.bk, 0), wh: num(a?.wh, 100), g: num(a?.g, 1), c: num(a?.c, 1), sat: num(a?.sat, 0), vib: num(a?.vib, 0) });
export const isNeutral = (a) => { const n = norm(a); return n.bk === 0 && n.wh === 100 && n.g === 1 && n.c === 1 && n.sat === 0 && n.vib === 0; };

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
const mk = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); for (const k of kids) e.append(k); return e; };

/* vibrance: a saturated (or desaturated) copy, blended in by how dull (or how vivid) each pixel is */
function vibranceSteps(vib, base) {
  const a = vib / 100, up = a >= 0;
  const steps = [];
  // 1. "how colourful is this pixel": the squared differences between its channels, summed and square-rooted (0 = grey ... 1 = a pure colour)
  steps.push(mk("feColorMatrix", { in: base, type: "matrix", values: "0.5 -0.5 0 0 0.5  0 0.5 -0.5 0 0.5  -0.5 0 0.5 0 0.5  0 0 0 0 1", result: "pmd" }));
  steps.push(mk("feComposite", { in: "pmd", in2: "pmd", operator: "arithmetic", k1: 4, k2: -2, k3: -2, k4: 1, result: "pmsq" }));
  steps.push(mk("feColorMatrix", { in: "pmsq", type: "matrix", values: "0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.5 0.5 0.5 0 0", result: "pmsum" }));
  steps.push(mk("feComponentTransfer", { in: "pmsum", result: "pmcol" }, mk("feFuncA", { type: "gamma", amplitude: 1, exponent: 0.5, offset: 0 })));
  // 2. the weight: dull pixels for a boost, vivid pixels for a cut
  steps.push(mk("feComponentTransfer", { in: "pmcol", result: "pmw" }, mk("feFuncA", up ? { type: "linear", slope: -1, intercept: 1 } : { type: "linear", slope: 1, intercept: 0 })));
  // 3. the more (or less) saturated copy, kept only where the weight is
  steps.push(mk("feColorMatrix", { in: base, type: "saturate", values: (up ? 1 + a * 1.6 : 1 + a * 0.9).toFixed(3), result: "pms" }));
  steps.push(mk("feComposite", { in: "pms", in2: "pmw", operator: "in", result: "pmsw" }));
  steps.push(mk("feComposite", { in: "pmsw", in2: base, operator: "over" }));
  return steps;
}

/* the CSS filter for a set of numbers ("none" when nothing is changed); the SVG part does levels, saturation and vibrance, CSS contrast() the contrast */
export function filterFor(a) {
  if (isNeutral(a)) return "none";
  const { bk, wh, g, c, sat, vib } = norm(a);
  const lo = Math.min(bk, 90) / 100, hi = Math.max(wh, lo * 100 + 5) / 100;
  const id = "pmfx-" + [bk, wh, g, sat, vib].join("_").replace(/\./g, "p").replace(/-/g, "n");
  const needSvg = bk !== 0 || wh !== 100 || g !== 1 || sat !== 0 || vib !== 0;
  const d = needSvg ? ensureDefs() : null;
  if (needSvg && (!made.has(id) || !d.querySelector("#" + id))) {
    const slope = 1 / (hi - lo), icpt = -lo / (hi - lo), exp = 1 / Math.max(0.05, g);
    const f = mk("filter", { id, "color-interpolation-filters": "sRGB", x: 0, y: 0, width: "100%", height: "100%" });
    const step = (fn) => { const t = mk("feComponentTransfer"); for (const ch of ["R", "G", "B"]) t.append(mk("feFunc" + ch, fn)); return t; };
    if (bk !== 0 || wh !== 100) f.append(step({ type: "linear", slope: slope.toFixed(5), intercept: icpt.toFixed(5) }));   // black point + white point
    if (g !== 1) f.append(step({ type: "gamma", amplitude: 1, exponent: exp.toFixed(5), offset: 0 }));                       // midtones
    if (sat !== 0) f.append(mk("feColorMatrix", { type: "saturate", values: Math.max(0, 1 + sat / 100).toFixed(3) }));       // saturation
    if (vib !== 0) {                                                                                                         // vibrance works on the result of the steps above
      let base = "SourceGraphic";
      if (f.lastElementChild) { f.lastElementChild.setAttribute("result", "pmbase"); base = "pmbase"; }
      for (const st of vibranceSteps(vib, base)) f.append(st);
    }
    d.append(f); made.add(id);
    while (d.childElementCount > 60) { made.delete(d.firstElementChild.id); d.firstElementChild.remove(); }                // dragging a slider makes many; forget the oldest
  }
  return (needSvg ? `url(#${id})` : "") + (c !== 1 ? ` contrast(${c})` : "");
}

/* put the adjustment on a picture element (an <img>, or any element with a background picture) */
export function fx(el, a) {
  if (!el) return el;
  const f = filterFor(a).trim();
  el.style.filter = f === "none" ? "" : f;
  return el;
}
