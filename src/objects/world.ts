// Objects: the world an agent lives in, and everyday things for metaphors.
// See README.md in this folder for the rules every object follows.
import {
  type Kit, type ObjOpts, type Stroke, type Vec, Figure, Group, add, and, blot, closedStroke, define, ellipse, ellipsePts, fig,
  groundShadow, insideEllipse, insidePoly, insideRect, lit, not, palette, place, polar, ring, rot, scale, seg, segs, shadeIn, stroke, v,
} from "./kit.ts";
import { inPoly } from "../geom.ts";

// ---------------------------------------------------------------- local helpers

const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const sub = (a: Vec, b: Vec) => v(a.x - b.x, a.y - b.y);

/** Cut away the parts of a figure's strokes that fall inside a design-space region. */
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

/** Split a polyline into the runs where `keep` holds (for hidden-line removal). */
function runs<T>(pts: T[], keep: (p: T) => boolean): T[][] {
  const out: T[][] = [];
  let cur: T[] = [];
  for (const p of pts) { if (keep(p)) cur.push(p); else { if (cur.length > 1) out.push(cur); cur = []; } }
  if (cur.length > 1) out.push(cur);
  return out;
}

/** Points along straight segments, every `step` design units (keeps jagged lines jagged under the spline). */
function dense(pts: Vec[], step = 1.5): Vec[] {
  const out: Vec[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
    for (let j = 0; j < n; j++) out.push(v(lerp(a.x, b.x, j / n), lerp(a.y, b.y, j / n)));
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Height of a polyline (sorted by x) at x. */
function yAt(line: Vec[], x: number): number {
  if (x <= line[0].x) return line[0].y;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1];
    if (x <= b.x) return lerp(a.y, b.y, (x - a.x) / (b.x - a.x || 1));
  }
  return line[line.length - 1].y;
}

/** Jagged ridge by midpoint displacement between control points. */
function jag(s: Kit, ctrl: Vec[], levels = 3, rough = 0.14): Vec[] {
  let pts = ctrl;
  for (let l = 0; l < levels; l++) {
    const nx: Vec[] = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      nx.push(v((a.x + b.x) / 2 + s.R.range(-0.15, 0.15) * L * rough, (a.y + b.y) / 2 + s.R.range(-1, 1) * L * rough), b);
    }
    pts = nx;
  }
  return pts;
}

const scene = (c: Vec, s: Kit, p: Vec) => v(c.x + p.x * s.k, c.y + p.y * s.k);

// ---------------------------------------------------------------- globe

/**
 * A terrestrial globe on a turned stand: the sphere with meridians and
 * parallels, continents suggested by hatching, a brass half-meridian and a
 * baluster foot. `spin` (radians) turns the earth on its axis (animate it by
 * remaking), `tilt` leans the axis (default 23.5 deg).
 * Parts: sphere, grid, land, shade, meridian, stand.
 */
export const globe = define({
  key: "globe", category: "world", tr: "küre", en: "globe",
  use: "the world, the environment an agent acts in, the whole planet, geography",
  parts: ["sphere", "grid", "land", "shade", "meridian", "stand"],
}, (c: Vec, o: ObjOpts & { spin?: number; tilt?: number } = {}) => {
  const s = scale(o, 260);
  const C = v(0, -10), r = 32, tau = o.tilt ?? 0.41, beta = 0.32, spin = (o.spin ?? 0) - 0.35;
  const cb = Math.cos(beta), sb = Math.sin(beta);
  const proj = (lat: number, lon: number) => {
    const L = lon + spin;
    const x = Math.cos(lat) * Math.sin(L), y = Math.sin(lat), z = Math.cos(lat) * Math.cos(L);
    const y2 = y * cb - z * sb, z2 = y * sb + z * cb;
    return { p: add(C, rot(v(x * r, -y2 * r), tau)), z: z2 };
  };
  const unproj = (p: Vec) => {
    const q = rot(sub(p, C), -tau);
    const x = q.x / r, y2 = -q.y / r, d = 1 - x * x - y2 * y2;
    if (d <= 0) return null;
    const z2 = Math.sqrt(d);
    const y = y2 * cb + z2 * sb, z = -y2 * sb + z2 * cb;
    let lon = Math.atan2(x, z) - spin;
    lon = ((lon + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
    return v((lon * 180) / Math.PI, (Math.asin(clamp(y, -1, 1)) * 180) / Math.PI);
  };
  const D = Math.PI / 180;
  const visible = (ll: Vec[]) => runs(ll.map((q) => proj(q.y * D, q.x * D)), (q) => q.z > 0.03).map((run) => run.map((q) => q.p));

  const sphere = fig(ring(s, C, r, { width: s.w * 1.05 }));
  const gridSt: Stroke[] = [];
  for (let lon = -180; lon < 180; lon += 30) {
    const ll = Array.from({ length: 61 }, (_, i) => v(lon, -90 + i * 3));
    for (const run of visible(ll)) gridSt.push(stroke(s, run, { width: s.w * 0.4, alpha: 0.7 }));
  }
  for (const lat of [-60, -30, 0, 30, 60]) {
    const ll = Array.from({ length: 121 }, (_, i) => v(-180 + i * 3, lat));
    for (const run of visible(ll)) gridSt.push(stroke(s, run, { width: s.w * (lat === 0 ? 0.6 : 0.4), alpha: lat === 0 ? 0.85 : 0.7 }));
  }
  const grid = new Figure(gridSt);

  // continents (lon, lat in degrees), rough but recognisable
  const P2 = (a: number[]) => a.reduce<Vec[]>((acc, _, i) => (i % 2 ? acc : [...acc, v(a[i], a[i + 1])]), []);
  const lands = [
    P2([-17, 21, -6, 35, 10, 37, 32, 31, 43, 12, 51, 11, 40, -15, 35, -25, 20, -35, 13, -20, 9, 4, -8, 5, -17, 14]),
    P2([-9, 37, -9, 44, -2, 48, 8, 54, 5, 62, 16, 70, 40, 68, 70, 73, 110, 77, 140, 72, 179, 68, 160, 60, 140, 50, 122, 40, 120, 30, 108, 20, 105, 10, 100, 2, 95, 15, 80, 8, 73, 20, 60, 25, 57, 20, 44, 12, 35, 30, 28, 37, 23, 36, 12, 44, 3, 42]),
    P2([-165, 65, -140, 70, -100, 72, -80, 72, -62, 58, -55, 50, -70, 43, -76, 35, -81, 25, -82, 30, -90, 29, -97, 26, -97, 18, -88, 15, -83, 9, -78, 8, -90, 14, -105, 20, -112, 30, -118, 34, -124, 40, -125, 48, -135, 58, -150, 60, -165, 60]),
    P2([-80, 9, -60, 10, -50, 0, -35, -5, -40, -22, -48, -27, -58, -38, -65, -45, -68, -55, -73, -50, -72, -30, -70, -18, -81, -5]),
    P2([114, -22, 130, -12, 142, -11, 145, -15, 153, -27, 147, -38, 138, -35, 130, -32, 115, -34]),
    P2([-50, 60, -30, 70, -20, 80, -60, 82, -70, 77]),
  ];
  const onLand = (p: Vec) => { const ll = unproj(p); return !!ll && lands.some((poly) => inPoly(ll, poly)); };
  const coast: Stroke[] = [];
  for (const poly of lands) {
    const ll = dense([...poly, poly[0]], 2.5);
    for (const run of visible(ll)) coast.push(stroke(s, run, { width: s.w * 0.5, alpha: 0.9 }));
  }
  const land = fig(...coast, shadeIn(s, onLand, [C.x - r, C.y - r, 2 * r, 2 * r], { tone: (p) => 0.6 + 0.4 * lit(C, r)(p), spacing: 1.05, angle: -Math.PI * 0.38 }));
  const shade = shadeIn(s, and(insideEllipse(C, r, r), not(onLand)), [C.x - r, C.y - r, 2 * r, 2 * r], { tone: (p) => lit(C, r)(p) - 0.42, spacing: 1.5, cross: true, curl: 0.12 });

  // brass half-meridian on the right, from pole to pole
  const a0 = -Math.PI / 2 + tau;
  const R1 = r + 2.5, R2 = r + 6;
  const meridian = fig(
    stroke(s, ellipsePts(C, R1, R1, a0, a0 + Math.PI, 40), { width: s.w * 0.7 }),
    stroke(s, ellipsePts(C, R2, R2, a0, a0 + Math.PI, 40), { width: s.w * 0.9 }),
    seg(s, add(C, polar(a0, R1)), add(C, polar(a0, R2)), { width: s.w * 0.7 }),
    seg(s, add(C, polar(a0 + Math.PI, R1)), add(C, polar(a0 + Math.PI, R2)), { width: s.w * 0.7 }),
    ...Array.from({ length: 17 }, (_, i) => { const a = a0 + ((i + 0.5) / 17) * Math.PI; return seg(s, add(C, polar(a, R1)), add(C, polar(a, R1 + 1.4)), { width: s.w * 0.3, alpha: 0.7 }); }),
    // axis pins at the poles
    seg(s, add(C, polar(a0, r * 0.97)), add(C, polar(a0, R1)), { width: s.w * 0.8 }),
    seg(s, add(C, polar(a0 + Math.PI, r * 0.97)), add(C, polar(a0 + Math.PI, R1)), { width: s.w * 0.8 }),
    ...blot(s, add(C, polar(a0, R2 + 1.2)), 1.3),
    shadeIn(s, (p) => { const d = Math.hypot(p.x - C.x, p.y - C.y), a = Math.atan2(p.y - C.y, p.x - C.x); return d > R1 && d < R2 && a > -0.2 && a < a0 + Math.PI - 0.1; }, [C.x, C.y - R2, R2, 2 * R2], { tone: 0.9, spacing: 1.1, angle: 0.3 }),
  );

  // turned stand
  const y0 = C.y + R2;
  const prof = [v(1.8, y0), v(2.2, y0 + 2), v(5, y0 + 4.5), v(2.4, y0 + 7.5), v(2.2, y0 + 10), v(3.6, y0 + 12.5), v(9, y0 + 15)];
  const fy = y0 + 15.5;
  const stand = fig(
    stroke(s, prof.map((p) => v(-p.x, p.y))), stroke(s, prof),
    ellipse(s, v(0, y0 + 4.5), 5, 1.2, { width: s.w * 0.5 }),
    ellipse(s, v(0, fy), 22, 4.2),
    seg(s, v(-22, fy), v(-22, fy + 3.5)), seg(s, v(22, fy), v(22, fy + 3.5)),
    stroke(s, ellipsePts(v(0, fy + 3.5), 22, 4.2, 0, Math.PI, 30)),
    shadeIn(s, (p) => p.x > 0.3 && p.y > y0 && p.y < y0 + 14.5 && p.x < yAt(prof.map((q) => v(q.y, q.x)), p.y) - 0.3, [0, y0, 10, 15], { tone: 0.85, spacing: 1.1 }),
    shadeIn(s, (p) => p.x > 2 && p.y > fy && ((p.x / 22) ** 2 + ((p.y - fy - 3.5) / 4.2) ** 2 < 1) && ((p.x / 22) ** 2 + ((p.y - fy) / 4.2) ** 2 > 1), [0, fy, 22, 8], { tone: (p) => 0.4 + p.x / 30, spacing: 1.1, angle: Math.PI / 2 }),
    groundShadow(s, v(10, fy + 5), 26, 2.4, { tone: (p) => 0.6 - Math.abs(p.x - 10) / 50 }),
  );
  return place(c, { sphere, grid, land, shade, meridian, stand });
});

// ---------------------------------------------------------------- mountains

/**
 * A mountain range in Leonardo's manner: a jagged front ridge with hatched
 * shadow faces and creases, a fainter range behind. `peaks` sets how many
 * summits (default 5). Handle: `tops` (scene coords of each summit).
 * Parts: far, ridge, creases, shade, ground.
 */
export const mountains = define({
  key: "mountains", category: "world", tr: "dağ silsilesi", en: "mountain range",
  use: "a landscape, an optimisation landscape with many local optima, the world out there",
  parts: ["far", "ridge", "creases", "shade", "ground"],
}, (c: Vec, o: ObjOpts & { peaks?: number } = {}) => {
  const s = scale(o, 200);
  const n = Math.max(1, Math.round(o.peaks ?? 5));
  const W = 26 + n * 17, base = 30;
  const tops: Vec[] = [], vals: Vec[] = [];
  const ctrl: Vec[] = [v(-W - 6, base)];
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0.5 : i / (n - 1);
    const x = -W + ((i + 0.5) * 2 * W) / n + s.R.range(-5, 5);
    const y = -12 - 22 * Math.sin(Math.PI * (0.2 + 0.6 * t)) - s.R.range(0, 22);
    if (i > 0) {
      const vx = lerp(tops[i - 1].x, x, s.R.range(0.4, 0.6)); const vy = Math.max(tops[i - 1].y, y) + s.R.range(10, 24);
      vals.push(v(vx, vy));
      // a shoulder on the way down to the valley, sometimes
      if (s.R() < 0.6) ctrl.push(v(lerp(tops[i - 1].x, vx, 0.55), lerp(tops[i - 1].y, vy, 0.4) - s.R.range(0, 4)));
      ctrl.push(v(vx, vy));
    }
    tops.push(v(x, y)); ctrl.push(v(x, y));
  }
  ctrl.push(v(W + 6, base));
  // shoulders so the outer slopes are not straight
  ctrl.splice(1, 0, v(lerp(-W - 6, tops[0].x, 0.5), lerp(base, tops[0].y, 0.45) + s.R.range(-2, 4)));
  ctrl.splice(ctrl.length - 1, 0, v(lerp(W + 6, tops[n - 1].x, 0.5), lerp(base, tops[n - 1].y, 0.45) + s.R.range(-2, 4)));
  const line = jag(s, ctrl, 4, 0.11);
  const ridge = fig(stroke(s, dense(line, 1.2), { width: s.w * 1.05, wobble: 0.2 }));
  const body = [...line, v(W + 6, base + 2), v(-W - 6, base + 2)];

  // far range: only where it rises above the front ridge
  const farCtrl: Vec[] = [v(-W - 2, base - 26), v(-W + 4, -6 - s.R.range(4, 14))];
  vals.forEach((vv, i) => { farCtrl.push(v(lerp(tops[i].x, vv.x, 0.6), vv.y - 2), v(vv.x + s.R.range(-3, 3), vv.y - s.R.range(14, 24)), v(lerp(vv.x, tops[i + 1].x, 0.4), vv.y - 2)); });
  farCtrl.push(v(W - 4, -6 - s.R.range(4, 14)), v(W + 2, base - 26));
  const farLine = dense(jag(s, farCtrl, 3, 0.1), 1);
  const far = new Figure(runs(farLine, (p) => p.y < yAt(line, p.x) - 1.2).filter((r) => r.length > 3).map((r) => stroke(s, r, { width: s.w * 0.55, color: s.o.color ?? palette.faded, alpha: 0.85 })));

  // shadow faces: right of each summit's spine, left of the valley that follows
  const spines = tops.map((t) => ({ t, sl: s.R.range(0.05, 0.4) }));
  const right = (i: number) => (i < n - 1 ? vals[i] : v(W + 6, base));
  const inShadow = (p: Vec) => spines.some(({ t, sl }, i) => {
    const vv = right(i);
    return p.y > t.y && p.x > t.x + (p.y - t.y) * sl && p.x < vv.x + (p.y - vv.y) * 0.25;
  });
  const shadeTone = (p: Vec) => { const h = (p.y - yAt(line, p.x)); return clamp(0.95 - h / 70); };
  const shade = fig(
    shadeIn(s, and(insidePoly(body), inShadow), [-W - 6, -60, 2 * W + 12, 92], { tone: shadeTone, spacing: 1.5, cross: true, angle: -Math.PI * 0.36 }),
    shadeIn(s, and(insidePoly(body), not(inShadow), (p) => p.y - yAt(line, p.x) > 6), [-W - 6, -60, 2 * W + 12, 92], { tone: (p) => clamp((p.y - 8) / 30) * 0.3, spacing: 1.8, angle: -Math.PI * 0.25 }),
  );
  const cr: Stroke[] = [];
  // creases from the lesser summits along the ridge
  for (let i = 3; i < line.length - 3; i++) {
    const p = line[i];
    if (p.y < line[i - 1].y && p.y < line[i + 1].y && p.y < line[i - 3].y && p.y < line[i + 3].y && base - p.y > 18 && !tops.some((t) => Math.abs(t.x - p.x) < 4)) {
      const L = (base - p.y) * s.R.range(0.2, 0.4);
      cr.push(stroke(s, jag(s, [p, v(p.x + s.R.range(-0.1, 0.35) * L, p.y + L)], 2, 0.15), { width: s.w * 0.4, alpha: 0.7 }));
    }
  }
  spines.forEach(({ t, sl }) => {
    const L = (base - t.y) * s.R.range(0.45, 0.7);
    const pts = jag(s, [v(t.x, t.y), v(t.x + sl * L, t.y + L)], 2, 0.12);
    cr.push(stroke(s, pts, { width: s.w * 0.55 }));
    const L2 = L * 0.55, side = -1;
    cr.push(stroke(s, jag(s, [v(t.x - 1, t.y + 6), v(t.x + side * L2 * 0.5, t.y + 6 + L2)], 2, 0.15), { width: s.w * 0.4, alpha: 0.75 }));
  });
  const creases = new Figure(cr);
  const ground = fig(
    stroke(s, [v(-W - 12, base + 2), v(-W * 0.4, base + 3.5), v(W * 0.3, base + 2.2), v(W + 12, base + 3)], { width: s.w * 0.6 }),
    stroke(s, [v(-W * 0.6, base + 7), v(W * 0.1, base + 7.8), v(W * 0.7, base + 6.8)], { width: s.w * 0.35, alpha: 0.6 }),
  );
  return Object.assign(place(c, { far, ridge, creases, shade, ground }), { tops: tops.map((p) => scene(c, s, p)) });
});

/**
 * One mountain with a switchback path climbing to its summit and a small
 * flag at the top (the accent). Handles: `path` (scene points from the foot
 * to the summit, for an animated climber), `summit` (scene point).
 * Parts: mountain, rocks, shade, path, flag.
 */
export const summit = define({
  key: "mountain-path", category: "world", tr: "zirveye giden yol", en: "mountain with a path",
  use: "a goal and the path to it, planning, hill climbing, progress",
  parts: ["mountain", "rocks", "shade", "path", "flag"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 240);
  const top = v(-2, -38), base = 44;
  const ctrl = [v(-66, base), v(-46, 24), v(-34, 14), v(-22, -6), v(-14, -14), v(-8, -30), top, v(6, -32), v(14, -22), v(22, -18), v(34, 2), v(48, 18), v(66, base)];
  const line = jag(s, ctrl, 2, 0.1);
  line[0] = ctrl[0]; line[line.length - 1] = ctrl[ctrl.length - 1];
  const body = [...line];
  const mountain = fig(
    stroke(s, dense(line, 1.2), { width: s.w * 1.05, wobble: 0.2 }),
    stroke(s, [v(-74, base + 0.5), v(-30, base + 1.5), v(20, base + 0.8), v(74, base + 1.2)], { width: s.w * 0.6 }),
  );
  const halfW = (y: number) => (y - top.y) / (base - top.y);
  // the switchback path: zig-zags that narrow towards the top
  const pts: Vec[] = [v(-30, base + 1)];
  const levels = 7;
  for (let i = 1; i <= levels; i++) {
    const y = lerp(base - 2, top.y + 7, i / levels);
    const side = i % 2 ? 1 : -1;
    pts.push(v(top.x + side * 40 * halfW(y) * 0.72 + s.R.range(-2, 2), y));
  }
  pts.push(v(top.x + 1, top.y + 1));
  const pathPts = pts;
  // straight legs with rounded turns, then cut into a dashed footpath
  const legs: Vec[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i]; legs.push(v(lerp(a.x, b.x, 0.2), lerp(a.y, b.y, 0.2)), v(lerp(a.x, b.x, 0.8), lerp(a.y, b.y, 0.8)), b); }
  const trail = dense(legs, 0.6);
  const trailSm = trail.map((p, i) => { const q = trail.slice(Math.max(0, i - 3), i + 4); return v(q.reduce((a, b) => a + b.x, 0) / q.length, q.reduce((a, b) => a + b.y, 0) / q.length); });
  const dashes: Stroke[] = [];
  for (let i = 0; i < trailSm.length - 4; i += 7) dashes.push(stroke(s, trailSm.slice(i, i + 5), { width: s.w * 0.8, wobble: 0.15 }));
  const nearPath = (p: Vec) => trailSm.some((q) => Math.abs(q.x - p.x) < 2.6 && Math.abs(q.y - p.y) < 2.6);
  const path = new Figure(dashes);
  // spine and crags
  const crag: Stroke[] = [
    stroke(s, jag(s, [top, v(10, 2), v(18, 30)], 2, 0.1), { width: s.w * 0.55 }),
    stroke(s, jag(s, [v(-14, -14), v(-10, 8)], 2, 0.15), { width: s.w * 0.45, alpha: 0.8 }),
    stroke(s, jag(s, [v(22, -18), v(30, 12)], 2, 0.15), { width: s.w * 0.45, alpha: 0.8 }),
  ];
  const boulder = (x: number, y: number, r: number) => {
    const b = [v(x - r, y), v(x - r * 0.7, y - r * 0.8), v(x + r * 0.2, y - r), v(x + r, y - r * 0.3), v(x + r * 1.1, y)];
    return [stroke(s, b, { width: s.w * 0.7 }), shadeIn(s, insidePoly([...b, v(x - r, y)]), [x - r, y - r, 2.2 * r, r], { tone: (p) => (p.x - x) / r + 0.4, spacing: 1.1 })];
  };
  const rocks = fig(...crag, ...boulder(-54, base, 7), ...boulder(-45, base, 4), ...boulder(50, base, 6.5), ...boulder(60, base, 3.5));
  const spine = (y: number) => lerp(top.x, 18, (y - top.y) / (base - top.y + 0.01));
  const shade = fig(
    shadeIn(s, and(insidePoly(body), (p) => p.x > spine(p.y), not(nearPath)), [-66, -40, 132, 86], { tone: (p) => clamp(1 - (p.y - top.y) / 110), spacing: 1.4, angle: -Math.PI * 0.4 }),
    shadeIn(s, and(insidePoly(body), (p) => p.x > spine(p.y) + 3 && p.y < 0, not(nearPath)), [-66, -40, 132, 86], { tone: (p) => clamp(0.9 - (p.y - top.y) / 50), spacing: 1.6, angle: -Math.PI * 0.12 }),
    shadeIn(s, and(insidePoly(body), (p) => p.x < spine(p.y) - 4 && p.y > 10, not(nearPath)), [-66, -40, 132, 86], { tone: (p) => clamp((p.y - 10) / 40) * 0.3, spacing: 2 }),
  );
  const ft = v(top.x, top.y - 1.5);
  const flag = fig(
    seg(s, ft, v(ft.x, ft.y - 13), { width: s.w * 0.7 }),
    closedStroke(s, [v(ft.x, ft.y - 13), v(ft.x + 10, ft.y - 10.5), v(ft.x, ft.y - 8)], { width: s.w * 0.6, color: o.accent ?? palette.red }),
    shadeIn(s, insidePoly([v(ft.x, ft.y - 13), v(ft.x + 10, ft.y - 10.5), v(ft.x, ft.y - 8)]), [ft.x, ft.y - 13, 10, 5], { tone: 1, spacing: 0.9, color: o.accent ?? palette.red }),
  );
  return Object.assign(place(c, { mountain, rocks, shade, path, flag }), { path: pathPts.map((p) => scene(c, s, p)), summit: scene(c, s, top) });
});

