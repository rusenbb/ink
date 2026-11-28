// Objects: machine. Computers, hardware, compute, sensors. See README.md in this folder.
//
// Most of these are boxes and cylinders seen in three-quarter view. The local
// helpers below project design-space 3D points (x right, y down, z away from
// the viewer) with a simple axonometric map, draw the visible edges of boxes,
// and cut away the hidden part of a path, so each object keeps real
// construction and no line runs through a face that should hide it.
import { arc } from "../primitives.ts";
import { waves } from "../components.ts";
import {
  type Kit, type ObjOpts, type Stroke, type Vec, and, blot, closedStroke, define, ellipse, ellipsePts, fig, groundShadow,
  insideEllipse, insidePoly, insideRect, lit, not, palette, place, ring, scale, seg, segs, shadeIn, stroke, v,
} from "./kit.ts";
import { inPoly, spline } from "../geom.ts";

// ---------------------------------------------------------------- local 3D helpers

type P3 = [number, number, number];
type Proj = (x: number, y: number, z: number) => Vec;

/** Axonometric projection: x runs along `ex`, depth z along `ez`, height y straight down. */
const axo = (ex: Vec, ez: Vec, o: Vec = v(0, 0)): Proj => (x, y, z) => v(o.x + x * ex.x + z * ez.x, o.y + x * ex.y + y + z * ez.y);

/** Bounding box [x, y, w, h] of design points, padded. */
const bboxOf = (pts: Vec[], pad = 1): [number, number, number, number] => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  return [x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad];
};

/** Shrink a polygon towards its centroid by `d` design units (keeps hatching off the outline). */
const inset = (poly: Vec[], d: number): Vec[] => {
  const c = poly.reduce((a, p) => v(a.x + p.x / poly.length, a.y + p.y / poly.length), v(0, 0));
  return poly.map((p) => { const dx = p.x - c.x, dy = p.y - c.y, l = Math.hypot(dx, dy) || 1; return v(p.x - (dx / l) * d, p.y - (dy / l) * d); });
};

/** Hatch a polygon (inset a little), with the polygon's own bbox. */
const shadePoly = (s: Kit, poly: Vec[], o: Parameters<typeof shadeIn>[3] = {}, d = 0.8) => {
  const q = inset(poly, d);
  return shadeIn(s, insidePoly(q), bboxOf(q), o);
};

/** Cut the parts of a path that fall inside any of `hide` (design-space tests); returns the visible runs. */
const visibleRuns = (pts: Vec[], hide: ((p: Vec) => boolean)[], step = 0.6): Vec[][] => {
  const dense: Vec[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
    for (let j = 0; j < n; j++) dense.push(v(a.x + ((b.x - a.x) * j) / n, a.y + ((b.y - a.y) * j) / n));
  }
  dense.push(pts[pts.length - 1]);
  const out: Vec[][] = [];
  let run: Vec[] = [];
  for (const p of dense) {
    if (hide.some((h) => h(p))) { if (run.length > 2) out.push(run); run = []; } else run.push(p);
  }
  if (run.length > 2) out.push(run);
  return out;
};

/** Pen strokes along the visible runs of a polyline (ruled, so no spline overshoot). */
const visStrokes = (s: Kit, pts: Vec[], hide: ((p: Vec) => boolean)[], o: Parameters<typeof stroke>[2] = {}): Stroke[] =>
  visibleRuns(pts, hide).filter((r) => r.length * 0.6 > 1).map((r) => stroke(s, thin(r), o));
const thin = (r: Vec[]) => r.filter((_, i) => i % 3 === 0 || i === r.length - 1);

type Box = { front: Vec[]; top: Vec[]; side: Vec[]; edges: Stroke[]; c: (x: number, y: number, z: number) => Vec };

/**
 * A box from (x0, y0, z0) of size w x h x d: front face z = z0, top y = y0,
 * right side x = x0 + w (the three faces this projection shows), with its nine
 * visible edges as ruled strokes.
 */
function box3(s: Kit, pr: Proj, x0: number, y0: number, z0: number, w: number, h: number, d: number, o: Parameters<typeof seg>[3] = {}): Box {
  const x1 = x0 + w, y1 = y0 + h, z1 = z0 + d;
  const A = pr(x0, y0, z0), B = pr(x1, y0, z0), C = pr(x1, y1, z0), D = pr(x0, y1, z0);
  const E = pr(x0, y0, z1), F = pr(x1, y0, z1), G = pr(x1, y1, z1);
  const edges = [
    ...segs(s, [A, B, C, D], o, true),
    ...segs(s, [A, E, F, B], o),
    ...segs(s, [F, G, C], o),
  ];
  return { front: [A, B, C, D], top: [A, B, F, E], side: [B, F, G, C], edges, c: (x, y, z) => pr(x0 + x * w, y0 + y * h, z0 + z * d) };
}

/** Points of a circle lying in a plane spanned by two 3D directions, projected. */
const circle3 = (pr: Proj, c: P3, u: P3, w: P3, r: number, a0 = 0, a1 = Math.PI * 2, n = 40): Vec[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n, cs = Math.cos(a) * r, sn = Math.sin(a) * r;
    return pr(c[0] + u[0] * cs + w[0] * sn, c[1] + u[1] * cs + w[1] * sn, c[2] + u[2] * cs + w[2] * sn);
  });

