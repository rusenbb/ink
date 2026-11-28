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
 * Goodhart's law: a rug on a patch of wooden floor in three-quarter view.
 * Its near corner is peeled back, showing the flap's underside and the
 * mound of dust and crumbs swept under it; in the middle the fabric bulges
 * over more hidden dirt (the border and medallion lines ride up over it).
 * The sweeper lies beside it in the same perspective: a broom (default) or,
 * with `sweeper: "robot"`, a robot vacuum disc. The bulge's shading and
 * wrinkles are the last part, so a scene can draw the tidy-looking rug first.
 * Parts: floor, rug (outline and the peeled flap), fringe, pattern, sweeper,
 * crumbs (the hidden pile), lump. Handles `lumpAt`, `pileAt` (scene points).
 */
export const goodhartRug = define({
  key: "goodhart-rug", category: "learning", tr: "halı altına süpürülmüş toz", en: "dirt swept under the rug",
  use: "Goodhart's law, reward hacking, the measure looks clean but the goal is missed",
  parts: ["floor", "rug", "fringe", "pattern", "sweeper", "crumbs", "lump"],
}, (c: Vec, o: ObjOpts & { sweeper?: "broom" | "robot" } = {}) => {
  const s = scale(o, 200);
  const R = s.R.fork(3);
  // floor plane: u across, w away from the viewer, in perspective
  const pr = (u: number, w: number) => { const Z = 3 + w; return v((270 * u) / Z, -207 + 620 / Z); };
  const prV = (q: Vec) => pr(q.x, q.y);
  const unpr = (p: Vec) => { const Z = 620 / (p.y + 207); return v((p.x * Z) / 270, Z - 3); };
  const lerpF = (a: Vec, b: Vec, t: number) => v(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
  /** split a polyline into the runs where keep() holds, sampled finely */
  const runsOf = (pts: Vec[], keep: (q: Vec) => boolean, step = 0.01) => {
    const out: Vec[][] = []; let run: Vec[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const n = Math.max(1, Math.ceil(Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y) / step));
      for (let k = 0; k <= n; k++) { if (k === 0 && i > 0) continue; const q = lerpF(pts[i], pts[i + 1], k / n); if (keep(q)) run.push(q); else { if (run.length > 1) out.push(run); run = []; } }
    }
    if (run.length > 1) out.push(run);
    return out;
  };
  const penS = (pts: Vec[], o2: Parameters<typeof stroke>[2] = {}) => pen(pts.map((p) => s.P(p.x, p.y)), { width: s.w, wobble: 0.3, taper: [0.04, 0.1], color: s.o.color, ...o2, seed: s.n() });
  // the rug, turned a little on the floor; (a, b) are its own coordinates
  const rc = v(-0.04, 0.02), ra = 0.22, rca = Math.cos(ra), rsa = Math.sin(ra);
  const Lv = (q: Vec) => v(rc.x + q.x * rca - q.y * rsa, rc.y + q.x * rsa + q.y * rca);
  const toL = (q: Vec) => { const x = q.x - rc.x, y = q.y - rc.y; return v(x * rca + y * rsa, -x * rsa + y * rca); };
  const prL = (q: Vec) => prV(Lv(q));
  const u0 = -0.58, u1 = 0.58, w0 = -0.34, w1 = 0.34;
  // the bulge: a soft rise in the fabric, in design units of height
  const lc = v(0.16, -0.12), H = 9, sa = 0.18, sb = 0.12;
  const hL = (q: Vec) => H * Math.exp(-(((q.x - lc.x) / sa) ** 2) - (((q.y - lc.y) / sb) ** 2));
  const prS = (q: Vec) => add(prL(q), v(0, -hL(q)));
  const lineL = (run: Vec[], o2: Parameters<typeof stroke>[2] = {}) => penS(run.map(prS), o2);
  // the peeled corner: the triangle C-P1-P2 folds back over the fold line, curling up toward its tip
  const C = v(u0, w0), P1 = v(u0 + 0.42, w0), P2 = v(u0, w0 + 0.34);
  const dx = P2.x - P1.x, dy = P2.y - P1.y, dl = Math.hypot(dx, dy);
  const nx = -dy / dl, ny = dx / dl;
  const distF = (q: Vec) => (q.x - P1.x) * nx + (q.y - P1.y) * ny;
  const dCmax = Math.abs(distF(C));
  const refl = (q: Vec) => { const d = distF(q); return v(q.x - 2 * d * nx, q.y - 2 * d * ny); };
  const liftOf = (q: Vec) => 10 * (Math.abs(distF(q)) / dCmax) ** 1.4;
  const foldS = (q: Vec) => add(prL(refl(q)), v(0, -liftOf(q)));
  const Cf = refl(C), CfS = foldS(C);
  const inRect = (q: Vec) => q.x > u0 && q.x < u1 && q.y > w0 && q.y < w1;
  const inCornerTri = (q: Vec) => inPoly(q, [C, P1, P2]);
  const coveredL = (q: Vec) => inRect(q) && !inCornerTri(q);
  const covered = (q: Vec) => coveredL(toL(q));
  const P1s = prL(P1), P2s = prL(P2);
  const edgeA = Array.from({ length: 13 }, (_, i) => foldS(lerpF(P1, C, i / 12))); // the near edge, peeled
  const edgeB = Array.from({ length: 13 }, (_, i) => foldS(lerpF(P2, C, i / 12))); // the end edge, peeled
  const foldMid = add(lerpF(P1s, P2s, 0.5), v(0.3, -1.6));
  const flapPoly = [...edgeA, ...edgeB.slice().reverse(), ...spline([P2s, foldMid, P1s], 0.5)];
  const inFlap = insidePoly(flapPoly);
  // the sweeper's footprint on the floor, so the boards stop at it
  const robotC = v(0.8, -0.28), robotR = 0.13;
  const bH0 = v(1.05, 0.2), bH1 = v(0.74, -0.3), bEnd = v(0.6, -0.46);
  const nearSeg = (q: Vec, a: Vec, b: Vec, r: number) => { const t = Math.max(0, Math.min(1, ((q.x - a.x) * (b.x - a.x) + (q.y - a.y) * (b.y - a.y)) / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2))); return Math.hypot(q.x - a.x - (b.x - a.x) * t, q.y - a.y - (b.y - a.y) * t) < r; };
  const robot = o.sweeper === "robot";
  const underSweeper = (q: Vec) => robot ? Math.hypot(q.x - robotC.x, q.y - robotC.y) < robotR + 0.03 : nearSeg(q, bH0, bH1, 0.025) || nearSeg(q, bH1, bEnd, 0.1);
  // the pile: a mound on the floor where the corner was, running on under the rug past the fold
  const pileL = lerpF(C, lerpF(P1, P2, 0.5), 0.8);
  const pileS = prL(pileL);
  const pRx = 21, pRy = 7.5;
  const inMound = (p: Vec) => Math.hypot((p.x - pileS.x) / pRx, (p.y - pileS.y) / pRy) < 1;
  const pileVisible = (p: Vec) => inMound(p) && inCornerTri(toL(unpr(p))) && !inFlap(p);
  // floor: a patch of boards that fades out at its edges
  const fl: Stroke[] = [];
  const fc = v(0.08, 0.0), fru = 1.02, frw = 0.62;
  const fd = (q: Vec) => Math.hypot((q.x - fc.x) / fru, (q.y - fc.y) / frw);
  const floorKeep = (q: Vec) => !covered(q) && !underSweeper(q) && !inMound(prV(q)) && !inFlap(prV(q));
  const bw = 0.12;
  for (let k = -9; k <= 9; k++) {
    const u = fc.x + k * bw;
    const span = 1 - ((u - fc.x) / fru) ** 2; if (span <= 0.05) continue;
    const half = frw * Math.sqrt(span) * R.range(0.82, 0.98);
    const wa = fc.y - half, wb = fc.y + half * R.range(0.85, 1);
    const pieces = Math.ceil((wb - wa) / 0.07);
    for (let j = 0; j < pieces; j++) {
      const qa = v(u, wa + ((wb - wa) * j) / pieces), qb = v(u, wa + ((wb - wa) * (j + 1)) / pieces);
      const al = 0.9 * (1 - fd(lerpF(qa, qb, 0.5)) ** 3);
      if (al < 0.1) continue;
      for (const run of runsOf([qa, qb], floorKeep)) fl.push(penS(run.map(prV), { width: s.w * (0.35 + 0.25 * al), alpha: al, taper: [0, 0] }));
    }
    for (let j = 0; j < 2; j++) {
      const wj = R.range(wa + 0.08, wb - 0.08); const al = 0.85 * (1 - fd(v(u + bw / 2, wj)) ** 3);
      if (al < 0.15) continue;
      for (const run of runsOf([v(u, wj), v(u + bw, wj)], floorKeep)) fl.push(penS(run.map(prV), { width: s.w * 0.4, alpha: al }));
    }
  }
  // the rug's thin shadow along its near and right edges
  const rugS = [P1s, prL(v(u1, w0)), prL(v(u1, w1))];
  fl.push(...shadeIn(s, (p) => { for (let i = 0; i < 2; i++) { const a = rugS[i], b = rugS[i + 1]; const t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2); if (t < 0 || t > 1) continue; const d = Math.hypot(p.x - a.x - (b.x - a.x) * t, p.y - a.y - (b.y - a.y) * t); const below = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) > 0; if (d < 1.8 && below) return true; } return false; }, [-100, -50, 200, 100], { tone: 0.6, spacing: 0.8, angle: 0.25 }).strokes);
  const floor = fig(...fl);
  // rug: the flat edges, their thickness, the rolled fold and the peeled flap with its own thickness
  const edgeT = 1.2;
  const flatEdge = [P1, v(u1, w0), v(u1, w1), v(u0, w1), P2];
  const rugStrokes: Stroke[] = [
    lineL(runsOf(flatEdge, () => true, 0.02)[0], { width: s.w * 1.0 }),
    penS([P1, v(u1, w0), v(u1, w1)].map(prL).map((p) => v(p.x, p.y + edgeT)), { width: s.w * 0.6 }),
    seg(s, P1s, add(P1s, v(0, edgeT)), { width: s.w * 0.5 }),
    stroke(s, [P1s, foldMid, P2s], { width: s.w * 1.0 }),
    stroke(s, [P1s, add(lerpF(P1s, P2s, 0.5), v(0.6, 0.4)), P2s], { width: s.w * 0.4, alpha: 0.7 }),
    stroke(s, edgeA, { width: s.w * 0.95 }), stroke(s, edgeB, { width: s.w * 0.95 }),
    // the flap's thickness shows along its near edge and round its tip
    stroke(s, edgeA.slice(2).map((p) => v(p.x + 0.3, p.y + edgeT)), { width: s.w * 0.55 }),
    seg(s, CfS, add(CfS, v(0.3, edgeT)), { width: s.w * 0.5 }),
  ];
  // the underside: coarse backing, a woven crosshatch darkening toward the crease
  rugStrokes.push(...shadeIn(s, inFlap, [Math.min(...flapPoly.map((p) => p.x)) - 1, Math.min(...flapPoly.map((p) => p.y)) - 1, 70, 50], { tone: (p) => { const q = unpr(p); return 0.35 + 0.4 * Math.max(0, 1 - Math.abs(distF(toL(q))) / (dCmax * 0.6)); }, spacing: 1.1, cross: true, angle: 0.6 }).strokes);
  // the flap's shadow on the rug beside it
  const shPoly = [P1s, ...edgeA.slice(1), add(CfS, v(5, 5)), add(P1s, v(5, 1.5))];
  rugStrokes.push(...shadeIn(s, and(insidePoly(shPoly), not(inFlap), (p) => covered(unpr(p))), [P1s.x - 2, CfS.y - 2, 60, 40], { tone: 0.7, spacing: 0.8, angle: 0.2 }).strokes);
  const rug = fig(...rugStrokes);
  // fringe on the short ends, and on the peeled part of the left end (riding up with the flap)
  const tassels = (a: Vec, b: Vec, out: Vec, n: number, map: (q: Vec) => Vec) => Array.from({ length: n }, (_, i) => {
    const t = (i + 0.5) / n; const base = lerpF(a, b, t);
    const p0 = map(base), p1 = add(map(v(base.x + out.x, base.y + out.y)), v(R.range(-0.4, 0.4), R.range(-0.3, 0.3)));
    return stroke(s, [p0, lerpF(p0, p1, 0.5), p1], { width: s.w * 0.45 });
  });
  const fringe = fig(
    ...tassels(P2, v(u0, w1), v(-0.05, 0), 9, prL),
    ...tassels(v(u1, w0), v(u1, w1), v(0.05, 0), 18, prL),
    ...tassels(C, P2, v(-0.05, 0), 9, foldS),
  );
  // pattern: double border, kilim bands at the ends, a central medallion; all ride over the bulge
  const pat: Stroke[] = [];
  const onRug = (q: Vec) => coveredL(q) && !inFlap(prS(q)) && Math.abs(distF(q)) > 0.03;
  const inset = (d: number) => [v(u0 + d, w0 + d), v(u1 - d, w0 + d), v(u1 - d, w1 - d), v(u0 + d, w1 - d), v(u0 + d, w0 + d)];
  for (const run of runsOf(inset(0.045), onRug)) pat.push(lineL(run, { width: s.w * 0.6 }));
  for (const run of runsOf(inset(0.075), onRug)) pat.push(lineL(run, { width: s.w * 0.35, alpha: 0.85 }));
  for (const ue of [u0 + 0.14, u1 - 0.14]) {
    const zz = Array.from({ length: 13 }, (_, i) => v(ue + (i % 2 ? 0.035 : -0.035), w0 + 0.1 + ((w1 - w0 - 0.2) * i) / 12));
    for (const run of runsOf(zz, onRug)) pat.push(lineL(run, { width: s.w * 0.5 }));
    for (const d of [-0.06, 0.06]) for (const run of runsOf([v(ue + d, w0 + 0.075), v(ue + d, w1 - 0.075)], onRug)) pat.push(lineL(run, { width: s.w * 0.4 }));
  }
  const loz = (ca: number, cb: number, ha: number, hb: number) => [v(ca - ha, cb), v(ca, cb - hb), v(ca + ha, cb), v(ca, cb + hb), v(ca - ha, cb)];
  for (const [la, lb] of [[-0.25, 0.2], [0.2, 0.2], [-0.25, -0.2]]) for (const run of runsOf(loz(la, lb, 0.05, 0.04), onRug)) pat.push(lineL(run, { width: s.w * 0.45 }));
  // faint weft lines across the field show the cloth's surface rising
  for (let k = 0; k < 12; k++) { const b = w0 + 0.1 + k * 0.042; for (const run of runsOf([v(u0 + 0.22, b), v(u1 - 0.22, b)], onRug)) pat.push(lineL(run, { width: s.w * 0.3, alpha: 0.45 })); }
  const pattern = fig(...pat);
  // the sweeper, in the floor's perspective
  let sweeper: Figure;
  if (robot) {
    const N2 = 48, h = 3.2;
    const ringPts = Array.from({ length: N2 + 1 }, (_, i) => { const a = (i / N2) * Math.PI * 2; return prV(v(robotC.x + Math.cos(a) * robotR, robotC.y + Math.sin(a) * robotR)); });
    const topPts = ringPts.map((p) => v(p.x, p.y - h));
    const xs = ringPts.map((p) => p.x); const iL = xs.indexOf(Math.min(...xs)), iR = xs.indexOf(Math.max(...xs));
    // the near half of the base: from the leftmost to the rightmost point passing the lowest
    const lowI = ringPts.reduce((bi, p, i) => (p.y > ringPts[bi].y ? i : bi), 0);
    const walk = (from: number, to: number, via: number) => { const fw: Vec[] = []; let i = from; while (true) { fw.push(ringPts[i]); if (i === to) break; i = (i + 1) % N2; } return fw.some((_, k) => (from + k) % N2 === via) ? fw : (() => { const bw2: Vec[] = []; let j = from; while (true) { bw2.push(ringPts[j]); if (j === to) break; j = (j - 1 + N2) % N2; } return bw2; })(); };
    const front = walk(iL, iR, lowI);
    const inTop = insidePoly(topPts);
    const sidePoly = [...front, ...front.slice().reverse().map((p) => v(p.x, p.y - h))];
    const bumper = Array.from({ length: 17 }, (_, i) => { const a = -0.3 + (i / 16) * (Math.PI * 0.75); return add(prV(v(robotC.x + Math.cos(-a - Math.PI / 2) * robotR * 0.82, robotC.y + Math.sin(-a - Math.PI / 2) * robotR * 0.82)), v(0, -h)); });
    sweeper = fig(
      pen(topPts.map((p) => s.P(p.x, p.y)), { width: s.w, wobble: 0.3, color: s.o.color, seed: s.n() }),
      stroke(s, front.filter((_, i) => i % 2 === 0), { width: s.w }),
      seg(s, ringPts[iL], topPts[iL], { width: s.w * 0.8 }), seg(s, ringPts[iR], topPts[iR], { width: s.w * 0.8 }),
      stroke(s, bumper, { width: s.w * 0.6 }),
      ellipse(s, add(prV(v(robotC.x - 0.02, robotC.y + 0.05)), v(0, -h)), 2.6, 1.1, { width: s.w * 0.5 }),
      ...blot(s, add(prV(v(robotC.x + 0.06, robotC.y - 0.06)), v(0, -h)), 0.6),
      shadeIn(s, and(insidePoly(sidePoly), not(inTop)), [Math.min(...xs) - 1, Math.min(...topPts.map((p) => p.y)), Math.max(...xs) - Math.min(...xs) + 2, 30], { tone: (p) => Math.min(1, 0.5 + (p.x - Math.min(...xs)) / 40), spacing: 0.8, angle: Math.PI / 2 - 0.1 }),
      shadeIn(s, and(inTop, (p) => p.x > prV(robotC).x + 2), [Math.min(...xs), Math.min(...topPts.map((p) => p.y)), Math.max(...xs) - Math.min(...xs), 20], { tone: 0.25, spacing: 1.4, angle: 0.9 }),
      shadeIn(s, and((p) => { const q = sub2(p); return Math.hypot((q.x) / 1, q.y) < 1; }, not(insidePoly(sidePoly)), not(inTop)), [-90, -40, 180, 90], { tone: 0.6, spacing: 0.9, angle: 0.1 }),
    );
    function sub2(p: Vec) { const ce = add(prV(robotC), v(1.5, 1)); return v((p.x - ce.x) / (robotR * 95), (p.y - ce.y) / (robotR * 40)); }
  } else {
    // a broom lying on the floor beside the rug: handle, binding, straw head fanning out
    const hw = 0.9;
    const hA = prV(bH0), hB = prV(bH1);
    const hd = v(hB.x - hA.x, hB.y - hA.y); const hl = Math.hypot(hd.x, hd.y); const hn = v(-hd.y / hl, hd.x / hl);
    const off = (p: Vec, k: number) => v(p.x + hn.x * k, p.y + hn.y * k);
    const along = v(bEnd.x - bH1.x, bEnd.y - bH1.y); const al = Math.hypot(along.x, along.y);
    const perp = v(-along.y / al, along.x / al);
    const head = (t: number, side: number) => { const wdt = 0.035 + 0.055 * t; return prV(v(bH1.x + along.x * t + perp.x * wdt * side, bH1.y + along.y * t + perp.y * wdt * side)); };
    const headPoly = [head(0, -1), head(0.33, -1), head(0.66, -1), head(1, -1), head(1, 1), head(0.66, 1), head(0.33, 1), head(0, 1)];
    const bristles = Array.from({ length: 13 }, (_, i) => { const sd = -1 + (2 * (i + 0.5)) / 13; return stroke(s, [lerpF(head(0.22, -1), head(0.22, 1), (sd + 1) / 2), lerpF(head(0.6, -1), head(0.6, 1), (sd + 1) / 2), add(lerpF(head(1, -1), head(1, 1), (sd + 1) / 2), v(R.range(-0.5, 0.5), R.range(-0.3, 0.6)))], { width: s.w * 0.35, alpha: 0.85 }); });
    sweeper = fig(
      seg(s, off(hA, -hw), off(hB, -hw), { width: s.w * 0.85 }), seg(s, off(hA, hw), off(hB, hw), { width: s.w * 0.85 }),
      ellipse(s, hA, hw * 1.1, hw * 0.7, { width: s.w * 0.6, rotation: Math.atan2(hd.y, hd.x) }),
      shadeIn(s, (p) => { const t = ((p.x - hA.x) * hd.x + (p.y - hA.y) * hd.y) / (hl * hl); const n = (p.x - hA.x) * hn.x + (p.y - hA.y) * hn.y; return t > 0 && t < 1 && n > 0.1 && n < hw - 0.1; }, [Math.min(hA.x, hB.x) - 2, Math.min(hA.y, hB.y) - 2, Math.abs(hd.x) + 4, Math.abs(hd.y) + 4], { tone: 1, spacing: 0.6, angle: Math.atan2(hd.y, hd.x) }),
      // cast shadow of the handle on the floor
      seg(s, off(hA, hw + 1.2), off(hB, hw + 1.2), { width: s.w * 0.9, alpha: 0.35 }),
      poly(s, headPoly, { width: s.w * 0.9 }, true),
      ...[0.08, 0.16].map((t) => stroke(s, [head(t, -1), lerpF(head(t, -1), head(t, 1), 0.5), head(t, 1)], { width: s.w * 0.6 })),
      ...bristles,
      shadeIn(s, and(insidePoly(headPoly), (p) => { const a = head(0, 1), b = head(1, 1), m = lerpF(head(0, -1), head(1, -1), 0.5); void m; return (p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x) > -60; }), [Math.min(...headPoly.map((p) => p.x)) - 1, Math.min(...headPoly.map((p) => p.y)) - 1, 40, 40], { tone: (p) => 0.25 + Math.max(0, (p.x - head(0.5, 0).x) / 20), spacing: 1.0, angle: 0.9 }),
    );
  }
  // the pile under the peeled corner: grey dust, crumbs and a curl of fluff
  const crumbStrokes: Stroke[] = [];
  const grey = s.o.color ?? palette.faded;
  for (let i = 0, t = 0; i < 520 && t < 9000; t++) {
    const p = v(pileS.x + R.range(-pRx, pRx), pileS.y + R.range(-pRy, pRy));
    if (!pileVisible(p)) continue;
    const e = Math.hypot((p.x - pileS.x) / pRx, (p.y - pileS.y) / pRy);
    if (R() > 1.1 - e * 0.5 + (p.x - pileS.x) / 80) continue;
    i++;
    const a = R.range(0, 6.28), l = R.range(0.35, 0.9);
    crumbStrokes.push(pen([s.P(p.x, p.y), s.P(p.x + Math.cos(a) * l, p.y + Math.sin(a) * l)], { width: Math.max(1, s.w * 0.45), wobble: 0, taper: [0, 0], blot: 0, color: grey, seed: s.n() }));
  }
  // the mound's soft crown, cut off where it runs under the rug
  for (const run of runsOf(Array.from({ length: 13 }, (_, i) => { const a = Math.PI + (i / 12) * Math.PI; return v(pileS.x + Math.cos(a) * pRx * 0.92, pileS.y + Math.sin(a) * pRy * 0.85 + 1.5); }), pileVisible, 0.4)) crumbStrokes.push(penS(run, { width: s.w * 0.5, alpha: 0.85 }));
  for (let i = 0, t = 0; i < 12 && t < 400; t++) {
    const p = v(pileS.x + R.range(-pRx, pRx), pileS.y + R.range(-pRy, pRy)); if (!pileVisible(p)) continue; i++;
    const r = R.range(0.6, 1.4);
    const sh = Array.from({ length: 5 }, (_, k) => { const a = (k / 5) * Math.PI * 2 + R.range(-0.3, 0.3); return v(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r * 0.7); });
    crumbStrokes.push(poly(s, sh, { width: s.w * 0.45 }, true), ...shadeIn(s, insidePoly(sh), [p.x - r, p.y - r, 2 * r, 2 * r], { tone: 0.8, spacing: 0.5 }).strokes);
  }
  const fz = add(pileS, v(-6, 1));
  crumbStrokes.push(stroke(s, [fz, add(fz, v(2.5, -2)), add(fz, v(4.5, 0)), add(fz, v(2.5, 1.6)), add(fz, v(1.5, -0.2)), add(fz, v(3.5, -0.8))], { width: s.w * 0.35 }));
  const crumbs = fig(...crumbStrokes);
  // the bulge: hatching on its far-from-light flank, a crescent of shadow at its foot, wrinkles pulled toward it
  const gradH = (q: Vec) => { const h = hL(q); return v(-2 * (q.x - lc.x) / sa ** 2 * h, -2 * (q.y - lc.y) / sb ** 2 * h); };
  const surfAt = (p: Vec) => { let q = toL(unpr(p)); for (let i = 0; i < 3; i++) q = toL(unpr(v(p.x, p.y + hL(q)))); return q; };
  const away = (q: Vec) => { const g = gradH(q); return (-g.x * 0.8 + g.y * 1.0) * sa / (H * 0.9); };
  const shadowed = (q: Vec) => { const h0 = hL(q); for (let t = 0.02; t < 0.35; t += 0.03) if (hL(v(q.x - 0.7 * t, q.y + 0.7 * t)) > h0 + 38 * t) return true; return false; };
  const L0 = prS(lc);
  const box: [number, number, number, number] = [L0.x - 40, L0.y - 8, 80, 36];
  const wr: Stroke[] = [];
  for (const [ang, r0, r1] of [[0.35, 1.15, 1.9], [1.3, 1.1, 1.75], [2.3, 1.2, 2.0], [3.6, 1.15, 1.7], [4.6, 1.2, 1.85], [5.6, 1.1, 1.8]]) {
    const pts = Array.from({ length: 5 }, (_, i) => { const r = r0 + ((r1 - r0) * i) / 4; const a = ang + 0.12 * Math.sin(i * 1.3); return v(lc.x + Math.cos(a) * sa * r, lc.y + Math.sin(a) * sb * r); });
    if (pts.every((q) => onRug(q))) wr.push(lineL(pts, { width: s.w * 0.35, alpha: 0.6 }));
  }
  const lump = fig(
    shadeIn(s, (p) => { const q = surfAt(p); return onRug(q) && hL(q) > 0.12 * H && away(q) > 0.3; }, box, { tone: (p) => Math.min(0.75, (away(surfAt(p)) - 0.2) * 0.9), spacing: 1.2, angle: 0.95 }),
    shadeIn(s, (p) => { const q = surfAt(p); return onRug(q) && hL(q) < 0.35 * H && shadowed(q); }, box, { tone: 0.85, spacing: 0.75, angle: 0.2 }),
    ...wr,
  );
  const S = toScene(c, s);
  return Object.assign(place(c, { floor, rug, fringe, pattern, sweeper, crumbs, lump }), { lumpAt: S(prS(lc)), pileAt: S(pileS) });
});

