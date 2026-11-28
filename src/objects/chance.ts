// Objects for chance: uncertainty, probability, Bayes. See README.md in this folder.
// (The `coin` lives in choice.ts but belongs to this category too.)
import { arrow } from "../primitives.ts";
import { spline } from "../geom.ts";
import { text } from "../text.ts";
import {
  type Kit, type ObjOpts, type Vec, type Stroke, Figure, Group, add, and, blot, closedStroke, define, ellipse, ellipsePts, fig,
  insideEllipse, insidePoly, insideRect, lit, not, place, ring, rot, scale, seg, segs, shadeIn, stroke, v,
} from "./kit.ts";

// ---------------------------------------------------------------- local helpers

/** Cut away the parts of a figure's strokes that fall inside a region (design units). */
function clip(s: Kit, f: Figure, inside: (p: Vec) => boolean): Figure {
  const out: Stroke[] = [];
  for (const st of f.strokes) {
    let run: Stroke["pts"] = [];
    const flush = () => { if (run.length > 2) out.push({ ...st, pts: run }); run = []; };
    for (const q of st.pts) { if (inside(v(q.x / s.k, q.y / s.k))) flush(); else run.push(q); }
    flush();
  }
  return new Figure(out);
}

/** A cast shadow on the ground, kept out from under the object's own silhouette. */
function castShadow(s: Kit, c: Vec, rx: number, ry: number, exclude: (p: Vec) => boolean, tone = 1) {
  return shadeIn(s, and(insideEllipse(c, rx, ry), not(exclude)), [c.x - rx, c.y - ry, 2 * rx, 2 * ry], {
    angle: 0, spacing: 1.5, alpha: 0.7, tone: (p) => tone * (1 - (((p.x - c.x) / rx) ** 2 + ((p.y - c.y) / ry) ** 2) ** 0.8),
  });
}

/** Scene-coordinate handle: design point -> scene point for an object centred on c. */
const toScene = (s: Kit, c: Vec) => (p: Vec) => v(c.x + p.x * s.k, c.y + p.y * s.k);

const lerp2 = (a: Vec, b: Vec, t: number) => v(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
/** Points along a closed polygon every `step` design units (so a spline through them keeps straight sides). */
const densify = (pts: Vec[], step = 2, open = false): Vec[] => pts.flatMap((a, i) => {
  if (open && i === pts.length - 1) return [a];
  const b = pts[(i + 1) % pts.length];
  const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / step));
  return Array.from({ length: n }, (_, j) => lerp2(a, b, j / n));
});
const circlePts = (c: Vec, r: number, n = 28) => ellipsePts(c, r, r, 0, Math.PI * 2, n).slice(0, n);

/** A round ball lit from the upper left: outline + hatching (dark = filled ball, light = empty). */
function ball(s: Kit, c: Vec, r: number, dark: boolean): Stroke[] {
  const out: Stroke[] = [ring(s, c, r, { width: s.w * 0.7 })];
  const tone = dark ? (p: Vec) => Math.max(0, 0.75 + 0.6 * lit(c, r)(p) - (Math.hypot(p.x - c.x + r * 0.4, p.y - c.y + r * 0.4) < r * 0.28 ? 1 : 0))
    : (p: Vec) => Math.max(0, lit(c, r)(p) - 0.45) * 1.6;
  out.push(...shadeIn(s, insideEllipse(c, r * 0.94, r * 0.94), [c.x - r, c.y - r, 2 * r, 2 * r], { tone, spacing: dark ? 0.75 : 1.1, cross: dark, width: Math.max(0.6, s.w * 0.35) }).strokes);
  return out;
}

// ---------------------------------------------------------------- dice

const PIPS: Record<number, [number, number][]> = {
  1: [[0.5, 0.5]],
  2: [[0.26, 0.26], [0.74, 0.74]],
  3: [[0.26, 0.26], [0.5, 0.5], [0.74, 0.74]],
  4: [[0.26, 0.26], [0.74, 0.26], [0.26, 0.74], [0.74, 0.74]],
  5: [[0.26, 0.26], [0.74, 0.26], [0.5, 0.5], [0.26, 0.74], [0.74, 0.74]],
  6: [[0.26, 0.24], [0.26, 0.5], [0.26, 0.76], [0.74, 0.24], [0.74, 0.5], [0.74, 0.76]],
};

/** Two faces adjacent to `top` (opposite faces sum to 7). */
function sides(top: number): [number, number] {
  const ok = [1, 2, 3, 4, 5, 6].filter((x) => x !== top && x !== 7 - top);
  const a = ok[0];
  const b = ok.find((x) => x !== a && x !== 7 - a)!;
  return [a, b];
}

/**
 * Geometry and strokes of one cube die. `c` = centre of its top face, `h` = half
 * the side in plan, `theta` = turn about the vertical (0..pi/2, exclusive).
 */
function cube(s: Kit, c: Vec, h: number, theta: number, vals: [number, number, number]) {
  const H = 2 * h * 0.86;
  const q = [v(-1, -1), v(1, -1), v(1, 1), v(-1, 1)].map((p) => { const r = rot(p, theta); return v(c.x + r.x * h, c.y + r.y * h * 0.5); });
  const by = (f: (p: Vec) => number, best: (a: number, b: number) => boolean) => q.reduce((a, b) => (best(f(b), f(a)) ? b : a));
  const F = by((p) => p.y, (a, b) => a > b), B = by((p) => p.y, (a, b) => a < b);
  const L = by((p) => p.x, (a, b) => a < b), Rr = by((p) => p.x, (a, b) => a > b);
  const dn = (p: Vec) => v(p.x, p.y + H);
  const top = (a: number, b: number) => add(L, add(mulv(sub2(B, L), a), mulv(sub2(F, L), b)));
  const left = (a: number, b: number) => add(L, add(mulv(sub2(F, L), a), v(0, H * b)));
  const right = (a: number, b: number) => add(F, add(mulv(sub2(Rr, F), a), v(0, H * b)));
  const sil = [L, B, Rr, dn(Rr), dn(F), dn(L)];
  // edges, with a small rounding of the corners as on a real die
  const body = fig(
    ...segs(s, [L, B, Rr], { width: s.w * 0.95 }),
    ...segs(s, [L, F, Rr], { width: s.w * 0.85 }),
    seg(s, L, dn(L)), seg(s, F, dn(F), { width: s.w * 0.85 }), seg(s, Rr, dn(Rr), { width: s.w * 1.05 }),
    seg(s, dn(L), dn(F), { width: s.w * 1.05 }), seg(s, dn(F), dn(Rr), { width: s.w * 1.15 }),
  );
  const pipR = 0.095;
  const faces = [top, left, right];
  const pipPolys: Vec[][] = [];
  const pipStrokes: Stroke[] = [];
  faces.forEach((f, i) => {
    for (const [a, b] of PIPS[vals[i]]) {
      const poly = Array.from({ length: 18 }, (_, j) => { const t = (j / 18) * Math.PI * 2; return f(a + pipR * Math.cos(t), b + pipR * Math.sin(t)); });
      pipPolys.push(poly);
      pipStrokes.push(closedStroke(s, poly, { width: s.w * 0.5, wobble: 0.1 }));
      const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
      const x0 = Math.min(...xs), y0 = Math.min(...ys);
      pipStrokes.push(...shadeIn(s, insidePoly(poly), [x0, y0, Math.max(...xs) - x0, Math.max(...ys) - y0], { tone: 1, spacing: 0.6, width: s.w * 0.45, angle: -0.4, cross: true }).strokes);
    }
  });
  const inPip = (p: Vec) => pipPolys.some((poly) => inPoly2(p, poly, 1.2));
  const leftPoly = [L, F, dn(F), dn(L)], rightPoly = [F, Rr, dn(Rr), dn(F)];
  const shade = fig(
    shadeIn(s, and(insidePoly(leftPoly), not(inPip)), bboxOf(leftPoly), { tone: (p) => 0.12 + 0.3 * ((p.y - L.y) / (H + h)), spacing: 1.7 }),
    shadeIn(s, and(insidePoly(rightPoly), not(inPip)), bboxOf(rightPoly), { tone: (p) => 0.45 + 0.45 * ((p.y - F.y) / H), spacing: 1.5, cross: false }),
    shadeIn(s, and(insidePoly(rightPoly), not(inPip), (p) => p.y - F.y - (p.x - F.x) * ((Rr.y - F.y) / (Rr.x - F.x)) > H * 0.62), bboxOf(rightPoly), { tone: 0.8, spacing: 1.6, angle: 0.5 }),
  );
  return { body, pips: new Figure(pipStrokes), shade, sil, F, B, L, Rr, H, topC: c };
}
const mulv = (a: Vec, k: number) => v(a.x * k, a.y * k);
const sub2 = (a: Vec, b: Vec) => v(a.x - b.x, a.y - b.y);
const bboxOf = (poly: Vec[]): [number, number, number, number] => {
  const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  return [x0 - 1, y0 - 1, Math.max(...xs) - x0 + 2, Math.max(...ys) - y0 + 2];
};
/** Point in polygon, with the polygon grown by `grow` about its centroid. */
function inPoly2(p: Vec, poly: Vec[], grow: number) {
  const cx = poly.reduce((a, q) => a + q.x, 0) / poly.length, cy = poly.reduce((a, q) => a + q.y, 0) / poly.length;
  const g = poly.map((q) => { const d = Math.hypot(q.x - cx, q.y - cy) || 1; return v(q.x + ((q.x - cx) / d) * grow, q.y + ((q.y - cy) / d) * grow); });
  return insidePoly(g)(p);
}

