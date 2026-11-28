// The object library's toolkit. Every object in src/objects/ is a layer-3
// figure built only from primitives and components, drawn at one common
// scale so they sit together in a scene: `size` is the object's height in px
// (default 240), and the object is centred on the point you give it.
//
//   const s = scale(o, 240);            // k, w (pen width), P(x, y), seed, R
//   const body = closed([P(-50, 0), ...], { seed: s.seed, width: s.w });
//   const shade = shadeIn(insidePoly(poly), s, { tone: 0.6 });
//   return place(c, { body, shade }, meta);
//
// Coordinates inside an object are in a 100-unit design space (P scales them),
// y down, origin at the object's centre. Light comes from the upper left, so
// shading falls on the lower right, as in Leonardo's and Cajal's plates.
import { type Vec, add, inPoly, polar, rot, spline, v } from "../geom.ts";
import { Figure, Group, type Node } from "../node.ts";
import { rng } from "../rng.ts";
import { pen, type Stroke } from "../stroke.ts";
import { palette } from "../style.ts";
import { circleStroke, dotStrokes, hatch, lineStroke, type Mark } from "../primitives.ts";

export type ObjOpts = Mark & {
  /** Height of the object in px. Default: the object's own default (most are 240). */
  size?: number;
  /** Accent colour for the one part an object may show in red (if it has one). */
  accent?: string;
};

let auto = 101;
export const seedOf = (o: { seed?: number }) => o.seed ?? (auto = (auto * 48271) % 2147483647);

export type Kit = {
  /** scale factor: design units (100 = object height) to px */
  k: number;
  /** main pen width at this scale */
  w: number;
  /** design point -> local px */
  P: (x: number, y: number) => Vec;
  seed: number;
  /** a seeded random source, for details that should vary per seed */
  R: ReturnType<typeof rng>;
  /** a fresh seed for each stroke: s.n() */
  n: () => number;
  o: ObjOpts;
};

/** Scale kit for an object whose default height is `def` px. Design space: height 100. */
export function scale(o: ObjOpts, def = 240): Kit {
  const k = (o.size ?? def) / 100;
  const seed = seedOf(o);
  let i = 0;
  return { k, w: (o.width ?? 2.4) * Math.sqrt(k / 2.4), P: (x, y) => v(x * k, y * k), seed, R: rng(seed), n: () => seed + 1 + i++ * 7, o };
}

// ---------------------------------------------------------------- strokes

/** A smooth open stroke through design points. */
export const stroke = (s: Kit, pts: Vec[], o: Mark = {}): Stroke =>
  pen(spline(pts.map((p) => s.P(p.x, p.y))), { width: s.w, wobble: 0.3, color: s.o.color, ...o, seed: s.n() });

/** A smooth closed outline through design points (wraps around, small overlap). */
export function closedStroke(s: Kit, pts: Vec[], o: Mark = {}): Stroke {
  const ring = [...pts, pts[0], pts[1]];
  return pen(spline(ring.map((p) => s.P(p.x, p.y))), { width: s.w, wobble: 0.3, taper: [0.03, 0.08], color: s.o.color, ...o, seed: s.n() });
}

/** A ruled straight segment between design points. */
export const seg = (s: Kit, a: Vec, b: Vec, o: Mark = {}): Stroke => lineStroke(s.P(a.x, a.y), s.P(b.x, b.y), { width: s.w, color: s.o.color, ...o, seed: s.n() });

/** Straight segments joining design points, each its own ruled stroke (corners = pen lifts). */
export const segs = (s: Kit, pts: Vec[], o: Mark = {}, closedPath = false): Stroke[] => {
  const out: Stroke[] = [];
  const n = closedPath ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) out.push(seg(s, pts[i], pts[(i + 1) % pts.length], o));
  return out;
};

/** A circle in design units. */
export const ring = (s: Kit, c: Vec, r: number, o: Mark & { squash?: number } = {}): Stroke => circleStroke(s.P(c.x, c.y), r * s.k, { width: s.w, color: s.o.color, ...o, seed: s.n() });

/** An ellipse (rx, ry, rotation) in design units, drawn in one stroke. */
export function ellipse(s: Kit, c: Vec, rx: number, ry: number, o: Mark & { rotation?: number; from?: number; to?: number } = {}): Stroke {
  const a0 = o.from ?? s.R.range(0, Math.PI * 2);
  const a1 = o.to ?? a0 + Math.PI * 2 + 0.12;
  const n = Math.max(24, Math.ceil(((Math.abs(a1 - a0) * (rx + ry)) / 2) * s.k / 2));
  const pts: Vec[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    pts.push(s.P(...xy(add(c, rot(v(Math.cos(a) * rx, Math.sin(a) * ry), o.rotation ?? 0)))));
  }
  return pen(pts, { width: s.w, wobble: 0.25, taper: [0.03, 0.08], color: s.o.color, ...o, seed: s.n() });
}
const xy = (p: Vec): [number, number] => [p.x, p.y];

/** Filled ink dot in design units. */
export const blot = (s: Kit, c: Vec, r: number, o: Mark = {}): Stroke[] => dotStrokes(s.P(c.x, c.y), r * s.k, { color: s.o.color, ...o, seed: s.n() });

/** Points of an ellipse arc in design units (for building outlines). */
export const ellipsePts = (c: Vec, rx: number, ry: number, a0 = 0, a1 = Math.PI * 2, n = 24): Vec[] =>
  Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return v(c.x + Math.cos(a) * rx, c.y + Math.sin(a) * ry); });

// ---------------------------------------------------------------- shading

