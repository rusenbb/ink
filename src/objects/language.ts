// Objects: language. See README.md in this folder.
// Language, text, tokens, LLMs, attention: the paper strip cut into tokens,
// positional waves, attention links, multimodality, a chat bubble, and the
// old furniture of writing (book, scroll, quill, typewriter, letter, shelf,
// lookup card, newspaper).
import {
  type Kit, type Mark, type ObjOpts, type Stroke, type Vec, Figure, Group, add, and, blot, closedStroke, define, ellipse,
  ellipsePts, fig, insideEllipse, insidePoly, insideRect, lit, not, place, ring, rot, scale, seg, segs, shadeIn, stroke, v,
} from "./kit.ts";
import { dist, lerpV, mul, norm, perp, sub } from "../geom.ts";
import { pen } from "../stroke.ts";
import { text } from "../text.ts";
import { grid, textWidth, tokens, vector } from "../tensors.ts";

// ---------------------------------------------------------------- local helpers

/** The same kit, with design coordinates measured from (dx, dy): for parts placed with .at(). */
const shifted = (s: Kit, dx: number, dy: number): Kit => ({ ...s, P: (x, y) => v((x - dx) * s.k, (y - dy) * s.k) });

/** Cut away the parts of strokes that fall inside a region (design units, object-local strokes). */
function hide(s: Kit, st: Stroke[], inside: (p: Vec) => boolean): Stroke[] {
  const out: Stroke[] = [];
  for (const x of st) {
    let run: Stroke["pts"] = [];
    const flush = () => { if (run.length > 2) out.push({ ...x, pts: run }); run = []; };
    for (const q of x.pts) { if (inside(v(q.x / s.k, q.y / s.k))) flush(); else run.push(q); }
    flush();
  }
  return out;
}

/** Insert points so no two neighbours are more than `step` apart (keeps splines from overshooting). */
function densify(pts: Vec[], step = 1.5, closed = true): Vec[] {
  const out: Vec[] = [];
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const m = Math.max(1, Math.ceil(dist(a, b) / step));
    for (let j = 0; j < m; j++) out.push(lerpV(a, b, j / m));
  }
  if (!closed) out.push(pts[pts.length - 1]);
  return out;
}

/** Cubic Bezier points. */
function bez(a: Vec, b: Vec, c: Vec, d: Vec, n = 30): Vec[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n, u = 1 - t;
    return v(u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x, u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y);
  });
}

/** A stroke through already-dense design points (no spline smoothing needed). */
const raw = (s: Kit, pts: Vec[], o: Mark = {}): Stroke => pen(pts.map((p) => s.P(p.x, p.y)), { width: s.w, wobble: 0.3, color: s.o.color, ...o, seed: s.n() });

/** Dashed line between design points. */
function dashed(s: Kit, a: Vec, b: Vec, dash = 2.4, gap = 1.8, o: Mark = {}): Stroke[] {
  const L = dist(a, b), out: Stroke[] = [];
  for (let d = 0; d < L; d += dash + gap) out.push(seg(s, lerpV(a, b, d / L), lerpV(a, b, Math.min(L, d + dash) / L), { width: s.w * 0.5, ...o }));
  return out;
}

/** Rounded rectangle outline points (design units), clockwise from the top-left corner. */
function roundRect(x: number, y: number, w: number, h: number, r: number): Vec[] {
  const pts: Vec[] = [];
  const corner = (cx: number, cy: number, a0: number) => pts.push(...ellipsePts(v(cx, cy), r, r, a0, a0 + Math.PI / 2, 6));
  corner(x + r, y + r, Math.PI);
  corner(x + w - r, y + r, -Math.PI / 2);
  corner(x + w - r, y + h - r, 0);
  corner(x + r, y + h - r, Math.PI / 2);
  return pts;
}

/**
 * Handwriting (or type) along a path f(u), u in 0..1: words as small wavering
 * strokes with gaps. `typed` makes rows of short type marks instead.
 */
function scrawl(s: Kit, f: (u: number) => Vec, o: { amp?: number; word?: [number, number]; gap?: number; width?: number; alpha?: number; typed?: boolean; pitch?: number } = {}): Stroke[] {
  let L = 0;
  for (let i = 1; i <= 40; i++) L += dist(f((i - 1) / 40), f(i / 40));
  const [w0, w1] = o.word ?? [3, 9];
  const gap = o.gap ?? 1.8, amp = o.amp ?? 0.45, pitch = o.pitch ?? 1.5;
  const width = o.width ?? s.w * 0.42, alpha = o.alpha ?? 0.8;
  const out: Stroke[] = [];
  let d = s.R.range(0, 1.2);
  while (d < L - 1.5) {
    const wl = Math.min(L - d, s.R.range(w0, w1));
    if (o.typed) {
      for (let e = d; e < d + wl - 0.5; e += pitch) out.push(seg(s, f(e / L), f((e + pitch * 0.6) / L), { width, alpha, wobble: 0.1 }));
    } else {
      const pts: Vec[] = [];
      const ph = s.R.range(0, 6), f1 = s.R.range(2.4, 3.4), f2 = s.R.range(5.5, 7.5);
      for (let e = d; e <= d + wl; e += 0.3) {
        const p = f(e / L), q = f(Math.min(1, (e + 0.3) / L));
        const n = perp(norm(sub(q, p).x || sub(q, p).y ? sub(q, p) : v(1, 0)));
        const wig = amp * (0.5 * Math.sin(e * f1 + ph) + 0.35 * Math.sin(e * f2 + ph * 2) + 0.25 * Math.sin(e * 1.3 + ph * 3));
        pts.push(add(p, mul(n, wig)));
      }
      out.push(raw(s, pts, { width, alpha, wobble: 0.12, taper: [0.1, 0.2] }));
    }
    d += wl + gap * s.R.range(0.7, 1.3);
  }
  return out;
}

/** Straight-line version of scrawl. */
const line = (a: Vec, b: Vec) => (u: number) => lerpV(a, b, u);

/**
 * A pair of scissors in their own frame (pivot at origin, blades along +x,
 * about 90 long), mapped into design space by T (with inverse Ti). The upper
 * blade hides the lower where they cross.
 */
function scissorStrokes(s: Kit, T: (p: Vec) => Vec, Ti: (p: Vec) => Vec, open: number, w = 1) {
  const blade = [v(-3, -5.5), v(14, -7.2), v(32, -6), v(48, -3.2), v(60, 0)];
  const edge = [v(60, 0), v(40, 0.6), v(18, 1.1), v(2, 1.4)];
  const C = v(-30, 13), RX = 11, RY = 8;
  const shank = (k: number) => [v(-3, -5.5 * k), v(-13, 1 * k), v(C.x + RX * Math.cos(-1.05), C.y * k + RY * Math.sin(-1.05) * k)];
  const shank2 = (k: number) => [v(2, 1.4 * k), v(-8, 8 * k), v(C.x + RX * Math.cos(0.25), C.y * k + RY * Math.sin(0.25) * k)];
  // one blade, mirrored by k = -1, opened by angle a
  const build = (k: number, a: number) => {
    const M = (p: Vec) => T(rot(v(p.x, p.y * k), a));
    const ms = (pts: Vec[]) => pts.map((p) => v(p.x, p.y * k)).map((p) => T(rot(p, a)));
    const loop = ellipsePts(C, RX, RY, 0.25, -1.05 + Math.PI * 2, 30).map((p) => v(p.x, p.y)).map((p) => M(v(p.x, p.y)));
    const inner = ellipsePts(C, RX - 3.6, RY - 3, 0, Math.PI * 2 + 0.1, 30).map((p) => M(p));
    const st = [
      stroke(s, ms(blade.map((p) => v(p.x, p.y))).map((p) => p), { width: s.w * w }),
      stroke(s, ms(edge), { width: s.w * w * 0.8 }),
      stroke(s, ms(shank(1)), { width: s.w * w * 0.9 }),
      stroke(s, ms(shank2(1)), { width: s.w * w * 0.9 }),
      raw(s, loop, { width: s.w * w }),
      raw(s, inner, { width: s.w * w * 0.75 }),
      // a bevel along the blade
      stroke(s, ms([v(6, -3.5), v(30, -3.2), v(52, -1.2)]), { width: s.w * w * 0.35, alpha: 0.7 }),
    ];
    // region of this blade in its own (unmirrored, unrotated) frame
    const local = (p: Vec) => { const q = rot(Ti(p), -a); return v(q.x, q.y * k); };
    const bladePoly = [...blade, ...edge.slice(1)];
    const shankPoly = [...shank(1), ...shank2(1).reverse()];
    const inside = (p: Vec) => { const q = local(p); return insidePoly(bladePoly)(q) || insidePoly(shankPoly)(q) || (insideEllipse(C, RX, RY)(q) && !insideEllipse(C, RX - 3.6, RY - 3)(q)); };
    const ringShade = (p: Vec) => { const q = local(p); return insideEllipse(C, RX + 0.3, RY + 0.3)(q) && !insideEllipse(C, RX - 3.2, RY - 2.6)(q) && (q.y - C.y) * k + (q.x - C.x) * 0.3 > 1; };
    return { st, inside, ringShade };
  };
  const A = build(1, -open / 2), B = build(-1, open / 2);
  return { upper: A.st, lower: hide(s, B.st, A.inside), inside: (p: Vec) => A.inside(p) || B.inside(p), ringShade: (p: Vec) => A.ringShade(p) || B.ringShade(p) };
}

// ---------------------------------------------------------------- tokens

/**
 * A paper strip with a sentence on it, cut into tokens: dashed cut marks with
 * a small pair of scissors at the first cut, and under each piece an inked
 * stamp with the token's integer ID.
 * Options: `words` (the tokens, leading spaces kept: ["The", " cat", ...]),
 * `ids` (one per word), `scissors` (default true).
 * Parts: strip (the tokens: each piece = paper segment + word, movable apart),
 * cuts, shade, stamps (one Group per token: frame + number), scissors.
 * Handles: `pieces[i]` (Group: .word, .box = its paper segment), `words`,
 * `stampList[i]`, `cutX[i]` (px, local x of each cut).
 * Stamps take `o.accent` if given (e.g. palette.red).
 */