// ---------------------------------------------------------------- tree

/**
 * An oak: a flared trunk that forks into branches, under a broad canopy of
 * leafy lobes hatched darker on the lower right. `bare: true` shows only the
 * branching skeleton (a tree as a data structure, a winter tree); `depth`
 * (default 5) sets how many times the branches fork.
 * Parts: trunk, branches, canopy, shade, ground.
 */
export const tree = define({
  key: "tree", category: "world", tr: "meşe ağacı", en: "oak tree",
  use: "growth, branching (search trees), nature, roots and fruits of an idea",
  parts: ["ground", "trunk", "branches", "canopy", "shade"],
}, (c: Vec, o: ObjOpts & { bare?: boolean; depth?: number } = {}) => {
  const s = scale(o, 260);
  const depth = Math.max(1, Math.min(7, o.depth ?? 5));
  const bare = !!o.bare;
  const gy = 46, fork = v(1, 16);
  // trunk: two flared edges with roots
  const tl = [v(-11, gy), v(-6, gy - 4), v(-5, 30), v(-4.5, 16), v(-5, fork.y)];
  const tr = [v(13, gy), v(7, gy - 4), v(5.5, 30), v(5, 16), v(6, fork.y)];
  const trunkPoly = [...tl, ...tr.slice().reverse()];
  const trunk = fig(
    stroke(s, tl), stroke(s, tr),
    stroke(s, [v(-6, gy - 3), v(-14, gy - 0.5), v(-19, gy + 0.5)], { width: s.w * 0.7 }),
    stroke(s, [v(7, gy - 3), v(16, gy - 1), v(22, gy + 0.5)], { width: s.w * 0.7 }),
    stroke(s, [v(-1, 40), v(0, 28), v(-1.5, 18)], { width: s.w * 0.35, alpha: 0.6 }),
    stroke(s, [v(2, 36), v(2.5, 24)], { width: s.w * 0.35, alpha: 0.6 }),
  );
  // branches: tapered ribbons that fork
  const br: Stroke[] = [];
  const tips: Vec[] = [];
  const grow = (p: Vec, ang: number, L: number, w: number, d: number) => {
    const bend = s.R.range(-0.15, 0.15);
    const mid = add(p, polar(ang + bend, L * 0.5));
    const end = add(mid, polar(ang - bend * 0.5, L * 0.5));
    if (w > 1.6) {
      const nrm = (a: number) => polar(a + Math.PI / 2, 1);
      const off = (q: Vec, k: number, a: number) => add(q, v(nrm(a).x * k, nrm(a).y * k));
      br.push(stroke(s, [off(p, w / 2, ang), off(mid, w * 0.42, ang), off(end, w * 0.36, ang)], { width: s.w * 0.75 }));
      br.push(stroke(s, [off(p, -w / 2, ang), off(mid, -w * 0.42, ang), off(end, -w * 0.36, ang)], { width: s.w * 0.75 }));
    } else br.push(stroke(s, [p, mid, end], { width: s.w * Math.max(0.35, w * 0.45) }));
    if (d <= 1) { tips.push(end); return; }
    const k = s.R() < 0.3 && d > 2 ? 3 : 2;
    for (let i = 0; i < k; i++) {
      const spread = k === 2 ? (i ? 1 : -1) * s.R.range(0.3, 0.55) : (i - 1) * 0.55;
      grow(end, ang + spread + s.R.range(-0.1, 0.1) - (ang + Math.PI / 2) * 0.15, L * s.R.range(0.68, 0.8), w * 0.68, d - 1);
    }
  };
  const sum = Array.from({ length: depth }, (_, i) => 0.74 ** i).reduce((a, b) => a + b, 0);
  const L = 64 / sum;
  grow(v(fork.x - 2.6, fork.y), -Math.PI / 2 - 0.45, L * 1.05, 5.4, depth);
  grow(v(fork.x + 2.8, fork.y), -Math.PI / 2 + 0.4, L, 5.8, depth);
  grow(v(fork.x, fork.y - 4), -Math.PI / 2 + 0.05, L * 0.85, 3.4, Math.max(1, depth - 1));
  let branches = new Figure(br);

  // canopy: leafy lobes on the branch tips and inside the crown
  const lobes: { c: Vec; r: number; ph: number }[] = [];
  const crown = { c: v(0, -23), rx: 50, ry: 30 };
  if (!bare) {
    for (let i = 0; i < 64; i++) {
      const a = s.R.range(0, Math.PI * 2), d = Math.sqrt(s.R());
      const p = v(crown.c.x + Math.cos(a) * d * (crown.rx - 9), crown.c.y + Math.sin(a) * d * (crown.ry - 8));
      lobes.push({ c: p, r: s.R.range(7, 10), ph: s.R.range(0, 6) });
    }
    lobes.sort((a, b) => a.c.y + a.c.x * 0.2 - (b.c.y + b.c.x * 0.2));
  }
  const rad = (l: { r: number; ph: number }, a: number) => l.r * (1 + 0.08 * Math.sin(7 * a + l.ph) + 0.04 * Math.sin(13 * a + l.ph * 2));
  const inLobe = (l: (typeof lobes)[number], p: Vec, m = 0) => Math.hypot(p.x - l.c.x, p.y - l.c.y) < rad(l, Math.atan2(p.y - l.c.y, p.x - l.c.x)) - m;
  const inCanopy = (p: Vec) => lobes.some((l) => inLobe(l, p));
  const outline: Stroke[] = [], inner: Stroke[] = [];
  lobes.forEach((l, i) => {
    const ring2 = Array.from({ length: 61 }, (_, j) => { const a = (j / 60) * Math.PI * 2; return { a, p: add(l.c, polar(a, rad(l, a))) }; });
    // outer silhouette: points not inside any other lobe
    for (const run of runs(ring2, (q) => !lobes.some((m, k) => k !== i && inLobe(m, q.p, 0.3)))) if (run.length > 2) outline.push(stroke(s, run.map((q) => q.p), { width: s.w * 0.8, wobble: 0.35 }));
    // inner clumps: lower-right arc of this lobe, where no lobe in front hides it
    for (const run of runs(ring2, (q) => q.a > -0.3 && q.a < 2.4 && inCanopy(q.p) && !lobes.some((m, k) => k > i && inLobe(m, q.p, 0.3)))) if (run.length > 5) inner.push(stroke(s, run.map((q) => q.p), { width: s.w * 0.42, alpha: 0.8 }));
  });
  const canopy = new Figure([...outline, ...inner]);
  if (!bare) branches = clip(s, branches, (p) => inCanopy(p) || p.y < crown.c.y + 6);

  // each clump is hatched on its own lower right, darker towards the crown's shadow side
  const canopyShade = fig(...lobes.map((l, i) => shadeIn(s, (p) => inLobe(l, p) && !lobes.some((m, k) => k > i && inLobe(m, p)), [l.c.x - l.r * 1.15, l.c.y - l.r * 1.15, l.r * 2.3, l.r * 2.3], {
    tone: (p) => 0.7 * lit(l.c, l.r)(p) + 0.7 * lit(crown.c, 46)(p) - 0.18, spacing: 1.2, cross: true, curl: 0.2,
  })));
  const shade = fig(
    canopyShade,
    shadeIn(s, and(insidePoly(trunkPoly), (p) => p.x > 0.5), [0, fork.y, 14, gy - fork.y], { tone: (p) => 0.5 + p.x / 10, spacing: 1.1, angle: Math.PI * 0.45 }),
  );
  const ground = fig(
    stroke(s, [v(-40, gy + 1), v(-14, gy + 1.5), v(20, gy + 0.8), v(46, gy + 1.4)], { width: s.w * 0.6 }),
    groundShadow(s, v(14, gy + 2.5), 30, 2.6, { tone: (p) => 0.7 - Math.abs(p.x - 14) / 45 }),
  );
  return place(c, { ground, trunk, branches, canopy, shade });
});

