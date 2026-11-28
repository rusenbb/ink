# Objects: the reusable drawing library

Things a video needs again and again (a balance scale, dice, a maze, a chip),
drawn once, well, as ink figures with named parts. Every object:

- is a function `(c: Vec, o?: ObjOpts) => Group` registered with `define(meta, make)`,
  centred on `c`, `o.size` = its height in px (default ~240), `o.seed` varies the hand;
- is built only from strokes (`kit.ts` helpers over primitives/components), so it
  animates as drawing like everything else;
- has **named parts** in drawing order (outline first, then details, then shading,
  then the accent), so a scene can draw, recolour, move or undraw one part;
- exposes extra handles where they help a scene (a maze's `path` and `cell(i,j)`,
  a scale's `tilt`, a die's `value`, belief bars' values ...), documented in its JSDoc.

```ts
import { object, objects, balanceScale } from "./src/index.ts";
const sc = balanceScale(v(960, 600), { size: 380, tilt: 0.12 });
s.play(draw(sc, { duration: 4 }));
s.play(recolor(sc.right, palette.red));
object("dice", v(400, 500), { size: 160, value: 6 });   // any object by key
```

## Style rules (all objects)

- Ink on cream; `palette.ink` lines, `sepia`/`faded` for secondary lines. **Red only
  as an accent** (one part, off by default, `o.accent` or recolor in the scene).
- Leonardo / Cajal plate look: confident outline, light from the **upper left**,
  shading as **hatching on the lower right** (`shadeIn` + `lit`), cross-hatching only
  in the darkest places, a cast shadow (`groundShadow`) where it helps.
- Three-quarter views and real construction (ellipses for round things, thickness
  on edges) over flat icons. It should look drawn by a careful hand, not clip-art.
- No text baked in unless the object *is* text (a token strip, a chat bubble may take
  a `text` option). No Japanese figures/motifs.
- Keep it light: most objects 40–400 strokes. Hatching is where strokes go; use it
  where form needs it, not everywhere.

## Files

| File | Category |
| --- | --- |
| `kit.ts` | toolkit: `scale`, `stroke`, `closedStroke`, `seg(s)`, `ring`, `ellipse`, `blot`, `shadeIn`, `lit`, `groundShadow`, `place`, `define`, `object`, `objects` |
| `mind.ts` | intelligence & perception: person, brain, eye, ear, hand, lightbulb, curtain machine, Chinese room |
| `choice.ts` | decisions & value: balance scale, purse, coin |
| `chance.ts` | uncertainty: dice, urn, belief bars, cards, spinner, hourglass, fog of war |
| `search.ts` | search & planning: decision tree, maze, map, chess, go, signpost, compass |
| `learning.ts` | learning & optimisation: data + fit, Goodhart rug, reward cookie, thermostat, gears, dartboard |
| `language.ts` | language & LLMs: token strip, positional waves, attention links, multimodal, chat bubble, book |
| `machine.ts` | computers: chip, GPU, server rack, keyboard, monitor, camera, microphone |
| `world.ts` | the world & everyday things: globe, mountain, ladder, tree, house, clock, key, lamp |

## Building the library on disk

```sh
node --experimental-strip-types --no-warnings tools/library.ts out/library [--category mind] [--only dice,coin] [--no-video]
```

writes `objects/<key>/{image.png, strokes.json, draw.mp4, meta.json}` and one
catalog sheet per category in `catalogs/`. The data copy lives in Drive
(`Projects/YouTube/ink/objects/`).