export type ShadeOpts = Mark & {
  /** 0..1 overall darkness. */
  tone?: number | ((p: Vec) => number);
  /** Design-unit spacing between hatch lines (default 2.2). */
  spacing?: number;
  angle?: number;
  cross?: boolean;
  curl?: number;
};

/** Region tests in design units. */
export const insidePoly = (poly: Vec[]) => (p: Vec) => inPoly(p, poly);
export const insideEllipse = (c: Vec, rx: number, ry: number) => (p: Vec) => ((p.x - c.x) / rx) ** 2 + ((p.y - c.y) / ry) ** 2 < 1;
export const insideRect = (x: number, y: number, w: number, h: number) => (p: Vec) => p.x > x && p.x < x + w && p.y > y && p.y < y + h;
export const and = (...f: ((p: Vec) => boolean)[]) => (p: Vec) => f.every((g) => g(p));
export const not = (f: (p: Vec) => boolean) => (p: Vec) => !f(p);

/**
 * Hatching inside a region given in design units. Tone can vary across the
 * region; `lit(c, r)` makes the usual tone for a rounded form lit from the upper left.
 */
export function shadeIn(s: Kit, inside: (p: Vec) => boolean, bbox: [number, number, number, number], o: ShadeOpts = {}): Figure {
  const [x, y, w, h] = bbox;
  const toDesign = (p: Vec) => v(p.x / s.k, p.y / s.k);
  const t = o.tone ?? 0.7;
  const tone = typeof t === "number" ? () => t : (p: Vec) => t(toDesign(p));
  return hatch((p) => inside(toDesign(p)), { x: x * s.k, y: y * s.k, w: w * s.k, h: h * s.k }, {
    width: Math.max(0.75, s.w * 0.5), color: s.o.color, alpha: 0.85, ...o,
    spacing: (o.spacing ?? 2.2) * s.k, tone, seed: s.n(),
  });
}

/** Tone for a round form lit from the upper left: dark at the lower right rim. */
export const lit = (c: Vec, r: number, strength = 1) => (p: Vec) => {
  const dx = (p.x - c.x) / r, dy = (p.y - c.y) / r;
  return Math.max(0, Math.min(1, (0.15 + 0.55 * (dx + dy) * 0.7 + 0.35 * Math.hypot(dx, dy) ** 2) * strength));
};

/** A cast shadow: a flat hatched ellipse on the ground under an object. */
export function groundShadow(s: Kit, c: Vec, rx: number, ry: number, o: ShadeOpts = {}) {
  return shadeIn(s, insideEllipse(c, rx, ry), [c.x - rx, c.y - ry, 2 * rx, 2 * ry], { angle: 0, spacing: 1.6, tone: (p) => 1 - (((p.x - c.x) / rx) ** 2 + ((p.y - c.y) / ry) ** 2) ** 0.7, ...o });
}

// ---------------------------------------------------------------- assembly

export type Meta = {
  /** registry key, kebab-case english: "balance-scale" */
  key: string;
  /** category: mind, choice, chance, search, learning, language, machine, world, everyday, science */
  category: string;
  /** Turkish name for catalogs (rusen's videos are in Turkish and English) */
  tr: string;
  en: string;
  /** one line: what it is for in a video */
  use: string;
};

export type Obj<P extends Record<string, Node> = Record<string, Node>> = Group & P & { meta: Meta };

const RESERVED = new Set(["id", "name", "base", "state", "parent", "items", "lag", "meta", "at", "add", "children", "render", "reset", "world", "inkLength", "strokeCount", "scaled", "rotated", "named", "withLag", "localMatrix", "strokes"]);

/** Name the parts, group them in order (drawing order), centre the group on `c`. */
export function place<T extends Record<string, Node>>(c: Vec, p: T): Obj<T> {
  for (const [k, n] of Object.entries(p)) {
    if (RESERVED.has(k)) throw new Error(`part name "${k}" is reserved by Node/Group; pick another`);
    n.named(k);
  }
  const g = Object.assign(new Group(Object.values(p)), p) as Obj<T>;
  g.at(c.x, c.y);
  return g;
}

/** A Figure from strokes, stroke arrays or other Figures (their strokes are merged, in order). */
export const fig = (...st: (Stroke | Stroke[] | Figure)[]) => new Figure(st.flatMap((x) => (x instanceof Figure ? x.strokes : x)));

export type Maker = (c: Vec, o?: ObjOpts) => Obj;
export type Entry = Meta & { make: Maker; parts: string[] };

/** All objects, by key. Filled by `define` as each category file loads. */
export const objects: Record<string, Entry> = {};

/**
 * Register an object. `make` must build the same drawing for the same seed.
 * Returns `make`, so a category file can `export const scale = define(meta, (c, o) => ...)`.
 */
export function define<M extends (c: Vec, o?: any) => Group>(meta: Meta & { parts: string[] }, make: M): M {
  if (objects[meta.key]) throw new Error(`object "${meta.key}" defined twice`);
  const { parts: _p, ...m } = meta;
  const wrapped = ((c: Vec, o: any = {}) => Object.assign(make(c, o), { meta: m })) as unknown as M;
  objects[meta.key] = { ...meta, make: wrapped as unknown as Maker };
  return wrapped;
}

/** Make any object by key: object("balance-scale", v(960, 540), { size: 300 }). */
export function object(key: string, c: Vec, o: ObjOpts = {}): Obj {
  const e = objects[key];
  if (!e) throw new Error(`unknown object "${key}" (have: ${Object.keys(objects).join(", ")})`);
  return e.make(c, o);
}

export { v, add, rot, polar, palette, rng };
export type { Vec, Node, Stroke, Mark };
export { Figure, Group };