export const tokenStrip = define({
  key: "token-strip", category: "language", tr: "jeton şeridi", en: "token strip",
  use: "tokenization: a sentence on a paper strip cut into tokens, each stamped with its integer ID",
  parts: ["strip", "cuts", "shade", "stamps", "scissors"],
}, (c: Vec, o: ObjOpts & { words?: string[]; ids?: (number | string)[]; scissors?: boolean } = {}) => {
  const s = scale(o, 200);
  const words = o.words ?? ["The", " cat", " sat", " on", " the", " mat"];
  const ids = o.ids ?? [464, 3797, 3332, 319, 262, 2603];
  const fs = 18;
  const tk = tokens(words, { size: fs * s.k, seed: s.n(), color: o.color, width: s.w });
  const X = tk.xs.map((x) => x / s.k);
  // each word's inked extent; a cut falls midway between neighbours
  const half = words.map((w) => textWidth(w.trim(), { size: fs * s.k }) / s.k / 2);
  const m = 6;
  const bounds = [X[0] - half[0] - m, ...X.slice(1).map((x, i) => (X[i] + half[i] + x - half[i + 1]) / 2), X[X.length - 1] + half[half.length - 1] + m];
  const top = -40, bot = -8, wy = (top + bot) / 2;
  tk.at(0, wy * s.k);
  tk.pieces.forEach((p, i) => {
    const q = shifted(s, X[i], wy);
    const a = bounds[i], b = bounds[i + 1];
    const st: Stroke[] = [];
    if (i === 0) st.push(stroke(q, [v(a, bot), v(a - 0.6, (top + bot) / 2), v(a, top)]));
    st.push(seg(q, v(a, top), v(b, top)), seg(q, v(a, bot), v(b, bot)));
    st.push(seg(q, v(a + 0.8, bot + 1.6), v(b + 0.8, bot + 1.6), { width: s.w * 0.4, alpha: 0.7 }));
    if (i === tk.pieces.length - 1) st.push(seg(q, v(b, top), v(b, bot)), seg(q, v(b, top), v(b + 0.8, top + 1.6), { width: s.w * 0.5 }), seg(q, v(b + 0.8, top + 1.6), v(b + 0.8, bot + 1.6), { width: s.w * 0.5 }));
    p.box.strokes = st;
    p.items.reverse(); // paper first, then the word
  });
  const cuts = new Group(bounds.slice(1, -1).map((x) => fig(
    ...dashed(s, v(x, top - 6), v(x, bot + 6), 2.2, 1.7),
    // small snips into the paper edge
    seg(s, v(x - 1.4, top), v(x, top + 2.2), { width: s.w * 0.5 }), seg(s, v(x + 1.4, top), v(x, top + 2.2), { width: s.w * 0.5 }),
  ))).withLag(0.5);
  const x0 = bounds[0], x1 = bounds[bounds.length - 1];
  const shade = shadeIn(s, insidePoly([v(x0 + 2, bot + 1.8), v(x1 + 0.8, bot + 1.8), v(x1 + 3.5, bot + 4.2), v(x0 + 4.5, bot + 4.6)]), [x0, bot, x1 - x0 + 5, 6], { tone: 0.75, spacing: 1.2 });
  const col = o.accent ?? o.color;
  const stampList = X.map((x, i) => {
    const str = String(ids[i] ?? "");
    const w = Math.min(Math.max(13, str.length * 3.9 + 6), bounds[i + 1] - bounds[i] - 1), h = 11, y = 21;
    const q = shifted(s, x, y);
    const ink = { color: col, alpha: 0.9 };
    const frame = fig(
      ...segs(q, [v(x - w / 2, y - h / 2), v(x + w / 2, y - h / 2), v(x + w / 2, y + h / 2), v(x - w / 2, y + h / 2)], { ...ink, width: s.w * 0.9 }, true),
      ...segs(q, [v(x - w / 2 + 1.6, y - h / 2 + 1.6), v(x + w / 2 - 1.6, y - h / 2 + 1.6), v(x + w / 2 - 1.6, y + h / 2 - 1.6), v(x - w / 2 + 1.6, y + h / 2 - 1.6)], { ...ink, width: s.w * 0.4 }, true),
      ...dashed(q, v(x, bot + 4), v(x, y - h / 2 - 2), 1.2, 1.3, { alpha: 0.6, width: s.w * 0.4 }),
    );
    const num = text(str, { font: "mono", size: 6.5 * s.k, color: col, alpha: 0.92 });
    const g = Object.assign(new Group([frame, num]), { frame, num });
    g.at(x * s.k, y * s.k);
    return g;
  });
  const stamps = new Group(stampList).withLag(0.6);
  let scissors = new Figure([]);
  if (o.scissors !== false && bounds.length > 2) {
    const sx = bounds[1], sy = top - 22, k = 0.26, a = Math.PI / 2;
    const T = (p: Vec) => add(v(sx, sy), rot(mul(p, k), a));
    const Ti = (p: Vec) => mul(rot(sub(p, v(sx, sy)), -a), 1 / k);
    const sc = scissorStrokes(s, T, Ti, 0.55, 0.6);
    scissors = fig(...sc.lower, ...sc.upper, ring(s, v(sx, sy), 0.7, { width: s.w * 0.5 }));
  }
  const g = place(c, { strip: tk, cuts, shade, stamps, scissors });
  return Object.assign(g, { pieces: tk.pieces, words: tk.words, stampList, cutX: bounds.slice(1, -1).map((x) => x * s.k) });
});

/**
 * A rubber stamp: a turned wooden knob on a waisted neck, a block with its
 * rubber face, and (optionally) the imprint it leaves, an integer ID.
 * Options: `value` (the imprint, default 3797), `imprint` (default true).
 * Parts: handle, block, rubber, shade, imprint (takes o.accent).
 */
export const rubberStamp = define({
  key: "rubber-stamp", category: "language", tr: "ıstampa / mühür", en: "rubber stamp",
  use: "stamping each token with its ID; labelling, assigning, certifying",
  parts: ["handle", "block", "rubber", "shade", "imprint"],
}, (c: Vec, o: ObjOpts & { value?: number | string; imprint?: boolean } = {}) => {
  const s = scale(o, 220);
  const hx = 5;
  const knob = v(hx, -38);
  const handle = fig(
    // knob: a squashed sphere with a turned ring under it
    stroke(s, [v(hx - 7, -29.5), ...ellipsePts(knob, 12, 10.5, Math.PI * 0.7, Math.PI * 2.3, 20).slice(1, -1), v(hx + 7, -29.5)]),
    ellipse(s, v(hx, -29.5), 7.2, 1.8, { width: s.w * 0.7 }),
    // the neck, waisted, flaring to a collar
    stroke(s, [v(hx - 6.6, -29), v(hx - 4.2, -22), v(hx - 4.4, -14), v(hx - 9, -5)]),
    stroke(s, [v(hx + 6.6, -29), v(hx + 4.2, -22), v(hx + 4.4, -14), v(hx + 9, -5)]),
    ellipse(s, v(hx, -4.6), 9.4, 2.4, { width: s.w * 0.8 }),
    stroke(s, [v(hx - 10.5, -4), v(hx - 10.5, -1.2), ...ellipsePts(v(hx, -1.2), 10.5, 2.8, Math.PI, 0, 14).reverse().slice(1, -1).reverse(), v(hx + 10.5, -1.2), v(hx + 10.5, -4)], { width: s.w * 0.8 }),
  );
  const front = [v(-28, 4), v(28, 4), v(28, 17), v(-28, 17)];
  const side = [v(28, 4), v(38, -4), v(38, 9), v(28, 17)];
  const block = fig(
    ...segs(s, front, {}, true),
    ...segs(s, [v(-28, 4), v(-18, -4), v(38, -4), v(28, 4)]),
    ...segs(s, [v(38, -4), v(38, 9), v(28, 17)]),
    // a little wood grain on the front
    stroke(s, [v(-24, 8), v(-10, 7.4), v(6, 8.4), v(20, 7.6)], { width: s.w * 0.3, alpha: 0.55 }),
    stroke(s, [v(-20, 12.5), v(-4, 13), v(14, 12.2), v(24, 12.8)], { width: s.w * 0.3, alpha: 0.5 }),
  );
  const rubber = fig(
    ...segs(s, [v(-26, 17), v(-26, 21), v(26.5, 21), v(36, 13.5), v(36, 10.6)], { width: s.w * 0.85 }),
    seg(s, v(26.5, 21), v(26.5, 17), { width: s.w * 0.6 }),
  );
  const knobLit = lit(v(hx - 3, -42), 12);
  const shade = fig(
    shadeIn(s, and(insideEllipse(knob, 11.5, 10), (p) => p.y < -30.5), [hx - 12, -49, 24, 19], { tone: (p) => knobLit(p) * 1.25 - 0.22, spacing: 1.8 }),
    shadeIn(s, insidePoly([v(hx + 1.5, -28), v(hx + 5.6, -28), v(hx + 3.6, -22), v(hx + 3.8, -14), v(hx + 8, -6), v(hx + 2, -6)]), [hx, -29, 9, 24], { tone: 0.75, spacing: 1.4 }),
    shadeIn(s, insidePoly([v(hx + 2, -3.4), v(hx + 10, -3.4), v(hx + 10, -1), v(hx + 2, 1.4)]), [hx, -4, 11, 6], { tone: 0.8, spacing: 1.2, angle: Math.PI / 2 }),
    shadeIn(s, insidePoly(side), [28, -4, 10, 21], { tone: 0.8, spacing: 1.5, cross: true }),
    shadeIn(s, insidePoly(front), [-28, 4, 56, 13], { tone: (p) => Math.max(0, (p.x + 8) / 40 + (p.y - 4) / 30) * 0.55, spacing: 2 }),
    shadeIn(s, insidePoly([v(-26, 17), v(26.5, 17), v(26.5, 21), v(-26, 21)]), [-26, 17, 53, 4], { tone: 0.95, spacing: 1, angle: Math.PI / 2 }),
    shadeIn(s, insidePoly([v(28, 17), v(36, 10.6), v(36, 13.5), v(26.5, 21)]), [26, 10, 11, 11], { tone: 1, spacing: 0.9, angle: Math.PI / 2 }),
    shadeIn(s, and(insideEllipse(v(14, 22.5), 36, 5), (p) => p.y > 21.7 || (p.x > 27 && p.y > 21 - (p.x - 26.5) * 0.79 + 0.8)), [-22, 17, 72, 11], { angle: 0.03, spacing: 0.75, tone: (p) => 1.05 - (((p.x - 14) / 36) ** 2 + ((p.y - 22.5) / 5) ** 2) ** 0.6 }),
  );
  let imprint = new Group([]);
  if (o.imprint !== false) {
    const str = String(o.value ?? 3797);
    const col = o.accent ?? o.color;
    const ix = 58, iy = 30, w = Math.max(16, str.length * 5.4 + 8), h = 12;
    const q = shifted(s, ix, iy);
    const frame = fig(
      ...segs(q, [v(ix - w / 2, iy - h / 2), v(ix + w / 2, iy - h / 2), v(ix + w / 2, iy + h / 2), v(ix - w / 2, iy + h / 2)], { color: col, width: s.w * 0.85, alpha: 0.85 }, true),
      ...segs(q, [v(ix - w / 2 + 1.6, iy - h / 2 + 1.6), v(ix + w / 2 - 1.6, iy - h / 2 + 1.6), v(ix + w / 2 - 1.6, iy + h / 2 - 1.6), v(ix - w / 2 + 1.6, iy + h / 2 - 1.6)], { color: col, width: s.w * 0.4, alpha: 0.8 }, true),
    );
    imprint = new Group([frame, text(str, { font: "mono", size: 8 * s.k, color: col, alpha: 0.9 })]);
    imprint.at(ix * s.k, iy * s.k);
  }
  return Object.assign(place(c, { handle, block, rubber, shade, imprint }), { value: o.value ?? 3797 });
});

/**
 * A pair of scissors, open, blades pointing up and to the right: two crossed
 * blades with finger loops and a pivot screw; the upper blade hides the lower.
 * Option `open` (radians between the blades, default 0.5).
 * Parts: lower, upper, pivot, shade. Handle `pivotAt` (px, local).
 */
export const scissors = define({
  key: "scissors", category: "language", tr: "makas", en: "scissors",
  use: "cutting text into tokens; splitting, segmenting, pruning",
  parts: ["lower", "upper", "pivot", "shade"],
}, (c: Vec, o: ObjOpts & { open?: number } = {}) => {
  const s = scale(o, 200);
  const a = -0.62, k = 1.05, at = v(-4, 8);
  const T = (p: Vec) => add(at, rot(mul(p, k), a));
  const Ti = (p: Vec) => mul(rot(sub(p, at), -a), 1 / k);
  const sc = scissorStrokes(s, T, Ti, o.open ?? 0.5);
  const pivot = fig(ring(s, at, 2.4, { width: s.w * 0.8 }), ...blot(s, at, 0.9), seg(s, add(at, v(-1.4, 0.8)), add(at, v(1.4, -0.8)), { width: s.w * 0.4, color: undefined }));
  const shade = fig(
    shadeIn(s, sc.ringShade, [-60, -10, 50, 60], { tone: 0.85, spacing: 1.1 }),
    shadeIn(s, (p) => sc.inside(p) && (() => { const q = Ti(p); const r1 = rot(q, 0.25); return r1.x > 4 && r1.x < 54 && r1.y > -2.6 && r1.y < 1.4; })(), [-10, -60, 80, 70], { tone: (p) => { const r1 = rot(Ti(p), 0.25); return 0.85 - (r1.x - 4) / 60; }, spacing: 1.1 }),
    shadeIn(s, (p) => sc.inside(p) && (() => { const q = rot(Ti(p), -0.25); return q.x > 4 && q.x < 54 && q.y > 0.2 && q.y < 3.4; })(), [-10, -60, 80, 70], { tone: (p) => { const q = rot(Ti(p), -0.25); return 0.75 - (q.x - 4) / 70; }, spacing: 1.1 }),
  );
  return Object.assign(place(c, { lower: fig(...sc.lower), upper: fig(...sc.upper), pivot, shade }), { pivotAt: s.P(at.x, at.y) });
});

// ---------------------------------------------------------------- position & attention

/**
 * Positional encoding: a stack of sine (and cosine) waves of increasing
 * wavelength, with dashed ticks at the token positions and a dot where each
 * wave crosses each position. With `pick`, that position's column is ringed
 * and its values gathered into a vector at the right (one cell per wave).
 * Options: `count` (waves, default 4), `positions` (default 8), `pick`
 * (index or null, default 5).
 * Parts: axes, waves, ticks, dots, numbers, column (accent), code (vector).
 * Handles: `waveList[i]` (each wave's Figure), `posX(i)` (px), `value(i, p)`.
 */
