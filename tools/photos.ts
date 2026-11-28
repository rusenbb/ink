// Own photos -> ink drawings, one folder per photo (like objects/ and agents/).
//   node --experimental-strip-types --no-warnings tools/photos.ts <list.json> <srcdir> <out> [--no-video] [--only k,k]
// out/<key>/ image.png (drawing on paper), wide.png (the finished frame, 1920x1080),
//            strokes.json, draw.mp4 (1920x1080, 30 fps), meta.json
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Scene, draw, loadTone, portrait, saveStrokes, type PortraitOpts } from "../src/index.ts";

const args = process.argv.slice(2);
const [listPath, srcDir, out] = args;
const onlyI = args.indexOf("--only");
const only = onlyI >= 0 ? args[onlyI + 1].split(",") : null;
type Item = { key: string; n: string; en: string; tr: string; use: string; gamma?: number; levels?: [number, number]; vignette?: false };
const items = (JSON.parse(readFileSync(listPath, "utf8")) as Item[]).filter((e) => !only || only.includes(e.key));

const make = async (e: Item, H: number) => {
  const t = await loadTone(join(srcDir, `dscf${e.n}.jpg`), { maxSize: 1400 });
  const o: PortraitOpts = {
    height: H, levels: e.levels ?? [0.12, 0.995], gamma: e.gamma ?? 1.9,
    vignette: e.vignette === false ? false : { cx: 0.5, cy: 0.5, rx: 0.56, ry: 0.6, soft: 0.25 },
  };
  return { p: portrait(t, o), w: Math.round((t.w * H) / t.h) };
};

for (const e of items) {
  const t0 = Date.now();
  const dir = join(out, e.key);
  mkdirSync(dir, { recursive: true });
  const { p, w } = await make(e, 1000);
  const s = new Scene({ width: w + 120, height: 1120 });
  s.add(p.at((w + 120) / 2, 560));
  s.snap(join(dir, "image.png"));
  const { p: raw, w: rw } = await make(e, 760);
  saveStrokes(raw, join(dir, "strokes.json"), { name: e.en, size: [rw, 760] });
  writeFileSync(join(dir, "meta.json"), JSON.stringify({
    key: e.key, en: e.en, tr: e.tr, category: "photos", use: e.use,
    source: `Personal/Fotoğraflar/my-best-of/ (DSCF${e.n}), photo by Ruşen Birben`,
    make: `loadStrokes("photos/${e.key}/strokes.json").at(x, y)  // parts: outline, shade (layer1..4)`,
    licence: "own photo, own drawing (rusenbb/ink portrait engine); all rights reserved",
  }, null, 2));
  const H = Math.min(960, Math.round((960 * 1800) / w));
  const { p: still } = await make(e, H);
  const sw = new Scene({ width: 1920, height: 1080 });
  sw.add(still.at(960, 540));
  sw.snap(join(dir, "wide.png"));
  if (!args.includes("--no-video")) {
    const { p: v } = await make(e, H);
    const sv = new Scene({ width: 1920, height: 1080, fps: 30 });
    v.at(960, 540);
    sv.play(draw(v.outline, { duration: 3 }));
    sv.play(draw(v.shade, { duration: 6 }));
    sv.wait(1.5);
    await sv.render(join(dir, "draw.mp4"));
  }
  console.log(`${e.key}  ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
