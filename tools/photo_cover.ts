// Full-bleed ink cover from an own photo: the photo is cut to the frame (no paper margin,
// no vignette) and drawn edge to edge. Pair with `tools/photo_wash.py --full` for color.
//   node --experimental-strip-types --no-warnings tools/photo_cover.ts <photo.jpg> <out.png> [--size 1920x1080] [--focus 0.5,0.5] [--gamma 1.9] [--levels 0.02,0.995] [--edge 0.05] [--seed 7]
// --focus is the point of the photo (0..1) kept at the centre of the crop, as far as the edges allow.
// --edge: the drawing stops short of the frame all the way round, along a wavy, random line
//   (from a quarter of this fraction of the width to one and a half times it), so the edges read as a drawing,
//   not a cut photo. It never touches the frame and has no straight stretch. 0 = straight to the
//   edge. The same edge is written as <out>-edge.png; photo_wash.py --full makes it the alpha.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { writeFileSync } from "node:fs";
import { Scene, loadTone, portrait, rng, type Tone } from "../src/index.ts";

const args = process.argv.slice(2);
const [photo, out] = args;
const opt = (k: string, d: string) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const [W, H] = opt("size", "1920x1080").split("x").map(Number);
const [fx, fy] = opt("focus", "0.5,0.5").split(",").map(Number);
const gamma = Number(opt("gamma", "1.9"));
const edge = Number(opt("edge", "0.05"));
const seed = Number(opt("seed", "7"));

/** Smooth random field on the tone grid: a few octaves of interpolated value noise, 0..1. */
function field(w: number, h: number, r: ReturnType<typeof rng>, cells: number[]): Float32Array {
  const out = new Float32Array(w * h);
  let total = 0;
  cells.forEach((c, o) => {
    const gw = c + 2, gh = Math.ceil((c * h) / w) + 2, amp = 1 / (o + 1);
    const g = Array.from({ length: gw * gh }, () => r.range(0, 1));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const fx = (x / w) * c, fy = (y / w) * c, ix = Math.floor(fx), iy = Math.floor(fy);
      const tx = fx - ix, ty = fy - iy, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const a = g[iy * gw + ix], b = g[iy * gw + ix + 1], cc = g[(iy + 1) * gw + ix], d = g[(iy + 1) * gw + ix + 1];
      out[y * w + x] += amp * ((a * (1 - sx) + b * sx) * (1 - sy) + (cc * (1 - sx) + d * sx) * sy);
    }
    total += amp;
  });
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

/** Ragged edge: 1 inside, 0 where the drawing has stopped; random depth along every side. */
function raggedEdge(t: Tone): Float32Array {
  const m = new Float32Array(t.w * t.h).fill(1);
  if (edge <= 0) return m;
  const n = field(t.w, t.h, rng(seed), [7, 19, 47]);
  const depth = edge * t.w, soft = 0.012 * t.w;
  for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) {
    const i = y * t.w + x;
    const d = Math.min(x, t.w - 1 - x, y, t.h - 1 - y);
    // always inside the frame (a quarter of the depth at least), going in and out at random along
    // every side, sometimes deep, so no stretch of the edge is straight
    const reach = depth * (0.25 + 1.25 * Math.min(1, Math.max(0, (n[i] - 0.3) / 0.5)));
    m[i] = Math.min(1, Math.max(0, (d - reach) / soft));
  }
  return m;
}
const levels = opt("levels", "0.02,0.995").split(",").map(Number) as [number, number];

// cut the photo to the frame's aspect around the focus point
const img = await loadImage(photo);
const k = Math.max(W / img.width, H / img.height);
const cw = W / k, ch = H / k;
const sx = Math.min(Math.max(fx * img.width - cw / 2, 0), img.width - cw);
const sy = Math.min(Math.max(fy * img.height - ch / 2, 0), img.height - ch);
const cut = createCanvas(Math.round(W), Math.round(H));
cut.getContext("2d").drawImage(img, sx, sy, cw, ch, 0, 0, W, H);
const tmp = mkdtempSync(join(tmpdir(), "ink-cover-"));
const cutPath = join(tmp, "cut.png");
writeFileSync(cutPath, cut.toBuffer("image/png"));

const t = await loadTone(cutPath, { maxSize: 1400 });
const keep = raggedEdge(t);
{
  const c = createCanvas(t.w, t.h), ctx = c.getContext("2d"), img = ctx.createImageData(t.w, t.h);
  for (let i = 0; i < keep.length; i++) { const v = Math.round(keep[i] * 255); img.data.set([v, v, v, 255], i * 4); }
  ctx.putImageData(img, 0, 0);
  writeFileSync(out.replace(/\.png$/, "") + "-edge.png", c.toBuffer("image/png"));
}
// a loose, wide-spaced first layer, so the light parts (sky, water, paper-white stone) are drawn too
const layers = [
  { at: 0.07, angle: 0.25, spacing: 11 },
  { at: 0.2, angle: 0 },
  { at: 0.42, angle: 1.3 },
  { at: 0.62, angle: -Math.PI / 4 },
  { at: 0.8, angle: 0.45, spacing: 3.6 },
];
const p = portrait(t, { height: H, levels, gamma, layers, vignette: false, fade: { w: t.w, h: t.h, d: keep } });
const s = new Scene({ width: W, height: H });
s.add(p.at(W / 2, H / 2));
s.snap(out);
// the cut photo, for the wash step
writeFileSync(out.replace(/\.png$/, "") + "-photo.png", cut.toBuffer("image/png"));
rmSync(tmp, { recursive: true });
console.log(out);
