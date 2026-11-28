// Build one person's folder in the data folder from people/<key>/photo.jpg:
//   portrait.png   the finished engraving on paper (1200 x 1500)
//   strokes.json   the strokes in drawing order (loadStrokes() animates them again)
//   draw.mp4       ~11 s: outline, then the hatching (with --video)
//   INK_DATA=~/ink-data node --experimental-strip-types examples/person.ts turing [--video] [--preview]
// --preview only writes /tmp/ink-<key>.png (no folder changes), for trying options.
import { execFileSync } from "node:child_process";
import { renameSync, statSync } from "node:fs";
import { join } from "node:path";
import { Scene, dataDir, draw, fadeIn, palette, people, person, saveStrokes, text } from "../src/index.ts";

const key = process.argv[2];
const e = people()[key];
if (!e) throw new Error(`${key} is not in people.json`);
const dir = join(dataDir(), "people", key);
const preview = process.argv.includes("--preview");
const W = 1200, H = 1500;
const p = (await person(key, { height: 1320 })).at(W / 2, 700);
const s = new Scene({ width: W, height: H });
s.add(p);
s.add(text(e.name, { size: 40, color: palette.sepia }).at(W / 2, 1420));
if (preview) {
  s.snap(`/tmp/ink-${key}.png`);
  console.log(`/tmp/ink-${key}.png`, p.outline.strokeCount() + p.layers.reduce((a, l) => a + l.strokeCount(), 0), "strokes");
} else {
  s.snap(join(dir, "portrait.png"));
  // ink on paper needs few colours: a 64-colour palette keeps it sharp at a third of the size
  execFileSync("python3", ["-c", "import sys;from PIL import Image;p=sys.argv[1];Image.open(p).convert('RGB').quantize(64,method=Image.Quantize.MEDIANCUT,dither=Image.Dither.NONE).save(p,optimize=True)", join(dir, "portrait.png")]);
  saveStrokes(p, join(dir, "strokes.json"), { name: e.name, size: [W, H] });
  console.log(join(dir, "portrait.png"), join(dir, "strokes.json"));
}
if (process.argv.includes("--video") && !preview) {
  const v = new Scene({ width: W, height: H });
  const q = (await person(key, { height: 1320 })).at(W / 2, 700);
  const name = text(e.name, { size: 40, color: palette.sepia }).at(W / 2, 1420);
  v.play(draw(q.outline, { duration: 3 }));
  v.play(draw(q.shade, { duration: 7 }));
  v.play(fadeIn(name, { duration: 0.8 }));
  v.wait(1.2);
  const out = join(dir, "draw.mp4");
  await v.render(out, { width: 960 });
  // keep it under ~2.8 MB so it can be uploaded anywhere
  if (statSync(out).size > 2.8e6) {
    const tmp = out.replace(".mp4", ".big.mp4");
    renameSync(out, tmp);
    const kbps = Math.floor((2.7e6 * 8) / v.duration / 1000);
    execFileSync("ffmpeg", ["-y", "-v", "error", "-i", tmp, "-c:v", "libx264", "-b:v", `${kbps}k`, "-maxrate", `${kbps}k`, "-bufsize", `${2 * kbps}k`, "-pix_fmt", "yuv420p", "-movflags", "+faststart", out]);
    execFileSync("rm", [tmp]);
  }
  console.log(out, Math.round(statSync(out).size / 1e3), "kB");
}