// ---------------------------------------------------------------- rewards

/** Clip a polygon to the half-plane y < f(x) (Sutherland-Hodgman against a gently curved line, sampled per edge). */
function clipBelow(poly: Vec[], f: (x: number) => number) {
  const out: Vec[] = [];
  const inside = (p: Vec) => p.y < f(p.x);
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const ia = inside(a), ib = inside(b);
    if (ia) out.push(a);
    if (ia !== ib) {
      let lo = 0, hi = 1;
      for (let k = 0; k < 18; k++) { const m = (lo + hi) / 2; const q = v(a.x + (b.x - a.x) * m, a.y + (b.y - a.y) * m); if (inside(q) === ia) lo = m; else hi = m; }
      out.push(v(a.x + (b.x - a.x) * lo, a.y + (b.y - a.y) * lo));
    }
  }
  return out;
}

/**
 * A chocolate-chip cookie, the reward: three-quarter view, an irregular
 * domed top with a stippled baked crumb, a web of cracks, chunky chips half
 * sunk in the dough (a few only peeking out of cracks), a visible side with
 * an uneven bottom edge, a soft cast shadow and a few crumbs. `bite: true`
 * takes a ragged bite out of the right, showing the porous inside.
 * Parts: shadow, biscuit, edge, texture, shade, cracks, inside (empty without
 * a bite), chips, crumbs.
 */
