// Tensors in ink: what a transformer explainer needs. A brush `wash` (layer 1:
// a flat ink wash laid with a broad nib, so it animates as a brush stroke) and,
// built on it, layer-2 pieces: `grid` (matrix / heatmap / vector of shaded
// cells, optional numbers), `vector`, `bars` (a histogram that grows from its
// base), `tokens` (a sentence set inline whose words can be cut apart) and
// `textWidth`. Everything is centred on its own origin; place it with .at().
import { createCanvas } from "@napi-rs/canvas";
import { type Vec, v } from "./geom.ts";
import { Figure, Group, Node, type RenderCtx, type Tint, inkColor, mixColor, tintOf } from "./node.ts";
import { type Mat, matMul } from "./stroke.ts";
import { rng } from "./rng.ts";
import type { Stroke } from "./stroke.ts";
import { palette } from "./style.ts";
import { box, lineStroke, type Mark } from "./primitives.ts";
import { Text, text, type TextOpts } from "./text.ts";

let auto = 101;
const sd = (o: { seed?: number }) => o.seed ?? (auto = (auto * 48271) % 2147483647);

type Named = Record<string, Node>;
function parts<T extends Named>(p: T, order: (keyof T)[] = Object.keys(p)): Group & T {
  for (const [k, n] of Object.entries(p)) n.named(k);
  return Object.assign(new Group(order.map((k) => p[k])), p);
}

// ---------------------------------------------------------------- layer 1

export type WashOpts = {
  seed?: number;
  /** 0..1: how much ink the brush carries. */
  tone?: number;
  color?: string;
  /** Brush direction: "right" fills left to right, "up" grows from the bottom (bars). */
  dir?: "right" | "up" | "down";
};

/**
 * A flat ink wash over a rectangle, laid by a broad brush: it fills in the
 * brush's direction as it is drawn, with faint dry-brush streaks. It never
 * spills out of its rectangle, so it can shade a cell or grow a bar.
 */
export class Wash extends Node {
  x: number; y: number; w: number; h: number;
  tone: number; color: string; dir: "right" | "up" | "down";
  private streaks: { a: number; b: number; t0: number; t1: number; k: number }[];
  constructor(x: number, y: number, w: number, h: number, o: WashOpts = {}) {
    super();
    this.x = x; this.y = y; this.w = w; this.h = h;
    this.tone = Math.max(0, Math.min(1, o.tone ?? 0.5));
    this.color = o.color ?? palette.ink;
    this.dir = o.dir ?? "right";
    const R = rng(sd(o));
    const across = this.dir === "right" ? h : w;
    const n = Math.max(2, Math.round(across / 5));
    // streaks: thin bands across the brush that carry a little more or less ink
    this.streaks = Array.from({ length: n }, () => {
      const a = R.range(0, 1), b = Math.min(1, a + R.range(0.03, 0.12));
      return { a, b, t0: R.range(0, 0.2), t1: R.range(0.75, 1), k: R.range(-0.35, 0.3) };
    });
  }
  inkLength() { return (this.dir === "right" ? this.w : this.h) * 1.4; }
  strokeCount() { return 1; }
  render(rc: RenderCtx, parent: Mat, share: number, opacity: number, color: Tint) {
    const st = this.state;
    const d = Math.min(1, st.drawn * share);
    const op = opacity * st.opacity;
    if (d <= 0 || op <= 0) return;
    const m = matMul(parent, this.localMatrix());
    const ctx = rc.ctx;
    ctx.save();
    ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
    const alpha = (0.05 + 0.8 * this.tone) * op;
    ctx.fillStyle = inkColor(rc, this.color, tintOf(st, color));
    // the region covered so far, in the brush's direction
    const rect = (u0: number, u1: number, s0: number, s1: number) => {
      const { x, y, w, h } = this;
      if (this.dir === "right") ctx.fillRect(x + u0 * w, y + s0 * h, (u1 - u0) * w, (s1 - s0) * h);
      else if (this.dir === "up") ctx.fillRect(x + s0 * w, y + h - u1 * h, (s1 - s0) * w, (u1 - u0) * h);
      else ctx.fillRect(x + s0 * w, y + u0 * h, (s1 - s0) * w, (u1 - u0) * h);
    };
    ctx.globalAlpha = Math.min(0.95, alpha);
    rect(0, d, 0, 1);
    for (const s of this.streaks) {
      const u1 = Math.min(d, s.t1);
      if (u1 <= s.t0) continue;
      ctx.globalAlpha = Math.min(0.95, Math.max(0, alpha * Math.abs(s.k) * 0.6));
      if (s.k < 0) { ctx.save(); ctx.globalCompositeOperation = "destination-out"; rect(s.t0, u1, s.a, s.b); ctx.restore(); }
      else rect(s.t0, u1, s.a, s.b);
    }
    ctx.restore();
  }
}