/**
 * A six-sided die in three-quarter view, pips on the three visible faces,
 * light from the upper left. `value` (1..6) is the top face; the side faces
 * follow (opposite faces sum to 7). `turn` (0..1) turns it about the vertical.
 * Parts: body, pips, shade, shadow. Handle: `top` = scene point at the centre of the top face.
 */
export const die = define({
  key: "die", category: "chance", tr: "zar", en: "die",
  use: "a single random outcome, rolling a die, 1/6 probabilities",
  parts: ["body", "pips", "shade", "shadow"],
}, (c: Vec, o: ObjOpts & { value?: number; turn?: number } = {}) => {
  const s = scale(o, 160);
  const val = Math.max(1, Math.min(6, Math.round(o.value ?? 5)));
  const [a, b] = sides(val);
  const theta = 0.35 + 0.85 * (o.turn ?? 0.42);
  const d = cube(s, v(0, -25), 29, theta, [val, a, b]);
  const bottomY = Math.max(d.F.y, d.L.y, d.Rr.y) + d.H;
  const shadow = castShadow(s, v(d.F.x + 18, bottomY - 4), 44, 7, insidePoly(d.sil), 0.9);
  return Object.assign(place(c, { body: d.body, pips: d.pips, shade: d.shade, shadow }), { value: val, top: toScene(s, c)(d.topC) });
});

/**
 * A pair of dice, as just thrown: one turned more than the other. `values`
 * gives the two top faces. Parts: dice (outlines), pips, shade, shadow.
 * Handles: `values`, `tops` (scene points of the two top-face centres).
 */
export const dice = define({
  key: "dice", category: "chance", tr: "zar çifti", en: "pair of dice",
  use: "sums of random variables, two-dice distributions, gambling, joint outcomes",
  parts: ["dice", "pips", "shade", "shadow"],
}, (c: Vec, o: ObjOpts & { values?: [number, number] } = {}) => {
  const s = scale(o, 160);
  const vals = (o.values ?? [3, 5]).map((x) => Math.max(1, Math.min(6, Math.round(x))));
  const one = cube(s, v(-36, -30), 25, 0.55, [vals[0], ...sides(vals[0])]);
  const two = cube(s, v(38, -17), 25, 1.05, [vals[1], ...sides(vals[1]).reverse() as [number, number]]);
  const inTwo = insidePoly(two.sil);
  const bottom = (d: typeof one) => Math.max(d.F.y, d.L.y, d.Rr.y) + d.H;
  const either = (p: Vec) => insidePoly(one.sil)(p) || inTwo(p);
  const shadow = fig(
    castShadow(s, v(one.F.x + 16, bottom(one) - 4), 36, 6, either, 0.85),
    castShadow(s, v(two.F.x + 16, bottom(two) - 4), 36, 6, either, 0.9),
  );
  return Object.assign(place(c, {
    dice: fig(clip(s, one.body, inTwo), two.body),
    pips: fig(clip(s, one.pips, inTwo), two.pips),
    shade: fig(clip(s, one.shade, inTwo), two.shade),
    shadow,
  }), { values: vals, tops: [toScene(s, c)(one.topC), toScene(s, c)(two.topC)] });
});

// ---------------------------------------------------------------- urn

/**
 * A glass urn (a stoppered apothecary jar) holding coloured balls: filled
 * (hatched dark) and empty (outline) ones, the classic "draw a ball" picture.
 * `balls: [filled, empty]` (default [6, 5], up to ~20 in all). Parts: jar, lid,
 * shade, empty, full. Handles: `centres` (scene points of every ball) and `isFull`.
 */
export const urn = define({
  key: "urn", category: "chance", tr: "torba / kavanoz içinde toplar", en: "urn of balls",
  use: "drawing balls from an urn, sampling, base rates, Bayes with colored balls",
  parts: ["jar", "lid", "shade", "empty", "full"],
}, (c: Vec, o: ObjOpts & { balls?: [number, number] } = {}) => {
  const s = scale(o, 240);
  const [nf, ne] = o.balls ?? [6, 5];
  const prof = [v(26, -31), v(25, -27), v(31, -19), v(37, -11), v(38, -2), v(38, 34), v(36, 41), v(32, 44)];
  const mirror = (ps: Vec[]) => ps.map((p) => v(-p.x, p.y));
  const baseC = v(0, 44), baseRx = 32, baseRy = 6.5;
  // inside of the jar (for shading and packing)
  const halfW = (y: number) => {
    if (y < -27) return 24;
    for (let i = 0; i < prof.length - 1; i++) if (y >= prof[i].y && y <= prof[i + 1].y) return prof[i].x + ((y - prof[i].y) / (prof[i + 1].y - prof[i].y)) * (prof[i + 1].x - prof[i].x);
    return 30;
  };
  const inJar = (p: Vec) => p.y > -31 && (p.y < 44 ? Math.abs(p.x) < halfW(p.y) : insideEllipse(baseC, baseRx, baseRy)(p));
  const jar = fig(
    stroke(s, [...mirror(prof).reverse()].slice(0)),
    stroke(s, prof, { width: s.w * 1.1 }),
    stroke(s, ellipsePts(baseC, baseRx, baseRy, Math.PI, 0, 24).reverse(), { width: s.w * 1.05 }),
    stroke(s, ellipsePts(baseC, baseRx, baseRy, Math.PI, Math.PI * 2, 24), { width: s.w * 0.4, alpha: 0.45 }),
    // a lip just under the stopper
    stroke(s, ellipsePts(v(0, -29.5), 25.3, 4.4, 0.05, Math.PI - 0.05, 20), { width: s.w * 0.55, alpha: 0.85 }),
  );
  // the stopper: a flat disc with a domed top and a knob
  const lid = fig(
    ellipse(s, v(0, -37), 29, 5.4, { width: s.w * 0.9 }),
    seg(s, v(-29, -37), v(-29, -34), { width: s.w * 0.8 }), seg(s, v(29, -37), v(29, -34), { width: s.w * 0.9 }),
    stroke(s, ellipsePts(v(0, -34), 29, 5.4, Math.PI, 0, 20).reverse(), { width: s.w * 0.9 }),
    stroke(s, [v(-22, -39.5), v(-15, -44), v(-6, -46.5), v(0, -47), v(6, -46.5), v(15, -44), v(22, -39.5)], { width: s.w * 0.85 }),
    stroke(s, [v(-2.6, -46.8), v(-2, -49.5)], { width: s.w * 0.7 }), stroke(s, [v(2.6, -46.8), v(2, -49.5)], { width: s.w * 0.7 }),
    ring(s, v(0, -53), 4, { width: s.w * 0.8 }),
    shadeIn(s, and(insideEllipse(v(0, -53), 3.6, 3.6), (p) => p.x + p.y + 53 > 0.5), [-4, -57, 8, 8], { tone: 1, spacing: 0.7 }),
    shadeIn(s, (p) => Math.abs(p.x) < 28.6 && p.y > -37 + 5.4 * Math.sqrt(Math.max(0, 1 - (p.x / 29) ** 2)) + 0.5 && p.y < -34 + 5.4 * Math.sqrt(Math.max(0, 1 - (p.x / 29) ** 2)) - 0.4, [-29, -38, 58, 10], { tone: (p) => 0.2 + (p.x + 29) / 58, spacing: 1.0, angle: Math.PI / 2 }),
    shadeIn(s, and((p) => p.y < -39.5 + 0.0 && p.y > -47 + 7.5 * (p.x / 22) ** 2 + 0.6, (p) => p.x > 2), [0, -47.5, 23, 9], { tone: (p) => p.x / 22 + 0.1, spacing: 1.1 }),
  );
  // pack balls bottom-up in staggered rows
  const r = 6.2, step = 13.2;
  const spots: Vec[] = [];
  for (let row = 0; row < 8 && spots.length < nf + ne; row++) {
    const y = 45 - r - row * step * 0.87;
    const odd = row % 2 === 1;
    const xs: number[] = [];
    for (let j = -3; j <= 3; j++) xs.push((j + (odd ? 0.5 : 0)) * step);
    xs.sort((a, b) => Math.abs(a) - Math.abs(b));
    for (const x of xs) if (Math.abs(x) + r < halfW(y - r * 0.6) - 1.5 && spots.length < nf + ne) spots.push(v(x + s.R.range(-0.3, 0.3), y + s.R.range(-0.3, 0.3)));
  }
  const order = spots.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(s.R() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const isFull = spots.map(() => false);
  order.slice(0, nf).forEach((i) => (isFull[i] = true));
  const inBall = (p: Vec) => spots.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < r + 0.8);
  const shade = fig(
    // glass: a dark band down the right wall, two highlights on the left
    shadeIn(s, and(inJar, not(inBall), (p) => p.x > halfW(p.y) - 6.5 && p.y > -30), [0, -31, 40, 80], { tone: (p) => 0.35 + (p.x - halfW(p.y) + 6.5) / 9, spacing: 1.4 }),
    stroke(s, [v(-31, -6), v(-32.5, 10), v(-32, 28)], { width: s.w * 0.45, alpha: 0.6 }),
    stroke(s, [v(-27, -12), v(-28, -2)], { width: s.w * 0.35, alpha: 0.5 }),
  );
  const empty = fig(...spots.flatMap((p, i) => (isFull[i] ? [] : ball(s, p, r, false))));
  const full = fig(...spots.flatMap((p, i) => (isFull[i] ? ball(s, p, r, true) : [])));
  return Object.assign(place(c, { jar: clip(s, jar, inBall), lid, shade, empty, full }), { centres: spots.map(toScene(s, c)), isFull });
});

