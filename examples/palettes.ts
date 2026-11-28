// Whole-video palettes: the same drawing re-inked, then a video that changes
// palette (and pen) while it plays.
//   node --experimental-strip-types examples/palettes.ts [outdir] [--video]
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { writeFileSync, mkdirSync } from "node:fs";
import { Scene, line, agent, draw, neuron, palette, paletteTo, palettes, recolor, repen, text, v } from "../src/index.ts";

const dir = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : "out";
mkdirSync(dir, { recursive: true });

function build(s: Scene) {
  const n = neuron({ seed: 11, size: 22 }).at(300, 300);
  const a = agent(v(640, 360), { size: 120, seed: 5 });
  const cap = text("same strokes, another ink", { size: 30, color: palette.sepia }).at(480, 610);
  s.add(n, a, cap);
  s.play(recolor(n.items[2], palette.red, { duration: 0.01 }));
  return { n, a, cap };
}

const names = Object.keys(palettes);
const tw = 960, th = 640, cols = 4;
const sheet = createCanvas(tw * cols / 2, th * Math.ceil(names.length / cols) / 2);
const ctx = sheet.getContext("2d");
for (let i = 0; i < names.length; i++) {
  const s = new Scene({ width: tw, height: th, palette: names[i] });
  build(s);
  s.add(text(names[i], { size: 40, color: palette.ink }).at(110, 60));
  const img = await loadImage(s.frame(s.duration, tw).toBuffer("image/png"));
  ctx.drawImage(img, (i % cols) * tw / 2, Math.floor(i / cols) * th / 2, tw / 2, th / 2);
}
// last tile: the extra inks, as brush strokes
{
  const s = new Scene({ width: tw, height: th, pen: "brush" });
  const inks = ["indigo", "navy", "blue", "teal", "green", "olive", "gold", "ochre", "sanguine", "violet", "graphite", "red"] as const;
  inks.forEach((k, i) => {
    const x = 90 + (i % 2) * 430, y = 110 + Math.floor(i / 2) * 85;
    s.add(line(v(x, y), v(x + 220, y - 14), { color: palette[k], width: 7, seed: 40 + i }));
    s.add(text(k, { size: 30, color: palette.sepia, align: "left" }).at(x + 240, y - 6));
  });
  const img = await loadImage(s.frame(s.duration, tw).toBuffer("image/png"));
  ctx.drawImage(img, (7 % cols) * tw / 2, Math.floor(7 / cols) * th / 2, tw / 2, th / 2);
}
writeFileSync(`${dir}/palettes.png`, sheet.toBuffer("image/png"));
console.log(`${dir}/palettes.png`);

if (process.argv.includes("--video")) {
  const s = new Scene({ width: tw, height: th });
  const n = neuron({ seed: 11, size: 22 }).at(300, 300);
  const a = agent(v(640, 360), { size: 120, seed: 5 });
  s.play(draw(n, { duration: 3 }), draw(a, { duration: 3 }));
  s.play(recolor(n.items[2], palette.red));
  s.wait(0.6);
  s.play(paletteTo(s, "indigo", { duration: 1.6 }));
  s.wait(0.6);
  s.play(repen(n, "watercolor", { duration: 1.4 }), repen(a, "brush", { duration: 1.4 }));
  s.wait(0.6);
  s.play(paletteTo(s, "sanguine", { duration: 1.6 }), repen(a, "pencil", { duration: 1.6 }));
  s.wait(0.6);
  s.play(paletteTo(s, "verdant", { duration: 1.6 }), repen(n, "charcoal", { duration: 1.6 }));
  s.wait(0.6);
  s.play(paletteTo(s, "classic", { duration: 1.6 }), repen(n, null, { duration: 1.6 }), repen(a, null, { duration: 1.6 }));
  s.wait(1);
  await s.render(`${dir}/palettes.mp4`);
  console.log(`${dir}/palettes.mp4`);
}