export const wash = (x: number, y: number, w: number, h: number, o: WashOpts = {}) => new Wash(x, y, w, h, o);

// ---------------------------------------------------------------- helpers

let mctx: any = null;
/** Width in px of `s` set like text(s, o) (prose or math markup ignored). */
export function textWidth(s: string, o: TextOpts = {}): number {
  new Text("", o); // makes sure the fonts are registered
  mctx ??= createCanvas(64, 64).getContext("2d");
  const size = o.size ?? 34;
  mctx.font = o.font === "mono" ? `${size}px "Geist Mono"` : o.font === "math" ? `italic ${size}px "STIX Two Text"` : `${size}px "Geist Serif", "STIX Two Text"`;
  return mctx.measureText(s).width;
}

/** Format a number for a cell: 0.42 -> ".42", 2.1 -> "2.1", -0.3 -> "−.30". */
export function fmt(x: number, digits = 2): string {
  const s = Math.abs(x) < 1 ? Math.abs(x).toFixed(digits).replace(/^0/, "") : Math.abs(x).toFixed(Math.max(0, digits - 1));
  return (x < 0 ? "−" : "") + s;
}

// ---------------------------------------------------------------- layer 2

export type Grid = Group & {
  frame: Figure;
  fills: Group;
  labels: Group;
  /** cells[i][j]: the wash of row i, column j (null where tone was null). */
  cells: (Wash | null)[][];
  /** text[i][j]: the number written in a cell, if any. */
  text: (Text | null)[][];
  rows: number;
  cols: number;
  w: number;
  h: number;
  /** Centre of cell (i, j) in the grid's own coordinates. */
  center(i: number, j: number): Vec;
};

export type GridOpts = Mark & {
  cell?: [number, number];
  /** Numbers to write in the cells: true = the tones themselves, or a matrix of strings. */
  labels?: boolean | (string | null)[][];
  size?: number;
  /** Ink of the wash (default ink). */
  fill?: string;
  /** Draw the ruling between cells (default true) or only the outer box. */
  ruled?: boolean;
  digits?: number;
};

/**
 * A matrix of shaded cells: a heatmap, a weight matrix, an embedding table.
 * `tones` are 0..1 (null leaves a cell blank). Parts: frame, fills, labels.
 */
export function grid(tones: (number | null)[][], o: GridOpts = {}): Grid {
  const seed = sd(o);
  const [cw, ch] = o.cell ?? [44, 44];
  const rows = tones.length, cols = Math.max(...tones.map((r) => r.length));
  const W = cols * cw, H = rows * ch;
  const x0 = -W / 2, y0 = -H / 2;
  const width = o.width ?? 1.6;
  const pen = { width, color: o.color, wobble: 0.25 } as Mark;
  const fr: Stroke[] = [];
  const os = 4;
  fr.push(lineStroke(v(x0 - os, y0), v(x0 + W + os, y0), { ...pen, seed, width: width * 1.2 }));
  fr.push(lineStroke(v(x0 + W, y0 - os), v(x0 + W, y0 + H + os), { ...pen, seed: seed + 1, width: width * 1.2 }));
  fr.push(lineStroke(v(x0 + W + os, y0 + H), v(x0 - os, y0 + H), { ...pen, seed: seed + 2, width: width * 1.2 }));
  fr.push(lineStroke(v(x0, y0 + H + os), v(x0, y0 - os), { ...pen, seed: seed + 3, width: width * 1.2 }));
  if (o.ruled !== false) {
    for (let i = 1; i < rows; i++) fr.push(lineStroke(v(x0, y0 + i * ch), v(x0 + W, y0 + i * ch), { ...pen, seed: seed + 10 + i, width: width * 0.6, alpha: 0.7 }));
    for (let j = 1; j < cols; j++) fr.push(lineStroke(v(x0 + j * cw, y0), v(x0 + j * cw, y0 + H), { ...pen, seed: seed + 50 + j, width: width * 0.6, alpha: 0.7 }));
  }
  const frame = new Figure(fr);
  const inset = 2.5;
  const cells: (Wash | null)[][] = tones.map((r, i) => r.map((t, j) => (t === null || t === undefined ? null : wash(x0 + j * cw + inset, y0 + i * ch + inset, cw - 2 * inset, ch - 2 * inset, { tone: t, color: o.fill, seed: seed + 100 + i * cols + j }))));
  const fills = new Group(cells.flat().filter((c): c is Wash => !!c)).withLag(0.25);
  const lab = o.labels === true ? tones.map((r) => r.map((t) => (t === null ? null : fmt(t, o.digits ?? 2)))) : o.labels || null;
  const txt: (Text | null)[][] = tones.map((r, i) => r.map((t, j) => {
    const s = lab?.[i]?.[j];
    if (!s) return null;
    const dark = (t ?? 0) > 0.55;
    return text(s, { font: "mono", size: o.size ?? Math.min(ch * 0.42, cw * 0.32), color: dark ? palette.paper : palette.ink, alpha: dark ? 0.95 : 0.85 }).at(x0 + (j + 0.5) * cw, y0 + (i + 0.5) * ch);
  }));
  const labels = new Group(txt.flat().filter((c): c is Text => !!c)).withLag(0.3);
  const g = parts({ frame, fills, labels }) as Grid;
  g.cells = cells; g.text = txt; g.rows = rows; g.cols = cols; g.w = W; g.h = H;
  g.center = (i, j) => v(x0 + (j + 0.5) * cw, y0 + (i + 0.5) * ch);
  return g;
}