// ---------------------------------------------------------------- belief bars

/**
 * Belief bars: a small histogram of hypotheses, each bar a little block with
 * a hatched fill, for showing a prior or posterior in a Bayes update.
 * `values` (any scale; default [0.1, 0.3, 0.4, 0.15, 0.05]), `max` (value of a
 * full-height bar; default the largest value), `labels` (optional strings under
 * the bars). Parts: axis, frame, fill, shade (+ labels if given). Handles:
 * `fills[i]` (the hatched fill of bar i: `drawTo(bb.fills[i], f)` grows it from
 * the base), `frames[i]`, `top(i)` (scene point above bar i), `values`.
 */
export const beliefBars = define({
  key: "belief-bars", category: "chance", tr: "inanç çubukları", en: "belief bars",
  use: "prior and posterior over hypotheses, Bayes updates, a probability distribution",
  parts: ["axis", "frame", "fill", "shade", "labels"],
}, (c: Vec, o: ObjOpts & { values?: number[]; max?: number; labels?: string[] } = {}) => {
  const s = scale(o, 200);
  const vals = o.values ?? [0.1, 0.3, 0.4, 0.15, 0.05];
  const n = vals.length;
  const mx = o.max ?? Math.max(...vals, 1e-9);
  const W = 120, x0 = -W / 2, base = 42, Hmax = 80;
  const slot = W / n, bw = Math.min(22, slot * 0.6), dx = Math.min(5, bw * 0.25), dy = -dx * 0.75;
  const axis = fig(
    seg(s, v(x0 - 4, base), v(-x0 + 6, base), { width: s.w * 1.1 }),
    ...vals.map((_, i) => seg(s, v(x0 + slot * (i + 0.5), base), v(x0 + slot * (i + 0.5), base + 3.5), { width: s.w * 0.6 })),
  );
  const frames: Figure[] = [], fills: Figure[] = [], shades: Figure[] = [];
  vals.forEach((val, i) => {
    const h = Math.max(0, Math.min(1, val / mx)) * Hmax;
    const xl = x0 + slot * (i + 0.5) - bw / 2, xr = xl + bw, yt = base - h;
    if (h < 0.5) { frames.push(new Figure([])); fills.push(new Figure([])); shades.push(new Figure([])); return; }
    frames.push(fig(
      seg(s, v(xl, base), v(xl, yt)), seg(s, v(xl, yt), v(xr, yt)), seg(s, v(xr, base), v(xr, yt), { width: s.w * 1.05 }),
      seg(s, v(xl, yt), v(xl + dx, yt + dy), { width: s.w * 0.7 }), seg(s, v(xl + dx, yt + dy), v(xr + dx, yt + dy), { width: s.w * 0.7 }),
      seg(s, v(xr, yt), v(xr + dx, yt + dy), { width: s.w * 0.7 }), seg(s, v(xr + dx, yt + dy), v(xr + dx, base + dy), { width: s.w * 0.8 }),
    ));
    fills.push(shadeIn(s, insideRect(xl + 1.2, yt + 1.4, bw - 2.4, h - 1.6), [xl, yt, bw, h], { angle: Math.PI, spacing: 1.9, tone: 1, curl: 0.02, alpha: 0.9 }));
    const side = [v(xr, yt), v(xr + dx, yt + dy), v(xr + dx, base + dy), v(xr, base)];
    shades.push(shadeIn(s, insidePoly(side), bboxOf(side), { tone: 1, spacing: 1.1, angle: -1.2, cross: true }));
  });
  const parts: Record<string, Figure | Group> = { axis, frame: new Group(frames), fill: new Group(fills), shade: new Group(shades) };
  if (o.labels) {
    const k = s.k;
    parts.labels = new Group(o.labels.slice(0, n).map((t, i) => text(t, { size: 7.5 * k, font: "mono", align: "center", color: o.color }).at((x0 + slot * (i + 0.5)) * k, (base + 12) * k)));
  }
  const g = place(c, parts);
  return Object.assign(g, {
    fills, frames, values: vals,
    top: (i: number) => toScene(s, c)(v(x0 + slot * (i + 0.5), base - Math.max(0, Math.min(1, vals[i] / mx)) * Hmax - 6)),
  });
});

// ---------------------------------------------------------------- cards

type Suit = "spade" | "heart" | "diamond" | "club";
const heartPts = (n = 44) => Array.from({ length: n }, (_, i) => {
  const t = (i / n) * Math.PI * 2;
  return v((16 * Math.sin(t) ** 3) / 16, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 16 + 0.12);
});
/** Suit shape in unit space (about -1..1), y down, pointing up. */
function suitShape(suit: Suit): { outlines: Vec[][]; closed: boolean[]; inside: (u: Vec) => boolean } {
  if (suit === "heart") { const h = heartPts(); return { outlines: [h], closed: [true], inside: insidePoly(h) }; }
  if (suit === "spade") {
    const h = heartPts().map((p) => v(p.x, -p.y - 0.15));
    const stem = [v(0, 0.35), v(0.12, 0.75), v(0.4, 1.0), v(-0.4, 1.0), v(-0.12, 0.75)];
    return { outlines: [h, stem], closed: [true, true], inside: (u) => insidePoly(h)(u) || insidePoly(stem)(u) };
  }
  if (suit === "diamond") {
    const d: Vec[] = [];
    const cs = [v(0, -1.05), v(0.72, 0), v(0, 1.05), v(-0.72, 0)];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 8; j++) { const t = j / 8; const a = cs[i], b = cs[(i + 1) % 4]; const m = lerp2(a, b, t); const bow = Math.sin(t * Math.PI) * 0.07; d.push(v(m.x - Math.sign(m.x) * bow, m.y - Math.sign(m.y) * bow)); }
    return { outlines: [d], closed: [true], inside: insidePoly(d) };
  }
  const cc = [v(0, -0.5), v(-0.47, 0.12), v(0.47, 0.12)], cr = 0.42;
  const stem = [v(0, 0.1), v(0.12, 0.72), v(0.42, 1.0), v(-0.42, 1.0), v(-0.12, 0.72)];
  const inC = (u: Vec) => cc.some((q) => Math.hypot(u.x - q.x, u.y - q.y) < cr);
  // each lobe outline is an arc: rotate so it starts at a gap
  const arcs = cc.map((_, i) => {
    const full = circlePts(cc[i], cr, 36);
    const k = full.findIndex((p, j) => cc.some((r) => r !== cc[i] && Math.hypot(p.x - r.x, p.y - r.y) < cr * 0.98) && !cc.some((r) => r !== cc[i] && Math.hypot(full[(j + 1) % 36].x - r.x, full[(j + 1) % 36].y - r.y) < cr * 0.98));
    const rolled = [...full.slice(k + 1), ...full.slice(0, k + 1)];
    return rolled.filter((p) => !cc.some((r) => r !== cc[i] && Math.hypot(p.x - r.x, p.y - r.y) < cr * 0.98) && !insidePoly(stem)(p));
  });
  const stemOpen = [v(0.06, 0.45), v(0.12, 0.72), v(0.42, 1.0), v(-0.42, 1.0), v(-0.12, 0.72), v(-0.06, 0.45)];
  return { outlines: [...arcs, stemOpen], closed: [false, false, false, false], inside: (u) => inC(u) || insidePoly(stem)(u) };
}

/** Strokes of one suit pip; `M` maps unit space to design space. */
function pip(s: Kit, suit: Suit, centre: Vec, size: number, ang: number, dark: boolean, color?: string): Stroke[] {
  const M = (u: Vec) => add(centre, rot(v(u.x * size, u.y * size), ang));
  const Minv = (p: Vec) => { const q = rot(v(p.x - centre.x, p.y - centre.y), -ang); return v(q.x / size, q.y / size); };
  const sh = suitShape(suit);
  const col = color ? { color } : {};
  const out: Stroke[] = [];
  sh.outlines.forEach((pts, i) => out.push(sh.closed[i] ? closedStroke(s, pts.map(M), { width: s.w * (size > 8 ? 0.75 : 0.5), wobble: 0.1, ...col }) : stroke(s, pts.map(M), { width: s.w * (size > 8 ? 0.75 : 0.5), wobble: 0.1, ...col })));
  const ext = size * 1.15;
  out.push(...shadeIn(s, (p) => sh.inside(Minv(p)), [centre.x - ext, centre.y - ext, 2 * ext, 2 * ext], {
    tone: dark ? 1 : (p) => 0.35 + 0.6 * Math.max(0, (p.x - centre.x + p.y - centre.y) / (2 * size)),
    spacing: dark ? Math.max(0.5, size * 0.05) : Math.max(0.8, size * 0.12), cross: dark && size > 8, alpha: dark ? 1 : 0.85, width: Math.max(0.6, s.w * 0.4), ...col,
  }).strokes);
  return out;
}

