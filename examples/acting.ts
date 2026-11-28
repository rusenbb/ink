// How far can a pen-and-ink character act? ~15 s with the agent: it is drawn,
// blinks, looks around, waves, is surprised, frowns, smiles, hops and walks.
//
// The trick is a posable figure: its strokes are a function of a few pose
// numbers (blink, look, smile, mouth open, brows, arm angles, squash, walk
// phase), rebuilt every frame with the same seeds, so the line never "boils".
//   node --experimental-strip-types examples/acting.ts [out.mp4] [--snap out.png]
import { Figure, Scene, type Node, type RenderCtx, type Stroke, type Tint, type Mat, circleStroke, custom, draw, ease, palette, pen, v, type Vec, spline, text, fadeIn, fadeOut } from "../src/index.ts";

type Pose = {
  blink: number; look: number; smile: number; open: number; brow: number;
  armR: number; elbowR: number; armL: number; elbowL: number;
  squash: number; antenna: number; walk: number; stride: number;
};
const rest: Pose = { blink: 0, look: 0, smile: 1, open: 0, brow: 0, armR: 0.75, elbowR: -0.85, armL: 0.75, elbowL: -0.85, squash: 1, antenna: 0, walk: 0, stride: 0 };

/** A Figure whose strokes are rebuilt from `pose` each frame. */
class Posable extends Figure {
  pose: Pose; rest: Pose; make: (p: Pose) => Stroke[];
  constructor(make: (p: Pose) => Stroke[], p: Pose) { super(make(p)); this.make = make; this.rest = { ...p }; this.pose = { ...p }; }
  reset() { super.reset(); this.pose = { ...this.rest }; }
  render(rc: RenderCtx, parent: Mat, share: number, opacity: number, color: Tint) {
    this.strokes = this.make(this.pose);
    (this as any)._len = null;
    super.render(rc, parent, share, opacity, color);
  }
}