// ---------------------------------------------------------------- house

/**
 * A cottage in three-quarter view: a gabled front with a door, a side wall
 * receding to the right with two windows, a tiled roof and a chimney with a
 * wisp of smoke. `smoke: false` removes the smoke.
 * Parts: walls, roof, door, windows, chimney, shade, smoke.
 */
export const house = define({
  key: "house", category: "world", tr: "ev", en: "house",
  use: "home, a state an agent wants to reach, shelter, a world model of a place",
  parts: ["walls", "roof", "chimney", "door", "windows", "shade", "smoke"],
}, (c: Vec, o: ObjOpts & { smoke?: boolean } = {}) => {
  const s = scale(o, 240);
  // front gable wall x -44..-6, eaves y 0, ground y 40; side wall recedes up-right
  const F0 = v(-44, 40), F1 = v(-6, 40), F2 = v(-6, 2), F3 = v(-44, 2), G = v(-25, -22);
  const dx = 46, dy = -12; // receding direction
  const S1 = v(F1.x + dx, F1.y + dy), S2 = v(F2.x + dx, F2.y + dy);
  const walls = fig(
    ...segs(s, [F3, F0, F1, F2]),
    ...segs(s, [F1, S1, S2]),
    seg(s, F3, F2, { width: s.w * 0.5, alpha: 0.7 }),
    stroke(s, [v(-58, 40.8), v(-30, 41.2), v(-6, 40.6)], { width: s.w * 0.55, alpha: 0.8 }),
    stroke(s, [v(F1.x + dx, F1.y + dy + 0.6), v(F1.x + dx + 10, F1.y + dy + 1), v(F1.x + dx + 18, F1.y + dy + 0.4)], { width: s.w * 0.55, alpha: 0.8 }),
  );
  // roof with overhang
  const e = 3.5;
  const R0 = v(F3.x - e, F3.y + e * 0.9), R1 = v(G.x, G.y - 2.5), R2 = v(F2.x + e * 0.6, F2.y + e * 0.9);
  const R3 = v(R1.x + dx + 4, R1.y + dy - 1), R4 = v(R2.x + dx + 4, R2.y + dy - 1);
  const roofPlane = [R1, R3, R4, R2];
  const tiles: Stroke[] = [];
  const rp = (t: number, u: number) => v(lerp(lerp(R1.x, R3.x, t), lerp(R2.x, R4.x, t), u), lerp(lerp(R1.y, R3.y, t), lerp(R2.y, R4.y, t), u));
  const rows = 7;
  for (let i = 1; i <= rows; i++) {
    const u = i / rows;
    if (i < rows) tiles.push(seg(s, rp(0, u), rp(1, u), { width: s.w * 0.4, alpha: 0.75 }));
    for (let t = (i % 2 ? 0.5 : 0) / 13; t < 1; t += 1 / 13) if (t > 0.02) tiles.push(seg(s, rp(t, u - 1 / rows + 0.02), rp(t, u - 0.01), { width: s.w * 0.3, alpha: 0.5 }));
  }
  const roof = fig(
    ...segs(s, [R0, R1, R2]), ...segs(s, [R1, R3, R4, R2]),
    seg(s, v(R0.x, R0.y), v(R0.x + 1.5, R0.y + 2.4), { width: s.w * 0.6 }),
    seg(s, R2, v(R2.x, R2.y + 2.4), { width: s.w * 0.6 }), seg(s, R4, v(R4.x, R4.y + 2.4), { width: s.w * 0.6 }),
    seg(s, v(R2.x, R2.y + 2.4), v(R4.x, R4.y + 2.4), { width: s.w * 0.6 }),
    ...tiles,
  );
  // chimney on the roof plane
  const ch = (t: number, u: number) => v(lerp(lerp(R1.x, R3.x, t), lerp(R2.x, R4.x, t), u), lerp(lerp(R1.y, R3.y, t), lerp(R2.y, R4.y, t), u));
  const cb0 = ch(0.62, 0.22), cb1 = v(cb0.x + 6, cb0.y - 1.5), cb2 = ch(0.78, 0.02);
  const cTop = -40;
  const chimney = fig(
    seg(s, cb0, v(cb0.x, cTop)), seg(s, v(cb0.x + 6, cb1.y), v(cb0.x + 6, cTop - 1.5)), seg(s, v(cb2.x + 6, cb2.y), v(cb2.x + 6, cTop - 3)),
    ...segs(s, [v(cb0.x - 1, cTop), v(cb0.x + 6, cTop - 1.5), v(cb2.x + 7, cTop - 3)]),
    seg(s, v(cb0.x - 1, cTop), v(cb0.x + 2, cTop - 2.5), { width: s.w * 0.6 }), seg(s, v(cb0.x + 2, cTop - 2.5), v(cb2.x + 7, cTop - 3), { width: s.w * 0.6 }),
    shadeIn(s, insidePoly([v(cb0.x + 6, cTop - 1.5), v(cb2.x + 6, cTop - 3), v(cb2.x + 6, cb2.y), v(cb0.x + 6, cb1.y)]), [cb0.x + 6, cTop - 4, 10, 16], { tone: 0.95, spacing: 1, angle: Math.PI / 2 }),
  );
  // door with arched top and a knob
  const door = fig(
    stroke(s, [v(-30, 40), v(-30, 22), ...ellipsePts(v(-25, 22), 5, 5, Math.PI, Math.PI * 2, 12).slice(1, -1), v(-20, 22), v(-20, 40)]),
    seg(s, v(-25, 17.5), v(-25, 40), { width: s.w * 0.35, alpha: 0.6 }),
    ...blot(s, v(-22, 31), 0.7),
    seg(s, v(-32, 40), v(-18, 40), { width: s.w * 0.7 }),
    shadeIn(s, and(insideRect(-30, 17, 10, 23), (p) => p.y > 22 || Math.hypot(p.x + 25, p.y - 22) < 5), [-30, 17, 10, 23], { tone: (p) => 0.45 + (p.x + 30) / 20, spacing: 1.2 }),
  );
  // two windows on the side wall (parallelograms with mullions)
  const win = (t: number) => {
    const u = (a: number, b: number) => v(F1.x + dx * a, lerp(F1.y, F2.y, b) + dy * a);
    const A = u(t, 0.78), B = u(t + 0.2, 0.78), C2 = u(t + 0.2, 0.28), D = u(t, 0.28);
    const mid = (p: Vec, q: Vec) => v((p.x + q.x) / 2, (p.y + q.y) / 2);
    return [
      ...segs(s, [A, B, C2, D], { width: s.w * 0.8 }, true),
      seg(s, mid(A, B), mid(D, C2), { width: s.w * 0.45 }), seg(s, mid(A, D), mid(B, C2), { width: s.w * 0.45 }),
      seg(s, v(A.x - 1, A.y + 1.2), v(B.x + 1, B.y + 1.2), { width: s.w * 0.6 }),
      shadeIn(s, insidePoly([A, B, C2, D]), [A.x, C2.y - 2, B.x - A.x, A.y - C2.y + 4], { tone: 0.95, spacing: 1, cross: true }),
    ];
  };
  const windows = fig(...win(0.15), ...win(0.6), ...segs(s, [v(-39, 8), v(-35, 8), v(-35, 13), v(-39, 13)], { width: s.w * 0.6 }, true));
  const shade = fig(
    shadeIn(s, and(insidePoly([F1, S1, S2, F2]), (p) => p.y > -20), [F1.x, S2.y, dx, F1.y - S2.y], { tone: (p) => 0.5 + 0.25 * clamp((p.y - S2.y) / 40), spacing: 1.5, angle: -Math.PI * 0.3, curl: 0 }),
    shadeIn(s, insidePoly([F3, G, F2]), [F3.x, G.y, 38, 25], { tone: (p) => 0.35 + (p.x + 44) / 100, spacing: 1.8 }),
    shadeIn(s, insidePoly([v(F2.x + 1, F2.y), v(S2.x, S2.y), v(S2.x, S2.y + 5), v(F2.x + 1, F2.y + 5)]), [F2.x, S2.y, dx, 18], { tone: 1, spacing: 1, cross: true }),
  );
  const sx = cb0.x + 3, sy = cTop - 3;
  const smoke = o.smoke === false ? new Figure([]) : fig(
    stroke(s, [v(sx, sy), v(sx - 2, sy - 5), v(sx + 2, sy - 10), v(sx - 1, sy - 14), v(sx + 5, sy - 18), v(sx + 12, sy - 19)], { width: s.w * 0.5, alpha: 0.7 }),
    stroke(s, [v(sx + 2, sy - 1), v(sx + 1, sy - 6), v(sx + 5, sy - 11), v(sx + 9, sy - 13)], { width: s.w * 0.4, alpha: 0.55 }),
  );
  return place(c, { walls, roof, chimney, door, windows, shade, smoke });
});

// ---------------------------------------------------------------- bridge

/**
 * A stone arch bridge over still water: wedge-shaped voussoirs round each
 * arch, coursed masonry, a parapet, and the arches reflected below.
 * `arches` (1..4, default 3). Parts: deck, arches, stones, shade, water.
 */
export const bridge = define({
  key: "bridge", category: "world", tr: "taş köprü", en: "stone bridge",
  use: "bridging two ideas, connecting, crossing a gap, transfer",
  parts: ["deck", "arches", "stones", "shade", "water"],
}, (c: Vec, o: ObjOpts & { arches?: number } = {}) => {
  const s = scale(o, 180);
  const n = Math.max(1, Math.min(4, Math.round(o.arches ?? 3)));
  const span = 34, pier = 9, W = (n * span + (n - 1) * pier) / 2 + 14;
  const top = -24, deckY = -14, wl = 22; // parapet top, road line, water line
  const centres = Array.from({ length: n }, (_, i) => -W + 14 + span / 2 + i * (span + pier));
  const rise = (i: number) => (n > 1 && (i === 0 || i === n - 1) ? 0.85 : 1);
  const archR = span / 2;
  const springY = 10;
  const inArch = (p: Vec) => centres.some((x, i) => { const ry = archR * rise(i) + (springY - deckY) * 0; return p.y > springY - ry && ((p.x - x) / archR) ** 2 + ((p.y - springY) / (archR * rise(i) * 1.2)) ** 2 < 1 || (Math.abs(p.x - x) < archR && p.y > springY); });
  const deck = fig(
    stroke(s, [v(-W - 10, deckY + 4), v(-W, deckY), v(W, deckY), v(W + 10, deckY + 4)], { width: s.w }),
    seg(s, v(-W, top), v(W, top)),
    seg(s, v(-W, top), v(-W, deckY)), seg(s, v(W, top), v(W, deckY)),
    seg(s, v(-W, deckY + 2.5), v(W, deckY + 2.5), { width: s.w * 0.5, alpha: 0.7 }),
    // the banks
    stroke(s, [v(-W - 10, deckY + 4), v(-W - 4, 8), v(-W + 2, wl)], { width: s.w * 0.8 }),
    stroke(s, [v(W + 10, deckY + 4), v(W + 4, 8), v(W - 2, wl)], { width: s.w * 0.8 }),
  );
  const ry = (i: number) => archR * rise(i) * 1.2;
  const arches = fig(...centres.flatMap((x, i) => [
    stroke(s, [v(x - archR, wl), ...ellipsePts(v(x, springY), archR, ry(i), Math.PI, Math.PI * 2, 30), v(x + archR, wl)]),
    stroke(s, ellipsePts(v(x, springY), archR + 4, ry(i) + 4, Math.PI + 0.05, Math.PI * 2 - 0.05, 30), { width: s.w * 0.55 }),
  ]));
  const st: Stroke[] = [];
  centres.forEach((x, i) => {
    const k = 13;
    for (let j = 1; j < k; j++) {
      const a = Math.PI + (j / k) * Math.PI;
      st.push(seg(s, v(x + Math.cos(a) * archR, springY + Math.sin(a) * ry(i)), v(x + Math.cos(a) * (archR + 4), springY + Math.sin(a) * (ry(i) + 4)), { width: s.w * 0.45 }));
    }
  });
  // coursed masonry on the spandrels
  const archRing = (p: Vec) => centres.some((x, i) => ((p.x - x) / (archR + 5)) ** 2 + ((p.y - springY) / (ry(i) + 5)) ** 2 < 1 || (Math.abs(p.x - x) < archR && p.y > springY));
  for (let y = deckY + 6; y < wl; y += 5) {
    const xs: number[] = [];
    for (let x = -W + 1; x < W; x += 0.5) xs.push(x);
    for (const run of runs(xs.map((x) => v(x, y)), (p) => !archRing(p))) if (run.length > 6) {
      st.push(seg(s, run[0], run[run.length - 1], { width: s.w * 0.3, alpha: 0.55 }));
    }
    const off = ((y - deckY) / 5) % 2 ? 0 : 4;
    for (let x = -W + 3 + off; x < W - 2; x += 8 + s.R.range(-1, 1)) if (!archRing(v(x, y + 2.5)) && y + 5 < wl + 1) st.push(seg(s, v(x, y), v(x, y + 5), { width: s.w * 0.3, alpha: 0.55 }));
  }
  for (let x = -W + 6; x < W - 2; x += 9) st.push(seg(s, v(x, top), v(x, deckY), { width: s.w * 0.3, alpha: 0.5 }));
  const stones = new Figure(st);
  const shade = fig(
    // inside of each arch (the soffit) is dark on its right
    shadeIn(s, (p) => centres.some((x, i) => p.y < wl && ((p.x - x) / archR) ** 2 + ((p.y - springY) / ry(i)) ** 2 < 1 && p.x > x - archR * 0.2 || (Math.abs(p.x - x) < archR && p.y > springY && p.y < wl && p.x > x - archR * 0.6)), [-W, -20, 2 * W, 44], { tone: (p) => 0.55 + 0.4 * clamp((p.y - 0) / 20), spacing: 1.3, cross: true }),
    shadeIn(s, and(insideRect(-W, deckY, 2 * W, wl - deckY), not(archRing)), [-W, deckY, 2 * W, wl - deckY], { tone: (p) => 0.15 + 0.35 * clamp((p.y - deckY) / 36), spacing: 2 }),
  );
  void inArch;
  const wv: Stroke[] = [seg(s, v(-W - 14, wl), v(W + 14, wl), { width: s.w * 0.7 })];
  // reflections: broken horizontal strokes echoing the arches
  for (let y = wl + 2.5; y < wl + 18; y += 2.2) {
    const t = (y - wl) / 18;
    centres.forEach((x, i) => {
      const half = archR * Math.sqrt(Math.max(0, 1 - ((y - wl) / ry(i)) ** 2));
      const l = x - archR - 4, rgt = x + archR + 4;
      if (s.R() < 0.85) wv.push(seg(s, v(l - s.R.range(0, 5), y), v(x - half + s.R.range(-1, 1), y), { width: s.w * 0.35, alpha: 0.75 - t * 0.5 }));
      if (s.R() < 0.85) wv.push(seg(s, v(x + half + s.R.range(-1, 1), y), v(rgt + s.R.range(0, 5), y), { width: s.w * 0.35, alpha: 0.75 - t * 0.5 }));
    });
  }
  const water = new Figure(wv);
  return place(c, { deck, arches, stones, shade, water });
});


