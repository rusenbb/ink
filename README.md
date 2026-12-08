# ink

A small Manim-style animation engine that draws in pen and ink: Leonardo's
notebooks, Cajal's neurons. Cream paper, black and sepia ink, red only as the
accent. Every mark is a pen stroke with pressure and a little tremor, so
everything animates as *drawing*, not as fading shapes.

The code lives here; the figure library (photos of people, logos, renders,
catalogs) lives in a data folder that is synced with Google Drive
(`Projects/YouTube/ink/`). Point `INK_DATA` at it. Without it, the small
sample in `sample/` is used (Turing only).

```sh
npm install
node --experimental-strip-types examples/neuron.ts --video     # out/neuron.mp4
```

## Writing a scene (TypeScript)

```ts
import { Scene, neuron, node, arrow, tex, text, draw, recolor, indicate, cameraTo, group, palette, v } from "./src/index.ts";

const s = new Scene();                       // 1920x1080, 60 fps, paper
const n = neuron({ seed: 11, size: 26 }).at(860, 470);
s.play(draw(n, { duration: 7 }));            // pen draws soma, dendrites, axon
s.play(recolor(n.items[2], palette.red));    // parts: soma, dendrites, axon
s.wait(1);

s.snap("out/check.png");                     // frame at the end so far
s.snap("out/mid.png", { time: 3.2 });        // any moment
s.undo();                                    // drop the last step
await s.render("out/scene.mp4");             // .mov / .webm = transparent ink
```

Every frame is a pure function of time, so `snap` at any moment, `storyboard`
(a contact sheet), `undo`/`redo` and `timeline()` (start/end of every
animation, to sync with narration) all work without replaying a video.

### Layers

Everything is built from the layer below it, nothing skips a layer:

| Layer | File | What |
| --- | --- | --- |
| 0 · pen | `stroke.ts` | a stroke: pressure, tremor, taper, ink pooling |
| 1 · primitives | `primitives.ts`, `text.ts` | `line curve arc circle box dot arrow polyline hatch stipple text tex` |
| 2 · components | `components.ts`, `neuron.ts`, `portrait.ts`, `three.ts` | `node brace bubble bar waves signal robot dirt axes(.plot .vec .scatter) matrix table`, `neuron`, `portrait(tone)`, `surface axes3d points3d path3d` |
| 3 · figures | `figures.ts` | characters and compound diagrams: the agent family `reflexAgent learningAgent agent({ aligned }) agi superintelligence`, `sandbox`, `person("turing")`, `logo("openai")`, `network([3, 4, 4, 2])` |
| 4 · patterns | `patterns.ts` | storytelling moves: `sense`, `travel`, `loop`, `forward`, `backprop`, `columns`, `crown` |

`occlude(node, other.inside)` hides the lines of `node` that lie behind
another figure (2D hidden lines); the agent family exposes `.inside`.

`examples/catalog.ts` renders one sheet per layer; `examples/backprop.ts` shows
layers 3 and 4 together. Components return groups with named parts
(`bar.fill`, `node.ring`, `net.edges[l][i][j]`), so a scene can animate a part.

Animations: `draw`, `drawTo` (partial, e.g. a bar filling to 30 %), `undraw`,
`fadeIn`, `fadeOut`, `moveTo`, `moveAlong(node, path)`, `shift`, `scaleTo`,
`rotateTo`, `opacityTo`, `recolor` (smooth ink blend), `indicate`, `cameraTo`,
`morph(a, b)` (stroke-by-stroke transform; arrays allowed; uses base positions), `each`
(2D `cx, cy, zoom`; 3D `yaw, pitch, dist`), `custom`. `play(a, b)` runs them
together; `play(a, { duration: 2 })` sets the length; easings in `ease`.

A full worked example, one concept shown end to end with almost no words, is
`examples/rational-agent.ts` (~56 s). `examples/agents-family.ts` (~40 s) draws
Turing as an engraving, the agent family, and a superintelligence that does
not fit in its sandbox.

### Objects (`src/objects/`)