const LAYOUT: Record<number, [number, number][]> = {
  1: [[0, 0]], 2: [[0, -30], [0, 30]], 3: [[0, -30], [0, 0], [0, 30]],
  4: [[-15, -30], [15, -30], [-15, 30], [15, 30]], 5: [[-15, -30], [15, -30], [0, 0], [-15, 30], [15, 30]],
  6: [[-15, -30], [15, -30], [-15, 0], [15, 0], [-15, 30], [15, 30]],
  7: [[-15, -30], [15, -30], [0, -15], [-15, 0], [15, 0], [-15, 30], [15, 30]],
  8: [[-15, -30], [15, -30], [0, -15], [-15, 0], [15, 0], [0, 15], [-15, 30], [15, 30]],
  9: [[-15, -30], [15, -30], [-15, -10], [15, -10], [0, 0], [-15, 10], [15, 10], [-15, 30], [15, 30]],
  10: [[-15, -30], [15, -30], [0, -20], [-15, -10], [15, -10], [-15, 10], [15, 10], [0, 20], [-15, 30], [15, 30]],
};
const CW = 32, CH = 46, CR = 5;
const cardOutline = (): Vec[] => {
  const pts: Vec[] = [];
  const corners = [v(CW - CR, -CH + CR), v(CW - CR, CH - CR), v(-CW + CR, CH - CR), v(-CW + CR, -CH + CR)];
  corners.forEach((q, i) => { for (let j = 0; j <= 4; j++) { const a = -Math.PI / 2 + (i + j / 4) * (Math.PI / 2); pts.push(v(q.x + Math.cos(a) * CR, q.y + Math.sin(a) * CR)); } });
  return densify(pts, 2.5);
};

/** One card's strokes. `C` = centre, `ang` = rotation; face = [rank, suit] or null for a back. */
function card(s: Kit, C: Vec, ang: number, face: [number, Suit] | null, accent?: string) {
  const T = (p: Vec) => add(C, rot(p, ang));
  const Tinv = (p: Vec) => rot(v(p.x - C.x, p.y - C.y), -ang);
  const poly = cardOutline().map(T);
  const box = bboxOf(poly);
  const inner = (m: number) => (p: Vec) => { const q = Tinv(p); return Math.abs(q.x) < CW - m && Math.abs(q.y) < CH - m; };
  const outline = fig(closedStroke(s, poly, { width: s.w * 0.95, wobble: 0.15 }));
  // the card's thickness along its right and bottom edges
  const e = 1.1;
  const edgePts = [v(CW + e, -CH + CR + 1), ...ellipsePts(v(CW - CR, CH - CR), CR + e, CR + e, 0, Math.PI / 2, 6), v(-CW + CR + 1, CH + e)];
  const edge = fig(stroke(s, densify(edgePts, 2.5, true).map(T), { width: s.w * 0.55, alpha: 0.85 }));
  const details: Stroke[] = [];
  if (face) {
    const [rank, suit] = face;
    const red = suit === "heart" || suit === "diamond";
    const col = red ? accent : undefined;
    const big = rank === 1;
    for (const [x, y] of LAYOUT[rank]) details.push(...pip(s, suit, T(v(x, y)), big ? 13 : 6.2, ang + (y > 0.5 ? Math.PI : 0), !red, col));
    if (big) {
      // an engraved oval round the ace's pip
      details.push(ellipse(s, T(v(0, 0)), 22, 26, { rotation: ang, width: s.w * 0.4, alpha: 0.7 }));
      details.push(ellipse(s, T(v(0, 0)), 20.5, 24.5, { rotation: ang, width: s.w * 0.3, alpha: 0.5 }));
    }
    details.push(...pip(s, suit, T(v(-CW + 6.5, -CH + 8)), 3.4, ang, !red, col), ...pip(s, suit, T(v(CW - 6.5, CH - 8)), 3.4, ang + Math.PI, !red, col));
  } else {
    const iw = CW - 4, ih = CH - 4;
    details.push(...segs(s, [v(-iw, -ih), v(iw, -ih), v(iw, ih), v(-iw, ih)].map(T), { width: s.w * 0.5 }, true));
    const med = (p: Vec) => { const q = Tinv(p); return (q.x / 13) ** 2 + (q.y / 17) ** 2 < 1; };
    for (const a of [Math.PI / 4, -Math.PI / 4]) details.push(...shadeIn(s, and(inner(6), not(med)), box, { angle: a + ang, spacing: 3.6, tone: 1, width: Math.max(0.6, s.w * 0.4), curl: 0.0 }).strokes);
    details.push(ellipse(s, T(v(0, 0)), 13, 17, { rotation: ang, width: s.w * 0.55 }));
    details.push(...pip(s, "diamond", T(v(0, 0)), 7, ang, false));
  }
  const shade = new Figure([]);
  return { outline, edge, details: new Figure(details), shade, poly };
}

/**
 * A playing card, face up, with the classic pip layout. `rank` 1..10 (1 = ace,
 * the default), `suit` spade | heart | diamond | club, `tilt` (radians).
 * Red suits are lightly hatched in ink; pass `accent` to print them in red.
 * Parts: card, details (pips), edge (thickness), shade.
 */
export const playingCard = define({
  key: "playing-card", category: "chance", tr: "iskambil kâğıdı", en: "playing card",
  use: "card probabilities, drawing a card, hidden information",
  parts: ["card", "details", "edge", "shade"],
}, (c: Vec, o: ObjOpts & { rank?: number; suit?: Suit; tilt?: number } = {}) => {
  const s = scale(o, 200);
  const rank = Math.max(1, Math.min(10, Math.round(o.rank ?? 1)));
  const cd = card(s, v(0, 0), o.tilt ?? -0.06, [rank, o.suit ?? "spade"], o.accent);
  return place(c, { card: cd.outline, details: cd.details, edge: cd.edge, shade: cd.shade });
});

/**
 * A fanned hand of cards, as held: the backs show a lattice (hidden
 * information); the front `faceUp` cards (default 1) are turned over.
 * `count` (default 5), `faces` ([rank, suit] for the face-up cards, front first).
 * Parts: cards (outlines), backs, faces, edges. Handle: `centres` (scene points).
 */
export const cardHand = define({
  key: "card-hand", category: "chance", tr: "elde iskambil kâğıtları", en: "hand of cards",
  use: "hidden information, partial observability, poker-style uncertainty",
  parts: ["cards", "backs", "faces", "edges"],
}, (c: Vec, o: ObjOpts & { count?: number; faceUp?: number; faces?: [number, Suit][] } = {}) => {
  const s = scale(o, 220);
  const n = Math.max(2, Math.min(8, o.count ?? 5));
  const up = Math.max(0, Math.min(n, o.faceUp ?? 1));
  const faces = o.faces ?? [[1, "spade"], [7, "heart"], [3, "club"], [10, "diamond"], [5, "spade"]];
  const pivot = v(0, 62), rr = 56, spread = 0.26;
  const cs = Array.from({ length: n }, (_, i) => {
    const a = (i - (n - 1) / 2) * spread;
    return { C: add(pivot, rot(v(0, -rr), a)), a };
  });
  const built = cs.map(({ C, a }, i) => card(s, C, a, i >= n - up ? faces[(n - 1 - i) % faces.length] : null, o.accent));
  const later = (i: number) => (p: Vec) => built.slice(i + 1).some((b) => inPoly2(p, b.poly, 0.6));
  const cards: Stroke[] = [], backs: Stroke[] = [], fc: Stroke[] = [], edges: Stroke[] = [];
  built.forEach((b, i) => {
    const hid = later(i);
    cards.push(...clip(s, b.outline, hid).strokes);
    (i >= n - up ? fc : backs).push(...clip(s, b.details, hid).strokes);
    edges.push(...clip(s, fig(b.edge, b.shade), hid).strokes);
    // a soft shadow cast by each card onto the one beneath, along its left edge
    if (i > 0) {
      const prev = built[i - 1];
      const { C, a } = cs[i];
      const sh = shadeIn(s, (p) => rot(v(p.x - C.x, p.y - C.y), -a).x < 0 && insidePoly(prev.poly)(p) && !insidePoly(b.poly)(p) && inPoly2(p, b.poly, 2.4) && !later(i)(p), bboxOf(b.poly), { tone: 0.9, spacing: 1.0, width: Math.max(0.6, s.w * 0.4) });
      edges.push(...sh.strokes);
    }
  });
  return Object.assign(place(c, { cards: new Figure(cards), backs: new Figure(backs), faces: new Figure(fc), edges: new Figure(edges) }), { centres: cs.map((q) => toScene(s, c)(q.C)) });
});

// ---------------------------------------------------------------- spinner

/**
 * A spinner (wheel of fortune seen from above): a disc cut into sectors with
 * `sectors` weights (default [3, 2, 1, 2]), each hatched in its own tone, and
 * a pointer on a pin at `angle` (radians, 0 = right, default -1.0). The pointer
 * pivots at the object's centre, so `rotate(sp.pointer, ...)` spins it. The
 * markings are cut away under the pointer as drawn; pass `spin: true` to keep
 * them whole when you mean to turn the pointer.
 * Parts: disc, divisions, sectors, pointer, pin, shadow. Handles: `sectorFills[i]`,
 * `mid(i)` (mid-angle of sector i), `bounds` (boundary angles).
 */
