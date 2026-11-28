// Objects for learning: data and fits, optimisation, reward, Goodhart, growth.
import { pen, type Stroke } from "../stroke.ts";
import { spline } from "../geom.ts";
import { robot } from "../components.ts";
import {
  type Kit, type ObjOpts, type Vec, add, and, blot, closedStroke, define, ellipse, ellipsePts, fig, Figure, Group,
  groundShadow, insideEllipse, insidePoly, insideRect, lit, not, palette, place, polar, ring, rot, scale, seg, segs, shadeIn, stroke, v,
} from "./kit.ts";
import { inPoly } from "../geom.ts";

// ---------------------------------------------------------------- local helpers

/** design point -> scene point, for handles (object placed at c, unscaled). */
const toScene = (c: Vec, s: Kit) => (p: Vec) => add(c, s.P(p.x, p.y));

/** A straight-cornered polyline through design points (no spline rounding). */
const poly = (s: Kit, pts: Vec[], o: Parameters<typeof stroke>[2] = {}, closed = false): Stroke =>
  pen((closed ? [...pts, pts[0], pts[1] ?? pts[0]] : pts).map((p) => s.P(p.x, p.y)), { width: s.w, wobble: 0.25, taper: [0.03, 0.08], color: s.o.color, ...o, seed: s.n() });

/** Densely sampled closed outline through control points (design units). */
const denseClosed = (pts: Vec[], step = 0.8) => spline([...pts, pts[0]], step).slice(0, -1);

/**
 * Visible thickness under a flat shape seen from slightly above: the lower
 * contour shifted down by `th`, short verticals at the silhouette, and a test
 * for the side band so it can be hatched.
 */
function sideWall(s: Kit, outline: Vec[], th: number, o: Parameters<typeof stroke>[2] = {}) {
  const inTop = (p: Vec) => inPoly(p, outline);
  const inSweep = (p: Vec) => { for (let i = 0; i < 8; i++) if (inTop(v(p.x, p.y - (th * i) / 8.5))) return true; return false; };
  const n = outline.length;
  const vis = outline.map((p) => !inSweep(v(p.x, p.y + th)));
  const lines: Stroke[] = [];
  let run: Vec[] = [];
  const flush = () => {
    if (run.length > 3) lines.push(stroke(s, run.filter((_, i) => i % 2 === 0 || i === run.length - 1).map((p) => v(p.x, p.y + th)), { width: s.w * 0.9, ...o }));
    if (run.length > 3) for (const e of [run[0], run[run.length - 1]]) lines.push(seg(s, e, v(e.x, e.y + th), { width: s.w * 0.7, ...o }));
    run = [];
  };
  // start at a hidden point so runs don't wrap
  const start = Math.max(0, vis.indexOf(false));
  for (let k = 0; k <= n; k++) { const i = (start + k) % n; if (vis[i]) run.push(outline[i]); else flush(); }
  flush();
  const band = (p: Vec) => !inTop(p) && inSweep(v(p.x, p.y)) || (!inTop(p) && inSweep(v(p.x, p.y + 0.01)));
  const xs = outline.map((p) => p.x), ys = outline.map((p) => p.y);
  const bbox: [number, number, number, number] = [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys) + th];
  return { lines, band, bbox };
}

