// A transformer, end to end, shown rather than told (a stress test of ink).
//   1. a sentence is cut into tokens, each token becomes a number
//   2. each number looks up a row of the embedding table; both "the"s get the same vector
//   3. position waves are added; now the two "the"s differ
//   4. attention for the last token: q, k, v; q·k scores; softmax; weighted sum of v
//   5. every token at once: the causal attention matrix
//   6. four heads, four patterns; concatenated and mixed by W_O
//   7. mixture of experts: a router picks two of eight experts, their outputs are blended
//   8. N layers deep; the last vector becomes a distribution over words; "paper" is written
import {
  Scene, grid, vector, bars, tokens, wash, text, tex, line, curve, arrow, box, circle, dot, hatch, group,
  draw, undraw, fadeIn, fadeOut, moveTo, shift, scaleTo, rotateTo, opacityTo, recolor, indicate, each, moveAlong,
  palette, v, rng, ease, renderParallel, type Node, type Vec, type Grid, type Anim,
} from "../src/index.ts";

const s = new Scene();
const marks: Record<string, number> = {};
const mark = (k: string) => { marks[k] = s.duration; };
const R = rng(42);
const clamp = (x: number) => Math.max(0, Math.min(1, x));

// ------------------------------------------------------------------ data
const WORDS = ["the", " pen", " write", "s", " on", " the"];
const IDS = [1820, 3112, 3350, 82, 389, 1820];
const N = WORDS.length;
const X = WORDS.map((_, i) => 560 + 200 * i); // token columns on screen
const D = 8; // model width shown
const embOf = (id: number) => { const r = rng(id); return Array.from({ length: D }, () => clamp(0.12 + 0.8 * r())); };
const TABLE_IDS = [12, 82, 279, 389, 1024, 1820, 2048, 3112, 3350, 4096];
const omega = [1.4, 0.7, 0.35, 0.17];
const pe = (pos: number, r: number) => (r % 2 === 0 ? Math.sin(omega[r >> 1] * pos) : Math.cos(omega[r >> 1] * pos));
const E = IDS.map(embOf);
const Xv = E.map((e, i) => e.map((t, r) => clamp(0.55 * t + 0.45 * (pe(i, r) + 1) / 2)));
const proj = (x: number[], seed: number) => { const r = rng(seed); const W = Array.from({ length: 4 }, () => Array.from({ length: D }, () => r() - 0.5)); return W.map((row) => clamp(0.5 + 0.9 * row.reduce((a, w, k) => a + w * (x[k] - 0.5), 0) + 0.25 * (r() - 0.5))); };
const Q = Xv.map((x) => proj(x, 7)), K = Xv.map((x) => proj(x, 8)), V = Xv.map((x) => proj(x, 9));
// attention of the last token (scores chosen so the pen and the verb matter)
const SCORES = [0.6, 3.1, 2.4, 0.2, 1.5, 1.0];
const ex = SCORES.map(Math.exp), Z = ex.reduce((a, b) => a + b, 0);
const W5 = ex.map((e) => e / Z);
const ATT: (number | null)[][] = [
  [1, null, null, null, null, null],
  [0.38, 0.62, null, null, null, null],
  [0.12, 0.61, 0.27, null, null, null],
  [0.05, 0.18, 0.64, 0.13, null, null],
  [0.08, 0.21, 0.37, 0.10, 0.24, null],
  W5.map((w) => +w.toFixed(2)),
];
const zOut = [0, 1, 2, 3].map((k) => clamp(W5.reduce((a, w, j) => a + w * V[j][k], 0) * 1.15));

// ------------------------------------------------------------------ helpers
const all = (ns: Node[], f: (n: Node) => Anim) => each(ns, f);
const tone = (g: Grid) => g; // readability