export const positionalWaves = define({
  key: "positional-waves", category: "language", tr: "konum kodlaması dalgaları", en: "positional encoding waves",
  use: "how a transformer knows word order: each position gets a code read off waves of growing wavelength",
  parts: ["axes", "waves", "ticks", "dots", "numbers", "column", "code"],
}, (c: Vec, o: ObjOpts & { count?: number; positions?: number; pick?: number | null } = {}) => {
  const s = scale(o, 240);
  const n = o.count ?? 4, T = o.positions ?? 8;
  const pick = o.pick === undefined ? 5 : o.pick;
  const sp = 24, amp = 8.5, x0 = -70, x1 = 70;
  const yc = (i: number) => (i - (n - 1) / 2) * sp;
  const px = (p: number) => x0 + 6 + (p * (x1 - x0 - 12)) / (T - 1);
  const period = (i: number) => 34 * 2 ** i;
  const f = (i: number, x: number) => { const t = ((x - px(0)) * 2 * Math.PI) / period(i); return i % 2 ? Math.cos(t) : Math.sin(t); };
  const value = (i: number, p: number) => f(i, px(p));
  const top = yc(0) - amp - 7, bottom = yc(n - 1) + amp + 7;
  const axes = fig(...Array.from({ length: n }, (_, i) => seg(s, v(x0 - 4, yc(i)), v(x1 + 4, yc(i)), { width: s.w * 0.4, alpha: 0.45 })));
  const waveList = Array.from({ length: n }, (_, i) => {
    const pts: Vec[] = [];
    for (let x = x0; x <= x1 + 0.01; x += 0.8) pts.push(v(x, yc(i) - amp * f(i, x)));
    return fig(raw(s, pts, { width: s.w * 1.05, taper: [0.02, 0.04] }));
  });
  const waves = new Group(waveList).withLag(0.7);
  const ticks = fig(...Array.from({ length: T }, (_, p) => dashed(s, v(px(p), top), v(px(p), bottom), 1.6, 1.8, { alpha: 0.55, width: s.w * 0.4 })).flat());
  const dots = fig(...Array.from({ length: n }, (_, i) => Array.from({ length: T }, (_, p) => blot(s, v(px(p), yc(i) - amp * value(i, p)), 1.25)).flat()).flat());
  const numbers = new Group(Array.from({ length: T }, (_, p) => text(String(p), { font: "mono", size: 6.5 * s.k, alpha: 0.75 }).at(px(p) * s.k, (bottom + 5) * s.k)));
  const col = o.accent ?? o.color;
  const column = pick === null ? new Figure([]) : fig(...segs(s, [v(px(pick) - 5, top - 2), v(px(pick) + 5, top - 2), v(px(pick) + 5, bottom + 1), v(px(pick) - 5, bottom + 1)], { color: col, width: s.w * 0.9 }, true));
  let code: Group = new Group([]);
  if (pick !== null) {
    code = vector(Array.from({ length: n }, (_, i) => (value(i, pick) + 1) / 2), { cell: [11 * s.k, sp * s.k], seed: s.n(), width: s.w * 0.8, color: o.color });
    code.at((x1 + 22) * s.k, 0);
  }
  const g = place(c, { axes, waves, ticks, dots, numbers, column, code });
  return Object.assign(g, { waveList, posX: (p: number) => px(p) * s.k, value });
});

/**
 * Attention as ink: a row of word tokens with arcs drawn between them, each
 * arc's ink as thick as its attention weight. Give `focus` (index of the
 * attending word) and `attend` (its weights over all words), or a full
 * `weights` matrix (row = query, column = key; arcs drawn for each pair).
 * Parts: words (tokens), arcs, ends (blots at the attended words), focusMark
 * (accent underline). Handles: `arc(i, j)` (the arc Figure or undefined), `tokens`.
 */
export const attentionLinks = define({
  key: "attention-links", category: "language", tr: "dikkat bağları", en: "attention links",
  use: "self-attention: which words a word looks at, the line weight showing how much",
  parts: ["words", "arcs", "ends", "focusMark"],
}, (c: Vec, o: ObjOpts & { words?: string[]; focus?: number; attend?: number[]; weights?: number[][] } = {}) => {
  const s = scale(o, 200);
  const words = o.words ?? ["The", "cat", "sat", "down", "because", "it", "was", "tired"];
  const fs = 11, wy = 34;
  const tk = tokens(words.map((w, i) => (i ? " " + w : w)), { size: fs * s.k, seed: s.n(), color: o.color, width: s.w * 0.55 });
  tk.at(0, wy * s.k);
  // pull the tokens a little apart so each box stands on its own
  const gap = 4.5;
  const X = tk.xs.map((x, i) => x / s.k + (i - (words.length - 1) / 2) * gap);
  tk.pieces.forEach((p, i) => p.at(X[i] * s.k, 0));
  const hw = words.map((w) => textWidth(w, { size: fs * s.k }) / s.k / 2);
  const y0 = wy - fs * 0.62 - 1.2;
  const pairs: [number, number, number][] = [];
  const focus = o.weights ? null : (o.focus ?? (o.words ? words.length - 1 : 5));
  if (o.weights) {
    const W = o.weights;
    for (let i = 0; i < words.length; i++) for (let j = 0; j < i; j++) pairs.push([i, j, Math.max(W[i]?.[j] ?? 0, W[j]?.[i] ?? 0)]);
  } else {
    const def = [0.05, 0.62, 0.1, 0.03, 0.07, 0, 0.06, 0.07];
    const att = o.attend ?? (o.words ? words.map((_, j) => (j === focus ? 0 : 1 / (words.length - 1))) : def);
    words.forEach((_, j) => { if (j !== focus) pairs.push([focus!, j, att[j] ?? 0]); });
  }
  const arcMap = new Map<string, Figure>();
  const arcList: Figure[] = [];
  const endList: Stroke[] = [];
  for (const [i, j, w] of pairs) {
    if (w < 0.015) continue;
    const off = (a: number, b: number) => Math.max(-hw[a] + 1, Math.min(hw[a] - 1, (b - a) * 1.1));
    const A = v(X[i] + off(i, j), y0), B = v(X[j] + off(j, i) * 0.4, y0);
    const h = Math.min(70, 8 + Math.abs(B.x - A.x) * 0.42);
    const pts = bez(A, v(A.x, y0 - h * 1.33), v(B.x, y0 - h * 1.33), B, 40);
    const f = fig(raw(s, pts, { width: s.w * (0.3 + 3 * w), alpha: Math.min(0.95, 0.45 + w), taper: [0.05, 0.05], wobble: 0.2 }));
    arcMap.set(`${i},${j}`, f); arcList.push(f);
    endList.push(...blot(s, B, 0.7 + 2.2 * w));
  }
  const arcs = new Group(arcList).withLag(0.4);
  const ends = fig(...endList);
  const focusMark = focus === null ? new Figure([]) : fig(stroke(s, [v(X[focus] - 6, wy + fs * 0.62 + 2.4), v(X[focus], wy + fs * 0.62 + 3.2), v(X[focus] + 6, wy + fs * 0.62 + 2.4)], { color: o.accent ?? o.color, width: s.w * 1.1 }));
  const g = place(c, { words: tk, arcs, ends, focusMark });
  return Object.assign(g, { arc: (i: number, j: number) => arcMap.get(`${i},${j}`) ?? arcMap.get(`${j},${i}`), tokens: tk });
});

// ---------------------------------------------------------------- multimodality

/**
 * Multimodality: an eye, an ear and a page of text, each sending a stream of
 * ink into one shared sphere, the common embedding space, where their points
 * land together. Option `label` (text written under the sphere, default none).
 * Parts: eye, ear, page, streams (Group of three), space, points, shade, label.
 * Handles: `hub` (sphere centre, px), `radius` (px), `streamList`.
 */