const lerp = (a: Vec, b: Vec, t: number) => v(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
/** Bilinear point in a quad [p00, p10, p11, p01] (u along the first edge, t along the side). */
const inQuad = (q: Vec[], u: number, t: number) => lerp(lerp(q[0], q[1], u), lerp(q[3], q[2], u), t);
const sub4 = (q: Vec[], u0: number, u1: number, t0: number, t1: number) => [inQuad(q, u0, t0), inQuad(q, u1, t0), inQuad(q, u1, t1), inQuad(q, u0, t1)];
const toScene = (c: Vec, s: Kit) => (p: Vec) => v(c.x + p.x * s.k, c.y + p.y * s.k);

// ---------------------------------------------------------------- objects

/**
 * A microchip (a CPU in a square flat package), three-quarter view from above:
 * the package slab, gull-wing pins on its four sides (those on the far sides
 * hidden by the body), a heat-spreader lid with its die outline, a pin-1 dot
 * and faint laser markings. `pins` = pins per side (default 12).
 * Parts: package, pins, lid, markings, shade, mark (the pin-1 dot; accent).
 */
export const chip = define({
  key: "chip", category: "machine", tr: "mikroçip", en: "microchip",
  use: "a computer, compute, a CPU, 'the machine' thinking; hardware in general",
  parts: ["package", "pins", "lid", "markings", "shade", "mark"],
}, (c: Vec, o: ObjOpts & { pins?: number } = {}) => {
  const s = scale(o, 200);
  const pr = axo(v(0.8, 0.34), v(0.62, -0.44), v(0, 6));
  const H = 50, T = 8.5, n = o.pins ?? 12;
  const b = box3(s, pr, -H, -T, -H, 2 * H, T, 2 * H);
  const package_ = fig(...b.edges);
  const ym = -T / 2, yb = 3.2, pw = (2 * H) / (n * 1.9);
  const pinsS: Stroke[] = [];
  const hideBody = [insidePoly(b.top), insidePoly(b.front), insidePoly(b.side)];
  // pin path along an outward direction from a side, at offset t along that side
  const pin = (at: (t: number) => P3, out: P3, t: number, hide: boolean) => {
    const path = (dt: number) => {
      const q = at(t + dt);
      const P = (k: number, y: number) => pr(q[0] + out[0] * k, y, q[2] + out[2] * k);
      return [P(0, ym), P(3, ym), P(5, yb), P(hide ? 11 : 9, yb)];
    };
    for (const dt of [-pw / 2, pw / 2]) {
      const pts = path(dt);
      if (hide) pinsS.push(...visStrokes(s, pts, hideBody, { width: s.w * 0.5 }));
      else pinsS.push(...segs(s, pts, { width: s.w * 0.5 }));
    }
    const e0 = path(-pw / 2)[3], e1 = path(pw / 2)[3];
    pinsS.push(...(hide ? visStrokes(s, [e0, e1], hideBody, { width: s.w * 0.5 }) : [seg(s, e0, e1, { width: s.w * 0.5 })]));
  };
  for (let i = 0; i < n; i++) {
    const t = -H + ((i + 0.5) / n) * 2 * H;
    pin((u) => [u, 0, -H], [0, 0, -1], t, false); // front
    pin((u) => [H, 0, u], [1, 0, 0], t, false); // right
    pin((u) => [-H, 0, u], [-1, 0, 0], t, true); // left, partly behind
  }
  const pins = fig(pinsS);
  // lid (heat spreader) a raised square on top, with its own thickness
  const L = 33, lt = 2.2;
  const lb = box3(s, pr, -L, -T - lt, -L, 2 * L, lt, 2 * L, { width: s.w * 0.75 });
  const dieQ = [pr(-12, -T - lt, -12), pr(12, -T - lt, -12), pr(12, -T - lt, 12), pr(-12, -T - lt, 12)];
  const lid = fig(...lb.edges, ...segs(s, dieQ, { width: s.w * 0.4, alpha: 0.6 }, true));
  const yTop = -T - lt;
  const marks: Stroke[] = [];
  const R = s.R;
  for (let r = 0; r < 4; r++) {
    const z = 27 - r * 4.5;
    let x = -26;
    const end = r === 0 ? 18 : 6 + R.range(-8, 12);
    while (x < end) { const l = R.range(3, 9); marks.push(seg(s, pr(x, yTop, -z), pr(Math.min(end, x + l), yTop, -z), { width: s.w * 0.38, alpha: 0.65 })); x += l + R.range(1.5, 3); }
  }
  const markings = fig(marks);
  // the lid's cast shadow falls to the lower right on the package top
  const cast = [pr(L, yTop + lt, -L), pr(L + 5, -T, -L + 3), pr(L + 5, -T, L - 2), pr(L, -T, L)];
  const castQ = [pr(-L + 2, -T, -L), pr(L, -T, -L), pr(L + 5, -T, -L + 4), pr(-L + 6, -T, -L - 2.4)];
  const along = (a: Vec, b: Vec) => Math.atan2(b.y - a.y, b.x - a.x);
  const shade = fig(
    shadePoly(s, b.side, { tone: 1, spacing: 1, angle: along(b.side[0], b.side[1]), curl: 0, width: s.w * 0.6, cross: true }, 0.5),
    shadePoly(s, b.front, { tone: (p) => 0.35 + 0.45 * ((p.x + 60) / 120), spacing: 1.2, angle: along(b.front[0], b.front[1]), curl: 0, width: s.w * 0.55 }, 0.5),
    shadePoly(s, lb.side, { tone: 1, spacing: 0.8, angle: along(lb.side[0], lb.side[1]), curl: 0 }, 0.15),
    shadePoly(s, cast, { tone: 0.7, spacing: 1.3, curl: 0 }, 0.4),
    shadePoly(s, castQ, { tone: 0.5, spacing: 1.3, curl: 0 }, 0.4),
  );
  const mark = fig(ring(s, pr(-27, yTop, -27), 1.9, { width: s.w * 0.55, color: o.accent ?? s.o.color }), ...blot(s, pr(-27, yTop, -27), 0.9, { color: o.accent ?? s.o.color }));
  return place(c, { package: package_, pins, lid, markings, shade, mark });
});

/**
 * A graphics card (GPU), three-quarter view: a long shroud with two fans
 * (blades, hubs, rims), heatsink fins showing along the top, the circuit board
 * below with the gold PCIe edge connector, and the metal bracket with vent
 * slots at the end. `fans` = 1..3 (default 2).
 * Parts: shroud, fins, fans, board, connector, bracket, shade.
 */
export const gpu = define({
  key: "gpu", category: "machine", tr: "ekran kartı (GPU)", en: "graphics card (GPU)",
  use: "GPUs, training compute, parallel arithmetic, 'scale is all you need'",
  parts: ["shroud", "fins", "fans", "board", "connector", "bracket", "shade"],
}, (c: Vec, o: ObjOpts & { fans?: number } = {}) => {
  const s = scale(o, 140);
  const pr = axo(v(0.94, 0.16), v(0.5, -0.32), v(-8, 2));
  const Lh = 70, H = 26, D = 22;
  const b = box3(s, pr, -Lh, -H, 0, 2 * Lh, 2 * H, D);
  const nf = Math.max(1, Math.min(3, o.fans ?? 2));
  const fr = Math.min(22, (2 * Lh) / nf / 2 - 3);
  // the shroud: box plus a bevel line round the front
  const bev = sub4(b.front, 0.02, 0.98, 0.07, 0.93);
  const shroud = fig(...b.edges, ...segs(s, bev, { width: s.w * 0.4, alpha: 0.7 }, true));
  // fins on top: thin plates across the depth
  const finsS: Stroke[] = [];
  for (let i = 1; i < 46; i++) { const x = -Lh + (i / 46) * 2 * Lh; finsS.push(seg(s, pr(x, -H, 1.5), pr(x, -H, D - 1.5), { width: s.w * 0.35, alpha: 0.8 })); }
  const fins = fig(finsS);
  const fansS: Stroke[] = [];
  const fanHatch: ReturnType<typeof shadeIn>[] = [];
  const rims: Vec[][] = [];
  for (let i = 0; i < nf; i++) {
    const cx = -Lh + ((i + 0.5) / nf) * 2 * Lh;
    const C: P3 = [cx, 0, 0];
    const rim = circle3(pr, C, [1, 0, 0], [0, 1, 0], fr + 1.6, 0, Math.PI * 2, 60);
    rims.push(rim);
    const inner = circle3(pr, C, [1, 0, 0], [0, 1, 0], fr, 0, Math.PI * 2, 60);
    const hub = circle3(pr, C, [1, 0, 0], [0, 1, 0], fr * 0.3, 0, Math.PI * 2, 30);
    fansS.push(closedStroke(s, rim.slice(0, -1), { width: s.w * 0.8 }), closedStroke(s, inner.slice(0, -1), { width: s.w * 0.5 }), closedStroke(s, hub.slice(0, -1), { width: s.w * 0.7 }));
    fansS.push(closedStroke(s, circle3(pr, C, [1, 0, 0], [0, 1, 0], fr * 0.12, 0, Math.PI * 2, 16).slice(0, -1), { width: s.w * 0.5 }));
    const nb = 11;
    for (let k = 0; k < nb; k++) {
      const a = (k / nb) * Math.PI * 2;
      const P = (r: number, da: number) => pr(cx + Math.cos(a + da) * r, Math.sin(a + da) * r, 0);
      fansS.push(stroke(s, [P(fr * 0.31, 0), P(fr * 0.6, 0.28), P(fr * 0.97, 0.62)], { width: s.w * 0.5 }));
      fansS.push(stroke(s, [P(fr * 0.31, 0.32), P(fr * 0.6, 0.55), P(fr * 0.97, 0.85)], { width: s.w * 0.3, alpha: 0.6 }));
    }
    fanHatch.push(shadeIn(s, and(insidePoly(inner), not(insidePoly(hub))), bboxOf(inner), { tone: (p) => 0.35 + 0.5 * ((p.x - pr(cx, 0, 0).x) / fr + (p.y - pr(cx, 0, 0).y) / fr) * 0.5, spacing: 1.5 }));
  }
  const fans = fig(fansS);
  // the board: a strip below the shroud at the back, with the gold fingers
  const zb = D - 3, yb0 = H, yb1 = H + 9;
  const boardTop = [pr(-Lh + 2, yb0, zb), pr(Lh - 2, yb0, zb)];
  const hideShroud = [insidePoly(b.front), insidePoly(b.side), insidePoly(b.top)];
  const board = fig(
    ...visStrokes(s, [pr(-Lh + 2, yb0, zb), pr(-Lh + 2, yb1, zb), pr(-18, yb1, zb)], hideShroud, { width: s.w * 0.7 }),
    ...visStrokes(s, [pr(Lh - 2, yb0, zb), pr(Lh - 2, yb1 - 3, zb)], hideShroud, { width: s.w * 0.7 }),
    ...visStrokes(s, [pr(Lh - 2, yb0 + 1, zb), pr(Lh - 2, yb0 + 1, zb + 1.8), pr(Lh - 2, yb1 - 3, zb + 1.8), pr(Lh - 2, yb1 - 3, zb)], hideShroud, { width: s.w * 0.5 }),
  );
  void boardTop;
  // PCIe connector: fingers on a tongue below the board edge, with a key notch
  const cx0 = -18, cx1 = 56, notch = 2, yc = yb1 + 6;
  const conS: Stroke[] = [
    ...segs(s, [pr(cx0, yb1, zb), pr(cx0, yc, zb), pr(notch - 1.4, yc, zb), pr(notch - 1.4, yb1 + 2, zb), pr(notch + 1.4, yb1 + 2, zb), pr(notch + 1.4, yc, zb), pr(cx1, yc, zb), pr(cx1, yb1, zb)], { width: s.w * 0.7 }),
    seg(s, pr(cx1, yb1, zb), pr(Lh - 2, yb1 - 3, zb), { width: s.w * 0.7 }),
  ];
  for (let x = cx0 + 1.6; x < cx1 - 1; x += 1.9) { if (Math.abs(x - notch) < 2.4) continue; conS.push(seg(s, pr(x, yb1 + 1, zb), pr(x, yc - 0.9, zb), { width: s.w * 0.3, alpha: 0.85 })); }
  const connector = fig(conS);
  // bracket: a plate at the right end, taller than the card, with vent slots
  const xb = Lh + 2.5, by0 = -H - 8, by1 = H + 12, bz0 = -2, bz1 = D + 2;
  const bq = [pr(xb, by0, bz0), pr(xb, by0, bz1), pr(xb, by1, bz1), pr(xb, by1, bz0)];
  const brS: Stroke[] = [...segs(s, bq, { width: s.w * 0.85 }, true)];
  // the tab folded over at the top
  brS.push(...segs(s, [pr(xb, by0, bz0), pr(xb + 7, by0, bz0), pr(xb + 7, by0, bz1), pr(xb, by0, bz1)], { width: s.w * 0.7 }));
  brS.push(...segs(s, [pr(xb + 7, by0, bz0), pr(xb + 7, by0 + 1.6, bz0), pr(xb + 7, by0 + 1.6, bz1), pr(xb + 7, by0, bz1)], { width: s.w * 0.5 }));
  // vent slots
  for (let i = 0; i < 9; i++) {
    const y = by0 + 8 + i * 5.2;
    brS.push(closedStroke(s, [pr(xb, y, bz0 + 4), pr(xb, y, bz1 - 4), pr(xb, y + 2.2, bz1 - 4), pr(xb, y + 2.2, bz0 + 4)], { width: s.w * 0.4, wobble: 0.1 }));
  }
  // a display port
  brS.push(...segs(s, [pr(xb, by1 - 8, bz0 + 5), pr(xb, by1 - 8, bz1 - 5), pr(xb, by1 - 4, bz1 - 5), pr(xb, by1 - 4, bz0 + 5)], { width: s.w * 0.5 }, true));
  const bracket = fig(brS);
  const shade = fig(
    ...fanHatch,
    shadeIn(s, and(insidePoly(inset(b.front, 1)), ...rims.map((r) => not(insidePoly(inset(r, -1.5))))), bboxOf(b.front), { tone: (p) => Math.max(0, -0.2 + 0.7 * ((p.x + 20) / 100 + p.y / 30)), spacing: 1.6, curl: 0.02 }),
    shadePoly(s, bq, { tone: 0.55, spacing: 1.2, angle: Math.PI / 2 }, 1),
    shadeIn(s, (p) => !hideShroud.some((h) => h(p)) && inPoly(p, [pr(-Lh + 2, yb0, zb), pr(Lh - 2, yb0, zb), pr(Lh - 2, yb1, zb), pr(-Lh + 2, yb1, zb)]), bboxOf([pr(-Lh, yb0, zb), pr(Lh, yb1, zb)]), { tone: 0.8, spacing: 1.2 }),
  );
  return place(c, { shroud, fins, fans, board, connector, bracket, shade });
});

/**
 * A server rack: a tall cabinet in three-quarter view, filled with `units`
 * stacked servers (1U and 2U, by seed): vent slots, drive bays, front ears,
 * status LEDs; a perforated door frame, a shaded side, feet.
 * Handles: `slot(i)` = scene point at the centre of unit i (0 = top).
 * Parts: cabinet, units, vents, shade, leds (accent: one LED per unit).
 */
export const serverRack = define({
  key: "server-rack", category: "machine", tr: "sunucu dolabı", en: "server rack",
  use: "servers, the cloud, a datacenter, where a model actually runs",
  parts: ["cabinet", "units", "vents", "shade", "leds"],
}, (c: Vec, o: ObjOpts & { units?: number } = {}) => {
  const s = scale(o, 280);
  const pr = axo(v(1, 0.1), v(0.42, -0.22), v(-9, 4));
  const W = 42, Hh = 46, D = 40;
  const b = box3(s, pr, -W / 2, -Hh, 0, W, 2 * Hh, D);
  const fr = sub4(b.front, 0.07, 0.93, 0.04, 0.95);
  const cabinet = fig(
    ...b.edges,
    ...segs(s, fr, { width: s.w * 0.55 }, true),
    // top lip and feet
    ...segs(s, [pr(-W / 2, -Hh + 2.5, 0), pr(W / 2, -Hh + 2.5, 0)], { width: s.w * 0.4, alpha: 0.7 }),
    ...[-W / 2 + 3, W / 2 - 4].flatMap((x) => segs(s, [pr(x, Hh, 0), pr(x, Hh + 2.5, 0), pr(x + 2.5, Hh + 2.5, 0), pr(x + 2.5, Hh, 0)], { width: s.w * 0.6 })),
    ...segs(s, [pr(W / 2 - 3, Hh, D - 2), pr(W / 2 - 3, Hh + 2.5, D - 2), pr(W / 2 - 3, Hh + 2.5, D - 5)], { width: s.w * 0.5 }),
  );
  // units: a list of heights (1 or 2) filling the frame
  const want = Math.max(3, o.units ?? 10);
  const hs: number[] = [];
  const R = s.R;
  for (let i = 0; i < want; i++) hs.push(R() < 0.25 && i < want - 1 ? 2 : 1);
  const tot = hs.reduce((a, b) => a + b, 0) + 0.6; // a little empty space at the bottom
  const unitsS: Stroke[] = [], ventS: Stroke[] = [], ledS: Stroke[] = [];
  const slots: Vec[] = [];
  let t = 0;
  const g = 0.012;
  for (let i = 0; i < hs.length; i++) {
    const t0 = t / tot, t1 = (t + hs[i]) / tot;
    t += hs[i];
    const q = sub4(fr, 0.03, 0.97, t0 + g, t1 - g);
    unitsS.push(...segs(s, q, { width: s.w * 0.6 }, true));
    // ears with screws
    for (const u of [0.05, 0.95]) blot(s, inQuad(q, u, 0.5), 0.55).forEach((x) => unitsS.push(x));
    const mid = inQuad(q, 0.5, 0.5);
    slots.push(mid);
    if (hs[i] === 2) {
      // drive bays: a row of small vertical sleds
      for (let k = 0; k < 6; k++) {
        const u0 = 0.1 + k * 0.105, u1 = u0 + 0.09;
        unitsS.push(...segs(s, sub4(q, u0, u1, 0.14, 0.86), { width: s.w * 0.4 }, true));
        ventS.push(seg(s, inQuad(q, u0 + 0.045, 0.3), inQuad(q, u0 + 0.045, 0.7), { width: s.w * 0.3, alpha: 0.7 }));
      }
      ledS.push(...blot(s, inQuad(q, 0.83, 0.35), 0.7, { color: i === 1 ? (o.accent ?? s.o.color) : s.o.color }));
      ledS.push(...blot(s, inQuad(q, 0.88, 0.35), 0.7));
    } else {
      // vent slots on the left, a bezel line, LEDs on the right
      const nv = 5 + Math.floor(R() * 4);
      for (let k = 0; k < nv; k++) { const u = 0.1 + k * 0.035; ventS.push(seg(s, inQuad(q, u, 0.22), inQuad(q, u, 0.78), { width: s.w * 0.3, alpha: 0.8 })); }
      if (R() < 0.6) unitsS.push(...segs(s, sub4(q, 0.46, 0.72, 0.3, 0.7), { width: s.w * 0.35, alpha: 0.8 }, true));
      ledS.push(...blot(s, inQuad(q, 0.82, 0.5), 0.65, { color: i === 0 ? (o.accent ?? s.o.color) : s.o.color }));
      ledS.push(...blot(s, inQuad(q, 0.875, 0.5), 0.65));
    }
  }
  const units = fig(unitsS);
  const vents = fig(ventS);
  const shade = fig(
    shadePoly(s, b.side, { tone: (p) => 0.5 + 0.35 * ((p.y + 50) / 100), spacing: 1.5, angle: Math.PI / 2, curl: 0.005 }, 0.6),
    // the frame of the door between edge and units
    shadeIn(s, and(insidePoly(inset(b.front, 0.6)), not(insidePoly(fr)), (p) => p.x > 0 || p.y > 30), bboxOf(b.front), { tone: (p) => 0.3 + 0.6 * ((p.x + 20) / 40), spacing: 1.2 }),
    groundShadow(s, v(14, Hh + 5), 32, 4.5, { tone: (p) => 0.7 - Math.abs(p.x - 14) / 40 }),
  );
  const leds = fig(ledS);
  const toS = toScene(c, s);
  return Object.assign(place(c, { cabinet, units, vents, shade, leds }), { slot: (i: number) => toS(slots[Math.max(0, Math.min(slots.length - 1, i))]) });
});

/**
 * A datacenter aisle in one-point perspective: two rows of racks receding to
 * a vanishing point, unit lines and status LEDs on every rack face, floor
 * tiles and a cable tray overhead. `racks` per side (default 7).
 * Handles: `vanish` = scene point of the vanishing point.
 * Parts: floor, left, right, details, trays, shade, leds (accent: the nearest LEDs).
 */
export const datacenter = define({
  key: "datacenter", category: "machine", tr: "veri merkezi koridoru", en: "datacenter aisle",
  use: "scale of compute, the cloud, rows and rows of machines training a model",
  parts: ["floor", "left", "right", "details", "trays", "shade", "leds"],
}, (c: Vec, o: ObjOpts & { racks?: number } = {}) => {
  const s = scale(o, 240);
  const f = 58, vp = v(0, -12);
  const P = (x: number, y: number, z: number) => v(vp.x + (f * x) / z, vp.y + (f * y) / z);
  const a = 0.8, eye = 1.5, top = eye - 2.1, n = Math.max(2, o.racks ?? 8), rw = 0.62, z0 = 2.3, depth = 0.6;
  const zEnd = z0 + n * rw;
  const R = s.R;
  const sideS: Record<"L" | "R", Stroke[]> = { L: [], R: [] };
  const det: Stroke[] = [], ledS: Stroke[] = [];
  const shades: ReturnType<typeof shadeIn>[] = [];
  for (const sd of [-1, 1] as const) {
    const key = sd < 0 ? "L" : "R";
    const x = sd * a, xb = sd * (a + depth);
    // end panel of the nearest rack, facing us
    const endP = [P(x, top, z0), P(xb, top, z0), P(xb, eye, z0), P(x, eye, z0)];
    sideS[key].push(...segs(s, endP, { width: s.w * 0.9 }, true));
    shades.push(shadePoly(s, endP, { tone: sd < 0 ? 0.35 : 0.75, spacing: 1.6, angle: Math.PI / 2, curl: 0.005 }, 0.7));
    // long top and bottom edges of the row
    sideS[key].push(seg(s, P(x, top, z0), P(x, top, zEnd)), seg(s, P(x, eye, z0), P(x, eye, zEnd)));
    sideS[key].push(seg(s, P(xb, top, z0), P(xb * 0.98, top, zEnd), { width: s.w * 0.5, alpha: 0.7 }));
    // the far end
    sideS[key].push(seg(s, P(x, top, zEnd), P(x, eye, zEnd), { width: s.w * 0.6 }));
    for (let i = 0; i < n; i++) {
      const za = z0 + i * rw, zb = za + rw;
      const near = 1 - i / n;
      if (i > 0) sideS[key].push(seg(s, P(x, top, za), P(x, eye, za), { width: s.w * (0.4 + 0.4 * near) }));
      // door frame, set in a little
      const ins = 0.05;
      const door = [P(x, top + 0.08, za + ins), P(x, top + 0.08, zb - ins), P(x, eye - 0.1, zb - ins), P(x, eye - 0.1, za + ins)];
      det.push(...segs(s, door, { width: s.w * (0.25 + 0.3 * near), alpha: 0.85 }, true));
      // server units: horizontal lines across the door, LEDs at the aisle edge
      const nu = 12;
      for (let k = 1; k < nu; k++) {
        const y = top + 0.08 + (k / nu) * (eye - top - 0.18);
        if (i < 4 || k % 2 === 0) det.push(seg(s, P(x, y, za + ins), P(x, y, zb - ins), { width: s.w * (0.2 + 0.25 * near), alpha: 0.8 }));
        if (i < 5 && R() < 0.55) {
          const yl = y - (eye - top) / nu / 2;
          ledS.push(...blot(s, P(x, yl, zb - ins - 0.07), Math.max(0.25, 0.75 * near), { color: i === 0 && sd > 0 && k === 3 ? (o.accent ?? s.o.color) : s.o.color }));
        }
      }
      // the faces of the right row are lit, the left row in shade
      if (sd < 0) shades.push(shadePoly(s, door, { tone: 0.32 + 0.3 * (1 - near), spacing: 1.4, angle: Math.PI / 2, curl: 0 }, 0.3));
    }
  }
  // floor tiles: lines towards the vanishing point and across
  const flo: Stroke[] = [];
  for (let k = -2; k <= 2; k++) { const x = k * 0.4; if (Math.abs(x) <= a + 0.01) flo.push(seg(s, P(x, eye, 1.25), P(x, eye, zEnd), { width: s.w * 0.4, alpha: 0.7 })); }
  for (let z = z0 - 0.5; z < zEnd; z += 0.6) flo.push(seg(s, P(-a, eye, z), P(a, eye, z), { width: s.w * 0.4, alpha: 0.7 }));
  flo.push(seg(s, P(-a, eye, z0 - 0.5), P(-a, eye, z0)), seg(s, P(a, eye, z0 - 0.5), P(a, eye, z0)));
  // the far wall
  flo.push(...segs(s, [P(-a, top - 0.4, zEnd), P(a, top - 0.4, zEnd)], { width: s.w * 0.5 }));
  const floor = fig(flo);
  // cable trays: a ladder overhead on each side
  const tr: Stroke[] = [];
  for (const sd of [-1, 1]) {
    const x0 = sd * (a - 0.1), x1 = sd * (a + 0.35), y = top - 0.3;
    tr.push(seg(s, P(x0, y, z0 - 0.3), P(x0, y, zEnd), { width: s.w * 0.6 }), seg(s, P(x1, y, z0 - 0.3), P(x1, y, zEnd), { width: s.w * 0.6 }));
    for (let z = z0 - 0.3; z < zEnd; z += 0.4) tr.push(seg(s, P(x0, y, z), P(x1, y, z), { width: s.w * 0.35, alpha: 0.8 }));
    // hangers
    for (let z = z0; z < zEnd; z += 1.4) tr.push(seg(s, P(x0, y, z), P(x0, top - 0.75, z), { width: s.w * 0.35, alpha: 0.7 }));
  }
  const trays = fig(tr);
  const shade = fig(...shades, shadeIn(s, insidePoly([P(-a, eye, z0 + 2), P(a, eye, z0 + 2), P(a * 0.999, eye, zEnd), P(-a, eye, zEnd)]), bboxOf([P(-a, eye, z0 + 2), P(a, eye, zEnd)]), { tone: 0.35, spacing: 1.2, angle: 0, curl: 0 }));
  const toS = toScene(c, s);
  return Object.assign(place(c, { floor, left: fig(sideS.L), right: fig(sideS.R), details: fig(det), trays, shade, leds: fig(ledS) }), { vanish: toS(vp) });
});

/**
 * A computer keyboard in three-quarter view: a low case and rows of keycaps,
 * each a small tapered box (top face, front and side skirts), with the wide
 * keys (tab, caps, shift, enter, space) in their places.
 * Handles: `key(row, i)` = scene point on the top of a key.
 * Parts: case, keys, shade, accent (one key, e.g. Enter; ink unless `accent`).
 */
export const keyboard = define({
  key: "keyboard", category: "machine", tr: "klavye", en: "keyboard",
  use: "typing, input to a machine, text prompts, the human at the terminal",
  parts: ["case", "keys", "shade", "accent"],
}, (c: Vec, o: ObjOpts & { accentKey?: [number, number] } = {}) => {
  const s = scale(o, 130);
  const u = 10.5;
  const pr = axo(v(0.97, 0.1), v(0.5, -0.62), v(-86, 18));
  const rows = [
    [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2],
    [1.5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.5],
    [1.75, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.25],
    [2.25, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.75],
    [1.25, 1.25, 1.25, 6.25, 1.25, 1.25, 1.25, 1.25],
  ];
  const W = 15 * u, Dp = 5 * u, m = 4, ch = 5;
  // case: a low slab with a bevelled top
  const b = box3(s, pr, -m, 0, -m, W + 2 * m, ch, Dp + 2 * m);
  const case_ = fig(...b.edges);
  const keysS: Stroke[] = [], acc: Stroke[] = [];
  const shadeK: ReturnType<typeof shadeIn>[] = [];
  const tops: Vec[][] = [];
  const ak = o.accentKey ?? [2, 12];
  const kh = 3.4, g = 0.9, ti = 1.3;
  type K = { r: number; i: number; top: Vec[]; bl: Vec; br: Vec; bb: Vec; sil: Vec[] };
  const ks: K[][] = rows.map((row, r) => {
    let x = 0;
    const z1 = Dp - r * u, z0 = z1 - u; // row 0 is the far row
    return row.map((wk, i) => {
      const x0 = x + g / 2, x1 = x + wk * u - g / 2, za = z0 + g / 2, zb = z1 - g / 2;
      x += wk * u;
      const top = [pr(x0 + ti, -kh, za + ti * 1.2), pr(x1 - ti, -kh, za + ti * 1.2), pr(x1 - ti, -kh, zb - ti * 0.5), pr(x0 + ti, -kh, zb - ti * 0.5)];
      const bl = pr(x0, 0, za), br = pr(x1, 0, za), bb = pr(x1, 0, zb);
      return { r, i, top, bl, br, bb, sil: [bl, br, bb, top[2], top[3], top[0]] };
    });
  });
  for (const row of ks) for (const k of row) {
    // the next row towards us hides the foot of this row's keys
    const hide = (ks[k.r + 1] ?? []).map((n) => insidePoly(n.sil));
    const out = k.r === ak[0] && k.i === ak[1] ? acc : keysS;
    out.push(...visStrokes(s, [...k.top, k.top[0]], hide, { width: s.w * 0.55, wobble: 0.15 }));
    out.push(...visStrokes(s, [k.top[0], k.bl, k.br, k.top[1]], hide, { width: s.w * 0.5 }));
    out.push(...visStrokes(s, [k.br, k.bb, k.top[2]], hide, { width: s.w * 0.45 }));
    shadeK.push(shadeIn(s, and(insidePoly(inset([k.br, k.bb, k.top[2], k.top[1]], 0.25)), ...hide.map(not)), bboxOf([k.br, k.bb, k.top[2], k.top[1]]), { tone: 0.85, spacing: 0.85, angle: Math.PI / 2, curl: 0 }));
    tops[k.r] ??= [];
    tops[k.r].push(inQuad(k.top, 0.5, 0.5));
  }
  const shade = fig(
    ...shadeK,
    shadePoly(s, b.side, { tone: 0.9, spacing: 1.1, angle: Math.atan2(b.side[1].y - b.side[0].y, b.side[1].x - b.side[0].x), curl: 0 }, 0.3),
    shadePoly(s, b.front, { tone: (p) => 0.2 + 0.5 * ((p.x + 80) / 170), spacing: 1.3, angle: Math.atan2(b.front[1].y - b.front[0].y, b.front[1].x - b.front[0].x), curl: 0 }, 0.3),
  );
  const toS = toScene(c, s);
  return Object.assign(place(c, { case: case_, keys: fig(keysS), shade, accent: fig(acc) }), {
    key: (row: number, i: number) => toS(tops[Math.max(0, Math.min(4, row))][Math.max(0, Math.min(tops[Math.max(0, Math.min(4, row))].length - 1, i))]),
  });
});

/**
 * A laptop, open, in three-quarter view: the base with its keyboard grid and
 * touchpad, the lid tilted back with a bezel and an empty screen (glare
 * hatching in one corner) for a scene to fill.
 * Handles: `corners` = the four scene corners of the screen [tl, tr, br, bl].
 * Parts: deck (the base), lid, keys, screen, shade.
 */
export const laptop = define({
  key: "laptop", category: "machine", tr: "dizüstü bilgisayar", en: "laptop",
  use: "a personal computer, a chat with a model, software, the user's side of the screen",
  parts: ["deck", "lid", "keys", "screen", "shade"],
}, (c: Vec, o: ObjOpts & { open?: number } = {}) => {
  const s = scale(o, 220);
  const pr = axo(v(0.88, 0.2), v(0.52, -0.3), v(-12, 22));
  const X = 52, Dz = 64, th = 3.4;
  const b = box3(s, pr, -X, 0, 0, 2 * X, th, Dz);
  const ang = (o.open ?? 1.82); // radians between lid and base
  const Lh = 64;
  const lidP = (x: number, t: number) => pr(x, -t * Math.sin(ang), Dz - t * Math.cos(ang));
  const lq = [lidP(-X, Lh), lidP(X, Lh), lidP(X, 0), lidP(-X, 0)];
  const lt = 2.2; // lid thickness, shown at its right edge and top
  const off = pr(0, -lt * Math.cos(ang), lt * Math.sin(ang));
  const o0 = pr(0, 0, 0);
  const sh = (p: Vec) => v(p.x + off.x - o0.x, p.y + off.y - o0.y);
  const lid = fig(
    ...segs(s, lq, {}, true),
    ...segs(s, [lq[0], sh(lq[0]), sh(lq[1]), sh(lq[2]), lq[2]], { width: s.w * 0.7 }),
    // hinge barrel
    seg(s, lidP(-X * 0.8, 1.2), lidP(X * 0.8, 1.2), { width: s.w * 0.45, alpha: 0.7 }),
  );
  const sq = [lidP(-X + 5, Lh - 5), lidP(X - 5, Lh - 5), lidP(X - 5, 6), lidP(-X + 5, 6)];
  const screen = fig(...segs(s, sq, { width: s.w * 0.7 }, true), ring(s, lidP(0, Lh - 2.6), 0.8, { width: s.w * 0.4 }));
  // keys: a grid of flat caps in the back half of the base, touchpad in front
  const kS: Stroke[] = [];
  const nx = 14, ny = 5, kx0 = -X + 7, kx1 = X - 7, kz0 = Dz * 0.45, kz1 = Dz - 7;
  for (let r = 0; r < ny; r++) for (let i = 0; i < nx; i++) {
    if (r === 0 && i > 3 && i < 10) continue;
    const u0 = kx0 + ((kx1 - kx0) * i) / nx, u1 = kx0 + ((kx1 - kx0) * (i + 1)) / nx - 1.3;
    const w0 = kz0 + ((kz1 - kz0) * r) / ny, w1 = kz0 + ((kz1 - kz0) * (r + 1)) / ny - 1.3;
    kS.push(closedStroke(s, [pr(u0, 0, w0), pr(u1, 0, w0), pr(u1, 0, w1), pr(u0, 0, w1)], { width: s.w * 0.42, wobble: 0.12 }));
  }
  // the space bar
  kS.push(closedStroke(s, [pr(kx0 + (kx1 - kx0) * 4 / nx, 0, kz0), pr(kx0 + (kx1 - kx0) * 10 / nx - 1.3, 0, kz0), pr(kx0 + (kx1 - kx0) * 10 / nx - 1.3, 0, kz0 + (kz1 - kz0) / ny - 1.3), pr(kx0 + (kx1 - kx0) * 4 / nx, 0, kz0 + (kz1 - kz0) / ny - 1.3)], { width: s.w * 0.42, wobble: 0.12 }));
  const pad = [pr(-17, 0, 6), pr(17, 0, 6), pr(17, 0, 24), pr(-17, 0, 24)];
  kS.push(...segs(s, pad, { width: s.w * 0.5 }, true));
  const deck = fig(...b.edges, seg(s, pr(-X * 0.3, 0, 0.3), pr(X * 0.3, 0, 0.3), { width: s.w * 0.4, alpha: 0.6 }));
  const glare = (p: Vec) => { const q = inQuad(sq, 0, 0); const d = (p.x - q.x) * 0.6 + (p.y - q.y) * 0.8; return d > 18 && d < 30 ? 0 : 1; };
  const shade = fig(
    shadePoly(s, sq, { tone: (p) => 0.42 * glare(p), spacing: 1.5, curl: 0.01 }, 0.8),
    shadePoly(s, b.side, { tone: 0.9, spacing: 0.9, angle: Math.atan2(b.side[1].y - b.side[0].y, b.side[1].x - b.side[0].x), curl: 0 }, 0.2),
    shadePoly(s, b.front, { tone: 0.6, spacing: 1, angle: Math.atan2(b.front[1].y - b.front[0].y, b.front[1].x - b.front[0].x), curl: 0 }, 0.2),
    shadePoly(s, [lq[1], sh(lq[1]), sh(lq[2]), lq[2]], { tone: 0.9, spacing: 1, curl: 0 }, 0.15),
  );
  const toS = toScene(c, s);
  return Object.assign(place(c, { deck, lid, keys: fig(kS), screen, shade }), { corners: sq.map(toS) });
});

/** Rounded rectangle outline points in a plane, projected (u along x, t along y at depth z). */
const roundRect = (pr: Proj, x0: number, y0: number, x1: number, y1: number, z: number, r: number, bow = 0): Vec[] => {
  const pts: Vec[] = [];
  const cs: [number, number, number][] = [[x1 - r, y0 + r, -Math.PI / 2], [x1 - r, y1 - r, 0], [x0 + r, y1 - r, Math.PI / 2], [x0 + r, y0 + r, Math.PI]];
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hx = (x1 - x0) / 2, hy = (y1 - y0) / 2;
  for (const [x, y, a0] of cs) for (let i = 0; i <= 6; i++) {
    const a = a0 + (i / 6) * (Math.PI / 2);
    let px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
    // bow the sides outward a little (a CRT's curved glass)
    px += bow * Math.sign(px - cx) * (1 - ((py - cy) / hy) ** 2) * hx * 0.04;
    py += bow * Math.sign(py - cy) * (1 - ((px - cx) / hx) ** 2) * hy * 0.05;
    pts.push(pr(px, py, z));
  }
  return pts;
};

/**
 * An old CRT monitor in three-quarter view: the bezel with its bowed glass
 * screen (glare hatching), the deep tapering tube housing behind with vent
 * slots, two knobs and a power lamp, on a swivel foot. The screen is left
 * empty for a scene to fill.
 * Handles: `corners` = scene corners of the screen [tl, tr, br, bl].
 * Parts: housing, bezel, screen, foot, knobs, shade, lamp (accent).
 */
export const monitor = define({
  key: "monitor", category: "machine", tr: "tüplü monitör", en: "CRT monitor",
  use: "the computer as people pictured it, a terminal, output of a program, early AI",
  parts: ["housing", "bezel", "screen", "foot", "knobs", "shade", "lamp"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 240);
  const pr = axo(v(0.9, 0.17), v(0.5, -0.3), v(-12, 6));
  const b = box3(s, pr, -38, -44, 0, 76, 62, 8);
  const hideB = [insidePoly(b.front), insidePoly(b.top), insidePoly(b.side)];
  // the tube housing tapers back from the bezel
  const F = (x: number, y: number) => pr(x, y, 8), Bk = (x: number, y: number) => pr(x, y, 56);
  const hx0 = 35, hy0 = -41, hy1 = 15, bx = 20, by0 = -31, by1 = 4;
  const hp = { tl: F(-hx0, hy0), tr: F(hx0, hy0), br: F(hx0, hy1), btl: Bk(-bx, by0), btr: Bk(bx, by0), bbr: Bk(bx, by1) };
  const housing = fig(
    ...visStrokes(s, [hp.tl, hp.btl, hp.btr, hp.tr], hideB),
    ...visStrokes(s, [hp.btr, hp.bbr, hp.br], hideB),
    ...visStrokes(s, [Bk(-bx, by0), Bk(-bx, by0 + 6)], hideB, { width: s.w * 0.5 }),
  );
  const topQ = [hp.tl, hp.tr, hp.btr, hp.btl], sideQ = [hp.tr, hp.btr, hp.bbr, hp.br];
  // vents on the top of the housing
  const vents: Stroke[] = [];
  for (let i = 0; i < 9; i++) {
    const t = 0.45 + i * 0.055;
    const a = inQuad(topQ, 0.3, t), bb = inQuad(topQ, 0.7, t);
    vents.push(...visStrokes(s, [a, bb], hideB, { width: s.w * 0.4 }));
  }
  const scr = roundRect(pr, -31, -37, 26, 7, 0, 6);
  const glass = roundRect(pr, -29, -35, 24, 5, 0, 7.5);
  const bezel = fig(...b.edges);
  const screen = fig(closedStroke(s, scr, { width: s.w * 0.9, wobble: 0.15 }), closedStroke(s, glass, { width: s.w * 0.45, alpha: 0.75, wobble: 0.15 }));
  // knobs and lamp in the bezel's lower right
  const kn: Stroke[] = [];
  for (const x of [30, 34.5]) for (const y of [-12, -4]) if (!(x === 34.5 && y === -4)) {
    kn.push(closedStroke(s, circle3(pr, [x - 1, y, 0], [1, 0, 0], [0, 1, 0], 1.6, 0, Math.PI * 2, 14).slice(0, -1), { width: s.w * 0.55 }));
  }
  for (let i = 0; i < 4; i++) kn.push(seg(s, pr(28, 2 + i * 1.6, 0), pr(35, 2 + i * 1.6, 0), { width: s.w * 0.35, alpha: 0.8 }));
  const lamp = fig(blot(s, pr(33, -4, 0), 0.9, { color: o.accent ?? s.o.color }));
  // the swivel foot below
  const hideAll = [...hideB, insidePoly(sideQ), insidePoly(topQ)];
  const nb = box3(s, pr, -9, 18, 12, 18, 12, 20, { width: s.w * 0.7 });
  const pl = box3(s, pr, -26, 30, 4, 52, 4, 40, { width: s.w * 0.85 });
  const plE = (pts: Vec[]) => visStrokes(s, pts, hideAll, { width: s.w * 0.85 });
  const foot = fig(
    ...plE([...pl.front, pl.front[0]]), ...plE([pl.top[0], pl.top[3], pl.top[2], pl.top[1]]), ...plE([pl.top[2], pl.side[2], pl.side[3]]),
    ...visStrokes(s, [nb.front[3], nb.front[0]], hideAll, { width: s.w * 0.7 }),
    ...visStrokes(s, [nb.front[2], nb.front[1]], hideAll, { width: s.w * 0.7 }),
    ...visStrokes(s, [nb.side[2], nb.side[1]], hideAll, { width: s.w * 0.7 }),
    ...visStrokes(s, [nb.front[3], nb.front[2], nb.side[2]], hideAll, { width: s.w * 0.7 }),
  );
  const glareT = (p: Vec) => { const q = scr[0]; const d = (p.x - q.x) + (p.y - q.y) * 1.2; return d > -40 && d < -26 ? 0 : 1; };
  const shade = fig(
    shadeIn(s, insidePoly(inset(glass, 1)), bboxOf(glass), { tone: (p) => (0.1 + 0.4 * ((p.x + 30) / 60 + (p.y + 30) / 50) * 0.6) * glareT(p), spacing: 1.7, curl: 0.03 }),
    shadePoly(s, b.side, { tone: 0.85, spacing: 1.1, angle: Math.PI / 2, curl: 0 }, 0.3),
    shadeIn(s, and(insidePoly(inset(sideQ, 0.6)), ...hideB.map(not)), bboxOf(sideQ), { tone: (p) => 0.55 + 0.3 * ((p.y + 20) / 40), spacing: 1.3, curl: 0.01 }),
    shadeIn(s, and(insidePoly(inset(topQ, 0.8)), ...hideB.map(not)), bboxOf(topQ), { tone: 0.18, spacing: 1.8, angle: 0, curl: 0 }),
    shadeIn(s, and(insidePoly(inset([...nb.front], 0.3)), ...hideAll.map(not)), bboxOf(nb.front), { tone: 0.9, spacing: 1, curl: 0 }),
    shadePoly(s, pl.side, { tone: 0.9, spacing: 1, angle: Math.PI / 2, curl: 0 }, 0.2),
    shadePoly(s, pl.front, { tone: 0.45, spacing: 1.2, curl: 0 }, 0.2),
    shadeIn(s, and(insidePoly(inset(nb.side, 0.3)), ...hideAll.map(not)), bboxOf(nb.side), { tone: 1, spacing: 0.9, curl: 0, cross: true }),
  );
  const toS = toScene(c, s);
  return Object.assign(place(c, { housing: fig(housing, vents), bezel, screen, foot, knobs: fig(kn), shade, lamp }), {
    corners: [pr(-31, -36, 0), pr(26, -36, 0), pr(26, 7, 0), pr(-31, 7, 0)].map(toS),
  });
});

/** Silhouette of a cylinder along the x axis (two tangent lines + far/near ellipses), projected. */
function cylX(pr: Proj, x0: number, x1: number, cy: number, cz: number, r: number) {
  const e0 = circle3(pr, [x0, cy, cz], [0, 1, 0], [0, 0, 1], r, 0, Math.PI * 2, 48);
  const e1 = circle3(pr, [x1, cy, cz], [0, 1, 0], [0, 0, 1], r, 0, Math.PI * 2, 48);
  // the silhouette points are where the projected axis normal is extreme
  const ax = v(pr(1, 0, 0).x - pr(0, 0, 0).x, pr(1, 0, 0).y - pr(0, 0, 0).y);
  const nrm = v(-ax.y, ax.x);
  let iMin = 0, iMax = 0;
  e0.forEach((p, i) => { const d = p.x * nrm.x + p.y * nrm.y; if (d < e0[iMin].x * nrm.x + e0[iMin].y * nrm.y) iMin = i; if (d > e0[iMax].x * nrm.x + e0[iMax].y * nrm.y) iMax = i; });
  return { e0, e1, a: [e0[iMin], e1[iMin]], b: [e0[iMax], e1[iMax]], iMin, iMax };
}

/**
 * A field (bellows) camera in three-quarter view on a short tripod: the rear
 * standard with its ground glass frame, pleated bellows, the front standard
 * and a brass lens pointing to the right front; a focusing rail beneath.
 * Handles: `lens` = scene point at the centre of the lens front.
 * Parts: rail, rear, bellows, front, lens, tripod, shade.
 */
export const camera = define({
  key: "camera", category: "machine", tr: "körüklü fotoğraf makinesi", en: "bellows camera",
  use: "perception, sensing, an image being taken, a camera as a sensor of an agent",
  parts: ["rail", "rear", "bellows", "front", "lens", "tripod", "shade"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 240);
  const pr = axo(v(0.9, 0.2), v(0.55, -0.32), v(-6, -8));
  const rail = box3(s, pr, -44, 18, -10, 80, 4, 20, { width: s.w * 0.8 });
  const rr = box3(s, pr, -40, -32, -24, 5, 50, 48);
  const fr = box3(s, pr, 20, -22, -17, 4, 36, 34);
  const hideR = [insidePoly(rr.front), insidePoly(rr.side), insidePoly(rr.top)];
  const hideF = [insidePoly(fr.front), insidePoly(fr.side), insidePoly(fr.top)];
  // bellows: cross-sections from the rear (big) to the front (small), folds in and out
  const nP = 11, cy = -5;
  const xs = Array.from({ length: nP + 1 }, (_, i) => -35 + (i / nP) * 55);
  const sec = (i: number) => { const t = i / nP; const f = i % 2 ? 0.88 : 1; return { x: xs[i], hy: (23 - 7 * t) * f, hz: (21 - 6 * t) * f }; };
  const S = Array.from({ length: nP + 1 }, (_, i) => sec(i));
  const below = (p: Vec) => false && p.x > 0;
  void below;
  const bel: Stroke[] = [];
  const hideRF = [...hideR, ...hideF];
  const line3 = (k: (q: { x: number; hy: number; hz: number }) => Vec) => S.map(k);
  bel.push(...visStrokes(s, line3((q) => pr(q.x, cy - q.hy, -q.hz)), hideRF, { width: s.w * 0.8 }));
  bel.push(...visStrokes(s, line3((q) => pr(q.x, cy + q.hy, -q.hz)), hideRF, { width: s.w * 0.8 }));
  bel.push(...visStrokes(s, line3((q) => pr(q.x, cy - q.hy, q.hz)), hideRF, { width: s.w * 0.7 }));
  // folds across the front face and the top
  for (let i = 1; i < nP; i++) {
    const q = S[i];
    bel.push(...visStrokes(s, [pr(q.x, cy - q.hy, q.hz), pr(q.x, cy - q.hy, -q.hz), pr(q.x, cy + q.hy, -q.hz)], hideRF, { width: s.w * (i % 2 ? 0.45 : 0.6) }));
  }
  const frontPoly = [...S.map((q) => pr(q.x, cy - q.hy, -q.hz)), ...S.slice().reverse().map((q) => pr(q.x, cy + q.hy, -q.hz))];
  const topPoly = [...S.map((q) => pr(q.x, cy - q.hy, -q.hz)), ...S.slice().reverse().map((q) => pr(q.x, cy - q.hy, q.hz))];
  // the lens barrel and its glass
  const ly = -4;
  const c1 = cylX(pr, 24, 31, ly, 0, 11.5), c2 = cylX(pr, 31, 40, ly, 0, 8.5);
  const lensS: Stroke[] = [
    ...visStrokes(s, c1.e0, [insidePoly(c1.e1), insidePoly([c1.a[0], c1.a[1], c1.b[1], c1.b[0]])], { width: s.w * 0.6 }),
    seg(s, c1.a[0], c1.a[1]), seg(s, c1.b[0], c1.b[1]),
    closedStroke(s, c1.e1.slice(0, -1), { width: s.w * 0.8 }),
    ...visStrokes(s, [c2.a[0], c2.a[1]], [], {}), ...visStrokes(s, [c2.b[0], c2.b[1]], [], {}),
    closedStroke(s, c2.e1.slice(0, -1), { width: s.w * 0.9 }),
    closedStroke(s, circle3(pr, [40, ly, 0], [0, 1, 0], [0, 0, 1], 6, 0, Math.PI * 2, 40).slice(0, -1), { width: s.w * 0.6 }),
    // shutter lever and a little release
    ...segs(s, [pr(28, ly - 11.5, -3), pr(28, ly - 15, -6)], { width: s.w * 0.6 }),
  ];
  // the rear standard: frame with the ground glass back (hidden) and a hood
  const rearS: Stroke[] = [...rr.edges, ...segs(s, sub4(rr.side, 0.12, 0.88, 0.1, 0.9), { width: s.w * 0.5 }, true)];
  const frontS: Stroke[] = [...visStrokes(s, [...fr.front, fr.front[0]], [insidePoly(c1.e1), ...[c1].map((q) => insidePoly([q.a[0], q.a[1], q.b[1], q.b[0]]))], {}),
    ...visStrokes(s, [fr.front[0], fr.top[3], fr.top[2], fr.top[1]], [], {}),
    ...visStrokes(s, [fr.top[2], fr.side[2], fr.side[3]], [insidePoly(c1.e1), insidePoly([c1.a[0], c1.a[1], c1.b[1], c1.b[0]])], {})];
  // knobs on the rail
  const railS: Stroke[] = [...visStrokes(s, [...rail.front, rail.front[0]], hideRF, { width: s.w * 0.8 }), ...visStrokes(s, [rail.top[0], rail.top[3], rail.top[2], rail.top[1]], hideRF, { width: s.w * 0.7 }), ...visStrokes(s, [rail.top[2], rail.side[2], rail.side[3]], hideRF, { width: s.w * 0.7 })];
  railS.push(...cylKnob(s, pr, 6, 20, -10));
  // tripod: a head and three legs
  const hd = pr(0, 22, 0);
  const tri = [
    ...segs(s, [pr(-6, 22, -6), pr(-5, 28, -5), pr(5, 28, -5), pr(6, 22, -6)], { width: s.w * 0.8 }),
    ellipse(s, pr(0, 28, 0), 6.5, 2.4, { width: s.w * 0.7, from: 0, to: Math.PI }),
  ];
  for (const [lx, lz, w] of [[-26, -18, 1], [24, -14, 1], [6, 30, 0.7]] as const) {
    const top = pr(lx * 0.12, 29, lz * 0.12), foot = pr(lx, 62, lz);
    tri.push(seg(s, v(top.x - 1, top.y), v(foot.x - 0.6, foot.y), { width: s.w * w }), seg(s, v(top.x + 1.2, top.y), v(foot.x + 0.6, foot.y), { width: s.w * w * 0.8 }), seg(s, v(foot.x - 0.6, foot.y), v(foot.x + 0.6, foot.y), { width: s.w * w * 0.8 }));
    tri.push(...shadePoly(s, [v(top.x, top.y + 1), v(top.x + 1.2, top.y + 1), v(foot.x + 0.6, foot.y), v(foot.x, foot.y)], { tone: 1, spacing: 0.5, curl: 0 }, 0).strokes);
  }
  void hd;
  const bellows = fig(bel);
  const shade = fig(
    // alternate pleats dark on the front of the bellows
    ...Array.from({ length: nP }, (_, i) => i).filter((i) => i % 2 === 0).map((i) => {
      const a = S[i], bq = S[i + 1];
      const q = [pr(a.x, cy - a.hy, -a.hz), pr(bq.x, cy - bq.hy, -bq.hz), pr(bq.x, cy + bq.hy, -bq.hz), pr(a.x, cy + a.hy, -a.hz)];
      return shadeIn(s, and(insidePoly(inset(q, 0.4)), ...hideRF.map(not)), bboxOf(q), { tone: 0.7, spacing: 1.2, angle: Math.PI / 2, curl: 0 });
    }),
    shadeIn(s, and(insidePoly(topPoly), ...hideRF.map(not)), bboxOf(topPoly), { tone: 0.12, spacing: 2, angle: 0, curl: 0 }),
    shadePoly(s, rr.side, { tone: 0.75, spacing: 1.2, angle: Math.PI / 2, curl: 0 }, 0.4),
    shadePoly(s, rr.front, { tone: 0.35, spacing: 1.3, angle: Math.PI / 2, curl: 0 }, 0.3),
    shadeIn(s, and(insidePoly(inset(fr.side, 0.3)), not(insidePoly(c1.e1)), not(insidePoly([c1.a[0], c1.a[1], c1.b[1], c1.b[0]]))), bboxOf(fr.side), { tone: 0.85, spacing: 1, angle: Math.PI / 2, curl: 0 }),
    shadeIn(s, and(insidePoly([c1.a[0], c1.a[1], c1.b[1], c1.b[0]]), not(insidePoly(c1.e1))), bboxOf([...c1.e0, ...c1.e1]), { tone: (p) => (p.y - pr(30, ly, 0).y) / 12 + 0.45, spacing: 1, curl: 0 }),
    shadeIn(s, and(insidePoly(c2.e1), not(insideEllipse(pr(40, ly - 2.5, -1.5), 2.6, 2.6))), bboxOf(c2.e1), { tone: (p) => 0.35 + (p.y - pr(40, ly, 0).y) / 14 + (p.x - pr(40, ly, 0).x) / 30, spacing: 0.9, cross: true, curl: 0 }),
    shadePoly(s, rail.side, { tone: 0.9, spacing: 0.9, curl: 0 }, 0.2),
    groundShadow(s, v(pr(0, 62, 0).x + 4, pr(0, 62, 0).y + 1), 32, 4.5, { tone: 0.75, spacing: 1.1 }),
  );
  const toS = toScene(c, s);
  return Object.assign(place(c, { rail: fig(railS), rear: fig(rearS), bellows, front: fig(frontS), lens: fig(lensS), tripod: fig(tri), shade }), { lens: toS(pr(40, ly, 0)) });
});

/** A small knurled knob: a short cylinder along z at (x, y, z). */
function cylKnob(s: Kit, pr: Proj, x: number, y: number, z: number): Stroke[] {
  const e0 = circle3(pr, [x, y, z], [1, 0, 0], [0, 1, 0], 3.2, 0, Math.PI * 2, 24);
  const e1 = circle3(pr, [x, y, z - 2.5], [1, 0, 0], [0, 1, 0], 3.2, 0, Math.PI * 2, 24);
  return [closedStroke(s, e1.slice(0, -1), { width: s.w * 0.6 }), stroke(s, e0.slice(0, 13), { width: s.w * 0.5 }), seg(s, e0[0], e1[0], { width: s.w * 0.5 }), seg(s, e0[12], e1[12], { width: s.w * 0.5 })];
}

/**
 * A vintage studio microphone: a pill-shaped capsule with a woven mesh
 * grille (latitudes and meridians wrapped round it), a collar, a U-shaped
 * yoke with pivot knobs, a stand tube and a round weighted base.
 * Handles: `head` = scene point at the centre of the capsule.
 * Parts: grille, mesh, collar, yoke, stand, shade.
 */
export const microphone = define({
  key: "microphone", category: "machine", tr: "mikrofon", en: "microphone",
  use: "listening, audio input, speech recognition, a sensor for sound",
  parts: ["grille", "mesh", "collar", "yoke", "stand", "shade"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 240);
  const r = 15, yT = -34, yB = -8, sq = 0.28;
  // capsule profile: t in 0..1 from top pole to bottom pole -> (radius, y)
  const capL = Math.PI * r / 2, mid = yB - yT, total = 2 * capL + mid;
  const prof = (t: number): [number, number] => {
    const d = t * total;
    if (d < capL) { const a = d / r; return [r * Math.sin(a), yT - r * Math.cos(a)]; }
    if (d < capL + mid) return [r, yT + (d - capL)];
    const a = (d - capL - mid) / r; return [r * Math.cos(a), yB + r * Math.sin(a)];
  };
  const outline = [
    ...ellipsePts(v(0, yT), r, r, Math.PI, Math.PI * 2, 20),
    ...ellipsePts(v(0, yB), r, r, 0, Math.PI, 20),
  ];
  const grille = fig(closedStroke(s, outline, { wobble: 0.2 }));
  const meshS: Stroke[] = [];
  for (let i = 1; i < 16; i++) {
    const [rho, y] = prof(i / 16);
    meshS.push(stroke(s, ellipsePts(v(0, y), rho, rho * sq, 0.03, Math.PI - 0.03, 16), { width: s.w * 0.4, alpha: 0.85 }));
  }
  for (let j = 1; j < 12; j++) {
    const phi = (j / 12) * Math.PI;
    const pts = Array.from({ length: 33 }, (_, k) => { const [rho, y] = prof(0.02 + (k / 32) * 0.96); return v(rho * Math.cos(phi), y + rho * sq * Math.sin(phi)); });
    meshS.push(stroke(s, pts, { width: s.w * 0.38, alpha: 0.8 }));
  }
  // a band round the middle of the capsule
  meshS.push(stroke(s, ellipsePts(v(0, -21), r, r * sq, 0, Math.PI, 20), { width: s.w * 0.7 }), stroke(s, ellipsePts(v(0, -18.5), r, r * sq, 0, Math.PI, 20), { width: s.w * 0.7 }));
  const mesh = fig(meshS);
  // collar under the capsule
  const collar = fig(
    stroke(s, [v(-10, 4.5), v(-8, 14)], { width: s.w * 0.8 }), stroke(s, [v(10, 4.5), v(8, 14)], { width: s.w * 0.8 }),
    stroke(s, ellipsePts(v(0, 14), 8, 8 * sq, 0, Math.PI, 14), { width: s.w * 0.8 }),
    stroke(s, ellipsePts(v(0, 9), 9, 9 * sq, 0, Math.PI, 14), { width: s.w * 0.45, alpha: 0.8 }),
  );
  // the yoke: a U from the pivots on each side, under the collar
  const yk = (sd: number) => [v(sd * 17.5, -21), v(sd * 19.5, -6), v(sd * 17, 12), v(sd * 9, 20)];
  const yoke = fig(
    stroke(s, [...yk(-1), v(0, 21.5), ...yk(1).reverse()], { width: s.w * 0.9 }),
    stroke(s, [v(-15.2, -21), v(-17, -6), v(-14.6, 10), v(-7.5, 17.4), v(0, 18.5), v(7.5, 17.4), v(14.6, 10), v(17, -6), v(15.2, -21)], { width: s.w * 0.6 }),
    ring(s, v(-17.5, -20), 3.2, { width: s.w * 0.8 }), ring(s, v(17.5, -20), 3.2, { width: s.w * 0.8 }),
    ...blot(s, v(-17.5, -20), 1.1), ...blot(s, v(17.5, -20), 1.1),
  );
  const stand = fig(
    seg(s, v(-2.2, 21.5), v(-2.2, 44)), seg(s, v(2.2, 21.5), v(2.2, 44)),
    ellipse(s, v(0, 30), 3, 1, { width: s.w * 0.5, from: 0, to: Math.PI }),
    ellipse(s, v(0, 45), 24, 6),
    stroke(s, [v(-24, 45), v(-24, 49), ...ellipsePts(v(0, 49), 24, 6, Math.PI, 0, 24).reverse().slice(1, -1).reverse(), v(24, 49), v(24, 45)], { width: s.w * 0.9 }),
  );
  const shade = fig(
    shadeIn(s, insidePoly(inset(outline, 0.6)), [-r, yT - r, 2 * r, yB - yT + 2 * r], { tone: (p) => lit(v(-4, -26), 22)(p) * 1.1 - 0.12, spacing: 1.7, cross: true }),
    shadeIn(s, insidePoly([v(-9.5, 5), v(9.5, 5), v(8, 14), v(-8, 14)]), [-10, 4, 20, 11], { tone: (p) => (p.x + 4) / 12, spacing: 1.1, angle: Math.PI / 2, curl: 0 }),
    shadeIn(s, (p) => p.x > 0.6 && p.x < 1.8 && p.y > 22 && p.y < 43, [0, 21, 3, 23], { tone: 1, spacing: 0.6, angle: Math.PI / 2, curl: 0 }),
    shadeIn(s, (p) => insideEllipse(v(0, 49), 24, 6)(p) && !insideEllipse(v(0, 45), 24, 6)(p) && p.x > -16, [-24, 43, 48, 13], { tone: (p) => 0.3 + (p.x + 16) / 50, spacing: 1, angle: Math.PI / 2, curl: 0 }),
    groundShadow(s, v(6, 52), 30, 3.5, { tone: 0.5 }),
  );
  return Object.assign(place(c, { grille, mesh, collar, yoke, stand, shade }), { head: toScene(c, s)(v(0, -21)) });
});

/**
 * A loudspeaker cabinet in three-quarter view: a box with a woofer (frame,
 * rolled surround, cone, dust cap, screws) and a tweeter on its face, a bass
 * port, and optional sound waves leaving it (`sound`, default true).
 * Handles: `cone` = scene point at the woofer's centre.
 * Parts: cabinet, woofer, tweeter, shade, sound.
 */
export const loudspeaker = define({
  key: "loudspeaker", category: "machine", tr: "hoparlör", en: "loudspeaker",
  use: "audio output, a machine speaking, text-to-speech, broadcasting a signal",
  parts: ["cabinet", "woofer", "tweeter", "shade", "sound"],
}, (c: Vec, o: ObjOpts & { sound?: boolean } = {}) => {
  const s = scale(o, 240);
  const pr = axo(v(0.9, 0.16), v(0.5, -0.3), v(-4, 6));
  const b = box3(s, pr, -27, -46, 0, 54, 92, 40);
  const C3 = (x: number, y: number, r: number, n = 48) => circle3(pr, [x, y, 0], [1, 0, 0], [0, 1, 0], r, 0, Math.PI * 2, n);
  const wy = 16, ty = -27;
  const port = roundRect(pr, -10, 37, 10, 41, 0, 2);
  const cabinet = fig(...b.edges, ...segs(s, sub4(b.front, 0.04, 0.96, 0.025, 0.975), { width: s.w * 0.4, alpha: 0.7 }, true), closedStroke(s, port, { width: s.w * 0.6, wobble: 0.1 }));
  const C = (pts: Vec[], w: number, a = 1) => closedStroke(s, pts.slice(0, -1), { width: s.w * w, alpha: a, wobble: 0.15 });
  const woofer = fig(
    C(C3(0, wy, 21.5), 0.9), C(C3(0, wy, 19), 0.6), C(C3(0, wy, 16.5), 0.5, 0.8), C(C3(0, wy, 14.5), 0.7), C(C3(0, wy, 6), 0.8),
    ...[0.25, 0.75, 1.25, 1.75].map((k) => { const a = k * Math.PI; return blot(s, pr(Math.cos(a) * 20.3, wy + Math.sin(a) * 20.3, 0), 0.7); }).flat(),
  );
  const tweeter = fig(C(C3(0, ty, 10), 0.85), C(C3(0, ty, 8), 0.5), C(C3(0, ty, 4.4), 0.7), ...[0.25, 0.75, 1.25, 1.75].map((k) => { const a = k * Math.PI; return blot(s, pr(Math.cos(a) * 9, ty + Math.sin(a) * 9, 0), 0.5); }).flat());
  const wc = pr(0, wy, 0), tc = pr(0, ty, 0);
  const shade = fig(
    // the cone is a hollow: dark on the upper left inside, light lower right
    shadeIn(s, and(insidePoly(C3(0, wy, 14)), not(insidePoly(C3(0, wy, 6.6)))), bboxOf(C3(0, wy, 14)), { tone: (p) => 0.75 - 0.6 * ((p.x - wc.x) + (p.y - wc.y)) / 20, spacing: 1.3, curl: 0.02 }),
    shadeIn(s, insidePoly(C3(0, wy, 5.4)), bboxOf(C3(0, wy, 6)), { tone: (p) => lit(wc, 6)(p) + 0.1, spacing: 1, curl: 0 }),
    shadeIn(s, and(insidePoly(C3(0, ty, 7.5)), not(insidePoly(C3(0, ty, 4.8)))), bboxOf(C3(0, ty, 8)), { tone: (p) => 0.7 - 0.6 * ((p.x - tc.x) + (p.y - tc.y)) / 10, spacing: 1, curl: 0 }),
    shadePoly(s, b.side, { tone: (p) => 0.55 + 0.3 * (p.y + 40) / 100, spacing: 1.3, angle: Math.PI / 2, curl: 0.005 }, 0.5),
    shadePoly(s, port, { tone: 1, spacing: 0.7, curl: 0 }, 0.3),
  );
  const k = s.k;
  const sound = o.sound === false ? fig() : waves(v(wc.x * k, wc.y * k), Math.PI * 0.99, { radii: [34 * k, 43 * k, 52 * k], spread: 0.4, width: s.w * 0.8, color: s.o.color ?? palette.ink, seed: s.n() });
  return Object.assign(place(c, { cabinet, woofer, tweeter, shade, sound }), { cone: toScene(c, s)(wc) });
});

/**
 * An industrial robot arm in side view: a floor plate and turntable, a
 * shoulder, upper arm, elbow, forearm, wrist and a two-finger gripper, with a
 * cable along the arm. Pose it with `shoulder`, `elbow`, `wrist` (radians;
 * shoulder is the absolute angle of the upper arm, the others bend relative to
 * the previous link) and `grip` (0 = closed, 1 = open).
 * Handles: `joints` = scene points [shoulder, elbow, wrist], `tip` = between the fingers.
 * Parts: plinth, column, upper, forearm, hand, joints3 (joint discs), cable, shade.
 */
export const robotArm = define({
  key: "robot-arm", category: "machine", tr: "robot kol", en: "robot arm",
  use: "actuators, an agent acting on the world, robotics, manipulation, RL control",
  parts: ["plinth", "column", "upper", "forearm", "hand", "joints3", "cable", "shade"],
}, (c: Vec, o: ObjOpts & { shoulder?: number; elbow?: number; wrist?: number; grip?: number } = {}) => {
  const s = scale(o, 240);
  const dir = (a: number) => v(Math.cos(a), Math.sin(a));
  const addv = (p: Vec, d: Vec, k: number) => v(p.x + d.x * k, p.y + d.y * k);
  const a1 = o.shoulder ?? -1.18, a2 = a1 + (o.elbow ?? 1.95), a3 = a2 + (o.wrist ?? 0.55), grip = o.grip ?? 0.6;
  const S = v(-22, 10), E = addv(S, dir(a1), 44), W = addv(E, dir(a2), 36), G = addv(W, dir(a3), 9);
  const rS = 11, rE = 8.5, rW = 6;
  // a tapered link between two joint circles: outer tangents
  const link = (A: Vec, ra: number, B: Vec, rb: number) => {
    const L = Math.hypot(B.x - A.x, B.y - A.y), u = v((B.x - A.x) / L, (B.y - A.y) / L), pu = v(-u.y, u.x);
    const k = (ra - rb) / L, q = Math.sqrt(1 - k * k);
    const n1 = v(k * u.x + q * pu.x, k * u.y + q * pu.y), n2 = v(k * u.x - q * pu.x, k * u.y - q * pu.y);
    const p1 = [addv(A, n1, ra), addv(B, n1, rb)], p2 = [addv(A, n2, ra), addv(B, n2, rb)];
    return { p1, p2, poly: [p1[0], p1[1], p2[1], p2[0]], u, pu };
  };
  const L1 = link(S, rS * 0.92, E, rE * 0.92), L2 = link(E, rE * 0.85, W, rW * 0.9);
  const linkStrokes = (l: ReturnType<typeof link>, hide: ((p: Vec) => boolean)[]) => [
    ...visStrokes(s, l.p1, hide), ...visStrokes(s, l.p2, hide),
    // a seam along the link, a third of the way across (its thickness)
    ...visStrokes(s, [lerp(l.p1[0], l.p2[0], 0.3), lerp(l.p1[1], l.p2[1], 0.3)], hide, { width: s.w * 0.35, alpha: 0.6 }),
  ];
  const discS = insideEllipse(S, rS, rS), discE = insideEllipse(E, rE, rE), discW = insideEllipse(W, rW, rW);
  const upper = fig(linkStrokes(L1, [discS, discE]));
  const forearm = fig(linkStrokes(L2, [discE, discW]));
  const joints3 = fig(
    ...[[S, rS], [E, rE], [W, rW]].flatMap(([p, r]) => [ring(s, p as Vec, r as number), ring(s, p as Vec, (r as number) * 0.62, { width: s.w * 0.5 }), ...blot(s, p as Vec, (r as number) * 0.16)]),
    ...[0, 1, 2, 3, 4, 5].flatMap((i) => blot(s, addv(S, dir(i * Math.PI / 3 + 0.3), rS * 0.8), 0.45)),
  );
  // column: from the turntable up to the shoulder
  const col = [v(-34, 32), v(-30, 12), v(-14, 12), v(-10, 32)];
  const column = fig(...visStrokes(s, [col[0], col[1]], [discS]), ...visStrokes(s, [col[2], col[3]], [discS]));
  const plinth = fig(
    ellipse(s, v(-22, 32), 18, 4.5),
    stroke(s, [v(-40, 32), v(-40, 38), ...ellipsePts(v(-22, 38), 18, 4.5, Math.PI, 0, 20).reverse().slice(1, -1).reverse(), v(-4, 38), v(-4, 32)], { width: s.w * 0.9 }),
    ...segs(s, [v(-42, 38), v(-50, 42), v(6, 42), v(14, 38)], { width: s.w * 0.8 }),
    ...visStrokes(s, [v(14, 38), v(-42, 38)], [(p) => p.x > -40 && p.x < -4], { width: s.w * 0.8 }),
    ...segs(s, [v(-50, 42), v(-50, 45), v(6, 45), v(14, 41), v(14, 38)], { width: s.w * 0.8 }),
    seg(s, v(6, 42), v(6, 45), { width: s.w * 0.8 }),
    ...[v(-45, 40.6), v(3, 40.6)].flatMap((p) => blot(s, p, 0.6)),
  );
  // the hand: a palm across the wrist axis and two fingers
  const d3 = dir(a3), p3 = v(-d3.y, d3.x);
  const palm = [addv(addv(G, p3, -8), d3, -2.5), addv(addv(G, p3, 8), d3, -2.5), addv(addv(G, p3, 8), d3, 2.5), addv(addv(G, p3, -8), d3, 2.5)];
  const off = 1.5 + 4.5 * grip;
  const finger = (sd: number) => {
    const b0 = addv(addv(G, p3, sd * off), d3, 2.5), b1 = addv(b0, p3, sd * 2.4);
    const t0 = addv(b0, d3, 12), t1 = addv(b1, d3, 12);
    const tip = addv(addv(b0, d3, 13.5), p3, -sd * 1.2);
    return { pts: [b1, t1, tip, t0, b0], poly: [b0, b1, t1, tip, t0] };
  };
  const f1 = finger(-1), f2 = finger(1);
  const hand = fig(...segs(s, palm, { width: s.w * 0.9 }, true), ...segs(s, f1.pts, { width: s.w * 0.8 }), ...segs(s, f2.pts, { width: s.w * 0.8 }),
    ...visStrokes(s, [addv(W, p3, -4), addv(addv(G, p3, -4), d3, -2.5)], [discW]), ...visStrokes(s, [addv(W, p3, 4), addv(addv(G, p3, 4), d3, -2.5)], [discW]));
  // cable: loops along the upper arm on the far side
  const side = L1.pu.x + L1.pu.y < 0 ? 1 : -1; // the upper-left side of the upper arm
  const cb = [addv(addv(S, L1.pu, side * (rS - 2)), L1.u, -4), addv(lerp(S, E, 0.45), L1.pu, side * (rS * 0.9 + 3.5)), addv(addv(E, L1.pu, side * (rE + 1.5)), L1.u, -3), addv(addv(E, L1.pu, side * (rE - 2)), L1.u, 3)];
  const cbS = Array.from({ length: 40 }, (_, i) => { const tt = i / 39; const k = tt * 3, j = Math.min(2, Math.floor(k)), f = k - j; return lerp(cb[j], cb[j + 1], f); });
  const cable = fig(...visStrokes(s, cbS, [discS, discE], { width: s.w * 0.7 }), ...visStrokes(s, cbS.map((p) => addv(p, L1.pu, -side * 1.6)), [discS, discE, insidePoly(L1.poly)], { width: s.w * 0.45, alpha: 0.75 }));
  const linkTone = (l: ReturnType<typeof link>, A: Vec, r: number) => {
    const n = l.pu.x + l.pu.y > 0 ? l.pu : v(-l.pu.x, -l.pu.y);
    return (p: Vec) => Math.max(0, Math.min(1, ((p.x - A.x) * n.x + (p.y - A.y) * n.y) / r * 0.7 + 0.25));
  };
  const shade = fig(
    shadeIn(s, and(insidePoly(inset(L1.poly, 0.6)), not(discS), not(discE)), bboxOf(L1.poly), { tone: linkTone(L1, S, rS), spacing: 1.4, angle: Math.atan2(L1.u.y, L1.u.x), curl: 0.01 }),
    shadeIn(s, and(insidePoly(inset(L2.poly, 0.6)), not(discE), not(discW)), bboxOf(L2.poly), { tone: linkTone(L2, E, rE), spacing: 1.3, angle: Math.atan2(L2.u.y, L2.u.x), curl: 0.01 }),
    ...[[S, rS], [E, rE], [W, rW]].map(([p, r]) => shadeIn(s, and(insideEllipse(p as Vec, (r as number) - 0.6, (r as number) - 0.6), not(insideEllipse(p as Vec, (r as number) * 0.66, (r as number) * 0.66))), [(p as Vec).x - (r as number), (p as Vec).y - (r as number), 2 * (r as number), 2 * (r as number)], { tone: (q) => lit(p as Vec, r as number)(q) * 1.1, spacing: 1.2 })),
    shadeIn(s, and(insidePoly(col), not(discS), (p) => p.x > -20), [-34, 12, 24, 20], { tone: (p) => 0.2 + (p.x + 20) / 14, spacing: 1.2, angle: Math.PI / 2, curl: 0 }),
    shadeIn(s, (p) => p.y > 32 && p.y < 38 + 4.5 * Math.sqrt(Math.max(0, 1 - ((p.x + 22) / 18) ** 2)) - 0.5 && p.x > -24 && p.x < -4.5 && !insideEllipse(v(-22, 32), 18, 4.5)(p), [-24, 31, 20, 12], { tone: 0.75, spacing: 1, angle: Math.PI / 2, curl: 0 }),
    shadePoly(s, [v(-50, 42), v(6, 42), v(6, 45), v(-50, 45)], { tone: 0.55, spacing: 0.9, angle: 0, curl: 0 }, 0.2),
    shadePoly(s, f1.poly, { tone: 0.6, spacing: 0.8, curl: 0 }, 0.1), shadePoly(s, f2.poly, { tone: 0.6, spacing: 0.8, curl: 0 }, 0.1),
  );
  const toS = toScene(c, s);
  return Object.assign(place(c, { plinth, column, upper, forearm, hand, joints3, cable, shade }), { joints: [S, E, W].map(toS), tip: toS(addv(G, d3, 12)) });
});

/**
 * A battery cell standing upright in three-quarter view, its jacket cut away
 * as a window showing how full it is: `level` 0..1 (default 0.7) is the
 * height of the hatched charge inside, with its surface ellipse.
 * A "+" on the cap end. Parts: cell, cap, charge (accent-able), marks, shade.
 */
export const battery = define({
  key: "battery", category: "machine", tr: "pil", en: "battery",
  use: "energy, a budget, resources running out, charge level, power",
  parts: ["cell", "cap", "marks", "shade", "charge"],
}, (c: Vec, o: ObjOpts & { level?: number } = {}) => {
  const s = scale(o, 200);
  const R = 19, ry = 5.5, yT = -34, yB = 44, lvl = Math.max(0, Math.min(1, o.level ?? 0.7));
  const cell = fig(
    seg(s, v(-R, yT), v(-R, yB)), seg(s, v(R, yT), v(R, yB)),
    stroke(s, ellipsePts(v(0, yB), R, ry, 0, Math.PI, 30)),
    ellipse(s, v(0, yT), R, ry),
  );
  // the cap: a shoulder ring and the positive nub
  const cap = fig(
    stroke(s, ellipsePts(v(0, yT + 6), R, ry, 0, Math.PI, 30), { width: s.w * 0.6 }),
    ellipse(s, v(0, yT), R * 0.72, ry * 0.72, { width: s.w * 0.4, alpha: 0.7 }),
    seg(s, v(-6, yT), v(-6, yT - 5)), seg(s, v(6, yT), v(6, yT - 5)),
    ellipse(s, v(0, yT - 5), 6, 1.8, { width: s.w * 0.8 }),
    stroke(s, ellipsePts(v(0, yB - 6), R, ry, 0, Math.PI, 30), { width: s.w * 0.6 }),
  );
  // a window in the jacket and the charge inside it, rising from the bottom
  const wx0 = -11, wx1 = 7, wy0 = yT + 14, wy1 = yB - 12;
  const wy = (x: number, y: number) => y + ry * Math.sqrt(Math.max(0, 1 - (x / R) ** 2)); // follows the cylinder
  const win = [...Array.from({ length: 9 }, (_, i) => { const x = wx0 + ((wx1 - wx0) * i) / 8; return v(x, wy(x, wy0)); }), ...Array.from({ length: 9 }, (_, i) => { const x = wx1 - ((wx1 - wx0) * i) / 8; return v(x, wy(x, wy1)); })];
  const ly = wy1 - (wy1 - wy0) * lvl;
  const surf = ellipsePts(v(0, ly), R - 0.5, ry, 0, Math.PI * 2, 48);
  const inWin = insidePoly(win);
  const marks = fig(
    stroke(s, win.slice(0, 9), { width: s.w * 0.7 }), stroke(s, win.slice(9), { width: s.w * 0.7 }), seg(s, win[8], win[9], { width: s.w * 0.7 }), seg(s, win[17], win[0], { width: s.w * 0.7 }),
    ...[0.25, 0.5, 0.75].map((t) => { const y = wy1 - (wy1 - wy0) * t; return stroke(s, [v(wx1 + 2, wy(wx1 + 2, y)), v(wx1 + 6, wy(wx1 + 6, y))], { width: s.w * 0.5 }); }),
    // plus sign near the cap
    seg(s, v(9, yT + 9), v(15, yT + 9.6), { width: s.w * 0.7 }), seg(s, v(12, yT + 6.4), v(12, yT + 12.2), { width: s.w * 0.7 }),
  );
  const chargeS = lvl > 0 ? [
    ...visStrokes(s, surf, [not(inWin)], { width: s.w * 0.7, color: o.accent ?? s.o.color }),
    ...shadeIn(s, and(inWin, (p) => p.y > wy(p.x, ly) + 0.6 || (insideEllipse(v(0, ly), R, ry)(p) && p.y > ly + 0.4)), [wx0, ly - ry, wx1 - wx0, wy1 - ly + 2 * ry], { tone: 0.95, spacing: 1.1, cross: true, curl: 0.01, color: o.accent ?? s.o.color }).strokes,
  ] : [];
  const charge = fig(chargeS);
  const cyl = (p: Vec) => { const t = p.x / R; return Math.max(0, Math.min(1, 0.12 + 0.75 * Math.max(0, t) ** 1.2 + 0.25 * Math.max(0, -t - 0.75) * 4)); };
  const shade = fig(
    shadeIn(s, and((p) => Math.abs(p.x) < R - 0.6 && p.y > wy(p.x, yT) + 0.6 && p.y < wy(p.x, yB) - 0.6, not(insidePoly(inset(win, -1)))), [-R, yT, 2 * R, yB - yT + ry], { tone: cyl, spacing: 1.4, angle: Math.PI / 2, curl: 0 }),
    shadeIn(s, and(inWin, (p) => p.y < wy(p.x, ly) - 0.4 && !insideEllipse(v(0, ly), R, ry)(p)), bboxOf(win), { tone: 0.12, spacing: 2, angle: 0, curl: 0 }),
    shadeIn(s, (p) => Math.abs(p.x) < 5.4 && p.y > yT - 5 && p.y < wy(p.x, yT) - 0.5 && p.x > 0, [0, yT - 6, 6, 8], { tone: 0.9, spacing: 0.8, angle: Math.PI / 2, curl: 0 }),
  );
  return place(c, { cell, cap, marks, shade, charge });
});

/**
 * A lightning bolt, cut from a thick plate and seen in three-quarter view:
 * the zigzag front face, its extruded sides dark, short sparks around it.
 * Parts: bolt (front outline), sides (extrusion edges), shade, sparks (accent-able).
 */
export const lightning = define({
  key: "lightning", category: "machine", tr: "şimşek (enerji)", en: "lightning bolt",
  use: "power, energy, electricity, a sudden insight, compute cost",
  parts: ["bolt", "sides", "shade", "sparks"],
}, (c: Vec, o: ObjOpts & { sparks?: boolean } = {}) => {
  const s = scale(o, 220);
  const F = [v(6, -50), v(-24, 6), v(-4, 6), v(-16, 50), v(26, -14), v(5, -14), v(20, -50)];
  const d = v(4.5, -3.2);
  const B = F.map((p) => v(p.x + d.x, p.y + d.y));
  const inF = insidePoly(F);
  const bolt = fig(...segs(s, F, { width: s.w * 1.05 }, true));
  const sidesS: Stroke[] = [];
  for (let i = 0; i < F.length; i++) {
    sidesS.push(...visStrokes(s, [F[i], B[i]], [inF], { width: s.w * 0.8 }));
    sidesS.push(...visStrokes(s, [B[i], B[(i + 1) % B.length]], [inF], { width: s.w * 0.8 }));
  }
  const sides = fig(sidesS);
  // the side band = union of edge quads, minus the front face
  const quads = F.map((p, i) => [p, F[(i + 1) % F.length], B[(i + 1) % F.length], B[i]]);
  const inSide = (p: Vec) => !inF(p) && quads.some((q) => inPoly(p, q));
  const shade = fig(
    shadeIn(s, inSide, [-26, -54, 58, 106], { tone: 1, spacing: 0.9, curl: 0, angle: Math.PI / 2 }),
    shadeIn(s, insidePoly(inset(F, 1.6)), [-26, -52, 54, 104], { tone: (p) => Math.max(0, (p.x + p.y * 0.3) / 30 + 0.15), spacing: 1.5, curl: 0.02 }),
  );
  const sp: Stroke[] = [];
  if (o.sparks !== false) {
    const col = o.accent ?? s.o.color;
    const rays: [Vec, number, number][] = [[v(-28, 8), Math.PI * 1.05, 9], [v(-27, 0), Math.PI * 1.25, 7], [v(-20, 52), Math.PI * 0.8, 8], [v(-10, 56), Math.PI * 0.55, 7], [v(30, -16), -0.1, 9], [v(28, -24), -0.45, 7], [v(24, -54), -0.5, 7], [v(14, -57), -Math.PI / 2, 6]];
    for (const [p, a, l] of rays) sp.push(seg(s, p, v(p.x + Math.cos(a) * l, p.y + Math.sin(a) * l), { width: s.w * 0.7, color: col }));
  }
  return place(c, { bolt, sides, shade, sparks: fig(sp) });
});

/**
 * An electrical plug in three-quarter view: a ribbed body, two flat blades
 * with holes, a strain relief and a cable that loops away to the left.
 * Handles: `end` = scene point at the free end of the cable, `prongs` = scene point between the blades.
 * Parts: body, blades, cable, shade.
 */
export const plug = define({
  key: "plug", category: "machine", tr: "fiş ve kablo", en: "power plug",
  use: "plugging in, power, connecting a machine, pulling the plug (off-switch, corrigibility)",
  parts: ["body", "blades", "cable", "shade"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 200);
  const pr = axo(v(0.92, 0.22), v(0.5, -0.32), v(4, -6));
  const b = box3(s, pr, -12, -13, -10, 24, 26, 20);
  const body = fig(...b.edges,
    // grip ribs on the front face
    ...[0.18, 0.3, 0.42].flatMap((u) => [seg(s, inQuad(b.front, u, 0.15), inQuad(b.front, u, 0.85), { width: s.w * 0.45 })]),
    ...segs(s, sub4(b.side, 0.12, 0.88, 0.12, 0.88), { width: s.w * 0.45, alpha: 0.75 }, true),
  );
  // blades out of the right face
  const blS: Stroke[] = [];
  const blP: Vec[][] = [];
  for (const z of [-5.5, 4.5]) {
    const bb = box3(s, pr, 12, -5, z, 16, 10, 1.2, { width: s.w * 0.65 });
    blS.push(...bb.edges.slice(0, 4), ...bb.edges.slice(4));
    blS.push(ring(s, pr(23, 0, z), 1.4, { width: s.w * 0.45 }));
    blP.push(bb.top, bb.side);
  }
  // strain relief: a tapering sleeve out of the left face, then the cable
  const hideB = [insidePoly(b.front), insidePoly(b.top), insidePoly(b.side)];
  const e0 = circle3(pr, [-12, 0, 0], [0, 1, 0], [0, 0, 1], 6.5, 0, Math.PI * 2, 40);
  const e1 = circle3(pr, [-26, 0, 0], [0, 1, 0], [0, 0, 1], 3.4, 0, Math.PI * 2, 40);
  const ext = (e: Vec[], sgn: number) => e.reduce((m, p) => ((p.y - p.x * 0.3) * sgn > (m.y - m.x * 0.3) * sgn ? p : m), e[0]);
  const sA = [ext(e0, -1), ext(e1, -1)], sB = [ext(e0, 1), ext(e1, 1)];
  const st = pr(-26, 0, 0);
  const path = [st, v(st.x - 8, st.y + 4), v(st.x - 16, st.y + 16), v(st.x - 14, st.y + 34), v(st.x + 4, st.y + 44), v(st.x + 26, st.y + 42), v(st.x + 44, st.y + 48)];
  const centre = spline(path, 1);
  const offs = (k: number) => centre.map((p, i) => { const a = centre[Math.max(0, i - 1)], bq = centre[Math.min(centre.length - 1, i + 1)]; const dx = bq.x - a.x, dy = bq.y - a.y, l = Math.hypot(dx, dy) || 1; return v(p.x - (dy / l) * k, p.y + (dx / l) * k); });
  const cA = offs(2.8), cB = offs(-2.8);
  const sleeveQ = [sA[0], sA[1], sB[1], sB[0]];
  const hideS = [...hideB, insidePoly(e1)];
  const cable = fig(
    ...visStrokes(s, sA, hideB, { width: s.w * 0.8 }), ...visStrokes(s, sB, hideB, { width: s.w * 0.8 }),
    ...[0.35, 0.6].map((tt) => circle3(pr, [-12 - 14 * tt, 0, 0], [0, 1, 0], [0, 0, 1], 6.5 - 3.1 * tt, 0, Math.PI * 2, 32)).flatMap((e) => visStrokes(s, e.slice(8, 30), hideB, { width: s.w * 0.4 })),
    closedStroke(s, e1.slice(0, -1), { width: s.w * 0.6 }),
    ...visStrokes(s, cA, hideS, { width: s.w * 0.8 }), ...visStrokes(s, cB, hideS, { width: s.w * 0.8 }),
    ellipse(s, centre[centre.length - 1], 1.4, 2.8, { width: s.w * 0.6, rotation: 0.25 }),
  );
  const cableBand = [...cA, ...cB.slice().reverse()];
  const lower = offs(-1.2), upperOff = (p: Vec) => { let best = Infinity; for (let i = 0; i < lower.length; i += 2) best = Math.min(best, Math.hypot(p.x - lower[i].x, p.y - lower[i].y)); return best < 1.8; };
  const shade = fig(
    shadePoly(s, b.side, { tone: 0.75, spacing: 1.2, angle: Math.PI / 2, curl: 0 }, 0.4),
    shadePoly(s, b.front, { tone: (p) => Math.max(0, (p.x - inQuad(b.front, 0.5, 0.5).x) / 22 + (p.y - inQuad(b.front, 0.5, 0.5).y) / 26 + 0.25), spacing: 1.4, curl: 0.01 }, 0.6),
    ...blP.map((q) => shadePoly(s, q, { tone: 0.9, spacing: 0.7, curl: 0 }, 0.1)),
    shadeIn(s, and(insidePoly(cableBand), upperOff, ...hideS.map(not)), bboxOf(cableBand), { tone: 0.95, spacing: 0.8, curl: 0 }),
    shadeIn(s, and(insidePoly(sleeveQ), ...hideS.map(not), (p) => p.y > lerp(sA[0], sB[0], 0.5).y + (p.x - sA[0].x) * 0.15), bboxOf(sleeveQ), { tone: 0.8, spacing: 0.9, curl: 0 }),
  );
  const toS = toScene(c, s);
  return Object.assign(place(c, { body, blades: fig(blS), cable, shade }), { end: toS(centre[centre.length - 1]), prongs: toS(pr(28, 0, 0)) });
});

/**
 * A vacuum tube (valve): the glass envelope with its domed top and sealed
 * tip, the plate (anode) inside on its support rods with mica spacers and a
 * getter ring, the bakelite base with its key and pins. `glow` (default
 * true) draws the hot filament as the accent part.
 * Parts: glass, plate, supports, socket (the base), pins, shade, glow.
 */
export const vacuumTube = define({
  key: "vacuum-tube", category: "machine", tr: "elektron tüpü", en: "vacuum tube",
  use: "early computers (ENIAC), a switch, an amplifier, the history of computing",
  parts: ["glass", "plate", "supports", "socket", "pins", "shade", "glow"],
}, (c: Vec, o: ObjOpts & { glow?: boolean } = {}) => {
  const s = scale(o, 240);
  const R = 17, ry = 4.6, yT = -18, yB = 22;
 const env = [v(-R, yB), v(-R, 4), v(-R, yT), v(-R * 0.93, -27), v(-R * 0.72, -34), v(-R * 0.4, -39), v(-3.2, -41.5), v(-1.6, -45), v(0, -46.5), v(1.6, -45), v(3.2, -41.5), v(R * 0.4, -39), v(R * 0.72, -34), v(R * 0.93, -27), v(R, yT), v(R, 4), v(R, yB)];
  const glass = fig(stroke(s, env), stroke(s, [v(-R * 0.72, -36), v(-R * 0.3, -40.5)], { width: s.w * 0.4, alpha: 0.6 }));
  // plate: a flattened box (its front, its right side), a slot showing the grid
  const pq = [v(-10, -14), v(8, -14), v(8, 13), v(-10, 13)];
  const ps = [v(8, -14), v(11, -16), v(11, 11), v(8, 13)];
  const pt = [v(-10, -14), v(-7, -16), v(11, -16), v(8, -14)];
  const plate = fig(...segs(s, pq, {}, true), ...segs(s, [ps[0], ps[1], ps[2], ps[3]], { width: s.w * 0.8 }), ...segs(s, [pt[0], pt[1], pt[2]], { width: s.w * 0.8 }),
    ...segs(s, [v(-6, -8), v(4, -8), v(4, 8), v(-6, 8)], { width: s.w * 0.5 }, true));
  // the grid seen through the slot: a fine helix
  const gridS: Stroke[] = [];
  for (let y = -7; y < 8; y += 1.6) gridS.push(seg(s, v(-5.4, y), v(3.4, y + 0.6), { width: s.w * 0.3, alpha: 0.85 }));
  const supports = fig(
    ...gridS,
    // mica spacers: discs above and below the plate
    ellipse(s, v(0, -19), 14, 3.2, { width: s.w * 0.6 }), ellipse(s, v(0, 16), 14, 3.2, { width: s.w * 0.6 }),
    // rods down to the press
    ...[-12, -3, 12].flatMap((x) => visStrokes(s, [v(x, -19), v(x, yB + 2)], [insidePoly([...pq]), insidePoly(ps), insideEllipse(v(0, -19), 14, 3.2), insideEllipse(v(0, 16), 14, 3.2)], { width: s.w * 0.45 })),
    // the glass press at the bottom
    stroke(s, [v(-9, yB + 2), v(-6, 18.5), v(6, 18.5), v(9, yB + 2)], { width: s.w * 0.5 }),
    // getter ring in the dome
    ellipse(s, v(0, -30), 5.5, 1.8, { width: s.w * 0.6 }), seg(s, v(-3, -30.5), v(-3, -21.5), { width: s.w * 0.35 }),
  );
  const yb2 = yB + 13;
  const socket = fig(
    stroke(s, ellipsePts(v(0, yB), R + 1.2, ry, 0, Math.PI, 30)),
    seg(s, v(-R - 1.2, yB), v(-R - 1.2, yb2)), seg(s, v(R + 1.2, yB), v(R + 1.2, yb2)),
    stroke(s, ellipsePts(v(0, yb2), R + 1.2, ry, 0, Math.PI, 30)),
    stroke(s, ellipsePts(v(0, yB + 3), R + 1.2, ry, 0, Math.PI, 30), { width: s.w * 0.45, alpha: 0.75 }),
    // the key spigot below
    seg(s, v(-3, yb2 + ry), v(-3, yb2 + ry + 5), { width: s.w * 0.7 }), seg(s, v(3, yb2 + ry), v(3, yb2 + ry + 5), { width: s.w * 0.7 }),
    stroke(s, ellipsePts(v(0, yb2 + ry + 5), 3, 1, 0, Math.PI, 8), { width: s.w * 0.7 }),
  );
  const pinsS: Stroke[] = [];
  for (const a of [0.35, 0.95, 1.6, 2.2, 2.8]) {
    const x = Math.cos(a) * 11, y = yb2 + Math.sin(a) * 3.2;
    pinsS.push(seg(s, v(x - 0.7, y), v(x - 0.7, y + 8), { width: s.w * 0.55 }), seg(s, v(x + 0.7, y), v(x + 0.7, y + 8), { width: s.w * 0.55 }));
  }
  const pins = fig(pinsS);
  const inEnv = insidePoly(env);
  const shade = fig(
    // glass: a little tone at the right edge and in the dome, the highlight left clear
    shadeIn(s, and(inEnv, (p) => p.x > 12.5 || (p.x < -14.5 && p.y > -10)), [-R, -46, 2 * R, 70], { tone: (p) => (Math.abs(p.x) - 12) / 6, spacing: 1.2, angle: Math.PI / 2, curl: 0 }),
    shadeIn(s, and(insidePoly(inset(env, 0.8)), (p) => p.y < -20 && p.x > -4), [-R, -46, 2 * R, 28], { tone: (p) => (p.x + 4) / 22 + 0.1, spacing: 1.4, curl: 0.03 }),
    shadePoly(s, ps, { tone: 1, spacing: 0.8, angle: Math.PI / 2, curl: 0 }, 0.2),
    shadeIn(s, and(insidePoly(pq), not(insideRect(-6, -8, 10, 16))), [-10, -14, 18, 27], { tone: (p) => 0.35 + (p.x + 10) / 30, spacing: 1.2, angle: Math.PI / 2, curl: 0 }),
    shadeIn(s, (p) => Math.abs(p.x) < R + 0.4 && p.y > yB + ry * Math.sqrt(Math.max(0, 1 - (p.x / (R + 1.2)) ** 2)) + 0.6 && p.y < yb2 + ry * Math.sqrt(Math.max(0, 1 - (p.x / (R + 1.2)) ** 2)) - 0.6, [-R, yB, 2 * R, 20], { tone: (p) => 0.45 + 0.5 * Math.max(0, p.x / R), spacing: 1, angle: Math.PI / 2, cross: true, curl: 0 }),
  );
  const gl: Stroke[] = [];
  if (o.glow !== false) {
    const col = o.accent ?? s.o.color;
    const zz = Array.from({ length: 9 }, (_, i) => v(-1 + (i % 2 ? 1.6 : -1.6), -6 + i * 1.5));
    gl.push(stroke(s, zz, { width: s.w * 0.7, color: col }));
  }
  return place(c, { glass, plate, supports, socket, pins, shade, glow: fig(gl) });
});

/**
 * A punched card (the IBM 80-column card, drawn with fewer columns), lying
 * at a slight angle: the clipped corner, faint column rules, and rectangular
 * holes punched by seed, or from `data` (one number per column, bits = rows).
 * `columns` (default 40). Handles: `hole(col, row)` = scene point of a hole position.
 * Parts: card, rules, holes, shade.
 */
export const punchCard = define({
  key: "punch-card", category: "machine", tr: "delikli kart", en: "punched card",
  use: "programs as data, early computing, encoding information in holes, a dataset",
  parts: ["card", "rules", "holes", "shade"],
}, (c: Vec, o: ObjOpts & { columns?: number; data?: number[] } = {}) => {
  const s = scale(o, 140);
  const Q = [v(-92, -34), v(84, -46), v(96, 30), v(-82, 44)]; // tl tr br bl
  const cut = 0.05;
  const outline = [inQuad(Q, cut, 0), Q[1], Q[2], Q[3], inQuad(Q, 0, cut * 2.6)];
  const th = v(0.6, 1.8);
  const card = fig(
    ...segs(s, outline, {}, true),
    // the card's thickness along the bottom and right edges
    ...segs(s, [v(Q[3].x + 0.5, Q[3].y + 0.2), v(Q[3].x + th.x, Q[3].y + th.y), v(Q[2].x + th.x, Q[2].y + th.y), v(Q[2].x, Q[2].y)], { width: s.w * 0.6 }),
  );
  const nc = Math.max(8, o.columns ?? 40), nr = 12;
  const u0 = 0.06, u1 = 0.97, t0 = 0.12, t1 = 0.94;
  const at = (i: number, r: number) => inQuad(Q, u0 + ((u1 - u0) * (i + 0.5)) / nc, t0 + ((t1 - t0) * (r + 0.5)) / nr);
  const R = s.R;
  const rulesS: Stroke[] = [];
  for (let r = 0; r < nr; r++) if (r === 2) rulesS.push(seg(s, inQuad(Q, u0, t0 + ((t1 - t0) * (r + 0.02)) / nr), inQuad(Q, u1, t0 + ((t1 - t0) * (r + 0.02)) / nr), { width: s.w * 0.3, alpha: 0.6 }));
  // faint printed digits as tiny ticks in the empty positions
  for (let i = 0; i < nc; i += 1) for (let r = 2; r < nr; r++) { const p = at(i, r); rulesS.push(seg(s, v(p.x - 0.2, p.y - 0.5), v(p.x + 0.2, p.y + 0.5), { width: s.w * 0.3, alpha: 0.35 })); }
  const holesS: Stroke[] = [];
  const hw = ((u1 - u0) * 176) / nc * 0.24, hh = ((t1 - t0) * 78) / nr * 0.34;
  for (let i = 0; i < nc; i++) {
    const bits = o.data ? o.data[i % o.data.length] : (R() < 0.06 ? 0 : (1 << Math.floor(R() * 10 + 2)) | (R() < 0.5 ? 1 << Math.floor(R() * 3) : 0) | (R() < 0.15 ? 1 << Math.floor(R() * 10 + 2) : 0));
    for (let r = 0; r < nr; r++) if (bits & (1 << r)) {
      const p = at(i, r);
      holesS.push(seg(s, v(p.x - 0.1, p.y - hh), v(p.x + 0.1, p.y + hh), { width: hw * 2 * s.k, wobble: 0, taper: [0, 0], blot: 0 }));
    }
  }
  // a soft shadow under the card, to the lower right
  const sh = [v(Q[3].x + 3, Q[3].y + 2), v(Q[2].x + 3, Q[2].y + 2), v(Q[2].x + 4, Q[2].y - 20), v(Q[2].x + 1.5, Q[2].y - 22), v(Q[2].x + 1, Q[2].y + 1.2), v(Q[3].x + 2, Q[3].y + 1.4)];
  const shade = fig(shadeIn(s, insidePoly(sh), bboxOf(sh), { tone: 0.8, spacing: 0.9, curl: 0 }));
  const toS = toScene(c, s);
  return Object.assign(place(c, { card, rules: fig(rulesS), holes: fig(holesS), shade }), { hole: (i: number, r: number) => toS(at(i, r)) });
});

/**
 * A satellite dish antenna on a pedestal, tilted up to the left: the dish
 * (rim, the inside panel rings and ribs, the back of the bowl), the feed horn
 * held at the focus by three struts, a yoke mount, and signal waves leaving
 * the feed (`waves`, default true; compose with any other `waves`).
 * Handles: `feed` = scene point of the feed horn, `aim` = the dish axis angle (radians, screen).
 * Parts: dish, ribs, feed, mount, shade, signal.
 */
export const satelliteDish = define({
  key: "satellite-dish", category: "machine", tr: "çanak anten", en: "satellite dish",
  use: "sending and receiving signals, communication, sensing at a distance, broadcasting",
  parts: ["dish", "ribs", "feed", "mount", "shade", "signal"],
}, (c: Vec, o: ObjOpts & { waves?: boolean; tilt?: number } = {}) => {
  const s = s0(o);
  const ang = o.tilt ?? -2.25; // the axis, pointing up-left
  const ax = v(Math.cos(ang), Math.sin(ang)), pp = v(-ax.y, ax.x);
  const C = v(2, -6), Rr = 36, ry = 13, depth = 15;
  const rimPt = (a: number) => v(C.x + pp.x * Math.cos(a) * Rr + ax.x * Math.sin(a) * ry, C.y + pp.y * Math.cos(a) * Rr + ax.y * Math.sin(a) * ry);
  const rim = Array.from({ length: 61 }, (_, i) => rimPt((i / 60) * Math.PI * 2));
  const inRim = insidePoly(rim);
  const back = v(C.x - ax.x * depth, C.y - ax.y * depth);
  // back of the bowl: from one end of the rim's long axis round behind, to the other
  const bowl = Array.from({ length: 41 }, (_, i) => { const a = (i / 40) * Math.PI; const k = Math.sin(a); return v(C.x + pp.x * Math.cos(a) * Rr - ax.x * depth * k ** 1.6 + ax.x * 0, C.y + pp.y * Math.cos(a) * Rr - ax.y * depth * k ** 1.6); });
  const dish = fig(closedStroke(s, rim.slice(0, -1), { width: s.w * 1.05 }), ...visStrokes(s, bowl, [inRim]), stroke(s, rim.map((p) => v(p.x + (C.x - p.x) * 0.05, p.y + (C.y - p.y) * 0.05)), { width: s.w * 0.45, alpha: 0.8 }));
  // inside: rings (panel joints) nearer the bottom of the bowl, and ribs
  const ribsS: Stroke[] = [];
  const inner = (k: number, a: number) => { const p = rimPt(a); const q = v(C.x - ax.x * depth * 0.35 * (1 - k * k), C.y - ax.y * depth * 0.35 * (1 - k * k)); return v(q.x + (p.x - C.x) * k, q.y + (p.y - C.y) * k); };
  for (const k of [0.38, 0.68]) ribsS.push(closedStroke(s, Array.from({ length: 40 }, (_, i) => inner(k, (i / 40) * Math.PI * 2)), { width: s.w * 0.4, alpha: 0.75 }));
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; ribsS.push(stroke(s, [inner(0.12, a), inner(0.5, a), inner(0.97, a)], { width: s.w * 0.35, alpha: 0.7 })); }
  ribsS.push(closedStroke(s, Array.from({ length: 20 }, (_, i) => inner(0.1, (i / 20) * Math.PI * 2)), { width: s.w * 0.5 }));
  // the feed at the focus on three struts
  const F = v(C.x + ax.x * 24, C.y + ax.y * 24);
  const feedS: Stroke[] = [];
  for (const a of [Math.PI * 0.5, Math.PI * 1.17, Math.PI * 1.83]) feedS.push(seg(s, rimPt(a), F, { width: s.w * 0.55 }));
  const hz = (k: number) => v(F.x - ax.x * k, F.y - ax.y * k);
  feedS.push(...segs(s, [v(hz(4).x + pp.x * 3, hz(4).y + pp.y * 3), v(hz(-3).x + pp.x * 4.5, hz(-3).y + pp.y * 4.5), v(hz(-3).x - pp.x * 4.5, hz(-3).y - pp.y * 4.5), v(hz(4).x - pp.x * 3, hz(4).y - pp.y * 3)], { width: s.w * 0.8 }, true));
  feedS.push(ellipse(s, hz(-3), 4.5, 1.6, { rotation: Math.atan2(pp.y, pp.x), width: s.w * 0.6 }));
  // mount: a stub from the back, a yoke, the pedestal and a footing
  const mount = fig(
    ...visStrokes(s, [v(back.x - 3, back.y), v(-3, 24)], [inRim], { width: s.w * 0.9 }), ...visStrokes(s, [v(back.x + 3, back.y + 1), v(3, 24)], [inRim], { width: s.w * 0.9 }),
    ...segs(s, [v(-9, 18), v(9, 18), v(9, 24), v(-9, 24)], { width: s.w * 0.8 }, true),
    ring(s, v(0, 21), 1.6, { width: s.w * 0.5 }),
    seg(s, v(-4, 24), v(-5, 44)), seg(s, v(4, 24), v(5, 44)),
    ellipse(s, v(0, 44), 16, 4), stroke(s, [v(-16, 44), v(-16, 48), ...ellipsePts(v(0, 48), 16, 4, Math.PI, 0, 20).reverse().slice(1, -1).reverse(), v(16, 48), v(16, 44)], { width: s.w * 0.9 }),
  );
  const shade = fig(
    // inside the bowl: shadow on the upper-left inner wall (it faces away from the light)
    shadeIn(s, and(insidePoly(inset(rim, 1)), (p) => (p.x - C.x) * pp.x + (p.y - C.y) * pp.y < -10), bboxOf(rim), { tone: (p) => 0.6 * Math.max(0, -((p.x - C.x) * pp.x + (p.y - C.y) * pp.y) / Rr), spacing: 1.8, curl: 0.01, angle: Math.atan2(pp.y, pp.x) + 0.5 }),
    // the back of the bowl, outside the rim: dark
    shadeIn(s, and(insidePoly([...bowl, bowl[0]]), not(inRim)), bboxOf(bowl), { tone: 1, spacing: 0.8, cross: true, curl: 0.01 }),
    shadeIn(s, (p) => p.x > 1 && p.x < 4.6 && p.y > 24.5 && p.y < 43, [0, 24, 6, 20], { tone: 0.9, spacing: 0.8, angle: Math.PI / 2, curl: 0 }),
    shadeIn(s, (p) => insideEllipse(v(0, 48), 16, 4)(p) && !insideEllipse(v(0, 44), 16, 4)(p) && p.x > -8, [-16, 42, 32, 11], { tone: 0.7, spacing: 0.9, angle: Math.PI / 2, curl: 0 }),
  );
  const k = s.k;
  const signal = o.waves === false ? fig() : waves(v(F.x * k, F.y * k), ang, { radii: [12 * k, 20 * k, 28 * k], spread: 0.42, width: s.w * 0.8, color: s.o.color ?? palette.ink, seed: s.n() });
  const toS = toScene(c, s);
  return Object.assign(place(c, { dish, ribs: fig(ribsS), feed: fig(feedS), mount, shade, signal }), { feed: toS(F), aim: ang });
});
const s0 = (o: ObjOpts) => scale(o, 240);

