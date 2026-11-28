// Pens: how a stroke's ink meets the paper. A stroke file is the same data
// whichever pen draws it (points, pressure, order, colour); the pen is chosen
// at render time, so any drawing can be redrawn in brush, pencil or watercolour:
//
//   new Scene({ pen: "pencil" })            the default pen for a whole video
//   portrait.withPen("watercolor")          one node and everything under it
//   s.play(repen(portrait, "charcoal"))     cross-fade from its pen to another
//   { kind: "brush", width: 0.7 }           a pen with its width / alpha scaled
import { createCanvas, type Canvas } from "@napi-rs/canvas";
import { blend } from "./style.ts";
import { noise2, rng } from "./rng.ts";

export type PenKind = "fountain" | "brush" | "pencil" | "charcoal" | "ballpoint" | "watercolor" | "felt";
export type PenStyle = {
  kind: PenKind;
  /** Multiplies the pen's own width. */
  width?: number;
  /** Multiplies the pen's own opacity. */
  alpha?: number;
};
export type PenSpec = PenKind | PenStyle;

/** What each pen is like, in a line (catalogue labels). */
export const pens: Record<PenKind, string> = {
  fountain: "fountain pen: pressure, taper, a little pooling where the nib lands",
  brush: "brush: thick-thin swells, dry-brush streaks at the tail",
  pencil: "pencil: thin graphite grey, grainy, lighter where it presses less",
  charcoal: "charcoal: wide, crumbly grain, a soft smudge around each line",
  ballpoint: "ballpoint: thin and even, almost no pressure",
  watercolor: "watercolour: wide translucent wash, soft bleeding edge, darker rim",
  felt: "felt-tip: even, round, a little translucent, overlaps darken",
};

export const penOf = (p: PenSpec | null | undefined): PenStyle => (!p ? { kind: "fountain" } : typeof p === "string" ? { kind: p } : p);
export const penKey = (p: PenSpec | null | undefined) => { const q = penOf(p); return `${q.kind}:${q.width ?? 1}:${q.alpha ?? 1}`; };

type Ctx = any;
/** A point in output px with the fountain-pen half width `w` and raw pressure `p`. */
export type PenPt = { x: number; y: number; w: number; p: number };

// ---------------------------------------------------------------- textures

const grains = new Map<string, Canvas>();
/** A tile of `color` whose alpha is paper grain: "fine" (pencil) or "coarse" (charcoal). */
function grain(ctx: Ctx, kind: "fine" | "coarse" | "wash", color: string) {
  const key = `${kind}|${color}`;
  let c = grains.get(key);
  if (!c) {
    if (grains.size > 400) grains.clear();
    const N = 256;
    c = createCanvas(N, N);
    const g = c.getContext("2d");
    const img = g.createImageData(N, N);
    const n = parseInt(color.slice(1), 16);
    const R = (n >> 16) & 255, G = (n >> 8) & 255, B = n & 255;
    const r = rng(kind === "fine" ? 11 : kind === "coarse" ? 12 : 13);
    const n1 = noise2(kind.length * 7), n2 = noise2(kind.length * 7 + 1);
    // tileable: sample noise on a torus-ish wrap by blending edges
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 4;
      let a: number;
      if (kind === "fine") {
        const t = n1(x / 2.2, y / 2.2) * 0.5 + n2(x / 7, y / 7) * 0.3 + (r() - 0.5) * 0.9;
        a = t > -0.15 ? 0.45 + 0.55 * Math.min(1, (t + 0.15) * 1.4) : 0.08;
      } else if (kind === "coarse") {
        const t = n1(x / 3.5, y / 3.5) * 0.6 + n2(x / 14, y / 14) * 0.45 + (r() - 0.5) * 0.6;
        a = t > -0.05 ? 0.5 + 0.5 * Math.min(1, (t + 0.05) * 1.6) : 0.04 + 0.1 * r();
      } else {
        // granulation of pigment in a wash
        const t = n1(x / 5, y / 5) * 0.6 + n2(x / 26, y / 26) * 0.6 + (r() - 0.5) * 0.25;
        a = 0.55 + 0.45 * Math.max(-1, Math.min(1, t));
      }
      img.data[i] = R; img.data[i + 1] = G; img.data[i + 2] = B; img.data[i + 3] = Math.round(255 * Math.max(0, Math.min(1, a)));
    }
    g.putImageData(img, 0, 0);
    grains.set(key, c);
  }
  return ctx.createPattern(c, "repeat");
}