export const spinner = define({
  key: "spinner", category: "chance", tr: "çark", en: "spinner",
  use: "a probability distribution as areas, sampling an outcome, weighted chance",
  parts: ["shadow", "disc", "divisions", "sectors", "pointer", "pin"],
}, (c: Vec, o: ObjOpts & { sectors?: number[]; angle?: number; spin?: boolean } = {}) => {
  const s = scale(o, 220);
  const w = o.sectors ?? [3, 2, 1, 2];
  const tot = w.reduce((a, b) => a + b, 0);
  const R = 44, ri = 40.5;
  const bounds: number[] = [-Math.PI / 2];
  w.forEach((x) => bounds.push(bounds[bounds.length - 1] + (x / tot) * Math.PI * 2));
  const shadow = shadeIn(s, and(insideEllipse(v(3.2, 4), R + 0.5, R + 0.5), not(insideEllipse(v(0, 0), R + 0.8, R + 0.8))), [-R, -R, 2 * R + 8, 2 * R + 8], { tone: 0.9, spacing: 1.2 });
  const disc = fig(ring(s, v(0, 0), R, { width: s.w * 1.1 }), ring(s, v(0, 0), ri, { width: s.w * 0.55 }),
    shadeIn(s, (p) => { const d = Math.hypot(p.x, p.y); return d > ri + 0.8 && d < R - 0.8 && p.x + p.y > 8; }, [-R, -R, 2 * R, 2 * R], { tone: (p) => (p.x + p.y) / (R * 1.2), spacing: 1.1, angle: 0.9 }));
  const divisions = fig(...bounds.slice(0, -1).map((a) => seg(s, v(Math.cos(a) * 5.5, Math.sin(a) * 5.5), v(Math.cos(a) * ri, Math.sin(a) * ri), { width: s.w * 0.75 })),
    ...bounds.slice(0, -1).map((a) => seg(s, v(Math.cos(a) * ri, Math.sin(a) * ri), v(Math.cos(a) * R, Math.sin(a) * R), { width: s.w * 0.5 })));
  const looks: { sp: number; ang: number; cross?: boolean }[] = [{ sp: 0, ang: 0 }, { sp: 1.6, ang: -0.5 }, { sp: 3.0, ang: 0.55 }, { sp: 1.35, ang: -1.0, cross: true }, { sp: 2.2, ang: 0.25 }, { sp: 4, ang: -0.75 }];
  const inSector = (i: number) => (p: Vec) => {
    const d = Math.hypot(p.x, p.y);
    if (d < 7 || d > ri - 1.2) return false;
    let a = Math.atan2(p.y, p.x);
    while (a < bounds[i]) a += Math.PI * 2;
    while (a > bounds[i] + Math.PI * 2) a -= Math.PI * 2;
    const gap = 1.3 / d;
    return a > bounds[i] + gap && a < bounds[i + 1] - gap;
  };
  const lk = (i: number) => looks[i % looks.length];
  // the pointer: a slim lozenge with a forked tail, lying on the disc
  const a = o.angle ?? -1.0;
  const P2 = (x: number, y: number) => rot(v(x, y), a);
  const shape = [P2(34, 0), P2(6, 3.4), P2(-14, 2.6), P2(-19, 5.5), P2(-16, 0), P2(-19, -5.5), P2(-14, -2.6), P2(6, -3.4)];
  const pointer = fig(
    ...segs(s, shape, { width: s.w * 0.9 }, true),
    seg(s, P2(32, 0), P2(-15, 0), { width: s.w * 0.4, alpha: 0.7 }),
    shadeIn(s, and(insidePoly(shape), (p) => { const q = rot(p, -a); return q.y > 0.35; }), bboxOf(shape), { tone: 1, spacing: 0.75, angle: a + Math.PI / 2 + 0.25 }),
  );
  // the disc's markings pass under the pointer and the pin
  const under = (p: Vec) => !o.spin && (inPoly2(p, shape, 1.6) || Math.hypot(p.x, p.y) < 5.6);
  const sectorFills = w.map((_, i) => lk(i).sp > 0 ? shadeIn(s, and(inSector(i), not(under)), [-ri, -ri, 2 * ri, 2 * ri], { tone: 1, spacing: lk(i).sp, angle: lk(i).ang, cross: lk(i).cross, curl: 0.01 }) : new Figure([]));
  const pin = fig(ring(s, v(0, 0), 4.2, { width: s.w * 0.85 }), ...blot(s, v(-0.8, -0.8), 1.4), shadeIn(s, and(insideEllipse(v(0, 0), 4, 4), (p) => p.x + p.y > 1.5), [-4, -4, 8, 8], { tone: 1, spacing: 0.8 }));
  return Object.assign(place(c, { shadow, disc, divisions: clip(s, divisions, under), sectors: new Group(sectorFills), pointer: clip(s, pointer, (p) => Math.hypot(p.x, p.y) < 4.6), pin }), {
    sectorFills, bounds, mid: (i: number) => (bounds[i] + bounds[i + 1]) / 2,
  });
});

// ---------------------------------------------------------------- hourglass

/**
 * An hourglass in a turned wooden frame: two glass bulbs, sand running from
 * the top into a heap below. `fill` (0..1, default 0.45) is the fraction of
 * the sand that has run through. Parts: frame, glass, sand, stream, shade.
 */
export const hourglass = define({
  key: "hourglass", category: "chance", tr: "kum saati", en: "hourglass",
  use: "time running out, deadlines, waiting under uncertainty, limited compute",
  parts: ["frame", "glass", "sand", "stream", "shade"],
}, (c: Vec, o: ObjOpts & { fill?: number } = {}) => {
  const s = scale(o, 240);
  const f = Math.max(0, Math.min(1, o.fill ?? 0.45));
  // plates: the visible top of the upper one is its upper face; lower one shows its upper face too
  const upper = fig(
    ellipse(s, v(0, -47), 32, 6.5, { width: s.w * 0.9 }),
    seg(s, v(-32, -47), v(-32, -42), { width: s.w * 0.8 }), seg(s, v(32, -47), v(32, -42), { width: s.w * 0.95 }),
    stroke(s, ellipsePts(v(0, -42), 32, 6.5, Math.PI, 0, 24).reverse(), { width: s.w * 0.95 }),
  );
  const lowerP = fig(
    stroke(s, ellipsePts(v(0, 42), 32, 6.5, Math.PI, Math.PI * 2, 24), { width: s.w * 0.9 }),
    seg(s, v(-32, 42), v(-32, 47), { width: s.w * 0.8 }), seg(s, v(32, 42), v(32, 47), { width: s.w * 0.95 }),
    stroke(s, ellipsePts(v(0, 47), 32, 6.5, Math.PI, 0, 24).reverse(), { width: s.w * 1.05 }),
  );
  // turned posts: two in front, one behind
  // each post is turned: a bulb near each end, a bead in the middle
  const turned: [number, number][] = [[2.4, 0], [3.8, 5], [2.0, 10], [1.7, 24], [2.9, 41], [1.7, 58], [2.0, 72], [3.8, 77], [2.4, 82]];
  const turnedP = spline(turned.map(([r2, d]) => v(r2, d)), 0.5);
  const post = (x: number, y0: number, front: boolean) => {
    const w0 = front ? 1 : 0.55, al = front ? 1 : 0.55;
    return [
      stroke(s, turned.map(([r, d]) => v(x - r, y0 - 82 + d)), { width: s.w * 0.75 * w0, alpha: al }),
      stroke(s, turned.map(([r, d]) => v(x + r, y0 - 82 + d)), { width: s.w * 0.9 * w0, alpha: al }),
      ...[5, 41, 77].map((d) => stroke(s, ellipsePts(v(x, y0 - 82 + d), turned.find((q) => q[1] === d)![0], 0.9, 0.1, Math.PI - 0.1, 8), { width: s.w * 0.4 * w0, alpha: 0.8 * al })),
    ];
  };
  const frame = fig(upper, lowerP, ...post(-27, 44, true), ...post(27, 44, true));
  // the glass: a profile r(y) from the top neck to the waist and back
  const half = [v(10, -42), v(18, -38), v(23, -30), v(22, -20), v(15, -10), v(6, -4), v(2.2, 0)];
  const prof = spline(half, 0.5);
  const r = (y: number) => {
    const yy = -Math.abs(y);
    for (let i = 0; i < prof.length - 1; i++) if (yy >= prof[i].y && yy <= prof[i + 1].y) return prof[i].x + ((yy - prof[i].y) / ((prof[i + 1].y - prof[i].y) || 1)) * (prof[i + 1].x - prof[i].x);
    return yy < -42 ? 10 : 2.2;
  };
  const sideR = [...half, ...half.slice(0, -1).reverse().map((p) => v(p.x, -p.y))];
  const sideL = sideR.map((p) => v(-p.x, p.y));
  const inGlass = (p: Vec) => Math.abs(p.y) < 42 && Math.abs(p.x) < r(p.y);
  const glass = fig(stroke(s, sideL, { width: s.w * 0.85 }), stroke(s, sideR, { width: s.w * 0.95 }),
    ellipse(s, v(0, 42), 10, 2.2, { width: s.w * 0.5, alpha: 0.7 }));
  // sand: the top bulb drains from the middle down, the heap grows below
  const ys = -3 - (1 - f) * 30; // upper sand surface
  const heap = 2 + f * 26; // heap height
  const heapTop = (x: number) => 41 - heap * (1 - 0.75 * Math.min(1, (x / Math.max(1, r(41 - heap * 0.3))) ** 2));
  const inTop = (p: Vec) => inGlass(p) && p.y < -1.5 && p.y > ys + (Math.abs(p.x) < r(ys) * 0.5 ? (1 - (p.x / (r(ys) * 0.5)) ** 2) * 2.5 : 0);
  const inHeap = (p: Vec) => inGlass(p) && p.y > 0 && p.y > heapTop(p.x);
  const sand = fig(
    f < 1 ? ellipse(s, v(0, ys), r(ys) - 0.6, Math.max(0.8, (r(ys) - 0.6) * 0.22), { width: s.w * 0.55 }) : new Figure([]),
    stroke(s, Array.from({ length: 21 }, (_, i) => { const x = -r(41 - heap * 0.2) + 0.8 + (i / 20) * (2 * r(41 - heap * 0.2) - 1.6); return v(x, heapTop(x)); }).filter((p) => inGlass(p)), { width: s.w * 0.6 }),
    shadeIn(s, inTop, [-24, -42, 48, 42], { tone: (p) => 0.35 + 0.4 * Math.max(0, (p.x + p.y * 0.3) / 20 + 0.3), spacing: 1.0, angle: -0.25 }),
    shadeIn(s, inHeap, [-24, 0, 48, 42], { tone: (p) => 0.55 + 0.45 * Math.max(0, p.x / 20 + 0.2), spacing: 1.0, angle: -0.25 }),
  );
  const stream = f > 0 && f < 1 ? fig(seg(s, v(0, -1), v(0.2, heapTop(0) - 0.5), { width: s.w * 0.45 })) : new Figure([]);
  const shade = fig(
    // glass: highlights on the left bulbs, a dark rim on the right
    stroke(s, [v(-15, -33), v(-17, -26), v(-15, -18)], { width: s.w * 0.4, alpha: 0.55 }),
    stroke(s, [v(-15, 19), v(-17, 26), v(-15, 33)], { width: s.w * 0.4, alpha: 0.55 }),
    shadeIn(s, and(inGlass, (p) => p.x > r(p.y) - 3.2, not(inTop), not(inHeap)), [0, -42, 26, 84], { tone: 0.75, spacing: 1.1 }),
    // posts: shaded on the right
    ...[-27, 27].map((x) => shadeIn(s, (p) => { const d = p.y + 38; const rr = d < 0 || d > 82 ? 0 : (turnedP.find((q) => q.y >= d)?.x ?? 2); return p.x > x + 0.3 && p.x < x + rr - 0.5 && d > 0.5 && d < 81.5; }, [x, -39, 5, 84], { tone: (p) => (x < 0 ? 0.55 : 1), spacing: 1.0 })),
    // plates: side bands
    shadeIn(s, and(insideRect(0, -48, 33, 7), (p) => p.y > -47 + 6.5 * Math.sqrt(Math.max(0, 1 - (p.x / 32) ** 2)) + 0.6, (p) => p.y < -42 + 6.5 * Math.sqrt(Math.max(0, 1 - (p.x / 32) ** 2))), [0, -48, 33, 14], { tone: (p) => p.x / 32 + 0.2, spacing: 1.1, angle: Math.PI / 2 }),
    shadeIn(s, and((p) => Math.abs(p.x) < 32 && p.y > 42 + 6.5 * Math.sqrt(Math.max(0, 1 - (p.x / 32) ** 2)) + 0.6 && p.y < 47 + 6.5 * Math.sqrt(Math.max(0, 1 - (p.x / 32) ** 2)) - 0.4), [-32, 42, 64, 12], { tone: (p) => (p.x + 32) / 64 + 0.25, spacing: 1.1, angle: Math.PI / 2 }),
    castShadow(s, v(14, 52), 40, 5, (p) => p.y < 47 + 6.5 * Math.sqrt(Math.max(0, 1 - (p.x / 32) ** 2)) + 0.8 && Math.abs(p.x) < 32.5, 0.8),
  );
  const underPlate = (p: Vec) => Math.abs(p.x) < 32 && p.y < -42 + 6.5 * Math.sqrt(Math.max(0, 1 - (p.x / 32) ** 2)) + 0.4;
  return place(c, { frame, glass: clip(s, glass, underPlate), sand, stream, shade });
});

