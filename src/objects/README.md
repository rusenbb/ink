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

123 objects so far. Every one is listed with its parts, options and handles in the JSDoc above it.

| File | # | Objects |
| --- | --- | --- |
| `kit.ts` | | toolkit: `scale`, `stroke`, `closedStroke`, `seg(s)`, `ring`, `ellipse`, `blot`, `shadeIn`, `lit`, `groundShadow`, `place`, `define`, `object`, `objects` |
| `mind.ts` | 15 | human-figure, seated-thinker, brain, head-profile, eye, ear, open-hand, lightbulb, curtain-machine, chinese-room, mirror, theatre-mask, marionette, thought-bubble, turing-test |
| `choice.ts` | 2 | balance-scale, purse |
| `chance.ts` | 15 | coin, die, dice, urn, belief-bars, playing-card, card-hand, spinner, hourglass, rain-cloud, fog-grid, bell-curve, galton-board, question-mark, weather-vane |
| `search.ts` | 21 | decision-tree, maze, search-tree, chess-king, chess-queen, chess-bishop, chess-knight, chess-rook, chess-pawn, chessboard, go-board, tic-tac-toe, road-map, treasure-map, fork-in-the-road, signpost, compass, magnifying-glass, telescope, lantern, summit-flag |
| `learning.ts` | 18 | data-fit, loss-curve, goodhart-rug, reward-cookie, dog-treat, carrot-stick, trophy, medal, gold-star, thermostat, gauge, gears, dartboard, gradient-valley, funnel, sprout, chalkboard, abacus |
| `language.ts` | 15 | token-strip, rubber-stamp, scissors, positional-waves, attention-links, multimodal, chat-bubble, open-book, scroll, quill-inkpot, typewriter, envelope, bookshelf, lookup-card, newspaper |
| `machine.ts` | 19 | chip, gpu, server-rack, datacenter, keyboard, laptop, monitor, camera, microphone, loudspeaker, robot-arm, battery, lightning, plug, vacuum-tube, punch-card, satellite-dish, thermometer, stopwatch |
| `engraved.ts` | 2 | chess-knight, reward-cookie (engraved from reference photos in `refs/` by the portrait engine; use this for forms too subtle to construct) |
| `world.ts` | 18 | globe, mountains, mountain-path, tree, house, bridge, sun-cloud, moon, clock, pocket-watch, key, padlock, door, sailing-ship, candle, teacup, bicycle, pendulum |

Every object is also a CLI maker: `bin/ink do s.json '{"op":"draw","id":"d","make":"die","args":{"value":6},"at":[960,540]}'`.

## Building the library on disk

```sh
node --experimental-strip-types --no-warnings tools/library.ts out/library [--category mind] [--only dice,coin] [--no-video]
```

writes `objects/<key>/{image.png, strokes.json, draw.mp4, meta.json}` and one
catalog sheet per category in `catalogs/`. The data copy lives in Drive
(`Projects/YouTube/ink/objects/`).
