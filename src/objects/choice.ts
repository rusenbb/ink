// Objects for choosing and weighing: decision theory, utility, trade-offs.
import { type ObjOpts, type Vec, blot, closedStroke, define, ellipse, ellipsePts, fig, insidePoly, lit, place, ring, scale, seg, segs, shadeIn, stroke, v, and } from "./kit.ts";

/**
 * A balance scale (Leonardo's beam balance): a column on a stepped foot, a
 * beam with two hanging pans. `tilt` (radians, + = right pan down) tips the
 * beam. Parts: foot, column, beam, pivot, left, right, shade. Rotate `beam`
 * together with `left`/`right` moves to animate a weighing.
 */
export const balanceScale = define({
  key: "balance-scale", category: "choice", tr: "terazi", en: "balance scale",
  use: "weighing options, utility, trade-offs, fairness",
  parts: ["foot", "column", "shade", "beam", "pivot", "left", "right"],
}, (c: Vec, o: ObjOpts & { tilt?: number } = {}) => {
  const s = scale(o, 260);
  const t = o.tilt ?? 0;
  const top = v(0, -36);
  const arm = 44;
  const end = (d: number) => v(top.x + Math.cos(t) * arm * d, top.y + Math.sin(t) * arm * d);
  const L = end(-1), Rr = end(1);
  const foot = fig(
    ...segs(s, [v(-26, 50), v(26, 50)]),
    stroke(s, [v(-26, 50), v(-22, 44), v(-12, 42)]),
    stroke(s, [v(26, 50), v(22, 44), v(12, 42)]),
    ...segs(s, [v(-12, 42), v(12, 42)]),
    ellipse(s, v(0, 50), 26, 3.2, { width: s.w * 0.7, from: 0, to: Math.PI }),
  );
  const column = fig(
    seg(s, v(-3.2, 42), v(-2.4, -30)), seg(s, v(3.2, 42), v(2.4, -30)),
    ...[30, 12, -8].map((y) => ellipse(s, v(0, y), 4.6, 1.6, { width: s.w * 0.6 })),
    stroke(s, [v(-2.4, -30), v(0, -40), v(2.4, -30)], { width: s.w * 0.8 }),
  );
  const shade = shadeIn(s, (p) => (p.x > 0.6 && p.x < 3 && p.y > -28 && p.y < 41) || insidePoly([v(4, 43), v(12, 43), v(22, 45), v(25, 49), v(4, 49)])(p), [0, -30, 26, 80], { tone: 0.9, spacing: 1.4 });
  const dir = v(Math.cos(t), Math.sin(t)), nrm = v(-Math.sin(t), Math.cos(t));
  const off = (p: Vec, k: number) => v(p.x + nrm.x * k, p.y + nrm.y * k);
  const beam = fig(
    seg(s, off(L, -1.4), off(Rr, -1.4), { width: s.w * 1.1 }),
    seg(s, off(end(-0.9), 1.4), off(end(0.9), 1.4), { width: s.w * 0.7 }),
    // finials curl up at each end
    stroke(s, [L, v(L.x - dir.x * 3, L.y - dir.y * 3 - 3), v(L.x - dir.x * 1, L.y - dir.y * 1 - 5)], { width: s.w * 0.8 }),
    stroke(s, [Rr, v(Rr.x + dir.x * 3, Rr.y + dir.y * 3 - 3), v(Rr.x + dir.x * 1, Rr.y + dir.y * 1 - 5)], { width: s.w * 0.8 }),
    // the needle points up from the pivot
    seg(s, top, v(top.x + nrm.x * -12, top.y + nrm.y * -12), { width: s.w * 0.8 }),
  );
  const pivot = fig(ring(s, top, 2.6, { width: s.w * 0.8 }), ...blot(s, top, 1.1));
  const pan = (h: Vec) => {
    const y = h.y + 40;
    return fig(
      seg(s, h, v(h.x - 15, y), { width: s.w * 0.55 }), seg(s, h, v(h.x + 15, y), { width: s.w * 0.55 }),
      seg(s, h, v(h.x, y - 2), { width: s.w * 0.45, alpha: 0.7 }),
      stroke(s, [v(h.x - 17, y), v(h.x - 9, y + 7), v(h.x + 9, y + 7), v(h.x + 17, y)]),
      ellipse(s, v(h.x, y), 17, 2.4, { width: s.w * 0.7 }),
      shadeIn(s, and(insidePoly([v(h.x - 16, y + 1), v(h.x + 17, y + 1), v(h.x + 9, y + 7), v(h.x - 9, y + 7)]), (p) => p.x > h.x - 2), [h.x - 17, y, 34, 8], { tone: (p) => (p.x - h.x + 2) / 18 + 0.2, spacing: 1.3, angle: Math.PI / 2 }),
    );
  };
  return place(c, { foot, column, shade, beam, pivot, left: pan(L), right: pan(Rr) });
});