// ================================================================== 1. the sentence, cut into tokens
mark("tokens");
const strip = tokens(WORDS, { size: 64 }).at(960, 480);
const caret = line(v(0, -34), v(0, 34), { seed: 3, color: palette.red, width: 2.6 }).at(960 + strip.cuts[0] + 9999, 480); // placed below
const lastRight = strip.xs[N - 1] + strip.widths[N - 1] / 2;
caret.at(960 + lastRight + 26, 480);
s.wait(0.4);
for (const w of strip.words) s.play(draw(w, { duration: 0.36 }));
s.play(draw(caret, { duration: 0.3 }));
for (let i = 0; i < 2; i++) { s.play(opacityTo(caret, 0.1, { duration: 0.35 })); s.play(opacityTo(caret, 1, { duration: 0.35 })); }
s.wait(0.3);
// the pen cuts the line where a token ends (one cut falls inside "writes")
const cutLines = strip.cuts.map((c, i) => line(v(c, -48), v(c, 48), { seed: 20 + i, color: palette.red, width: 2 }).at(960, 480));
s.play(fadeOut(caret, { duration: 0.3 }));
for (const c of cutLines) s.play(draw(c, { duration: 0.28 }));
s.wait(0.4);
// pieces separate and get their boxes; the strip goes up
s.play(
  moveTo(strip, 960, 170, { duration: 1.4 }),
  ...strip.pieces.map((p, i) => moveTo(p, X[i] - 960, 0, { duration: 1.4 })),
  ...all(cutLines, (c) => fadeOut(c, { duration: 0.6 })),
);
s.play(...strip.boxes.map((b) => draw(b, { duration: 0.8 })));
// every token becomes a number
const idText = IDS.map((id, i) => text(String(id), { font: "mono", size: 26, color: palette.faded }).at(X[i], 248));
s.play(...idText.map((t, i) => draw(t, { duration: 0.5 })));
s.wait(0.6);

// ================================================================== 2. embedding lookup
mark("embedding");
const TB = { x: 230, y: 470, cell: 30 };
const table = grid(TABLE_IDS.map(embOf), { cell: [TB.cell, TB.cell], seed: 300 }).at(TB.x, TB.y);
const rowY = (k: number) => TB.y - (TABLE_IDS.length * TB.cell) / 2 + (k + 0.5) * TB.cell;
const rowLbl = TABLE_IDS.map((id, k) => text(String(id), { font: "mono", size: 18, color: palette.faded, align: "right" }).at(TB.x - 132, rowY(k)));
const dotsTop = tex("⋮", { size: 34, color: palette.faded }).at(TB.x, TB.y - 175);
const dotsBot = tex("⋮", { size: 34, color: palette.faded }).at(TB.x, TB.y + 178);
s.play(draw(table, { duration: 2.4 }), draw(group(...rowLbl).withLag(0.3), { duration: 2.4 }), fadeIn(dotsTop, { duration: 1 }), fadeIn(dotsBot, { duration: 1 }));

const emb: Grid[] = [];
const lookup = (i: number, dur: number): Anim[] => {
  const k = TABLE_IDS.indexOf(IDS[i]);
  const row = grid([E[i]], { cell: [TB.cell, TB.cell], seed: 400 + i }).at(TB.x, rowY(k));
  emb.push(row);
  return [
    fadeIn(row, { duration: 0.15 }),
    moveTo(row, X[i], 450, { duration: dur, ease: ease.inOut }),
    rotateTo(row, Math.PI / 2, { duration: dur, ease: ease.inOut }),
  ];
};
for (const i of [0, 1]) {
  const k = TABLE_IDS.indexOf(IDS[i]);
  s.play(indicate(idText[i], { color: palette.red, duration: 0.6 }), recolor(rowLbl[k], palette.red, { duration: 0.3 }), ...table.cells[k].map((c) => recolor(c!, palette.red, { duration: 0.4 })));
  s.play(...lookup(i, 1.3), recolor(rowLbl[k], null, { duration: 0.8 }), ...table.cells[k].map((c) => recolor(c!, null, { duration: 0.8 })));
}
s.play(...[2, 3, 4, 5].flatMap((i) => [indicate(idText[i], { duration: 0.5 }), ...table.cells[TABLE_IDS.indexOf(IDS[i])].map((c) => indicate(c!, { duration: 0.5, amount: 0.05 }))]));
s.play(...[2, 3, 4, 5].flatMap((i) => lookup(i, 1.5)));
s.play(...all([table, ...rowLbl, dotsTop, dotsBot], (n) => fadeOut(n, { duration: 0.8 })));
// the same token, the same vector
s.play(recolor(emb[0], palette.red, { duration: 0.5 }), recolor(emb[5], palette.red, { duration: 0.5 }), recolor(strip.boxes[0], palette.red, { duration: 0.5 }), recolor(strip.boxes[5], palette.red, { duration: 0.5 }));
s.play(indicate(emb[0], { amount: 0.06 }), indicate(emb[5], { amount: 0.06 }));
s.play(recolor(emb[0], null, { duration: 0.5 }), recolor(emb[5], null, { duration: 0.5 }), recolor(strip.boxes[0], null, { duration: 0.5 }), recolor(strip.boxes[5], null, { duration: 0.5 }));