A library of 123 reusable drawn things for the series, in Leonardo/Cajal plate
style with named parts and scene handles: a mind shelf (person, brain, eye,
Chinese room, curtain machine, Turing test), chance (dice, urn, belief bars,
cards, Galton board, fog of war), search (decision tree, maze, chess, Go, maps),
learning (data fit, Goodhart rug, gears, gradient valley, rewards), language
(token strip, positional waves, attention links, multimodal), machines (chip,
GPU, rack, robot arm) and the world (globe, mountains, clocks, keys, doors).
`object("die", v(960, 540), { value: 6 })` makes any of them; `tools/library.ts`
writes one folder per object (`image.png`, `strokes.json`, `draw.mp4`,
`meta.json`) plus catalog sheets. See `src/objects/README.md`.

### Tensors (`tensors.ts`)

For explaining models: `wash(x, y, w, h, { tone })` is a flat ink wash laid by a
broad brush (it fills in the brush direction as it is drawn). Built on it:
`grid(tones, { cell, labels })` (heatmap / weight matrix / embedding table;
`null` leaves a cell blank; parts `frame fills labels`, `cells[i][j]`,
`center(i, j)`), `vector(tones)`, `bars(values)` (a histogram that grows from
its axis) and `tokens(["the", " pen", " write", "s"])` (a sentence set inline
whose pieces can be cut apart and boxed; `.pieces .words .boxes .xs .cuts`).
`examples/transformer.ts` (~2 min) uses all of them: tokens, embedding lookup,
positional waves, q·k scores, softmax, weighted sum, the causal attention
matrix, four heads, a mixture of experts and the next word.

Long scenes: `await renderParallel(s, "out/x.mp4")` re-runs the script in one
worker per core, each rendering its own slice of frames, and joins the slices
without re-encoding (guard snapshots with `if (!process.env.INK_PART)`).

### Pens and palettes

A stroke file is just points, pressure, order and colour; the pen is chosen
when it is rendered, so any drawing (a saved portrait too) can be redrawn with
another pen. `src/pens.ts`:

| pen | looks like |
| --- | --- |
| `fountain` | the default: pressure, taper, ink pooling where the nib lands |
| `brush` | thick-thin swells, dry-brush streaks running out at the tail |
| `pencil` | thin graphite grey, grainy, darker where it presses |
| `charcoal` | wide, crumbly grain, a soft smudge around each line |
| `ballpoint` | thin and even |
| `watercolor` | wide translucent wash, soft bleeding edge, darker rim |
| `felt` | even, round, a little translucent; overlaps darken |

```ts
const s = new Scene({ pen: "pencil", palette: "indigo" });   // defaults for the whole video
turing.withPen("watercolor");                                 // a node and everything under it
s.play(repen(turing, "charcoal", { duration: 1.5 }));         // cross-fade to another pen
agent.withPen({ kind: "brush", width: 0.7, alpha: 0.9 });      // scaled pen
s.play(paletteTo(s, "sanguine", { duration: 2 }));            // re-ink the whole video, paper too
```

Palettes (`palettes` in `style.ts`) remap the classic inks (`ink`, `sepia`,
`faded`, `red`, `seal`, `paper`): `classic`, `indigo` (blue-black, gold accent),
`sanguine` (red chalk, blue accent), `verdant`, `gilded`, `violet`, `graphite`.
Other colours stay as they are. Extra inks for single strokes: `indigo navy
blue teal green olive gold ochre sanguine violet graphite` (also by name in the
CLI). `recolor` still blends one part smoothly to any ink.

`examples/pens.ts` draws Turing with several pens side by side,
`examples/palettes.ts` shows every palette and a video that changes palette and
pen while it plays, `examples/acting.ts` is a 15 s acting test for the agent
(a posable figure: its strokes are rebuilt every frame from pose numbers).

### Live drawings and physics (`live.ts`)

Many objects take a number: a clock's `time`, an hourglass's `fill`, a
balance's `tilt`, a gauge's `value`, a die's `turn`. `liveObject(key, params)`
rebuilds the drawing from those numbers every frame (same seeds, so the line
never boils) and `set(node, params)` tweens them. So the meaningful part moves
(the hands sweep, the sand drains, the beam tips) instead of the whole object
sliding as a sprite.

```ts
const clock = liveObject("clock", { time: [10, 10] }, { size: 380, seed: 9 }).at(960, 540);
s.play(draw(clock));
s.play(set(clock, { time: [7, 40] }, { duration: 2.6 }));   // rewind
```

