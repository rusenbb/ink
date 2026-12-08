// Live drawings: a node whose strokes are a function of a few numbers
// (a clock's time, an hourglass's fill, a balance's tilt, a needle's value),
// rebuilt every frame with the same seeds so the line never "boils".
//
//   const c = live((p) => object("clock", v(0, 0), { size: 300, seed: 4, time: p.time }), { time: [10, 10] }).at(960, 540);
//   s.play(draw(c));
//   s.play(set(c, { time: [7, 40] }, { duration: 2 }));      // the hands sweep back
//
// Any object in src/objects that takes a number (fill, tilt, value, turn, time...)
// becomes animatable by its meaningful part this way, instead of moving as a sprite.
// `simulate` runs a small fixed-step physics model once and plays it back, so
// motion (a beam settling, a ball rolling) is computed, not keyframed.
import { type Anim, ease as E } from "./anim.ts";
import { Node, type RenderCtx, type Tint, tintOf, withPen } from "./node.ts";
import { type Mat, matMul } from "./stroke.ts";
import { object } from "./objects/index.ts";
import { v } from "./geom.ts";

export type Params = Record<string, number | number[]>;

export class Live<P extends Params = Params> extends Node {
  make: (p: P) => Node;
  baseParams: P;
  params: P;
  private built: Node | null = null;
  private builtKey = "";
  private first: Node;
  constructor(make: (p: P) => Node, params: P) {
    super();
    this.make = make;
    this.baseParams = clone(params);
    this.params = clone(params);
    this.first = make(params);
  }
  reset() { super.reset(); this.params = clone(this.baseParams); }
  /** The drawing for the current params (cached while they don't change). */
  current(): Node {
    const key = JSON.stringify(this.params, (_k, x) => (typeof x === "number" ? Math.round(x * 1e4) / 1e4 : x));
    if (key !== this.builtKey || !this.built) { this.built = this.make(this.params); this.built.parent = this; this.builtKey = key; }
    return this.built;
  }
  inkLength() { return this.first.inkLength(); }
  strokeCount() { return this.first.strokeCount(); }
  render(rc: RenderCtx, parent: Mat, share: number, opacity: number, color: Tint) {
    const st = this.state;
    const d = st.drawn * share, op = opacity * st.opacity;
    if (d <= 0 || op <= 0) return;
    const m = matMul(parent, this.localMatrix());
    const g = this.current();
    g.reset();
    withPen(rc, st, op, (o) => g.render(rc, m, d, o, tintOf(st, color)));
  }
}

const clone = <T>(p: T): T => JSON.parse(JSON.stringify(p));

/** A live drawing from a maker function and its starting params. */
export const live = <P extends Params>(make: (p: P) => Node, params: P) => new Live(make, params);

/** A live library object: liveObject("hourglass", { fill: 1 }, { size: 300, seed: 5 }). */
export const liveObject = <P extends Params>(key: string, params: P, o: Record<string, unknown> = {}) =>
  new Live<P>((p) => object(key, v(0, 0), { seed: 7, ...o, ...p } as any), params);

/** Tween a live drawing's params (numbers and number arrays). */
export function set<P extends Params>(n: Live<P>, to: Partial<P>, o: { duration?: number; ease?: (t: number) => number } = {}): Anim {
  return {
    kind: "set", targets: [n], duration: o.duration ?? 1, ease: o.ease ?? E.inOut,
    apply: (p) => {
      const cur = n.params as Params;
      for (const [k, b] of Object.entries(to)) {
        const a = cur[k];
        if (typeof b === "number" && typeof a === "number") cur[k] = a + (b - a) * p;
        else if (Array.isArray(b) && Array.isArray(a)) cur[k] = a.map((x, i) => x + ((b as number[])[i] - x) * p);
      }
    },
  };
}

/**
 * Run a physics model once with a fixed step and play it back.
 * `step(state, dt, t)` returns the next state; `apply(state)` writes it into
 * nodes / params each frame. Deterministic, so snapshots and parallel renders agree.
 */
export function simulate<S>(targets: Node[], s0: S, step: (s: S, dt: number, t: number) => S, apply: (s: S) => void, o: { duration: number; dt?: number }): Anim {
  const dt = o.dt ?? 1 / 240;
  const n = Math.ceil(o.duration / dt);
  const xs: S[] = [s0];
  let s = s0;
  for (let i = 0; i < n; i++) { s = step(s, dt, i * dt); xs.push(s); }
  return {
    kind: "simulate", targets, duration: o.duration, ease: E.linear,
    apply: (p) => apply(xs[Math.min(xs.length - 1, Math.round(p * n))]),
  };
}