// ---------------------------------------------------------------- sky

type Lobe = { c: Vec; r: number; ph: number };
/** Billowing lobes (clouds, foliage): silhouette, inner lower-right contours, and region tests. */
function lobes(s: Kit, ls: Lobe[], o: { cut?: (p: Vec) => boolean; width?: number } = {}) {
  const rad = (l: Lobe, a: number) => l.r * (1 + 0.05 * Math.sin(5 * a + l.ph));
  const inL = (l: Lobe, p: Vec, m = 0) => Math.hypot(p.x - l.c.x, p.y - l.c.y) < rad(l, Math.atan2(p.y - l.c.y, p.x - l.c.x)) - m;
  const cut = o.cut ?? (() => false);
  const inside = (p: Vec) => !cut(p) && ls.some((l) => inL(l, p));
  const outline: Stroke[] = [], inner: Stroke[] = [];
  ls.forEach((l, i) => {
    const pts = Array.from({ length: 73 }, (_, j) => { const a = (j / 72) * Math.PI * 2; return { a, p: add(l.c, polar(a, rad(l, a))) }; });
    for (const run of runs(pts, (q) => !cut(q.p) && !ls.some((m, k) => k !== i && inL(m, q.p, 0.3)))) if (run.length > 2) outline.push(stroke(s, run.map((q) => q.p), { width: s.w * (o.width ?? 0.9) }));
    for (const run of runs(pts, (q) => q.a > -0.2 && q.a < 2.2 && inside(q.p) && !ls.some((m, k) => k > i && inL(m, q.p, 0.3)))) if (run.length > 5) inner.push(stroke(s, run.map((q) => q.p), { width: s.w * 0.45, alpha: 0.8 }));
  });
  const front = (p: Vec) => { for (let k = ls.length - 1; k >= 0; k--) if (inL(ls[k], p)) return ls[k]; return null; };
  return { outline, inner, inside, front };
}

/**
 * The sun with alternating straight and flame-like rays, half behind a
 * cumulus cloud hatched on its underside. `cloud: false` leaves the sun
 * alone. Parts: sun, rays, cloud, shade.
 */
export const sunCloud = define({
  key: "sun-cloud", category: "world", tr: "güneş ve bulut", en: "sun and cloud",
  use: "weather, the environment, partial observability (the cloud hides part of the sun), a nice day",
  parts: ["sun", "rays", "cloud", "shade"],
}, (c: Vec, o: ObjOpts & { cloud?: boolean } = {}) => {
  const s = scale(o, 220);
  const hasCloud = o.cloud !== false;
  const S = hasCloud ? v(-12, -12) : v(0, 0), r = 21;
  const L: Lobe[] = [
    { c: v(-8, 25), r: 7 }, { c: v(3, 20), r: 10 }, { c: v(19, 12), r: 15 }, { c: v(35, 18), r: 11 }, { c: v(47, 24), r: 7 },
    { c: v(-15, 28), r: 4.5 }, { c: v(8, 27), r: 8 }, { c: v(26, 26), r: 8.5 }, { c: v(41, 28), r: 6 },
  ].map((l, i) => ({ ...l, ph: i * 1.7 }));
  const base = 31;
  const cl = lobes(s, hasCloud ? L : [], { cut: (p) => p.y > base });
  const hidden = (p: Vec) => hasCloud && (cl.inside(p) || (p.y > base - 1 && p.y < base + 3 && p.x > -20 && p.x < 54));
  const sun = clip(s, fig(ring(s, S, r, { width: s.w * 1.1 })), hidden);
  const rs: Stroke[] = [];
  const n = 16;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    const d = polar(a, 1), nm = polar(a + Math.PI / 2, 1);
    const at = (t: number, w = 0) => v(S.x + d.x * t + nm.x * w, S.y + d.y * t + nm.y * w);
    if (i % 2 === 0) rs.push(stroke(s, [at(r + 4), at(r + 19)], { width: s.w * 0.9 }));
    else rs.push(stroke(s, [at(r + 4), at(r + 7, 1.6), at(r + 10, -1.6), at(r + 13, 1.4), at(r + 15.5, 0)], { width: s.w * 0.6 }));
  }
  const rays = clip(s, new Figure(rs), hidden);
  const cloud = fig(...cl.outline, ...cl.inner, ...(hasCloud ? [stroke(s, [v(-19, base), v(10, base + 0.4), v(52, base - 0.2)], { width: s.w * 0.8 })] : []));
  const shade = fig(
    ...(hasCloud ? L.map((l) => shadeIn(s, (p) => cl.inside(p) && cl.front(p) === l, [l.c.x - l.r, l.c.y - l.r, 2 * l.r, 2 * l.r], {
      tone: (p) => 0.85 * lit(l.c, l.r)(p) + 0.7 * clamp((p.y - 8) / 22) - 0.2, spacing: 1.2, curl: 0.2, cross: true,
    })) : []),
  );
  return place(c, { sun, rays, cloud, shade });
});

/**
 * The moon as Leonardo drew it: the lit part with a few craters and maria,
 * the dark part cross-hatched (earthshine) inside a faint full disc.
 * `phase` 0..1 (0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter;
 * default 0.3, just past first quarter). Parts: disc, terminator, maria, dark.
 */
export const moon = define({
  key: "moon", category: "world", tr: "ay", en: "moon",
  use: "night, cycles and time, what is visible versus hidden (partial observability), phases of a process",
  parts: ["disc", "terminator", "maria", "dark"],
}, (c: Vec, o: ObjOpts & { phase?: number } = {}) => {
  const s = scale(o, 200);
  const R = 46, ph = (((o.phase ?? 0.3) % 1) + 1) % 1;
  const k = Math.cos(2 * Math.PI * ph), waxing = ph < 0.5;
  const h = (y: number) => Math.sqrt(Math.max(0, R * R - y * y));
  const isLit = (p: Vec) => (waxing ? p.x > k * h(p.y) : p.x < -k * h(p.y));
  const inDisc = (p: Vec) => p.x * p.x + p.y * p.y < R * R;
  const circ = Array.from({ length: 121 }, (_, i) => polar((i / 120) * Math.PI * 2 - Math.PI / 2, R));
  const disc = new Figure(runs(circ, (p) => isLit(v(p.x * 0.97, p.y * 0.97))).map((r) => stroke(s, r, { width: s.w * 1.1 })).concat(
    runs(circ, (p) => !isLit(v(p.x * 0.97, p.y * 0.97))).map((r) => stroke(s, r, { width: s.w * 0.45, alpha: 0.6 })),
  ));
  const term = Array.from({ length: 41 }, (_, i) => { const y = -R + (i / 40) * 2 * R; return v((waxing ? k : -k) * h(y), y); });
  const terminator = ph > 0.02 && ph < 0.98 && Math.abs(ph - 0.5) > 0.02 ? fig(stroke(s, term, { width: s.w * 0.5, alpha: 0.8 })) : new Figure([]);
  // maria and craters, only where lit
  // the seas, as soft blobs (Imbrium, Serenitatis, Tranquillitatis, Procellarum, Nubium, Crisium, Fecunditatis)
  const blob = (x: number, y: number, rx: number, ry: number) => Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * Math.PI * 2; const q = 1 + s.R.range(-0.18, 0.18); return v(x + Math.cos(a) * rx * q, y + Math.sin(a) * ry * q); });
  const mare = [blob(-16, -18, 13, 10), blob(6, -20, 8, 7), blob(13, -5, 9, 8), blob(-28, 4, 9, 17), blob(-8, 20, 9, 6), blob(31, -12, 5, 4), blob(27, 8, 5, 7)];
  const craters = [[-2, 32, 3.6], [-12, -34, 2.6], [20, 24, 2.4], [-34, -22, 2.2], [36, 20, 2], [6, 40, 1.8], [-22, 32, 2.2]];
  const mm: (Stroke | Figure)[] = [];
  for (const m of mare) mm.push(shadeIn(s, and(insidePoly(m), isLit), [-46, -46, 92, 92], { tone: 0.6, spacing: 1, angle: -Math.PI * 0.32, curl: 0.1, width: Math.max(0.6, s.w * 0.35) }));
  for (const [x, y, r] of craters) {
    if (!isLit(v(x - r, y)) || !isLit(v(x + r, y))) continue;
    mm.push(ellipse(s, v(x, y), r, r * 0.85, { width: s.w * 0.4 }));
    mm.push(shadeIn(s, (p) => ((p.x - x) / r) ** 2 + ((p.y - y) / (r * 0.85)) ** 2 < 1 && p.x < x - r * 0.2, [x - r, y - r, 2 * r, 2 * r], { tone: 0.9, spacing: 0.7 }));
  }
  const maria = fig(...mm);
  const dark = fig(
    shadeIn(s, and(inDisc, not(isLit)), [-R, -R, 2 * R, 2 * R], { tone: (p) => 0.75 + 0.25 * clamp(Math.hypot(p.x, p.y) / R), spacing: 1.6, angle: -Math.PI * 0.42, curl: 0.12 }),
    shadeIn(s, and(inDisc, not(isLit)), [-R, -R, 2 * R, 2 * R], { tone: (p) => clamp(Math.hypot(p.x, p.y) / R - 0.55) * 2.2, spacing: 1.9, angle: Math.PI * 0.1, curl: 0.1 }),
  );
  return place(c, { disc, terminator, maria, dark });
});

// ---------------------------------------------------------------- timekeeping

const parseTime = (t: string | [number, number] | undefined): [number, number] => {
  if (Array.isArray(t)) return t;
  const m = /^(\d+):(\d+)/.exec(t ?? "10:10");
  return m ? [+m[1], +m[2]] : [10, 10];
};

/** Clock hands pointing at 12, rotated to the time; each hand rotates about its own origin (the dial centre). */
function clockHands(s: Kit, C: Vec, r: number, time: [number, number], accent?: string) {
  const [hh, mm] = time;
  const hour = fig(
    closedStroke(s, [v(-1.4, 5), v(-1, -r * 0.38), v(-3.4, -r * 0.47), v(0, -r * 0.6), v(3.4, -r * 0.47), v(1, -r * 0.38), v(1.4, 5)], { width: s.w * 0.6, wobble: 0.1 }),
    shadeIn(s, insidePoly([v(-1.4, 5), v(-1, -r * 0.38), v(-3.4, -r * 0.47), v(0, -r * 0.6), v(3.4, -r * 0.47), v(1, -r * 0.38), v(1.4, 5)]), [-4, -r * 0.6, 8, r * 0.6 + 6], { tone: 1, spacing: 0.7, angle: Math.PI / 2 }),
  ).rotated((((hh % 12) + mm / 60) / 12) * Math.PI * 2);
  const minute = fig(
    closedStroke(s, [v(-1.1, 6), v(-0.8, -r * 0.7), v(0, -r * 0.86), v(0.8, -r * 0.7), v(1.1, 6)], { width: s.w * 0.55, wobble: 0.1 }),
    shadeIn(s, insidePoly([v(-1.1, 6), v(-0.8, -r * 0.7), v(0, -r * 0.86), v(0.8, -r * 0.7), v(1.1, 6)]), [-2, -r * 0.86, 4, r * 0.86 + 7], { tone: 1, spacing: 0.6, angle: Math.PI / 2 }),
  ).rotated((mm / 60) * Math.PI * 2);
  const pin = fig(ring(s, v(0, 0), 2, { width: s.w * 0.7 }), ...blot(s, v(0, 0), 1.1, { color: accent }));
  const g = new Group([hour, minute, pin]).at(C.x * s.k, C.y * s.k);
  return Object.assign(g, { hour: hour.named("hour"), minute: minute.named("minute"), pin: pin.named("pin") });
}

/** Dial: chapter ring with minute ticks and heavier hour batons. */
function dialTicks(s: Kit, C: Vec, r: number, o: { minutes?: boolean } = {}): Stroke[] {
  const st: Stroke[] = [ring(s, C, r, { width: s.w * 0.45, alpha: 0.85 }), ring(s, C, r - 3, { width: s.w * 0.35, alpha: 0.7 })];
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
    if (i % 5 === 0) {
      const L = i % 15 === 0 ? 9 : 6.5;
      for (const off of i % 15 === 0 ? [-0.9, 0.9] : [0]) {
        const nm = polar(a + Math.PI / 2, off);
        st.push(seg(s, add(add(C, polar(a, r)), nm), add(add(C, polar(a, r - L)), nm), { width: s.w * 0.8 }));
      }
    } else if (o.minutes !== false) st.push(seg(s, add(C, polar(a, r)), add(C, polar(a, r - 3)), { width: s.w * 0.35 }));
  }
  return st;
}

/** The visible side of a disc's thickness: the back rim offset by `d`, where it shows outside the front. */
function rimSide(s: Kit, C: Vec, r: number, d: Vec, o: { tone?: number } = {}) {
  const B = add(C, d);
  const back = Array.from({ length: 121 }, (_, i) => polar((i / 120) * Math.PI * 2, r)).map((p) => add(B, p));
  const outside = (p: Vec) => Math.hypot(p.x - C.x, p.y - C.y) > r;
  const edge = runs(back, outside).map((rr) => stroke(s, rr, { width: s.w }));
  const shade = shadeIn(s, (p) => outside(p) && Math.hypot(p.x - B.x, p.y - B.y) < r, [C.x - r, C.y - r, 2 * r + d.x + 1, 2 * r + d.y + 1], { tone: o.tone ?? 0.95, spacing: 1, angle: Math.PI * 0.3 });
  return { edge, shade };
}

