// Demo 2: how a drawing is made, and a weighing that is computed, not keyframed.
// Pencil underdrawing -> ink over it -> watercolour colour -> coins fall into the pans
// and the beam swings and settles by a small physics model (torque, spring, damping).
import { Scene, object, draw, opacityTo, ease, palette, v, live, simulate, line, circle, group, Group, renderParallel } from "../src/index.ts";

const s = new Scene({ fps: 30 });
const C = v(960, 560), SIZE = 470, k = SIZE / 100;
const parts = (pick: string[] | null) => (p: { tilt: number }) => {
  const o: any = object("balance-scale", v(0, 0), { size: SIZE, seed: 4, tilt: p.tilt } as any);
  if (!pick) return o;
  const g = new Group([]);
  for (const n of pick) { o[n].parent = null; g.add(o[n]); }
  return g;
};
const sketch = live(parts(null), { tilt: 0 }).at(C.x, C.y).withPen({ kind: "pencil", width: 1.1 });
sketch.base.color = palette.graphite;
const ink = live(parts(null), { tilt: 0 }).at(C.x, C.y);
const wash = live(parts(["left", "right", "foot", "column"]), { tilt: 0 }).at(C.x, C.y).withPen({ kind: "watercolor", width: 1.6, alpha: 0.75 });
wash.base.color = palette.ochre;

// construction lines first, the way an illustrator lays the drawing in
const top = v(C.x, C.y - 36 * k);
const guides = group(
  line(v(C.x, C.y - 70 * k), v(C.x, C.y + 56 * k), { width: 1, color: palette.graphite }),
  line(v(C.x - 60 * k, top.y), v(C.x + 60 * k, top.y), { width: 1, color: palette.graphite }),
  circle(top, 44 * k, { width: 0.9, color: palette.graphite }),
).withPen("pencil");

s.play(draw(guides, { duration: 1.6, ease: ease.pen }));
s.play(draw(sketch, { duration: 3.0, ease: ease.pen }));
s.play(draw(ink, { duration: 3.6, ease: ease.pen }), opacityTo(guides, 0, { duration: 3.6 }));
s.play(draw(wash, { duration: 2.2, ease: ease.inOut }), opacityTo(sketch, 0.35, { duration: 2.2 }));
s.wait(0.4);

// ---- the weighing -------------------------------------------------------
type Coin = { side: -1 | 1; t: number; slot: number; y: number; vy: number; on: boolean; live: boolean };
const drops: [(-1 | 1), number][] = [[-1, 0.0], [-1, 0.9], [-1, 1.7], [1, 4.4], [1, 5.0], [1, 5.6], [1, 6.2]];
const coinNodes = drops.map((_, i) => object("coin", v(0, 0), { size: 70, seed: 20 + i, tilt: 0.28 } as any));
const hang = (th: number, side: number) => ({ x: C.x + Math.cos(th) * 44 * k * side, y: top.y + Math.sin(th) * 44 * k * side });
const floor = (th: number, side: number) => hang(th, side).y + 42 * k - 10;
type St = { th: number; w: number; t: number; coins: Coin[] };
const slots = { "-1": 0, "1": 0 } as Record<string, number>;
const s0: St = { th: 0, w: 0, t: 0, coins: drops.map(([side, t]) => ({ side, t, slot: slots[side]++, y: 0, vy: 0, on: false, live: false })) };
const G = 2600, K = 38, A = 3.2, D = 3.6;
const step = (st: St, dt: number, t: number): St => {
  let { th, w } = st;
  const coins = st.coins.map((c) => ({ ...c }));
  let mL = 0, mR = 0;
  for (const c of coins) {
    if (t < c.t) continue;
    if (!c.live) { c.live = true; c.y = floor(th, c.side) - 105; }
    if (!c.on) {
      c.vy += G * dt; c.y += c.vy * dt;
      const fl = floor(th, c.side) - c.slot * 9;
      if (c.y >= fl) { c.on = true; c.y = fl; w += c.side * c.vy * 0.00055; }
    } else c.y = floor(th, c.side) - c.slot * 9;
    if (c.on) { if (c.side < 0) mL++; else mR++; }
  }
  const acc = A * (mR - mL) * Math.cos(th) - K * th - D * w;
  w += acc * dt; th += w * dt;
  return { th, w, t: t + dt, coins };
};
s.add(...coinNodes);
s.play(simulate([ink, sketch, wash, ...coinNodes], s0, step, (st) => {
  for (const L of [ink, sketch, wash]) (L.params as any).tilt = st.th;
  st.coins.forEach((c, i) => {
    const n = coinNodes[i];
    n.state.x = hang(st.th, c.side).x; n.state.y = c.y;
    n.state.opacity = Math.max(0, Math.min(1, (st.t - c.t) / 0.15));
  });
}, { duration: 10.5 }));
s.wait(0.5);
if (!process.env.INK_PART) { s.storyboard("out/scale-board.png", 9); console.log("dur", s.duration); }
if (process.argv.includes("--video")) await renderParallel(s, "out/scale.mp4");
if (process.argv.includes("--mid")) s.snap("out/scale-mid.png", { time: 15.32, width: 960 });