export const multimodal = define({
  key: "multimodal", category: "language", tr: "çok kipli uzay", en: "multimodal space",
  use: "images, sound and text mapped into one shared representation space",
  parts: ["eye", "ear", "page", "streams", "space", "points", "shade", "label"],
}, (c: Vec, o: ObjOpts & { label?: string } = {}) => {
  const s = scale(o, 220);
  const ex = -66;
  const E = v(ex, -34), A = v(ex, 0), Pg = v(ex, 35);
  const H = v(40, 0), r = 33;
  // eye: almond lids, iris, pupil, lashes, crease
  const eye = fig(
    stroke(s, [v(E.x - 15, E.y + 1), v(E.x - 7, E.y - 6.5), v(E.x + 3, E.y - 7.5), v(E.x + 15, E.y + 0.5)]),
    stroke(s, [v(E.x - 15, E.y + 1), v(E.x - 6, E.y + 6), v(E.x + 5, E.y + 6.2), v(E.x + 15, E.y + 0.5)], { width: s.w * 0.8 }),
    stroke(s, [v(E.x - 12, E.y - 6), v(E.x - 3, E.y - 11), v(E.x + 9, E.y - 9.5), v(E.x + 14, E.y - 5)], { width: s.w * 0.45, alpha: 0.75 }),
    ring(s, v(E.x + 0.5, E.y - 0.5), 5.6, { width: s.w * 0.8 }),
    ...blot(s, v(E.x + 0.7, E.y - 0.4), 2.3),
    ...[-9, -5, -1, 3, 7, 11].map((x) => { const t = (x + 15) / 30; const p = v(E.x + x, E.y - 7.2 * Math.sin(Math.PI * t) - 0.3); return seg(s, p, add(p, v(x * 0.12 - 0.4, -2.6)), { width: s.w * 0.4 }); }),
    shadeIn(s, and(insideEllipse(v(E.x + 0.5, E.y - 0.5), 5.4, 5.4), not(insideEllipse(v(E.x + 0.7, E.y - 0.4), 2.6, 2.6))), [E.x - 6, E.y - 6, 12, 12], { tone: (p) => 0.35 + (p.x - E.x + p.y - E.y) / 14, spacing: 0.9 }),
  );
  // ear: helix, antihelix, concha, tragus, lobe (seen from the side)
  const ear = fig(
    stroke(s, [v(A.x + 1, A.y - 4), v(A.x + 3, A.y - 10), v(A.x - 2, A.y - 15), v(A.x - 9, A.y - 13), v(A.x - 12, A.y - 6), v(A.x - 11, A.y + 1), v(A.x - 7, A.y + 6), v(A.x - 6, A.y + 11), v(A.x - 3, A.y + 16), v(A.x + 2, A.y + 16), v(A.x + 4, A.y + 12)]),
    stroke(s, [v(A.x - 2, A.y - 9.5), v(A.x - 7, A.y - 8.5), v(A.x - 8.5, A.y - 2), v(A.x - 5.5, A.y + 3), v(A.x - 2, A.y + 6)], { width: s.w * 0.7 }),
    stroke(s, [v(A.x - 4.5, A.y - 6), v(A.x - 1.5, A.y - 4.5), v(A.x + 0.5, A.y - 1.5)], { width: s.w * 0.5 }),
    stroke(s, [v(A.x + 1.5, A.y + 0.5), v(A.x - 2, A.y + 1.5), v(A.x - 3, A.y + 4.5)], { width: s.w * 0.6 }),
    stroke(s, [v(A.x + 3, A.y + 1), v(A.x + 5, A.y + 3.5), v(A.x + 3.4, A.y + 6.5)], { width: s.w * 0.7 }),
    shadeIn(s, insidePoly([v(A.x - 1.5, A.y - 4), v(A.x + 1.5, A.y + 0.5), v(A.x - 2.5, A.y + 5), v(A.x - 5.5, A.y + 2.5), v(A.x - 6, A.y - 2)]), [A.x - 7, A.y - 5, 10, 11], { tone: 0.85, spacing: 0.9 }),
    shadeIn(s, insidePoly([v(A.x - 10.5, A.y - 6), v(A.x - 9, A.y - 11.5), v(A.x - 7.5, A.y - 8.5), v(A.x - 8.5, A.y - 2), v(A.x - 9.5, A.y + 1)]), [A.x - 12, A.y - 12, 6, 14], { tone: 0.6, spacing: 1 }),
  );
  // page of text with a turned corner
  const pw = 22, ph = 28, px0 = Pg.x - pw / 2, py0 = Pg.y - ph / 2;
  const page = fig(
    ...segs(s, [v(px0 + pw - 6, py0), v(px0, py0), v(px0, py0 + ph), v(px0 + pw, py0 + ph), v(px0 + pw, py0 + 6)]),
    ...segs(s, [v(px0 + pw - 6, py0), v(px0 + pw - 6, py0 + 6), v(px0 + pw, py0 + 6)], { width: s.w * 0.7 }),
    seg(s, v(px0 + pw - 6, py0), v(px0 + pw, py0 + 6), { width: s.w * 0.8 }),
    ...[0, 1, 2, 3, 4, 5, 6].flatMap((i) => scrawl(s, line(v(px0 + 3, py0 + 5 + i * 3.4), v(px0 + pw - (i === 0 ? 9 : i === 6 ? 9 : 3), py0 + 5 + i * 3.4)), { word: [2, 6], gap: 1.4, amp: 0.4 })),
    shadeIn(s, insidePoly([v(px0 + pw + 0.6, py0 + 2), v(px0 + pw + 2.6, py0 + 3), v(px0 + pw + 2.6, py0 + ph + 2), v(px0 + 2, py0 + ph + 2), v(px0 + 1, py0 + ph + 0.6), v(px0 + pw + 0.6, py0 + ph + 0.6)]), [px0, py0, pw + 3, ph + 3], { tone: 0.8, spacing: 0.9 }),
  );
  // streams: three strands, flowing into the sphere, the middle one with a head
  const src = [v(E.x + 18, E.y), v(A.x + 9, A.y), v(Pg.x + pw / 2 + 4, Pg.y)];
  const streamList = src.map((a, i) => {
    const dir = norm(sub(H, a));
    const b = sub(H, mul(dir, r + 3));
    const cu = bez(a, add(a, v(22, 0)), sub(b, mul(dir, 18)), b, 40);
    const st: Stroke[] = [];
    for (const k of [-1, 0, 1]) {
      const pts = cu.map((p, j) => { const t = j / (cu.length - 1); const nn = perp(norm(sub(cu[Math.min(j + 1, cu.length - 1)], cu[Math.max(0, j - 1)]))); return add(p, mul(nn, k * 2.2 * (1 - t) ** 0.8 + k * 0.4 * Math.sin(t * 9 + i))); });
      st.push(raw(s, k ? pts.slice(0, -4) : pts, { width: s.w * (k ? 0.45 : 0.85), alpha: k ? 0.75 : 0.95 }));
    }
    const end = cu[cu.length - 1], tg = norm(sub(end, cu[cu.length - 4]));
    st.push(seg(s, end, add(end, mul(rot(tg, Math.PI - 0.45), 4.5)), { width: s.w * 0.8 }), seg(s, end, add(end, mul(rot(tg, Math.PI + 0.45), 4.5)), { width: s.w * 0.8 }));
    return fig(...st);
  });
  const streams = new Group(streamList).withLag(0.6);
  // the shared space: a sphere with its equator and a meridian
  const space = fig(
    ring(s, H, r, { width: s.w * 1.1 }),
    ellipse(s, H, r, r * 0.28, { from: 0, to: Math.PI, width: s.w * 0.6 }),
    ...Array.from({ length: 9 }, (_, i) => { const a0 = Math.PI + (i * Math.PI) / 9; return raw(s, ellipsePts(H, r, r * 0.28, a0, a0 + Math.PI / 18, 4), { width: s.w * 0.45, alpha: 0.6 }); }),
    ellipse(s, H, r * 0.36, r, { from: -Math.PI / 2, to: Math.PI / 2, width: s.w * 0.45, alpha: 0.7 }),
  );
  const R = s.R;
  const cloud: Stroke[] = [];
  for (let i = 0; i < 22; i++) { const a = R.range(0, 6.28), d = r * 0.82 * Math.sqrt(R()); cloud.push(...blot(s, add(H, v(Math.cos(a) * d, Math.sin(a) * d * 0.9)), 0.55, { alpha: 0.6 })); }
  // where the three modalities land: close together
  const land = [v(H.x + 5, H.y - 6), v(H.x + 9, H.y - 2), v(H.x + 4, H.y + 1)];
  const points = fig(...cloud, ...land.flatMap((p) => blot(s, p, 1.7)), ring(s, v(H.x + 6, H.y - 2.4), 8, { width: s.w * 0.5, color: o.accent ?? o.color }));
  const shade = shadeIn(s, insideEllipse(H, r - 1, r - 1), [H.x - r, H.y - r, 2 * r, 2 * r], { tone: (p) => lit(v(H.x - 12, H.y - 12), r * 1.3)(p) * 0.95 - 0.3, spacing: 1.15 });
  const label = o.label ? text(o.label, { size: 9 * s.k, alpha: 0.85 }).at(H.x * s.k, (H.y + r + 10) * s.k) : new Figure([]);
  const g = place(c, { eye, ear, page, streams, space, points, shade, label });
  return Object.assign(g, { hub: s.P(H.x, H.y), radius: r * s.k, streamList });
});

// ---------------------------------------------------------------- chat

/**
 * A chat speech bubble cut from paper: rounded, with a tail and a little
 * thickness, holding a short message (`text`, wrapped) or, with `typing`,
 * the three dots of an answer being written.
 * Options: `text`, `typing`, `side` ("left" tail, default, or "right"), `width` of a line in design units (default 90).
 * Parts: bubble, depth, shade, content (the text lines, or the three dots).
 * Handle: `dots` (the three dot Figures when typing, else []).
 */
export const chatBubble = define({
  key: "chat-bubble", category: "language", tr: "sohbet balonu", en: "chat bubble",
  use: "a chatbot's answer or a user's prompt; the typing dots while a model generates",
  parts: ["bubble", "depth", "shade", "content"],
}, (c: Vec, o: ObjOpts & { text?: string; typing?: boolean; side?: "left" | "right"; lineWidth?: number } = {}) => {
  const s = scale(o, 140);
  const fs = 11, lh = 15;
  let lines: string[] = [];
  let W: number, Hh: number;
  if (o.typing) { W = 56; Hh = 30; }
  else {
    const maxW = o.lineWidth ?? 92;
    const wds = (o.text ?? "Hello! How can I help you today?").split(/\s+/);
    let cur = "";
    for (const w of wds) {
      const t = cur ? cur + " " + w : w;
      if (cur && textWidth(t, { size: fs }) > maxW) { lines.push(cur); cur = w; } else cur = t;
    }
    if (cur) lines.push(cur);
    W = Math.max(40, ...lines.map((l) => textWidth(l, { size: fs }))) + 22;
    Hh = lines.length * lh + 16;
  }
  const x = -W / 2, y = -Hh / 2 - 6, rr = Math.min(13, Hh / 2.2);
  const flip = o.side === "right" ? -1 : 1;
  // outline with the tail let into the bottom edge
  const rect = roundRect(x, y, W, Hh, rr);
  const yb = y + Hh;
  const tx = x + Math.min(30, W * 0.32);
  const bottomStart = rect.findIndex((p) => p.y >= yb - 0.01 && p.x < x + W - rr + 0.1);
  const before = rect.slice(0, bottomStart + 1);
  const after = rect.slice(bottomStart + 1);
  const tip = v(tx - 19, yb + 14);
  const tail = [...bez(v(tx, yb), v(tx - 1, yb + 6), v(tx - 8, yb + 11), tip, 12), ...bez(tip, v(tx - 12, yb + 9), v(tx - 12, yb + 4), v(tx - 13, yb), 10).slice(1)];
  let outline = densify([...before, ...tail, ...after.filter((p) => !(p.y >= yb - 0.01 && p.x > tx - 13))], 1.2);
  if (flip < 0) outline = outline.map((p) => v(-p.x, p.y));
  const bubble = fig(closedStroke(s, outline));
  const off = v(2.6, 2.6);
  const shifted2 = outline.map((p) => add(p, off));
  const depth = fig(...hide(s, [closedStroke(s, shifted2, { width: s.w * 0.6 })], insidePoly(outline)));
  const shade = shadeIn(s, and(insidePoly(shifted2), not(insidePoly(outline))), [x - 3, y, W + 30, Hh + 22], { tone: 0.9, spacing: 0.9 });
  let content: Group;
  let dots: Figure[] = [];
  if (o.typing) {
    dots = [-12, 0, 12].map((dx) => fig(...blot(s, v(dx, y + Hh / 2), 3.4)));
    content = new Group(dots).withLag(0.9);
  } else {
    content = new Group(lines.map((l, i) => text(l, { size: fs * s.k, align: "left", color: o.color }).at((x + 11) * s.k, (y + 8 + lh / 2 + i * lh) * s.k)));
  }
  const g = place(c, { bubble, depth, shade, content });
  return Object.assign(g, { dots });
});

// ---------------------------------------------------------------- books & writing

/**
 * An open book in three-quarter view: two curved pages rising from the
 * gutter, lines of handwriting, the page block and boards below, a ribbon
 * marker hanging from the spine.
 * Parts: cover, pages, writing, edges, shade, ribbon (accent).
 */
export const openBook = define({
  key: "open-book", category: "language", tr: "açık kitap", en: "open book",
  use: "reading, knowledge, training text, a corpus",
  parts: ["cover", "pages", "edges", "writing", "shade", "ribbon"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 200);
  const PW = 62;
  const hgt = (u: number) => (12 * Math.sin(Math.min(1, u) * Math.PI * 0.62)) / Math.sin(Math.PI * 0.62);
  const topY = (u: number) => -26 - hgt(u);
  const botY = (u: number) => 28 - hgt(u) * 0.75;
  const M = (side: number, u: number, t: number) => v(side * PW * u, topY(u) + (botY(u) - topY(u)) * t);
  const N = 30;
  const curve = (f: (u: number) => Vec, u0 = 0, u1 = 1) => Array.from({ length: N + 1 }, (_, i) => f(u0 + ((u1 - u0) * i) / N));
  const pageOutline = (side: number) => [...curve((u) => M(side, u, 0)), ...curve((u) => M(side, 1 - u, 1))];
  const pages = fig(
    ...[-1, 1].flatMap((sd) => [
      raw(s, curve((u) => M(sd, u, 0))), raw(s, curve((u) => M(sd, u, 1))),
      stroke(s, [M(sd, 1, 0), v(sd * (PW + 0.8), (topY(1) + botY(1)) / 2), M(sd, 1, 1)]),
    ]),
    stroke(s, [v(0, topY(0) + 0.5), v(0.4, 0), v(0, botY(0))], { width: s.w * 0.8 }),
  );
  // page block: thin lines under each page's lower edge and down its outer side
  const edges = fig(...[-1, 1].flatMap((sd) => [1.4, 2.8, 4.2].map((d, i) => raw(s, [...curve((u) => add(M(sd, u, 1), v(0, d)), 0.03 + i * 0.01, 1), v(sd * (PW + 0.6 + d * 0.15), botY(1) + d)], { width: s.w * 0.4, alpha: 0.75 }))));
  const cover = fig(...[-1, 1].flatMap((sd) => [
    raw(s, [...curve((u) => v(sd * (PW + 3) * u, botY(u) + 7 + 1.5 * u), 0, 1), v(sd * (PW + 3), botY(1) + 8.5)], { width: s.w }),
    stroke(s, [v(sd * (PW + 3), botY(1) + 8.5), v(sd * (PW + 3), botY(1) + 2), v(sd * (PW + 1.8), (topY(1) + botY(1)) / 2 + 2), v(sd * (PW + 2.4), topY(1) + 3)], { width: s.w * 0.9 }),
  ]), stroke(s, [v(-2.4, botY(0) + 7.2), v(0, botY(0) + 9.5), v(2.4, botY(0) + 7.2)], { width: s.w * 0.7 }));
  const writing = fig(...[-1, 1].flatMap((sd) => Array.from({ length: 13 }, (_, i) => {
    const t = 0.1 + (i * 0.8) / 12;
    const u0 = 0.12, u1 = i === 12 ? 0.55 : 0.88;
    return scrawl(s, (u) => M(sd, sd < 0 ? u1 - (u1 - u0) * u : u0 + (u1 - u0) * u, t), { word: [3, 8], amp: 0.55 });
  }).flat()));
  const gutter = (sd: number) => and(insidePoly(pageOutline(sd)), (p) => Math.abs(p.x) < 9 * (1 - (p.y - topY(0)) / 200));
  const shade = fig(
    shadeIn(s, gutter(-1), [-10, -40, 10, 72], { tone: (p) => 1 - Math.abs(p.x) / 9, spacing: 1.1, angle: Math.PI / 2 - 0.15 }),
    shadeIn(s, gutter(1), [0, -40, 10, 72], { tone: (p) => 0.9 - Math.abs(p.x) / 7, spacing: 1.3, angle: Math.PI / 2 + 0.15 }),
    // the outer right edge of the page block and the boards, in shadow
    shadeIn(s, (p) => p.x > 2 && p.y > botY(Math.min(1, p.x / PW)) + 0.6 && p.y < botY(Math.min(1, p.x / PW)) + 7 + 1.5 * Math.min(1, p.x / PW) && p.x < PW + 3, [0, 18, PW + 4, 20], { tone: (p) => 0.35 + p.x / PW * 0.6, spacing: 1.1, angle: Math.PI / 2 - 0.3 }),
    shadeIn(s, (p) => p.x < -2 && p.y > botY(Math.min(1, -p.x / PW)) + 4.4 && p.y < botY(Math.min(1, -p.x / PW)) + 7 + 1.5 * Math.min(1, -p.x / PW) && p.x > -PW - 3, [-PW - 4, 18, PW + 4, 20], { tone: 0.5, spacing: 1.2, angle: Math.PI / 2 - 0.3 }),
    shadeIn(s, insidePoly([v(PW + 0.6, topY(1) + 3), v(PW + 2.4, topY(1) + 3), v(PW + 3, botY(1) + 8.5), v(PW + 0.6, botY(1))]), [PW, topY(1), 4, 50], { tone: 0.8, spacing: 1 }),
  );
  const rb = botY(0) + 8;
  const ribbon = fig(
    stroke(s, [v(-1.2, rb - 1), v(-0.6, rb + 6), v(1.4, rb + 13), v(1.6, rb + 17)], { color: o.accent ?? o.color, width: s.w * 0.8 }),
    stroke(s, [v(2, rb - 1), v(2.6, rb + 6), v(4.4, rb + 12), v(5, rb + 17.5)], { color: o.accent ?? o.color, width: s.w * 0.8 }),
    ...segs(s, [v(1.6, rb + 17), v(3.6, rb + 14.6), v(5, rb + 17.5)], { color: o.accent ?? o.color, width: s.w * 0.7 }),
  );
  return place(c, { cover, pages, edges, writing, shade, ribbon });
});