const K = 3.3, W0 = 2.4 * Math.sqrt(K);
function agentStrokes(p: Pose): Stroke[] {
  // feet on y = 0; squash < 1 flattens around the feet, keeping volume
  const sy = p.squash, sx = 1 / Math.sqrt(p.squash);
  const P = (x: number, y: number): Vec => v(x * sx * K, (y - 68) * sy * K);
  const S = (pts: Vec[], seed: number, o: object = {}) => pen(pts, { seed, width: W0, wobble: 0.35, ...o });
  const out: Stroke[] = [];
  // antenna (tilts, with the dot at the tip)
  const ta = p.antenna + p.look * 0.18;
  const tip = v(Math.sin(ta) * 26, -96 - Math.cos(ta) * 26);
  out.push(S(spline([P(0, -96), P(tip.x * 0.4 + Math.sin(ta) * 4, -96 - 13), P(tip.x, tip.y)]), 4));
  out.push(pen([P(tip.x, tip.y - 3), P(tip.x + 0.1, tip.y - 3)], { seed: 5, width: 10 * Math.sqrt(K), taper: [0, 0], blot: 0, wobble: 0 }));
  // head
  out.push(circleStroke(P(0, -62), 34 * K, { seed: 1, width: W0 }));
  // face slides sideways when it looks: the cheapest head turn
  const fx = p.look * 11, fy = -p.brow * 2;
  for (const s of [-1, 1]) {
    const c = P(s * 12 + fx, -66 + fy);
    const h = 5.5 * (1 - p.blink) * K * (1 + p.brow * 0.35);
    if (h > 1.2) out.push(pen([v(c.x, c.y - h), v(c.x, c.y + h)], { seed: 10 + s, width: 7.5 * Math.sqrt(K), taper: [0, 0], blot: 0, wobble: 0 }));
    else out.push(S([v(c.x - 6 * K, c.y + 1), v(c.x, c.y + 2.5), v(c.x + 6 * K, c.y + 1)], 12 + s, { width: W0 * 0.9 }));
    // brows: only when raised or lowered
    if (Math.abs(p.brow) > 0.05) {
      const by = -79 - p.brow * 6, tilt = p.brow < 0 ? -s * 3 * Math.min(1, -p.brow) : 0;
      out.push({ ...S([P(s * 12 + fx - 7, by + tilt), P(s * 12 + fx + 7, by - tilt)], 14 + s), alpha: 0.94 * Math.min(1, Math.abs(p.brow) * 3) });
    }
  }
  // mouth: smile -1..1, open 0..1
  const m = (x: number, y: number) => P(x + fx * 0.8, y + fy);
  const sm = p.smile * 7, op = p.open * 13;
  const upper = spline([m(-13, -52 - sm * 0.3), m(0, -52 + sm - op * 0.25), m(13, -52 - sm * 0.3)]);
  out.push(S(upper, 20, { width: W0 * 0.95 }));
  if (op > 0.6) out.push(S(spline([m(-12, -52 - sm * 0.3), m(-5, -52 + sm + op * 0.8), m(5, -52 + sm + op * 0.8), m(12, -52 - sm * 0.3)]), 21, { width: W0 * 0.95 }));
  // body: box
  const b = [P(-30, -24), P(30, -24), P(30, 50), P(-30, 50)];
  out.push(S([b[0], b[1]], 30), S([b[1], b[2]], 31), S([b[2], b[3]], 32), S([b[3], b[0]], 33));
  // arms: shoulder angle from straight down (outwards +), elbow relative
  const arm = (side: number, a: number, e: number, seed: number) => {
    const sh = v(side * 30, -14);
    const el = v(sh.x + side * Math.sin(a) * 30, sh.y + Math.cos(a) * 30);
    const ha = a + e;
    const hd = v(el.x + side * Math.sin(ha) * 24, el.y + Math.cos(ha) * 24);
    out.push(S(spline([P(sh.x, sh.y), P(el.x, el.y), P(hd.x, hd.y)], 1.5), seed));
    out.push(circleStroke(P(hd.x, hd.y), 4.2 * K, { seed: seed + 1, width: W0 * 0.8 }));
  };
  const swing = Math.sin(p.walk) * 0.45 * p.stride;
  arm(-1, p.armL - swing, p.elbowL, 40);
  arm(1, p.armR + swing, p.elbowR, 42);
  // legs: swing with the walk phase
  for (const s of [-1, 1]) {
    const ph = s * Math.sin(p.walk) * 0.5 * p.stride;
    const hip = v(s * 14, 50), foot = v(s * 14 + Math.sin(ph) * 18, 50 + Math.cos(ph) * 18);
    out.push(S([P(hip.x, hip.y), P(foot.x, foot.y)], 50 + s));
    out.push(S([P(foot.x, foot.y), P(foot.x + s * 7, foot.y)], 52 + s, { width: W0 * 1.1 }));
  }
  return out;
}

// ---------------------------------------------------------------- helpers
const posed = (f: Posable, to: Partial<Pose>, d = 0.4, e = ease.inOut) => custom([f], (t) => {
  for (const [k, val] of Object.entries(to)) (f.pose as any)[k] += ((val as number) - (f.pose as any)[k]) * t;
}, { duration: d, ease: e });
const blink = (f: Posable) => custom([f], (t) => { f.pose.blink = Math.max(f.pose.blink, Math.sin(Math.PI * t)); }, { duration: 0.22, ease: ease.linear });
const hold = (f: Posable, d: number) => custom([f], () => {}, { duration: d });

const out = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : "out/acting.mp4";
const s = new Scene();
const X0 = 640, Y0 = 930;
const a = new Posable(agentStrokes, rest).at(X0, Y0);
const shadow = new Figure([circleStroke(v(0, 0), 70 * K * 0.55, { seed: 90, width: 1.4, squash: 0.16, alpha: 0.5, color: palette.faded } as any)]).at(X0, Y0 + 8);