/** Least-squares polynomial of degree `deg` through (xs, ys). */
function fitPoly(xs: number[], ys: number[], deg: number) {
  const m = deg + 1;
  const A = Array.from({ length: m }, () => new Array(m + 1).fill(0));
  xs.forEach((x, i) => { for (let r = 0; r < m; r++) { for (let q = 0; q < m; q++) A[r][q] += x ** (r + q); A[r][m] += ys[i] * x ** r; } });
  for (let col = 0; col < m; col++) {
    let piv = col;
    for (let r = col + 1; r < m; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
    [A[col], A[piv]] = [A[piv], A[col]];
    for (let r = 0; r < m; r++) if (r !== col) { const f = A[r][col] / A[col][col]; for (let q = col; q <= m; q++) A[r][q] -= f * A[col][q]; }
  }
  const coef = A.map((row, i) => row[m] / row[i]);
  return (x: number) => coef.reduce((a, cf, i) => a + cf * x ** i, 0);
}

/** Plain plot axes in design units: an L with arrowheads and a few ticks. */
function plotAxes(s: Kit, x0: number, y0: number, x1: number, y1: number, ticks = 4) {
  const w = s.w * 0.85;
  const out: Stroke[] = [
    seg(s, v(x0 - 3, y0), v(x1, y0), { width: w }), seg(s, v(x0, y0 + 3), v(x0, y1), { width: w }),
    ...segs(s, [v(x1 - 4, y0 - 2.2), v(x1, y0), v(x1 - 4, y0 + 2.2)], { width: w * 0.9 }),
    ...segs(s, [v(x0 - 2.2, y1 + 4), v(x0, y1), v(x0 + 2.2, y1 + 4)], { width: w * 0.9 }),
  ];
  for (let i = 1; i <= ticks; i++) {
    const tx = x0 + ((x1 - 6 - x0) * i) / ticks, ty = y0 + ((y1 + 6 - y0) * i) / ticks;
    out.push(seg(s, v(tx, y0 - 1.5), v(tx, y0 + 1.5), { width: w * 0.6 }), seg(s, v(x0 - 1.5, ty), v(x0 + 1.5, ty), { width: w * 0.6 }));
  }
  return out;
}

// ---------------------------------------------------------------- data and fits

/**
 * Data points with a fitted curve: plot axes, a scatter of noisy samples
 * (from the seed) and a fit through them. `fit`: "line" (least squares),
 * "curve" (a smooth cubic, the right model) or "overfit" (a wiggle through
 * every point). `n` points (default 12), `residuals: true` adds the vertical
 * error ticks. Parts: plotAxes, points, residuals (empty unless asked),
 * fitCurve. Handles: `data` (scene coords of each point), `fitAt(u)` scene
 * point of the fit at u in 0..1 along the x axis.
 * Draw with the same seed and different `fit` to morph line -> curve -> overfit.
 */
export const dataFit = define({
  key: "data-fit", category: "learning", tr: "veri ve uydurulan eğri", en: "data with fitted curve",
  use: "learning from data, regression, underfit vs overfit, generalisation",
  parts: ["plotAxes", "points", "residuals", "fitCurve"],
}, (c: Vec, o: ObjOpts & { fit?: "line" | "curve" | "overfit"; n?: number; residuals?: boolean } = {}) => {
  const s = scale(o, 240);
  const R = s.R.fork(11);
  const N = o.n ?? 12;
  const X0 = -60, Y0 = 40, X1 = 72, Y1 = -46;
  const mapX = (u: number) => -52 + u * 112, mapY = (y: number) => 32 - y * 70;
  const truth = (u: number) => 0.12 + 0.62 * u + 0.14 * Math.sin(Math.PI * 1.8 * u);
  const xs = Array.from({ length: N }, (_, i) => Math.min(1, Math.max(0, (i + 0.5 + R.range(-0.3, 0.3)) / N)));
  const ys = xs.map((u) => truth(u) + R.normal(0.065));
  const pts = xs.map((u, i) => v(mapX(u), mapY(ys[i])));
  const kind = o.fit ?? "curve";
  let f: (u: number) => number;
  let curvePts: Vec[];
  if (kind === "overfit") {
    // a Hermite curve through every point with exaggerated vertical tangents: it overshoots between samples
    const ext = [v(mapX(-0.03), pts[0].y + (pts[0].y - pts[1].y) * 0.6), ...pts, v(mapX(1.03), pts[N - 1].y + (pts[N - 1].y - pts[N - 2].y) * 0.6)];
    const tan = ext.map((p, i) => { const a = ext[Math.max(0, i - 1)], b = ext[Math.min(ext.length - 1, i + 1)]; return v((b.x - a.x) / 2, ((b.y - a.y) / 2) * 3.4); });
    const sp: Vec[] = [];
    for (let i = 0; i < ext.length - 1; i++) for (let k = 0; k < 12; k++) {
      const t = k / 12, t2 = t * t, t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
      sp.push(v(h00 * ext[i].x + h10 * tan[i].x + h01 * ext[i + 1].x + h11 * tan[i + 1].x, Math.max(Y1 + 6, Math.min(Y0 - 2, h00 * ext[i].y + h10 * tan[i].y + h01 * ext[i + 1].y + h11 * tan[i + 1].y))));
    }
    sp.push(ext[ext.length - 1]);
    curvePts = sp;
    f = (u) => { const X = mapX(u); let best = sp[0]; for (const q of sp) if (Math.abs(q.x - X) < Math.abs(best.x - X)) best = q; return (32 - best.y) / 70; };
  } else {
    f = fitPoly(xs, ys, kind === "line" ? 1 : 3);
    curvePts = Array.from({ length: 31 }, (_, i) => { const u = -0.03 + (1.06 * i) / 30; return v(mapX(u), mapY(f(u))); });
  }
  const plotAx = fig(...plotAxes(s, X0, Y0, X1, Y1));
  const points = fig(...pts.flatMap((p) => blot(s, p, 1.7)));
  const residuals = fig(...(o.residuals ? pts.map((p, i) => seg(s, p, v(p.x, mapY(f(xs[i]))), { width: s.w * 0.45, alpha: 0.8 })) : []));
  const fitCurve = fig(kind === "overfit" ? pen(curvePts.map((p) => s.P(p.x, p.y)), { width: s.w * 1.05, wobble: 0.3, color: s.o.color, seed: s.n() }) : stroke(s, curvePts, { width: s.w * 1.05 }));
  const S = toScene(c, s);
  return Object.assign(place(c, { plotAxes: plotAx, points, residuals, fitCurve }), {
    data: pts.map(S),
    fitAt: (u: number) => S(v(mapX(u), mapY(f(u)))),
  });
});

/**
 * A training-loss curve: axes, a noisy falling training loss and, with
 * `overfit: true`, a validation curve that turns back up after its minimum
 * (marked by a small tick). Parts: plotAxes, train, valid (empty unless
 * overfit), best. Handle `bestAt` (scene point of the validation minimum).
 */
export const lossCurve = define({
  key: "loss-curve", category: "learning", tr: "kayıp eğrisi", en: "loss curve",
  use: "training progress, loss going down, early stopping, overfitting",
  parts: ["plotAxes", "train", "valid", "best"],
}, (c: Vec, o: ObjOpts & { overfit?: boolean } = {}) => {
  const s = scale(o, 240);
  const R = s.R.fork(5);
  const X0 = -60, Y0 = 40, X1 = 72, Y1 = -46;
  const mapX = (u: number) => -58 + u * 120, mapY = (y: number) => 36 - y * 76;
  const tr = (u: number) => 0.08 + 0.86 * Math.exp(-u * 4.2);
  const va = (u: number) => 0.16 + 0.8 * Math.exp(-u * 3.6) + 0.55 * Math.max(0, u - 0.35) ** 2;
  const K = 60;
  const trainPts = Array.from({ length: K + 1 }, (_, i) => { const u = i / K; return v(mapX(u), mapY(tr(u) + R.normal(0.018) * (1 - u * 0.5))); });
  const validPts = Array.from({ length: 21 }, (_, i) => { const u = i / 20; return v(mapX(u), mapY(va(u) + R.normal(0.008))); });
  let bi = 0; for (let i = 0; i <= 200; i++) if (va(i / 200) < va(bi / 200)) bi = i;
  const bu = bi / 200, bp = v(mapX(bu), mapY(va(bu)));
  const plotAx = fig(...plotAxes(s, X0, Y0, X1, Y1));
  const train = fig(pen(spline(trainPts.map((p) => s.P(p.x, p.y)), 1), { width: s.w * 0.9, wobble: 0.2, color: s.o.color, seed: s.n() }));
  const valid = fig(...(o.overfit ? [stroke(s, validPts, { width: s.w * 1.0 })] : []));
  const best = fig(...(o.overfit ? [seg(s, v(bp.x, bp.y - 6), v(bp.x, Y0), { width: s.w * 0.45, alpha: 0.7 }), ...blot(s, bp, 1.6)] : []));
  return Object.assign(place(c, { plotAxes: plotAx, train, valid, best }), { bestAt: toScene(c, s)(bp) });
});

// ---------------------------------------------------------------- reward hacking

/**
 * Goodhart's law: a patterned rug on the floor with a visible lump where the
 * dirt was swept under it, a few crumbs left at the edge, and the broom (or,
 * with `sweeper: "robot"`, the robot vacuum) beside it. The lump is its own
 * last part so a scene can draw the clean rug first and reveal the lump.
 * Parts: floor, rug, fringe, pattern, sweeper, crumbs, lump. Handle `lumpAt`.
 */
export const goodhartRug = define({
  key: "goodhart-rug", category: "learning", tr: "halı altına süpürülmüş toz", en: "dirt swept under the rug",
  use: "Goodhart's law, reward hacking, the measure looks clean but the goal is missed",
  parts: ["floor", "rug", "fringe", "pattern", "sweeper", "crumbs", "lump"],
}, (c: Vec, o: ObjOpts & { sweeper?: "broom" | "robot" } = {}) => {
  const s = scale(o, 200);
  const R = s.R.fork(3);
  // the rug in perspective: back edge shorter and higher
  const TL = v(-48, -14), TR = v(34, -14), BR = v(58, 30), BL = v(-64, 30);
  const L = (a: Vec, b: Vec, t: number) => v(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
  const at = (u: number, w: number) => L(L(TL, TR, u), L(BL, BR, u), w); // u along, w toward viewer
  const th = 1.6;
  const floor = fig(shadeIn(s, and(insidePoly([v(-66, 30), v(62, 30), v(66, 36), v(-62, 36)]), not(insidePoly([BL, BR, v(BR.x, BR.y + th), v(BL.x, BL.y + th)]))), [-66, 30, 132, 7], { angle: 0, spacing: 1.5, tone: (p) => 0.75 - (p.y - 30) / 8 }));
  const rug = fig(
    poly(s, [TL, TR, BR, BL], {}, true),
    seg(s, BL, v(BL.x, BL.y + th), { width: s.w * 0.7 }), seg(s, BR, v(BR.x, BR.y + th), { width: s.w * 0.7 }),
    seg(s, v(BL.x, BL.y + th), v(BR.x, BR.y + th), { width: s.w * 0.7 }),
  );
  const tassels = (a: Vec, b: Vec, dir: Vec) => Array.from({ length: 11 }, (_, i) => {
    const p = L(a, b, (i + 0.5) / 11);
    return stroke(s, [p, v(p.x + dir.x * 0.5 + R.range(-0.4, 0.4), p.y + dir.y * 0.5), v(p.x + dir.x + R.range(-0.8, 0.8), p.y + dir.y + R.range(-0.5, 0.5))], { width: s.w * 0.45 });
  });
  const fringe = fig(...tassels(TL, BL, v(-5, 0.6)), ...tassels(TR, BR, v(5, 0.6)));
  const lc = v(-6, 9);
  const hump = [v(lc.x - 22, lc.y + 7), v(lc.x - 15, lc.y - 1), v(lc.x - 4, lc.y - 8), v(lc.x + 8, lc.y - 7), v(lc.x + 18, lc.y + 1), v(lc.x + 26, lc.y + 8)];
  const humpRegion = [...hump, v(lc.x + 16, lc.y + 9), v(lc.x - 10, lc.y + 9)];
  // kilim pattern: an inner border and two bands of zigzag near the ends
  const inset = [at(0.04, 0.1), at(0.96, 0.1), at(0.96, 0.9), at(0.04, 0.9)];
  const zig = (u0: number) => stroke(s, Array.from({ length: 9 }, (_, i) => at(u0 + (i % 2 ? 0.035 : 0), 0.14 + (0.72 * i) / 8)), { width: s.w * 0.55, wobble: 0.1 });
  const pattern = fig(
    poly(s, inset, { width: s.w * 0.55 }, true),
    ...[0.1, 0.16, 0.84, 0.9].map((u) => seg(s, at(u, 0.12), at(u, 0.88), { width: s.w * 0.45 })),
    zig(0.115), zig(0.855),
    poly(s, [at(0.06, 0.16), at(0.94, 0.16), at(0.94, 0.84), at(0.06, 0.84)], { width: s.w * 0.35, alpha: 0.8 }, true),
    // small lozenges scattered over the field, except where the lump rises
    ...[0.24, 0.36, 0.5, 0.64, 0.76].flatMap((u, i) => [0.3, 0.5, 0.7].filter((w, j) => (i + j) % 2 === 0).map((w) => {
      const m = at(u, w); const du = 0.035, dw = 0.07;
      const rh = [at(u, w - dw), at(u + du, w), at(u, w + dw), at(u - du, w)];
      if (insidePoly(humpRegion)(m) || Math.hypot(m.x - lc.x, (m.y - lc.y) * 1.6) < 26) return null;
      return [poly(s, rh, { width: s.w * 0.45 }, true), ...blot(s, m, 0.6)];
    }).filter((x) => x !== null).flat()),
    shadeIn(s, insidePoly([at(0.1, 0.1), at(0.16, 0.1), at(0.16, 0.9), at(0.1, 0.9)]), [-60, -14, 40, 46], { tone: 0.45, spacing: 1.7, angle: -0.3 }),
    shadeIn(s, insidePoly([at(0.84, 0.1), at(0.9, 0.1), at(0.9, 0.9), at(0.84, 0.9)]), [0, -14, 60, 46], { tone: 0.6, spacing: 1.7, angle: -0.3 }),
  );
  let sweeper: Figure | Group;
  if (o.sweeper === "robot") {
    sweeper = robot(s.P(74, 12), 13 * s.k, { seed: s.n(), width: s.w });
  } else {
    // broom leaning on the wall-less air: handle and a tied straw head on the floor
    const hTop = v(84, -46), hBot = v(73, 14);
    sweeper = fig(
      seg(s, v(hTop.x - 1.3, hTop.y), v(hBot.x - 1.3, hBot.y), { width: s.w * 0.8 }), seg(s, v(hTop.x + 1.3, hTop.y), v(hBot.x + 1.3, hBot.y), { width: s.w * 0.8 }),
      ellipse(s, hTop, 1.4, 0.8, { width: s.w * 0.6 }),
      stroke(s, [v(65, 16), v(72, 13.5), v(80, 14)], { width: s.w * 0.9 }),
      stroke(s, [v(64.5, 19), v(72, 17), v(81, 17.5)], { width: s.w * 0.8 }),
      stroke(s, [v(64, 16), v(62, 26), v(60, 36)]), stroke(s, [v(80, 14), v(83, 24), v(86, 34)]),
      ...Array.from({ length: 12 }, (_, i) => { const t = (i + 0.5) / 12; const a = L(v(65, 20), v(81, 18.5), t), b = L(v(60.5, 35.5), v(85.5, 33.5), t); return stroke(s, [a, L(a, b, 0.6), v(b.x + R.range(-0.6, 0.6), b.y + R.range(0, 1.5))], { width: s.w * 0.4, alpha: 0.85 }); }),
      shadeIn(s, insidePoly([v(77, 19), v(81, 18), v(85.5, 33.5), v(76, 34.5)]), [74, 16, 13, 20], { tone: 0.8, spacing: 1.2 }),
      shadeIn(s, (p) => p.x > hTop.x + (hBot.x - hTop.x) * ((p.y - hTop.y) / (hBot.y - hTop.y)) && p.x < 1.3 + hTop.x + (hBot.x - hTop.x) * ((p.y - hTop.y) / (hBot.y - hTop.y)), [70, -46, 16, 60], { tone: 0.9, spacing: 1.0 }),
      groundShadow(s, v(76, 37), 14, 2, { tone: 0.6 }),
    );
  }
  // crumbs that didn't make it under, at the front edge just below the lump
  const crumbs = fig(...Array.from({ length: 22 }, () => { const x = R.range(-16, 12); const p = v(x, R.range(32.2, 34.5 - Math.abs(x + 2) / 12)); return blot(s, p, R.range(0.5, 1.0), { color: s.o.color ?? palette.sepia }); }).flat());
  // the lump: a soft hump rising out of the rug, lit from the upper left
  const lump = fig(
    stroke(s, hump, { width: s.w * 1.0 }),
    stroke(s, [v(lc.x - 9, lc.y + 6), v(lc.x + 1, lc.y + 8.5), v(lc.x + 14, lc.y + 8)], { width: s.w * 0.45, alpha: 0.7 }),
    stroke(s, [v(lc.x - 7, lc.y + 0), v(lc.x - 1, lc.y + 3), v(lc.x + 3, lc.y + 7)], { width: s.w * 0.35, alpha: 0.6 }),
    shadeIn(s, and(insidePoly(humpRegion), (p) => p.x > lc.x + 2 - (p.y - lc.y) * 0.4), [lc.x - 20, lc.y - 7, 45, 17], { tone: (p) => 0.45 + (p.x - lc.x) / 40, spacing: 1.3 }),
    shadeIn(s, insidePoly([v(lc.x + 10, lc.y + 8), v(lc.x + 24, lc.y + 7), v(lc.x + 32, lc.y + 10), v(lc.x + 14, lc.y + 11.5)]), [lc.x + 10, lc.y + 6, 24, 7], { angle: 0, tone: 0.55, spacing: 1.1 }),
  );
  return Object.assign(place(c, { floor, rug, fringe, pattern, sweeper, crumbs, lump }), { lumpAt: toScene(c, s)(v(lc.x + 2, lc.y - 2)) });
});

// ---------------------------------------------------------------- rewards

/**
 * A reward cookie: a round biscuit in three-quarter view with a visible
 * edge, baked cracks and chocolate chips, shaded from the upper left.
 * `bite: true` takes a bite out of the right side. Parts: biscuit, edge,
 * crumbs, chips, shade.
 */
export const rewardCookie = define({
  key: "reward-cookie", category: "learning", tr: "ödül kurabiyesi", en: "reward cookie",
  use: "reward signal, treat for good behaviour, reinforcement",
  parts: ["biscuit", "edge", "shade", "crumbs", "chips"],
}, (c: Vec, o: ObjOpts & { bite?: boolean } = {}) => {
  const s = scale(o, 170);
  const R = s.R.fork(9);
  const rx = 46, ry = 30, th = 9;
  const ph = R.range(0, 6);
  let rim = Array.from({ length: 140 }, (_, i) => { const a = (i / 140) * Math.PI * 2; const k = 1 + 0.025 * Math.sin(a * 5 + ph) + 0.015 * Math.sin(a * 11 + ph * 2); return v(Math.cos(a) * rx * k, -th / 2 + Math.sin(a) * ry * k); });
  const bc = v(rx * 0.95, -th / 2 - ry * 0.25), br = 13;
  if (o.bite) rim = rim.map((p) => { const d = Math.hypot((p.x - bc.x) / br, (p.y - bc.y) / (br * 0.7)); if (d >= 1) return p; const a = Math.atan2(p.y - bc.y, p.x - bc.x); const k = 1 + 0.08 * Math.sin(a * 9); return v(bc.x + Math.cos(a) * br * k, bc.y + Math.sin(a) * br * 0.7 * k); });
  const wall = sideWall(s, rim, th);
  const biscuit = fig(pen(rim.map((p) => s.P(p.x, p.y)).concat([s.P(rim[0].x, rim[0].y), s.P(rim[2].x, rim[2].y)]), { width: s.w, wobble: 0.35, taper: [0.03, 0.08], color: s.o.color, seed: s.n() }));
  const edge = fig(...wall.lines);
  const top = insidePoly(rim);
  const shade = fig(
    shadeIn(s, wall.band, wall.bbox, { tone: (p) => 0.5 + p.x / 90, spacing: 1.3, angle: Math.PI / 2 - 0.15 }),
    shadeIn(s, and(top, (p) => { const e = Math.hypot(p.x / rx, (p.y + th / 2) / ry); return e > 0.8 && p.x / rx + (p.y + th / 2) / ry > 0.45; }), [-rx, -th / 2 - ry, 2 * rx, 2 * ry], { tone: (p) => Math.min(1, (Math.hypot(p.x / rx, (p.y + th / 2) / ry) - 0.78) * 4), spacing: 1.2, angle: 1.0 }),
  );
  // cracks and pits in the baked surface
  const crumbs = fig(...Array.from({ length: 7 }, () => {
    const a = R.range(0, 6.28), r = R.range(0.2, 0.75); const p = v(Math.cos(a) * rx * r, -th / 2 + Math.sin(a) * ry * r);
    const d = R.range(0, 6.28);
    return stroke(s, [p, v(p.x + Math.cos(d) * 3, p.y + Math.sin(d) * 1.6), v(p.x + Math.cos(d + 0.6) * 6, p.y + Math.sin(d + 0.6) * 3)], { width: s.w * 0.45, alpha: 0.8 });
  }));
  const chipList: Stroke[] = [];
  const placed: Vec[] = [];
  for (let tries = 0; placed.length < 9 && tries < 200; tries++) {
    const a = R.range(0, 6.28), r = Math.sqrt(R()) * 0.8; const p = v(Math.cos(a) * rx * r, -th / 2 + Math.sin(a) * ry * r);
    if (!top(p) || placed.some((q) => Math.hypot(q.x - p.x, (q.y - p.y) * 1.4) < 15)) continue;
    placed.push(p);
    const cr = R.range(3.4, 4.8);
    const chip = Array.from({ length: 7 }, (_, i) => { const b = (i / 7) * Math.PI * 2 + R.range(-0.2, 0.2); const k = R.range(0.75, 1.1); return v(p.x + Math.cos(b) * cr * k, p.y + Math.sin(b) * cr * 0.65 * k); });
    chipList.push(closedStroke(s, chip, { width: s.w * 0.7 }));
    chipList.push(...shadeIn(s, insidePoly(chip), [p.x - cr - 1, p.y - cr, 2 * cr + 2, 2 * cr], { tone: 1, spacing: 0.7, cross: true }).strokes);
  }
  const chips = fig(...chipList);
  return place(c, { biscuit, edge, shade, crumbs, chips });
});

/**
 * A dog's bone-shaped treat, lying flat and turned a little, with visible
 * thickness and a few baked pits. Parts: treat, edge, shade, marks.
 */
export const dogTreat = define({
  key: "dog-treat", category: "learning", tr: "köpek ödül kemiği", en: "dog treat bone",
  use: "reward for a trained dog, reinforcement learning, Pavlov",
  parts: ["treat", "edge", "shade", "marks"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 140);
  const R = s.R.fork(4);
  // outline from a union of a shaft and four lobes, traced by angle sweeps
  const lob = 12, cy = 10.5, cx = 40, sh = 7.5;
  const arcPts = (cc: Vec, a0: number, a1: number) => ellipsePts(cc, lob, lob, a0, a1, 22).slice(1);
  const q = Math.sqrt(lob * lob - (cy - sh) ** 2), nq = Math.sqrt(lob * lob - cy * cy);
  const right: Vec[] = [v(0, -sh - 0.5), v(cx - q - 6, -sh - 0.2),
    ...arcPts(v(cx, -cy), Math.atan2(cy - sh, -q), Math.PI * 2 + Math.atan2(cy, nq)),
    ...arcPts(v(cx, cy), Math.atan2(-cy, nq), Math.PI * 2 + Math.atan2(sh - cy, -q)),
    v(cx - q - 6, sh + 0.2)];
  const outlineRaw = [...right, v(0, sh + 0.5), ...right.slice(1).map((p) => v(-p.x, -p.y))];
  const tilt = -0.22, squash = 0.62;
  const tf = (p: Vec) => { const q = rot(p, tilt); return v(q.x, q.y * squash - 4); };
  const outline = spline(outlineRaw.map(tf), 0.8);
  const th = 5;
  const wall = sideWall(s, outline, th);
  const treat = fig(closedStroke(s, outlineRaw.filter((_, i) => i % 2 === 0).map(tf), { width: s.w }));
  const edge = fig(...wall.lines);
  const top = insidePoly(outline);
  const shade = fig(
    shadeIn(s, wall.band, wall.bbox, { tone: (p) => 0.55 + p.x / 120, spacing: 1.2, angle: Math.PI / 2 - 0.2 }),
    shadeIn(s, top, [-60, -30, 120, 50], { tone: (p) => Math.max(0, (p.x - 30) / 25 + (p.y + 4) / 14), spacing: 1.6 }),
  );
  const marks = fig(...Array.from({ length: 9 }, () => { const p = tf(v(R.range(-44, 44), R.range(-4, 4))); return blot(s, p, R.range(0.5, 0.9)); }).flat(),
    stroke(s, [tf(v(-26, -2)), tf(v(-10, -3)), tf(v(14, -3))], { width: s.w * 0.4, alpha: 0.6 }));
  return place(c, { treat, edge, shade, marks });
});

/**
 * The carrot and the stick: a knotted stick held out on a diagonal with a
 * carrot dangling from a string at its tip. `o.accent` colours the carrot.
 * Parts: stick, string, carrot, leaves, shade.
 */
export const carrotStick = define({
  key: "carrot-stick", category: "learning", tr: "havuç ve sopa", en: "carrot and stick",
  use: "incentives, reward and punishment, a lure the agent chases",
  parts: ["stick", "shade", "string", "leaves", "carrot"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 240);
  const R = s.R.fork(2);
  const A = v(-62, 46), B = v(34, -44);
  const dir = v((B.x - A.x), (B.y - A.y)); const Ld = Math.hypot(dir.x, dir.y); const d = v(dir.x / Ld, dir.y / Ld); const nrm = v(-d.y, d.x);
  const along = (t: number, off: number) => v(A.x + dir.x * t + nrm.x * off, A.y + dir.y * t + nrm.y * off);
  const halfW = (t: number) => 3.8 - t * 1.8;
  const sideL = Array.from({ length: 9 }, (_, i) => along(i / 8, -halfW(i / 8) + R.range(-0.2, 0.2)));
  const sideR = Array.from({ length: 9 }, (_, i) => along(i / 8, halfW(i / 8) + R.range(-0.2, 0.2)));
  const stick = fig(
    stroke(s, sideL), stroke(s, sideR),
    ellipse(s, along(1, 0), 1.6, 1.2, { width: s.w * 0.7 }),
    ellipse(s, along(0, 0), 2.6, 1.6, { width: s.w * 0.7 }),
    // a knot and a cut twig
    ellipse(s, along(0.42, 0.3), 1.3, 0.8, { width: s.w * 0.5, rotation: Math.atan2(d.y, d.x) }),
    stroke(s, [along(0.62, -halfW(0.62)), along(0.66, -5), along(0.69, -7.5)], { width: s.w * 0.7 }),
    stroke(s, [along(0.645, -halfW(0.64)), along(0.68, -4.6), along(0.7, -7)], { width: s.w * 0.5 }),
    ...[0.15, 0.3, 0.55, 0.78].map((t) => stroke(s, [along(t, -0.8), along(t + 0.06, -0.2), along(t + 0.1, 0.6)], { width: s.w * 0.35, alpha: 0.7 })),
  );
  const shadeStick = fig(...[[0.04, 0.55, 1.3], [0.3, 0.9, 2.1], [0.08, 0.35, 2.4], [0.6, 0.97, 1.0]].map(([t0, t1, off]) => stroke(s, Array.from({ length: 5 }, (_, i) => { const t = t0 + ((t1 - t0) * i) / 4; return along(t, Math.min(off, halfW(t) - 0.5)); }), { width: s.w * 0.4, alpha: 0.85 })));
  const tip = along(0.985, 0);
  const top = v(tip.x + 12, tip.y + 38);
  const string = fig(stroke(s, [tip, v(tip.x + 5, tip.y + 16), v(tip.x + 9, tip.y + 28), top], { width: s.w * 0.5 }),
    ellipse(s, v(tip.x + 0.3, tip.y + 1.6), 2.2, 1.2, { width: s.w * 0.45 }));
  // carrot hangs from its crown, tip down, slightly swinging
  const ang = 0.12;
  const T = (x: number, y: number) => add(top, rot(v(x, y), ang));
  const body = [T(-7.5, 3), T(-8, 9), T(-6.5, 20), T(-4, 32), T(-1.2, 44), T(0.4, 47), T(2, 42), T(5, 30), T(7.5, 17), T(8.2, 7), T(7, 2.6), T(0, 1.5)];
  const carrot = fig(
    closedStroke(s, body, { color: o.accent ?? s.o.color }),
    ...[8, 13, 19, 25, 31, 37].map((y, i) => { const w = 7.8 * (1 - y / 50); const sd = i % 2 ? 1 : -1; return stroke(s, [T(sd * w, y), T(sd * w * 0.45, y + 1.4), T(sd * w * 0.1, y + 1.2)], { width: s.w * 0.45, color: o.accent ?? s.o.color }); }),
    shadeIn(s, and(insidePoly(body), (p) => { const q = rot(v(p.x - top.x, p.y - top.y), -ang); return q.x > 1.2 - q.y * 0.03; }), [top.x - 10, top.y, 22, 50], { tone: (p) => { const q = rot(v(p.x - top.x, p.y - top.y), -ang); return 0.4 + q.x / 10; }, spacing: 1.2, angle: -0.6, color: o.accent ?? s.o.color }),
  );
  const leaves = fig(...[-0.9, -0.45, 0, 0.45, 0.85].map((a, i) => {
    const len = 13 + (i % 2) * 4; const b = add(T(0, 2), polar(-Math.PI / 2 + a * 0.9 + ang, len));
    const m = add(T(0, 2), polar(-Math.PI / 2 + a * 0.9 + ang + 0.15, len * 0.55));
    return [stroke(s, [T(a * 2, 2), m, b], { width: s.w * 0.6 }), ...[0.35, 0.6, 0.82].map((t) => { const q = v(T(0, 2).x + (b.x - T(0, 2).x) * t, T(0, 2).y + (b.y - T(0, 2).y) * t); const sideA = polar(-Math.PI / 2 + a + 0.9, 3.2 * (1 - t * 0.5)); return seg(s, q, add(q, sideA), { width: s.w * 0.35 }); })];
  }).flat());
  return place(c, { stick, shade: shadeStick, string, leaves, carrot });
});


// ---------------------------------------------------------------- prizes

/**
 * A trophy cup on a plinth: a flared bowl with two loop handles, a knotted
 * stem, a round foot and a square base with a blank plate. Parts: bowl,
 * handles, stem, plinth, shade. Handle `plate` (scene centre of the blank
 * plate, for a label).
 */
export const trophy = define({
  key: "trophy", category: "learning", tr: "kupa", en: "trophy cup",
  use: "winning, the objective achieved, a prize the agent optimises for",
  parts: ["bowl", "handles", "stem", "plinth", "shade"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 240);
  const top = -40, rx = 28, ry = 5.5;
  const leftSide = [v(-rx, top), v(-27, top + 12), v(-22, top + 26), v(-13, top + 37), v(-5, top + 43), v(-3.4, top + 46)];
  const rightSide = leftSide.map((p) => v(-p.x, p.y));
  const bowlPoly = [...ellipsePts(v(0, top), rx, ry, Math.PI, Math.PI * 2, 16), ...rightSide.slice(1), ...leftSide.slice(1).reverse()];
  const bowl = fig(
    ellipse(s, v(0, top), rx, ry, { width: s.w * 1.05 }),
    ellipse(s, v(0, top + 0.3), rx - 2.2, ry - 1.1, { width: s.w * 0.5 }),
    stroke(s, leftSide), stroke(s, rightSide),
    // a raised band around the bowl
    stroke(s, ellipsePts(v(0, top + 13), 26.5, 4.5, 0.05, Math.PI - 0.05, 18), { width: s.w * 0.55 }),
    stroke(s, ellipsePts(v(0, top + 16), 25, 4.5, 0.05, Math.PI - 0.05, 18), { width: s.w * 0.55 }),
  );
  const handle = (sg: number) => fig(
    stroke(s, [v(sg * 26.5, top + 5), v(sg * 38, top + 3), v(sg * 44, top + 12), v(sg * 38, top + 24), v(sg * 20, top + 31)].map((p) => v(p.x, p.y)), { width: s.w * 0.95 }),
    stroke(s, [v(sg * 27, top + 9), v(sg * 36, top + 8), v(sg * 39, top + 13), v(sg * 34, top + 21), v(sg * 22, top + 26.5)], { width: s.w * 0.7 }),
  );
  const handles = fig(handle(-1), handle(1));
  const fy = 22;
  const stem = fig(
    seg(s, v(-3.4, top + 46), v(-3, 6), { width: s.w * 0.8 }), seg(s, v(3.4, top + 46), v(3, 6), { width: s.w * 0.8 }),
    ellipse(s, v(0, 8.5), 6.5, 2.4, { width: s.w * 0.8 }),
    stroke(s, [v(-3, 11), v(-4, 15), v(-10, 19), v(-16, fy)], { width: s.w * 0.85 }),
    stroke(s, [v(3, 11), v(4, 15), v(10, 19), v(16, fy)], { width: s.w * 0.85 }),
    stroke(s, ellipsePts(v(0, fy), 16, 3.4, 0, Math.PI, 18), { width: s.w * 0.85 }),
    seg(s, v(-16, fy), v(-16, fy + 2.5), { width: s.w * 0.7 }), seg(s, v(16, fy), v(16, fy + 2.5), { width: s.w * 0.7 }),
    stroke(s, ellipsePts(v(0, fy + 2.5), 16, 3.4, 0, Math.PI, 18), { width: s.w * 0.85 }),
  );
  const pb = 28, ph = 18, d = v(7, -4.5);
  const F = [v(-24, pb), v(24, pb), v(24, pb + ph), v(-24, pb + ph)];
  const plinth = fig(
    ...segs(s, F, {}, true),
    ...segs(s, [v(-24, pb), add(v(-24, pb), d), add(v(24, pb), d), v(24, pb)], { width: s.w * 0.9 }),
    ...segs(s, [add(v(24, pb), d), add(v(24, pb + ph), d), v(24, pb + ph)], { width: s.w * 0.9 }),
    ...segs(s, [v(-11, pb + 5), v(11, pb + 5), v(11, pb + 13), v(-11, pb + 13)], { width: s.w * 0.55 }, true),
    seg(s, v(-24, pb + 2.2), v(24, pb + 2.2), { width: s.w * 0.4, alpha: 0.7 }),
  );
  const inBowl = insidePoly(bowlPoly);
  const shade = fig(
    // bowl: dark on the right, a bright vertical highlight left of centre
    shadeIn(s, and(inBowl, (p) => p.y > top + 1 && !(p.x > -18 && p.x < -12)), [-rx, top, 2 * rx, 47], { tone: (p) => Math.max(0, 0.25 + p.x / 34 + (p.y - top) / 140) + (p.x < -18 ? 0.25 : 0), spacing: 1.5, angle: Math.PI / 2 - 0.25 }),
    // the dark inside of the cup, seen past the rim
    shadeIn(s, insideEllipse(v(0, top + 0.3), rx - 2.4, ry - 1.3), [-rx, top - ry, 2 * rx, 2 * ry], { tone: (p) => 0.55 - p.x / 60, spacing: 1.1, angle: 0.1 }),
    shadeIn(s, (p) => p.x > 0.5 && p.x < 3.2 && p.y > top + 46 && p.y < 19, [0, 5, 4, 15], { tone: 1, spacing: 1.0 }),
    shadeIn(s, insidePoly([v(24, pb), add(v(24, pb), d), add(v(24, pb + ph), d), v(24, pb + ph)]), [24, pb - 5, 8, ph + 5], { tone: 0.95, spacing: 1.1, cross: true }),
    shadeIn(s, insidePoly(F), [-24, pb, 48, ph], { tone: (p) => 0.15 + (p.x + 24) / 90, spacing: 1.8, angle: Math.PI / 2 }),
    groundShadow(s, v(14, pb + ph + 1.5), 22, 2.2, { tone: 0.6 }),
  );
  return Object.assign(place(c, { bowl, handles, stem, plinth, shade }), { plate: toScene(c, s)(v(0, pb + 9)) });
});

/** Raised faceted star: lines from the centre to every point, facets shaded by a light from the upper left. */
function facetStar(s: Kit, cc: Vec, R0: number, r0: number, hgt: number, o: { squash?: number; width?: number } = {}) {
  const sq = o.squash ?? 1;
  const pts = Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / 5; const rr = i % 2 ? r0 : R0; return v(cc.x + Math.cos(a) * rr, cc.y + Math.sin(a) * rr * sq); });
  const L = [-0.55, -0.65, 0.75]; const ln = Math.hypot(...L); const Lu = L.map((x) => x / ln);
  const lines: Stroke[] = [poly(s, pts, { width: o.width ?? s.w }, true), ...pts.map((p, i) => seg(s, cc, p, { width: s.w * (i % 2 ? 0.35 : 0.5), alpha: 0.85 }))];
  const facets = pts.map((A, i) => {
    const B = pts[(i + 1) % 10];
    const a = [A.x - cc.x, A.y - cc.y, -hgt], b = [B.x - cc.x, B.y - cc.y, -hgt];
    let n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    if (n[2] < 0) n = n.map((x) => -x);
    const nl = Math.hypot(...n);
    const dot = (n[0] * Lu[0] + n[1] * Lu[1] + n[2] * Lu[2]) / nl;
    const tone = Math.max(0, Math.min(1, (0.9 - dot) * 1.6));
    const tri = [cc, A, B];
    return shadeIn(s, insidePoly(tri), [Math.min(cc.x, A.x, B.x), Math.min(cc.y, A.y, B.y), Math.abs(Math.max(cc.x, A.x, B.x) - Math.min(cc.x, A.x, B.x)), Math.abs(Math.max(cc.y, A.y, B.y) - Math.min(cc.y, A.y, B.y))], { tone, spacing: 1.2, angle: Math.atan2(A.y - cc.y, A.x - cc.x) + 0.2 });
  });
  return { pts, lines, shade: fig(...facets) };
}