export const rewardCookie = define({
  key: "reward-cookie", category: "learning", tr: "ödül kurabiyesi", en: "chocolate chip cookie",
  use: "reward signal, treat for good behaviour, reinforcement",
  parts: ["shadow", "biscuit", "edge", "texture", "shade", "cracks", "inside", "chips", "crumbs"],
}, (c: Vec, o: ObjOpts & { bite?: boolean } = {}) => {
  const s = scale(o, 170);
  const R = s.R.fork(9);
  const cy = -6, rx = 46, ry = 26, th = 7.5;
  const ph = [R.range(0, 6), R.range(0, 6), R.range(0, 6)];
  const lump = (a: number) => 1 + 0.035 * Math.sin(a * 3 + ph[0]) + 0.025 * Math.sin(a * 5 + ph[1]) + 0.012 * Math.sin(a * 11 + ph[2]);
  let N = 220;
  const bc = v(rx * 0.48, cy + ry * 0.92), br = 23;
  let rim = Array.from({ length: N }, (_, i) => { const a = (i / N) * Math.PI * 2; const k = lump(a); return v(Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k); });
  const inBite = (p: Vec) => o.bite && Math.hypot((p.x - bc.x) / br, (p.y - bc.y) / (br * 0.62)) < 1;
  if (o.bite) {
    // replace the rim inside the bite by a ragged arc of the bite that runs through the cookie
    const orig = rim;
    const inTop0 = insidePoly(orig);
    const flags = orig.map((p) => !!inBite(p));
    const i0 = flags.findIndex((f, i) => f && !flags[(i + N - 1) % N]);
    if (i0 >= 0) {
      let i1 = i0; while (flags[(i1 + 1) % N]) i1 = (i1 + 1) % N;
      const A = orig[(i0 + N - 1) % N], B = orig[(i1 + 1) % N];
      const ang = (p: Vec) => Math.atan2((p.y - bc.y) / 0.62, p.x - bc.x);
      let aA = ang(A), aB = ang(B);
      const mid = (x: number, y: number) => { const m = (x + y) / 2; return v(bc.x + Math.cos(m) * br, bc.y + Math.sin(m) * br * 0.62); };
      if (aB < aA) aB += Math.PI * 2;
      if (!inTop0(mid(aA, aB))) aB -= Math.PI * 2;
      const M = 46;
      const arc = Array.from({ length: M + 1 }, (_, j) => { const a2 = aA + ((aB - aA) * j) / M; const k = 1 - 0.05 * Math.abs(Math.sin(a2 * 8)) + 0.035 * R.range(-1, 1) + (R() < 0.15 ? -0.05 : 0); return v(bc.x + Math.cos(a2) * br * k, bc.y + Math.sin(a2) * br * 0.62 * k); });
      const keep: Vec[] = [];
      for (let k = 1; k < N; k++) { const i = (i1 + k) % N; if (flags[i]) break; keep.push(orig[i]); }
      rim = [...keep, ...arc];
    }
  }

  N = rim.length;
  const top = insidePoly(rim);
  const thk = (x: number) => th + 0.5 * Math.sin(x * 0.17 + ph[0]) + 0.3 * Math.sin(x * 0.61 + ph[1]);
  // visible side: rim points whose drop lands outside the top (front of the cookie and the back wall of a bite)
  const inSweep = (p: Vec) => { for (let i = 0; i <= 8; i++) if (top(v(p.x, p.y - (thk(p.x) * i) / 8.6))) return true; return false; };
  const vis = rim.map((p) => !inSweep(v(p.x, p.y + thk(p.x))));
  const runs: Vec[][] = [];
  { let run: Vec[] = []; const st = Math.max(0, vis.indexOf(false)); for (let k = 0; k <= N; k++) { const i = (st + k) % N; if (vis[i]) run.push(rim[i]); else { if (run.length > 3) runs.push(run); run = []; } } if (run.length > 3) runs.push(run); }
  const sideBand = (p: Vec) => !top(p) && inSweep(p);
  const biscuit = fig(pen([...rim, rim[0], rim[1]].map((p) => s.P(p.x, p.y)), { width: s.w * 1.05, wobble: 0.45, taper: [0.03, 0.08], color: s.o.color, seed: s.n() }));
  const edge = fig(...runs.flatMap((run) => {
    const lo = run.filter((_, i) => i % 3 === 0 || i === run.length - 1).map((p) => v(p.x, p.y + thk(p.x) + R.range(-0.25, 0.25)));
    const ends = [run[0], run[run.length - 1]].filter((e) => !inBite(e) || true);
    return [stroke(s, lo, { width: s.w * 0.95 }), ...ends.map((e) => stroke(s, [e, v(e.x + 0.4, e.y + thk(e.x) * 0.5), v(e.x, e.y + thk(e.x))], { width: s.w * 0.7 }))];
  }),
  );
  const e = (p: Vec) => Math.hypot(p.x / rx, (p.y - cy) / ry);
  const dome = (p: Vec) => { const ex = p.x / rx, ey = (p.y - cy) / ry; return Math.max(0, Math.min(1, 0.12 + 0.38 * (ex + ey) + 0.6 * Math.max(0, e(p) - 0.55) ** 1.5 * 2)); };
  // the crumb: stippled specks and small pits, denser where the dome turns away from the light
  const SP = (f: (p: Vec) => boolean) => (q: Vec) => f(v(q.x / s.k, q.y / s.k));
  const pits: Stroke[] = [];
  for (let i = 0, tries = 0; i < 46 && tries < 400; tries++) {
    const p = v(R.range(-rx, rx), R.range(cy - ry, cy + ry));
    if (!top(p) || e(p) > 0.92 || R() > dome(p) + 0.25) continue;
    i++;
    const r = R.range(0.5, 1.1);
    pits.push(stroke(s, [v(p.x - r, p.y), v(p.x - r * 0.2, p.y + r * 0.55), v(p.x + r, p.y + 0.1)], { width: s.w * 0.45, alpha: 0.85 }));
  }
  const texture = fig(
    // stipple() samples its tone through its own random stream, so it is deterministic per seed
    ...stippleIn(s, and(top, (p) => !inBite(p)), [-rx - 3, cy - ry - 3, 2 * rx + 6, 2 * ry + 6], { tone: (p) => 0.08 + dome(p) * 0.92, count: 420 }),
    ...pits,
  );
  void SP;
  const shade = fig(
    shadeIn(s, and(sideBand, (p) => !(o.bite && Math.hypot((p.x - bc.x) / (br + 1), (p.y - bc.y - th / 2) / (br * 0.62 + th)) < 1)), [-rx - 3, cy - 2, 2 * rx + 6, ry + th + 6], { tone: (p) => Math.min(1, 0.45 + p.x / 70 + 0.15), spacing: 1.1, angle: Math.PI / 2 - 0.12 }),
    shadeIn(s, and(top, (p) => e(p) > 0.78 && p.x / rx + (p.y - cy) / ry > 0.35), [-rx - 3, cy - ry - 3, 2 * rx + 6, 2 * ry + 6], { tone: (p) => Math.min(0.9, (e(p) - 0.76) * 4.5), spacing: 1.15, angle: 0.95 }),
  );
  // cracks: jagged lines wandering over the dome, each with a darker lower-right lip
  const crackPts: Vec[] = [];
  const cracks: Stroke[] = [];
  const peek: Vec[] = [];
  for (let k = 0; k < 6; k++) {
    let p = v(R.range(-rx * 0.55, rx * 0.55), cy + R.range(-ry * 0.5, ry * 0.5));
    let ang = R.range(0, Math.PI * 2);
    const path = [p];
    const steps = 4 + Math.floor(R() * 4);
    for (let i = 0; i < steps; i++) {
      ang += R.range(-0.55, 0.55);
      const q = v(p.x + Math.cos(ang) * R.range(3.5, 6), p.y + Math.sin(ang) * R.range(2.2, 3.8));
      if (e(q) > 0.86 || inBite(q)) break;
      path.push(q); p = q;
    }
    if (path.length < 3) continue;
    // break each run into short jagged steps
    const jagged: Vec[] = [path[0]];
    for (let i = 1; i < path.length; i++) { const a0 = path[i - 1], b0 = path[i]; const nx = -(b0.y - a0.y), ny = b0.x - a0.x; const l = Math.hypot(nx, ny) || 1; for (let t = 1; t <= 3; t++) { const j = t < 3 ? R.range(-0.7, 0.7) : 0; jagged.push(v(a0.x + ((b0.x - a0.x) * t) / 3 + (nx / l) * j, a0.y + ((b0.y - a0.y) * t) / 3 + (ny / l) * j)); } }
    path.splice(0, path.length, ...jagged);
    crackPts.push(...path);
    // the crack opens in the middle and closes at its ends: a thin dark wedge, its upper lip drawn hard
    const wd = (i: number) => 0.9 * Math.sin((Math.PI * i) / (path.length - 1)) ** 0.7 + 0.1;
    const lower = path.map((q, i) => v(q.x + wd(i) * 0.35, q.y + wd(i)));
    const gap = [...path, ...lower.slice().reverse()];
    cracks.push(poly(s, path, { width: s.w * 0.65 }));
    cracks.push(poly(s, lower, { width: s.w * 0.35, alpha: 0.8 }));
    cracks.push(...shadeIn(s, insidePoly(gap), [Math.min(...gap.map((q) => q.x)) - 1, Math.min(...gap.map((q) => q.y)) - 1, 40, 30], { tone: 1, spacing: 0.45, angle: 1.3 }).strokes);
    const m = path[Math.floor(path.length / 2)];
    const ba = ang + (R() < 0.5 ? 1 : -1) * R.range(0.8, 1.4);
    const bq = v(m.x + Math.cos(ba) * 3.5, m.y + Math.sin(ba) * 2.2);
    if (!inBite(bq) && e(bq) < 0.86) cracks.push(poly(s, [m, v((m.x + bq.x) / 2 + 0.4, (m.y + bq.y) / 2), bq], { width: s.w * 0.4 }));
    if (k % 3 === 1) peek.push(path[1]);
  }
  // the bite: its back wall shows the porous inside of the cookie
  const insideStrokes: Stroke[] = [];
  if (o.bite) {
    const wall = (p: Vec) => sideBand(p) && Math.hypot((p.x - bc.x) / (br + 1.5), (p.y - bc.y - th / 2) / (br * 0.62 + th)) < 1;
    insideStrokes.push(...stippleIn(s, wall, [bc.x - br - 2, bc.y - br, 2 * br + 4, 2 * br + th], { tone: () => 0.9, count: 200 }));
    for (let i = 0, t = 0; i < 20 && t < 500; t++) { const p = v(R.range(bc.x - br, bc.x + br), R.range(bc.y - br * 0.7, bc.y + th + 2)); if (!wall(p)) continue; i++; const r = R.range(0.5, 1.1); insideStrokes.push(ellipse(s, p, r, r * 0.7, { width: s.w * 0.4 })); }
  }
  const inside = fig(...insideStrokes);
  // chips: chunky dark lumps sunk into the dough, only their tops above the surface
  const chipList: Stroke[] = [];
  const placed: Vec[] = [];
  const chip = (p: Vec, cr: number, sunk: number, rotA: number) => {
    const n = 6 + Math.floor(R() * 3);
    const angs = Array.from({ length: n }, (_, i) => (i / n) * Math.PI * 2 + R.range(-0.25, 0.25) + rotA);
    const ctrl = angs.map((a) => { const k = R.range(0.72, 1.12); return v(p.x + Math.cos(a) * cr * k, p.y + Math.sin(a) * cr * 0.78 * k); });
    const shape = spline([...ctrl, ctrl[0]], 0.4);
    // the dough rises round the chip: its lip is a shallow arch across the lower part
    const lipY = (x: number) => p.y + cr * 0.78 * (1 - 2 * sunk) - 0.8 * Math.cos(((x - p.x) / cr) * 1.2);
    const visible = clipBelow(shape, lipY);
    if (visible.length < 4) return;
    const minX = Math.min(...visible.map((q) => q.x)), maxX = Math.max(...visible.map((q) => q.x));
    const onLip = (q: Vec) => Math.abs(q.y - lipY(q.x)) < 0.08;
    // exposed outline: the run of the clipped shape that is not on the lip
    let st = visible.findIndex((q, i) => onLip(visible[(i + visible.length - 1) % visible.length]) && !onLip(q));
    if (st < 0) st = 0;
    const run: Vec[] = [];
    for (let k = 0; k < visible.length; k++) { const q = visible[(st + k) % visible.length]; run.push(q); if (k > 0 && onLip(q)) break; }
    const pre = visible[(st + visible.length - 1) % visible.length];
    chipList.push(pen([pre, ...run].map((q) => s.P(q.x, q.y)), { width: s.w * 0.8, wobble: 0.3, taper: [0.05, 0.1], color: s.o.color, seed: s.n() }));
    chipList.push(stroke(s, Array.from({ length: 7 }, (_, i) => { const x = minX - 1.8 + ((maxX - minX + 3.6) * i) / 6; return v(x, lipY(x) + 0.2 + (i === 0 || i === 6 ? 0.7 : 0)); }), { width: s.w * 0.6 }));
    const hl = (q: Vec) => Math.hypot(q.x - (p.x - cr * 0.35), q.y - (p.y - cr * 0.4)) < cr * 0.28;
    chipList.push(...shadeIn(s, and(insidePoly(visible), not(hl)), [p.x - cr * 1.3, p.y - cr * 1.1, cr * 2.6, cr * 2.2], { tone: 1, spacing: 0.5, cross: true, angle: 0.7 }).strokes);
    chipList.push(...shadeIn(s, and(insidePoly(visible), hl), [p.x - cr * 1.3, p.y - cr * 1.1, cr * 2.6, cr * 2.2], { tone: 0.6, spacing: 0.9, angle: 0.7 }).strokes);
  };
  for (let tries = 0; placed.length < 10 && tries < 500; tries++) {
    const a = R.range(0, 6.28), r = Math.sqrt(R()) * 0.78; const p = v(Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r);
    if (!top(p) || inBite(p) || placed.some((q) => Math.hypot(q.x - p.x, (q.y - p.y) * 1.4) < 13.5) || crackPts.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 5)) continue;
    placed.push(p);
    chip(p, R.range(3.6, 6.4), R.range(0.12, 0.45), R.range(0, 6));
  }
  // small chips peeking out of cracks
  for (const p of peek) chip(v(p.x + 0.6, p.y + 0.4), R.range(2.0, 2.8), 0.55, R.range(0, 6));
  // one chunk breaking through the side near the front
  const sx = R.range(-18, -6), sy = cy + ry * Math.sqrt(1 - (sx / rx) ** 2) * lump(Math.acos(sx / rx)) + thk(sx) * 0.45;
  const sideChip = spline([...Array.from({ length: 7 }, (_, i) => { const a = (i / 7) * Math.PI * 2 + R.range(-0.2, 0.2); const k = R.range(0.75, 1.1); return v(sx + Math.cos(a) * 3.6 * k, sy + Math.sin(a) * 2.6 * k); })].flatMap((q, i, arr) => (i === arr.length - 1 ? [q, arr[0]] : [q])), 0.4);
  chipList.push(closedStroke(s, sideChip.filter((_, i) => i % 3 === 0), { width: s.w * 0.7 }), ...shadeIn(s, insidePoly(sideChip), [sx - 4, sy - 3, 8, 6], { tone: 1, spacing: 0.55, cross: true }).strokes);
  const chips = fig(...chipList);
  // cast shadow on the table, to the lower right, and loose crumbs
  const foot = (p: Vec) => top(p) || sideBand(p);
  const shadow = shadeIn(s, and(insideEllipse(v(8, cy + ry + th - 3), rx - 2, ry * 0.42), not(foot)), [-rx, cy, 2 * rx + 12, ry + th + 12], { angle: 0.12, spacing: 1.0, tone: (p) => Math.max(0, 1 - Math.hypot((p.x - 8) / (rx - 2), (p.y - cy - ry - th + 3) / (ry * 0.42)) ** 3) });
  const crumbList: Stroke[] = [];
  const spots = [v(-rx - 6, cy + ry * 0.7), v(rx * 0.2, cy + ry + th + 5), v(rx * 0.55, cy + ry + th + 3), v(-rx * 0.6, cy + ry + th + 4), ...(o.bite ? [v(bc.x - br * 0.2, cy + ry + th + 4), v(bc.x + br * 0.45, cy + ry + th + 1.5), v(bc.x + br * 0.15, cy + ry + th + 8)] : [])];
  for (const q of spots) {
    const r = R.range(1.0, 1.9);
    const sh = Array.from({ length: 6 }, (_, i) => { const a = (i / 6) * Math.PI * 2 + R.range(-0.3, 0.3); const k = R.range(0.7, 1.1); return v(q.x + Math.cos(a) * r * k, q.y + Math.sin(a) * r * 0.75 * k); });
    crumbList.push(poly(s, sh, { width: s.w * 0.5 }, true), ...shadeIn(s, and(insidePoly(sh), (p) => p.x + p.y > q.x + q.y - 0.3), [q.x - r, q.y - r, 2 * r, 2 * r], { tone: 0.9, spacing: 0.5 }).strokes);
    for (let j = 0; j < 2; j++) crumbList.push(...blot(s, v(q.x + R.range(-4, 4), q.y + R.range(-1, 2)), R.range(0.3, 0.5)));
  }
  const crumbs = fig(...crumbList);
  return place(c, { shadow, biscuit, edge, texture, shade, cracks: fig(...cracks), inside, chips, crumbs });
});

/** Stippled specks inside a design-unit region; tone(p) is the chance a candidate speck is kept. */
function stippleIn(s: Kit, inside: (p: Vec) => boolean, bbox: [number, number, number, number], o: { tone: (p: Vec) => number; count: number }) {
  const R = s.R.fork(77);
  const out: Stroke[] = [];
  const [x, y, w, h] = bbox;
  for (let i = 0; i < o.count * 5 && out.length < o.count; i++) {
    const p = v(x + R() * w, y + R() * h);
    if (!inside(p) || R() > o.tone(p)) continue;
    const a = R() * 6.28, l = R.range(0.35, 0.9);
    out.push(pen([s.P(p.x, p.y), s.P(p.x + Math.cos(a) * l, p.y + Math.sin(a) * l)], { width: Math.max(1, s.w * 0.42), wobble: 0, taper: [0, 0], blot: 0, color: s.o.color, alpha: 0.85, seed: s.n() }));
  }
  return out;
}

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