/**
 * A manuscript scroll, hanging open between two turned wooden rollers, the
 * parchment covered in lines of script, a wax seal on a cord below.
 * Option `rows` (lines of script, default 11).
 * Parts: sheet, rollers, script, shade, seal (accent).
 */
export const scroll = define({
  key: "scroll", category: "language", tr: "parşömen tomar", en: "scroll",
  use: "an old text, a long document, a rulebook or a prompt that keeps going",
  parts: ["sheet", "rollers", "script", "shade", "seal"],
}, (c: Vec, o: ObjOpts & { rows?: number } = {}) => {
  const s = scale(o, 240);
  const rw = 34, rr = 5.5, yt = -38, yb = 34;
  const roller = (y: number) => [
    seg(s, v(-rw, y - rr), v(rw, y - rr)), seg(s, v(-rw, y + rr), v(rw, y + rr)),
    ellipse(s, v(-rw, y), 1.9, rr, { width: s.w * 0.8 }),
    stroke(s, [v(rw, y - rr), v(rw + 1.9, y), v(rw, y + rr)], { width: s.w * 0.8 }),
    // turned finials at both ends
    ...[-1, 1].flatMap((sd) => [
      seg(s, v(sd * (rw + 1.2), y - 2.2), v(sd * (rw + 3.6), y - 1.8), { width: s.w * 0.7 }),
      seg(s, v(sd * (rw + 1.2), y + 2.2), v(sd * (rw + 3.6), y + 1.8), { width: s.w * 0.7 }),
      ellipse(s, v(sd * (rw + 3.6), y), 0.8, 2.6, { width: s.w * 0.6 }),
      ring(s, v(sd * (rw + 7.4), y), 3.6, { width: s.w * 0.8 }),
    ]),
  ];
  const rollers = fig(...roller(yt), ...roller(yb));
  const sheetL = [v(-31, yt + rr), v(-31.6, (yt + yb) / 2 - 10), v(-30.6, (yt + yb) / 2 + 12), v(-31, yb - rr)];
  const sheetR = sheetL.map((p, i) => v(-p.x + (i % 2 ? 0.8 : 0), p.y));
  const sheet = fig(
    stroke(s, sheetL), stroke(s, sheetR),
    // the sheet wraps round the top roller: its lip shows in front
    stroke(s, [v(-31, yt + rr), v(-20, yt + rr + 1.6), v(0, yt + rr + 1.1), v(20, yt + rr + 1.8), v(31, yt + rr)], { width: s.w * 0.55, alpha: 0.8 }),
    stroke(s, [v(-31, yb - rr), v(-14, yb - rr - 1.3), v(10, yb - rr - 0.9), v(31, yb - rr)], { width: s.w * 0.55, alpha: 0.8 }),
  );
  const rows = o.rows ?? 11;
  const script = fig(
    ...scrawl(s, line(v(-18, yt + 13), v(18, yt + 13)), { word: [6, 12], amp: 0.9, width: s.w * 0.65, gap: 3 }),
    ...Array.from({ length: rows }, (_, i) => {
      const y = yt + 21 + (i * (yb - yt - 34)) / (rows - 1);
      return scrawl(s, line(v(-25, y), v(i === rows - 1 ? 6 : 25, y)), { word: [3, 9], amp: 0.55 });
    }).flat(),
  );
  const rlit = (y: number) => (p: Vec) => (p.y - (y - rr)) / (2 * rr) * 1.1 - 0.15 + (p.x / rw) * 0.15;
  const shade = fig(
    ...[yt, yb].map((y) => shadeIn(s, insideRect(-rw + 1.6, y - rr + 0.6, 2 * rw - 0.4, 2 * rr - 1.2), [-rw, y - rr, 2 * rw, 2 * rr], { tone: rlit(y), spacing: 1.1, angle: 0.05 })),
    ...[yt, yb].flatMap((y) => [-1, 1].map((sd) => shadeIn(s, insideEllipse(v(sd * (rw + 7.4), y), 3.4, 3.4), [sd * (rw + 7.4) - 4, y - 4, 8, 8], { tone: lit(v(sd * (rw + 7.4) - 1.5, y - 1.5), 3.6), spacing: 0.8 }))),
    shadeIn(s, insideRect(-30.5, yt + rr + 1.4, 61, 3.6), [-31, yt + rr, 62, 5], { tone: (p) => 0.8 - (p.y - yt - rr) / 5, spacing: 1, angle: 0.05 }),
    shadeIn(s, insideRect(22, yt + 10, 8.6, yb - yt - 20), [22, yt, 9, yb - yt], { tone: (p) => (p.x - 22) / 10, spacing: 1.4 }),
  );
  const col = o.accent ?? o.color;
  const sc = v(6, yb + 17);
  const seal = fig(
    stroke(s, [v(0, yb + rr), v(1.5, yb + 9), v(4.5, yb + 12)], { width: s.w * 0.5, color: col }),
    stroke(s, [v(3, yb + rr), v(5, yb + 9), v(7, yb + 12)], { width: s.w * 0.5, color: col }),
    closedStroke(s, Array.from({ length: 9 }, (_, i) => add(sc, v(Math.cos(i * 0.7) * 5.2 * (i % 2 ? 1 : 0.92), Math.sin(i * 0.7) * 4.8 * (i % 2 ? 0.95 : 1)))), { width: s.w * 0.8, color: col }),
    ring(s, sc, 2.6, { width: s.w * 0.5, color: col }),
    shadeIn(s, and(insideEllipse(sc, 4.8, 4.4), not(insideEllipse(sc, 2.6, 2.6))), [sc.x - 5, sc.y - 5, 10, 10], { tone: (p) => 0.3 + (p.x - sc.x + p.y - sc.y) / 8, spacing: 0.9, color: col }),
  );
  return place(c, { sheet, rollers, script, shade, seal });
});

/**
 * A quill standing in a squat inkpot: the pot with its neck and lip, the ink
 * in its mouth, the quill's shaft and vanes with their barbs.
 * Parts: pot, ink, quill, vane, shade.
 */
export const quillInk = define({
  key: "quill-inkpot", category: "language", tr: "tüy kalem ve hokka", en: "quill and inkpot",
  use: "writing, authorship, generation, the hand that writes the text",
  parts: ["pot", "ink", "quill", "vane", "shade"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 240);
  const bw = 24, ty = 10, by = 44;
  const body = [v(-bw, ty), v(-bw - 1.6, (ty + by) / 2), v(-bw, by), ...ellipsePts(v(0, by), bw, 5, Math.PI, 0, 20).reverse().slice(1, -1).reverse(), v(bw, by), v(bw + 1.6, (ty + by) / 2), v(bw, ty), ...ellipsePts(v(0, ty), bw, 5.5, 0, -Math.PI, 20).slice(1, -1)];
  const pot = fig(
    ellipse(s, v(0, ty), bw, 5.5),
    stroke(s, [v(-bw, ty), v(-bw - 1.6, (ty + by) / 2), v(-bw, by)]),
    stroke(s, [v(bw, ty), v(bw + 1.6, (ty + by) / 2), v(bw, by)]),
    raw(s, ellipsePts(v(0, by), bw, 5, 0, Math.PI, 30)),
    // neck and lip
    seg(s, v(-7.5, 0), v(-7.5, ty - 1.6)), seg(s, v(7.5, 0), v(7.5, ty - 1.6)),
    raw(s, ellipsePts(v(0, ty - 1.6), 7.5, 1.8, 0, Math.PI, 14), { width: s.w * 0.7 }),
    ellipse(s, v(0, 0), 9.5, 2.7, { width: s.w * 0.9 }),
    ellipse(s, v(0, -0.2), 6.6, 1.7, { width: s.w * 0.6 }),
    // a turned band round the shoulder
    raw(s, ellipsePts(v(0, ty + 5), bw + 0.6, 5.5, 0.05, Math.PI - 0.05, 30), { width: s.w * 0.45, alpha: 0.7 }),
  );
  const ink = fig(shadeIn(s, insideEllipse(v(0, -0.2), 6.2, 1.5), [-7, -2, 14, 4], { tone: 1, spacing: 0.6, angle: 0.1 }), ...blot(s, v(-28, by + 3), 1.6), ...blot(s, v(-33, by + 1.5), 0.9));
  // the quill: a gently bowed shaft from the mouth up to the right
  const P0 = v(1.5, -0.5), P1 = v(40, -70);
  const d = norm(sub(P1, P0)), nn = perp(d);
  const L = dist(P0, P1);
  const sh = (f: number) => add(add(P0, mul(d, L * f)), mul(nn, -4 * Math.sin(Math.PI * f)));
  const quill = fig(
    raw(s, Array.from({ length: 41 }, (_, i) => sh(-0.02 + (i / 40) * 1.04)), { width: s.w * 0.9 }),
    raw(s, Array.from({ length: 11 }, (_, i) => add(sh((i / 10) * 0.3), mul(nn, 0.7))), { width: s.w * 0.5, alpha: 0.7 }),
  );
  const f0 = 0.22;
  // splits in the vane, where barbs have come apart
  const vee = (f: number, c: number, d: number, w = 0.04) => d * Math.max(0, 1 - Math.abs(f - c) / (f < c ? w * 0.35 : w));
  const notch = (f: number, W: number) => 1 - (W < 0 ? vee(f, 0.52, 0.38) + vee(f, 0.75, 0.28) : vee(f, 0.6, 0.32));
  const width = (f: number, W: number) => W * Math.sin(Math.min(1, Math.max(0, (f - f0) / (1.0 - f0))) * Math.PI) ** 0.6 * (f < 0.9 ? 1 : 1 - (f - 0.9) * 2) * notch(f, W);
  const edge = (W: number) => Array.from({ length: 121 }, (_, i) => { const f = f0 + (i / 120) * (1.0 - f0); return add(sh(f), mul(nn, width(f, W))); });
  const R = s.R;
  const barbs: Stroke[] = [];
  for (let f = f0 + 0.02; f < 0.98; f += 0.022) {
    for (const W of [-13, 7]) {
      if (R() < 0.12) continue;
      const g = Math.min(1, f + 0.08);
      const tip = add(sh(g), mul(nn, width(g, W) * R.range(0.85, 1)));
      barbs.push(stroke(s, [sh(f), lerpV(sh(f), tip, 0.5), tip], { width: s.w * 0.3, alpha: 0.75, wobble: 0.15 }));
    }
  }
  const vane = fig(raw(s, edge(-13), { width: s.w * 0.8 }), raw(s, edge(7), { width: s.w * 0.7 }), ...barbs);
  const bodyIn = insidePoly(body);
  const shade = fig(
    shadeIn(s, and(bodyIn, (p) => p.y > ty + 1), [-bw - 2, ty, 2 * bw + 4, by - ty + 6], { tone: (p) => Math.max(0, ((p.x + bw * 0.5) / (bw * 1.5))) ** 1.2 * 0.95 + (p.y - ty) / (by - ty) * 0.15, cross: true, spacing: 1.15 }),
    shadeIn(s, insideRect(2.5, 1.8, 4.8, ty - 3.8), [2, 1, 6, ty], { tone: 0.8, spacing: 1, angle: Math.PI / 2 }),
    shadeIn(s, and(insideEllipse(v(12, by + 2.5), 40, 6), not(bodyIn), (p) => p.y > by - 1 && !insideEllipse(v(0, by), bw, 5)(p)), [-28, by - 4, 82, 13], { angle: 0.03, spacing: 0.8, tone: (p) => 1.05 - (((p.x - 9) / 36) ** 2 + ((p.y - by - 2) / 5) ** 2) ** 0.6 }),
  );
  return place(c, { pot, ink, quill, vane, shade });
});

