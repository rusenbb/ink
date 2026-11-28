// Engraved objects: drawn from a reference photo by the portrait engine
// (darkness map -> contour + layered hatching), for things whose form is too
// subtle to construct by hand (a carved horse head, a craggy cookie). The
// references live in refs/ next to this file: <key>.jpg and <key>.mask.png
// (white = subject). They were generated for this library, so they carry no
// third-party licence. Parts: outline, shade (shade.items = hatching layers),
// so a scene can draw the contour first and lay the tone in after.
import { fileURLToPath } from "node:url";
import { type Vec } from "../geom.ts";
import { cachedTone, loadTone, portrait, type PortraitOpts } from "../portrait.ts";
import { define, place, type Meta, type ObjOpts } from "./kit.ts";

const ref = (f: string) => fileURLToPath(new URL(`./refs/${f}`, import.meta.url));

function engraved(meta: Meta, def: number, opts: PortraitOpts) {
  const photo = ref(`${meta.key}.jpg`), mask = ref(`${meta.key}.mask.png`);
  return { photo, mask, make: define({ ...meta, parts: ["outline", "shade"] }, (c: Vec, o: ObjOpts = {}) => {
    const p = portrait(cachedTone(photo, { maxSize: 800 }), {
      mask: cachedTone(mask, { maxSize: 800 }), vignette: false, height: o.size ?? def, seed: o.seed ?? 7,
      ...(o.color ? { color: o.color } : {}), ...opts,
    });
    // keep the portrait's own groups as the two parts
    p.items.forEach((n) => { n.parent = null; });
    return place(c, { outline: p.outline, shade: p.shade });
  }) };
}

const knight = engraved({
  key: "chess-knight", category: "search", tr: "satranç atı", en: "chess knight",
  use: "chess, game playing, adversarial search, strategy",
}, 220, { levels: [0, 0.97], gamma: 0.95, detail: 1.2, spacing: 4 });

const cookie = engraved({
  key: "reward-cookie", category: "learning", tr: "ödül kurabiyesi", en: "chocolate chip cookie",
  use: "reward signal, treat for good behaviour, reinforcement",
}, 200, { levels: [0.02, 0.97], gamma: 0.9, detail: 1.0 });

// images decode asynchronously: load the references once, when the library is imported
await Promise.all([knight, cookie].flatMap((e) => [loadTone(e.photo, { maxSize: 800 }), loadTone(e.mask, { maxSize: 800 })]));

export const chessKnight = knight.make;
export const rewardCookie = cookie.make;