/** A vector as a column (or row) of shaded cells. */
export function vector(tones: number[], o: GridOpts & { row?: boolean } = {}): Grid {
  return grid(o.row ? [tones] : tones.map((t) => [t]), { cell: [34, 30], ...o });
}

export type Bars = Group & { axis: Figure; bars: Wash[]; w: number; h: number; top(i: number): Vec };

/**
 * A histogram: one brush stroke per value, rising from a ruled axis line.
 * Values 0..1 of `h`. Draw the bars with draw() so they grow.
 */
export function bars(values: number[], o: Mark & { w?: number; h?: number; gap?: number; tone?: number; fill?: string; base?: boolean } = {}): Bars {
  const seed = sd(o);
  const bw = o.w ?? 36, gap = o.gap ?? 14, H = o.h ?? 160;
  const W = values.length * bw + (values.length - 1) * gap;
  const x0 = -W / 2;
  const fig = values.map((x, i) => {
    const hh = Math.max(2, x * H);
    return wash(x0 + i * (bw + gap), -hh, bw, hh, { dir: "up", tone: o.tone ?? 0.7, color: o.fill, seed: seed + i });
  });
  const axis = new Figure([lineStroke(v(x0 - 12, 0), v(x0 + W + 12, 0), { seed: seed + 99, width: 1.6, wobble: 0.2, color: o.color })]);
  const g = parts({ axis, bars: new Group(fig).withLag(0.4) }) as unknown as Bars;
  g.bars = fig; g.w = W; g.h = H;
  g.top = (i) => v(x0 + i * (bw + gap) + bw / 2, -Math.max(2, values[i] * H));
  return g;
}

export type Tokens = Group & {
  /** Each token: a group of its word and the box drawn round it later. */
  pieces: (Group & { word: Text; box: Figure })[];
  words: Text[];
  boxes: Figure[];
  /** x of each token's centre when set as one sentence (local). */
  xs: number[];
  widths: number[];
  /** x of the cut between token i and i+1. */
  cuts: number[];
};

/**
 * A sentence made of tokens: set inline it reads as one line of text; each
 * piece (word + box) can then be shifted apart. Leading spaces are kept in
 * the spacing but not shown in the box.
 */
export function tokens(parts_: string[], o: TextOpts & Mark & { pad?: number } = {}): Tokens {
  const seed = sd(o);
  const size = o.size ?? 56;
  const tw = parts_.map((p) => textWidth(p, { ...o, size }));
  const total = tw.reduce((a, b) => a + b, 0);
  let x = -total / 2;
  const xs: number[] = [], cuts: number[] = [];
  const pieces = parts_.map((p, i) => {
    const lead = p.length - p.trimStart().length;
    const sp = lead ? textWidth(p.slice(0, lead), { ...o, size }) : 0;
    const wordW = tw[i] - sp;
    const cx = x + sp + wordW / 2;
    xs.push(cx);
    x += tw[i];
    if (i < parts_.length - 1) cuts.push(x - (parts_[i + 1].length - parts_[i + 1].trimStart().length ? textWidth(" ", { ...o, size }) / 2 : 0));
    const word = text(p.trim(), { ...o, size, align: "center" }).named("word");
    const pad = o.pad ?? size * 0.28;
    const bx = box(-wordW / 2 - pad, -size * 0.62, wordW + 2 * pad, size * 1.24, { seed: seed + i * 5, width: o.width ?? 1.8, color: o.color }).named("box");
    const g = Object.assign(new Group([word, bx]), { word, box: bx });
    g.at(cx, 0);
    return g;
  });
  const g = new Group(pieces) as Tokens;
  g.pieces = pieces; g.words = pieces.map((p) => p.word); g.boxes = pieces.map((p) => p.box);
  g.xs = xs; g.widths = tw; g.cuts = cuts;
  return g;
}