/**
 * An old typewriter in three-quarter view: the platen roller with its knobs
 * and carriage-return lever, a sheet of paper with typed lines rising behind
 * it, the type-bar basket, four rows of round keys and the space bar.
 * Option `lines` (typed lines on the sheet, default 4).
 * Parts: paper, typing, carriage, body, basket, keys, shade.
 */
export const typewriter = define({
  key: "typewriter", category: "language", tr: "daktilo", en: "typewriter",
  use: "producing text one character at a time; autoregressive generation, writing",
  parts: ["paper", "typing", "carriage", "body", "basket", "keys", "shade"],
}, (c: Vec, o: ObjOpts & { lines?: number } = {}) => {
  const s = scale(o, 240);
  const py = -14, pr = 5.5, pw = 40;
  const sheetPoly = [v(-25, py - 3), v(-22, -55), v(22, -55), v(25, py - 3)];
  const paper = fig(
    seg(s, v(-25, py - 4), v(-22, -55)), seg(s, v(22, -55), v(25, py - 4)),
    stroke(s, [v(-22, -55), v(-8, -56), v(8, -54.8), v(22, -55)]),
  );
  const nl = o.lines ?? 4;
  const typing = fig(...Array.from({ length: nl }, (_, i) => {
    const y = -49 + i * 4.2, t = (y + 55) / 41;
    const xa = -20 + -3 * t, xb = (i === nl - 1 ? 2 : 19) + 3 * t;
    return scrawl(s, line(v(xa + 1.5, y), v(xb, y)), { typed: true, word: [3, 9], gap: 1.8, width: s.w * 0.4, alpha: 0.85 });
  }).flat());
  const knob = (sd: number) => [
    seg(s, v(sd * pw, py - 4.2), v(sd * (pw + 7), py - 4.2), { width: s.w * 0.8 }), seg(s, v(sd * pw, py + 4.2), v(sd * (pw + 7), py + 4.2), { width: s.w * 0.8 }),
    ellipse(s, v(sd * (pw + 7), py), 1.8, 4.2, { width: s.w * 0.8 }),
    ...[2, 4, 6].map((x) => seg(s, v(sd * (pw + x), py - 4.2), v(sd * (pw + x), py + 4.2), { width: s.w * 0.3, alpha: 0.6 })),
  ];
  const carriage = fig(
    seg(s, v(-pw, py - pr), v(pw, py - pr)), seg(s, v(-pw, py + pr), v(pw, py + pr)),
    ellipse(s, v(-pw, py), 2, pr, { width: s.w * 0.8 }), ellipse(s, v(pw, py), 2, pr, { width: s.w * 0.8 }),
    ...knob(-1), ...knob(1),
    // paper bail and its little rollers
    seg(s, v(-30, py - 1.2), v(30, py - 1.2), { width: s.w * 0.55 }),
    ...[-14, 14].map((x) => ellipse(s, v(x, py - 1.2), 2.2, 1.4, { width: s.w * 0.5 })),
    // carriage rail under the platen
    ...segs(s, [v(-44, py + pr + 1.2), v(44, py + pr + 1.2), v(44, py + pr + 3.4), v(-44, py + pr + 3.4)], { width: s.w * 0.7 }, true),
    // carriage-return lever
    stroke(s, [v(-pw - 7, py - 3), v(-pw - 12, py - 9), v(-pw - 19, py - 10)], { width: s.w * 0.9 }),
    ...blot(s, v(-pw - 19.5, py - 10), 1.8),
  );
  const outline = [v(-42, -3), v(42, -3), v(46, 12), v(54, 40), v(54, 46), v(-54, 46), v(-54, 40), v(-46, 12)];
  const sidePoly = [v(42, -3), v(47, -5), v(52, 10), v(60, 37), v(60, 43), v(54, 46), v(54, 40), v(46, 12)];
  const body = fig(
    ...segs(s, outline, {}, true),
    ...segs(s, [v(42, -3), v(47, -5), v(52, 10), v(60, 37), v(60, 43), v(54, 46)], { width: s.w * 0.9 }),
    seg(s, v(46, 12), v(52, 10), { width: s.w * 0.6 }), seg(s, v(54, 40), v(60, 37), { width: s.w * 0.6 }),
    seg(s, v(-46, 12), v(46, 12), { width: s.w * 0.8 }), seg(s, v(-54, 40), v(54, 40), { width: s.w * 0.8 }),
    seg(s, v(-42, -3), v(-40, -5), { width: s.w * 0.6 }), seg(s, v(-40, -5), v(47, -5), { width: s.w * 0.6 }),
  );
  const bc = v(0, -1);
  const basket = fig(
    raw(s, ellipsePts(bc, 25, 10, 0.05, Math.PI - 0.05, 30), { width: s.w * 0.8 }),
    ...Array.from({ length: 23 }, (_, i) => { const a = 0.18 + (i / 22) * (Math.PI - 0.36); const p = add(bc, v(Math.cos(a) * 23.5, Math.sin(a) * 9)); return seg(s, p, lerpV(p, add(bc, v(0, -2)), 0.72), { width: s.w * 0.3, alpha: 0.8 }); }),
    ...segs(s, [v(-3, -3.4), v(3, -3.4), v(3, -0.2), v(-3, -0.2)], { width: s.w * 0.5 }, true),
  );
  const keyList: Stroke[] = [];
  const keyAt: Vec[] = [];
  [11, 11, 10, 9].forEach((cnt, r) => {
    const y = 16.5 + r * 6.2, spx = 7.6 + r * 0.45;
    const off = (r % 2) * spx * 0.35;
    for (let i = 0; i < cnt; i++) {
      const x = (i - (cnt - 1) / 2) * spx + off - r * 1.2;
      keyAt.push(v(x, y));
      keyList.push(ellipse(s, v(x, y), 2.7 + r * 0.12, 1.55 + r * 0.08, { width: s.w * 0.6 }), seg(s, v(x, y + 1.6), v(x, y + 3.6), { width: s.w * 0.4, alpha: 0.75 }));
    }
  });
  keyList.push(...segs(s, [v(-22, 41.4), v(22, 41.4)], { width: s.w * 0.7 }), seg(s, v(-22, 43.6), v(22, 43.6), { width: s.w * 0.7 }), stroke(s, [v(-22, 41.4), v(-23.4, 42.5), v(-22, 43.6)], { width: s.w * 0.6 }), stroke(s, [v(22, 41.4), v(23.4, 42.5), v(22, 43.6)], { width: s.w * 0.6 }));
  const keys = fig(...keyList);
  const shade = fig(
    shadeIn(s, insidePoly(sidePoly), [42, -5, 18, 51], { tone: 0.85, spacing: 1.4, cross: true }),
    shadeIn(s, insideRect(-pw + 1, py + 0.8, 2 * pw - 2, pr - 1.4), [-pw, py, 2 * pw, pr], { tone: (p) => 0.4 + (p.y - py) / pr * 0.6, spacing: 1, angle: 0.06 }),
    shadeIn(s, and(insideEllipse(bc, 24.5, 9.6), (p) => p.y > bc.y + 0.4), [-25, bc.y, 50, 10], { tone: 0.55, spacing: 1.6, angle: -0.3 }),
    shadeIn(s, and(insidePoly([v(-42, -3), v(42, -3), v(46, 12), v(-46, 12)]), not(insideEllipse(bc, 25.5, 10.5))), [-46, -3, 92, 15], { tone: (p) => 0.15 + Math.max(0, p.x / 46) * 0.6, spacing: 1.8 }),
    shadeIn(s, and(insidePoly([v(-46, 12), v(46, 12), v(54, 40), v(-54, 40)]), (p) => keyAt.every((k) => ((p.x - k.x) / 3.6) ** 2 + ((p.y - k.y - 0.8) / 2.6) ** 2 > 1)), [-54, 12, 108, 28], { tone: (p) => Math.max(0, 0.1 + p.x / 70), spacing: 1.9 }),
    shadeIn(s, and(insideRect(-54, 40.4, 108, 5.4), (p) => !(Math.abs(p.x) < 24.5 && p.y > 40.6 && p.y < 44.4)), [-54, 40, 108, 6], { tone: (p) => 0.25 + Math.max(0, p.x / 54) * 0.6, spacing: 1.2, angle: Math.PI / 2 - 0.2 }),
    shadeIn(s, and(insideEllipse(v(10, 47.5), 60, 4.5), (p) => p.y > 46.4), [-50, 43, 120, 9], { tone: (p) => 1.05 - (((p.x - 10) / 60) ** 2 + ((p.y - 47.5) / 4.5) ** 2) ** 0.6, spacing: 0.8, angle: 0.02 }),
  );
  // the platen hides the bottom of the sheet: the sheet is drawn behind it
  paper.strokes = hide(s, paper.strokes, insideRect(-pw, py - pr, 2 * pw, 2 * pr));
  void sheetPoly;
  return place(c, { paper, typing, carriage, body, basket, keys, shade });
});

/**
 * An envelope with a letter: the back of the envelope with its folded flaps,
 * the top flap open, the letter half drawn out with lines of writing, a wax
 * seal on the flap. Option `open` (default true; false = sealed, no letter).
 * Parts: envelope, flap, letter, writing, shade, seal (accent).
 */