`live(make, params)` does the same for any maker function. `simulate(nodes,
state0, step, apply, { duration })` runs a small fixed-step physics model once
and plays it back (deterministic, so `snap` and parallel renders agree).

Examples: `examples/live-journey.ts` (one notebook page, the camera travels, an
object is carried to the next station, the page is the recap),
`examples/live-scale.ts` (pencil underdrawing, ink, watercolour, then coins fall
and the beam swings and settles by torque and damping),
`examples/live-descent.ts` (contours coloured by height, a heavy ball simulated
on the landscape, the loss curve drawn in step, the camera tips over into a map).

### Portraits from photos

```ts
const p = (await person("turing", { height: 900 })).at(960, 540);   // or person("photo.jpg")
s.play(draw(p.outline, { duration: 3.5 }));                          // contours and features
s.play(draw(p.shade, { duration: 8 }));                              // 4 layers of hatching
```

The photo becomes a darkness map (levels, gamma, local contrast, an oval
vignette). The outline is iso-lines of that map plus feature lines (lids,
lips) from a difference of blurs, plus the subject's silhouette. The shading is
four layers of evenly spaced hatching, each starting at a darker tone and
crossing the last; lines follow the form and swell in shadow, like a burin.
Big figures cache their finished strokes, so a 3,000-stroke portrait renders at
~30 ms a frame.

### Logos

`await logo("anthropic", { fit: [400, 150] })`: a company logo outlined and
hatched. Logos are trademarks of their owners, for editorial and educational
use only.

### The data folder

```
$INK_DATA/
  people/people.json     key -> file, name, years, group, author, license, page, portrait opts
  people/<key>.jpg       the photo (free licence only: public domain, CC0, CC BY, CC BY-SA)
  people/<key>.mask.png  the subject cut out, made by tools/mask.py
  logos/logos.json       key -> file, name, source page, licence note
  logos/<key>.png
```

Adding someone: save a freely licensed photo as `people/<key>.jpg`, run
`python3 tools/mask.py people/<key>.jpg` (cuts the background away; U²-Net,
downloaded once), add an entry to `people.json` with the author, licence and
source page, then check it with `INK_DATA=... node --experimental-strip-types
examples/people.ts` (one contact sheet per group). CC BY and CC BY-SA photos
need their author and licence credited where the video is published (the
description); CC BY-SA also means the drawing is shared under CC BY-SA.

## Building step by step (CLI)

A scene can also be a JSON list of ops, edited one step at a time. This is how
Claude draws: add a piece, look at the snapshot, undo if it's wrong.

```sh
bin/ink new s.json
bin/ink do s.json '{"op":"draw","id":"cell","make":"neuron","args":{"seed":3,"kind":"stellate"},"at":[700,540],"duration":4}'
bin/ink do s.json '{"op":"draw","id":"eq","make":"tex","args":{"text":"h_t = σ(W x_t + b)","size":46},"at":[1300,540]}'
bin/ink snap s.json out/now.png          # --at 2.5 for a moment, --width 960 for a quick look
bin/ink undo s.json                      # redo, ls, board, timeline
bin/ink do s.json '{"op":"together","ops":[{"op":"recolor","id":"cell.axon","color":"red"},{"op":"indicate","id":"eq"}]}'
bin/ink render s.json out/s.mp4
```

Ops: `draw`, `add`, `fadeIn` (these create: `make` + `args` + `at`), `wait`,
`remove`, `undraw`, `fadeOut`, `move`, `shift`, `scale`, `rotate`, `opacity`,
`recolor`, `indicate`, `camera`, `together`. `id.part` addresses parts
(`cell.axon`). Makers: `neuron node circle dot line arrow curve box text tex
surface axes3d points3d path3d agent reflexAgent learningAgent agi
superintelligence sandbox network person` (`surface` takes `"f": "Math.sin(x)*z"`,
`person` takes `"who": "turing"` or a photo path).
Colours: `ink sepia faded red`, the extra inks (`indigo gold green ...`) or any hex.

## Video

`.mp4` is H.264 on paper. `.mov` (ProRes 4444) and `.webm` (VP9) are ink on a
transparent background, for laying the drawing over footage in an editor.
1080p60 takes about 2–5 s of CPU per second of video (the 3D scenes are the slow ones).

Fonts: Geist Serif/Mono (OFL), STIX Two Text (OFL), in `fonts/`.