// ---------------------------------------------------------------- geometry

/** Outline of a ribbon along `pts` with half widths `ws`, centre shifted sideways by `off` (fraction of ws). */
function ribbon(ctx: Ctx, pts: PenPt[], ws: number[], from = 0, to = pts.length - 1, off = 0, laneW = 1) {
  if (to - from < 1) return false;
  const L: [number, number][] = [], R: [number, number][] = [];
  for (let i = from; i <= to; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let dx = b.x - a.x, dy = b.y - a.y;
    const l = Math.hypot(dx, dy) || 1;
    dx /= l; dy /= l;
    const w = ws[i], c = off * w, h = w * laneW;
    const cx = pts[i].x - dy * c, cy = pts[i].y + dx * c;
    L.push([cx - dy * h, cy + dx * h]);
    R.push([cx + dy * h, cy - dx * h]);
  }
  ctx.beginPath();
  ctx.moveTo(L[0][0], L[0][1]);
  for (let i = 1; i < L.length; i++) ctx.lineTo(L[i][0], L[i][1]);
  for (let i = R.length - 1; i >= 0; i--) ctx.lineTo(R[i][0], R[i][1]);
  ctx.closePath();
  return true;
}

function caps(ctx: Ctx, pts: PenPt[], ws: number[], min = 0.6, scale = 1) {
  for (const i of [0, pts.length - 1]) {
    const w = ws[i] * scale;
    if (w < min) continue;
    ctx.beginPath();
    ctx.arc(pts[i].x, pts[i].y, w, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Deterministic per-stroke seed from its own (local) data. */
export const strokeSeed = (x: number, y: number, n: number) => (Math.floor(x * 13.1 + y * 71.7 + n * 3.3) >>> 0) % 100003;

// ---------------------------------------------------------------- painters

export type PaintArgs = {
  ctx: Ctx;
  pts: PenPt[];
  /** Points in the whole stroke (pts may be a partly drawn prefix). */
  full: number;
  /** Stroke width × output scale. */
  base: number;
  color: string;
  alpha: number;
  seed: number;
  /** Output px per scene px (grain and blur scale with it). */
  k: number;
};

const P1 = (p: number, hi = 1.4) => Math.min(hi, p);

export function paint(pen: PenStyle, a: PaintArgs) {
  const { ctx } = a;
  const wm = pen.width ?? 1, am = pen.alpha ?? 1;
  const alpha = a.alpha * am;
  ctx.fillStyle = a.color;
  switch (pen.kind) {
    case "fountain": {
      const ws = a.pts.map((q) => q.w * wm);
      ctx.globalAlpha = alpha;
      if (ribbon(ctx, a.pts, ws)) ctx.fill();
      caps(ctx, a.pts, ws);
      return;
    }
    case "ballpoint": {
      const ws = a.pts.map((q) => Math.max(0.32, a.base * 0.3 * wm * (0.86 + 0.14 * P1(q.p, 1.2))));
      ctx.globalAlpha = alpha * 0.92;
      if (ribbon(ctx, a.pts, ws)) ctx.fill();
      caps(ctx, a.pts, ws, 0.3);
      return;
    }
    case "felt": {
      const ws = a.pts.map((q) => Math.max(0.5, a.base * 0.9 * wm * (0.93 + 0.07 * P1(q.p, 1))));
      ctx.globalAlpha = alpha * 0.66;
      if (ribbon(ctx, a.pts, ws)) ctx.fill();
      caps(ctx, a.pts, ws, 0.4);
      // ink bleeds a little where the tip rests
      ctx.globalAlpha = alpha * 0.22;
      caps(ctx, a.pts.length >= a.full ? a.pts : [a.pts[0], a.pts[0]], ws, 0.4, 1.35);
      return;
    }
    case "brush": {
      const r = rng(a.seed);
      const ph = r() * 50, ph2 = r() * 50;
      const ws = a.pts.map((q, i) => {
        const swell = 1 + 0.28 * (Math.sin(i * 0.045 + ph) * 0.6 + Math.sin(i * 0.11 + ph2) * 0.4);
        return Math.max(0.2, a.base * 1.2 * wm * Math.pow(P1(q.p, 1.6), 1.7) * swell);
      });
      ctx.globalAlpha = alpha;
      const N = a.full;
      if (N < 24) { if (ribbon(ctx, a.pts, ws)) ctx.fill(); caps(ctx, a.pts, ws); return; }
      // solid body, then the hairs split into lanes that run out one by one
      const tail = Math.floor(N * (0.6 + 0.22 * r()));
      const upto = a.pts.length - 1;
      if (ribbon(ctx, a.pts, ws, 0, Math.min(upto, tail))) ctx.fill();
      ctx.beginPath(); ctx.arc(a.pts[0].x, a.pts[0].y, ws[0], 0, Math.PI * 2); ctx.fill();
      if (upto > tail) {
        const lanes = 5;
        for (let j = 0; j < lanes; j++) {
          const end = Math.min(upto, Math.floor(tail + (N - 1 - tail) * (0.3 + 0.7 * r())));
          const off = -1 + (2 * j + 1) / lanes;
          if (ribbon(ctx, a.pts, ws, tail - 1, end, off, (1 / lanes) * (0.55 + 0.35 * r()))) ctx.fill();
        }
      }
      return;
    }
    case "pencil": {
      const col = blend(a.color, "#5d5e63", 0.35);
      const ws = a.pts.map((q) => Math.max(0.38, a.base * 0.5 * wm * (0.8 + 0.2 * P1(q.p, 1.3))));
      ctx.fillStyle = grain(ctx, "fine", col);
      // pressure shows as darkness, not width: shade it in short runs
      const run = 18;
      for (let i = 0; i < a.pts.length - 1; i += run) {
        const j = Math.min(a.pts.length - 1, i + run + 1);
        let pa = 0;
        for (let t = i; t <= j; t++) pa += P1(a.pts[t].p, 1.2);
        pa /= j - i + 1;
        ctx.globalAlpha = alpha * (0.5 + 0.5 * Math.min(1, pa));
        if (ribbon(ctx, a.pts, ws, i, j)) ctx.fill();
      }
      return;
    }
    case "charcoal": {
      const col = blend(a.color, "#1d1b19", 0.3);
      const r = rng(a.seed);
      const ws = a.pts.map((q) => Math.max(0.5, a.base * 1.6 * wm * (0.62 + 0.38 * P1(q.p, 1.3)) * (0.85 + 0.3 * r())));
      // smudge: a soft halo rubbed off the line
      ctx.filter = `blur(${(2.4 * a.k).toFixed(2)}px)`;
      ctx.globalAlpha = alpha * 0.14;
      if (ribbon(ctx, a.pts, ws.map((w) => w * 2))) ctx.fill();
      ctx.filter = "none";
      ctx.fillStyle = grain(ctx, "coarse", col);
      ctx.globalAlpha = alpha * 0.95;
      if (ribbon(ctx, a.pts, ws)) ctx.fill();
      return;
    }
    case "watercolor": {
      const r = rng(a.seed);
      const ph = r() * 40;
      const col = a.color;
      const ws = a.pts.map((q, i) => Math.max(0.8, a.base * 2.6 * wm * (0.75 + 0.35 * P1(q.p, 1.2)) * (1 + 0.22 * Math.sin(i * 0.03 + ph))));
      // wash: soft-edged, translucent, the pigment pools towards the rim
      ctx.filter = `blur(${(1.6 * a.k).toFixed(2)}px)`;
      ctx.globalAlpha = alpha * 0.2;
      if (ribbon(ctx, a.pts, ws)) ctx.fill();
      caps(ctx, a.pts, ws, 0.5);
      ctx.filter = "none";
      ctx.fillStyle = grain(ctx, "wash", col);
      ctx.globalAlpha = alpha * 0.12;
      if (ribbon(ctx, a.pts, ws.map((w) => w * 0.8))) ctx.fill();
      // dark rim where the wash dried
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(0.5, 0.75 * a.k);
      ctx.lineJoin = "round";
      ctx.globalAlpha = alpha * 0.11;
      if (ribbon(ctx, a.pts, ws.map((w) => w * 0.96))) ctx.stroke();
      return;
    }
  }
}