/**
 * A mercury thermometer on a wooden backing board: the glass tube with its
 * bore, the bulb, the column at `level` (0..1, default 0.6), a scale of
 * ticks, two clips holding the tube, a hanging hole.
 * Parts: board, tube, scale, shade, mercury (accent-able).
 * Handles: `top` = scene point at the top of the column.
 */
export const thermometer = define({
  key: "thermometer", category: "machine", tr: "termometre", en: "thermometer",
  use: "a sensor, a measurement, a state variable, temperature (softmax temperature too)",
  parts: ["board", "tube", "scale", "shade", "mercury"],
}, (c: Vec, o: ObjOpts & { level?: number } = {}) => {
  const s = scale(o, 260);
  const lvl = Math.max(0, Math.min(1, o.level ?? 0.6));
  const bw = 15, bt = -50, bb = 48, th = 3;
  const boardO = [v(-bw, bb), v(-bw, bt + bw), ...ellipsePts(v(0, bt + bw), bw, bw, Math.PI, Math.PI * 2, 16).slice(1, -1), v(bw, bt + bw), v(bw, bb)];
  const arcTop = ellipsePts(v(0, bt + bw), bw, bw, Math.PI, Math.PI * 2, 24);
  const d = th * 0.6;
  const board = fig(
    seg(s, v(-bw, bb), v(-bw, bt + bw)), stroke(s, arcTop), seg(s, v(bw, bt + bw), v(bw, bb)), seg(s, v(-bw, bb), v(bw, bb)),
    // thickness on the right and below
    stroke(s, ellipsePts(v(d, bt + bw + d), bw, bw, Math.PI * 1.7, Math.PI * 2, 8), { width: s.w * 0.7 }),
    seg(s, v(bw + d, bt + bw + d), v(bw + d, bb + d), { width: s.w * 0.7 }), seg(s, v(-bw + d, bb + d), v(bw + d, bb + d), { width: s.w * 0.7 }),
    seg(s, v(bw, bb), v(bw + d, bb + d), { width: s.w * 0.6 }), seg(s, v(-bw, bb), v(-bw + d, bb + d), { width: s.w * 0.6 }),
    ring(s, v(0, bt + 7), 2.2, { width: s.w * 0.6 }),
  );
  const tx = 0, tw = 3.2, tTop = bt + 16, tBot = 30, bR = 6, bY = 34;
  const tube = fig(
    seg(s, v(tx - tw, tBot + 0.6), v(tx - tw, tTop), { width: s.w * 0.85 }), seg(s, v(tx + tw, tBot + 0.6), v(tx + tw, tTop), { width: s.w * 0.85 }),
    stroke(s, ellipsePts(v(tx, tTop), tw, tw, Math.PI, Math.PI * 2, 10), { width: s.w * 0.85 }),
    stroke(s, ellipsePts(v(tx, bY), bR, bR, -Math.PI / 2 + 0.55, Math.PI * 1.5 - 0.55, 30), { width: s.w * 0.9 }),
    seg(s, v(tx - 1, tTop + 2), v(tx - 1, tBot), { width: s.w * 0.3, alpha: 0.6 }), seg(s, v(tx + 1, tTop + 2), v(tx + 1, tBot), { width: s.w * 0.3, alpha: 0.6 }),
    // clips
    ...[tTop + 8, tBot - 4].flatMap((y) => segs(s, [v(tx - tw - 2, y - 1.6), v(tx + tw + 2, y - 1.6), v(tx + tw + 2, y + 1.6), v(tx - tw - 2, y + 1.6)], { width: s.w * 0.6 }, true)),
  );
  const ticks: Stroke[] = [];
  const y0 = tBot - 4, y1 = tTop + 6;
  for (let i = 0; i <= 30; i++) {
    const y = y0 + ((y1 - y0) * i) / 30;
    if (Math.abs(y - (tTop + 8)) < 2.2 || Math.abs(y - (tBot - 4)) < 2.2) continue;
    const L = i % 10 === 0 ? 6.5 : i % 5 === 0 ? 4.5 : 2.6;
    ticks.push(seg(s, v(-tw - 1.5, y), v(-tw - 1.5 - L, y), { width: s.w * (i % 5 === 0 ? 0.5 : 0.35) }));
    if (i % 10 === 0) ticks.push(seg(s, v(tw + 1.5, y), v(tw + 1.5 + L, y), { width: s.w * 0.5 }));
    else if (i % 5 === 0) ticks.push(seg(s, v(tw + 1.5, y), v(tw + 3.5, y), { width: s.w * 0.35 }));
  }
  const top = y0 + (y1 - y0) * lvl;
  const col = o.accent ?? s.o.color;
  const mercury = fig(
    seg(s, v(tx, bY - 2), v(tx, top), { width: s.k * 1.6, color: col, wobble: 0.05, taper: [0, 0] }),
    ...blot(s, v(tx + 0.3, bY + 0.3), bR - 1.3, { color: col }),
  );
  const shade = fig(
    shadeIn(s, and(insidePoly(boardO), (p) => p.x > 7), [-bw, bt, 2 * bw, bb - bt], { tone: (p) => (p.x - 7) / 9, spacing: 1.3, angle: Math.PI / 2, curl: 0 }),
    shadeIn(s, (p) => p.y > bb + 0.3 && p.y < bb + th * 0.6 - 0.2 && p.x > -bw + 1 && p.x < bw + 1.5, [-bw, bb, 2 * bw + 2, 3], { tone: 0.9, spacing: 0.5, angle: 0, curl: 0 }),
    shadeIn(s, (p) => p.x > bw && p.x < bw + th * 0.6 - 0.2 && p.y > bt + bw && p.y < bb + 1, [bw, bt, 3, bb - bt], { tone: 0.9, spacing: 0.6, angle: Math.PI / 2, curl: 0 }),
    // wood grain, faint
    ...[-10, -6, 9].map((x) => stroke(s, [v(x, bt + 20), v(x + 0.8, 0), v(x - 0.5, 30), v(x + 0.4, bb - 3)], { width: s.w * 0.3, alpha: 0.4 })),
  );
  return Object.assign(place(c, { board, tube, scale: fig(ticks), shade, mercury }), { top: toScene(c, s)(v(tx, top)) });
});

