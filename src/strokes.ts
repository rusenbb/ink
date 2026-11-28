// Finished drawings as data. A portrait takes seconds to trace from its photo;
// saved as strokes it loads instantly and animates exactly like the original:
//
//   saveStrokes(await person("turing"), "people/turing/strokes.json", { name: "Alan Turing" });
//   const t = loadStrokes("people/turing/strokes.json").at(960, 540);
//   s.play(draw(t.outline, { duration: 3 }), draw(t.shade, { duration: 8 }));
//
// File: { version, name, size: [w, h], parts: { outline: [...], layer1: [...], ... } }.
// Each stroke is { w: width, c: colour, a: alpha, p: [x, y, pressure, x, y, pressure, ...] }
// in drawing order, centred on the figure's origin. Nested transforms are baked in.
// Any drawing works (agents, logos, diagrams): labels are kept as `texts` and 3D
// figures as their 3D lines in `solids` (so they still turn with the camera);
// `order` lists every part in drawing order.
import { readFileSync, writeFileSync } from "node:fs";
import { Figure, Group, type Node } from "./node.ts";
import { type Mat, I, matMul, matScale, type Stroke } from "./stroke.ts";
import { Text, type TextOpts } from "./text.ts";
import { Figure3D, type Line3, type Tri } from "./three.ts";

type StrokeData = { w: number; c: string; a: number; p: number[] };
type TextData = { text: string; x: number; y: number; scale: number; rotation: number; o: TextOpts };
type SolidData = { x: number; y: number; scale: number; unit: number; lines: Line3[]; occluders: Tri[] };
export type StrokeFile = {
  version: 1; name?: string; size?: [number, number];
  parts: Record<string, StrokeData[]>;
  texts?: Record<string, TextData>;
  solids?: Record<string, SolidData>;
  order?: string[];
};

const r1 = (x: number) => Math.round(x * 10) / 10;
const r2 = (x: number) => Math.round(x * 100) / 100;

// the pen samples every ~1.5 px; every other point is plenty to redraw it (half the file)
const toData = (s: Stroke): StrokeData => ({
  w: r2(s.width), c: s.color, a: r2(s.alpha),
  p: s.pts.filter((_, i) => i % 2 === 0 || i === s.pts.length - 1).flatMap((q) => [r1(q.x), r1(q.y), r2(q.p)]),
});
const fromData = (d: StrokeData): Stroke => {
  const pts = [];
  for (let i = 0; i + 2 < d.p.length; i += 3) pts.push({ x: d.p[i], y: d.p[i + 1], p: d.p[i + 2] });
  return { pts, width: d.w, color: d.c, alpha: d.a };
};

const bake = (s: Stroke, m: Mat): Stroke => {
  if (m.every((x, i) => x === I[i])) return s;
  const k = matScale(m);
  return { ...s, width: s.width * k, pts: s.pts.map((q) => ({ x: m[0] * q.x + m[2] * q.y + m[4], y: m[1] * q.x + m[3] * q.y + m[5], p: q.p })) };
};

/** Write a drawing to JSON (portraits: parts outline, layer1..layer4). The root's own transform is not saved. */
export function saveStrokes(root: Node, path: string, meta: { name?: string; size?: [number, number] } = {}) {
  const file: StrokeFile = { version: 1, ...meta, parts: {} };
  const order: string[] = [];
  const key = (n: Node, fallback: string) => {
    let k = n.name || fallback, i = 2;
    while (order.includes(k)) k = `${n.name || fallback}-${i++}`;
    order.push(k);
    return k;
  };
  const walk = (n: Node, m: Mat, fallback: string) => {
    if (n instanceof Figure) file.parts[key(n, fallback)] = n.strokes.map((s) => toData(bake(s, m)));
    else if (n instanceof Group) n.items.forEach((c, i) => walk(c, matMul(m, c.localMatrix()), `${fallback}${i + 1}`));
    else if (n instanceof Text) {
      (file.texts ??= {})[key(n, fallback)] = { text: n.text, x: r1(m[4]), y: r1(m[5]), scale: r2(matScale(m)), rotation: r2(Math.atan2(m[1], m[0])), o: n.o };
    } else if (n instanceof Figure3D) {
      (file.solids ??= {})[key(n, fallback)] = { x: r1(m[4]), y: r1(m[5]), scale: r2(matScale(m)), unit: n.unit, lines: n.lines, occluders: n.occluders };
    } else console.warn(`ink: saveStrokes skips a ${n.constructor.name}`);
  };
  root.reset();
  walk(root, I, "strokes");
  // portraits keep the plain format; anything with labels or 3D lists its drawing order
  if (file.texts || file.solids) file.order = order;
  writeFileSync(path, JSON.stringify(file));
  return path;
}

export type Drawing = Group & { parts: Record<string, Figure>; outline?: Figure; shade?: Group; layers: Figure[] };

/**
 * Load saved strokes. Parts become named Figures; a portrait file gives back
 * .outline and .shade (layer1..n), so it animates like person().
 */
export function loadStrokes(path: string): Drawing {
  const file = JSON.parse(readFileSync(path, "utf8")) as StrokeFile;
  const parts: Record<string, Figure> = {};
  for (const [k, list] of Object.entries(file.parts)) parts[k] = new Figure(list.map(fromData)).named(k);
  if (file.order) {
    const items: Node[] = file.order.map((k) => {
      if (parts[k]) return parts[k];
      const t = file.texts?.[k];
      if (t) return new Text(t.text, t.o).named(k).at(t.x, t.y).scaled(t.scale).rotated(t.rotation);
      const d = file.solids![k];
      const f = new Figure3D(d.unit).named(k).at(d.x, d.y).scaled(d.scale);
      f.lines = d.lines;
      f.occluders = d.occluders ?? [];
      return f;
    });
    return Object.assign(new Group(items), { parts, outline: parts.outline, shade: undefined, layers: [] }) as Drawing;
  }
  const layers = Object.keys(parts).filter((k) => /^layer\d+$/.test(k)).sort().map((k) => parts[k]);
  const shade = layers.length ? new Group(layers).named("shade") : undefined;
  const items = [parts.outline, shade, ...Object.keys(parts).filter((k) => k !== "outline" && !/^layer\d+$/.test(k)).map((k) => parts[k])].filter(Boolean) as (Figure | Group)[];
  return Object.assign(new Group(items), { parts, outline: parts.outline, shade, layers }) as Drawing;
}
