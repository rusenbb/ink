// Build the object library on disk: one folder per object, plus catalog sheets.
//
//   node --experimental-strip-types --no-warnings tools/library.ts [out] [--only key,key] [--category c] [--no-video] [--catalog-only]
//
// out/objects/<key>/
//   image.png      the finished drawing on paper (1000 x 1000)
//   strokes.json   the strokes (loadStrokes), centred on the origin, at size 240
//   draw.mp4       the drawing being made (~4 s, 720 x 720, 30 fps)
//   meta.json      key, names, category, use, parts, licence
// out/catalogs/objects-<category>.png   one contact sheet per category
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Scene, draw, text, palette, v, saveStrokes, Figure, Group, type Node } from "../src/index.ts";
import { objects, type Entry } from "../src/objects/index.ts";

const args = process.argv.slice(2);
const flag = (f: string) => args.includes(f);
const opt = (f: string) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : undefined; };
const out = args.find((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--") && ["--only", "--category"].includes(args[i - 1]))) ?? "out/library";
const only = opt("--only")?.split(",");
const cat = opt("--category");
const list = Object.values(objects).filter((e) => (!only || only.includes(e.key)) && (!cat || e.category === cat));

/** Bounding box of a node's ink in scene coordinates (after placing it). */
export function bbox(n: Node) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const walk = (m: Node) => {
    if (m instanceof Figure) {
      const w = m.world();
      for (const s of m.strokes) for (const q of s.pts) {
        const x = w[0] * q.x + w[2] * q.y + w[4], y = w[1] * q.x + w[3] * q.y + w[5];
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    for (const c of m.children()) walk(c);
  };
  n.reset(); walk(n);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

/** Make an object so its ink fits a `fit` x `fit` square centred on (cx, cy). */
export function fitted(e: Entry, cx: number, cy: number, fit: number, seed = 7) {
  const probe = e.make(v(0, 0), { seed, size: 200 });
  const b = bbox(probe);
  const size = 200 * Math.min(fit / b.w, fit / b.h);
  const k = size / 200;
  return e.make(v(cx - b.cx * k, cy - b.cy * k), { seed, size });
}

const t0 = Date.now();
if (!flag("--catalog-only")) {
  for (const e of list) {
    const dir = join(out, "objects", e.key);
    mkdirSync(dir, { recursive: true });
    const s = new Scene({ width: 1000, height: 1000 });
    s.add(fitted(e, 500, 500, 760));
    s.snap(join(dir, "image.png"));
    const raw = e.make(v(0, 0), { seed: 7 });
    const b = bbox(raw);
    saveStrokes(raw as unknown as Group, join(dir, "strokes.json"), { name: e.en, size: [Math.round(b.w), Math.round(b.h)] });
    writeFileSync(join(dir, "meta.json"), JSON.stringify({ key: e.key, en: e.en, tr: e.tr, category: e.category, use: e.use, parts: e.parts, make: `object("${e.key}", v(x, y), { size, seed })`, licence: "original drawing, made with ink (rusenbb/ink)" }, null, 2));
    if (!flag("--no-video")) {
      const sv = new Scene({ width: 720, height: 720, fps: 30 });
      sv.play(draw(fitted(e, 360, 360, 540), { duration: 3.5 }));
      sv.wait(1);
      await sv.render(join(dir, "draw.mp4"));
    }
    console.log(`${e.key}  ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
}

// ---------------------------------------------------------------- catalogs
const cats = [...new Set(list.map((e) => e.category))];
mkdirSync(join(out, "catalogs"), { recursive: true });
for (const c of cats) {
  const items = Object.values(objects).filter((e) => e.category === c);
  const per = 12;
  for (let page = 0; page * per < items.length; page++) {
    const chunk = items.slice(page * per, page * per + per);
    const cols = 4, rows = Math.max(2, Math.ceil(chunk.length / cols));
    const s = new Scene({ width: 1920, height: 1080 });
    s.add(text(`OBJECTS · ${c.toUpperCase()}${items.length > per ? ` · ${page + 1}` : ""}`, { size: 36, font: "mono", color: palette.faded }).at(960, 56));
    const cw = 1920 / cols, ch = (1080 - 110) / rows;
    chunk.forEach((e, i) => {
      const cx = (i % cols) * cw + cw / 2, cy = 110 + Math.floor(i / cols) * ch + ch / 2 - 22;
      s.add(fitted(e, cx, cy, Math.min(cw, ch) - 90));
      s.add(text(`${e.key} · ${e.tr}`, { size: 20, font: "mono", color: palette.faded }).at(cx, cy + ch / 2 - 4));
    });
    s.snap(join(out, "catalogs", `objects-${c}${items.length > per ? `-${page + 1}` : ""}.png`));
  }
}
console.log(`${list.length} objects, ${cats.length} catalogs in ${((Date.now() - t0) / 1000).toFixed(1)}s -> ${out}`);