// ---------------------------------------------------------------- weather

/**
 * An uncertain forecast: a cumulus cloud with the sun half hidden behind it
 * and rain falling from its belly. Parts: sun, cloud, shade, rain.
 * Option `rain` (0..1, default 0.7) thins the rain; `sun: false` drops the sun.
 */
export const rainCloud = define({
  key: "rain-cloud", category: "chance", tr: "yağmur bulutu", en: "rain cloud",
  use: "a weather forecast, '70% chance of rain', uncertainty about the world",
  parts: ["sun", "cloud", "shade", "rain"],
}, (c: Vec, o: ObjOpts & { rain?: number; sun?: boolean } = {}) => {
  const s = scale(o, 200);
  const bumps: [number, number, number][] = [[-36, -6, 14], [-18, -18, 18], [6, -24, 20], [28, -12, 16], [42, -1, 11], [-2, -4, 18]];
  const bottom = 6;
  const inCloud = (p: Vec, m = 0) => p.y < bottom + m && (bumps.some(([x, y, r]) => Math.hypot(p.x - x, p.y - y) < r + m) || (p.x > -46 - m && p.x < 50 + m && p.y > -6 - m && insideEllipse(v(2, bottom - 3), 50 + m, 12 + m)(p)));
  // trace the silhouette by marching rays out from the middle
  const o0 = v(2, -6);
  const outline: Vec[] = [];
  for (let i = 0; i < 160; i++) {
    const a = (i / 160) * Math.PI * 2;
    let t = 70;
    while (t > 0 && !inCloud(v(o0.x + Math.cos(a) * t, o0.y + Math.sin(a) * t))) t -= 0.25;
    outline.push(v(o0.x + Math.cos(a) * t, o0.y + Math.sin(a) * t));
  }
  const cloud = fig(
    closedStroke(s, outline, { width: s.w * 1.05, wobble: 0.2 }),
    // inner folds: lower arcs of the bumps that sit inside the silhouette
    ...([[-18, -18, 18, 0.5, 2.3], [6, -24, 20, 0.6, 2.0], [28, -12, 16, 0.7, 2.2]] as const).map(([x, y, r, a0, a1]) =>
      stroke(s, ellipsePts(v(x, y), r, r, a0, a1, 14).filter((p) => inCloud(p, -2.5)), { width: s.w * 0.45, alpha: 0.7 })),
  );
  const sunC = v(32, -34), sunR = 12;
  const showSun = o.sun ?? true;
  const sun = showSun ? clip(s, fig(
    ring(s, sunC, sunR, { width: s.w * 0.85 }),
    ...Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2 - 0.15; const l = i % 2 ? 6 : 9; return seg(s, v(sunC.x + Math.cos(a) * (sunR + 3.5), sunC.y + Math.sin(a) * (sunR + 3.5)), v(sunC.x + Math.cos(a) * (sunR + 3.5 + l), sunC.y + Math.sin(a) * (sunR + 3.5 + l)), { width: s.w * 0.6 }); }),
  ), (p) => inCloud(p, 2.2)) : new Figure([]);
  const shade = fig(
    // the belly in shadow, in long soft strokes along the cloud
    shadeIn(s, (p) => inCloud(p, -1.4), [-52, -14, 106, 22], { tone: (p) => Math.min(1, Math.max(0, (p.y + 9) / 12)), spacing: 1.1, angle: -0.12, curl: 0.1 }),
    shadeIn(s, (p) => inCloud(p, -1.4) && p.y > 1, [-52, 0, 106, 8], { tone: 0.9, spacing: 1.3, angle: -0.55, curl: 0.05 }),
    // a shadowed rim round the right-hand billows
    shadeIn(s, (p) => inCloud(p, -1.4) && !inCloud(p, -5.5) && p.x + p.y * 0.6 > 14, [-52, -46, 106, 56], { tone: (p) => Math.min(1, (p.x + p.y * 0.6 - 14) / 30 + 0.35), spacing: 1.2, curl: 0.1 }),
  );
  const density = Math.max(0, Math.min(1, o.rain ?? 0.7));
  const rain: Stroke[] = [];
  const dir = v(-0.38, 1);
  for (let row = 0; row < 4; row++) for (let i = 0; i < 8; i++) {
    if (s.R() > density + 0.25) continue;
    const x = -36 + i * 10.5 + (row % 2) * 5 + row * 2.5 + s.R.range(-3, 3), y = 13 + row * 9 + s.R.range(-3, 3);
    const L = s.R.range(5, 9);
    rain.push(seg(s, v(x, y), v(x + dir.x * L, y + dir.y * L), { width: s.w * 0.6 }));
  }
  return place(c, { sun, cloud, shade, rain: new Figure(rain) });
});

// ---------------------------------------------------------------- fog of war

/**
 * A grid world under fog of war: cells the agent has seen are clear, the rest
 * lie under curling cross-hatched fog. `cols`, `rows` (default 7 x 5), `at`
 * ([col, row] of the agent, default [1, 3]), `seen` (list of [col, row]; default:
 * cells within reach 1.5 of the agent). Parts: grid, fog, agent.
 * Handles: `cell(i, j)` (scene centre of a cell), `cellSize` (px).
 */