/**
 * A round wall clock: a thick case seen slightly from the side, a bezel, a
 * dial with hour batons and minute ticks, spade hands. `time` "h:mm" or
 * [h, m] (default 10:10). Handles: `hands` (a group at the dial centre with
 * `hands.hour`, `hands.minute`; rotate them to animate time).
 * Parts: case, face, ticks, shade, hands.
 */
export const clock = define({
  key: "clock", category: "world", tr: "duvar saati", en: "wall clock",
  use: "time, deadlines, discounting the future, time steps of an agent's loop",
  parts: ["case", "face", "ticks", "shade", "hands"],
}, (c: Vec, o: ObjOpts & { time?: string | [number, number] } = {}) => {
  const s = scale(o, 240);
  const C = v(-1.5, -1.5), r = 46;
  const side = rimSide(s, C, r, v(3, 3));
  const casePart = fig(ring(s, C, r, { width: s.w * 1.15 }), ...side.edge, ring(s, C, r - 4.5, { width: s.w * 0.8 }));
  const face = fig(ring(s, C, r - 6, { width: s.w * 0.4, alpha: 0.7 }));
  const ticks = new Figure(dialTicks(s, C, r - 9));
  const shade = fig(
    side.shade,
    // bezel: dark on its lower right
    shadeIn(s, (p) => { const d = Math.hypot(p.x - C.x, p.y - C.y); return d > r - 4.5 && d < r; }, [C.x - r, C.y - r, 2 * r, 2 * r], { tone: (p) => lit(C, r)(p) - 0.2, spacing: 1.1, angle: Math.PI * 0.3 }),
    // the bezel's shadow falls on the upper left of the dial
    shadeIn(s, (p) => Math.hypot(p.x - C.x, p.y - C.y) < r - 4.5 && Math.hypot(p.x - C.x - 2.6, p.y - C.y - 2.6) > r - 4.5, [C.x - r, C.y - r, r * 1.2, r * 1.2], { tone: 0.85, spacing: 1 }),
  );
  const hands = clockHands(s, C, r - 9, parseTime(o.time));
  return place(c, { case: casePart, face, ticks, shade, hands });
});

/**
 * A pocket watch: hunter case with a knurled crown and bow, a trailing
 * chain, a dial with a small seconds sub-dial and spade hands. `time` as for
 * the clock. Handles: `hands` (hour, minute). Parts: chain, case, crown, face, shade, hands.
 */
export const pocketWatch = define({
  key: "pocket-watch", category: "world", tr: "cep saati", en: "pocket watch",
  use: "time, precision, mechanism, a clockwork universe, timing an algorithm",
  parts: ["chain", "case", "crown", "face", "shade", "hands"],
}, (c: Vec, o: ObjOpts & { time?: string | [number, number] } = {}) => {
  const s = scale(o, 220);
  const C = v(0, 10), r = 34;
  const side = rimSide(s, C, r, v(2.2, 2.6));
  const casePart = fig(ring(s, C, r, { width: s.w * 1.1 }), ...side.edge, ring(s, C, r - 3.5, { width: s.w * 0.75 }));
  // pendant: neck, knurled crown, bow ring
  const ny = C.y - r;
  const crownPart = fig(
    ...segs(s, [v(-2.6, ny + 0.5), v(-2.6, ny - 4)]), ...segs(s, [v(2.6, ny + 0.5), v(2.6, ny - 4)]),
    ellipse(s, v(0, ny - 4), 4.2, 1.2, { width: s.w * 0.6 }),
    closedStroke(s, [v(-5, ny - 4.5), v(-5.5, ny - 9), v(-4.5, ny - 11), v(4.5, ny - 11), v(5.5, ny - 9), v(5, ny - 4.5)], { width: s.w * 0.8 }),
    ...Array.from({ length: 7 }, (_, i) => seg(s, v(-3.6 + i * 1.2, ny - 5), v(-3.6 + i * 1.2, ny - 10.4), { width: s.w * 0.35 })),
    stroke(s, ellipsePts(v(0, ny - 13), 9.5, 10, Math.PI * 0.82, Math.PI * 2.18, 30), { width: s.w * 0.9 }),
    stroke(s, ellipsePts(v(0, ny - 13), 7, 7.6, Math.PI * 0.88, Math.PI * 2.12, 30), { width: s.w * 0.5 }),
  );
  // chain: links along a curve trailing to the right and down
  const cp = dense([v(0, ny - 23), v(14, ny - 26), v(30, ny - 18), v(40, ny + 2), v(44, ny + 24), v(50, ny + 46), v(60, ny + 58)], 0.5);
  const sm = (i: number) => cp[Math.min(cp.length - 1, Math.max(0, i))];
  const links: Stroke[] = [];
  for (let i = 0, j = 0; i < cp.length - 6; i += 7, j++) {
    const p = sm(i + 3), d = sub(sm(i + 6), sm(i)), a = Math.atan2(d.y, d.x);
    if (j % 2 === 0) links.push(ellipse(s, p, 2.4, 1.3, { rotation: a, width: s.w * 0.55 }));
    else links.push(seg(s, add(p, polar(a, -2.2)), add(p, polar(a, 2.2)), { width: s.w * 0.75 }));
  }
  links.push(ring(s, v(61, ny + 60), 3, { width: s.w * 0.7 }), seg(s, v(61, ny + 63), v(61, ny + 70), { width: s.w * 0.8 }), seg(s, v(58.5, ny + 70), v(63.5, ny + 70), { width: s.w * 0.8 }));
  const chain = new Figure(links);
  const sub2 = v(C.x, C.y + r * 0.42);
  const face = fig(
    ...dialTicks(s, C, r - 6, { minutes: true }),
    ring(s, sub2, 6.5, { width: s.w * 0.45 }),
    ...Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return seg(s, add(sub2, polar(a, 6.5)), add(sub2, polar(a, 5)), { width: s.w * 0.3 }); }),
    seg(s, sub2, add(sub2, polar(-2.2, 5)), { width: s.w * 0.4 }),
  );
  const shade = fig(
    side.shade,
    shadeIn(s, (p) => { const d = Math.hypot(p.x - C.x, p.y - C.y); return d > r - 3.5 && d < r; }, [C.x - r, C.y - r, 2 * r, 2 * r], { tone: (p) => lit(C, r)(p) - 0.15, spacing: 1, angle: Math.PI * 0.3 }),
    shadeIn(s, (p) => Math.hypot(p.x - C.x, p.y - C.y) < r - 3.5 && Math.hypot(p.x - C.x - 2.2, p.y - C.y - 2.2) > r - 3.5, [C.x - r, C.y - r, r * 1.2, r * 1.2], { tone: 0.85, spacing: 0.9 }),
    shadeIn(s, (p) => p.x > 0.5 && p.x < 5 && p.y > ny - 10.5 && p.y < ny - 4.8, [0, ny - 11, 6, 7], { tone: 0.9, spacing: 0.8, angle: Math.PI / 2 }),
  );
  const hands = clockHands(s, C, r - 6, parseTime(o.time));
  return place(c, { chain, case: casePart, crown: crownPart, face, shade, hands });
});

// ---------------------------------------------------------------- things

/** Offset copy of a closed outline (design coords) where it shows past the original: the object's visible thickness. */
function thickness(s: Kit, poly: Vec[], d: Vec, o: { tone?: number; width?: number } = {}) {
  const inside = insidePoly(poly);
  const off = dense([...poly, poly[0]], 0.6).map((p) => add(p, d));
  const edge = runs(off, (p) => !inside(p)).filter((r) => r.length > 2).map((r) => stroke(s, r, { width: s.w * (o.width ?? 0.8) }));
  // the band between the outline and its offset
  const back = insidePoly(poly.map((p) => add(p, d)));
  const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
  const bb: [number, number, number, number] = [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs) + Math.abs(d.x) + 1, Math.max(...ys) - Math.min(...ys) + Math.abs(d.y) + 1];
  const band = shadeIn(s, (p) => back(p) && !inside(p), bb, { tone: o.tone ?? 0.95, spacing: 0.9 });
  return { edge, band, inside };
}

const circlePts = (cc: Vec, r: number, n = 40) => Array.from({ length: n }, (_, i) => add(cc, polar((i / n) * Math.PI * 2, r)));

/**
 * An old iron key, lying on the diagonal: a round bow with a trefoil
 * piercing, collars, a long shaft and a notched bit, with visible thickness.
 * `angle` (radians) turns it (default -0.55, bit up-right).
 * Parts: bow, shaft, bit, shade.
 */
export const key = define({
  key: "key", category: "world", tr: "anahtar", en: "key",
  use: "the key insight, a solution that unlocks a problem, access, security",
  parts: ["bow", "shaft", "bit", "shade"],
}, (c: Vec, o: ObjOpts & { angle?: number } = {}) => {
  const s = scale(o, 200);
  const ang = o.angle ?? -0.55;
  const T = (p: Vec) => rot(p, ang);
  const TP = (ps: Vec[]) => ps.map(T);
  const B = v(-40, 0), rb = 15;
  const d = v(1.1, 1.5);
  const outer = TP(circlePts(B, rb, 48));
  const lobesC = [Math.PI, Math.PI / 3, -Math.PI / 3].map((a) => add(B, polar(a, 4.4)));
  const inTref = (p: Vec) => lobesC.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 4.3);
  const tref: Stroke[] = [];
  lobesC.forEach((q, i) => {
    const pts = circlePts(q, 4.3, 48).concat([add(q, polar(0, 4.3))]);
    for (const r of runs(pts, (p) => !lobesC.some((m, k) => k !== i && Math.hypot(p.x - m.x, p.y - m.y) < 4.2))) tref.push(stroke(s, TP(r), { width: s.w * 0.75 }));
  });
  const bowTh = thickness(s, outer, d);
  const bow = fig(closedStroke(s, outer, { width: s.w }), ...bowTh.edge, ...tref);
  const sh = 2.6;
  const shaftPoly = [v(-25.5, -sh), v(40, -sh), ...ellipsePts(v(40, 0), 2.6, sh, -Math.PI / 2, Math.PI / 2, 8).slice(1, -1), v(40, sh), v(-25.5, sh)];
  const shaftTh = thickness(s, TP(shaftPoly), d);
  const shaft = fig(
    stroke(s, TP([v(-25.5, -sh), v(40, -sh)])), stroke(s, TP([v(-25.5, sh), v(24, sh)])),
    stroke(s, TP(ellipsePts(v(40, 0), 2.6, sh, -Math.PI / 2, Math.PI / 2, 10))),
    ...shaftTh.edge.slice(0, 3),
    ...[-22, -18].flatMap((x) => [ellipse(s, T(v(x, 0)), 1.5, 4.4, { rotation: ang, width: s.w * 0.75 })]),
    ellipse(s, T(v(14, 0)), 1, 3.3, { rotation: ang, width: s.w * 0.6 }),
  );
  const bitPoly = [v(24, sh), v(24, 16), v(27.5, 16), v(27.5, 11), v(30.5, 11), v(30.5, 16), v(37, 16), v(37, 7.5), v(34, 7.5), v(34, sh)];
  const bitTh = thickness(s, TP(bitPoly), d);
  const bit = fig(...segs(s, TP(bitPoly.slice(0, -1).concat([bitPoly[bitPoly.length - 1]])), { width: s.w * 0.95 }), ...bitTh.edge);
  const Ti = (p: Vec) => rot(p, -ang);
  const shade = fig(
    bowTh.band, shaftTh.band, bitTh.band,
    shadeIn(s, (p) => { const q = Ti(p); const r = Math.hypot(q.x - B.x, q.y - B.y); return r < rb && !inTref(q) && q.x - B.x + (q.y - B.y) > 2; }, [-60, -30, 50, 50], { tone: (p) => lit(T(B), rb)(p) * 0.9, spacing: 1.1, curl: 0.1 }),
    shadeIn(s, (p) => { const q = Ti(p); return q.x > -25 && q.x < 40 && q.y > 0.6 && q.y < sh; }, [-30, -30, 75, 50], { tone: 0.9, spacing: 0.9 }),
    shadeIn(s, (p) => { const q = Ti(p); return inPoly(q, bitPoly) && q.x > 29; }, [0, -30, 45, 50], { tone: 0.55, spacing: 1.1 }),
    shadeIn(s, (p) => { const q = Ti(p); return inTref(q); }, [-60, -30, 50, 50], { tone: 1, spacing: 0.8, cross: true }),
  );
  return place(c, { bow, shaft, bit, shade });
});

/**
 * A padlock seen from above and to the left: a block body with its top and
 * right faces, a keyhole, and a round shackle. `open: true` lifts the
 * shackle and frees its short leg. Parts: shackle, body, keyhole, shade.
 * Move `shackle` up to animate unlocking.
 */