export const envelope = define({
  key: "envelope", category: "language", tr: "zarf ve mektup", en: "envelope and letter",
  use: "a message, communication, sending and receiving, an encoded message",
  parts: ["envelope", "flap", "letter", "writing", "shade", "seal"],
}, (c: Vec, o: ObjOpts & { open?: boolean } = {}) => {
  const s = scale(o, 200);
  const open = o.open !== false;
  const x0 = -48, x1 = 48, y0 = -6, y1 = 44, cx = 0, cy = 22;
  const apex = open ? v(0, -50) : v(0, 24);
  const lx = 33, ly = -27;
  const letterRect = [v(-lx, ly), v(lx, ly), v(lx, y0), v(-lx, y0)];
  const inLetter = open ? insidePoly(letterRect) : () => false;
  const envelope = fig(
    ...segs(s, [v(x0, y0), v(x0, y1), v(x1, y1), v(x1, y0)]),
    seg(s, v(x0, y0), v(x1, y0), { width: s.w * (open ? 0.9 : 0.7) }),
    stroke(s, [v(x0 + 0.5, y1 - 0.5), v(-24, 30), v(cx - 4, cy + 3), v(cx, cy + 1)], { width: s.w * 0.65 }),
    stroke(s, [v(x1 - 0.5, y1 - 0.5), v(24, 30), v(cx + 4, cy + 3), v(cx, cy + 1)], { width: s.w * 0.65 }),
    ...(open ? [stroke(s, [v(x0 + 0.5, y0 + 0.5), v(-22, 12), v(cx - 3, cy)], { width: s.w * 0.5, alpha: 0.8 }), stroke(s, [v(x1 - 0.5, y0 + 0.5), v(22, 12), v(cx + 3, cy)], { width: s.w * 0.5, alpha: 0.8 })] : []),
  );
  const flap = fig(...hide(s, [
    stroke(s, [v(x0, y0), v(-24, (y0 + apex.y) / 2 + (open ? -1 : 1)), v(apex.x - 3, apex.y + (open ? 1.5 : -1.5)), apex]),
    stroke(s, [v(x1, y0), v(24, (y0 + apex.y) / 2 + (open ? -1 : 1)), v(apex.x + 3, apex.y + (open ? 1.5 : -1.5)), apex]),
  ], (p) => inLetter(p) || insideEllipse(open ? v(0, -47) : apex, 6, 6)(p)));
  const letter = open ? fig(...segs(s, [letterRect[3], letterRect[0], letterRect[1], letterRect[2]]), seg(s, v(-lx, ly + 2.5), v(lx, ly + 2.5), { width: s.w * 0.35, alpha: 0.5 })) : new Figure([]);
  const writing = open ? fig(...[0, 1, 2, 3].flatMap((i) => scrawl(s, line(v(-lx + 5, ly + 7 + i * 4), v(i === 0 ? -6 : lx - 4, ly + 7 + i * 4)), { word: [3, 8] }))) : new Figure([]);
  const shade = fig(
    // the right flap of the envelope back, a little in shadow, and the bottom flap
    shadeIn(s, insidePoly([v(x1 - 0.5, y0 + 0.5), v(x1 - 0.5, y1 - 0.5), v(cx + 2, cy + 1)]), [cx, y0, x1, y1 - y0], { tone: 0.4, spacing: 1.9 }),
    shadeIn(s, insidePoly([v(x0 + 1, y1 - 0.8), v(x1 - 1, y1 - 0.8), v(cx, cy + 2)]), [x0, cy, x1 - x0, y1 - cy], { tone: (p) => 0.15 + (p.x - x0) / (x1 - x0) * 0.4, spacing: 2.1, angle: -0.2 }),
    ...(open ? [
      shadeIn(s, and(insidePoly([v(x0 + 1, y0 - 0.6), v(x1 - 1, y0 - 0.6), add(apex, v(0, 1.5))]), not(insidePoly([v(-lx - 1, ly - 1), v(lx + 1, ly - 1), v(lx + 1, y0), v(-lx - 1, y0)])), not(insideEllipse(v(0, -47), 6.5, 6.5))), [x0, apex.y, x1 - x0, y0 - apex.y], { tone: (p) => 0.35 + (p.x - x0) / (x1 - x0) * 0.4, spacing: 1.3, angle: -0.3 }),
    ] : []),
    shadeIn(s, insidePoly([v(x1 + 0.5, y0 + 2), v(x1 + 3, y0 + 4), v(x1 + 3, y1 + 2.5), v(x0 + 3, y1 + 2.5), v(x0 + 1, y1 + 0.6), v(x1 + 0.5, y1 + 0.6)]), [x0, y0, x1 - x0 + 4, y1 - y0 + 3], { tone: 0.85, spacing: 1 }),
  );
  const col = o.accent ?? o.color;
  const sc = open ? v(0, -47) : apex;
  const seal = fig(
    closedStroke(s, Array.from({ length: 10 }, (_, i) => add(sc, v(Math.cos(i * 0.628) * 5.6 * (i % 3 ? 1 : 0.9), Math.sin(i * 0.628) * 5.6 * (i % 3 ? 1 : 0.92)))), { width: s.w * 0.85, color: col }),
    ring(s, sc, 3, { width: s.w * 0.5, color: col }),
    shadeIn(s, and(insideEllipse(sc, 5.2, 5.2), not(insideEllipse(sc, 3.1, 3.1))), [sc.x - 6, sc.y - 6, 12, 12], { tone: (p) => 0.25 + (p.x - sc.x + p.y - sc.y) / 9, spacing: 0.9, color: col }),
  );
  const g = place(c, { envelope, flap, letter, writing, shade, seal });
  g.rotated(-0.05);
  return g;
});

/**
 * A shelf of books: a plank on two brackets, a row of upright books of
 * different heights and thicknesses with banded spines and spine titles, the
 * last one leaning on its neighbour. Option `count` (upright books, default 13).
 * Parts: shelf, books (Group, one Figure per book), bands, shade.
 * Handle: `spineAt(i)` (px, centre of book i's spine).
 */
export const bookshelf = define({
  key: "bookshelf", category: "language", tr: "kitaplık", en: "library shelf",
  use: "a library, a training corpus, all the text ever written, retrieval",
  parts: ["shelf", "books", "bands", "shade"],
}, (c: Vec, o: ObjOpts & { count?: number } = {}) => {
  const s = scale(o, 220);
  const R = s.R;
  const n = o.count ?? 13;
  const base = 36, dx = 3, dy = -3;
  type B = { x: number; w: number; top: number; tone: number };
  const bs: B[] = [];
  let x = -60;
  for (let i = 0; i < n; i++) {
    const w = R.range(5.5, 10.5);
    bs.push({ x, w, top: base - R.range(48, 72), tone: R.range(0.1, 0.9) });
    x += w + R.range(0, 0.4);
  }
  const fronts = bs.map((b) => insideRect(b.x - 0.2, b.top - 0.2, b.w + 0.4, base - b.top + 0.4));
  const inFront = (p: Vec, skip: number) => fronts.some((f, j) => j !== skip && f(p));
  const last = bs[bs.length - 1];
  const lastR = last.x + last.w;
  // the leaning book rests on the last upright's top corner
  const a = 0.36, lh = 66, lw = 8.5;
  const xb = lastR + (base - last.top) * Math.tan(a) * 1.0;
  const lean = (u: number, t: number) => add(v(xb, base), rot(v(u, -t), -a));
  const leanPoly = [lean(0, 0), lean(0, lh), lean(lw, lh), lean(lw, 0)];
  const right = Math.max(lean(lw, 0).x, lean(lw, lh).x) + 6;
  const L = -64, Rx = Math.max(64, right);
  const shelf = fig(
    seg(s, v(L, base + 1), v(Rx, base + 1)), seg(s, v(L, base + 6), v(Rx, base + 6)),
    seg(s, v(L, base + 1), v(L, base + 6)), seg(s, v(Rx, base + 1), v(Rx, base + 6)),
    seg(s, v(Rx, base + 1), v(Rx + dx, base + 1 + dy), { width: s.w * 0.7 }), seg(s, v(Rx + dx, base + 1 + dy), v(Rx + dx, base + 6 + dy), { width: s.w * 0.7 }), seg(s, v(Rx + dx, base + 6 + dy), v(Rx, base + 6), { width: s.w * 0.7 }),
    ...hide(s, [seg(s, v(L + dx, base + 1 + dy), v(Rx + dx, base + 1 + dy), { width: s.w * 0.6 })], (p) => inFront(p, -1) || insidePoly(leanPoly)(p)),
    seg(s, v(L, base + 1), v(L + dx, base + 1 + dy), { width: s.w * 0.6 }),
    // brackets
    ...[-42, 42].flatMap((bx) => [
      ...segs(s, [v(bx, base + 6), v(bx, base + 22), v(bx + 3, base + 22), v(bx + 3, base + 6)], { width: s.w * 0.8 }),
      stroke(s, [v(bx + 3, base + 19), v(bx + 9, base + 12), v(bx + 16, base + 6)], { width: s.w * 0.7 }),
    ]),
  );
  const bookFigs = bs.map((b, i) => fig(
    ...segs(s, [v(b.x, base), v(b.x, b.top), v(b.x + b.w, b.top), v(b.x + b.w, base)]),
    ...hide(s, segs(s, [v(b.x, b.top), v(b.x + dx, b.top + dy), v(b.x + b.w + dx, b.top + dy), v(b.x + b.w, b.top)], { width: s.w * 0.7 }), (p) => inFront(p, i)),
    // pages seen on top
    ...hide(s, [seg(s, v(b.x + 1, b.top - 0.9), v(b.x + b.w + 1.2, b.top - 0.9), { width: s.w * 0.3, alpha: 0.6 })], (p) => inFront(p, i)),
  ));
  // the last upright's right side shows, below where the leaning book touches it
  bookFigs.push(fig(
    ...segs(s, [leanPoly[0], leanPoly[1], leanPoly[2], leanPoly[3]], {}, true),
    ...segs(s, [leanPoly[1], add(leanPoly[1], v(dx, dy)), add(leanPoly[2], v(dx, dy)), leanPoly[2]], { width: s.w * 0.7 }),
  ));
  const books = new Group(bookFigs).withLag(0.5);
  const bandSt: Stroke[] = [];
  bs.forEach((b, i) => {
    const kind = i % 3;
    for (const y of [b.top + 4, base - 5]) {
      bandSt.push(seg(s, v(b.x + 0.4, y), v(b.x + b.w - 0.4, y), { width: s.w * 0.45 }));
      if (kind !== 1) bandSt.push(seg(s, v(b.x + 0.4, y + 1.3), v(b.x + b.w - 0.4, y + 1.3), { width: s.w * 0.35 }));
    }
    if (kind === 0 && b.w > 7) bandSt.push(...segs(s, [v(b.x + 1.5, b.top + 9), v(b.x + b.w - 1.5, b.top + 9), v(b.x + b.w - 1.5, b.top + 17), v(b.x + 1.5, b.top + 17)], { width: s.w * 0.4 }, true));
    else bandSt.push(...scrawl(s, line(v(b.x + b.w / 2, b.top + 9), v(b.x + b.w / 2, b.top + 9 + (base - b.top) * 0.4)), { word: [3, 7], amp: 0.5, width: s.w * 0.4 }));
  });
  for (const y of [8, lh - 6]) bandSt.push(seg(s, lean(0.4, y), lean(lw - 0.4, y), { width: s.w * 0.45 }));
  const bands = fig(...bandSt);
  const shade = fig(
    ...bs.map((b) => shadeIn(s, insideRect(b.x + 0.5, b.top + 0.6, b.w - 1, base - b.top - 1), [b.x, b.top, b.w, base - b.top], {
      tone: (p) => Math.min(1, b.tone * 0.45 + ((p.x - b.x) / b.w) ** 2 * 0.65 - 0.08), spacing: 1.4, angle: Math.PI / 2 + 0.2, cross: b.tone > 0.8,
    })),
    shadeIn(s, insidePoly(leanPoly), [xb - 30, base - lh, 40, lh], { tone: 0.55, spacing: 1.3 }),
    shadeIn(s, insideRect(L + 0.5, base + 1.5, Rx - L - 1, 4), [L, base + 1, Rx - L, 5], { tone: (p) => 0.2 + (p.x - L) / (Rx - L) * 0.5, spacing: 1.5, angle: Math.PI / 2 - 0.3 }),
    shadeIn(s, (p) => p.x > L + 2 && p.x < Rx && p.y > base + 6.3 && p.y < base + 9 && !(Math.abs(p.x + 42 - 1.5) < 2 || Math.abs(p.x - 42 - 1.5) < 2), [L, base + 6, Rx - L, 4], { tone: 0.8, spacing: 1, angle: 0 }),
  );
  const g = place(c, { shelf, books, bands, shade });
  return Object.assign(g, { spineAt: (i: number) => (bs[i] ? s.P(bs[i].x + bs[i].w / 2, (bs[i].top + base) / 2) : s.P(xb, base - lh / 2)) });
});

// ---------------------------------------------------------------- lookup & print

/**
 * An embedding lookup table on an index card: a column of token IDs, each
 * row a vector of shaded cells. A token ID comes in from the left, its row
 * is ringed, and the row's vector is copied out below.
 * Options: `ids` (row IDs), `dim` (cells per row, default 6), `pick` (row index, default the ID 3797).
 * Parts: card, ids, table (grid), heading, pointer, row (accent), out (the looked-up vector).
 * Handles: `rowAt(i)` (px, centre of row i), `tones` (the table values), `table`.
 */