// ================================================================== 3. position: waves of different speeds
mark("position");
const COLY = 450, CELL = 30;
const cellY = (r: number) => COLY - (D * CELL) / 2 + (r + 0.5) * CELL;
const waveY = (r: number, x: number) => cellY(r) - 11 * pe((x - X[0]) / 200, r);
const waves = Array.from({ length: D }, (_, r) => curve(Array.from({ length: 80 }, (_, k) => { const x = 470 + (1180 * k) / 79; return v(x, waveY(r, x)); }), { seed: 600 + r, width: 1.5, color: palette.sepia }));
s.play(draw(group(...waves).withLag(0.35), { duration: 2.6 }), ...emb.map((e) => opacityTo(e, 0.35, { duration: 1 })));
const samples = X.map((x, i) => group(...Array.from({ length: D }, (_, r) => dot(v(x, waveY(r, x)), 4, { seed: 700 + i * 10 + r, color: palette.red }))));
s.play(...samples.map((g) => draw(g, { duration: 0.8 })));
s.wait(0.4);
const xs: Grid[] = Xv.map((t, i) => vector(t, { cell: [CELL, CELL], seed: 800 + i }).at(X[i], COLY));
s.play(...all(waves, (w) => fadeOut(w, { duration: 0.8 })));
s.play(...samples.map((g) => fadeOut(g, { duration: 1.2 })), ...emb.map((e) => fadeOut(e, { duration: 1.2 })), ...xs.map((x) => fadeIn(x, { duration: 1.2 })));
// the two "the"s are no longer the same
s.play(indicate(xs[0], { amount: 0.06 }), indicate(xs[5], { amount: 0.06 }));
s.wait(0.5);

// ================================================================== 4. attention for one token
mark("attention");
const XY = 330, KY = 526;
s.play(...xs.map((x) => scaleTo(x, 0.6, { duration: 1.2 })), ...xs.map((x, i) => moveTo(x, X[i], XY, { duration: 1.2 })), ...all(idText, (t) => fadeOut(t, { duration: 0.6 })));
const qi = 5;
const QX = 1770;
const qv = vector(Q[qi], { cell: [28, 28], seed: 900, color: palette.red }).at(QX, KY);
const kv = K.map((k, j) => vector(k, { cell: [28, 28], seed: 910 + j }).at(X[j] - 22, KY));
const vv = V.map((x, j) => vector(x, { cell: [28, 28], seed: 930 + j, color: palette.sepia }).at(X[j] + 22, KY));
const from = v(X[qi], XY + 80);
const aQ = arrow(from, v(QX - 26, KY - 64), { seed: 950, width: 1.8, bend: -0.12, color: palette.red });
const aK = arrow(v(X[qi] - 8, XY + 80), v(X[qi] - 22, KY - 64), { seed: 951, width: 1.8, bend: 0 });
const aV = arrow(v(X[qi] + 8, XY + 80), v(X[qi] + 22, KY - 64), { seed: 952, width: 1.8, bend: 0, color: palette.sepia });
const lq = tex("q", { size: 40, color: palette.red }).at(QX + 40, KY - 52);
const lk = tex("k", { size: 34, color: palette.faded }).at(X[qi] - 22, KY + 84);
const lv = tex("v", { size: 34, color: palette.faded }).at(X[qi] + 22, KY + 84);
const lWQ = tex("W_Q", { size: 26, color: palette.faded }).at(1700, 420);
s.play(indicate(strip.pieces[qi], { amount: 0.1 }), recolor(strip.boxes[qi], palette.red, { duration: 0.6 }));
s.play(draw(aQ, { duration: 0.7 }), draw(aK, { duration: 0.7 }), draw(aV, { duration: 0.7 }), fadeIn(lWQ, { duration: 0.7 }));
s.play(draw(qv, { duration: 1.1 }), draw(kv[qi], { duration: 1.1 }), draw(vv[qi], { duration: 1.1 }), draw(lq, { duration: 0.5 }), draw(lk, { duration: 0.5 }), draw(lv, { duration: 0.5 }));
s.wait(0.3);
// every token makes its own key and value
s.play(...[0, 1, 2, 3, 4].flatMap((j) => [draw(kv[j], { duration: 1.2 }), draw(vv[j], { duration: 1.2 })]), ...all([aQ, aK, aV, lWQ], (n) => fadeOut(n, { duration: 0.8 })));
s.wait(0.3);

