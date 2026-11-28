// Finished drawings as data. A portrait takes seconds to trace from its photo;
// saved as strokes it loads instantly and animates exactly like the original:
//
//   saveStrokes(await person("turing"), "people/turing/strokes.json", { name: "Alan Turing" });
//   const t = loadStrokes("people/turing/strokes.json").at(960, 540);
//   s.play(draw(t.outline, { duration: 3 }), draw(t.shade, { duration: 8 }));
//
// File: { version, name, size: [w, h], parts: { outline: [...], layer1: [...], ... } }.
// Each stroke is { w: width, c: colour, a: alpha, p: [x, y, pressure, x, y, pressure, ...] }
// in drawing order, centred on the figure's origin.
import { readFileSync, writeFileSync } from "node:fs";
import { Figure, Group } from "./node.ts";
import type { Stroke } from "./stroke.ts";

type StrokeData = { w: number; c: string; a: number; p: number[] };
export type StrokeFile = { version: 1; name?: string; size?: [number, number]; parts: Record<string, StrokeData[]> };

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

/** The figures of a drawing by name: a Figure, or a Group whose leaves are named Figures. */
function leaves(n: Figure | Group, out: Record<string, Figure> = {}, fallback = "strokes") {
  if (n instanceof Figure) out[n.name || fallback] = n;
  else n.items.forEach((c, i) => leaves(c as any, out, `${fallback}${i + 1}`));
  return out;
}

/** Write a drawing's strokes to JSON (portraits: parts outline, layer1..layer4). */
export function saveStrokes(fig: Figure | Group, path: string, meta: { name?: string; size?: [number, number] } = {}) {
  const parts: Record<string, StrokeData[]> = {};
  for (const [k, f] of Object.entries(leaves(fig))) parts[k] = f.strokes.map(toData);
  const file: StrokeFile = { version: 1, ...meta, parts };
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
  const layers = Object.keys(parts).filter((k) => /^layer\d+$/.test(k)).sort().map((k) => parts[k]);
  const shade = layers.length ? new Group(layers).named("shade") : undefined;
  const items = [parts.outline, shade, ...Object.keys(parts).filter((k) => k !== "outline" && !/^layer\d+$/.test(k)).map((k) => parts[k])].filter(Boolean) as (Figure | Group)[];
  return Object.assign(new Group(items), { parts, outline: parts.outline, shade, layers }) as Drawing;
}