export const padlock = define({
  key: "padlock", category: "world", tr: "asma kilit", en: "padlock",
  use: "security, constraints, locked/unlocked states, safety, access control",
  parts: ["shackle", "body", "keyhole", "shade"],
}, (c: Vec, o: ObjOpts & { open?: boolean } = {}) => {
  const s = scale(o, 220);
  const open = !!o.open;
  const x0 = -28, x1 = 24, y0 = 6, y1 = 44, d = v(9, -6);
  const F = [v(x0, y0), v(x1, y0), v(x1, y1), v(x0, y1)];
  const body = fig(
    stroke(s, dense([v(x0, y0 + 1), v(x0, y1 - 2), ...ellipsePts(v(x0 + 2, y1 - 2), 2, 2, Math.PI, Math.PI / 2, 4).slice(1), v(x1 - 2, y1), ...ellipsePts(v(x1 - 2, y1 - 2), 2, 2, Math.PI / 2, 0, 4).slice(1), v(x1, y0 + 1)], 0.8), { width: s.w * 1.05, wobble: 0.15 }),
    seg(s, v(x0, y0), v(x1, y0), { width: s.w }),
    ...segs(s, [v(x0 + 1, y0 - 0.5), v(x0 + d.x + 1, y0 + d.y), v(x1 + d.x - 1, y0 + d.y), v(x1 - 1, y0 - 0.5)]),
    ...segs(s, [v(x1 + d.x - 1, y0 + d.y), v(x1 + d.x, y0 + d.y + 2), v(x1 + d.x, y1 + d.y - 2), v(x1 - 0.5, y1 - 0.5)]),
    seg(s, v(x0, y0 + 5), v(x1, y0 + 5), { width: s.w * 0.4, alpha: 0.7 }),
    seg(s, v(x0, y1 - 5), v(x1, y1 - 5), { width: s.w * 0.4, alpha: 0.7 }),
  );
  // shackle: a round bar bent into a U, legs entering holes in the top face
  const cx = (x0 + x1) / 2 + d.x / 2, by = y0 + d.y / 2, R1 = 15, R0 = 9.5, lift = open ? 14 : 0, top = by - 24 - lift;
  const legL = cx - (R0 + R1) / 2, legR = cx + (R0 + R1) / 2;
  const shortEnd = open ? by - lift - 4 : by;
  const shackle = fig(
    stroke(s, [v(cx - R1, by), v(cx - R1, top), ...ellipsePts(v(cx, top), R1, R1, Math.PI, Math.PI * 2, 24).slice(1, -1), v(cx + R1, top), v(cx + R1, shortEnd)], { width: s.w }),
    stroke(s, [v(cx - R0, by), v(cx - R0, top), ...ellipsePts(v(cx, top), R0, R0, Math.PI, Math.PI * 2, 24).slice(1, -1), v(cx + R0, top), v(cx + R0, shortEnd)], { width: s.w * 0.85 }),
    ...(open ? [ellipse(s, v(legR, shortEnd), (R1 - R0) / 2, 1.2, { width: s.w * 0.7 }), ellipse(s, v(legR, by), (R1 - R0) / 2 + 0.6, 1.3, { width: s.w * 0.6 })] : []),
    ellipse(s, v(legL, by), (R1 - R0) / 2 + 0.6, 1.3, { width: s.w * 0.6, from: 0, to: Math.PI }),
    ...(open ? [] : [ellipse(s, v(legR, by), (R1 - R0) / 2 + 0.6, 1.3, { width: s.w * 0.6, from: 0, to: Math.PI })]),
  );
  const kh = v(-2, 20);
  const holePoly = [...ellipsePts(kh, 3.4, 3.4, Math.PI * 0.65, Math.PI * 2.35, 20), v(kh.x + 2, kh.y + 11), v(kh.x - 2, kh.y + 11)];
  const keyhole = fig(closedStroke(s, holePoly, { width: s.w * 0.7, wobble: 0.1 }), shadeIn(s, insidePoly(holePoly), [kh.x - 4, kh.y - 4, 8, 16], { tone: 1, spacing: 0.7, cross: true }), ring(s, kh, 7, { width: s.w * 0.35, alpha: 0.6 }));
  const bar = (xa: number, xb: number) => (p: Vec) => {
    const inRing = (p.y <= top && Math.hypot(p.x - cx, p.y - top) < R1 && Math.hypot(p.x - cx, p.y - top) > R0 && p.x - cx > -R1 * 0.2);
    return inRing || (p.y > top && p.y < (p.x > cx ? shortEnd : by) && p.x > xa && p.x < xb);
  };
  const shade = fig(
    // right face dark, top face light, front graded
    shadeIn(s, insidePoly([v(x1, y0), v(x1 + d.x, y0 + d.y), v(x1 + d.x, y1 + d.y), v(x1, y1)]), [x1, y0 + d.y, d.x, y1 - y0], { tone: 0.9, spacing: 1.1, cross: true, angle: Math.PI * 0.45 }),
    shadeIn(s, insidePoly([v(x0, y0), v(x0 + d.x, y0 + d.y), v(x1 + d.x, y0 + d.y), v(x1, y0)]), [x0, y0 + d.y, x1 - x0 + d.x, -d.y], { tone: 0.35, spacing: 1.4, angle: 0 }),
    shadeIn(s, and(insidePoly(F), not(insideEllipse(kh, 7.5, 7.5))), [x0, y0, x1 - x0, y1 - y0], { tone: (p) => 0.55 * ((p.x - x0) / (x1 - x0)) + 0.35 * ((p.y - y0) / (y1 - y0)) - 0.1, spacing: 1.5, curl: 0 }),
    shadeIn(s, (p) => bar(legL + 0.3, legL + (R1 - R0) / 2)(p) || bar(legR + 0.3, legR + (R1 - R0) / 2)(p), [cx - R1, top - R1, 2 * R1, by - top + R1], { tone: 0.95, spacing: 0.9, angle: Math.PI * 0.45 }),
  );
  return place(c, { shackle, body, keyhole, shade });
});

/**
 * A panelled door in its frame, standing ajar into a dark room. `ajar` 0..1
 * (0 shut, 1 wide open; default 0.55); `light: true` makes the room beyond
 * bright, with a wedge of light falling on the floor instead of darkness.
 * Parts: frame, door, panels, knob, gap, shade.
 */
export const door = define({
  key: "door", category: "world", tr: "kapı", en: "door ajar",
  use: "an opportunity, the unknown beyond, an action that opens new states, entering a new chapter",
  parts: ["frame", "gap", "door", "panels", "knob", "shade"],
}, (c: Vec, o: ObjOpts & { ajar?: number; light?: boolean } = {}) => {
  const s = scale(o, 260);
  const th = clamp(o.ajar ?? 0.55) * Math.PI * 0.45;
  const L = -22, Rx = 22, T0 = -44, B0 = 44;
  const W = Rx - L;
  const xe = L + W * Math.cos(th), shrink = W * Math.sin(th) * 0.13;
  const yt = T0 + shrink, yb = B0 - shrink * 0.6;
  const leaf = [v(L, T0), v(xe, yt), v(xe, yb), v(L, B0)];
  const at = (u: number, w: number) => { const top = v(lerp(L, xe, u), lerp(T0, yt, u)), bot = v(lerp(L, xe, u), lerp(B0, yb, u)); return v(top.x, lerp(top.y, bot.y, w)); };
  const edgeW = 3 * Math.sin(th);
  const frame = fig(
    ...segs(s, [v(L, B0), v(L, T0), v(Rx, T0), v(Rx, B0)]),
    ...segs(s, [v(L - 6, B0), v(L - 6, T0 - 6), v(Rx + 6, T0 - 6), v(Rx + 6, B0)], { width: s.w * 0.9 }),
    seg(s, v(L - 8, T0 - 6), v(Rx + 8, T0 - 6), { width: s.w * 0.7 }), seg(s, v(L - 8, T0 - 9), v(Rx + 8, T0 - 9), { width: s.w * 0.7 }),
    seg(s, v(L - 8, T0 - 9), v(L - 8, T0 - 6), { width: s.w * 0.6 }), seg(s, v(Rx + 8, T0 - 9), v(Rx + 8, T0 - 6), { width: s.w * 0.6 }),
    stroke(s, [v(-48, B0), v(L - 6, B0), v(Rx + 6, B0 + 0.2), v(48, B0)], { width: s.w * 0.9 }),
    seg(s, v(L - 3, B0 + 3), v(Rx + 3, B0 + 3), { width: s.w * 0.6 }), seg(s, v(L - 3, B0), v(L - 3, B0 + 3), { width: s.w * 0.5 }), seg(s, v(Rx + 3, B0), v(Rx + 3, B0 + 3), { width: s.w * 0.5 }),
  );
  const open = th > 0.02;
  const gapPoly = [v(xe + edgeW, T0), v(Rx, T0), v(Rx, B0), v(xe + edgeW, B0)];
  const gap = !open ? new Figure([]) : o.light
    ? fig(
      ...[0.3, 0.55, 0.8].map((t) => seg(s, v(lerp(xe, Rx, t), B0 + 4), v(lerp(xe, Rx, t) + 10 + t * 14, B0 + 12), { width: s.w * 0.35, alpha: 0.6 })),
      seg(s, v(xe + edgeW, B0 + 3.5), v(xe + edgeW + 6, B0 + 14), { width: s.w * 0.5, alpha: 0.7 }), seg(s, v(Rx + 3, B0 + 3.5), v(Rx + 34, B0 + 14), { width: s.w * 0.5, alpha: 0.7 }),
    )
    : shadeIn(s, insidePoly(gapPoly), [xe, T0, Rx - xe, B0 - T0], { tone: 1, spacing: 0.8, cross: true, angle: Math.PI * 0.42 });
  const door = fig(
    ...segs(s, [v(L, T0), v(xe, yt), v(xe, yb), v(L, B0)]),
    ...(open ? segs(s, [v(xe, yt), v(xe + edgeW, yt - 0.3), v(xe + edgeW, yb + 0.2), v(xe, yb)], { width: s.w * 0.8 }) : []),
    ...[0.12, 0.36].map((u) => seg(s, at(0, u), at(0.04, u), { width: s.w * 0.6 })),
  );
  const pan = (u0: number, u1: number, w0: number, w1: number) => [at(u0, w0), at(u1, w0), at(u1, w1), at(u0, w1)];
  const P4 = [pan(0.14, 0.46, 0.07, 0.4), pan(0.54, 0.86, 0.07, 0.4), pan(0.14, 0.46, 0.48, 0.93), pan(0.54, 0.86, 0.48, 0.93)];
  const panels = fig(...P4.flatMap((q) => [
    ...segs(s, q, { width: s.w * 0.6 }, true),
    // the bevel, its lower and right edges in shadow
    ...segs(s, [v(q[0].x + 1.2 * Math.cos(th), q[0].y + 1.2), v(q[1].x - 1.2 * Math.cos(th), q[1].y + 1.2), v(q[2].x - 1.2 * Math.cos(th), q[2].y - 1.2), v(q[3].x + 1.2 * Math.cos(th), q[3].y - 1.2)], { width: s.w * 0.35, alpha: 0.7 }, true),
  ]));
  const kp = at(0.9, 0.52);
  const knob = fig(ellipse(s, kp, 1.8 * Math.max(0.4, Math.cos(th)) + 0.4, 1.9, { width: s.w * 0.8 }), ...blot(s, v(kp.x + 0.3, kp.y + 0.3), 0.7), ellipse(s, v(kp.x, kp.y + 5), 0.9 * Math.max(0.4, Math.cos(th)), 1.4, { width: s.w * 0.5 }));
  const leafTone = 0.2 + 0.5 * Math.sin(th);
  const shade = fig(
    shadeIn(s, and(insidePoly(leaf), (p) => !P4.some((q) => inPoly(p, q))), [L, T0, xe - L, B0 - T0], { tone: leafTone, spacing: 1.3, angle: Math.PI / 2, curl: 0 }),
    ...P4.map((q) => shadeIn(s, and(insidePoly(q), (p) => { const r = q[1].x - p.x, b = q[2].y - p.y; return r < 2 || b < 2; }), [q[0].x, q[0].y - 3, q[1].x - q[0].x, q[3].y - q[0].y + 6], { tone: 0.9, spacing: 0.9 })),
    ...(open ? [shadeIn(s, insidePoly([v(xe, yt), v(xe + edgeW, yt), v(xe + edgeW, yb), v(xe, yb)]), [xe, yt, edgeW + 0.5, yb - yt], { tone: 0.6, spacing: 1, angle: Math.PI / 2 })] : []),
    shadeIn(s, insidePoly([v(Rx, T0 - 6), v(Rx + 6, T0 - 6), v(Rx + 6, B0), v(Rx, B0)]), [Rx, T0 - 6, 6, B0 - T0 + 6], { tone: 0.55, spacing: 1.2 }),
    shadeIn(s, insidePoly([v(L - 3, B0), v(Rx + 3, B0), v(Rx + 3, B0 + 3), v(L - 3, B0 + 3)]), [L - 3, B0, W + 6, 3], { tone: 0.7, spacing: 1, angle: Math.PI / 2 }),
  );
  return place(c, { frame, gap, door, panels, knob, shade });
});

/**
 * A three-masted sailing ship in side view: a planked hull with a stern
 * castle and gun ports, billowing square sails, a lateen mizzen and a jib,
 * standing rigging, a pennant (the accent) and a hatched sea.
 * Parts: sea, hull, masts, sails, rigging, shade, flag.
 */