// q meets every key: a dot product, a score
const SY = 660;
const ghost = vector(Q[qi], { cell: [28, 28], seed: 960, color: palette.red }).at(QX, KY);
const scoreT = SCORES.map((x, j) => tex(x.toFixed(1), { size: 34 }).at(X[j], SY));
s.play(fadeIn(ghost, { duration: 0.2 }), opacityTo(ghost, 0.75, { duration: 0.2 }));
for (let j = N - 1; j >= 0; j--) {
  s.play(moveTo(ghost, X[j] - 64, KY, { duration: j === N - 1 ? 0.6 : 0.45, ease: ease.inOut }));
  s.play(indicate(kv[j], { duration: 0.3, amount: 0.08 }), draw(scoreT[j], { duration: 0.3 }));
}
s.play(fadeOut(ghost, { duration: 0.4 }));
s.wait(0.4);

// softmax: scores become weights that sum to one
const BY = 830;
const wb = bars(W5, { w: 46, gap: 154, h: 300, seed: 980 }).at(560 + (200 * (N - 1)) / 2, BY);
const wT = W5.map((w, j) => text(w.toFixed(2), { font: "mono", size: 24, color: palette.faded }).at(X[j], BY + 30));
const smx = tex("softmax", { size: 30, color: palette.faded }).at(330, BY - 60);
// attention arcs over the tokens: thicker = more attention
const top = 170 - 46;
const arcs = [0, 1, 2, 3, 4].map((j) => {
  const a = v(X[qi] - 6, top), b = v(X[j] + 6, top);
  const hgt = Math.min(105, 22 + (a.x - b.x) * 0.1);
  const pts = Array.from({ length: 24 }, (_, k) => { const t = k / 23; return v(a.x + (b.x - a.x) * t, a.y - Math.sin(Math.PI * t) * hgt); });
  return curve(pts, { seed: 990 + j, width: 0.8 + 12 * W5[j], color: j === 1 ? palette.red : palette.ink, taper: [0.05, 0.05] });
});
s.play(draw(smx, { duration: 0.6 }), ...scoreT.map((t) => opacityTo(t, 0.35, { duration: 0.6 })));
s.play(draw(wb.axis, { duration: 0.6 }));
s.play(...wb.bars.map((b) => draw(b, { duration: 1.4, ease: ease.out })), ...wT.map((t) => draw(t, { duration: 1 })), ...scoreT.map((t) => fadeOut(t, { duration: 1 })));
s.play(...arcs.map((a) => draw(a, { duration: 1.4 })));
s.wait(0.6);

// weighted sum of the values
const ZY = 830;
const zv = vector(zOut, { cell: [28, 28], seed: 1000 }).at(QX, ZY);
const copies = V.map((x, j) => vector(x, { cell: [28, 28], seed: 1010 + j, color: palette.sepia }).at(X[j] + 22, KY));
s.play(...copies.map((c) => fadeIn(c, { duration: 0.2 })), ...vv.map((x, j) => indicate(x, { amount: 0.04 + W5[j] * 0.3, duration: 0.6 })));
s.play(
  ...copies.flatMap((c, j) => [moveTo(c, QX, ZY, { duration: 1.8, ease: ease.inOut }), opacityTo(c, 0.15 + 0.85 * Math.sqrt(W5[j]), { duration: 1.8 }), scaleTo(c, 0.5 + W5[j], { duration: 1.8 })]),
  ...all([smx], (n) => fadeOut(n, { duration: 0.6 })),
);
s.play(...copies.map((c) => fadeOut(c, { duration: 0.6 })), draw(zv, { duration: 0.8 }));
const formula = tex("softmax( q · k^T / √d ) · v", { size: 34, color: palette.faded }).at(960, 1010);
s.play(draw(formula, { duration: 1.4 }));
s.wait(1.4);