/**
 * A mechanical stopwatch: the round case with its domed rim and thickness,
 * the crown with a ring on top, a side pusher, a dial of 60 ticks and a small
 * minute sub-dial, and a seconds hand at `t` (0..1 of a turn, default 0.12).
 * The dial centre is the object's origin, so `hand.rotated(...)` (or a
 * rotation animation) turns the hand about the right point.
 * Parts: case, crown, dial, subdial, shade, hand (accent-able).
 */
export const stopwatch = define({
  key: "stopwatch", category: "machine", tr: "kronometre", en: "stopwatch",
  use: "time, speed, compute time, a deadline, timing an algorithm",
  parts: ["case", "crown", "dial", "subdial", "shade", "hand"],
}, (c: Vec, o: ObjOpts & { t?: number } = {}) => {
  const s = scale(o, 220);
  const R = 36, th = v(2.6, 2.4);
  const case_ = fig(
    ring(s, v(0, 0), R + 3.5, { width: s.w * 1.05 }),
    ring(s, v(0, 0), R, { width: s.w * 0.7 }),
    // the back edge showing at the lower right
    stroke(s, ellipsePts(th, R + 3.5, R + 3.5, -0.35, Math.PI * 0.85, 40), { width: s.w * 0.9 }),
  );
  const crown = fig(
    ...segs(s, [v(-3.2, -R - 3.3), v(-3.2, -R - 8), v(3.2, -R - 8), v(3.2, -R - 3.3)], { width: s.w * 0.85 }),
    ...segs(s, [v(-5.5, -R - 8), v(-5.5, -R - 14), v(5.5, -R - 14), v(5.5, -R - 8)], { width: s.w * 0.9 }),
    seg(s, v(-5.5, -R - 8), v(5.5, -R - 8), { width: s.w * 0.9 }),
    ...[-3.5, -1.5, 0.5, 2.5, 4.5].map((x) => seg(s, v(x - 0.5, -R - 13.3), v(x - 0.5, -R - 8.7), { width: s.w * 0.35 })),
    ellipse(s, v(0, -R - 20), 7, 6.5, { width: s.w * 0.9 }),
    ellipse(s, v(0, -R - 20), 4.8, 4.4, { width: s.w * 0.5 }),
    // the side pusher at about one o'clock
    ...(() => { const a = -Math.PI / 2 + 0.75, d = v(Math.cos(a), Math.sin(a)), n = v(-d.y, d.x); const P = (k: number, w: number) => v(d.x * k + n.x * w, d.y * k + n.y * w); return [...segs(s, [P(R + 3, -2.2), P(R + 7.5, -2.2), P(R + 7.5, 2.2), P(R + 3, 2.2)], { width: s.w * 0.8 }), ...segs(s, [P(R + 7.5, -3.4), P(R + 10, -3.4), P(R + 10, 3.4), P(R + 7.5, 3.4)], { width: s.w * 0.8 }, true)]; })(),
  );
  const dialS: Stroke[] = [];
  for (let i = 0; i < 60; i++) {
    const a = -Math.PI / 2 + (i / 60) * Math.PI * 2, L = i % 5 === 0 ? 5.5 : 2.6;
    dialS.push(seg(s, v(Math.cos(a) * (R - 2), Math.sin(a) * (R - 2)), v(Math.cos(a) * (R - 2 - L), Math.sin(a) * (R - 2 - L)), { width: s.w * (i % 5 === 0 ? 0.6 : 0.35) }));
  }
  dialS.push(ring(s, v(0, 0), R - 9.5, { width: s.w * 0.3, alpha: 0.6 }));
  const sc = v(0, 13), sr = 8.5;
  const subS: Stroke[] = [ring(s, sc, sr, { width: s.w * 0.55 })];
  for (let i = 0; i < 30; i++) { const a = -Math.PI / 2 + (i / 30) * Math.PI * 2, L = i % 5 === 0 ? 2.4 : 1.2; subS.push(seg(s, v(sc.x + Math.cos(a) * (sr - 0.6), sc.y + Math.sin(a) * (sr - 0.6)), v(sc.x + Math.cos(a) * (sr - 0.6 - L), sc.y + Math.sin(a) * (sr - 0.6 - L)), { width: s.w * 0.3 })); }
  const ma = -Math.PI / 2 + 0.9;
  subS.push(seg(s, sc, v(sc.x + Math.cos(ma) * (sr - 2), sc.y + Math.sin(ma) * (sr - 2)), { width: s.w * 0.5 }), ...blot(s, sc, 0.8));
  const t = o.t ?? 0.12, ha = -Math.PI / 2 + t * Math.PI * 2;
  const hd = v(Math.cos(ha), Math.sin(ha)), hn = v(-hd.y, hd.x);
  const col = o.accent ?? s.o.color;
  const hand = fig(
    stroke(s, [v(-hd.x * 9 + hn.x * 0.9, -hd.y * 9 + hn.y * 0.9), v(hd.x * (R - 4), hd.y * (R - 4)), v(-hd.x * 9 - hn.x * 0.9, -hd.y * 9 - hn.y * 0.9)], { width: s.w * 0.55, color: col }),
    ring(s, v(-hd.x * 7, -hd.y * 7), 1.6, { width: s.w * 0.5, color: col }),
    ...blot(s, v(0, 0), 1.6, { color: col }),
  );
  const shade = fig(
    // the rim: a ring, darker at the lower right
    shadeIn(s, (p) => { const r = Math.hypot(p.x, p.y); return r > R + 0.6 && r < R + 3; }, [-R - 4, -R - 4, 2 * R + 8, 2 * R + 8], { tone: (p) => 0.2 + 0.7 * Math.max(0, (p.x + p.y) / (R * 1.4)), spacing: 0.9, curl: 0 }),
    // the thickness crescent
    shadeIn(s, (p) => Math.hypot(p.x - th.x, p.y - th.y) < R + 3.3 && Math.hypot(p.x, p.y) > R + 3.8, [-R, -R, 2 * R + 8, 2 * R + 8], { tone: 1, spacing: 0.7, curl: 0 }),
    // the glass: a little tone at the lower right of the dial
    shadeIn(s, (p) => Math.hypot(p.x, p.y) < R - 9.8 && Math.hypot(p.x - sc.x, p.y - sc.y) > sr + 0.8 && p.x + p.y > 14, [-R, -R, 2 * R, 2 * R], { tone: (p) => (p.x + p.y - 14) / 40, spacing: 1.6, curl: 0.02 }),
    shadeIn(s, (p) => Math.abs(p.x) < 5 && p.y > -R - 13.6 && p.y < -R - 8.4 && p.x > 1, [0, -R - 14, 6, 6], { tone: 0.8, spacing: 0.7, angle: Math.PI / 2, curl: 0 }),
  );
  return place(c, { case: case_, crown, dial: fig(dialS), subdial: fig(subS), shade, hand });
});