export const ship = define({
  key: "sailing-ship", category: "world", tr: "yelkenli gemi", en: "sailing ship",
  use: "a voyage, exploration, steering (kybernetes, the helmsman: cybernetics), an agent in an uncertain sea",
  parts: ["sea", "hull", "masts", "sails", "rigging", "shade", "flag"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 260);
  const wl = 17;
  const sheer = dense([v(-47, -3), v(-30, -0.5), v(-10, 1.5), v(10, 1.5), v(28, 0), v(48, -8)], 1);
  const sy = (x: number) => yAt(sheer, x);
  const stern = [v(-47, -13), v(-50, -3), v(-48, 8), v(-41, wl)];
  const bow = [v(48, -9), v(46, 2), v(41, 11), v(33, wl)];
  const hullPoly = [v(-47, -13), v(-26, -10.5), v(-26, sy(-26)), ...sheer.filter((p) => p.x > -26), ...dense(bow, 1).slice(1), ...dense(stern, 1).reverse().slice(0, -1)];
  const inHull = insidePoly(hullPoly);
  const hullSt: Stroke[] = [
    stroke(s, sheer.filter((p) => p.x > -26.5), { width: s.w }), stroke(s, bow), stroke(s, stern),
    seg(s, v(-47, -13), v(-26, -10.5)), seg(s, v(-26, -10.5), v(-26, sy(-26))), seg(s, v(-47, -3), v(-26, sy(-26)), { width: s.w * 0.6 }),
    seg(s, v(-46.5, -10.5), v(-26, -8.3), { width: s.w * 0.4, alpha: 0.7 }),
    stroke(s, [v(28, sy(28)), v(29, -6), v(46, -11)], { width: s.w * 0.7 }),
  ];
  for (const off of [4.5, 8.5, 12.5]) {
    const line = dense(sheer, 1).map((p) => v(p.x, p.y + off));
    for (const r of runs(line, (p) => inHull(v(p.x, p.y)) && p.y < wl - 0.5)) if (r.length > 3) hullSt.push(stroke(s, r, { width: s.w * (off === 4.5 ? 0.7 : 0.45), alpha: 0.85 }));
  }
  const ports = [-18, -7, 4, 15, 26].map((x) => { const y = sy(x) + 6.5; return [v(x - 1.6, y - 1.5), v(x + 1.6, y - 1.5), v(x + 1.6, y + 1.5), v(x - 1.6, y + 1.5)]; });
  const hull = fig(...hullSt, ...ports.flatMap((q) => segs(s, q, { width: s.w * 0.5 }, true)), ...ports.map((q) => shadeIn(s, insidePoly(q), [q[0].x, q[0].y, 3.2, 3.2], { tone: 1, spacing: 0.6 })));

  // sails
  type Sail = { poly: Vec[]; st: Stroke[] };
  const square = (x0: number, yt: number, yb: number, wt: number, wb: number): Sail => {
    const left = [v(x0 - wt, yt), v(x0 - wb - 1.8, (yt + yb) / 2), v(x0 - wb, yb)];
    const foot = [v(x0 - wb, yb), v(x0 - wb * 0.4, yb + 2.6), v(x0 + wb * 0.4, yb + 2.6), v(x0 + wb, yb)];
    const right = [v(x0 + wb, yb), v(x0 + wb + 1.8, (yt + yb) / 2), v(x0 + wt, yt)];
    return {
      poly: [...dense(left, 1), ...dense(foot, 1), ...dense(right, 1)],
      st: [
        seg(s, v(x0 - wt - 2.5, yt - 0.4), v(x0 + wt + 2.5, yt + 0.4), { width: s.w * 0.9 }),
        stroke(s, left, { width: s.w * 0.8 }), stroke(s, foot, { width: s.w * 0.8 }), stroke(s, right, { width: s.w * 0.8 }),
        stroke(s, [v(x0 - wt * 0.35, yt + 1), v(x0 - wb * 0.45, (yt + yb) / 2), v(x0 - wb * 0.4, yb + 1.5)], { width: s.w * 0.35, alpha: 0.6 }),
        stroke(s, [v(x0 + wt * 0.35, yt + 1), v(x0 + wb * 0.45, (yt + yb) / 2), v(x0 + wb * 0.4, yb + 1.5)], { width: s.w * 0.35, alpha: 0.6 }),
      ],
    };
  };
  const tri = (a: Vec, b: Vec, cc: Vec, bulge: number): Sail => {
    const mid = (p: Vec, q: Vec, k: number) => v((p.x + q.x) / 2 + k, (p.y + q.y) / 2 + k * 0.3);
    const e1 = [a, b], e2 = [b, mid(b, cc, bulge), cc], e3 = [cc, mid(cc, a, 0), a];
    return { poly: [...dense(e1, 1), ...dense(e2, 1), ...dense(e3, 1)], st: [stroke(s, e1, { width: s.w * 0.8 }), stroke(s, e2, { width: s.w * 0.8 }), stroke(s, e3, { width: s.w * 0.8 })] };
  };
  const mainC = square(2, -42, -9, 14, 16.5), mainT = square(2, -66, -47, 9.5, 13);
  const foreC = square(28, -36, -8, 11, 13), foreT = square(28, -55, -40, 8, 10.5);
  const mizzen = tri(v(-23, -9), v(-45, -44), v(-45, -9), -2.5);
  const jib = tri(v(64, -19), v(29.5, -55), v(42, -8), -2);
  const yardM = seg(s, v(-21, -6), v(-47, -47), { width: s.w * 0.8 });
  const front = [foreC, foreT, jib];
  const back = [mainC, mainT, mizzen];
  const inFront = (p: Vec) => front.some((q) => inPoly(p, q.poly));
  const inAny = (p: Vec) => inFront(p) || back.some((q) => inPoly(p, q.poly));
  const sails = fig(...front.flatMap((q) => q.st), clip(s, new Figure(back.flatMap((q) => q.st)), inFront), clip(s, fig(yardM), inFront));
  const masts = clip(s, fig(
    seg(s, v(2, sy(2)), v(2, -74), { width: s.w * 1.1 }), seg(s, v(28, sy(28)), v(28, -60), { width: s.w }), seg(s, v(-34, sy(-34) - 9), v(-34, -44), { width: s.w * 0.9 }),
    seg(s, v(42, -7), v(66, -20), { width: s.w * 0.95 }),
    seg(s, v(-3, -44.5), v(7, -44.5), { width: s.w * 0.7 }), seg(s, v(24, -38), v(32, -38), { width: s.w * 0.6 }),
  ), inAny);
  const rig: Stroke[] = [
    seg(s, v(2, -72), v(-47, -13)), seg(s, v(-34, -43), v(-47.5, -12)), seg(s, v(2, -70), v(28, -58)), seg(s, v(28, -58), v(66, -20)),
    seg(s, v(2, -46), v(28, -38)), seg(s, v(28, -40), v(52, -12)),
    ...[-9, -5, -1].map((dx) => seg(s, v(2, -44), v(2 + dx, sy(2 + dx)))),
    ...[-7, -3.5].map((dx) => seg(s, v(28, -37), v(28 + dx, sy(28 + dx)))),
    ...[-6, -3].map((dx) => seg(s, v(-34, -38), v(-34 + dx, sy(-34 + dx) - 9))),
  ];
  const rigging = clip(s, new Figure(rig.map((r) => ({ ...r, width: r.width * 0.35, alpha: 0.75 }))), inAny);
  const sailShade = (q: Sail, x0: number, w: number) => shadeIn(s, insidePoly(q.poly), [x0 - w - 3, -76, 2 * w + 40, 76], { tone: (p) => clamp((p.x - x0) / w * 0.55 + 0.25), spacing: 1.3, angle: Math.PI / 2 + 0.15, curl: 0.12 });
  const shade = fig(
    sailShade(foreC, 28, 13), sailShade(foreT, 28, 10.5),
    clip(s, fig(sailShade(mainC, 2, 16.5), sailShade(mainT, 2, 13), sailShade(mizzen, -40, 10)), inFront),
    shadeIn(s, insidePoly(jib.poly), [28, -56, 38, 50], { tone: 0.25, spacing: 1.6, angle: Math.PI / 2 }),
    shadeIn(s, and(inHull, (p) => p.y > sy(p.x) + 6.5 || p.x < -26), [-50, -14, 98, wl + 14], { tone: (p) => 0.2 + 0.6 * clamp((p.y - sy(p.x)) / (wl - sy(p.x))) + 0.25 * clamp((p.x - 10) / 35), spacing: 1.15, angle: Math.PI / 2 - 0.25, curl: 0.1 }),
  );
  // the sea: a waterline with little crests, broken reflections, a bow wave
  const sea: Stroke[] = [];
  const waveRow = (y: number, x0: number, x1: number, w: number, al: number) => {
    for (let x = x0; x < x1; x += s.R.range(6, 10)) {
      const L = s.R.range(3, 8);
      if (s.R() < 0.3) continue;
      const yy = y + s.R.range(-0.8, 0.8), A = s.R.range(0.6, 1.3);
      sea.push(stroke(s, [v(x, yy + 0.3), v(x + L * 0.3, yy - A * 0.4), v(x + L * 0.6, yy - A), v(x + L * 0.8, yy - A * 0.3), v(x + L, yy + 0.5)], { width: s.w * w, alpha: al }));
    }
  };
  sea.push(stroke(s, [v(-72, wl), v(-42, wl)], { width: s.w * 0.7 }), stroke(s, [v(32, wl), v(72, wl)], { width: s.w * 0.7 }));
  sea.push(stroke(s, [v(-42, wl + 0.3), v(-5, wl + 1), v(33, wl + 0.3)], { width: s.w * 0.75 }));
  waveRow(wl + 4.5, -66, 66, 0.5, 0.85); waveRow(wl + 9, -58, 60, 0.42, 0.7); waveRow(wl + 13.5, -46, 50, 0.38, 0.55);
  sea.push(stroke(s, [v(33, wl - 1), v(38, wl - 3.5), v(42, wl - 2), v(40.5, wl - 0.5)], { width: s.w * 0.6 }), stroke(s, [v(35, wl + 1.5), v(46, wl - 1), v(52, wl + 1)], { width: s.w * 0.5 }));
  for (let y = wl + 2.5; y < wl + 12; y += 1.8) {
    const k = 1 - (y - wl) / 13;
    for (let x = -40; x < 30; x += s.R.range(5, 11)) if (s.R() < 0.75) sea.push(seg(s, v(x, y), v(x + s.R.range(3, 8) * k, y), { width: s.w * 0.35, alpha: 0.75 * k }));
  }
  const seaFig = new Figure(sea);
  const flag = fig(
    stroke(s, [v(2, -73.5), v(9, -74.5), v(16, -72.5), v(24, -73.8)], { width: s.w * 0.6, color: o.accent ?? palette.red }),
    stroke(s, [v(2, -70), v(9, -71.2), v(16, -70.5), v(24, -73.8)], { width: s.w * 0.6, color: o.accent ?? palette.red }),
    shadeIn(s, insidePoly([v(2, -73.5), v(9, -74.5), v(16, -72.5), v(24, -73.8), v(16, -70.5), v(9, -71.2), v(2, -70)]), [2, -75, 23, 6], { tone: 1, spacing: 0.7, color: o.accent ?? palette.red, angle: Math.PI / 2 }),
  );
  return place(c, { sea: seaFig, hull, masts, sails, rigging, shade, flag });
});

/**
 * A candle in a dish candlestick with a finger ring: wax drips, a wick, a
 * teardrop flame and a faint halo of light. `lit: false` puts it out (a
 * wisp of smoke instead). Parts: holder, candle, wick, flame, glow, shade.
 */
export const candle = define({
  key: "candle", category: "world", tr: "mum", en: "candle",
  use: "an idea, knowledge as light in the dark, a finite resource burning down, attention",
  parts: ["holder", "candle", "wick", "flame", "glow", "shade"],
}, (c: Vec, o: ObjOpts & { lit?: boolean } = {}) => {
  const s = scale(o, 260);
  const on = o.lit !== false;
  const D = v(0, 38), cw = 6.5, top = -6;
  const holder = fig(
    ellipse(s, D, 28, 6.5),
    stroke(s, [v(-28, D.y), v(-27, D.y + 3), ...ellipsePts(v(0, D.y + 3), 27, 6.2, Math.PI, 0, 30).slice(1, -1), v(27, D.y + 3), v(28, D.y)]),
    ellipse(s, D, 22, 4.8, { width: s.w * 0.45, alpha: 0.7 }),
    // socket
    seg(s, v(-9, D.y), v(-8.5, D.y - 7)), seg(s, v(9, D.y), v(8.5, D.y - 7)),
    ellipse(s, v(0, D.y - 7), 8.5, 2.2, { width: s.w * 0.8 }),
    stroke(s, ellipsePts(v(0, D.y), 9, 2.3, 0, Math.PI, 16), { width: s.w * 0.6 }),
    // finger ring on the right
    stroke(s, [v(25, D.y - 2), v(33, D.y - 7), v(40, D.y - 4), v(38, D.y + 1), v(30, D.y + 2)], { width: s.w * 0.9 }),
    stroke(s, [v(28, D.y - 2), v(33, D.y - 4.5), v(36.5, D.y - 3), v(35, D.y - 0.6), v(30, D.y)], { width: s.w * 0.6 }),
  );
  const drips = [[-6.5, 7], [-2.5, 4], [3.5, 10], [6.5, 3]];
  const candlePart = fig(
    seg(s, v(-cw, top), v(-cw, D.y - 7.5)), seg(s, v(cw, top), v(cw, D.y - 7.5)),
    ellipse(s, v(0, top), cw, 1.8, { width: s.w * 0.8 }),
    ...drips.map(([x, L]) => stroke(s, [v(x, top + 0.8), v(x + 0.3, top + L * 0.6), ...ellipsePts(v(x + 0.6, top + L), 1, 1.1, Math.PI, 0, 6), v(x + 1.4, top + 1.2)], { width: s.w * 0.55 })),
  );
  const wick = fig(stroke(s, [v(0, top), v(0.3, top - 3), v(-0.4, top - 5.5)], { width: s.w * 0.9 }));
  const fb = top - 5;
  const outer = [v(0, fb + 1.5), v(-4.5, fb - 3), v(-4.2, fb - 9), v(-1.5, fb - 17), v(0.6, fb - 24), v(2.2, fb - 16), v(4.6, fb - 8), v(4.2, fb - 2.5)];
  const inner = [v(0, fb - 0.5), v(-2, fb - 3.5), v(-1.4, fb - 8), v(0.3, fb - 13), v(1.8, fb - 8), v(2, fb - 3.5)];
  const flame = on ? fig(closedStroke(s, outer, { width: s.w * 0.9, wobble: 0.15 }), closedStroke(s, inner, { width: s.w * 0.45, alpha: 0.8 }), shadeIn(s, insidePoly(inner), [-3, fb - 13, 6, 13], { tone: (p) => clamp((p.y - (fb - 8)) / 7), spacing: 0.6, angle: Math.PI / 2 })) : new Figure([]);
  const F = v(0, fb - 10);
  const glow = on
    ? fig(...Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2 + 0.13; const r0 = i % 2 ? 15 : 13, r1 = i % 2 ? 19 : 24; return seg(s, add(F, v(Math.cos(a) * r0 * 0.8, Math.sin(a) * r0)), add(F, v(Math.cos(a) * r1 * 0.8, Math.sin(a) * r1)), { width: s.w * 0.4, alpha: 0.6 }); }).filter((_, i) => { const a = (i / 12) * Math.PI * 2 + 0.13; return Math.sin(a) < 0.35; }))
    : fig(stroke(s, [v(-0.4, top - 5.5), v(-2, top - 11), v(1.5, top - 17), v(-1, top - 24), v(3, top - 30)], { width: s.w * 0.5, alpha: 0.65 }));
  const shade = fig(
    shadeIn(s, insideRect(1.5, top + 1.5, cw - 1.5, D.y - 7.5 - top - 1.5), [0, top, cw, D.y - top], { tone: (p) => 0.2 + p.x / cw * 0.8, spacing: 1, angle: Math.PI / 2 }),
    shadeIn(s, (p) => p.x > 3 && ((p.x / 27) ** 2 + ((p.y - D.y - 3) / 6.2) ** 2 < 1) && ((p.x / 28) ** 2 + ((p.y - D.y) / 6.5) ** 2 > 1), [0, D.y, 28, 10], { tone: (p) => 0.3 + p.x / 30, spacing: 0.9, angle: Math.PI / 2 }),
    shadeIn(s, (p) => p.x > 2 && p.x < 8.5 && p.y > D.y - 6.6 && p.y < D.y + 1.5, [0, D.y - 7, 9, 9], { tone: 0.8, spacing: 0.8, angle: Math.PI / 2 }),
    groundShadow(s, v(10, D.y + 9), 30, 2.2, { tone: (p) => 0.55 - Math.abs(p.x - 10) / 60 }),
  );
  return place(c, { holder, candle: candlePart, wick, flame, glow, shade });
});

/**
 * A cup of tea on its saucer, steam rising: a flared cup with a looped
 * handle, the dark tea surface, the saucer's well and rim. `steam: false`
 * lets it go cold. Parts: saucer, cup, handle, tea, shade, steam.
 */