// ================================================================== 5. every token at once
mark("matrix");
s.play(...all([...xs, ...kv, ...vv, qv, lq, lk, lv, wb, ...wT, ...arcs, zv, formula], (n) => fadeOut(n, { duration: 0.9 })), recolor(strip.boxes[qi], null, { duration: 0.9 }));
const GM = { x: 1010, y: 610, cw: 104, ch: 72 };
const heat = grid(ATT, { cell: [GM.cw, GM.ch], labels: true, size: 24, seed: 1100 }).at(GM.x, GM.y);
const gx0 = GM.x - 3 * GM.cw, gy0 = GM.y - 3 * GM.ch;
const colX = (j: number) => gx0 + (j + 0.5) * GM.cw, rowYm = (i: number) => gy0 + (i + 0.5) * GM.ch;
s.play(
  moveTo(strip, 960, 330, { duration: 1.4 }),
  ...strip.pieces.map((p, j) => moveTo(p, colX(j) - 960, 0, { duration: 1.4 })),
  ...strip.pieces.map((p) => scaleTo(p, 0.55, { duration: 1.4 })),
);
const rowHdr = WORDS.map((w, i) => text(w.trim(), { size: 32, align: "right" }).at(gx0 - 26, rowYm(i)));
s.play(draw(heat.frame, { duration: 1.2 }), draw(group(...rowHdr).withLag(0.5), { duration: 1.2 }));
const mask = hatch((p) => p.x > gx0 && p.x < gx0 + 6 * GM.cw && p.y > gy0 && p.y < gy0 + 6 * GM.ch && Math.floor((p.x - gx0) / GM.cw) > Math.floor((p.y - gy0) / GM.ch), { x: gx0, y: gy0, w: 6 * GM.cw, h: 6 * GM.ch }, { seed: 1150, spacing: 9, width: 1, color: palette.faded });
s.play(draw(heat.fills, { duration: 3 }), draw(mask, { duration: 3 }));
s.play(draw(heat.labels, { duration: 2 }));
const rowBox = box(gx0 - 6, gy0 + 5 * GM.ch - 6, 6 * GM.cw + 12, GM.ch + 12, { seed: 1160, color: palette.red, width: 2.6 });
s.play(draw(rowBox, { duration: 0.9 }));
s.wait(1.6);

// ================================================================== 6. many heads
mark("heads");
const HS = 0.4;
const HP: Vec[] = [v(470, 330), v(850, 330), v(470, 720), v(850, 720)];
s.play(...all([...strip.pieces, ...rowHdr, mask, rowBox, heat.labels], (n) => fadeOut(n, { duration: 0.8 })));
s.play(moveTo(heat, HP[0].x, HP[0].y, { duration: 1.4 }), scaleTo(heat, HS, { duration: 1.4 }));
const causal = (f: (i: number, j: number) => number) => Array.from({ length: N }, (_, i) => { const r = Array.from({ length: i + 1 }, (_, j) => f(i, j)); const z = r.reduce((a, b) => a + b, 0); return [...r.map((x) => x / z), ...Array(N - i - 1).fill(null)]; });
const pats = [
  causal((i, j) => (j === i - 1 ? 6 : j === i ? (i === 0 ? 1 : 0.6) : 0.25)), // previous token
  causal((_i, j) => (j === 0 ? 5 : 0.5)), // the first token
  causal((i, j) => (j === i ? 5 : 0.4 + 0.2 * j)), // itself
];
const heads = pats.map((p, h) => grid(p, { cell: [GM.cw * HS, GM.ch * HS], seed: 1200 + h * 50, width: 1.2 }).at(HP[h + 1].x, HP[h + 1].y));
s.play(...heads.map((g) => draw(g, { duration: 2.4 })));
s.wait(0.4);
// each head hands back its own small vector for the last token
const hv = [W5, ...pats.map((p) => p[N - 1] as number[])].map((w, h) => { const r = rng(1300 + h); return [0, 1, 2, 3].map(() => clamp(0.15 + 0.8 * r())); });
const hx = (h: number) => HP[h].x + 3 * GM.cw * HS + 46;
const hy = (h: number) => HP[h].y + (5.5 - 3) * GM.ch * HS;
const headOut = hv.map((t, h) => vector(t, { cell: [22, 22], seed: 1400 + h }).at(hx(h), hy(h) - 18));
const lastRows = [heat, ...heads].map((g, h) => box(HP[h].x - 3 * GM.cw * HS - 3, hy(h) - (GM.ch * HS) / 2 - 3, 6 * GM.cw * HS + 6, GM.ch * HS + 6, { seed: 1450 + h, width: 1.8, color: palette.red }));
s.play(...lastRows.map((b) => draw(b, { duration: 0.6 })));
s.play(...headOut.map((g) => draw(g, { duration: 0.9 })));
// concatenate, then mix with W_O
const CX = 1250, CY = 520;
s.play(...headOut.map((g, h) => moveTo(g, CX, CY - 132 + h * 88, { duration: 1.4, ease: ease.inOut })), ...all(lastRows, (b) => fadeOut(b, { duration: 0.8 })));
const catFrame = box(CX - 18, CY - 182, 36, 364, { seed: 1500, width: 2 });
s.play(draw(catFrame, { duration: 0.6 }));
const WO = grid(Array.from({ length: D }, () => Array.from({ length: 16 }, () => clamp(0.1 + 0.7 * R()))), { cell: [14, 14], seed: 1510, width: 1.1, ruled: false }).at(1480, CY);
const lWO = tex("W_O", { size: 28, color: palette.faded }).at(1480, CY + 100);
const a1 = arrow(v(CX + 34, CY), v(1480 - 128, CY), { seed: 1520, width: 1.8, bend: 0 });
const headsOut = vector(Array.from({ length: D }, () => clamp(0.1 + 0.8 * R())), { cell: [30, 30], seed: 1530 }).at(1740, CY);
const a2 = arrow(v(1480 + 128, CY), v(1740 - 34, CY), { seed: 1521, width: 1.8, bend: 0 });
s.play(draw(a1, { duration: 0.5 }));
s.play(draw(WO, { duration: 1.4 }), fadeIn(lWO, { duration: 0.6 }));
s.play(draw(a2, { duration: 0.5 }));
s.play(draw(headsOut, { duration: 1 }));
s.wait(1.2);