export const fogGrid = define({
  key: "fog-grid", category: "chance", tr: "sisli ızgara dünya", en: "fog-of-war grid",
  use: "partial observability, belief states, exploration, what the agent cannot see",
  parts: ["grid", "fog", "agent"],
}, (c: Vec, o: ObjOpts & { cols?: number; rows?: number; at?: [number, number]; seen?: [number, number][] } = {}) => {
  const s = scale(o, 200);
  const cols = o.cols ?? 7, rows = o.rows ?? 5;
  const cs = 100 / Math.max(rows, cols * 0.72);
  const W = cols * cs, H = rows * cs, x0 = -W / 2, y0 = -H / 2;
  const at = o.at ?? [1, 3];
  const seen = new Set((o.seen ?? (() => { const out: [number, number][] = []; for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) if (Math.hypot(i - at[0], j - at[1]) <= 1.5) out.push([i, j]); return out; })()).map(([i, j]) => `${i},${j}`));
  const ctr = (i: number, j: number) => v(x0 + (i + 0.5) * cs, y0 + (j + 0.5) * cs);
  const grid = fig(
    ...segs(s, [v(x0, y0), v(-x0, y0), v(-x0, -y0), v(x0, -y0)], { width: s.w * 1.1 }, true),
    ...Array.from({ length: cols - 1 }, (_, i) => seg(s, v(x0 + (i + 1) * cs, y0), v(x0 + (i + 1) * cs, -y0), { width: s.w * 0.55 })),
    ...Array.from({ length: rows - 1 }, (_, j) => seg(s, v(x0, y0 + (j + 1) * cs), v(-x0, y0 + (j + 1) * cs), { width: s.w * 0.55 })),
  );
  const foggy = (p: Vec) => {
    const i = Math.floor((p.x - x0) / cs), j = Math.floor((p.y - y0) / cs);
    if (i < 0 || j < 0 || i >= cols || j >= rows) return false;
    return !seen.has(`${i},${j}`);
  };
  // distance to the nearest seen cell centre softens the fog's edge
  const seenC = [...seen].map((k) => { const [i, j] = k.split(",").map(Number); return ctr(i, j); });
  const near = (p: Vec) => seenC.reduce((m, q) => Math.min(m, Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y)) - cs / 2), 1e9);
  // billowing: a few low sines make the hatch break into soft banks
  const ph = [s.R() * 6, s.R() * 6, s.R() * 6];
  const billow = (p: Vec) => 0.5 + 0.25 * Math.sin(p.x / 9 + ph[0] + Math.sin(p.y / 7 + ph[1])) + 0.25 * Math.sin(p.y / 6 - p.x / 13 + ph[2]);
  const tone = (p: Vec) => Math.min(1, 0.45 + Math.max(0, near(p)) / (cs * 2.2) + 0.3 * (billow(p) - 0.5));
  const inner = (p: Vec) => p.x > x0 + 0.8 && p.x < -x0 - 0.8 && p.y > y0 + 0.8 && p.y < -y0 - 0.8;
  const fog = fig(
    shadeIn(s, and(foggy, inner), [x0, y0, W, H], { tone, spacing: 1.25, curl: 0.06 }),
    shadeIn(s, and(foggy, inner, (p) => billow(p) > 0.5), [x0, y0, W, H], { tone: (p) => tone(p) - 0.4, spacing: 1.6, curl: -0.05, angle: 0.45 }),
  );
  const a = ctr(at[0], at[1]), ar = cs * 0.24;
  const agent = fig(ring(s, a, ar, { width: s.w * 0.9 }), ...blot(s, v(a.x, a.y), ar * 0.35),
    shadeIn(s, and(insideEllipse(a, ar * 0.92, ar * 0.92), (p) => p.x - a.x + p.y - a.y > ar * 0.3), [a.x - ar, a.y - ar, 2 * ar, 2 * ar], { tone: 1, spacing: 0.9 }));
  return Object.assign(place(c, { grid, fog, agent }), { cell: (i: number, j: number) => toScene(s, c)(ctr(i, j)), cellSize: cs * s.k });
});

// ---------------------------------------------------------------- bell curve

/**
 * A normal (bell) curve on an axis with the area between `from` and `to`
 * (in standard deviations, default -1..1) hatched. Parts: axis, ticks, curve,
 * area, bounds. Handles: `at(z)` (scene point on the curve at z), `foot(z)`
 * (scene point on the axis at z).
 */
export const bellCurve = define({
  key: "bell-curve", category: "chance", tr: "çan eğrisi", en: "bell curve",
  use: "normal distribution, probability as area, noise, confidence intervals",
  parts: ["axis", "ticks", "curve", "area", "bounds"],
}, (c: Vec, o: ObjOpts & { from?: number; to?: number } = {}) => {
  const s = scale(o, 180);
  const base = 34, peak = 66, u = 15;
  const fy = (z: number) => base - peak * Math.exp(-z * z / 2);
  const zf = Math.max(-3.4, o.from ?? -1), zt = Math.min(3.4, o.to ?? 1);
  const axis = fig(arrow(s.P(-60, base), s.P(62, base), { width: s.w, head: 3.2 * s.k, seed: s.n(), bend: 0, color: s.o.color }));
  const ticks = fig(...[-3, -2, -1, 0, 1, 2, 3].map((z) => seg(s, v(z * u, base - 1.5), v(z * u, base + 2.5), { width: s.w * (z === 0 ? 0.8 : 0.55) })));
  const curve = fig(stroke(s, Array.from({ length: 41 }, (_, i) => { const z = -3.6 + (i / 40) * 7.2; return v(z * u, fy(z)); }), { width: s.w * 1.1 }));
  const area = shadeIn(s, (p) => p.x > zf * u + 0.6 && p.x < zt * u - 0.6 && p.y < base - 0.8 && p.y > fy(p.x / u) + 1.2, [zf * u, base - peak, (zt - zf) * u, peak], { tone: 1, spacing: 1.6, cross: false });
  const dash = (x: number, y0: number, y1: number) => { const out: Stroke[] = []; for (let y = y0; y > y1; y -= 4.2) out.push(seg(s, v(x, y), v(x, Math.max(y1, y - 2.4)), { width: s.w * 0.5, alpha: 0.8 })); return out; };
  const bounds = fig(
    seg(s, v(zf * u, base), v(zf * u, fy(zf)), { width: s.w * 0.75 }), seg(s, v(zt * u, base), v(zt * u, fy(zt)), { width: s.w * 0.75 }),
    ...(zf < 0 && zt > 0 ? [] : dash(0, base, fy(0))),
  );
  const S = toScene(s, c);
  return Object.assign(place(c, { axis, ticks, curve, area, bounds }), { at: (z: number) => S(v(z * u, fy(z))), foot: (z: number) => S(v(z * u, base)) });
});

// ---------------------------------------------------------------- galton board

/**
 * A Galton board (bean machine): balls fall from a hopper through rows of
 * pegs and pile up in bins in a binomial heap. A board in three-quarter view
 * with visible thickness. `rows` of pegs (default 8), `counts` (balls per bin,
 * default a binomial heap). Parts: board, pegs, bins, balls, path (one ball's
 * zigzag, the accent). Handle: `bin(k)` (scene point at the floor of bin k).
 */
export const galtonBoard = define({
  key: "galton-board", category: "chance", tr: "Galton tahtası", en: "Galton board",
  use: "how randomness adds up to a bell curve, binomial distribution, central limit theorem",
  parts: ["board", "pegs", "bins", "balls", "path"],
}, (c: Vec, o: ObjOpts & { rows?: number; counts?: number[] } = {}) => {
  const s = scale(o, 240);
  const n = Math.max(3, Math.min(10, o.rows ?? 8));
  const X = 34, top = -48, bot = 48, th = 3.2;
  const dx = (2 * X - 6) / (n + 1), dy = Math.min(5.6, 46 / n);
  const py0 = -32;
  const binTop = py0 + (n - 1) * dy + 7;
  const board = fig(
    ...segs(s, [v(-X, top), v(X, top), v(X, bot), v(-X, bot)], { width: s.w * 1.05 }, true),
    // thickness on the right and bottom
    ...segs(s, [v(X, top), v(X + th, top + th * 0.7), v(X + th, bot + th * 0.7), v(-X + th, bot + th * 0.7), v(-X, bot)], { width: s.w * 0.8 }),
    // hopper
    seg(s, v(-26, top), v(-3.4, top + 12), { width: s.w * 0.85 }), seg(s, v(26, top), v(3.4, top + 12), { width: s.w * 0.85 }),
    shadeIn(s, (p) => (p.x > X && p.x < X + th && p.y > top + (p.x - X) * 0.7 && p.y < bot + (p.x - X) * 0.7) || (p.y > bot && p.y < bot + th * 0.7 && p.x > -X + (p.y - bot) / 0.7 && p.x < X + th), [-X, top, 2 * X + th, bot - top + th], { tone: 1, spacing: 0.9, angle: -0.6 }),
  );
  const pegPts: Vec[] = [];
  for (let r = 0; r < n; r++) for (let j = 0; j <= r; j++) pegPts.push(v((j - r / 2) * dx, py0 + r * dy));
  const pegs = fig(...pegPts.flatMap((p) => blot(s, p, 0.85)));
  const nb = n + 1;
  const wallX = (k: number) => (k - nb / 2) * dx;
  const bins = fig(...Array.from({ length: nb + 1 }, (_, k) => seg(s, v(wallX(k), k === 0 || k === nb ? binTop - 2 : binTop), v(wallX(k), bot), { width: s.w * (k === 0 || k === nb ? 0.8 : 0.6) })));
  const br = dx * 0.4;
  const cap = Math.floor((bot - binTop) / (br * 2.05));
  const binom = (k: number) => { let b = 1; for (let i = 0; i < k; i++) b = (b * (n - i)) / (i + 1); return b; };
  const mxb = binom(Math.floor(n / 2));
  const counts = o.counts ?? Array.from({ length: nb }, (_, k) => Math.round((binom(k) / mxb) * cap));
  const ballStrokes: Stroke[] = [];
  counts.slice(0, nb).forEach((cnt, k) => {
    for (let i = 0; i < Math.min(cnt, cap); i++) {
      const p = v(wallX(k) + dx / 2 + s.R.range(-0.3, 0.3), bot - br - 0.4 - i * br * 2.05);
      ballStrokes.push(ring(s, p, br, { width: s.w * 0.55 }), ...shadeIn(s, and(insideEllipse(p, br * 0.9, br * 0.9), (q) => q.x - p.x + q.y - p.y > -br * 0.2), [p.x - br, p.y - br, 2 * br, 2 * br], { tone: 1, spacing: 0.8, width: Math.max(0.5, s.w * 0.35) }).strokes);
    }
  });
  // one ball on its way down, and the zigzag it has taken
  const walk: Vec[] = [v(0, top + 12)];
  let col = 0;
  const steps = Math.min(n, 5);
  for (let r = 0; r < steps; r++) { col += s.R() < 0.5 ? 0 : 1; walk.push(v((col - (r + 1) / 2) * dx, py0 + r * dy + dy * 0.55)); }
  const last = walk[walk.length - 1];
  ballStrokes.push(ring(s, last, br, { width: s.w * 0.6 }), ...blot(s, last, br * 0.45));
  // a few balls still waiting in the hopper
  const hop = [v(-8.6, top + 4.6), v(-2.8, top + 4.9), v(3, top + 4.6), v(8.8, top + 4.8), v(0.1, top + 9.6)];
  for (const p of hop) ballStrokes.push(ring(s, p, br, { width: s.w * 0.55 }), ...shadeIn(s, and(insideEllipse(p, br * 0.9, br * 0.9), (q) => q.x - p.x + q.y - p.y > -br * 0.2), [p.x - br, p.y - br, 2 * br, 2 * br], { tone: 1, spacing: 0.8, width: Math.max(0.5, s.w * 0.35) }).strokes);
  const path = fig(stroke(s, walk.flatMap((p, i) => (i === 0 ? [p] : [lerp2(walk[i - 1], p, 0.5), p])), { width: s.w * 0.5, color: o.accent ?? s.o.color, alpha: 0.75 }));
  return Object.assign(place(c, { board, pegs: clip(s, pegs, (p) => Math.hypot(p.x - last.x, p.y - last.y) < br + 0.6), bins, balls: new Figure(ballStrokes), path }), { bin: (k: number) => toScene(s, c)(v(wallX(k) + dx / 2, bot)) });
});