export const teacup = define({
  key: "teacup", category: "world", tr: "çay fincanı", en: "cup of tea",
  use: "a break, everyday life, a small goal (make tea: the classic planning example), warmth",
  parts: ["saucer", "cup", "handle", "tea", "shade", "steam"],
}, (c: Vec, o: ObjOpts & { steam?: boolean } = {}) => {
  const s = scale(o, 220);
  const S = v(0, 36), rim = v(0, -4), rx = 27, ry = 6.5;
  const saucer = fig(
    ellipse(s, S, 44, 9.5),
    stroke(s, [v(-44, S.y), v(-42, S.y + 3), ...ellipsePts(v(0, S.y + 3), 41, 8.5, Math.PI, 0, 30).slice(1, -1), v(42, S.y + 3), v(44, S.y)]),
    stroke(s, ellipsePts(S, 22, 4.6, -0.2, Math.PI + 0.2, 20), { width: s.w * 0.45, alpha: 0.7 }),
  );
  const leftSide = [v(-rx, rim.y), v(-25.5, 8), v(-20, 22), v(-13, 31)];
  const rightSide = [v(rx, rim.y), v(25.5, 8), v(20, 22), v(13, 31)];
  const cupPoly = [...dense(leftSide, 1), ...ellipsePts(v(0, 31), 13, 3, Math.PI, 0, 16), ...dense(rightSide, 1).reverse(), ...ellipsePts(rim, rx, ry, 0, -Math.PI, 30)];
  const cup = fig(
    ellipse(s, rim, rx, ry, { width: s.w }),
    ellipse(s, v(0, rim.y + 0.4), rx - 1.6, ry - 1.2, { width: s.w * 0.45, alpha: 0.75, from: Math.PI, to: Math.PI * 2 }),
    stroke(s, leftSide), stroke(s, rightSide),
    stroke(s, ellipsePts(v(0, 31), 13, 3, Math.PI, 0, 16), { width: s.w * 0.9 }),
    stroke(s, ellipsePts(v(0, 33), 13.5, 3.2, Math.PI * 0.95, Math.PI * 0.05, 16), { width: s.w * 0.55 }),
    stroke(s, ellipsePts(v(0, 3), 26.2, 6, 0.15, Math.PI - 0.15, 20), { width: s.w * 0.4, alpha: 0.6 }),
  );
  const handle = fig(
    stroke(s, [v(25.4, 1), v(33, -1), v(39, 4), v(36, 13), v(24, 18.5)], { width: s.w }),
    stroke(s, [v(25.6, 5), v(32, 3.5), v(34.5, 6.5), v(32, 11), v(23.5, 14)], { width: s.w * 0.7 }),
  );
  const tea = fig(
    ellipse(s, v(0, rim.y + 1.6), rx - 3.5, ry - 2, { width: s.w * 0.5 }),
    shadeIn(s, insideEllipse(v(0, rim.y + 1.6), rx - 3.6, ry - 2.1), [-rx, rim.y - ry, 2 * rx, 2 * ry], { tone: (p) => 0.55 + 0.45 * clamp((p.x + 10) / 25) - (Math.hypot((p.x + 10) / 6, (p.y - rim.y) / 1.5) < 1 ? 1 : 0), spacing: 0.8, angle: 0.05 }),
  );
  const shade = fig(
    shadeIn(s, and(insidePoly(cupPoly), not(insideEllipse(rim, rx, ry))), [-rx, rim.y, 2 * rx, 40], { tone: (p) => lit(v(-8, 4), 28)(p) + 0.05, spacing: 1.2, angle: Math.PI * 0.42, curl: 0.12, cross: true }),
    shadeIn(s, insidePoly([v(25.4, 1), v(33, -1), v(39, 4), v(36, 13), v(24, 18.5), v(23.5, 14), v(32, 11), v(34.5, 6.5), v(32, 3.5), v(25.6, 5)]), [23, -2, 17, 21], { tone: (p) => clamp((p.y - 2) / 14) + 0.1, spacing: 0.9 }),
    shadeIn(s, (p) => insideEllipse(v(8, 33.5), 22, 5)(p) && !insidePoly(cupPoly)(p) && insideEllipse(S, 44, 9.5)(p), [-15, 28, 46, 12], { tone: 0.75, spacing: 1, angle: 0 }),
    shadeIn(s, (p) => p.x > 6 && insideEllipse(v(0, S.y + 3), 41, 8.5)(p) && !insideEllipse(S, 44, 9.5)(p), [0, S.y, 44, 12], { tone: (p) => 0.3 + p.x / 50, spacing: 0.9, angle: Math.PI / 2 }),
    groundShadow(s, v(10, S.y + 10.5), 40, 2.4, { tone: (p) => 0.5 - Math.abs(p.x - 10) / 90 }),
  );
  const wisp = (x: number, h: number, ph: number) => stroke(s, Array.from({ length: 9 }, (_, i) => v(x + Math.sin(i * 0.9 + ph) * 3.2 + i * 0.5, rim.y - 6 - (i / 8) * h)), { width: s.w * 0.55, alpha: 0.65, taper: [0.3, 0.5] });
  const steam = o.steam === false ? new Figure([]) : fig(wisp(-9, 34, 0), wisp(0, 42, 1.8), wisp(9, 30, 3.4));
  return place(c, { saucer, cup, handle, tea, shade, steam });
});

/**
 * A safety bicycle in side view (Leonardo would approve): spoked wheels, a
 * diamond frame of tubes, fork, handlebars, a sprung saddle, the chain drive.
 * Handles: `rear` and `front` are groups at the hubs; rotate them to roll
 * (also `crank`, at the bottom bracket). Parts: shade, rear, front, frame, drive, crank, saddle, bars.
 */
export const bicycle = define({
  key: "bicycle", category: "world", tr: "bisiklet", en: "bicycle",
  use: "balance and control (feedback), learning a skill by practice, a machine that amplifies effort",
  parts: ["shade", "rear", "front", "frame", "drive", "crank", "saddle", "bars"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 200);
  const RH = v(-38, 20), FH = v(38, 20), BB = v(-4, 24), R = 23;
  const SC = v(-12, -10), HT = v(24, -10), HB = v(27, -1);
  const wheel = (hub: Vec, ph: number) => {
    const st: Stroke[] = [ring(s, v(0, 0), R, { width: s.w * 1.1 }), ring(s, v(0, 0), R - 2.4, { width: s.w * 0.6 }), ring(s, v(0, 0), 2.4, { width: s.w * 0.6 })];
    for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2 + ph; st.push(seg(s, polar(a + (i % 2 ? 0.3 : -0.3), 2), polar(a, R - 2.6), { width: s.w * 0.3, alpha: 0.85 })); }
    st.push(...blot(s, v(0, 0), 0.9));
    return new Group([new Figure(st)]).at(hub.x * s.k, hub.y * s.k);
  };
  const tube = (a: Vec, b: Vec, w = 1.5) => {
    const d = sub(b, a), L = Math.hypot(d.x, d.y), n = v((-d.y / L) * w / 2, (d.x / L) * w / 2);
    return [seg(s, add(a, n), add(b, n), { width: s.w * 0.9 }), seg(s, sub(a, n), sub(b, n), { width: s.w * 0.9 })];
  };
  const frame = fig(
    ...tube(BB, SC, 1.8), ...tube(SC, HT, 1.6), ...tube(HB, BB, 1.9), ...tube(HT, HB, 2.4),
    ...tube(BB, RH, 1.2), ...tube(SC, RH, 1.1),
    stroke(s, [HB, v(30, 6), v(34, 14), FH], { width: s.w * 0.9 }), stroke(s, [v(HB.x + 1.6, HB.y), v(31.6, 6), v(35.4, 14), v(FH.x + 1, FH.y)], { width: s.w * 0.55 }),
    seg(s, SC, v(-13.5, -15), { width: s.w * 0.9 }),
  );
  const bars = fig(
    seg(s, HT, v(22.5, -16), { width: s.w * 0.9 }),
    stroke(s, [v(26, -16.5), v(22.5, -16), v(17, -17), v(13, -16)], { width: s.w * 1.1 }),
    stroke(s, [v(13, -16), v(10, -13.5)], { width: s.w * 2.2 }),
  );
  const saddle = fig(
    closedStroke(s, [v(-22, -17), v(-14, -19.5), v(-5, -18.5), v(-6.5, -16.5), v(-16, -15), v(-22.5, -15.5)], { width: s.w * 0.9, wobble: 0.15 }),
    stroke(s, [v(-19, -15.2), v(-19.5, -13.5), v(-18.5, -12.5), v(-19.5, -11.5), v(-18.5, -10.5)], { width: s.w * 0.5 }),
    stroke(s, [v(-15, -15.2), v(-15.5, -13.5), v(-14.5, -12.5), v(-15.5, -11.5), v(-14, -10.5)], { width: s.w * 0.5 }),
    shadeIn(s, insidePoly([v(-22, -17), v(-14, -19.5), v(-5, -18.5), v(-6.5, -16.5), v(-16, -15), v(-22.5, -15.5)]), [-23, -20, 18, 6], { tone: (p) => 0.3 + (p.y + 19) / 5, spacing: 0.8 }),
  );
  const ca = 0.6;
  const crankFig = new Figure([
    ring(s, v(0, 0), 7, { width: s.w * 0.8 }), ring(s, v(0, 0), 5.4, { width: s.w * 0.4 }),
    ...Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * Math.PI * 2; return seg(s, polar(a, 7), polar(a, 8), { width: s.w * 0.35 }); }),
    seg(s, v(0, 0), polar(ca, 11), { width: s.w * 1.1 }), seg(s, v(0, 0), polar(ca + Math.PI, 11), { width: s.w * 1.1 }),
    ...segs(s, [add(polar(ca, 11), v(-3, -1)), add(polar(ca, 11), v(3, -1)), add(polar(ca, 11), v(3, 1)), add(polar(ca, 11), v(-3, 1))], { width: s.w * 0.6 }, true),
    ...segs(s, [add(polar(ca + Math.PI, 11), v(-3, -1)), add(polar(ca + Math.PI, 11), v(3, -1)), add(polar(ca + Math.PI, 11), v(3, 1)), add(polar(ca + Math.PI, 11), v(-3, 1))], { width: s.w * 0.6 }, true),
    ...blot(s, v(0, 0), 1),
  ]);
  const crank = new Group([crankFig]).at(BB.x * s.k, BB.y * s.k);
  const drive = fig(
    stroke(s, [v(BB.x, BB.y - 7.5), v(RH.x, RH.y - 3.2)], { width: s.w * 0.5 }), stroke(s, [v(BB.x, BB.y + 7.5), v(RH.x, RH.y + 3.2)], { width: s.w * 0.5 }),
    ring(s, RH, 3.4, { width: s.w * 0.6 }),
  );
  const rear = wheel(RH, 0), front = wheel(FH, 0.17);
  const shade = fig(
    stroke(s, [v(-66, 43.5), v(-20, 43.8), v(30, 43.2), v(66, 43.6)], { width: s.w * 0.6 }),
    groundShadow(s, v(-34, 45.5), 20, 1.6, { tone: (p) => 0.6 - Math.abs(p.x + 34) / 40 }), groundShadow(s, v(42, 45.5), 20, 1.6, { tone: (p) => 0.6 - Math.abs(p.x - 42) / 40 }),
  );
  return place(c, { shade, rear, front, frame, drive, crank, saddle, bars });
});

/**
 * A pendulum in a wooden frame: a block base, two turned posts and a crossbar, a rod and
 * a hatched bob, and the faint arc of its swing. `angle` (radians, default
 * 0.35) sets where it is; `swing` is a group at the pivot, rotate it to
 * animate. Parts: stand, arc, swing, shade.
 */
export const pendulum = define({
  key: "pendulum", category: "world", tr: "sarkaç", en: "pendulum",
  use: "oscillation, dynamics, time, a simple physical system an agent can model and predict",
  parts: ["stand", "arc", "shade", "swing"],
}, (c: Vec, o: ObjOpts & { angle?: number } = {}) => {
  const s = scale(o, 240);
  const piv = v(0, -42), Lr = 60, rb = 9, amp = 0.42;
  const by = 40, bh = 6, px = 40, top = -50;
  const stand = fig(
    ...segs(s, [v(-50, by), v(50, by), v(50, by + bh), v(-50, by + bh)], {}, true),
    ...segs(s, [v(-50, by), v(-44, by - 4.5), v(56, by - 4.5), v(50, by)]), seg(s, v(56, by - 4.5), v(56, by + bh - 4.5)), seg(s, v(56, by + bh - 4.5), v(50, by + bh)),
    // two turned posts and a crossbar
    ...[-px, px].flatMap((x) => [
      seg(s, v(x - 2.4, by - 2.2), v(x - 2.4, top + 4)), seg(s, v(x + 2.4, by - 2.2), v(x + 2.4, top + 4)),
      ellipse(s, v(x, by - 2.2), 4.2, 1.2, { width: s.w * 0.6 }), ellipse(s, v(x, by - 6), 3, 0.9, { width: s.w * 0.4 }),
      ellipse(s, v(x, top + 8), 3, 0.9, { width: s.w * 0.4 }),
    ]),
    ...segs(s, [v(-px - 5, top + 4), v(px + 5, top + 4), v(px + 5, top), v(-px - 5, top)], {}, true),
    ...segs(s, [v(-px - 5, top), v(-px - 2, top - 2.5), v(px + 8, top - 2.5), v(px + 5, top)]), seg(s, v(px + 8, top - 2.5), v(px + 8, top + 1.5)), seg(s, v(px + 8, top + 1.5), v(px + 5, top + 4)),
    // the hanger
    ...segs(s, [v(-2.5, top + 4), v(-1.5, piv.y - 1.5), v(1.5, piv.y - 1.5), v(2.5, top + 4)], { width: s.w * 0.7 }),
  );
  const arcPts = Array.from({ length: 31 }, (_, i) => { const a = -amp + (2 * amp * i) / 30; return add(piv, v(Math.sin(a) * (Lr + rb + 3), Math.cos(a) * (Lr + rb + 3))); });
  const arc = new Figure([
    ...Array.from({ length: 15 }, (_, i) => stroke(s, arcPts.slice(i * 2, i * 2 + 2), { width: s.w * 0.45, alpha: 0.6 })),
    ...[-amp, amp, 0].map((a) => seg(s, add(piv, v(Math.sin(a) * (Lr + rb + 1.5), Math.cos(a) * (Lr + rb + 1.5))), add(piv, v(Math.sin(a) * (Lr + rb + 4.5), Math.cos(a) * (Lr + rb + 4.5))), { width: s.w * 0.5, alpha: 0.7 })),
    seg(s, piv, add(piv, v(0, Lr + rb + 6)), { width: s.w * 0.3, alpha: 0.4 }),
  ]);
  const shade = fig(
    shadeIn(s, insidePoly([v(50, by), v(56, by - 4.5), v(56, by + bh - 4.5), v(50, by + bh)]), [50, by - 5, 7, bh + 5], { tone: 0.95, spacing: 0.9, angle: Math.PI / 2 }),
    shadeIn(s, insideRect(-50, by, 100, bh), [-50, by, 100, bh], { tone: (p) => 0.2 + 0.5 * (p.x + 50) / 100, spacing: 1.3 }),
    ...[-px, px].map((x) => shadeIn(s, insideRect(x + 0.3, top + 4, 2, by - 2.5 - top - 4), [x, top + 4, 3, by - top], { tone: 0.85, spacing: 0.9, angle: Math.PI / 2 })),
    shadeIn(s, insideRect(-px - 5, top + 1.5, 2 * px + 10, 2.5), [-px - 5, top, 2 * px + 10, 4], { tone: (p) => 0.3 + 0.5 * (p.x + px) / (2 * px), spacing: 1.2 }),
    shadeIn(s, insidePoly([v(px + 5, top), v(px + 8, top - 2.5), v(px + 8, top + 1.5), v(px + 5, top + 4)]), [px + 5, top - 3, 4, 8], { tone: 0.9, spacing: 0.7, angle: Math.PI / 2 }),
  );
  const B = v(0, Lr);
  const bob = fig(
    ring(s, B, rb, { width: s.w }),
    shadeIn(s, insideEllipse(B, rb, rb), [-rb, Lr - rb, 2 * rb, 2 * rb], { tone: (p) => lit(B, rb)(p) + 0.1, spacing: 0.85, cross: true, curl: 0.2 }),
  );
  const rod = fig(seg(s, v(0, 0), v(0, Lr - rb), { width: s.w * 0.7 }), ring(s, v(0, 0), 1.6, { width: s.w * 0.7 }), ...blot(s, v(0, 0), 0.6));
  const swing = Object.assign(new Group([rod.named("rod"), bob.named("bob")]).at(piv.x * s.k, piv.y * s.k).rotated(-(o.angle ?? 0.35)), { rod, bob });
  return Object.assign(place(c, { stand, arc, shade, swing }), { pivot: scene(c, s, piv) });
});