/**
 * A medal on a ribbon: two straps meeting at a clasp, a ring, and a round
 * medal with a raised rim and a faceted star. `o.accent` colours the
 * ribbon's centre stripes. Parts: ribbon, stripes, clasp, disc, emblem, shade.
 */
export const medal = define({
  key: "medal", category: "learning", tr: "madalya", en: "medal",
  use: "a prize, a high score, being rewarded for performance",
  parts: ["ribbon", "stripes", "clasp", "disc", "emblem", "shade"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 220);
  const Lp = [v(-30, -50), v(-16, -50), v(5, -16), v(-8, -16)];
  const Rp = [v(16, -50), v(30, -50), v(8, -16), v(-5, -16)];
  const lerp = (a: Vec, b: Vec, t: number) => v(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
  const ribbon = fig(
    seg(s, Lp[0], Lp[1]), seg(s, Lp[1], Lp[2]), seg(s, Lp[3], Lp[0]),
    seg(s, Rp[0], Rp[1]), seg(s, Rp[1], Rp[2]), seg(s, Rp[0], lerp(Rp[0], Rp[3], 0.76)),
  );
  const stripeL = [lerp(Lp[0], Lp[1], 0.38), lerp(Lp[0], Lp[1], 0.62), lerp(Lp[3], Lp[2], 0.62), lerp(Lp[3], Lp[2], 0.38)];
  const stripeR = [lerp(Rp[0], Rp[1], 0.38), lerp(Rp[0], Rp[1], 0.62), lerp(Rp[3], Rp[2], 0.62), lerp(Rp[3], Rp[2], 0.38)];
  const col = o.accent ?? s.o.color;
  const inL = insidePoly(Lp);
  const stripes = fig(
    seg(s, stripeL[0], stripeL[3], { width: s.w * 0.5, color: col }), seg(s, stripeL[1], stripeL[2], { width: s.w * 0.5, color: col }),
    seg(s, stripeR[0], lerp(stripeR[0], stripeR[3], 0.78), { width: s.w * 0.5, color: col }), seg(s, stripeR[1], lerp(stripeR[1], stripeR[2], 0.7), { width: s.w * 0.5, color: col }),
    shadeIn(s, insidePoly(stripeL), [-30, -50, 40, 36], { tone: 0.75, spacing: 1.2, color: col, angle: 0.3 }),
    shadeIn(s, and(insidePoly(stripeR), not(inL)), [-10, -50, 40, 36], { tone: 0.95, spacing: 1.1, color: col, angle: 0.3 }),
  );
  const cy = 18, r = 27;
  const clasp = fig(
    ...segs(s, [v(-11, -16), v(11, -16), v(11, -10), v(-11, -10)], { width: s.w * 0.9 }, true),
    ellipse(s, v(0, -6.5), 3.4, 4.2, { width: s.w * 0.8 }),
  );
  const disc = fig(
    ring(s, v(0, cy), r, { width: s.w * 1.05, squash: 1 }),
    stroke(s, ellipsePts(v(1.8, cy + 1.8), r, r, -Math.PI / 4 + 0.06, (3 * Math.PI) / 4 - 0.06, 30), { width: s.w * 0.9 }),
    ring(s, v(0, cy), r - 4.5, { width: s.w * 0.55 }),
    ...Array.from({ length: 36 }, (_, i) => { const a = (i / 36) * Math.PI * 2; return seg(s, v(Math.cos(a) * (r - 4.2), cy + Math.sin(a) * (r - 4.2)), v(Math.cos(a) * (r - 2.2), cy + Math.sin(a) * (r - 2.2)), { width: s.w * 0.3, alpha: 0.8 }); }),
  );
  const st = facetStar(s, v(0, cy + 1), 16, 7, 6, { width: s.w * 0.8 });
  const emblem = fig(...st.lines, st.shade);
  const shade = fig(
    shadeIn(s, (p) => Math.hypot(p.x - 1.8, p.y - cy - 1.8) < r && Math.hypot(p.x, p.y - cy) > r, [-r, cy - r, 2 * r + 3, 2 * r + 3], { tone: 1, spacing: 0.9 }),
    shadeIn(s, (p) => { const d = Math.hypot(p.x, p.y - cy); return d < r - 0.5 && d > r - 4.5; }, [-r, cy - r, 2 * r, 2 * r], { tone: lit(v(0, cy), r, 1.1), spacing: 1.2 }),
    shadeIn(s, and(insidePoly(Rp), not(inL), not(insidePoly(stripeR)), (p) => p.y < -16), [-10, -50, 42, 36], { tone: 0.5, spacing: 1.5, angle: -1.1 }),
    shadeIn(s, and(inL, not(insidePoly(stripeL)), (p) => p.y < -16 && p.x > lerp(Lp[1], Lp[2], (p.y + 50) / 36).x - 4), [-30, -50, 40, 36], { tone: 0.5, spacing: 1.5, angle: -1.1 }),
  );
  return place(c, { ribbon, stripes, clasp, disc, emblem, shade });
});

/**
 * A gold star: a raised five-pointed star with faceted arms and a visible
 * edge, the teacher's sticker for a job well done. Parts: star, edge,
 * facets, shade. `o.accent` colours the outline.
 */
export const goldStar = define({
  key: "gold-star", category: "learning", tr: "altın yıldız", en: "gold star",
  use: "a reward token, praise, a score going up, a good grade",
  parts: ["star", "edge", "facets", "shade"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 180);
  const st = facetStar(s, v(0, 2), 52, 22, 14, { squash: 0.92 });
  const outline = st.pts.flatMap((p, i) => { const q = st.pts[(i + 1) % 10]; return Array.from({ length: 12 }, (_, k) => v(p.x + ((q.x - p.x) * k) / 12, p.y + ((q.y - p.y) * k) / 12)); });
  const wall = sideWall(s, outline, 4.5);
  const star = fig(st.lines[0]);
  const edge = fig(...wall.lines);
  const facets = fig(...st.lines.slice(1), st.shade);
  const shade = fig(shadeIn(s, wall.band, wall.bbox, { tone: 0.9, spacing: 1.0, angle: Math.PI / 2 - 0.3 }));
  return place(c, { star, edge, facets, shade });
});

// ---------------------------------------------------------------- dials

/**
 * A round wall thermostat: a thick bezel, a recessed face with a 270° scale
 * (a snowflake at the cold end, a sun at the hot end), a set-point mark and
 * a needle. `value` 0..1 sets the needle, `target` 0..1 the set-point mark
 * (`o.accent` colours it). The needle is built pointing up around the dial
 * centre; rotate it with `needle.rotated(needleAngle(x))`. Parts: body,
 * shade, scale, marks, setPoint, needle.
 */
export const thermostat = define({
  key: "thermostat", category: "learning", tr: "termostat", en: "thermostat",
  use: "feedback control, a goal set-point vs the measured value, homeostasis",
  parts: ["body", "shade", "scale", "marks", "setPoint", "needle"],
}, (c: Vec, o: ObjOpts & { value?: number; target?: number } = {}) => {
  const s = scale(o, 200);
  const R0 = 46, R1 = 39;
  const ang = (x: number) => (3 * Math.PI) / 4 + x * 1.5 * Math.PI;
  const body = fig(
    ring(s, v(0, 0), R0, { width: s.w * 1.1, squash: 1 }),
    stroke(s, ellipsePts(v(2.6, 2.6), R0, R0, -Math.PI / 4 + 0.06, (3 * Math.PI) / 4 - 0.06, 36), { width: s.w }),
    ring(s, v(0, 0), R1, { width: s.w * 0.8 }),
    ring(s, v(0, 0), R1 - 2, { width: s.w * 0.4, alpha: 0.7 }),
  );
  const shade = fig(
    shadeIn(s, (p) => Math.hypot(p.x - 2.6, p.y - 2.6) < R0 && Math.hypot(p.x, p.y) > R0, [-R0, -R0, 2 * R0 + 3, 2 * R0 + 3], { tone: 1, spacing: 0.9 }),
    shadeIn(s, (p) => { const d = Math.hypot(p.x, p.y); return d < R0 - 0.6 && d > R1 + 0.6; }, [-R0, -R0, 2 * R0, 2 * R0], { tone: (p) => lit(v(0, 0), R0, 1.15)(p) - 0.15, spacing: 1.4 }),
    // the face is recessed: its upper-left lip casts a thin shadow inside
    shadeIn(s, (p) => { const d = Math.hypot(p.x, p.y); return d < R1 - 0.5 && d > R1 - 4.5 && p.x + p.y < -8; }, [-R1, -R1, 2 * R1, 2 * R1], { tone: (p) => Math.min(1, (-p.x - p.y) / 45), spacing: 1.1, angle: 0.8 }),
  );
  const scaleTicks = fig(
    stroke(s, ellipsePts(v(0, 0), 33.5, 33.5, ang(0), ang(1), 60), { width: s.w * 0.5 }),
    ...Array.from({ length: 31 }, (_, i) => { const a = ang(i / 30); const major = i % 5 === 0; return seg(s, polar(a, major ? 27.5 : 30), polar(a, 33.5), { width: s.w * (major ? 0.7 : 0.4) }); }),
  );
  const snow = v(-10, 24), sun = v(10, 24);
  const marks = fig(
    ...[0, 1, 2].map((k) => { const d = polar((k * Math.PI) / 3 + Math.PI / 2, 3.6); return seg(s, v(snow.x - d.x, snow.y - d.y), v(snow.x + d.x, snow.y + d.y), { width: s.w * 0.45 }); }),
    ring(s, sun, 1.8, { width: s.w * 0.5 }), ...Array.from({ length: 8 }, (_, k) => seg(s, add(sun, polar((k * Math.PI) / 4, 2.8)), add(sun, polar((k * Math.PI) / 4, 4.3)), { width: s.w * 0.4 })),
  );
  const ta = ang(o.target ?? 0.62);
  const tri = [polar(ta, 34.2), add(polar(ta, 38.2), polar(ta + Math.PI / 2, 2.4)), add(polar(ta, 38.2), polar(ta - Math.PI / 2, 2.4))];
  const setPoint = fig(poly(s, tri, { width: s.w * 0.6, color: o.accent ?? s.o.color }, true), shadeIn(s, insidePoly(tri), [-40, -40, 80, 80], { tone: 1, spacing: 0.6, color: o.accent ?? s.o.color }));
  const nd = [v(0, -29), v(2.1, -2), v(0, 7), v(-2.1, -2)];
  const needle = fig(
    poly(s, nd, { width: s.w * 0.7 }, true),
    shadeIn(s, and(insidePoly(nd), (p) => p.x > 0), [0, -29, 3, 36], { tone: 1, spacing: 0.7, angle: Math.PI / 2 }),
    ring(s, v(0, 0), 4.2, { width: s.w * 0.8 }), ...blot(s, v(0, 0), 1.3),
  );
  const needleAngle = (x: number) => ang(x) + Math.PI / 2;
  needle.rotated(needleAngle(o.value ?? 0.4));
  return Object.assign(place(c, { body, shade, scale: scaleTicks, marks, setPoint, needle }), { needleAngle });
});

/**
 * A panel meter: a boxy housing seen a little from the side, an arched
 * window with a scale, a red zone at the top end (`o.accent`) and a needle on
 * a pivot. `value` 0..1. The needle is built pointing straight up around its
 * pivot; rotate it with `needle.rotated(needleAngle(x))`. Parts: housing,
 * shade, scale, zone, needle.
 */
export const gauge = define({
  key: "gauge", category: "learning", tr: "gösterge", en: "gauge meter",
  use: "a measured quantity, loss or reward read off a meter, a proxy metric",
  parts: ["housing", "shade", "scale", "zone", "needle"],
}, (c: Vec, o: ObjOpts & { value?: number } = {}) => {
  const s = scale(o, 200);
  const W = 50, T = -38, B = 34, dx = 7, dy = -5;
  const pv = v(0, 20), r = 38;
  const ang = (x: number) => Math.PI + 0.25 + x * (Math.PI - 0.5);
  const F = [v(-W, T), v(W, T), v(W, B), v(-W, B)];
  const housing = fig(
    ...segs(s, F, { width: s.w * 1.05 }, true),
    ...segs(s, [v(-W, T), v(-W + dx, T + dy), v(W + dx, T + dy), v(W, T)], { width: s.w * 0.9 }),
    ...segs(s, [v(W + dx, T + dy), v(W + dx, B + dy), v(W, B)], { width: s.w * 0.9 }),
    stroke(s, ellipsePts(pv, r + 4, r + 4, Math.PI, Math.PI * 2, 40), { width: s.w * 0.8 }),
    seg(s, v(-r - 4, pv.y), v(r + 4, pv.y), { width: s.w * 0.8 }),
    ...[v(-W + 5, T + 5), v(W - 5, T + 5), v(-W + 5, B - 5), v(W - 5, B - 5)].map((p) => ring(s, p, 1.6, { width: s.w * 0.5 })),
  );
  const shade = fig(
    shadeIn(s, insidePoly([v(W, T), v(W + dx, T + dy), v(W + dx, B + dy), v(W, B)]), [W, T + dy, dx, B - T - dy], { tone: 0.95, spacing: 1.0, cross: true }),
    shadeIn(s, insidePoly([v(-W, T), v(-W + dx, T + dy), v(W + dx, T + dy), v(W, T)]), [-W, T + dy, 2 * W + dx, -dy], { tone: 0.3, spacing: 1.4, angle: 0 }),
    shadeIn(s, and(insidePoly(F), (p) => Math.hypot(p.x - pv.x, p.y - pv.y) > r + 4.5 || p.y > pv.y + 0.6), [-W, T, 2 * W, B - T], { tone: (p) => Math.max(0, (p.x + W) / (3 * W) - 0.1 + (p.y - T) / 400), spacing: 2.0, angle: Math.PI / 2 - 0.2 }),
    // the window's upper lip shadows the dial face
    shadeIn(s, (p) => { const d = Math.hypot(p.x - pv.x, p.y - pv.y); return p.y < pv.y && d < r + 3.5 && d > r + 0.5; }, [-r - 4, pv.y - r - 4, 2 * r + 8, r + 4], { tone: (p) => 0.3 + (pv.x - p.x) / (2 * r) * 0.5, spacing: 1.1 }),
  );
  const scaleTicks = fig(
    stroke(s, ellipsePts(pv, r - 6, r - 6, ang(0), ang(1), 40), { width: s.w * 0.5 }),
    ...Array.from({ length: 21 }, (_, i) => { const a = ang(i / 20); const major = i % 5 === 0; return seg(s, add(pv, polar(a, r - (major ? 13 : 10))), add(pv, polar(a, r - 6)), { width: s.w * (major ? 0.7 : 0.4) }); }),
  );
  const zc = o.accent ?? s.o.color;
  const zone = shadeIn(s, (p) => { const d = Math.hypot(p.x - pv.x, p.y - pv.y); const a = Math.atan2(p.y - pv.y, p.x - pv.x) + Math.PI * 2; return d > r - 5.5 && d < r - 1.5 && a > ang(0.8) && a < ang(1); }, [0, pv.y - r, r, r], { tone: 1, spacing: 0.8, color: zc, angle: 0.5 });
  const nd = [v(0, -(r - 3)), v(1.5, -2), v(-1.5, -2)];
  const needle = fig(
    poly(s, nd, { width: s.w * 0.6 }, true),
    stroke(s, ellipsePts(v(0, 0), 6.5, 6.5, Math.PI, Math.PI * 2, 16), { width: s.w * 0.8 }),
    shadeIn(s, (p) => p.y < -0.3 && Math.hypot(p.x, p.y) < 6.2 && p.x > -1, [-6, -6, 12, 6], { tone: 0.9, spacing: 0.8 }),
  );
  needle.at(s.P(pv.x, pv.y).x, s.P(pv.x, pv.y).y);
  const needleAngle = (x: number) => ang(x) + Math.PI / 2;
  needle.rotated(needleAngle(o.value ?? 0.35));
  return Object.assign(place(c, { housing, shade, scale: scaleTicks, zone, needle }), { needleAngle });
});

// ---------------------------------------------------------------- mechanism

/**
 * Meshing gears (2 or 3, `count`): spur gears with spoked or webbed bodies and
 * hubs, teeth interlocked. Each gear is built around its own axle, so a scene
 * can spin it: `gearA.rotated(t)`, `gearB.rotated(t * turns[1])`, ...
 * Parts: gearA, gearB, gearC (empty when count = 2), shade (static rim and
 * hub shading, round so it is unaffected by rotation). Handles: `turns`
 * (rotation multipliers), `centers` (scene coords).
 */
export const gears = define({
  key: "gears", category: "learning", tr: "dişliler", en: "meshing gears",
  use: "mechanism, optimisation machinery, parts working together, a process",
  parts: ["gearA", "gearB", "gearC", "shade"],
}, (c: Vec, o: ObjOpts & { count?: 2 | 3 } = {}) => {
  const s = scale(o, 240);
  const m = 3.6;
  const ns = [18, 11, 8];
  const rp = ns.map((n) => (n * m) / 2);
  const A = v(-30, 10);
  const tA = -0.45, tB = 0.78;
  const B = add(A, polar(tA, rp[0] + rp[1] + 0.9));
  const C = add(B, polar(tB, rp[1] + rp[2] + 0.9));
  const phA = tA;
  const phB = tA + Math.PI + Math.PI / ns[1];
  const phC = tB + Math.PI - (phB - tB) * (ns[1] / ns[2]) + Math.PI / ns[2];
  const geo = (n: number) => { const r = (n * m) / 2; return { r, tip: r + m * 0.9, root: r - m * 1.1, rim: r - m * 1.15 - Math.max(3, r * 0.14), hub: Math.max(4.2, r * 0.24) }; };
  const gear = (n: number, ph: number, cen: Vec) => {
    const g = geo(n);
    const P = (2 * Math.PI) / n;
    const pts: Vec[] = [];
    for (let i = 0; i < n; i++) {
      const a = ph + i * P;
      pts.push(polar(a - 0.27 * P, g.root), polar(a - 0.12 * P, g.tip), polar(a + 0.12 * P, g.tip), polar(a + 0.27 * P, g.root), polar(a + 0.5 * P, g.root - 0.3));
    }
    const out: Stroke[] = [poly(s, pts, { width: s.w * 0.95 }, true), ring(s, v(0, 0), g.rim, { width: s.w * 0.7 }), ring(s, v(0, 0), g.hub, { width: s.w * 0.75 }), ring(s, v(0, 0), 1.8, { width: s.w * 0.6 })];
    // keyway in the bore
    out.push(...segs(s, [polar(ph - 0.5, 1.8), polar(ph - 0.3, 3), polar(ph + 0.3, 3), polar(ph + 0.5, 1.8)], { width: s.w * 0.45 }));
    if (g.r > 16) {
      const k = 5;
      for (let i = 0; i < k; i++) {
        const a = ph + 0.3 + (i * 2 * Math.PI) / k;         const e = Math.asin(Math.min(0.9, (g.hub * 0.45) / g.hub)), e2 = Math.asin(Math.min(0.9, (g.hub * 0.45) / g.rim));
        out.push(seg(s, polar(a - e, g.hub), polar(a - e2, g.rim), { width: s.w * 0.6 }), seg(s, polar(a + e, g.hub), polar(a + e2, g.rim), { width: s.w * 0.6 }));
      }
    } else {
      // a solid web with lightening holes
      const k = 4;
      for (let i = 0; i < k; i++) out.push(ring(s, polar(ph + 0.6 + (i * 2 * Math.PI) / k, (g.hub + g.rim) / 2), (g.rim - g.hub) * 0.3, { width: s.w * 0.5 }));
    }
    const f = fig(...out);
    const q = s.P(cen.x, cen.y);
    f.at(q.x, q.y);
    return f;
  };
  const three = (o.count ?? 3) === 3;
  const gearA = gear(ns[0], phA, A), gearB = gear(ns[1], phB, B), gearC = three ? gear(ns[2], phC, C) : fig();
  const cents = three ? [A, B, C] : [A, B];
  const shade = fig(...cents.map((cc, i) => {
    const g = geo(ns[i]);
    return shadeIn(s, (p) => { const d = Math.hypot(p.x - cc.x, p.y - cc.y); return (d > g.rim + 0.6 && d < g.root - 0.6) || (d > 2.4 && d < g.hub - 0.6); }, [cc.x - g.root, cc.y - g.root, 2 * g.root, 2 * g.root], { tone: (p) => lit(cc, g.root, 1.2)(p) - 0.05, spacing: 1.2 });
  }));
  return Object.assign(place(c, { gearA, gearB, gearC, shade }), { turns: [1, -ns[0] / ns[1], ns[0] / ns[2]], centers: cents.map(toScene(c, s)) });
});

// ---------------------------------------------------------------- aim

/**
 * A dartboard with darts in it, for bias vs variance: `spread` (0..1, the
 * scatter, default 0.3) and `bias` (0..1 offset of the group's centre, or a
 * design-unit vector) place `n` darts (default 5) from the seed. Parts: board,
 * wires, shade, darts. Handles: `hits` (scene coords of dart tips), `aim`
 * (scene coords of the group's mean).
 */
export const dartboard = define({
  key: "dartboard", category: "learning", tr: "dart tahtası", en: "dartboard",
  use: "bias vs variance, accuracy vs precision, aiming at an objective",
  parts: ["board", "wires", "shade", "darts"],
}, (c: Vec, o: ObjOpts & { spread?: number; bias?: number | Vec; n?: number } = {}) => {
  const s = scale(o, 240);
  const R = s.R.fork(21);
  const Ro = 46, Rd = 37.5, Rdi = 34.5, Rt = 23.5, Rti = 20.5, Rb = 6, Rbb = 2.6;
  const board = fig(
    ring(s, v(0, 0), Ro, { width: s.w * 1.1, squash: 1 }),
    stroke(s, ellipsePts(v(1.6, 1.6), Ro, Ro, -Math.PI / 4 + 0.06, (3 * Math.PI) / 4 - 0.06, 40), { width: s.w }),
  );
  const segA = (k: number) => -Math.PI / 2 - Math.PI / 20 + (k * Math.PI) / 10;
  const wires = fig(
    ...[Rd, Rdi, Rt, Rti, Rb].map((r) => ring(s, v(0, 0), r, { width: s.w * 0.6 })),
    ...Array.from({ length: 20 }, (_, k) => seg(s, polar(segA(k), Rb), polar(segA(k), Rd), { width: s.w * 0.45 })),
  );
  const segOf = (p: Vec) => Math.floor((((Math.atan2(p.y, p.x) + Math.PI / 2 + Math.PI / 20) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) / (Math.PI / 10));
  const shade = fig(
    shadeIn(s, (p) => Math.hypot(p.x - 1.6, p.y - 1.6) < Ro && Math.hypot(p.x, p.y) > Ro + 0.3, [-Ro, -Ro, 2 * Ro + 3, 2 * Ro + 3], { tone: 1, spacing: 0.8 }),
    // the outer number ring, dark and round
    shadeIn(s, (p) => { const d = Math.hypot(p.x, p.y); return d > Rd + 0.8 && d < Ro - 0.8; }, [-Ro, -Ro, 2 * Ro, 2 * Ro], { tone: (p) => 0.5 + lit(v(0, 0), Ro, 0.5)(p), spacing: 1.3 }),
    // alternating segments: dark singles on even, dark double/treble on odd
    shadeIn(s, (p) => {
      const d = Math.hypot(p.x, p.y); const k = segOf(p);
      const single = (d > Rb + 0.6 && d < Rti - 0.6) || (d > Rt + 0.6 && d < Rdi - 0.6);
      const ringCell = (d > Rti + 0.5 && d < Rt - 0.5) || (d > Rdi + 0.5 && d < Rd - 0.5);
      return k % 2 === 0 ? single : ringCell;
    }, [-Rd, -Rd, 2 * Rd, 2 * Rd], { tone: 0.9, spacing: 1.0, angle: 0.9 }),
    shadeIn(s, (p) => { const d = Math.hypot(p.x, p.y); return d > Rbb && d < Rb - 0.6; }, [-Rb, -Rb, 2 * Rb, 2 * Rb], { tone: 0.5, spacing: 1.0 }),
    blot(s, v(0, 0), Rbb * 0.8),
  );
  const b = o.bias ?? 0;
  const off = typeof b === "number" ? polar(-0.7, b * Rd) : b;
  const sp = (o.spread ?? 0.3) * Rd;
  const hits = Array.from({ length: o.n ?? 5 }, () => { let p: Vec; let tries = 0; do { p = v(off.x + R.normal(sp), off.y + R.normal(sp)); } while (Math.hypot(p.x, p.y) > Ro - 3 && tries++ < 20); return p; });
  const dart = (h: Vec) => {
    const dir = v(0.6, -0.8);
    const at = (t: number, n = 0) => v(h.x + (dir.x * t - dir.y * n) * 0.7, h.y + (dir.y * t + dir.x * n) * 0.7);
    const barrel = [at(2.5, -1.1), at(4, -1.5), at(9, -1.4), at(10, -0.6), at(10, 0.6), at(9, 1.4), at(4, 1.5), at(2.5, 1.1)];
    const finA = [at(13, 0.3), at(18, 4.2), at(21, 4.2), at(20.5, 0.4)], finB = [at(13, -0.3), at(18, -4.2), at(21, -4.2), at(20.5, -0.4)];
    return [
      // a short cast shadow on the board, falling down-right
      seg(s, v(h.x + 1, h.y + 0.6), v(h.x + 7, h.y + 3.5), { width: s.w * 1.1, alpha: 0.35 }),
      seg(s, at(0), at(2.6), { width: s.w * 0.5 }),
      poly(s, barrel, { width: s.w * 0.6 }, true),
      ...shadeIn(s, insidePoly(barrel), [h.x - 12, h.y - 12, 24, 24], { tone: 1, spacing: 0.6, angle: Math.atan2(dir.y, dir.x) + 1.4 }).strokes,
      ...[5, 6.5, 8].map((t) => seg(s, at(t, -1.45), at(t, 1.45), { width: s.w * 0.35 })),
      seg(s, at(10), at(21), { width: s.w * 0.6 }),
      poly(s, finA, { width: s.w * 0.55 }, true), poly(s, finB, { width: s.w * 0.55 }, true),
      ...shadeIn(s, insidePoly(finB), [h.x - 25, h.y - 25, 50, 50], { tone: 0.8, spacing: 0.8, angle: 0.3 }).strokes,
    ];
  };
  const darts = fig(...hits.flatMap(dart));
  const mean = v(hits.reduce((a, p) => a + p.x, 0) / hits.length, hits.reduce((a, p) => a + p.y, 0) / hits.length);
  return Object.assign(place(c, { board, wires, shade, darts }), { hits: hits.map(toScene(c, s)), aim: toScene(c, s)(mean) });
});

// ---------------------------------------------------------------- optimisation

/**
 * Gradient descent in one dimension: a valley drawn as a ground section, a
 * ball resting on the slope and the faint ghosts of its earlier steps.
 * Options: `step` (which gradient-descent iterate the ball sits at, default
 * 3), `lr` (step size, default 9), `start` (-1..1 along the valley, default
 * -0.95), `local: true` adds a small local dip on the left. Parts: ground,
 * valley, trail, ball (built around its own centre: move it with
 * `ball.at(...)`). Handles: `iterates` (scene centres of the ball for steps
 * 0..24), `valley` (scene points along the curve), `minimum` (scene point).
 */
export const gradientValley = define({
  key: "gradient-valley", category: "learning", tr: "gradyan inişi vadisi", en: "gradient descent valley",
  use: "gradient descent, optimisation, rolling downhill to a minimum, local minima",
  parts: ["ground", "valley", "trail", "ball"],
}, (c: Vec, o: ObjOpts & { step?: number; lr?: number; start?: number; local?: boolean } = {}) => {
  const s = scale(o, 200);
  const X = 70, rb = 6.5;
  const y = (x: number) => 30 - 60 * (1 - Math.exp(-(((x - 6) / 40) ** 2))) + (o.local ? 7 * Math.exp(-(((x + 40) / 7) ** 2)) : 0);
  const dy = (x: number) => (y(x + 0.01) - y(x - 0.01)) / 0.02;
  const curve = Array.from({ length: 57 }, (_, i) => { const x = -X + (2 * X * i) / 56; return v(x, y(x)); });
  const centre = (x: number) => { const t = dy(x); const l = Math.hypot(1, t); return v(x + (t / l) * rb, y(x) - (1 / l) * rb); };
  const xs: number[] = [(o.start ?? -0.8) * X];
  for (let k = 0; k < 24; k++) xs.push(Math.max(-X, Math.min(X, xs[k] + (o.lr ?? 14) * dy(xs[k]))));
  const step = Math.max(0, Math.min(24, o.step ?? 4));
  const bottom = 44;
  const ground = shadeIn(s, (p) => p.x > -X && p.x < X && p.y > y(p.x) + 0.8 && p.y < bottom, [-X, -32, 2 * X, 78], { tone: (p) => Math.max(0, 0.85 - (p.y - y(p.x)) / 22 + (p.x > 6 ? 0.1 : 0)), spacing: 1.3, angle: 0.9 });
  const valley = fig(stroke(s, curve, { width: s.w * 1.1 }),
    ...Array.from({ length: 9 }, (_, i) => { const x = -X + 8 + i * 16 + (i % 2) * 3; const yy = y(x) + 6 + (i % 3) * 4; return stroke(s, [v(x - 3, yy), v(x, yy + 0.6), v(x + 3.5, yy + 0.2)], { width: s.w * 0.4, alpha: 0.6 }); }));
  const trail = fig(...xs.slice(0, step).flatMap((x, k) => {
    const p = centre(x), q = centre(xs[k + 1]);
    const mid = v((p.x + q.x) / 2, Math.min(p.y, q.y) - 5);
    return [ring(s, p, rb, { width: s.w * 0.45, alpha: 0.5 }), stroke(s, [v(p.x + rb * 0.7, p.y - rb * 0.8), mid, v(q.x - rb * 0.6, q.y - rb * 0.9)], { width: s.w * 0.4, alpha: 0.55 })];
  }));
  const bc = centre(xs[step]);
  const ball = fig(
    ring(s, v(0, 0), rb, { width: s.w * 0.95 }),
    shadeIn(s, insideEllipse(v(0, 0), rb - 0.5, rb - 0.5), [-rb, -rb, 2 * rb, 2 * rb], { tone: lit(v(-1, -1), rb, 1.2), spacing: 0.9, cross: true }),
  );
  const bp = s.P(bc.x, bc.y);
  ball.at(bp.x, bp.y);
  const S = toScene(c, s);
  let mi = 0; for (let i = 0; i < curve.length; i++) if (curve[i].y > curve[mi].y) mi = i;
  return Object.assign(place(c, { ground, valley, trail, ball }), { iterates: xs.map((x) => S(centre(x))), valley: curve.map(S), minimum: S(curve[mi]) });
});

/**
 * A funnel: many scattered bits of data pour in at the wide mouth, one drop
 * comes out of the spout. Compression, distillation, training a model on a
 * dataset. Parts: dataIn, funnel, inside, shade, out (the drop; `o.accent`).
 */
export const funnel = define({
  key: "funnel", category: "learning", tr: "huni", en: "funnel",
  use: "compression, distilling data into a model, many inputs one output",
  parts: ["dataIn", "funnel", "inside", "shade", "out"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 220);
  const R = s.R.fork(13);
  const ty = -18, rx = 36, ry = 8.5, ny = 18, nr = 4.6, sy = 38, sr = 3.6;
  const dataIn = fig(...Array.from({ length: 34 }, (_, i) => {
    const yy = R.range(-50, -21); const spread = 20 + (-yy - 20) * 0.45;
    const p = v(R.range(-spread, spread), yy);
    if (yy > ty - ry && !insideEllipse(v(0, ty), rx - 4, ry - 1.5)(p)) p.y = ty - ry - R.range(1, 6);
    const kind = i % 4;
    if (kind === 0) return ring(s, p, R.range(0.8, 1.2), { width: s.w * 0.5 });
    if (kind === 1) { const d = R.range(0.8, 1.2); return poly(s, [v(p.x - d, p.y - d), v(p.x + d, p.y - d), v(p.x + d, p.y + d), v(p.x - d, p.y + d)], { width: s.w * 0.45 }, true); }
    return blot(s, p, R.range(0.5, 0.8));
  }).flat());
  const funnelF = fig(
    ellipse(s, v(0, ty), rx, ry, { width: s.w * 1.05 }),
    stroke(s, ellipsePts(v(0, ty + 1.4), rx + 0.6, ry + 0.6, 0.15, Math.PI - 0.15, 20), { width: s.w * 0.5 }),
    stroke(s, [v(-rx, ty), v(-rx * 0.55, ty + 14), v(-nr - 0.4, ny)]), stroke(s, [v(rx, ty), v(rx * 0.55, ty + 14), v(nr + 0.4, ny)]),
    stroke(s, ellipsePts(v(0, ny), nr, 1.4, 0, Math.PI, 10), { width: s.w * 0.7 }),
    seg(s, v(-nr + 0.6, ny + 1), v(-sr, sy)), seg(s, v(nr - 0.6, ny + 1), v(sr, sy)),
    ellipse(s, v(0, sy), sr, 1.1, { width: s.w * 0.7 }),
  );
  const inside = fig(
    shadeIn(s, insideEllipse(v(0, ty), rx - 1.2, ry - 1), [-rx, ty - ry, 2 * rx, 2 * ry], { tone: (p) => 0.6 - p.x / 70 + (p.y < ty ? 0.1 : -0.15), spacing: 1.3, angle: 1.2 }),
    ellipse(s, v(0, ty + 3), 2.6, 0.9, { width: s.w * 0.6 }),
  );
  const shade = fig(
    shadeIn(s, and(insidePoly([v(-rx, ty), v(-nr, ny), v(nr, ny), v(rx, ty), v(rx, ty + 30)]), not(insideEllipse(v(0, ty), rx, ry)), insidePoly([v(-rx - 1, ty), v(-nr - 0.3, ny), v(nr + 0.3, ny), v(rx + 1, ty)])), [-rx, ty, 2 * rx, ny - ty], { tone: (p) => Math.max(0, 0.25 + p.x / rx * 0.8), spacing: 1.1, angle: Math.PI / 2 + 0.4 }),
    shadeIn(s, (p) => p.y > ny + 1 && p.y < sy && p.x > 0.3 && p.x < sr - (sy - p.y) * (sr - nr + 0.6) / (sy - ny) * -1 - 0.4, [0, ny, 6, sy - ny], { tone: 1, spacing: 0.8 }),
  );
  const dc = o.accent ?? s.o.color;
  const drop = [v(0, sy + 3), v(1.8, sy + 6.5), v(2.2, sy + 8.5), v(0, sy + 10.5), v(-2.2, sy + 8.5), v(-1.8, sy + 6.5)];
  const out = fig(closedStroke(s, drop, { width: s.w * 0.7, color: dc }), shadeIn(s, insidePoly(drop), [-3, sy + 3, 6, 8], { tone: 1, spacing: 0.7, color: dc }));
  return place(c, { dataIn, funnel: funnelF, inside, shade, out });
});

// ---------------------------------------------------------------- growth

/** A leaf from `b` toward angle `a`: outline, midrib, hatching on its lower half. */
function leaf(s: Kit, b: Vec, a: number, len: number, wid: number) {
  const L = (t: number, w: number) => add(b, rot(v(t * len, w * wid), a));
  const upper = [L(0, 0), L(0.25, -0.75), L(0.6, -0.85), L(0.85, -0.45), L(1, 0)];
  const lower = [L(1, 0), L(0.85, 0.45), L(0.6, 0.85), L(0.25, 0.75), L(0, 0)];
  const shape = [...spline(upper, 0.6), ...spline(lower, 0.6)];
  return [
    stroke(s, upper, { width: s.w * 0.75 }), stroke(s, lower, { width: s.w * 0.75 }),
    stroke(s, [L(0, 0), L(0.5, 0.05), L(0.92, 0)], { width: s.w * 0.4 }),
    ...[0.3, 0.5, 0.7].flatMap((t) => [seg(s, L(t, 0.03), L(t + 0.12, -0.55), { width: s.w * 0.3, alpha: 0.7 }), seg(s, L(t, 0.03), L(t + 0.12, 0.55), { width: s.w * 0.3, alpha: 0.7 })]),
    ...shadeIn(s, and(insidePoly(shape), (p) => { const q = rot(v(p.x - b.x, p.y - b.y), -a); return q.y * Math.sign(Math.cos(a) || 1) > 0.4; }), [Math.min(b.x, L(1, 0).x) - wid, Math.min(b.y, L(1, 0).y) - wid, Math.abs(len) + 2 * wid, Math.abs(len) + 2 * wid], { tone: 0.55, spacing: 1.0, angle: a + 0.9 }).strokes,
  ];
}

/**
 * A seed sprouting in a section of soil, in four stages (`stage` 0..3):
 * 0 the seed alone, 1 a root and a hooked shoot breaking the surface,
 * 2 a stem with seed leaves open, 3 a young plant with true leaves and a bud.
 * Draw stages in turn for growth over training. Parts: soil, seed, roots,
 * stem, leaves.
 */
export const sprout = define({
  key: "sprout", category: "learning", tr: "filizlenen tohum", en: "sprouting seed",
  use: "growth, learning over training time, a model maturing, potential",
  parts: ["soil", "seed", "roots", "stem", "leaves"],
}, (c: Vec, o: ObjOpts & { stage?: number } = {}) => {
  const s = scale(o, 220);
  const R = s.R.fork(31);
  const st = Math.max(0, Math.min(3, Math.round(o.stage ?? 2)));
  const gy = 10, W = 48;
  const surf = Array.from({ length: 13 }, (_, i) => v(-W + (2 * W * i) / 12, gy + R.range(-1, 1) - (Math.abs(i - 6) < 2 ? 1.2 : 0)));
  const lowY = (x: number) => 46 - Math.cos((x / W) * 1.4) * 3;
  const pebbles = Array.from({ length: 9 }, () => ({ p: v(R.range(-W + 6, W - 6), R.range(gy + 8, 42)), r: R.range(1.4, 2.8) })).filter((q) => Math.hypot(q.p.x, q.p.y - 24) > 11 && Math.abs(q.p.x - 1) > 5);
  const surfY = (x: number) => { for (let i = 1; i < surf.length; i++) if (x <= surf[i].x) { const t = (x - surf[i - 1].x) / (surf[i].x - surf[i - 1].x); return surf[i - 1].y + (surf[i].y - surf[i - 1].y) * t; } return gy; };
  const seedC = v(0, 26);
  const soil = fig(
    stroke(s, surf, { width: s.w }),
    stroke(s, Array.from({ length: 9 }, (_, i) => { const x = -W + 4 + ((2 * W - 8) * i) / 8; return v(x, lowY(x) + R.range(-0.8, 0.8)); }), { width: s.w * 0.45, alpha: 0.6 }),
    ...pebbles.map((q) => ellipse(s, q.p, q.r, q.r * 0.7, { width: s.w * 0.5, rotation: R.range(-0.5, 0.5) })),
    shadeIn(s, (p) => p.x > -W && p.x < W && p.y > surfY(p.x) + 1 && p.y < lowY(p.x) && !pebbles.some((q) => Math.hypot(p.x - q.p.x, (p.y - q.p.y) * 1.3) < q.r + 0.8) && Math.hypot((p.x - seedC.x) / 9, (p.y - seedC.y) / 7) > 1 && !(st > 0 && Math.abs(p.x - 1) < 2.6 && p.y < seedC.y) && !(st > 0 && Math.abs(p.x) < 2.2 && p.y > seedC.y), [-W, gy - 2, 2 * W, 40], { tone: (p) => Math.max(0.2, 0.55 - Math.abs(p.x) / (W * 2.2) + (p.y - gy) / 120), spacing: 1.3, angle: 0.7 }),
  );
  const seed = fig(
    ellipse(s, seedC, 6, 4.2, { rotation: -0.3, width: s.w * 0.9 }),
    stroke(s, [v(seedC.x - 4.5, seedC.y + 1.2), v(seedC.x, seedC.y - 0.4), v(seedC.x + 4.6, seedC.y - 2)], { width: s.w * 0.4 }),
    shadeIn(s, and(insideEllipse(seedC, 5.6, 3.8), (p) => p.y > seedC.y - 0.5 + (p.x - seedC.x) * -0.3), [seedC.x - 6, seedC.y - 4, 12, 8], { tone: 0.8, spacing: 0.8 }),
  );
  const roots = fig(...(st >= 1 ? [
    stroke(s, [v(seedC.x + 1, seedC.y + 3.5), v(seedC.x + 0.5, seedC.y + 9), v(seedC.x - 1, seedC.y + 14), v(seedC.x + 0.4, seedC.y + (st >= 2 ? 19 : 16))], { width: s.w * 0.7 }),
    ...(st >= 2 ? [[-1, 31, -6], [1, 33, 6], [-1, 37, -5], [1, 39, 5]].map(([sg, yy, dx]) => stroke(s, [v(seedC.x + sg * 0.3, yy), v(seedC.x + dx * 0.6, yy + 1.5), v(seedC.x + dx, yy + 4)], { width: s.w * 0.4 })) : []),
  ] : []));
  const stemTop = st === 1 ? v(1.5, gy - 4) : st === 2 ? v(1, -22) : v(-1, -46);
  const stemPts = st === 0 ? [] : st === 1
    ? [v(seedC.x + 1, seedC.y - 3), v(1.5, gy + 6), v(1.8, gy - 2), v(-1, gy - 5), v(-4, gy - 3)]
    : st === 2 ? [v(seedC.x + 1, seedC.y - 3), v(1.4, gy), v(0.6, -6), stemTop] : [v(seedC.x + 1, seedC.y - 3), v(1.4, gy), v(0, -10), v(-1.5, -30), stemTop];
  const stem = fig(...(stemPts.length ? [
    stroke(s, stemPts.map((p) => v(p.x - 1, p.y)), { width: s.w * 0.75 }),
    stroke(s, stemPts.map((p) => v(p.x + 1, p.y)), { width: s.w * 0.75 }),
  ] : []));
  const lv: Stroke[] = [];
  if (st === 1) lv.push(closedStroke(s, [v(-4, gy - 3), v(-7, gy - 1), v(-9, gy + 1.6), v(-5.5, gy + 1), v(-3.5, gy - 1)], { width: s.w * 0.6 }));
  if (st === 2) lv.push(...leaf(s, v(0, -21), Math.PI + 0.45, 17, 6), ...leaf(s, v(2, -21), -0.45, 17, 6), ...leaf(s, v(1, -23), -Math.PI / 2 - 0.15, 7, 3));
  if (st === 3) {
    lv.push(...leaf(s, v(-0.5, -12), Math.PI + 0.35, 18, 6.5), ...leaf(s, v(1.5, -12), -0.3, 18, 6.5));
    lv.push(...leaf(s, v(-1.5, -28), Math.PI + 0.65, 16, 5.5), ...leaf(s, v(0, -30), -0.6, 16, 5.5));
    // the bud at the tip
    const bt = stemTop;
    lv.push(closedStroke(s, [v(bt.x, bt.y - 6), v(bt.x + 2.8, bt.y - 2), v(bt.x + 2, bt.y + 1), v(bt.x - 2, bt.y + 1), v(bt.x - 2.8, bt.y - 2)], { width: s.w * 0.7 }),
      stroke(s, [v(bt.x - 2.4, bt.y), v(bt.x - 4.5, bt.y - 3.5)], { width: s.w * 0.5 }), stroke(s, [v(bt.x + 2.4, bt.y), v(bt.x + 4.5, bt.y - 3.5)], { width: s.w * 0.5 }),
      ...shadeIn(s, insidePoly([v(bt.x, bt.y - 6), v(bt.x + 2.8, bt.y - 2), v(bt.x + 2, bt.y + 1), v(bt.x + 0.3, bt.y + 1)]), [bt.x, bt.y - 6, 3, 7], { tone: 0.9, spacing: 0.7 }).strokes);
  }
  const leaves = fig(...lv);
  return place(c, { soil, seed, roots, stem, leaves });
});

// ---------------------------------------------------------------- teaching

/**
 * A school chalkboard in a wooden frame with a chalk tray, a stick of chalk
 * and a felt eraser; the slate is lightly toned and clear for the scene to write on.
 * Parts: frame, slate (a light hatch and the top bar's shadow), tray, chalk. Handle `area` ({x, y, w, h} of the slate
 * in scene coords).
 */
export const chalkboard = define({
  key: "chalkboard", category: "learning", tr: "kara tahta", en: "chalkboard",
  use: "teaching, a lesson, supervised learning from a teacher, writing a formula",
  parts: ["frame", "slate", "tray", "chalk"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 200);
  const R = s.R.fork(17);
  const X0 = -80, X1 = 80, Y0 = -46, Y1 = 34, f = 6;
  const frame = fig(
    ...segs(s, [v(X0, Y0), v(X1, Y0), v(X1, Y1), v(X0, Y1)], { width: s.w * 1.05 }, true),
    ...segs(s, [v(X0 + f, Y0 + f), v(X1 - f, Y0 + f), v(X1 - f, Y1 - f), v(X0 + f, Y1 - f)], { width: s.w * 0.8 }, true),
    seg(s, v(X0, Y0), v(X0 + f, Y0 + f), { width: s.w * 0.5 }), seg(s, v(X1, Y0), v(X1 - f, Y0 + f), { width: s.w * 0.5 }),
    seg(s, v(X1, Y1), v(X1 - f, Y1 - f), { width: s.w * 0.5 }), seg(s, v(X0, Y1), v(X0 + f, Y1 - f), { width: s.w * 0.5 }),
    // wood grain along the bars
    ...Array.from({ length: 8 }, (_, i) => { const yy = Y0 + 1.5 + R.range(0, f - 3); const x = R.range(X0 + 8, X1 - 40); return stroke(s, [v(x, yy), v(x + 12, yy + R.range(-0.4, 0.4)), v(x + R.range(20, 34), yy)], { width: s.w * 0.3, alpha: 0.7 }); }),
    ...Array.from({ length: 6 }, (_, i) => { const side = i % 2 ? X1 - f + 1.5 : X0 + 1.5; const xx = side + R.range(0, f - 3); const yy = R.range(Y0 + 10, Y1 - 30); return stroke(s, [v(xx, yy), v(xx + R.range(-0.4, 0.4), yy + 12), v(xx, yy + R.range(18, 26))], { width: s.w * 0.3, alpha: 0.7 }); }),
  );
  const slate = fig(
    // the top bar's shadow on the slate and a few faint ghosts of erased chalk
    shadeIn(s, (p) => p.x > X0 + f + 0.5 && p.x < X1 - f - 0.5 && p.y > Y0 + f + 0.5 && p.y < Y0 + f + 3.2 - (p.x - X0) * 0.008, [X0 + f, Y0 + f, X1 - X0 - 2 * f, 4], { tone: 0.7, spacing: 0.9, angle: 0.9 }),
    shadeIn(s, (p) => p.x > X0 + f + 0.5 && p.x < X0 + f + 2.6 && p.y > Y0 + f + 0.5 && p.y < Y1 - f - 0.5, [X0 + f, Y0 + f, 3, Y1 - Y0 - 2 * f], { tone: 0.6, spacing: 0.9, angle: 0.9 }),
    shadeIn(s, insideRect(X0 + f + 0.5, Y0 + f + 0.5, X1 - X0 - 2 * f - 1, Y1 - Y0 - 2 * f - 1), [X0 + f, Y0 + f, X1 - X0 - 2 * f, Y1 - Y0 - 2 * f], { tone: 0.3, spacing: 1.5, angle: 0.75, alpha: 0.5 }),
  );
  const ty = Y1, d = 5;
  const tray = fig(
    ...segs(s, [v(X0 + 4, ty), v(X0 + 1, ty + d), v(X1 - 1, ty + d), v(X1 - 4, ty)], { width: s.w * 0.9 }),
    seg(s, v(X0 + 1, ty + d + 2.4), v(X1 - 1, ty + d + 2.4), { width: s.w * 0.9 }),
    seg(s, v(X0 + 1, ty + d), v(X0 + 1, ty + d + 2.4), { width: s.w * 0.7 }), seg(s, v(X1 - 1, ty + d), v(X1 - 1, ty + d + 2.4), { width: s.w * 0.7 }),
    shadeIn(s, insideRect(X0 + 1, ty + d, X1 - X0 - 2, 2.4), [X0, ty + d, X1 - X0, 3], { tone: 0.85, spacing: 0.8, angle: 0 }),
  );
  // a chalk stick lying on the tray and a felt eraser
  const ch = (x: number) => [
    ...segs(s, [v(x, ty + 2.2), v(x + 13, ty + 1.2)], { width: s.w * 0.6 }), ...segs(s, [v(x + 0.3, ty + 4.2), v(x + 13.3, ty + 3.2)], { width: s.w * 0.6 }),
    ellipse(s, v(x + 13.15, ty + 2.2), 0.8, 1.0, { width: s.w * 0.5 }), stroke(s, [v(x, ty + 2.2), v(x - 0.7, ty + 3.2), v(x + 0.3, ty + 4.2)], { width: s.w * 0.5 }),
  ];
  const E = [v(-58, ty - 1), v(-36, ty - 1), v(-34, ty + 2), v(-56, ty + 2)];
  const chalk = fig(
    ...ch(30),
    ...segs(s, E, { width: s.w * 0.8 }, true),
    ...segs(s, [v(-58, ty - 1), v(-58, ty - 4.5), v(-36, ty - 4.5), v(-36, ty - 1)], { width: s.w * 0.8 }),
    seg(s, v(-56, ty - 4.5), v(-54, ty - 6.5), { width: s.w * 0.6 }), seg(s, v(-54, ty - 6.5), v(-34, ty - 6.5), { width: s.w * 0.6 }), seg(s, v(-36, ty - 4.5), v(-34, ty - 6.5), { width: s.w * 0.6 }),
    seg(s, v(-34, ty - 6.5), v(-34, ty + 2), { width: s.w * 0.6 }),
    shadeIn(s, insidePoly([v(-58, ty - 1), v(-36, ty - 1), v(-34, ty + 2), v(-56, ty + 2)]), [-58, ty - 1, 24, 3], { tone: 1, spacing: 0.6, angle: 0, cross: true }),
    shadeIn(s, insidePoly([v(-36, ty - 4.5), v(-34, ty - 6.5), v(-34, ty + 2), v(-36, ty - 1)]), [-36, ty - 7, 2, 9], { tone: 0.8, spacing: 0.7 }),
  );
  const S = toScene(c, s);
  const a = S(v(X0 + f, Y0 + f)), b = S(v(X1 - f, Y1 - f));
  return Object.assign(place(c, { frame, slate, tray, chalk }), { area: { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y } });
});

/**
 * An abacus: a wooden frame with `rows` rods (default 5) of ten beads each;
 * `values` (per row, top first) is how many beads have been pushed to the
 * right. Parts: frame, rods, beads, shade. Handle `beadAt(row, i)` (scene
 * centre of bead i in a row, counting from the left).
 */
export const abacus = define({
  key: "abacus", category: "learning", tr: "abaküs", en: "abacus",
  use: "counting, arithmetic, early computation, keeping a tally of reward",
  parts: ["frame", "rods", "beads", "shade"],
}, (c: Vec, o: ObjOpts & { rows?: number; values?: number[] } = {}) => {
  const s = scale(o, 200);
  const rows = Math.max(1, Math.min(8, o.rows ?? 5));
  const X0 = -72, X1 = 72, Y0 = -46, Y1 = 40, bar = 6, d = v(5, -4);
  const vals = o.values ?? [3, 7, 1, 5, 0, 2, 8, 4].slice(0, rows);
  const frame = fig(
    ...segs(s, [v(X0, Y0), v(X1, Y0), v(X1, Y1), v(X0, Y1)], { width: s.w * 1.05 }, true),
    ...segs(s, [v(X0 + bar, Y0 + bar), v(X1 - bar, Y0 + bar), v(X1 - bar, Y1 - bar), v(X0 + bar, Y1 - bar)], { width: s.w * 0.75 }, true),
    ...segs(s, [v(X0, Y0), add(v(X0, Y0), d), add(v(X1, Y0), d), add(v(X1, Y1), d), v(X1, Y1)], { width: s.w * 0.85 }),
    seg(s, v(X1, Y0), add(v(X1, Y0), d), { width: s.w * 0.7 }),
    // little feet
    ...[X0 + 6, X1 - 10].flatMap((x) => segs(s, [v(x, Y1), v(x, Y1 + 3), v(x + 6, Y1 + 3), v(x + 6, Y1)], { width: s.w * 0.7 })),
  );
  const ry = (r: number) => Y0 + bar + ((Y1 - Y0 - 2 * bar) * (r + 0.5)) / rows;
  const rods = fig(...Array.from({ length: rows }, (_, r) => seg(s, v(X0 + bar, ry(r)), v(X1 - bar, ry(r)), { width: s.w * 0.55 })));
  const bw = 3.6, bh = Math.min(5.6, ((Y1 - Y0 - 2 * bar) / rows) * 0.42), gap = 7.4;
  const bx = (r: number, i: number) => { const right = 10 - Math.max(0, Math.min(10, vals[r] ?? 0)); return i < right ? X0 + bar + 4.4 + i * gap : X1 - bar - 4.4 - (9 - i) * gap; };
  const beads = fig(...Array.from({ length: rows }, (_, r) => Array.from({ length: 10 }, (_, i) => {
    const p = v(bx(r, i), ry(r));
    const sh = [v(p.x, p.y - bh), v(p.x + bw * 0.8, p.y - bh * 0.7), v(p.x + bw, p.y), v(p.x + bw * 0.8, p.y + bh * 0.7), v(p.x, p.y + bh), v(p.x - bw * 0.8, p.y + bh * 0.7), v(p.x - bw, p.y), v(p.x - bw * 0.8, p.y - bh * 0.7)];
    return [closedStroke(s, sh, { width: s.w * 0.7 }), ...shadeIn(s, insidePoly(sh), [p.x - bw, p.y - bh, 2 * bw, 2 * bh], { tone: (q) => Math.min(1, Math.max(0, 0.25 + (q.x - p.x) / bw * 0.6 + (q.y - p.y) / bh * 0.4)), spacing: 0.75, angle: 1.2 }).strokes];
  }).flat()).flat());
  const shade = fig(
    shadeIn(s, insidePoly([v(X1, Y0), add(v(X1, Y0), d), add(v(X1, Y1), d), v(X1, Y1)]), [X1, Y0 + d.y, d.x, Y1 - Y0 - d.y], { tone: 0.95, spacing: 0.9, cross: true }),
    shadeIn(s, insidePoly([v(X0, Y0), add(v(X0, Y0), d), add(v(X1, Y0), d), v(X1, Y0)]), [X0, Y0 + d.y, X1 - X0 + d.x, -d.y], { tone: 0.35, spacing: 1.2, angle: 0 }),
    shadeIn(s, (p) => (p.y > Y1 - bar && p.y < Y1 && p.x > X0 && p.x < X1) || (p.x > X1 - bar && p.x < X1 && p.y > Y0 && p.y < Y1), [X0, Y0, X1 - X0, Y1 - Y0], { tone: 0.55, spacing: 1.3, angle: Math.PI / 2 - 0.3 }),
  );
  const S = toScene(c, s);
  return Object.assign(place(c, { frame, rods, beads, shade }), { beadAt: (r: number, i: number) => S(v(bx(r, i), ry(r))) });
});