export const lookupCard = define({
  key: "lookup-card", category: "language", tr: "gömme arama tablosu", en: "embedding lookup card",
  use: "embedding lookup: a token's ID picks its row, a vector of numbers, out of the table",
  parts: ["card", "heading", "ids", "table", "pointer", "row", "out"],
}, (c: Vec, o: ObjOpts & { ids?: (number | string)[]; dim?: number; pick?: number } = {}) => {
  const s = scale(o, 240);
  const ids = o.ids ?? [262, 319, 464, 2603, 3332, 3797, 9246];
  const dim = o.dim ?? 6;
  const pick = o.pick ?? Math.max(0, ids.findIndex((x) => String(x) === "3797"));
  const n = ids.length;
  const rh = 9, cw = 9;
  const W = 34 + dim * cw + 10, x0 = -W / 2, y0 = -n * rh / 2 - 12;
  const top = y0, bottom = y0 + 14 + n * rh + 6;
  const ry = (i: number) => y0 + 14 + (i + 0.5) * rh;
  const card = fig(
    ...segs(s, [v(x0, top), v(x0 + W, top), v(x0 + W, bottom), v(x0, bottom)], {}, true),
    seg(s, v(x0 + W + 1, top + 1.5), v(x0 + W + 1, bottom + 1), { width: s.w * 0.4 }), seg(s, v(x0 + 1.5, bottom + 1), v(x0 + W + 1, bottom + 1), { width: s.w * 0.4 }),
    seg(s, v(x0 + 3, top + 11), v(x0 + W - 3, top + 11), { width: s.w * 0.55 }),
    ...Array.from({ length: n - 1 }, (_, i) => seg(s, v(x0 + 3, ry(i) + rh / 2), v(x0 + 29, ry(i) + rh / 2), { width: s.w * 0.3, alpha: 0.5 })),
    seg(s, v(x0 + 30, top + 13), v(x0 + 30, bottom - 3), { width: s.w * 0.45, alpha: 0.7 }),
  );
  const heading = fig(...scrawl(s, line(v(x0 + 6, top + 6), v(x0 + W * 0.55, top + 6)), { word: [5, 11], amp: 0.6, width: s.w * 0.5 }));
  const idTexts = new Group(ids.map((d, i) => text(String(d), { font: "mono", size: 6.4 * s.k, align: "right", alpha: 0.9 }).at((x0 + 26) * s.k, ry(i) * s.k)));
  const R = s.R;
  const tones = ids.map(() => Array.from({ length: dim }, () => Math.round(R.range(0.04, 0.85) ** 1.3 * 100) / 100));
  const table = grid(tones, { cell: [cw * s.k, rh * s.k], seed: s.n(), width: s.w * 0.7, color: o.color });
  const tx = x0 + 34 + (dim * cw) / 2, ty = y0 + 14 + (n * rh) / 2;
  table.at(tx * s.k, ty * s.k);
  const q = String(ids[pick]);
  // the token ID arrives as a stamped tag, as on the token strip
  const qw = q.length * 3.9 + 6, qx = x0 - 18 - qw / 2, qy = ry(pick);
  const pointer = new Group([
    fig(
      ...segs(s, [v(qx - qw / 2, qy - 5.5), v(qx + qw / 2, qy - 5.5), v(qx + qw / 2, qy + 5.5), v(qx - qw / 2, qy + 5.5)], { width: s.w * 0.85 }, true),
      ...segs(s, [v(qx - qw / 2 + 1.5, qy - 4), v(qx + qw / 2 - 1.5, qy - 4), v(qx + qw / 2 - 1.5, qy + 4), v(qx - qw / 2 + 1.5, qy + 4)], { width: s.w * 0.35 }, true),
      stroke(s, [v(qx + qw / 2 + 2, qy), v(x0 - 8, qy - 0.5), v(x0 - 2, qy)], { width: s.w * 0.9 }), seg(s, v(x0 - 2, qy), v(x0 - 5.5, qy - 2.2), { width: s.w * 0.8 }), seg(s, v(x0 - 2, qy), v(x0 - 5.5, qy + 2.2), { width: s.w * 0.8 }),
    ),
    text(q, { font: "mono", size: 6.5 * s.k, alpha: 0.95 }).at(qx * s.k, qy * s.k),
  ]);
  const col = o.accent ?? o.color;
  const row = fig(...segs(s, [v(x0 + 2, ry(pick) - rh / 2 - 1), v(x0 + W - 2, ry(pick) - rh / 2 - 1), v(x0 + W - 2, ry(pick) + rh / 2 + 1), v(x0 + 2, ry(pick) + rh / 2 + 1)], { color: col, width: s.w * 0.9 }, true));
  const outV = vector(tones[pick], { row: true, cell: [cw * s.k, rh * s.k], seed: s.n(), width: s.w * 0.8, color: o.color });
  const oy = bottom + 14;
  outV.at(tx * s.k, oy * s.k);
  const ox = x0 + W - 8.5; // just right of the copied vector
  const out = new Group([fig(
    raw(s, bez(v(x0 + W + 3, ry(pick)), v(x0 + W + 14, ry(pick)), v(x0 + W + 10, oy), v(ox + 1, oy), 30), { width: s.w * 0.75 }),
    seg(s, v(ox + 1, oy), v(ox + 4.6, oy - 2.2), { width: s.w * 0.75 }), seg(s, v(ox + 1, oy), v(ox + 4.6, oy + 2.2), { width: s.w * 0.75 }),
  ), outV]);
  const g = place(c, { card, heading, ids: idTexts, table, pointer, row, out });
  return Object.assign(g, { rowAt: (i: number) => s.P(tx, ry(i)), tones, tableGrid: table });
});

/**
 * A newspaper folded in half, lying a little askew: a blackletter masthead,
 * a headline, three columns of type and a hatched photograph, the rounded
 * fold below and the edges of the inner pages along the side.
 * Parts: sheet, masthead, headline, columns, photo, shade.
 */
export const newspaper = define({
  key: "newspaper", category: "language", tr: "gazete", en: "newspaper",
  use: "news, public text, the written record a model reads; headlines and facts",
  parts: ["sheet", "masthead", "headline", "columns", "photo", "shade"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 240);
  const x0 = -42, x1 = 42, y0 = -48, y1 = 40;
  const sheet = fig(
    seg(s, v(x0, y0), v(x1, y0)), seg(s, v(x0, y0), v(x0, y1)), seg(s, v(x1, y0), v(x1, y1)),
    // the fold: a rounded lower edge with the back half showing under it
    stroke(s, [v(x0, y1), v(0, y1 + 0.8), v(x1, y1)]),
    stroke(s, [v(x0 + 0.5, y1), v(x0 + 1.6, y1 + 3), v(-10, y1 + 4.4), v(x1 - 1, y1 + 4), v(x1 + 0.6, y1 + 1.2)], { width: s.w * 0.8 }),
    // inner pages along the right side
    ...[1.2, 2.4].map((d) => stroke(s, [v(x1 + d * 0.6, y0 + d), v(x1 + d * 0.7, (y0 + y1) / 2), v(x1 + d * 0.6, y1 + d * 0.6)], { width: s.w * 0.4, alpha: 0.75 })),
  );
  // masthead: heavy blackletter-like strokes, a dateline rule under it
  const R = s.R;
  const mh: Stroke[] = [];
  let mx = -30;
  while (mx < 30) {
    const strokesIn = R() < 0.3 ? 3 : 2;
    for (let j = 0; j < strokesIn; j++) {
      const xx = mx + j * 1.9;
      mh.push(stroke(s, [v(xx - 0.6, y0 + 6.5), v(xx + 0.2, y0 + 5.6), v(xx + 0.3, y0 + 11.2), v(xx + 1, y0 + 12.2)], { width: s.w * 1.5, wobble: 0.1 }));
    }
    if (R() < 0.35) mh.push(seg(s, v(mx - 0.4, y0 + 5.4), v(mx + 2.4, y0 + 4.2), { width: s.w * 0.6 }));
    mx += strokesIn * 1.9 + (R() < 0.2 ? 3.4 : 1.6);
  }
  const masthead = fig(...mh,
    seg(s, v(x0 + 3, y0 + 16), v(x1 - 3, y0 + 16), { width: s.w * 0.9 }), seg(s, v(x0 + 3, y0 + 17.4), v(x1 - 3, y0 + 17.4), { width: s.w * 0.35 }),
    ...scrawl(s, line(v(x0 + 4, y0 + 19.6), v(-14, y0 + 19.6)), { typed: true, word: [3, 6], width: s.w * 0.3 }),
    ...scrawl(s, line(v(16, y0 + 19.6), v(x1 - 4, y0 + 19.6)), { typed: true, word: [3, 6], width: s.w * 0.3 }),
    seg(s, v(x0 + 3, y0 + 21.6), v(x1 - 3, y0 + 21.6), { width: s.w * 0.4 }),
  );
  const headline = fig(
    ...scrawl(s, line(v(x0 + 4, y0 + 27), v(x1 - 4, y0 + 27)), { word: [6, 13], gap: 2.6, amp: 0.3, width: s.w * 1.7, alpha: 0.95 }),
    ...scrawl(s, line(v(x0 + 4, y0 + 32), v(8, y0 + 32)), { word: [6, 12], gap: 2.6, amp: 0.3, width: s.w * 1.7, alpha: 0.95 }),
  );
  const ct = y0 + 37, cb = y1 - 3;
  const colX: [number, number][] = [[x0 + 4, -15], [-12, 12], [15, x1 - 4]];
  const ph = { x: -12, y: ct, w: x1 - 4 + 12, h: 22 };
  const rows: Stroke[] = [];
  colX.forEach(([a, b], ci) => {
    for (let y = ct + 1; y < cb; y += 3.2) {
      if (ci > 0 && y < ph.y + ph.h + 2.5) continue;
      const end = R() < 0.12 ? a + (b - a) * R.range(0.3, 0.7) : b;
      rows.push(...scrawl(s, line(v(a, y), v(end, y)), { typed: true, pitch: 2.1, word: [3, 7], gap: 1.6, width: s.w * 0.34, alpha: 0.75 }));
    }
  });
  const columns = fig(...rows, seg(s, v(-13.5, ct), v(-13.5, cb), { width: s.w * 0.3, alpha: 0.6 }), seg(s, v(13.5, ph.y + ph.h + 2), v(13.5, cb), { width: s.w * 0.3, alpha: 0.6 }));
  const hill = (x: number) => ph.y + 13 - 5 * Math.sin((x - ph.x) / 9) - (x - ph.x) * 0.08;
  const photo = fig(
    ...segs(s, [v(ph.x, ph.y), v(ph.x + ph.w, ph.y), v(ph.x + ph.w, ph.y + ph.h), v(ph.x, ph.y + ph.h)], { width: s.w * 0.7 }, true),
    raw(s, Array.from({ length: 41 }, (_, i) => { const x = ph.x + (i / 40) * ph.w; return v(x, hill(x)); }), { width: s.w * 0.5 }),
    ring(s, v(ph.x + ph.w - 10, ph.y + 6), 3, { width: s.w * 0.5 }),
    shadeIn(s, (p) => p.x > ph.x + 0.6 && p.x < ph.x + ph.w - 0.6 && p.y < ph.y + ph.h - 0.6 && p.y > hill(p.x) + 0.6, [ph.x, ph.y, ph.w, ph.h], { tone: 0.85, spacing: 1, cross: true }),
    shadeIn(s, (p) => p.x > ph.x + 0.6 && p.x < ph.x + ph.w - 0.6 && p.y > ph.y + 0.6 && p.y < hill(p.x) - 0.6 && Math.hypot(p.x - (ph.x + ph.w - 10), p.y - (ph.y + 6)) > 3.8, [ph.x, ph.y, ph.w, ph.h], { tone: 0.3, spacing: 1.2, angle: 0 }),
  );
  const shade = fig(
    shadeIn(s, (p) => p.x > x0 + 1 && p.x < x1 && p.y > y1 + 1 && p.y < y1 + 4 - Math.abs(p.x) * 0.01, [x0, y1, x1 - x0, 5], { tone: (p) => 0.4 + (p.x - x0) / (x1 - x0) * 0.5, spacing: 1, angle: Math.PI / 2 - 0.2 }),
    shadeIn(s, insidePoly([v(x1 + 1.8, y0 + 3), v(x1 + 4, y0 + 5), v(x1 + 4, y1 + 6.5), v(x0 + 3, y1 + 6.5), v(x0 + 2, y1 + 4.6), v(x1 + 1.5, y1 + 4)]), [x0, y0, x1 - x0 + 5, y1 - y0 + 7], { tone: 0.85, spacing: 1 }),
  );
  const g = place(c, { sheet, masthead, headline, columns, photo, shade });
  g.rotated(0.04);
  return g;
});