// ================================================================== 7. mixture of experts
mark("moe");
s.play(...all([heat, ...heads, ...headOut, catFrame, WO, lWO, a1, a2], (n) => fadeOut(n, { duration: 0.9 })), moveTo(headsOut, 260, 540, { duration: 1.4, ease: ease.inOut }));
const NE = 8;
const EX = 1180, EY = (e: number) => 540 + (e - 3.5) * 104;
function expertGlyph(c: Vec, seed: number) {
  const L = [-1, 0, 1].map((k) => v(c.x - 40, c.y + k * 19)), Rr = [-1, 0, 1].map((k) => v(c.x + 40, c.y + k * 19));
  const lines = L.flatMap((a, i) => Rr.map((b, j) => line(a, b, { seed: seed + i * 3 + j, width: 1, color: palette.faded })));
  const dots = [...L, ...Rr].map((p, k) => dot(p, 4.2, { seed: seed + 20 + k }));
  return group(box(c.x - 64, c.y - 38, 128, 76, { seed: seed + 40, width: 2 }), group(...lines), group(...dots));
}
const experts = Array.from({ length: NE }, (_, e) => expertGlyph(v(EX, EY(e)), 1600 + e * 60));
const router = group(circle(v(560, 540), 46, { seed: 2100, width: 2.4 }), hatch((p) => Math.hypot(p.x - 560, p.y - 540) < 40 && p.x - 560 + (p.y - 540) > 18, { x: 514, y: 494, w: 92, h: 92 }, { seed: 2101, spacing: 5, width: 0.9 }));
const aR = arrow(v(260 + 30, 540), v(560 - 56, 540), { seed: 2102, width: 2, bend: 0 });
s.play(draw(group(...experts).withLag(0.25), { duration: 3 }));
s.play(draw(aR, { duration: 0.5 }), draw(router, { duration: 0.8 }));
const fan = experts.map((_, e) => line(v(606, 540), v(EX - 70, EY(e)), { seed: 2110 + e, width: 1, color: palette.faded }));
const GATE = [0.05, 0.41, 0.07, 0.03, 0.22, 0.09, 0.08, 0.05];
const top2 = [1, 4];
const gb = GATE.map((g, e) => wash(780, EY(e) - 9, Math.max(4, g * 420), 18, { tone: 0.65, seed: 2120 + e }));
const gT = GATE.map((g, e) => text(g.toFixed(2), { font: "mono", size: 20, color: palette.faded, align: "left" }).at(780 + g * 420 + 12, EY(e)));
s.play(draw(group(...fan).withLag(0.3), { duration: 1.2 }));
s.play(...gb.map((b) => draw(b, { duration: 1.1, ease: ease.out })), ...gT.map((t) => draw(t, { duration: 1 })));
s.wait(0.4);
// keep the top two, renormalise their weights
const others = [...Array(NE).keys()].filter((e) => !top2.includes(e));
s.play(
  ...others.flatMap((e) => [opacityTo(experts[e], 0.25, { duration: 0.9 }), opacityTo(fan[e], 0.15, { duration: 0.9 }), opacityTo(gb[e], 0.2, { duration: 0.9 }), opacityTo(gT[e], 0.2, { duration: 0.9 })]),
  ...top2.flatMap((e) => [recolor(fan[e], palette.red, { duration: 0.9 }), recolor(experts[e].items[0], palette.red, { duration: 0.9 })]),
);
const renorm = top2.map((e) => GATE[e] / top2.reduce((a, k) => a + GATE[k], 0));
const gT2 = top2.map((e, i) => text(renorm[i].toFixed(2), { font: "mono", size: 26, color: palette.red, align: "left" }).at(780 + GATE[e] * 420 + 12, EY(e)));
s.play(...top2.flatMap((e, i) => [fadeOut(gT[e], { duration: 0.6 }), draw(gT2[i], { duration: 0.6 })]));
// the token goes only to them; their outputs come back weighted
const pk = top2.map((e, i) => dot(v(0, 0), 7, { seed: 2140 + i, color: palette.red }).at(606, 540));
s.play(...pk.map((p) => fadeIn(p, { duration: 0.2 })));
s.play(...pk.map((p, i) => moveAlong(p, [v(606, 540), v(EX - 70, EY(top2[i]))], { duration: 1.1, ease: ease.inOut })));
s.play(...pk.map((p) => fadeOut(p, { duration: 0.2 })), ...top2.map((e) => indicate(experts[e], { amount: 0.08, duration: 0.8 })));
const eo = top2.map((e, i) => vector(Array.from({ length: D }, () => clamp(0.1 + 0.8 * R())), { cell: [24, 24], seed: 2150 + i }).at(EX + 130, EY(e)));
s.play(...eo.map((g) => draw(g, { duration: 0.9 })));
const MX = 1680;
const mixed = vector(Array.from({ length: D }, () => clamp(0.1 + 0.8 * R())), { cell: [30, 30], seed: 2160 }).at(MX, 540);
const plus = tex("+", { size: 54, color: palette.faded }).at(MX - 110, 540);
s.play(
  ...eo.flatMap((g, i) => [moveTo(g, MX - 110, 540 + (i ? 150 : -150), { duration: 1.3, ease: ease.inOut }), scaleTo(g, 0.55 + renorm[i] * 0.6, { duration: 1.3 }), opacityTo(g, 0.3 + 0.7 * renorm[i], { duration: 1.3 })]),
  ...gT2.map((t) => opacityTo(t, 0.5, { duration: 1.3 })),
);
s.play(draw(plus, { duration: 0.4 }));
s.play(...eo.map((g) => moveTo(g, MX, 540, { duration: 1, ease: ease.inOut })), fadeOut(plus, { duration: 0.6 }));
s.play(...eo.map((g) => fadeOut(g, { duration: 0.5 })), draw(mixed, { duration: 0.9 }));
s.wait(0.8);
// every token picks its own two
const routes: [number, number][] = [[0, 6], [2, 5], [1, 3], [7, 2], [4, 0], [1, 4]];
const tokL = WORDS.map((w, i) => text(w.trim(), { size: 30, align: "right" }).at(560, 230 + i * 124));
s.play(...all([headsOut, aR, router, mixed, ...gb, ...gT, ...gT2, ...fan], (n) => fadeOut(n, { duration: 0.9 })), ...all(experts, (n) => opacityTo(n, 1, { duration: 0.9 })), ...top2.map((e) => recolor(experts[e].items[0], null, { duration: 0.9 })));
s.play(draw(group(...tokL).withLag(0.4), { duration: 1.2 }));
const routeLines = routes.flatMap(([a, b], i) => [a, b].map((e, k) => curve([v(580, 230 + i * 124), v(800, (230 + i * 124 + EY(e)) / 2 + (k ? 18 : -18)), v(EX - 70, EY(e))], { seed: 2200 + i * 2 + k, width: k ? 1.4 : 2.6, color: i === N - 1 ? palette.red : palette.ink })));
s.play(draw(group(...routeLines).withLag(0.35), { duration: 3 }));
s.wait(1.4);

