// The same Turing strokes drawn with every pen, side by side.
//   node --experimental-strip-types examples/pens.ts [out.png] [--video out.mp4] [--pens brush,pencil,...]
import { Scene, draw, fadeIn, palette, person, text, type PenKind } from "../src/index.ts";

const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const kinds = (arg("--pens") ?? "fountain,brush,pencil,charcoal,watercolor").split(",") as PenKind[];
const label: Record<PenKind, string> = { fountain: "fountain pen", brush: "brush", pencil: "pencil", charcoal: "charcoal", ballpoint: "ballpoint", watercolor: "watercolour", felt: "felt-tip" };
const n = kinds.length;
const cw = 520, W = cw * n, H = 900;
const s = new Scene({ width: W, height: H });
const figs = [];
for (let i = 0; i < n; i++) {
  const p = (await person("turing", { height: 740 })).at(cw * i + cw / 2, 410).withPen(kinds[i]);
  const t = text(label[kinds[i]], { size: 34, color: palette.sepia }).at(cw * i + cw / 2, 845);
  figs.push({ p, t });
}
const out = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : "out/pens.png";
for (const f of figs) s.add(f.p, f.t);
s.snap(out);
console.log(out);
const vid = arg("--video");
if (vid) {
  const v = new Scene({ width: W, height: H });
  v.play(...figs.map((f) => draw(f.p.outline, { duration: 2.5 })));
  v.play(...figs.map((f) => draw(f.p.shade, { duration: 6 })));
  v.play(...figs.map((f) => fadeIn(f.t, { duration: 0.6 })));
  v.wait(1.5);
  await v.render(vid, { width: Math.min(W, 1920) });
  console.log(vid);
}