/**
 * A purse of coins: a drawstring leather pouch, a few coins spilled beside it.
 * Utility as something you can hold. Parts: pouch, string, coins, shade.
 */
export const purse = define({
  key: "purse", category: "choice", tr: "kese ve sikkeler", en: "coin purse",
  use: "utility, reward, money, value of an outcome",
  parts: ["pouch", "string", "shade", "coins"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 220);
  const body = [v(-10, -22), v(-20, -10), v(-34, 14), v(-30, 38), v(-8, 48), v(18, 46), v(34, 30), v(30, 4), v(16, -12), v(10, -22)];
  const pouch = fig(
    stroke(s, body),
    // the gathered neck and the frill above the string
    stroke(s, [v(-10, -22), v(-16, -34), v(-8, -30), v(-4, -38), v(2, -30), v(8, -38), v(12, -30), v(18, -34), v(10, -22)], { width: s.w * 0.85 }),
    stroke(s, [v(-6, -8), v(-14, 12), v(-12, 36)], { width: s.w * 0.45, alpha: 0.7 }),
    stroke(s, [v(4, -10), v(8, 14), v(6, 40)], { width: s.w * 0.45, alpha: 0.7 }),
  );
  const string = fig(
    ellipse(s, v(0, -22), 12, 3, { width: s.w * 0.7 }),
    stroke(s, [v(10, -21), v(20, -14), v(26, -2), v(22, 6)], { width: s.w * 0.6 }),
    stroke(s, [v(12, -20), v(26, -18), v(34, -8)], { width: s.w * 0.6 }),
  );
  const shade = shadeIn(s, and(insidePoly(body), (p) => p.x + p.y * 0.4 > 8), [-34, -22, 70, 72], { tone: (p) => lit(v(-8, 10), 34)(p) + 0.1, cross: true });
  const coin = (x: number, y: number, r: number, tilt: number) => [
    ellipse(s, v(x, y), r, r * tilt, { width: s.w * 0.8 }),
    ellipse(s, v(x, y + r * 0.08), r * 0.72, r * tilt * 0.72, { width: s.w * 0.4, alpha: 0.75 }),
    // edge thickness
    stroke(s, [v(x - r, y), v(x - r, y + 2.4), ...ellipsePts(v(x, y + 2.4), r, r * tilt, Math.PI, 0, 10).reverse().slice(1, -1).reverse(), v(x + r, y + 2.4), v(x + r, y)], { width: s.w * 0.6 }),
  ];
  const coins = fig(...coin(44, 44, 9, 0.38), ...coin(58, 38, 8, 0.4), ...coin(50, 32, 8.5, 0.36), ...coin(-46, 46, 8, 0.34));
  return place(c, { pouch, string, shade, coins });
});

/**
 * A single coin, heads up, in three-quarter view, with a milled edge and a
 * small embossed star. `edge` (0..1) turns it edge-on, for an animated flip.
 * Parts: face, rim, edge, emblem.
 */
export const coin = define({
  key: "coin", category: "chance", tr: "madeni para", en: "coin",
  use: "coin flip, 50/50 chance, a bet, money",
  parts: ["face", "rim", "edge", "emblem"],
}, (c: Vec, o: ObjOpts & { tilt?: number } = {}) => {
  const s = scale(o, 160);
  const r = 46, ty = o.tilt ?? 0.55, th = 7;
  const face = fig(ellipse(s, v(0, 0), r, r * ty));
  const rim = fig(ellipse(s, v(0, 0), r * 0.84, r * ty * 0.84, { width: s.w * 0.5, alpha: 0.8 }));
  const lower = ellipsePts(v(0, th), r, r * ty, 0, Math.PI, 30);
  const edge = fig(
    seg(s, v(-r, 0), v(-r, th), { width: s.w * 0.8 }), seg(s, v(r, 0), v(r, th), { width: s.w * 0.8 }),
    stroke(s, lower, { width: s.w * 0.9 }),
    // milling: short ticks round the visible edge
    ...Array.from({ length: 26 }, (_, i) => { const a = ((i + 0.5) / 26) * Math.PI; const x = Math.cos(a) * r, y = Math.sin(a) * r * ty; return seg(s, v(x, y + 0.6), v(x, y + th - 0.6), { width: s.w * 0.35, alpha: 0.8 }); }),
  );
  const star = Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / 5; const rr = i % 2 ? 7 : 17; return v(Math.cos(a) * rr, Math.sin(a) * rr * ty); });
  const emblem = fig(closedStroke(s, star, { width: s.w * 0.7, wobble: 0.15 }), shadeIn(s, and(insidePoly(star), (p) => p.x > -1), [-17, -12, 34, 24], { tone: 0.8, spacing: 1.6 }));
  return place(c, { face, rim, edge, emblem });
});