// ================================================================== 8. N layers deep, then the next word
mark("output");
s.play(...all([...tokL, ...routeLines, ...experts], (n) => fadeOut(n, { duration: 0.9 })));
// one block = attention (a small heatmap) feeding experts (a row of boxes, one chosen)
function block(cy: number, seed: number) {
  const fr = box(240, cy - 70, 400, 140, { seed, width: 2.2 });
  const att = grid(causal((i, j) => (i === j ? 2 : 1)).slice(0, 4).map((r) => r.slice(0, 4)), { cell: [16, 16], seed: seed + 1, width: 1, ruled: false }).at(350, cy);
  const exs = group(...[0, 1, 2, 3].map((k) => box(470 + k * 30, cy - 14, 22, 28, { seed: seed + 10 + k, width: 1.4, color: k === 1 ? palette.red : palette.ink })));
  const link = arrow(v(398, cy), v(462, cy), { seed: seed + 20, width: 1.4, bend: 0 });
  return group(fr, att, link, exs);
}
const blocks = [0, 1, 2].map((k) => block(840 - k * 220, 2300 + k * 40));
const vert = [0, 1, 2, 3].map((k) => arrow(v(440, 990 - k * 220), v(440, 914 - k * 220), { seed: 2420 + k, width: 1.8, bend: 0 }));
const nx = tex("× N", { size: 44, color: palette.faded }).at(720, 400);
s.play(draw(vert[0], { duration: 0.4 }));
for (let k = 0; k < 3; k++) { s.play(draw(blocks[k], { duration: 1.1 })); s.play(draw(vert[k + 1], { duration: 0.3 })); }
s.play(draw(nx, { duration: 0.6 }));
// the vector climbs through the stack
const sig = dot(v(0, 0), 8, { seed: 2450, color: palette.red }).at(440, 1000);
s.play(fadeIn(sig, { duration: 0.2 }));
s.play(moveAlong(sig, [v(440, 1000), v(440, 170)], { duration: 3, ease: ease.inOut }), ...blocks.map((b, k) => indicate(b, { amount: 0.03, duration: 1 })));
// out of the top: a distribution over the vocabulary
const VOC = ["paper", "page", "desk", "table", "wall", "sand"];
const P = [0.46, 0.21, 0.08, 0.06, 0.04, 0.03];
const ob = bars(P, { w: 64, gap: 46, h: 520, seed: 2500 }).at(1300, 820);
const obW = VOC.map((w, k) => text(w, { size: 30 }).at(1300 - ob.w / 2 + 32 + k * 110, 862));
const obP = P.map((p, k) => text(p.toFixed(2), { font: "mono", size: 22, color: palette.faded }).at(1300 - ob.w / 2 + 32 + k * 110, 820 - p * 520 - 22));
const aOut = arrow(v(470, 150), v(960, 400), { seed: 2510, width: 2, bend: -0.25 });
s.play(fadeOut(sig, { duration: 0.3 }), draw(aOut, { duration: 0.8 }));
s.play(draw(ob.axis, { duration: 0.5 }), draw(group(...obW).withLag(0.4), { duration: 1 }));
s.play(...ob.bars.map((b) => draw(b, { duration: 1.4, ease: ease.out })), ...obP.map((t) => draw(t, { duration: 1 })));
s.play(recolor(ob.bars[0], palette.red, { duration: 0.6 }), recolor(obW[0], palette.red, { duration: 0.6 }));
s.wait(0.6);
// the word is written; the sentence grows by one
s.play(...all([...blocks, ...vert, nx, aOut, ob, ...obW.slice(1), ...obP], (n) => fadeOut(n, { duration: 1 })), moveTo(obW[0], 1500, 560, { duration: 1.2 }));
const final = tokens([...WORDS, " paper"], { size: 72 }).at(960, 540);
s.play(...final.words.slice(0, N).map((w) => draw(w, { duration: 1.4 })), moveTo(obW[0], 960 + final.xs[N], 540, { duration: 1.4, ease: ease.inOut }), scaleTo(obW[0], 72 / 30, { duration: 1.4, ease: ease.inOut }));
const loopBack = arrow(v(960 + final.xs[N], 600), v(960 + final.xs[0], 600), { seed: 2600, bend: -0.3, width: 1.8, color: palette.faded });
s.play(draw(loopBack, { duration: 1.6 }));
s.wait(2.5);

// ------------------------------------------------------------------ output
export { s, marks };
void tone; void undraw; void shift;
if (!process.env.INK_PART) {
  console.log("duration", s.duration.toFixed(1), JSON.stringify(Object.fromEntries(Object.entries(marks).map(([k, x]) => [k, +x.toFixed(1)]))));
  if (process.argv.includes("--snap")) {
    const at = process.argv[process.argv.indexOf("--snap") + 1];
    const times = at && !at.startsWith("--") ? at.split(",").map(Number) : Object.values(marks).map((m) => m + 0.01);
    for (const t of times) s.snap(`out/transformer/t${t.toFixed(1)}.png`, { time: t, width: 1280 });
  }
  if (process.argv.includes("--board")) s.storyboard("out/transformer/board.png", 24, 480);
}
if (process.argv.includes("--video")) await renderParallel(s, "out/transformer.mp4");
