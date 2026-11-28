// Brand palette (personal-branding/README.md). Red is an accent: one per frame.
// The first six are the classic inks; the rest are extra inks for any stroke.
export const palette = {
  paper: "#ece5d6",
  ink: "#14120f",
  sepia: "#3b2a1d",
  faded: "#6f6553",
  red: "#c0391f",
  seal: "#d6402b",
  // extended inks
  indigo: "#28366a",
  navy: "#1b2540",
  blue: "#2f5d8a",
  teal: "#1f5f5c",
  green: "#2f5a3c",
  olive: "#5b5a2a",
  gold: "#b0842a",
  ochre: "#a8692a",
  sanguine: "#9a3c22",
  violet: "#4c3a6e",
  graphite: "#55565b",
} as const;

export type Color = string;

/** The colour roles a whole video can be re-inked through. */
export type Inks = { paper: string; ink: string; sepia: string; faded: string; red: string; seal: string };

/**
 * Whole-video palettes. A palette swaps the classic roles: strokes drawn in
 * palette.ink become the palette's ink, palette.red becomes its accent, and so
 * on; other colours are left alone. Scene({ palette: "indigo" }) or animate
 * it with paletteTo(scene, "sanguine").
 */
export const palettes: Record<string, Inks> = {
  classic: { paper: palette.paper, ink: palette.ink, sepia: palette.sepia, faded: palette.faded, red: palette.red, seal: palette.seal },
  /** iron-gall blue-black on cream, gold accent */
  indigo: { paper: "#ebe6da", ink: "#1b2645", sepia: "#33496f", faded: "#6d7a91", red: "#b0842a", seal: "#bf8f2c" },
  /** red chalk, Leonardo's studies; blue accent */
  sanguine: { paper: "#efe2cb", ink: "#6b2816", sepia: "#8e4528", faded: "#ad806a", red: "#24426b", seal: "#2c4c78" },
  /** green ink, botanical plates; red accent */
  verdant: { paper: "#e9e6d2", ink: "#1b3a2a", sepia: "#3b5a3d", faded: "#7b8a73", red: "#b5452a", seal: "#c24e2f" },
  /** warm vellum, brown ink, gilded accent */
  gilded: { paper: "#e6d8b8", ink: "#2a1b10", sepia: "#5a3a1a", faded: "#8f744c", red: "#b0842a", seal: "#c29530" },
  /** violet ink, like an old typewriter ribbon or a mimeograph */
  violet: { paper: "#ece8e0", ink: "#2c2048", sepia: "#4c3a6e", faded: "#857c98", red: "#c0391f", seal: "#d6402b" },
  /** graphite on white drawing paper */
  graphite: { paper: "#efede8", ink: "#2b2c30", sepia: "#46474d", faded: "#8a8b90", red: "#b33a26", seal: "#c4442d" },
};

const roles = ["paper", "ink", "sepia", "faded", "red", "seal"] as const;
const classicRole = new Map<string, keyof Inks>(roles.map((r) => [palettes.classic[r].toLowerCase(), r]));

const rgb = (h: string) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
export function blend(a: string, b: string, t: number): string {
  if (t <= 0) return a;
  if (t >= 1 || !a.startsWith("#") || !b.startsWith("#")) return b;
  const x = rgb(a), y = rgb(b);
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("")}`;
}

const inksOf = (p: string | Inks): Inks => {
  if (typeof p !== "string") return p;
  const q = palettes[p];
  if (!q) throw new Error(`ink: unknown palette "${p}" (have ${Object.keys(palettes).join(", ")})`);
  return q;
};

export type LookState = { palette: string | Inks; from: string | Inks | null; mix: number };

/** The scene-wide look: which palette the classic inks are mapped through (animatable). */
export class Look {
  base: LookState;
  state: LookState;
  constructor(p: string | Inks = "classic") { this.base = { palette: p, from: null, mix: 1 }; this.state = { ...this.base }; }
  reset() { this.state = { ...this.base }; }
  private role(r: keyof Inks) {
    const s = this.state, to = inksOf(s.palette)[r];
    return s.from && s.mix < 1 ? blend(inksOf(s.from)[r], to, s.mix) : to;
  }
  /** A colour as it reads in the current palette. */
  map(c: string): string {
    const r = classicRole.get(c.toLowerCase());
    return r ? this.role(r) : c;
  }
  /** Paper colour for a scene whose own paper is `p` (non-classic papers stay). */
  paper(p: string) { return this.map(p); }
  /** During a palette change: the paper being left and the one arriving. */
  papers(p: string): [string, string] {
    const s = this.state;
    if (p.toLowerCase() !== palettes.classic.paper) return [p, p];
    return [inksOf(s.from ?? s.palette).paper, inksOf(s.palette).paper];
  }
  /** True when every role maps to itself (nothing to do). */
  get identity() { const s = this.state; return (s.palette === "classic" || s.palette === palettes.classic) && (!s.from || s.mix >= 1); }
  key() { const s = this.state; return `${typeof s.palette === "string" ? s.palette : JSON.stringify(s.palette)}<${s.from && s.mix < 1 ? `${typeof s.from === "string" ? s.from : "x"}:${s.mix.toFixed(3)}` : ""}`; }
}