// ---------------------------------------------------------------- question mark

/**
 * A question mark written with a broad nib: thick and thin by the pen's
 * direction, a ball terminal and a heavy point. For doubt and open questions.
 * Parts: terminal, hook, point.
 */
export const questionMark = define({
  key: "question-mark", category: "chance", tr: "soru işareti", en: "question mark",
  use: "doubt, an open question, the unknown, uncertainty itself",
  parts: ["terminal", "hook", "point"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 200);
  const ctrl = [v(-21, -20), v(-22, -31), v(-12, -42), v(4, -45), v(18, -38), v(22, -25), v(16, -12), v(5, -3), v(0, 6), v(0, 16), v(1.5, 20)];
  const path = spline(ctrl.map((p) => s.P(p.x, p.y)));
  const L: number[] = [0];
  for (let i = 1; i < path.length; i++) L.push(L[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y));
  const tot = L[L.length - 1];
  const nib = -0.75; // a pen held at about 45 degrees
  const pressure = (t: number) => {
    const d = t * tot;
    let i = 1;
    while (i < L.length - 1 && L[i] < d) i++;
    const a = Math.atan2(path[i].y - path[i - 1].y, path[i].x - path[i - 1].x);
    const ends = Math.min(1, t / 0.08, (1 - t) / 0.05);
    return (0.12 + 1.0 * Math.abs(Math.sin(a - nib)) ** 1.5) * (0.5 + 0.5 * ends);
  };
  const W = s.w * 7.5;
  const hook = new Figure([{ ...stroke(s, ctrl, { width: W, pressure, wobble: 0.15, taper: [0.0, 0.0] }) }]);
  // a ball terminal where the pen set down
  const terminal = fig(...blot(s, v(-20.8, -19.2), 4.6));
  const point = fig(...blot(s, v(1.5, 37), 5.6));
  return place(c, { terminal, hook, point });
});

// ---------------------------------------------------------------- weather vane

/**
 * A weather vane: an arrow with a fletched tail on a rod, above the crossed
 * arms of the four quarters, with a few strokes of wind. `angle` (radians,
 * default 0.5) turns the vane about the rod (foreshortens it).
 * Parts: rod, arms, vane, shade, wind.
 */
export const weatherVane = define({
  key: "weather-vane", category: "chance", tr: "rüzgâr gülü", en: "weather vane",
  use: "which way the wind blows, sensing a changing world, tracking evidence",
  parts: ["rod", "arms", "vane", "shade", "wind"],
}, (c: Vec, o: ObjOpts & { angle?: number } = {}) => {
  const s = scale(o, 240);
  const k = Math.cos(o.angle ?? 0.5); // foreshortening of the vane
  const vy = -32;
  const rod = fig(
    seg(s, v(-1, -48), v(-1, 48), { width: s.w * 0.85 }), seg(s, v(1.2, -46), v(1.2, 48), { width: s.w * 0.95 }),
    stroke(s, [v(-1, -48), v(0, -52), v(1.2, -48)], { width: s.w * 0.7 }),
    ring(s, v(0, vy), 2.6, { width: s.w * 0.8 }),
    ring(s, v(0, 6), 5, { width: s.w * 0.9 }),
    // the mount: a collar and a cone on the roof ridge
    ellipse(s, v(0, 40), 5, 1.4, { width: s.w * 0.6 }),
    stroke(s, [v(-5, 40), v(-9, 50)], { width: s.w * 0.85 }), stroke(s, [v(5, 40), v(9, 50)], { width: s.w * 0.95 }),
    stroke(s, ellipsePts(v(0, 50), 9, 2.2, Math.PI, 0, 14).reverse(), { width: s.w * 0.9 }),
  );
  // arms: east-west across, north-south foreshortened
  const ay = 20;
  const ends = [v(-38, ay + 2), v(38, ay - 2), v(-15, ay + 9), v(15, ay - 9)];
  const arms = fig(
    seg(s, ends[0], ends[1], { width: s.w * 0.85 }), seg(s, ends[2], ends[3], { width: s.w * 0.75 }),
    ellipse(s, v(0, ay), 4.2, 1.6, { width: s.w * 0.6 }),
    ...ends.flatMap((p, i) => [ring(s, p, i < 2 ? 2.4 : 1.9, { width: s.w * 0.7 }), ...shadeIn(s, and(insideEllipse(p, 2.2, 2.2), (q) => q.x - p.x + q.y - p.y > 0), [p.x - 2.5, p.y - 2.5, 5, 5], { tone: 1, spacing: 0.6 }).strokes]),
  );
  // the vane, centred on the rod
  const X = (x: number) => x * k;
  const head = [v(X(44), vy), v(X(32), vy - 7), v(X(34), vy), v(X(32), vy + 7)];
  const tail = [v(X(-26), vy - 1), v(X(-34), vy - 13), v(X(-48), vy - 14), v(X(-44), vy - 7), v(X(-49), vy), v(X(-44), vy + 7), v(X(-48), vy + 14), v(X(-34), vy + 13), v(X(-26), vy + 1)];
  const vane = fig(
    seg(s, v(X(-28), vy - 0.9), v(X(34), vy - 0.9), { width: s.w * 0.75 }), seg(s, v(X(-28), vy + 0.9), v(X(34), vy + 0.9), { width: s.w * 0.85 }),
    ...segs(s, head, { width: s.w * 0.9 }, true),
    ...segs(s, tail, { width: s.w * 0.85 }),
    // feather veins on the tail
    ...[-9, -4, 4, 9].map((d) => seg(s, v(X(-28), vy + d * 0.15), v(X(-43), vy + d), { width: s.w * 0.35, alpha: 0.75 })),
  );
  const shade = fig(
    shadeIn(s, and(insidePoly(head), (p) => p.y > vy - 0.5), bboxOf(head), { tone: 1, spacing: 0.9, cross: true }),
    shadeIn(s, and(insidePoly(tail), (p) => p.y > vy + 1), bboxOf(tail), { tone: 0.75, spacing: 1.3 }),
    shadeIn(s, and(insideEllipse(v(0, 6), 4.6, 4.6), (p) => p.x + p.y - 6 > -1), [-5, 1, 10, 10], { tone: 1, spacing: 0.9 }),
    shadeIn(s, insidePoly([v(1.5, 41), v(5, 40.5), v(9, 50), v(2, 52)]), [1, 40, 9, 13], { tone: 0.9, spacing: 1.1 }),
  );
  // wind comes from where the arrow points
  const wind = fig(...[[34, -14], [40, -6], [32, 2]].map(([x, y], i) => stroke(s, [v(x + 21, y + 1.5 - i), v(x + 14, y), v(x + 7, y - 2), v(x, y)], { width: s.w * 0.45, alpha: 0.65 })));
  const hidden = (p: Vec) => Math.hypot(p.x, p.y - vy) < 2.2 || Math.hypot(p.x, p.y - 6) < 4.6 || (p.y > 40.5 && p.y < 50 && Math.abs(p.x) < 5 + (p.y - 40) * 0.4);
  return place(c, { rod: fig(clip(s, fig(...rod.strokes.slice(0, 3)), hidden), ...rod.strokes.slice(3)), arms, vane: fig(clip(s, fig(...vane.strokes.slice(0, 2)), (p) => Math.hypot(p.x, p.y - vy) < 2.4), ...vane.strokes.slice(2)), shade, wind });
});
