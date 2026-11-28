// Full-bleed ink cover from an own photo: the photo is cut to the frame (no paper margin,
// no vignette) and drawn edge to edge. Pair with `tools/photo_wash.py --full` for color.
//   node --experimental-strip-types --no-warnings tools/photo_cover.ts <photo.jpg> <out.png> [--size 1920x1080] [--focus 0.5,0.5] [--gamma 1.9] [--levels 0.12,0.995]
// --focus is the point of the photo (0..1) kept at the centre of the crop, as far as the edges allow.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { writeFileSync } from "node:fs";
import { Scene, loadTone, portrait } from "../src/index.ts";

const args = process.argv.slice(2);
const [photo, out] = args;
const opt = (k: string, d: string) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const [W, H] = opt("size", "1920x1080").split("x").map(Number);
const [fx, fy] = opt("focus", "0.5,0.5").split(",").map(Number);
const gamma = Number(opt("gamma", "1.9"));
const levels = opt("levels", "0.12,0.995").split(",").map(Number) as [number, number];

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
const p = portrait(t, { height: H, levels, gamma, vignette: false });
const s = new Scene({ width: W, height: H });
s.add(p.at(W / 2, H / 2));
s.snap(out);
// the cut photo, for the wash step
writeFileSync(out.replace(/\.png$/, "") + "-photo.png", cut.toBuffer("image/png"));
rmSync(tmp, { recursive: true });
console.log(out);