s.play(draw(a, { duration: 2.2 }));
s.play(fadeIn(shadow, { duration: 0.4 }));
s.play(blink(a));
s.wait(0.3);
// look right, then left, then back (antenna follows a beat later)
s.play(posed(a, { look: 1 }, 0.35), posed(a, { antenna: -0.15 }, 0.5));
s.wait(0.35);
s.play(posed(a, { look: -1 }, 0.45), posed(a, { antenna: 0.2 }, 0.6));
s.play(blink(a));
s.play(posed(a, { look: 0, antenna: 0 }, 0.35));
// wave
s.play(posed(a, { armR: 2.6, elbowR: 0.4, open: 0.5, smile: 1 }, 0.45));
s.play(custom([a], (t) => { a.pose.elbowR = 0.4 + Math.sin(t * Math.PI * 6) * 0.5; a.pose.antenna = Math.sin(t * Math.PI * 6) * 0.06; }, { duration: 1.5, ease: ease.linear }));
s.play(posed(a, { armR: rest.armR, elbowR: rest.elbowR, open: 0 }, 0.45));
// surprise: squash, then stretch up with brows raised and mouth open
s.play(posed(a, { squash: 0.9 }, 0.15));
s.play(posed(a, { squash: 1.06, brow: 1, open: 1, smile: 0, armL: 1.3, armR: 1.3, elbowL: 0.2, elbowR: 0.2 }, 0.2, ease.out));
s.wait(0.5);
s.play(posed(a, { squash: 1, open: 0.2 }, 0.3));
// frown, then it passes
s.play(posed(a, { brow: -1, smile: -1, open: 0, armL: 0.35, armR: 0.35, elbowL: -0.2, elbowR: -0.2, antenna: 0.35 }, 0.5));
s.wait(0.5);
s.play(blink(a));
s.play(posed(a, { brow: 0, smile: 1, armL: rest.armL, armR: rest.armR, elbowL: rest.elbowL, elbowR: rest.elbowR, antenna: 0 }, 0.5));
// two hops: squash, leave the ground (shadow shrinks), land, squash
for (let i = 0; i < 2; i++) {
  s.play(posed(a, { squash: 0.82, armL: 0.4, armR: 0.4 }, 0.16));
  s.play(
    custom([a, shadow], (t) => { const h = Math.sin(Math.PI * t); a.state.y -= 150 * h; shadow.state.scale *= 1 - 0.45 * h; a.pose.squash = 0.82 + 0.3 * Math.sin(Math.PI * Math.min(1, t * 2)) + 0.18 * Math.min(1, t * 2); a.pose.antenna = -0.25 * Math.sin(Math.PI * t * 2); a.pose.armL = 0.4 + 1.6 * h; a.pose.armR = 0.4 + 1.6 * h; }, { duration: 0.55, ease: ease.linear }),
  );
  s.play(posed(a, { squash: 0.85, armL: rest.armL, armR: rest.armR }, 0.1));
  s.play(posed(a, { squash: 1 }, 0.18));
}
// walk to the right, bobbing, then stop and look at us
const dist = 640, dur = 2.6;
s.play(posed(a, { look: 1, stride: 1 }, 0.25));
s.play(custom([a, shadow], (t) => {
  const x = X0 + dist * t;
  a.state.x = x; shadow.state.x = x;
  a.pose.walk = t * Math.PI * 8;
  a.state.y -= Math.abs(Math.sin(t * Math.PI * 8)) * 12;
  a.pose.squash = 1 + Math.abs(Math.sin(t * Math.PI * 8)) * 0.03;
  a.pose.antenna = Math.sin(t * Math.PI * 8) * 0.12;
}, { duration: dur, ease: ease.linear }));
s.play(custom([a, shadow], () => { a.state.x = X0 + dist; shadow.state.x = X0 + dist; }, { duration: 0.01 }));
const stay = () => custom([a, shadow], () => { a.state.x = X0 + dist; shadow.state.x = X0 + dist; }, { duration: 0.01 });
s.play(stay(), posed(a, { stride: 0, look: 0, walk: 0 }, 0.35));
s.play(stay(), blink(a));
s.play(stay(), posed(a, { open: 0.35, smile: 1 }, 0.3));
s.play(stay(), hold(a, 1.0));

const snapAt = process.argv.indexOf("--snap");
if (snapAt > 0) s.storyboard(process.argv[snapAt + 1], 12, 480);
else { await s.render(out); console.log(out, s.duration.toFixed(1), "s"); }
