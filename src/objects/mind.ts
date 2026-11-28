// Objects for minds: intelligence, perception, and the question "what is a mind?".
// People, a brain, the senses, the idea, and the classic thought experiments
// (the machine behind the curtain, the Chinese room, the Turing test).
import {
  type Kit, type ObjOpts, type Stroke, type Vec, Figure, and, blot, closedStroke, define, ellipse, ellipsePts, fig,
  groundShadow, insideEllipse, insidePoly, insideRect, lit, not, palette, place, ring, scale, seg, segs, shadeIn, stroke, v,
} from "./kit.ts";

// ---------------------------------------------------------------- local helpers

type Pred = (p: Vec) => boolean;
/** Distance from a point to a polyline. */
function dist(p: Vec, line: Vec[]) {
  let d = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1], ab = v(b.x - a.x, b.y - a.y);
    const u = Math.max(0, Math.min(1, ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y) / (ab.x * ab.x + ab.y * ab.y || 1)));
    d = Math.min(d, Math.hypot(p.x - a.x - ab.x * u, p.y - a.y - ab.y * u));
  }
  return d;
}
const or = (...f: Pred[]) => (p: Vec) => f.some((g) => g(p));

/** Remove the parts of a figure's strokes that fall inside a region (design units): a cheap occlusion. */
function hide(s: Kit, f: Figure, inside: Pred): Figure {
  const out: Stroke[] = [];
  for (const st of f.strokes) {
    let run: Stroke["pts"] = [];
    const flush = () => { if (run.length > 2) out.push({ ...st, pts: run }); run = []; };
    for (const q of st.pts) {
      if (inside(v(q.x / s.k, q.y / s.k))) flush(); else run.push(q);
    }
    flush();
  }
  return new Figure(out);
}

/** Map a list of design points through an affine placement (offset + uniform scale). */
const tf = (dx: number, dy: number, f: number) => (p: Vec) => v(dx + p.x * f, dy + p.y * f);

/** Outline of a spur gear (design units). */
function gearPts(c: Vec, r: number, teeth: number, phase = 0, depth = 0.18): Vec[] {
  const pts: Vec[] = [];
  const ro = r, ri = r * (1 - depth);
  for (let i = 0; i < teeth; i++) {
    const a = phase + (i / teeth) * Math.PI * 2, da = (Math.PI * 2) / teeth;
    for (const [f, rr] of [[0, ri], [0.18, ri], [0.3, ro], [0.62, ro], [0.74, ri]] as [number, number][]) {
      pts.push(v(c.x + Math.cos(a + da * f) * rr, c.y + Math.sin(a + da * f) * rr));
    }
  }
  return pts;
}

/** A gear drawn in ink: toothed rim, hub, spokes, shading on the lower right. */
function gear(s: Kit, c: Vec, r: number, teeth: number, o: { phase?: number; spokes?: number; width?: number; shade?: boolean } = {}) {
  const pts = gearPts(c, r, teeth, o.phase ?? 0);
  const w = o.width ?? 1;
  const parts: (Stroke | Stroke[] | Figure)[] = [
    // one pen stroke round the teeth; doubled points keep the corners crisp
    stroke(s, [...pts, pts[0], pts[1]].flatMap((p) => [p, p]), { width: s.w * 0.8 * w, wobble: 0.15 }),
    ring(s, c, r * 0.62, { width: s.w * 0.6 * w }),
    ring(s, c, r * 0.2, { width: s.w * 0.7 * w }),
    ...blot(s, c, r * 0.07),
  ];
  const n = o.spokes ?? 0;
  for (let i = 0; i < n; i++) {
    const a = (o.phase ?? 0) + (i / n) * Math.PI * 2;
    const d = v(Math.cos(a), Math.sin(a)), q = v(-d.y, d.x);
    for (const sgn of [-1, 1]) parts.push(seg(s, v(c.x + d.x * r * 0.2 + q.x * sgn * r * 0.07, c.y + d.y * r * 0.2 + q.y * sgn * r * 0.07), v(c.x + d.x * r * 0.62 + q.x * sgn * r * 0.1, c.y + d.y * r * 0.62 + q.y * sgn * r * 0.1), { width: s.w * 0.45 * w }));
  }
  if (o.shade ?? true) {
    const inRim = and(insidePoly(pts), not(insideEllipse(c, r * 0.62, r * 0.62)));
    parts.push(shadeIn(s, and(inRim, (p) => p.x - c.x + p.y - c.y > -r * 0.2), [c.x - r, c.y - r, 2 * r, 2 * r], { tone: lit(c, r, 1.1), spacing: Math.max(1, r * 0.09) }));
  }
  return fig(...parts);
}

// ---------------------------------------------------------------- people

type Pose = "stand" | "think" | "point";

/**
 * A standing person in a plain belted tunic, hose and shoes: a quiet,
 * dignified ink figure, frontal, about eight heads tall, for "a human", "an
 * agent", "the judge", "the user". `pose`: "stand" (arms at the sides),
 * "think" (hand to chin, other arm across the waist), "point" (left arm out,
 * pointing right). Parts: head, hair, body, legs, arms, hands, shade, ground.
 * `handAt` is the tip of the pointing finger in scene coordinates (point pose).
 */
export const humanFigure = define({
  key: "human-figure", category: "mind", tr: "insan figürü", en: "human figure",
  use: "a person, the human in the loop, a judge, a user, the natural intelligence",
  parts: ["ground", "legs", "body", "head", "hair", "arms", "hands", "shade"],
}, (c: Vec, o: ObjOpts & { pose?: Pose } = {}) => {
  const s = scale(o, 280);
  const pose = o.pose ?? "stand";
  // ---- arms per pose: outlines (design units), a region for occlusion, hands
  type ArmSet = { lines: Vec[][]; region: Pred; hands: Vec[][]; handLines: Vec[][]; shadeR: Pred };
  const standArm = (sg: number): ArmSet => {
    const m = (p: Vec) => v(p.x * sg, p.y);
    const outer = [v(-10.4, -31.6), v(-12.8, -29), v(-14.2, -22), v(-15, -12), v(-15.6, 0), v(-15.6, 4.5)].map(m);
    const inner = [v(-9.4, -24.5), v(-10.6, -16), v(-11.6, -8), v(-12.2, 0), v(-12.2, 4.5)].map(m);
    const hand = [v(-15.6, 4.4), v(-15.9, 7.6), v(-15.2, 10.8), v(-14, 11.8), v(-12.9, 10.8), v(-12.4, 7.6), v(-12.2, 4.6)].map(m);
    const poly = [...outer, ...inner.slice().reverse()];
    return {
      lines: [outer, inner, [v(-15.8, 3.6), v(-14, 4.4), v(-12, 3.8)].map(m)],
      region: or(insidePoly(poly), insidePoly(hand)),
      hands: [hand],
      handLines: [[v(-12.4, 6), v(-11.7, 8), v(-12.5, 9.4)].map(m), [v(-14.6, 8.6), v(-14.3, 11.2)].map(m)],
      shadeR: sg > 0 ? insidePoly(poly) : and(insidePoly(poly), (p) => p.x > -13.6 + (p.y + 30) * -0.06),
    };
  };
  let arms: ArmSet[];
  if (pose === "point") {
    const outer = [v(10.4, -31.6), v(16, -31.2), v(24, -30.4), v(33, -29.8)];
    const inner = [v(9.4, -24.5), v(14, -25.8), v(24, -26.4), v(33, -26.6)];
    const hand = [v(33, -30.2), v(36.4, -31), v(39.4, -30.2), v(44.4, -29.8), v(45, -28.9), v(44.2, -28.3), v(39.6, -28.2), v(39.8, -26.6), v(38, -25.2), v(34.6, -25.6), v(33, -26.4)];
    const poly = [...outer, ...inner.slice().reverse()];
    arms = [standArm(1), {
      lines: [outer, inner, [v(33.4, -30.2), v(33.8, -28.4), v(33.4, -26.4)]],
      region: or(insidePoly(poly), insidePoly(hand)),
      hands: [hand], handLines: [[v(35.6, -28.4), v(38.8, -28.6)], [v(38.4, -27.4), v(39.6, -27)]],
      shadeR: and(insidePoly(poly), (p) => p.y > -28.2),
    }];
  } else if (pose === "think") {
    // figure's left arm (right of the page): elbow down, forearm up, fist under the chin
    const up = [v(10.4, -31.6), v(13, -27), v(14.4, -20), v(14.6, -15)];
    const elbow = [v(14.6, -15), v(13.6, -12.6), v(11.2, -12.6), v(10, -14.6)];
    const foreR = [v(14.6, -15.5), v(12, -21), v(8.6, -27), v(6.6, -31)];
    const foreL = [v(10, -14.6), v(7.8, -20), v(4.8, -26), v(2.6, -30.4)];
    const fist = [v(2.6, -30.4), v(1.8, -32.4), v(2.2, -34.6), v(3.8, -35.6), v(5.8, -35), v(6.8, -33), v(6.2, -30.8), v(4.4, -30)];
    const polyA = [v(10.4, -31.6), v(13, -27), v(14.4, -20), v(14.6, -15), v(13.6, -12.6), v(11.2, -12.6), v(10, -14.6), v(7.8, -20), v(4.8, -26), v(2.6, -30.4), v(6.6, -31), v(8.6, -27)];
    // figure's right arm across the waist, hand cupping the other elbow
    const outer = [v(-10.4, -31.6), v(-12.8, -28), v(-14, -20), v(-14, -13), v(-12.6, -9.8), v(-9, -8.8)];
    const inner = [v(-9.4, -24.5), v(-10.4, -18), v(-10.4, -14.4), v(-8.4, -13.6)];
    const foreT = [v(-8.4, -13.6), v(0, -13.8), v(8.6, -14.4)];
    const foreB = [v(-9, -8.8), v(0, -9.4), v(9.2, -10.6)];
    const hand = [v(8.6, -14.4), v(11.6, -13.6), v(14.4, -13.4), v(15.4, -12), v(14.6, -10.6), v(12, -10), v(9.2, -10.6)];
    const polyB = [...outer, ...foreB.slice(1), ...foreT.slice().reverse(), ...inner.slice().reverse()];
    arms = [
      { lines: [outer, inner, foreT, foreB], region: or(insidePoly(polyB), insidePoly(hand)), hands: [hand], handLines: [[v(11.4, -12.4), v(14.2, -12.2)], [v(11, -11.2), v(13.6, -11)]], shadeR: and(insidePoly(polyB), (p) => p.y > -11.6 || p.x < -12) },
      { lines: [up, elbow, foreR, foreL], region: or(insidePoly(polyA), insidePoly(fist)), hands: [fist], handLines: [[v(2.6, -33.4), v(4.4, -33.8)], [v(2.8, -31.8), v(4.6, -32)]], shadeR: and(insidePoly(polyA), (p) => p.x > 9 && p.y < -16 || p.x > 11) },
    ];
  } else arms = [standArm(1), standArm(-1)];
  const armR = or(...arms.map((a) => a.region));

  // ---- head
  const headPts = [v(0, -49.4), v(3.9, -48.2), v(5.3, -44.4), v(5.1, -40.6), v(4, -37.8), v(2, -36.1), v(0, -35.6), v(-2, -36.1), v(-4, -37.8), v(-5.1, -40.6), v(-5.3, -44.4), v(-3.9, -48.2)];
  const headF = fig(
    closedStroke(s, headPts),
    stroke(s, [v(5.2, -42.8), v(6.2, -42.6), v(6.3, -40.6), v(5.2, -39.6)], { width: s.w * 0.6 }),
    stroke(s, [v(-5.2, -42.8), v(-6.2, -42.6), v(-6.3, -40.6), v(-5.2, -39.6)], { width: s.w * 0.6 }),
    // a quiet face: brows, the nose, the mouth
    stroke(s, [v(-3.3, -43.4), v(-2.2, -43.9), v(-0.9, -43.6)], { width: s.w * 0.45, alpha: 0.8 }),
    stroke(s, [v(0.9, -43.6), v(2.2, -43.9), v(3.3, -43.4)], { width: s.w * 0.45, alpha: 0.8 }),
    ...blot(s, v(-2.1, -42.4), 0.36), ...blot(s, v(2.1, -42.4), 0.36),
    stroke(s, [v(0.4, -42.8), v(0.8, -40.4), v(0.2, -39.8)], { width: s.w * 0.4, alpha: 0.75 }),
    stroke(s, [v(-1.1, -38.2), v(0, -38.3), v(1.1, -38.2)], { width: s.w * 0.4, alpha: 0.75 }),
  );
  const hairLine = [v(-5.3, -42), v(-4.6, -44.8), v(-2.4, -45.8), v(-0.6, -46.6), v(1.6, -46), v(4.2, -45.2), v(5.3, -42)];
  const hairTop = [v(-5.3, -42), v(-5.6, -46.4), v(-3.6, -49.2), v(0, -50), v(3.6, -49.2), v(5.6, -46.4), v(5.3, -42)];
  const hairR = insidePoly([...hairTop, ...hairLine.slice().reverse()]);
  const hair = fig(stroke(s, hairLine, { width: s.w * 0.4, alpha: 0.7 }),
    shadeIn(s, hairR, [-6, -51, 12, 9], { tone: (p) => 0.55 + (p.x + 6) / 24, spacing: 0.7, angle: -1.2, curl: 0.15 }));

  // ---- body: neck, tunic, belt
  const tunicL = [v(-2.4, -33.6), v(-6, -32.6), v(-10.4, -31.6)];
  const sideL = [v(-9.4, -24.5), v(-8.6, -16), v(-7.6, -8), v(-8.6, -2), v(-10.2, 6), v(-11.2, 14.4)];
  const hem = [v(-11.2, 14.4), v(-5, 15.4), v(0, 15.6), v(5, 15.4), v(11.2, 14.4)];
  const mir = (ps: Vec[]) => ps.map((p) => v(-p.x, p.y)).reverse();
  const tunicPoly = [...tunicL.slice().reverse(), ...sideL, ...hem.slice(1), ...mir(sideL), ...mir(tunicL)];
  const bodyRaw = fig(
    seg(s, v(-2.1, -36.4), v(-2.4, -33.4), { width: s.w * 0.8 }), seg(s, v(2.1, -36.4), v(2.4, -33.4), { width: s.w * 0.8 }),
    stroke(s, tunicL), stroke(s, mir(tunicL)), stroke(s, sideL), stroke(s, mir(sideL)), stroke(s, hem),
    stroke(s, [v(-2.6, -33.4), v(-1.2, -31.4), v(0, -30.8), v(1.2, -31.4), v(2.6, -33.4)], { width: s.w * 0.6 }),
    stroke(s, [v(-7.7, -7.4), v(0, -6.8), v(7.7, -7.4)], { width: s.w * 0.7 }),
    stroke(s, [v(-7.9, -5.2), v(0, -4.6), v(7.9, -5.2)], { width: s.w * 0.7 }),
    // a few folds of the cloth
    stroke(s, [v(-3, -4), v(-4.4, 4), v(-5.6, 14.6)], { width: s.w * 0.4, alpha: 0.7 }),
    stroke(s, [v(2, -4), v(2.6, 6), v(3.4, 15)], { width: s.w * 0.4, alpha: 0.7 }),
    stroke(s, [v(-4, -29), v(-3.6, -20), v(-2.4, -9)], { width: s.w * 0.35, alpha: 0.55 }),
  );
  const body = hide(s, bodyRaw, armR);
  // ---- legs
  const legOut = [v(-8.6, 15), v(-8.2, 21), v(-7.4, 27), v(-7.5, 31), v(-7.6, 35), v(-6.6, 41), v(-5.8, 46.2)];
  const legIn = [v(-1.4, 15.6), v(-2, 21), v(-2.5, 27), v(-2.3, 32), v(-2.8, 36), v(-3, 41), v(-2.9, 46.2)];
  const shoe = [v(-5.9, 46.2), v(-7.4, 48.2), v(-9.6, 49.6), v(-8.4, 50.6), v(-4, 50.8), v(-2.4, 50.2), v(-2.6, 46.6)];
  const legs = fig(
    stroke(s, legOut), stroke(s, legIn), stroke(s, mir(legOut)), stroke(s, mir(legIn)),
    stroke(s, shoe), stroke(s, mir(shoe)),
    stroke(s, [v(-7.6, 25.4), v(-5.4, 26.4), v(-2.6, 25.8)], { width: s.w * 0.4, alpha: 0.6 }),
    stroke(s, [v(7.6, 25.4), v(5.4, 26.4), v(2.6, 25.8)], { width: s.w * 0.4, alpha: 0.6 }),
  );
  // ---- arms + hands
  const armsF = fig(...arms.flatMap((a) => a.lines.map((l) => stroke(s, l))));
  const hands = fig(...arms.flatMap((a) => [...a.hands.map((h) => closedStroke(s, h, { width: s.w * 0.85 })), ...a.handLines.map((l) => stroke(s, l, { width: s.w * 0.45 }))]));
  // ---- shading, lower right of each form
  const legR = (sg: number) => insidePoly([...legOut.map((p) => v(p.x * sg, p.y)), ...legIn.slice().reverse().map((p) => v(p.x * sg, p.y))]);
  const shade = fig(
    shadeIn(s, and(insidePoly(tunicPoly), not(armR), (p) => p.x > 1.5 + (p.y + 30) * 0.02), [-12, -34, 24, 50], { tone: (p) => 0.25 + (p.x / 12) * 0.7 + (p.y > 12 ? 0.2 : 0), spacing: 1.05 }),
    shadeIn(s, and(insidePoly(headPts), not(hairR), (p) => p.x > 2.4), [-6, -50, 12, 15], { tone: (p) => 0.25 + (p.x - 2) / 4, spacing: 0.9 }),
    shadeIn(s, and(insideRect(-3, -37, 6, 4), (p) => p.x > -0.5), [-3, -37, 6, 4], { tone: 0.7, spacing: 0.8 }),
    shadeIn(s, or(and(legR(-1), not(armR)), and(legR(1), (p) => p.x < -4.8 + (p.y - 15) * 0.03)), [-9, 15, 18, 32], { tone: (p) => 0.35 + Math.abs(p.x) / 14, spacing: 1 }),
    shadeIn(s, or(insideRect(0, 15.5, 9.5, 3.5)), [0, 15.5, 9.5, 3.5], { tone: 0.9, spacing: 0.8, cross: true }),
    ...arms.map((a) => shadeIn(s, a.shadeR, [-18, -34, 64, 40], { tone: 0.6, spacing: 1 })),
  );
  const ground = groundShadow(s, v(2, 50.6), 16, 2.2, { tone: 0.5, spacing: 0.9 });
  const g = place(c, { ground, legs, body, head: headF, hair, arms: armsF, hands, shade });
  return Object.assign(g, { handAt: v(c.x + 45 * s.k, c.y - 29 * s.k) });
});

/**
 * The seated thinker: a figure on a stone block in profile, elbow on knee,
 * chin on fist, after Rodin, drawn as a study. Parts: block, body, limbs,
 * head, shade, ground.
 */
export const seatedThinker = define({
  key: "seated-thinker", category: "mind", tr: "düşünen adam", en: "seated thinker",
  use: "thinking, deliberation, reasoning before acting, 'what is it to think?'",
  parts: ["ground", "block", "body", "limbs", "head", "shade"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 260);
  // stone block, three-quarter view (top face, front, right side)
  const bTop = [v(-40, 12), v(-33, 7), v(6, 7), v(-1, 12)];
  const block = fig(
    ...segs(s, [v(-40, 12), v(-33, 7), v(6, 7)]),
    ...segs(s, [v(-40, 12), v(-1, 12), v(6, 7)]),
    ...segs(s, [v(-40, 12), v(-40, 50), v(-1, 50), v(-1, 12)]),
    ...segs(s, [v(6, 7), v(6, 45), v(-1, 50)]),
    stroke(s, [v(-30, 20), v(-26, 24), v(-27, 30)], { width: s.w * 0.4, alpha: 0.6 }),
    stroke(s, [v(-14, 38), v(-10, 41), v(-6, 40)], { width: s.w * 0.4, alpha: 0.6 }),
  );
  // the figure, in profile facing right
  const head = [v(2.4, -35.4), v(0.6, -40.4), v(2, -45.6), v(6.6, -48.8), v(12.4, -48.6), v(16.4, -45.4), v(17.8, -41.6), v(17.6, -39.4), v(19.6, -37), v(18.4, -36.2), v(18.6, -34.4), v(17.6, -33.6), v(17.4, -32.2), v(15.4, -31.2)];
  const back = [v(-24, 8.4), v(-23.6, 0), v(-22, -8), v(-18, -18), v(-11, -27), v(-4, -32.4), v(2.4, -35.4)];
  const belly = [v(9.4, -29.6), v(8.8, -22), v(6.4, -12), v(2.6, -4), v(-2, 1.4)];
  const thighTop = [v(-2, 1.4), v(6, -1), v(14, -2.2), v(18.4, -1.4), v(20.2, 1.6), v(19.6, 5)];
  const thighBot = [v(-24, 8.4), v(-12, 8.6), v(2, 8.4), v(12, 8.2)];
  const shin = [v(19.6, 5), v(19.2, 16), v(18, 30), v(17.4, 42), v(17.8, 45)];
  const calf = [v(12, 8.2), v(10.4, 16), v(11.2, 28), v(12.6, 40), v(12.4, 45.4)];
  const foot = [v(17.8, 45), v(23, 47), v(28, 48.6), v(28.4, 50.2), v(20, 50.6), v(12.2, 50.4), v(11.4, 48), v(12.4, 45.4)];
  // far leg peeks out behind: a second shin and foot set back
  const farShin = [v(13.2, 8.6), v(8, 20), v(5.4, 34), v(5.2, 44.6)];
  const farFoot = [v(5.2, 44.6), v(8.6, 47.2), v(11.4, 48)];
  // arm: shoulder to elbow on the knee, forearm up to the fist under the chin
  const upTop = [v(0, -31.4), v(6, -27), v(12.4, -16), v(16.4, -6)];
  const upBot = [v(-6, -25), v(-1, -17), v(5, -8), v(10.4, -3)];
  const elbow = [v(10.4, -3), v(12.4, -1), v(15.6, -1.4), v(17.4, -4)];
  const foreF = [v(17.4, -4), v(18.6, -12), v(19.2, -20), v(18.8, -27)];
  const foreB = [v(13.6, -5.4), v(13.6, -14), v(13.4, -22), v(13.2, -27)];
  const fist = [v(12.6, -26.6), v(12, -29.6), v(13.4, -32.4), v(17, -33), v(20, -31.4), v(20.6, -28.4), v(19, -26.2), v(15.6, -25.6)];
  const armPoly = [...upTop, ...elbow.slice(1), ...foreF.slice(1), ...fist.slice().reverse(), ...foreB.slice().reverse(), ...upBot.slice().reverse()];
  const armR = or(insidePoly([...upTop, v(16.4, -6), v(17.4, -4), v(15.6, -1.4), v(12.4, -1), v(10.4, -3), ...upBot.slice().reverse()]), insidePoly([...foreF, ...foreB.slice().reverse()]), insidePoly(fist));
  const headR = insidePoly(head);
  const bodyF = hide(s, fig(stroke(s, back), stroke(s, belly), stroke(s, thighTop), stroke(s, thighBot),
    stroke(s, [v(-6, -20), v(-1, -15)], { width: s.w * 0.4, alpha: 0.6 }),
    stroke(s, [v(-16, -2), v(-12, 4)], { width: s.w * 0.4, alpha: 0.5 }),
  ), armR);
  const limbs = fig(
    hide(s, fig(stroke(s, farShin, { width: s.w * 0.8 }), stroke(s, farFoot, { width: s.w * 0.8 })), insidePoly([...shin, ...calf.slice().reverse()])),
    stroke(s, shin), stroke(s, calf), stroke(s, foot),
    stroke(s, [v(18.4, -1.4), v(17.4, 2), v(18.6, 4.6)], { width: s.w * 0.45, alpha: 0.7 }),
    hide(s, fig(stroke(s, upTop), stroke(s, upBot)), insidePoly([...foreF, ...foreB.slice().reverse()])),
    stroke(s, elbow), stroke(s, foreF), hide(s, fig(stroke(s, foreB)), insidePoly([...upTop, ...upBot.slice().reverse()])),
    closedStroke(s, fist, { width: s.w * 0.9 }),
    stroke(s, [v(13.4, -30), v(16.6, -30.6)], { width: s.w * 0.4 }), stroke(s, [v(13.8, -28), v(17, -28.4)], { width: s.w * 0.4 }),
  );
  const headF = fig(
    hide(s, fig(stroke(s, head)), insidePoly(fist)),
    stroke(s, [v(15.4, -31.2), v(10, -32.4), v(6, -33)], { width: s.w * 0.5, alpha: 0.6 }),
    stroke(s, [v(8.8, -41.6), v(9.8, -42), v(10.4, -40.4), v(9.6, -38.6), v(8.8, -39)], { width: s.w * 0.55 }),
    stroke(s, [v(15, -40.8), v(16.6, -40.4)], { width: s.w * 0.5 }),
    stroke(s, [v(2, -45.6), v(5, -48), v(10, -49.6), v(15, -47.6)], { width: s.w * 0.5 }),
  );
  const bodyPoly = [...back, v(9, -31), ...belly, ...thighTop, v(19.6, 5), v(12, 8.2), ...thighBot.slice().reverse()];
  const shade = fig(
    shadeIn(s, and(insidePoly(bodyPoly), not(armR), (p) => p.x > -14 + p.y * 0.3 || p.y > 3), [-25, -36, 46, 46], { tone: (p) => 0.25 + (p.y + 30) / 60 + (p.x > 4 ? 0.2 : 0), spacing: 1.1 }),
    shadeIn(s, and(insidePoly([...shin, ...calf.slice().reverse()]), (p) => p.x < 15), [10, 5, 10, 41], { tone: 0.55, spacing: 1 }),
    shadeIn(s, insidePoly([...foreF, ...foreB.slice().reverse()]), [13, -28, 7, 25], { tone: (p) => (p.x - 13) / 7 + 0.1, spacing: 1 }),
    shadeIn(s, and(insidePoly(armPoly), (p) => p.y > -12 + (p.x - 8) * 0.3), [-6, -32, 26, 32], { tone: 0.5, spacing: 1 }),
    shadeIn(s, and(headR, (p) => p.x < 9 && p.y > -44), [0, -49, 20, 18], { tone: (p) => 0.3 + (9 - p.x) / 12, spacing: 0.9 }),
    shadeIn(s, insidePoly([v(6, 7), v(6, 45), v(-1, 50), v(-1, 12)]), [-1, 7, 7, 43], { tone: 0.9, spacing: 1.2, angle: -1.3, cross: true }),
    shadeIn(s, insidePoly([v(-40, 12), v(-1, 12), v(-1, 50), v(-40, 50)]), [-40, 12, 39, 38], { tone: (p) => -0.05 + (p.x + 40) / 80 + (p.y - 12) / 100, spacing: 1.8, angle: 0.05 }),
  );
  const ground = groundShadow(s, v(-4, 51), 40, 2.6, { tone: 0.55, spacing: 1 });
  return place(c, { ground, block, body: bodyF, limbs, head: headF, shade });
});

// ---------------------------------------------------------------- the brain

/**
 * Gyri as the zero contours of a sum of random plane waves (marching squares):
 * meandering, evenly spaced, never crossing lines, like the folds of a cortex.
 * `wave` is the fold wavelength in design units.
 */
function gyri(s: Kit, inside: Pred, bbox: [number, number, number, number], wave: number, o: { width?: number; alpha?: number; step?: number; minLen?: number; shadow?: number } = {}): Stroke[] {
  const [x0, y0, w, h] = bbox;
  const waves = Array.from({ length: 7 }, () => {
    const a = s.R.range(0, Math.PI * 2), k = (Math.PI * 2) / (wave * s.R.range(0.8, 1.3));
    return { kx: Math.cos(a) * k, ky: Math.sin(a) * k, ph: s.R.range(0, Math.PI * 2) };
  });
  const f = (x: number, y: number) => waves.reduce((t, q) => t + Math.sin(q.kx * x + q.ky * y + q.ph), 0);
  const st = o.step ?? wave / 7;
  const nx = Math.ceil(w / st), ny = Math.ceil(h / st);
  const val: number[][] = [];
  for (let i = 0; i <= nx; i++) { val.push([]); for (let j = 0; j <= ny; j++) val[i].push(f(x0 + i * st, y0 + j * st)); }
  const key = (p: Vec) => `${Math.round(p.x * 1000)},${Math.round(p.y * 1000)}`;
  const segsL: [Vec, Vec][] = [];
  const edge = (i0: number, j0: number, i1: number, j1: number) => {
    const a = val[i0][j0], b = val[i1][j1], t = a / (a - b);
    return v(x0 + (i0 + (i1 - i0) * t) * st, y0 + (j0 + (j1 - j0) * t) * st);
  };
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const c0 = val[i][j] > 0, c1 = val[i + 1][j] > 0, c2 = val[i + 1][j + 1] > 0, c3 = val[i][j + 1] > 0;
    const pts: Vec[] = [];
    if (c0 !== c1) pts.push(edge(i, j, i + 1, j));
    if (c1 !== c2) pts.push(edge(i + 1, j, i + 1, j + 1));
    if (c2 !== c3) pts.push(edge(i + 1, j + 1, i, j + 1));
    if (c3 !== c0) pts.push(edge(i, j + 1, i, j));
    if (pts.length === 2) segsL.push([pts[0], pts[1]]);
    else if (pts.length === 4) { segsL.push([pts[0], pts[1]]); segsL.push([pts[2], pts[3]]); }
  }
  // chain segments into polylines, then cut them where they leave the region
  const adj = new Map<string, number[]>();
  segsL.forEach(([a, b], idx) => { for (const p of [a, b]) { const k = key(p); adj.set(k, [...(adj.get(k) ?? []), idx]); } });
  const used = new Set<number>();
  const lines: Vec[][] = [];
  for (let i = 0; i < segsL.length; i++) {
    if (used.has(i)) continue;
    used.add(i);
    const line = [segsL[i][0], segsL[i][1]];
    for (const dir of [1, -1]) {
      for (;;) {
        const end = dir === 1 ? line[line.length - 1] : line[0];
        const next = (adj.get(key(end)) ?? []).find((n) => !used.has(n));
        if (next === undefined) break;
        used.add(next);
        const [a, b] = segsL[next];
        const q = key(a) === key(end) ? b : a;
        if (dir === 1) line.push(q); else line.unshift(q);
      }
    }
    let run: Vec[] = [];
    const flush = () => { if (run.length > 1) lines.push(run); run = []; };
    for (const p of line) { if (inside(p)) run.push(p); else flush(); }
    flush();
  }
  const out: Stroke[] = [];
  for (const l of lines) {
    let L = 0;
    for (let i = 1; i < l.length; i++) L += Math.hypot(l[i].x - l[i - 1].x, l[i].y - l[i - 1].y);
    if (L < (o.minLen ?? wave * 0.35)) continue;
    // break very long contours into pen-sized pieces
    const every = Math.max(2, Math.round(l.length / Math.ceil(L / (wave * 3))));
    for (let i = 0; i < l.length - 1; i += every) {
      const piece = l.slice(i, Math.min(l.length, i + every + 1)).filter((_, k, arr) => k % 2 === 0 || k === arr.length - 1);
      if (piece.length < 2) continue;
      out.push(stroke(s, piece, { width: s.w * (o.width ?? 0.5), alpha: o.alpha ?? 0.9, wobble: 0.2 }));
      // a second, fainter line on the shadow side gives each fold its depth
      if (o.shadow) out.push(stroke(s, piece.map((p) => v(p.x + o.shadow!, p.y + o.shadow! * 1.2)), { width: s.w * (o.width ?? 0.5) * 0.6, alpha: 0.45, wobble: 0.3 }));
    }
  }
  return out;
}

const cerebrum = [v(-58, -2), v(-56, -20), v(-44, -36), v(-22, -45), v(4, -46), v(28, -41), v(46, -28), v(56, -10), v(56, 6), v(49, 14), v(38, 17), v(24, 17), v(10, 21), v(-6, 23), v(-20, 19), v(-27, 10), v(-31, 5), v(-42, 7), v(-53, 5)];

/**
 * A human brain seen from the left side, frontal lobe to the left: the
 * cerebrum with winding gyri, the lateral and central sulci, the cerebellum's
 * fine folia and the brainstem. Parts: cortex, folds, fissures, cerebellum,
 * stem, shade. Recolor `fissures` (or pass accent) to point at the lobes.
 */
export const brain = define({
  key: "brain", category: "mind", tr: "beyin", en: "brain",
  use: "natural intelligence, the organ of the mind, neuroscience vs AI",
  parts: ["cortex", "folds", "cerebellum", "stem", "shade", "fissures"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 200);
  const dy = -6;
  const T = (ps: Vec[]) => ps.map((p) => v(p.x, p.y + dy));
  const cer = T(cerebrum);
  const cbl = T([v(22, 17), v(26, 27), v(34, 33), v(46, 33), v(54, 26), v(55, 17), v(49, 14), v(38, 17)]);
  const stemL = T([v(4, 21), v(6, 30), v(10, 40), v(12, 52)]);
  const stemR = T([v(22, 18), v(21, 28), v(20, 40), v(22, 52)]);
  const pons = T([v(5, 21), v(2.4, 26), v(3.4, 31), v(7.4, 34.4), v(9.4, 37)]);
  const sylvian = T([v(-30, 6), v(-20, 2), v(-6, -4), v(6, -10), v(14, -14), v(20, -12)]);
  const central = T([v(6, -46), v(4, -38), v(0, -30), v(-2, -20), v(-6, -12), v(-8, -6)]);
  const inCer = insidePoly(cer);
  const near = (line: Vec[], d: number) => (p: Vec) => line.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < d);
  const inner = and(inCer, (p) => { // keep folds off the rim and fissures
    for (const q of cer) if (Math.hypot(p.x - q.x, p.y - q.y) < 2.5) return false;
    return true;
  }, not(near(T([v(-30, 6), v(-25, 4), v(-20, 2), v(-13, -1), v(-6, -4), v(0, -7), v(6, -10), v(10, -12), v(14, -14), v(20, -12)]), 2.2)));
  const cortex = fig(closedStroke(s, cer, { width: s.w * 1.1 }));
  const folds = fig(
    ...gyri(s, inner, [-58, -54, 116, 80], 10.5, { width: 0.55, shadow: 0.7 }),
  );
  const fissures = fig(stroke(s, sylvian, { width: s.w * 0.9, color: o.accent }), stroke(s, central, { width: s.w * 0.8, color: o.accent }));
  const cerebellum = fig(
    stroke(s, cbl, { width: s.w * 0.9 }),
    ...Array.from({ length: 8 }, (_, i) => {
      const t = (i + 1) / 9;
      return stroke(s, T([v(24 + t * 4, 17 + t * 2), v(30 + t * 2, 18 + t * 10), v(40, 17 + t * 15), v(50 - t * 2, 15 + t * 11), v(54 - t * 1, 17 + t * 4)]), { width: s.w * 0.4, alpha: 0.8 });
    }),
  );
  const stem = fig(stroke(s, stemL), stroke(s, stemR), stroke(s, pons, { width: s.w * 0.7 }),
    stroke(s, T([v(9, 44), v(15, 45), v(21, 44)]), { width: s.w * 0.4, alpha: 0.6 }));
  const cblR = insidePoly(cbl);
  const shade = fig(
    shadeIn(s, and(inCer, not(cblR)), [-58, -52, 116, 76], { tone: (p) => (lit(v(-14, -22), 60)(p) - 0.42) * 1.6, spacing: 1.1, curl: 0.12 }),
    shadeIn(s, cblR, [22, 6, 34, 22], { tone: (p) => 0.2 + (p.y - 10) / 30, spacing: 1.2 }),
    shadeIn(s, insidePoly([...stemL, ...stemR.slice().reverse()]), [4, 12, 18, 34], { tone: (p) => 0.4 + (p.x - 4) / 24, spacing: 1.1, angle: -1.4 }),
    shadeIn(s, and(inCer, near(T([v(-28, 7), v(-20, 3.6), v(-6, -2.4), v(6, -8.4), v(14, -12.4)]), 2.4), (p) => p.y > -20), [-32, -20, 50, 30], { tone: 0.9, spacing: 0.8 }),
  );
  return place(c, { cortex, folds, cerebellum, stem, shade, fissures });
});

/**
 * A human head in profile, facing right, drawn as an anatomical plate after
 * Leonardo and Vesalius: a believable cranium, brow ridge, nose, lips, chin,
 * the angle of the jaw, the ear set behind the jaw's ramus, the neck. What
 * is inside the skull shows through a cutaway (bone in section, the cavity
 * dark): `inside` "brain" (default: the brain, frontal lobe forward),
 * "gears" (a mechanism), or "empty" (no cutaway: a whole head, modelled).
 * Parts: profile, ear, shade, inner.
 */
export const headProfile = define({
  key: "head-profile", category: "mind", tr: "profilden baş", en: "head in profile",
  use: "what goes on inside a head: brain, mechanism, or nothing; thinking, perception",
  parts: ["profile", "ear", "shade", "inner"],
}, (c: Vec, o: ObjOpts & { inside?: "brain" | "gears" | "empty" } = {}) => {
  const s = scale(o, 260);
  const ins = o.inside ?? "brain";
  const cut = ins !== "empty";
  // one contour: up the back of the neck, round the skull, down the face to the throat
  const back = [v(-21.6, 40), v(-20.4, 30), v(-20.4, 20), v(-22.4, 11), v(-27.4, 4.4), v(-32.8, -3), v(-35.4, -14), v(-35, -26), v(-30.4, -37.4), v(-20.6, -45.6), v(-6.4, -49.6), v(7.4, -48.4), v(17.8, -42.4), v(23.8, -33.6), v(24.6, -31.4)];
  const face = [v(24.6, -31.4), v(26, -25.4), v(26.8, -21.6), v(26.2, -19.2), v(24.4, -17), v(25.6, -14), v(28, -10), v(30.8, -6), v(32.8, -3.8), v(32.6, -2.2), v(30.6, -1.4), v(28, -1.4),
    v(27, -0.4), v(27.4, 1), v(28.6, 2.4), v(27.4, 3.2), v(26.4, 3.6), v(27.6, 4.6), v(27.6, 6), v(26.2, 7.2), v(24.6, 8.4), v(25.2, 10), v(25.8, 12), v(25, 14), v(22.8, 15.4), v(18, 16.6), v(14.6, 18.4), v(13, 22), v(14.2, 26.6), v(13.4, 30.4), v(12.2, 36), v(12.4, 41)];
  const jaw = [v(22.4, 15.4), v(15, 14.2), v(6, 12.4), v(-1, 10), v(-3.4, 8), v(-3, 3), v(-1.6, -3)];
  const profile = fig(
    stroke(s, back, { width: s.w * 1.05 }), stroke(s, face, { width: s.w * 1.05 }),
    stroke(s, jaw, { width: s.w * 0.55, alpha: 0.75 }),
    // eye seen from the side: lids, a sliver of the cornea, the brow above
    stroke(s, [v(18.6, -16.4), v(20.6, -18.2), v(22.6, -18.4), v(23.6, -17.4)], { width: s.w * 0.75 }),
    stroke(s, [v(19, -15.4), v(21.4, -14.4), v(23.2, -15.2)], { width: s.w * 0.5 }),
    stroke(s, [v(20.4, -19.4), v(22.6, -19.6), v(24, -18.4)], { width: s.w * 0.35, alpha: 0.7 }),
    ...Array.from({ length: 6 }, (_, i) => stroke(s, [v(21 + i * 0.5, -18.2 - i * 0.02), v(21.8 + i * 0.6, -19.6), v(22.8 + i * 0.6, -19.9)], { width: s.w * 0.3 })),
    stroke(s, [v(19, -19.6), v(21.6, -20.8), v(24.4, -20.4)], { width: s.w * 0.4, alpha: 0.75 }),
    stroke(s, [v(23.1, -17.6), v(23.7, -16.6), v(23.2, -15.4)], { width: s.w * 0.7 }),
    shadeIn(s, insidePoly([v(22.4, -17.8), v(23.4, -17.4), v(23.8, -16.4), v(23.2, -15.4), v(22.4, -15.6)]), [22, -18, 2.2, 3], { tone: 1, spacing: 0.3, angle: 0.3 }),
    // the wing of the nose and its nostril, the fold to the mouth, the mouth's corner, the chin's crease
    stroke(s, [v(27.4, -1.8), v(25, -2.6), v(24.2, -4.8), v(25.4, -6.8), v(27.6, -6.6)], { width: s.w * 0.65 }),
    stroke(s, [v(27.6, -2), v(29.6, -2.2)], { width: s.w * 0.5 }),
    stroke(s, [v(23.4, -5.6), v(22, -2), v(22.4, 2.6)], { width: s.w * 0.35, alpha: 0.6 }),
    stroke(s, [v(26.4, 3.6), v(25, 3.4), v(24, 3.9)], { width: s.w * 0.55 }),
    // cheekbone and temple, lightly
    stroke(s, [v(10, -12.6), v(14.6, -11), v(19, -9)], { width: s.w * 0.3, alpha: 0.5 }),
    stroke(s, [v(9, -26), v(12.4, -22), v(14.2, -18)], { width: s.w * 0.3, alpha: 0.4 }),
    // the sternomastoid down the neck, the nape
    stroke(s, [v(-3, 12), v(2, 24), v(7, 34), v(8.4, 38)], { width: s.w * 0.35, alpha: 0.55 }),
    // the bust ends in a few loose strokes
    stroke(s, [v(-21.6, 40), v(-14, 42.4), v(-4, 42.6), v(6, 41.8), v(12.4, 41)], { width: s.w * 0.4, alpha: 0.5 }),
  );
  // the ear sits behind the jaw's ramus, between the brow and the base of the nose
  const e = earDrawing(s, -3.6, -11.6, 0.19, -1);
  const earR = e.region;
  const head = [...back, ...face.slice(1)];
  const inHead = insidePoly(head);
  // skull in section (only with a cutaway): the inner table of the bone and the floor of the cranium
  const inner = [v(22, -28), v(18.6, -36.4), v(10.4, -43.4), v(-2.6, -46.2), v(-15.6, -44.2), v(-25.6, -37.6), v(-30.8, -26.6), v(-31.2, -13), v(-27.6, -3)];
  const base = [v(-27.6, -3), v(-23, -7.6), v(-16, -7.4), v(-8.6, -8), v(-2, -12.6), v(6, -14.6), v(13, -19.2), v(19, -21.6), v(22, -28)];
  const cavity = [...inner, ...base.slice(1)];
  const bone = and(inHead, not(insidePoly(cavity)), (p) => dist(p, inner) < 3.8 && p.y < -3.4 && !(p.x > 21 && p.y > -27));
  const T = (p: Vec) => v(-5 - p.x * 0.45, -23.6 + p.y * 0.45);
  const brainOutline = cerebrum.map(T);
  const brainR = insidePoly(brainOutline);
  const cblR = insidePoly([v(22, 17), v(26, 27), v(34, 33), v(46, 33), v(54, 26), v(55, 17), v(49, 14), v(38, 17)].map(T));
  const stemR = insidePoly([v(4, 21), v(6, 30), v(10, 40), v(12, 50), v(22, 50), v(20, 40), v(21, 28), v(22, 18)].map(T));
  const solid = ins === "brain" ? or(brainR, cblR, stemR) : () => false;
  const g1 = v(-6, -28), g2 = v(11.2, -31.6), g3 = v(-21.4, -16.4);
  const gearsR = or(insideEllipse(g1, 12.2, 12.2), insideEllipse(g2, 8, 8), insideEllipse(g3, 6.2, 6.2));
  const filled = ins === "gears" ? gearsR : solid;
  const shade = fig(
    // the face planes: brow and forehead turning forward, the orbit hollow, under the cheekbone, the jaw and throat
    shadeIn(s, and(inHead, (p) => p.x > 17 && p.y > -32 && p.y < 16 && dist(p, face) < 4.6, not(insideEllipse(v(21.8, -16.4), 2.6, 2))), [16, -32, 17, 48], { tone: (p) => 0.25 + (p.y + 32) / 80 + (dist(p, face) < 1.8 ? 0.15 : 0), spacing: 0.95, angle: -1.05, curl: 0.15 }),
    shadeIn(s, and(inHead, insideEllipse(v(20.6, -16.2), 4.6, 3.8), not(insideEllipse(v(21.8, -16.2), 2.4, 1.6))), [15, -21, 11, 9], { tone: (p) => 0.75 - (p.y + 20) / 20, spacing: 0.75, angle: 0.2 }),
    shadeIn(s, and(inHead, insidePoly([v(10, -11.6), v(19, -8.4), v(22.6, -2), v(22.4, 5), v(17, 9.6), v(8, 8.6), v(4, 0)])), [4, -12, 19, 22], { tone: (p) => -0.25 + (p.x - 4) / 40 + (p.y + 10) / 60, spacing: 1, angle: -1.0, curl: 0.06 }),
    shadeIn(s, and(inHead, insidePoly([v(-3.4, 8), v(-1, 10), v(6, 12.4), v(15, 14.2), v(22.4, 15.4), v(18, 16.6), v(14.6, 18.4), v(13, 22), v(14.2, 26.6), v(13.4, 30.4), v(12.2, 36), v(12.4, 41), v(8, 41), v(9, 30), v(8, 20), v(2, 17), v(-4, 15)])), [-6, 8, 21, 34], { tone: (p) => 0.7 - (p.y - 12) / 50 + (p.x > 8 ? 0.2 : 0), spacing: 0.9, angle: -0.9, cross: true, curl: 0.06 }),
    shadeIn(s, and(inHead, insidePoly([v(24.6, -2.4), v(32.4, -2.2), v(30.6, -1), v(27.4, -0.6), v(26.8, 0.8), v(24.4, 0.6)])), [24, -2.6, 9, 4], { tone: 0.85, spacing: 0.55, angle: -0.4 }),
    shadeIn(s, and(inHead, insidePoly([v(22.6, 5.6), v(27, 6.2), v(26.2, 7.2), v(24.6, 8.4), v(24.8, 9.6), v(22.4, 9.6)])), [22, 5.4, 6, 4.4], { tone: 0.75, spacing: 0.6, angle: -0.6 }),
    shadeIn(s, and(inHead, insidePoly([v(19.6, -21), v(25.6, -20.6), v(24.4, -17), v(23.8, -14.6), v(21.4, -13.6), v(18, -14.6), v(17.4, -18)])), [17, -21.4, 9, 8], { tone: (p) => 0.85 - Math.abs(p.y + 16.4) / 6, spacing: 0.65, angle: 0.4 }),
    // behind the jaw, under the ear: the hollow at the angle
    shadeIn(s, and(inHead, not(earR), insidePoly([v(-1.6, -3), v(-3, 3), v(-3.4, 8), v(-1, 10), v(-8, 14), v(-12, 6), v(-10, -1)])), [-13, -4, 13, 18], { tone: 0.6, spacing: 0.85, angle: -0.6 }),
    // the back of the neck and the nape: a soft half tone
    shadeIn(s, and(inHead, (p) => p.y > 6 && p.x < -14 + (p.y - 6) * 0.1), [-30, 6, 18, 36], { tone: (p) => 0.1 + (p.y - 6) / 120, spacing: 1.25, angle: -1.2, curl: 0.06 }),
    // without a cutaway, the dome of the skull is modelled too
    ...(cut ? [] : [shadeIn(s, and(inHead, not(earR), (p) => p.y < 4 && p.x < 16 && (p.x - 4) + (p.y + 20) * 0.4 > 4 && dist(p, back) > 1), [-34, -50, 52, 56], { tone: (p) => 0.08 + ((p.x + 6) / 50) * 0.5 + (p.y + 20) / 80, spacing: 1.2, angle: -1.1, curl: 0.12 })]),
    // with a cutaway: bone in section (close, regular hatching) and the dark cavity round what it holds
    ...(cut ? [
      shadeIn(s, bone, [-35, -50, 61, 50], { tone: 1, spacing: 0.7, angle: -0.79, curl: 0 }),
      shadeIn(s, and(insidePoly(cavity), not(filled)), [-32, -47, 55, 48], { tone: 0.9, spacing: 0.6, angle: 0.8 }),
    ] : []),
  );
  let innerF: Figure;
  if (!cut) innerF = fig();
  else {
    const section = fig(stroke(s, inner, { width: s.w * 0.75 }), stroke(s, base, { width: s.w * 0.6 }));
    if (ins === "gears") {
      innerF = fig(section,
        gear(s, g1, 12, 13, { spokes: 5 }),
        gear(s, g2, 7.8, 9, { phase: 0.22, spokes: 3 }),
        gear(s, g3, 6, 8, { phase: 0.1 }),
      );
    } else {
      const inC = insidePoly(brainOutline);
      const deep = and(inC, (p) => brainOutline.every((q) => Math.hypot(p.x - q.x, p.y - q.y) > 1.3));
      const fold = (pts: Vec[], w: number) => stroke(s, pts.map(T), { width: s.w * w });
      innerF = fig(section,
        closedStroke(s, brainOutline, { width: s.w * 0.85 }),
        ...gyri(s, deep, [-32, -46, 56, 34], 4.3, { width: 0.38, shadow: 0.3 }),
        fold([v(-30, 6), v(-20, 2), v(-6, -4), v(6, -10), v(14, -14), v(20, -12)], 0.65),
        fold([v(22, 17), v(26, 27), v(34, 33), v(46, 33), v(54, 26), v(55, 17)], 0.65),
        ...[0.3, 0.55, 0.8].map((f) => fold([v(24 + f * 4, 17 + f * 2), v(30, 18 + f * 10), v(40, 17 + f * 15), v(50 - f * 2, 15 + f * 11), v(54 - f, 17 + f * 4)], 0.35)),
        fold([v(4, 21), v(1, 26), v(3, 32), v(8, 36), v(10, 40), v(12, 50)], 0.6),
        fold([v(22, 18), v(21, 28), v(20, 40), v(22, 50)], 0.6),
        shadeIn(s, and(inC, (p) => (p.x - -5) * -0.4 + (p.y + 24) > 2), [-32, -46, 56, 34], { tone: (p) => Math.min(0.5, (p.y + 30) / 30), spacing: 0.95, angle: -0.5 }),
        shadeIn(s, or(cblR, stemR), [-32, -20, 30, 22], { tone: (p) => 0.35 + (p.y + 16) / 30, spacing: 0.75, angle: 1.2 }),
      );
    }
  }
  // the ear is on the surface: it covers what lies behind it
  const innerVis = hide(s, hide(s, innerF, (p) => !insidePoly(cavity)(p) && dist(p, inner) > 0.8 && dist(p, base) > 0.8), earR);
  const shadeVis = hide(s, shade, earR);
  return place(c, { profile, ear: fig(e.lines, e.shade, e.canal), shade: shadeVis, inner: innerVis });
});

// ---------------------------------------------------------------- the senses

/**
 * A human eye, front view, after an anatomical plate: lids, lashes, a lid
 * crease and brow, the iris with radial fibres, the pupil and a highlight.
 * `look` (-1..1) moves the gaze left/right. Parts: lids, brow, iris, pupil,
 * lashes, shade.
 */
export const anatomicalEye = define({
  key: "eye", category: "mind", tr: "göz", en: "eye",
  use: "perception, observation, sensors, attention, being watched",
  parts: ["lids", "brow", "iris", "lashes", "shade", "pupil"],
}, (c: Vec, o: ObjOpts & { look?: number } = {}) => {
  const s = scale(o, 140);
  const dy = 12;
  const T = (ps: Vec[]) => ps.map((p) => v(p.x, p.y + dy));
  // the inner corner (tear duct) is on the left, the outer corner a little higher on the right.
  // Upper lid peaks in its inner third, lower lid dips in its outer third.
  const up = T([v(-52, 4), v(-47, -3), v(-38, -12), v(-24, -21), v(-8, -25.6), v(8, -25.6), v(24, -22), v(38, -15), v(49, -7.4), v(56, -2)]);
  const upEdge = T([v(-43, -6.6), v(-34, -14.4), v(-22, -21.6), v(-8, -25.6 - 1.6), v(8, -27.2), v(24, -23.6), v(37, -16.6), v(47, -9.6)]);
  const low = T([v(-50, 7), v(-38, 13), v(-22, 17.6), v(-4, 19.6), v(14, 18.6), v(32, 14), v(46, 6.4), v(56, -2)]);
  const water = T([v(-45, 6.4), v(-36, 10.6), v(-22, 14.6), v(-4, 16.6), v(14, 15.8), v(31, 11.6), v(45, 4.6), v(54, -1.4)]);
  const crease = T([v(-48, -10), v(-40, -21), v(-26, -31), v(-8, -36), v(10, -36), v(28, -31.4), v(42, -22.6), v(52, -12), v(58, -5)]);
  const caruncle = T([v(-50.4, 5), v(-47.6, 2), v(-44.6, 1.6), v(-43.2, 4), v(-44.8, 6.4), v(-48, 6.6)]);
  const open = insidePoly([...up.slice(1), ...water.slice().reverse(), ...T([v(-42.6, 3.2), v(-45, 0.2)])]);
  const look = o.look ?? 0;
  const ic = v(2 + look * 20, -3.6 + dy), ir = 21.4, pr = 7.4;
  const inIris = and(open, insideEllipse(ic, ir, ir));
  const lids = fig(
    stroke(s, up, { width: s.w * 1.25 }),
    stroke(s, upEdge, { width: s.w * 0.5, alpha: 0.8 }),
    stroke(s, water, { width: s.w * 0.6 }),
    stroke(s, low, { width: s.w * 0.85 }),
    closedStroke(s, caruncle, { width: s.w * 0.55 }),
    stroke(s, T([v(-41.6, -1), v(-40.8, 3), v(-41.6, 6.6)]), { width: s.w * 0.4, alpha: 0.7 }),
    stroke(s, crease, { width: s.w * 0.75 }),
    stroke(s, T([v(-36, -27), v(-18, -39), v(4, -42.6), v(26, -39), v(44, -28)]), { width: s.w * 0.35, alpha: 0.45 }),
    stroke(s, T([v(-40, 20), v(-22, 26.4), v(0, 29), v(22, 27), v(40, 19.6)]), { width: s.w * 0.4, alpha: 0.55 }),
    stroke(s, T([v(-30, 32), v(-8, 38), v(18, 36.6)]), { width: s.w * 0.3, alpha: 0.4 }),
  );
  // brow: hairs follow the growth pattern: upward at the head, sweeping out along the body, down at the tail
  const browHairs: Stroke[] = [];
  const browBase = (u: number) => v(-60 + u * 124, -50 + dy - Math.sin(Math.min(1, u / 0.72) * Math.PI * 0.5) * 9 + Math.max(0, u - 0.72) * 30);
  const browW = (u: number) => 9.5 * (1 - u) ** 0.7 + 2;
  for (let i = 0; i < 175; i++) {
    const u = s.R.range(0, 1) ** 0.9;
    const b = browBase(u), h = s.R.range(0, browW(u));
    const p0 = v(b.x + s.R.range(-1, 1), b.y - h);
    const ang = u < 0.14 ? -1.35 + u * 2.5 : u < 0.72 ? -0.42 + (u - 0.14) * 0.35 : 0.1 + (u - 0.72) * 1.3;
    const L = s.R.range(7, 12) * (u < 0.14 ? 0.7 : u > 0.85 ? 0.8 : 1);
    const bend = (u < 0.5 ? 0.18 : 0.25);
    const mid = v(p0.x + Math.cos(ang) * L * 0.5 + Math.cos(ang + Math.PI / 2) * bend * L * 0.3, p0.y + Math.sin(ang) * L * 0.5 + Math.sin(ang + Math.PI / 2) * bend * L * 0.3);
    const end = v(p0.x + Math.cos(ang + bend) * L, p0.y + Math.sin(ang + bend) * L);
    browHairs.push(stroke(s, [p0, mid, end], { width: s.w * s.R.range(0.35, 0.55), taper: [0.05, 0.6], alpha: s.R.range(0.7, 1) }));
  }
  const brow = fig(...browHairs);
  // iris: fibres from the pupil out, a ragged collarette, crypts, a dark limbal ring
  const hl = v(ic.x - 7.6, ic.y - 8.4);
  const hlR = insidePoly([v(hl.x - 3.2, hl.y - 2.6), v(hl.x + 3.4, hl.y - 2.8), v(hl.x + 3.2, hl.y + 2.8), v(hl.x - 3, hl.y + 2.6)]);
  const clip = or(not(open), hlR);
  const fibres: Stroke[] = [];
  for (let i = 0; i < 84; i++) {
    const a = (i / 84) * Math.PI * 2 + s.R.range(-0.03, 0.03);
    const r0 = pr + s.R.range(0.6, 2), r1 = ir - s.R.range(1.6, 6);
    const w = s.R.range(-0.06, 0.06);
    fibres.push(stroke(s, [0, 0.33, 0.66, 1].map((f) => { const r = r0 + (r1 - r0) * f, aa = a + Math.sin(f * Math.PI * 2) * w; return v(ic.x + Math.cos(aa) * r, ic.y + Math.sin(aa) * r); }), { width: s.w * 0.28, alpha: 0.75, taper: [0.1, 0.4] }));
  }
  const coll: Vec[] = [];
  for (let i = 0; i <= 48; i++) { const a = (i / 48) * Math.PI * 2, r = 11.6 + Math.sin(i * 2.3) * 0.9 + s.R.range(-0.4, 0.4); coll.push(v(ic.x + Math.cos(a) * r, ic.y + Math.sin(a) * r)); }
  const iris = fig(
    hide(s, fig(stroke(s, ellipsePts(ic, ir, ir, 0, Math.PI * 2, 100), { width: s.w * 0.9 })), not(open)),
    hide(s, fig(...fibres), clip),
    hide(s, fig(stroke(s, coll, { width: s.w * 0.45, alpha: 0.8 })), clip),
    hide(s, fig(...Array.from({ length: 7 }, (_, i) => { const a = i * 0.9 + 0.4, r = 14.5 + (i % 3); const q = v(ic.x + Math.cos(a) * r, ic.y + Math.sin(a) * r); return ellipse(s, q, 1.4, 0.7, { rotation: a + Math.PI / 2, width: s.w * 0.3, alpha: 0.7 }); })), clip),
  );
  const pupil = fig(hide(s, fig(ring(s, ic, pr, { width: s.w * 0.6 }), shadeIn(s, insideEllipse(ic, pr, pr), [ic.x - pr, ic.y - pr, 2 * pr, 2 * pr], { tone: 1, spacing: 0.32, angle: -0.8 }), shadeIn(s, insideEllipse(ic, pr, pr), [ic.x - pr, ic.y - pr, 2 * pr, 2 * pr], { tone: 1, spacing: 0.4, angle: 0.7 })), hlR), ...segs(s, [v(hl.x - 3.2, hl.y - 2.6), v(hl.x + 3.4, hl.y - 2.8), v(hl.x + 3.2, hl.y + 2.8), v(hl.x - 3, hl.y + 2.6)], { width: s.w * 0.25, alpha: 0.5 }, true));
  // lashes: grown from the lid margin in small irregular tufts, curving up and outward, tapering to a point
  const lash: Stroke[] = [];
  const along = (line: Vec[], f: number) => { const g = f * (line.length - 1), i = Math.min(line.length - 2, Math.floor(g)); const u = g - i; return v(line[i].x + (line[i + 1].x - line[i].x) * u, line[i].y + (line[i + 1].y - line[i].y) * u); };
  for (let i = 0; i < 52; i++) {
    const f = 0.06 + s.R.range(0, 1) ** 0.85 * 0.9;
    const p = along(up, f);
    const side = (f - 0.42) * 2; // -1 inner .. +1 outer
    const L = (7 + 11 * Math.sin(Math.min(1, f * 1.15) * Math.PI) ** 0.6 + (side > 0 ? side * 4 : 0)) * s.R.range(0.75, 1.15);
    // start straight out of the lid, then curl toward the outer corner and back up
    const a0 = -Math.PI / 2 + side * 0.55 + 0.12 + s.R.range(-0.1, 0.1);
    const turn = (0.35 + Math.abs(side) * 0.45) * (side < -0.3 ? -1 : 1);
    const pts: Vec[] = [p];
    let q = p;
    for (let k = 1; k <= 5; k++) { const a = a0 + turn * (k / 5) ** 1.5; q = v(q.x + Math.cos(a) * L / 5, q.y + Math.sin(a) * L / 5); pts.push(q); }
    const [p1, p2, p3, p4] = [pts[1], pts[2], pts[4], pts[5]];
    lash.push(stroke(s, [p, p1, p2, pts[3], p3, p4], { width: s.w * s.R.range(0.65, 0.9), taper: [0.02, 0.9], alpha: 1, wobble: 0.15 }));
  }
  for (let i = 0; i < 18; i++) {
    const f = 0.2 + s.R.range(0, 1) * 0.72;
    const p = along(low, f);
    const side = (f - 0.45) * 2;
    const L = (2.6 + 3.6 * f) * s.R.range(0.7, 1.2);
    lash.push(stroke(s, [p, v(p.x + side * L * 0.4, p.y + L * 0.6), v(p.x + side * L * 0.8 + 0.6, p.y + L)], { width: s.w * 0.38, taper: [0.02, 0.8], alpha: 0.8 }));
  }
  const lashes = fig(...lash);
  const inLid = insidePoly([...up, ...crease.slice().reverse()]);
  const shade = fig(
    // the upper lid casts a shadow across the top of the eyeball and iris
    shadeIn(s, and(open, not(hlR), (p) => p.y < ic.y - 9 + Math.abs(p.x - ic.x) * 0.12 || p.y < -14 + dy), [-52, -28 + dy, 108, 20], { tone: (p) => 0.95 - (p.y + 25 - dy) / 14, spacing: 0.75, angle: -0.3 }),
    // the sclera is a sphere: shade toward both corners, more on the right (away from the light)
    shadeIn(s, and(open, not(insideEllipse(ic, ir, ir))), [-52, -28 + dy, 110, 46], { tone: (p) => Math.abs(p.x - ic.x) > 24 ? (Math.abs(p.x - ic.x) - 24) / (p.x > ic.x ? 30 : 40) + (p.y - dy) / 50 : 0, spacing: 1.35, angle: 1.35, curl: 0.12, alpha: 0.5 }),
    // iris: darker at the limbus and below the lid, lighter in the lower left
    shadeIn(s, and(inIris, not(hlR), not(insideEllipse(ic, pr, pr))), [ic.x - ir, ic.y - ir, 2 * ir, 2 * ir], { tone: (p) => { const r = Math.hypot(p.x - ic.x, p.y - ic.y); return 0.3 + (r > ir - 2.6 ? 0.8 : 0) + ((p.x - ic.x) + (p.y - ic.y)) / 70 - (r < 12 ? 0.15 : 0); }, spacing: 0.75, angle: 0.9 }),
    shadeIn(s, and(inIris, not(hlR), (p) => Math.hypot(p.x - ic.x, p.y - ic.y) > ir - 2.4), [ic.x - ir, ic.y - ir, 2 * ir, 2 * ir], { tone: 1, spacing: 0.6, angle: -0.6 }),
    // the upper lid between margin and crease turns down toward us: half tone, deeper at the corners
    shadeIn(s, inLid, [-52, -37 + dy, 112, 36], { tone: (p) => 0.05 + Math.abs(p.x - 4) / 110 + (p.x > 34 ? 0.25 : 0), spacing: 1.3, angle: -1.2, curl: 0.05, alpha: 0.6 }),
    // the hollow of the orbit under the brow, deep at the inner corner toward the nose
    shadeIn(s, and(insidePoly(T([v(-64, -8), v(-52, -26), v(-34, -38), v(-10, -45), v(16, -45), v(40, -38), v(58, -24), v(64, -8), v(58, -5), v(52, -12), v(42, -22.6), v(28, -31.4), v(10, -36), v(-8, -36), v(-26, -31), v(-40, -21), v(-48, -10), v(-56, 6)])), (p) => p.x < -30 || p.x > 36 || p.y > -40 + dy), [-64, -46 + dy, 128, 52], { tone: (p) => (p.x < -30 ? 0.2 + (-30 - p.x) / 40 : p.x > 36 ? 0.2 + (p.x - 36) / 50 : 0.1), spacing: 1.35, angle: -0.6, curl: 0.15, alpha: 0.7 }),
    // under the lower lid, toward the outer side
    shadeIn(s, insidePoly(T([v(-40, 20), v(-22, 26.4), v(0, 29), v(22, 27), v(40, 19.6), v(46, 6.4), v(32, 14), v(14, 18.6), v(-4, 19.6), v(-22, 17.6)])), [-40, 6 + dy, 86, 24], { tone: (p) => 0.15 + (p.x + 20) / 110, spacing: 1.2, angle: 0.3, curl: 0.2 }),
    shadeIn(s, insidePoly(caruncle), [-51, dy, 9, 8], { tone: 0.35, spacing: 0.8, angle: -0.6, curl: 0.3 }),
  );
  return place(c, { lids, brow, iris, lashes, shade, pupil });
});

/**
 * The parts of an ear (face to the left, tragus in front), drawn through an
 * affine placement: ear-local design point p -> (dx + sx*k*p.x, dy + k*p.y).
 * Used by the ear on its own and by the head in profile (mirrored, small).
 */
function earDrawing(s: Kit, dx: number, dy: number, k: number, sx = 1, detail = 1) {
  const M = (p: Vec) => v(dx + sx * k * p.x, dy + k * p.y);
  const Mi = (p: Vec) => v((p.x - dx) / (sx * k), (p.y - dy) / k);
  const L = (ps: Vec[]) => ps.map(M);
  const W = (w: number) => s.w * w * Math.max(0.45, Math.min(1, Math.sqrt(k)));
  const st = (ps: Vec[], w = 1, o: Record<string, number> = {}) => stroke(s, L(ps), { width: W(w), ...o });
  const reg = (ps: Vec[]) => insidePoly(L(ps));
  const bb = (x: number, y: number, w: number, h: number): [number, number, number, number] => {
    const a = M(v(x, y)), b = M(v(x + w, y + h));
    return [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y)];
  };
  const tone = (f: (p: Vec) => number) => (p: Vec) => f(Mi(p));
  const sp = (x: number) => Math.max(0.55, x * k);
  // the outer rim of the helix, from its root above the tragus, over the top, down the back to the lobe
  const outer = [v(-15, -20), v(-16, -31), v(-11.6, -42), v(-1, -49), v(11, -50.4), v(22, -46), v(30, -36), v(33, -22), v(32, -8), v(28.6, 5), v(23, 16), v(19, 26), v(18, 35), v(14.6, 44), v(7, 49.4), v(-1.6, 48.6), v(-7, 43), v(-8.6, 34), v(-9.6, 26)];
  // the inner edge of the rolled rim, and the shadow line just under its curl
  const rim = [v(-10.4, -27), v(-6.6, -37), v(0.6, -43), v(11, -44.6), v(20, -40.6), v(25.6, -31), v(27.6, -19), v(26.4, -7), v(22.6, 4), v(17.6, 14), v(14, 22)];
  const curl = [v(-5.6, -33.4), v(1, -39), v(11, -40.8), v(18.6, -37), v(22.6, -29.6), v(24, -19), v(22.6, -8), v(19.2, 2.4), v(15, 11)];
  // antihelix: stem from the antitragus up to the fork, then two crura
  const antiF = [v(4.6, 21), v(9, 12), v(12.4, 2), v(14, -8), v(13.6, -15)];
  const antiB = [v(9.4, 22), v(14.6, 12), v(18, 1), v(19.4, -9), v(18.4, -19)];
  const supF = [v(13.6, -15), v(11, -23), v(5.6, -30.6), v(0, -34.4)];
  const supB = [v(18.4, -19), v(16, -28), v(10.6, -34.6), v(4, -38)];
  const infC = [v(13.6, -15), v(7, -16.6), v(0, -18.4), v(-6.4, -18)];
  const infT = [v(13.6, -19), v(7, -21), v(0, -22.6), v(-5.6, -22.6)];
  // crus of the helix dividing the concha; tragus; intertragic notch; antitragus
  const crus = [v(-15, -20), v(-11, -15), v(-5, -12.6), v(1, -11), v(5, -8)];
  const crusLow = [v(-13.6, -15.6), v(-8, -11), v(-2, -9.6)];
  const tragus = [v(-12.6, -9), v(-16.4, -6), v(-17, 1), v(-15.4, 7), v(-11.6, 9.4)];
  const tragIn = [v(-12.4, -6.4), v(-13.2, 0), v(-11.8, 6.6)];
  const notch = [v(-11.6, 9.4), v(-9.6, 13.6), v(-6, 15.6), v(-2.6, 14.4)];
  const antitr = [v(-2.6, 14.4), v(0.6, 11.6), v(4.2, 13.2), v(6, 17.6), v(4.6, 21)];
  const concha = [v(-12, -5), v(-6, -9.4), v(1, -8.6), v(7, -4), v(10.6, 3), v(9.4, 12), v(5.4, 14.6), v(1, 11.4), v(-3, 13.6), v(-7, 13.4), v(-10.6, 8.6), v(-12.6, 2)];
  const cymba = [v(-4.6, -12.4), v(1, -11.4), v(6, -9), v(12, -10.6), v(12.6, -14.6), v(7, -16.2), v(0, -17.6), v(-5.6, -17.2)];
  const fossa = [v(-4, -23), v(1, -22.8), v(7, -21), v(12.6, -19), v(10.4, -24), v(5.4, -30.4), v(-0.4, -33.4), v(-4.6, -30)];
  const scapha = [...rim, v(9.4, 22), ...antiB.slice(1), ...supB.slice(1), v(-5.6, -33.4)];
  const lines = fig(
    st(outer, 1.05), st(rim, 0.75), st(curl, 0.4, { alpha: 0.6 }),
    st(antiF, 0.9), st(antiB, 0.7), st(supF, 0.8), st(supB, 0.65), st(infC, 0.75), st(infT, 0.45, { alpha: 0.7 }),
    st(crus, 0.8), st(crusLow, 0.45, { alpha: 0.7 }), st(tragus, 0.9), st(tragIn, 0.4, { alpha: 0.7 }), st(notch, 0.75), st(antitr, 0.75),
    // where the ear joins the cheek, in front of the tragus and the lobe
    st([v(-15, -20), v(-16, -14), v(-12.6, -9)], 0.6), st([v(-9.6, 26), v(-10.4, 18), v(-11.6, 9.4)], 0.5, { alpha: 0.7 }),
    st([v(1, 30), v(6, 36), v(8, 42)], 0.35, { alpha: 0.5 }),
  );
  const canalAt = M(v(-8.4, 3));
  const canal = fig(...blot(s, canalAt, Math.max(0.5, 1.5 * k)));
  const deep = (p: Vec) => Math.exp(-((p.x + 8.4) ** 2 / 26 + (p.y - 3) ** 2 / 40));
  const shade = fig(
    // the concha: a deep bowl, darkest at the canal under the tragus and under the antihelix
    shadeIn(s, reg(concha), bb(-13, -10, 25, 26), { tone: tone((p) => 0.62 + 0.5 * deep(p) + Math.max(0, p.x - 5) / 12), spacing: sp(0.85), angle: -0.9, curl: 0.12 }),
    shadeIn(s, reg(concha), bb(-13, -10, 25, 26), { tone: tone((p) => 1.1 * deep(p) + (p.x > 6 ? 0.6 : 0) + (p.y > 9 ? 0.4 : 0)), spacing: sp(0.75), angle: 0.5, alpha: 0.75 }),
    shadeIn(s, reg(concha), bb(-13, -10, 25, 26), { tone: tone((p) => 1.4 * deep(p) - 0.2), spacing: sp(0.6), angle: 1.6, alpha: 0.7 }),
    shadeIn(s, reg(cymba), bb(-6, -18, 19, 8), { tone: tone((p) => 0.62 + (p.x + 6) / 30), spacing: sp(0.75), angle: -0.3, cross: true }),
    // the scapha: dark just under the curl of the rim, lighter as it climbs onto the antihelix
    shadeIn(s, reg(scapha), bb(-11, -46, 40, 69), { tone: tone((p) => 1.05 - dist(p, curl) / 4.5 + (p.y > 0 ? 0.1 : 0)), spacing: sp(0.8), angle: -1.1, curl: 0.1 }),
    shadeIn(s, reg(scapha), bb(-11, -46, 40, 69), { tone: tone((p) => 0.8 - dist(p, curl) / 2.5), spacing: sp(0.8), angle: 0.2, alpha: 0.7 }),
    shadeIn(s, reg(fossa), bb(-5, -35, 19, 17), { tone: tone((p) => 0.75 - dist(p, supF) / 12 + (p.y + 30) / 40), spacing: sp(0.85), angle: -0.5 }),
    // the outer face of the rolled rim, toward the back and below
    shadeIn(s, and(reg([...outer.slice(6, 14), ...rim.slice(6).reverse()]), (p) => { const q = Mi(p); return q.y > 4; }), bb(14, -22, 20, 66), { tone: tone((p) => (p.y - 4) / 30), spacing: sp(0.95), angle: -1.2 }),
    // the lobe, a soft rounded form: tone on its lower right
    shadeIn(s, reg([v(14, 22), v(19, 26), v(18, 35), v(14.6, 44), v(7, 49.4), v(-1.6, 48.6), v(-7, 43), v(-8.6, 34), v(-9.6, 26), v(-2.6, 14.4), v(4.6, 21)]), bb(-10, 14, 29, 36), { tone: tone((p) => (p.x + p.y - 32) / 26), spacing: sp(1.05), curl: 0.12 }),
    shadeIn(s, reg([...tragus, ...tragIn.slice().reverse()]), bb(-17, -9, 6, 19), { tone: tone((p) => 0.3 + (p.y + 9) / 30), spacing: sp(0.85), angle: -1.4 }),
  );
  if (detail < 1) return { lines, canal, shade, region: reg(outer.concat([v(-15, -20)])) };
  return { lines, canal, shade, region: reg(outer.concat([v(-15, -20)])) };
}

/**
 * A human ear, after Leonardo's studies: the rolled rim of the helix with its
 * thickness, the antihelix forking into two crura round the triangular fossa,
 * the deep bowl of the concha with the canal, tragus, antitragus and the lobe.
 * Parts: helix (all contours), shade, canal.
 */
export const ear = define({
  key: "ear", category: "mind", tr: "kulak", en: "ear",
  use: "hearing, listening, audio input, perception",
  parts: ["helix", "shade", "canal"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 200);
  const e = earDrawing(s, 0, 0, 1);
  return place(c, { helix: e.lines, shade: e.shade, canal: e.canal });
});

/**
 * An open right hand, palm toward us, fingers a little spread, as in a
 * Leonardo study: finger creases, palm lines, hatching on the shadowed edges.
 * Parts: outline, creases, shade.
 */
export const openHand = define({
  key: "open-hand", category: "mind", tr: "açık el", en: "open hand",
  use: "the human, acting on the world, actuators, embodiment, a greeting or a stop",
  parts: ["outline", "creases", "shade"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 240);
  type F = { b: Vec; t: Vec; w: number };
  const fingers: F[] = [
    { b: v(-15, -6), t: v(-22, -40), w: 9.4 },
    { b: v(-4, -9), t: v(-4.6, -50), w: 9.8 },
    { b: v(7, -7), t: v(12, -45), w: 9.4 },
    { b: v(16.6, -1), t: v(27, -29), w: 7.8 },
  ];
  const side = (f: F, sg: number, u: number) => {
    const d = v(f.t.x - f.b.x, f.t.y - f.b.y), L = Math.hypot(d.x, d.y), n = v(-d.y / L, d.x / L);
    const ww = f.w / 2 * (1 - 0.12 * u);
    return v(f.b.x + d.x * u + n.x * ww * sg, f.b.y + d.y * u + n.y * ww * sg);
  };
  const fingerPts = (f: F) => {
    const d = v(f.t.x - f.b.x, f.t.y - f.b.y), L = Math.hypot(d.x, d.y), a = Math.atan2(d.y, d.x);
    const tipC = v(f.t.x - (d.x / L) * f.w * 0.44, f.t.y - (d.y / L) * f.w * 0.44);
    const left = [0, 0.3, 0.6, 0.85].map((u) => side(f, 1, u));
    const right = [0.85, 0.6, 0.3, 0].map((u) => side(f, -1, u));
    const tip = Array.from({ length: 7 }, (_, i) => { const t = a + Math.PI / 2 - (i / 6) * Math.PI; return v(tipC.x + Math.cos(t) * f.w * 0.44, tipC.y + Math.sin(t) * f.w * 0.44); });
    return [...left, ...tip, ...right];
  };
  const fp = fingers.map(fingerPts);
  // thumb: from the heel of the palm, out and up to the left
  const thumbOut = [v(-21, 30), v(-28, 20), v(-36, 8), v(-43, -4), v(-46, -10), v(-44, -14), v(-39, -12), v(-33, -4), v(-26, 2), v(-21, 2)];
  const palmR = [v(20.4, 2), v(21, 14), v(19, 30), v(15, 40), v(14, 50)];
  const wristL = [v(-21, 30), v(-17, 40), v(-15, 50)];
  const outlineF = fig(
    ...fp.map((p) => stroke(s, p)),
    stroke(s, thumbOut), stroke(s, palmR), stroke(s, wristL),
    // webs between fingers
    stroke(s, [fp[0][fp[0].length - 1], v(-9.6, -6.6), fp[1][0]], { width: s.w * 0.7 }),
    stroke(s, [fp[1][fp[1].length - 1], v(2, -7.6), fp[2][0]], { width: s.w * 0.7 }),
    stroke(s, [fp[2][fp[2].length - 1], v(12.4, -3.8), fp[3][0]], { width: s.w * 0.7 }),
    stroke(s, [fp[3][fp[3].length - 1], v(20.6, -1), v(20.4, 2)], { width: s.w * 0.8 }),
    stroke(s, [fp[0][0], v(-20, -2), v(-21, 2)], { width: s.w * 0.8 }),
  );
  const crease = (f: F, u: number, len = 0.8) => stroke(s, [side(f, len, u), v((side(f, 1, u).x + side(f, -1, u).x) / 2, (side(f, 1, u).y + side(f, -1, u).y) / 2 + 0.8), side(f, -len, u)], { width: s.w * 0.4, alpha: 0.8 });
  const creases = fig(
    ...fingers.flatMap((f) => [crease(f, 0.36), crease(f, 0.4, 0.6), crease(f, 0.66, 0.7)]),
    stroke(s, [v(-33, -4), v(-30, -7)], { width: s.w * 0.4, alpha: 0.8 }),
    stroke(s, [v(-42.8, -12.6), v(-40.6, -10.8), v(-40, -8)], { width: s.w * 0.4, alpha: 0.7 }),
    // heart line, head line, life line, and the thenar fold
    stroke(s, [v(19.6, 6), v(10, 4.4), v(0, 4.6), v(-8, 1.6)], { width: s.w * 0.55 }),
    stroke(s, [v(-19.4, 4), v(-10, 9.6), v(2, 13), v(14, 17)], { width: s.w * 0.55 }),
    stroke(s, [v(-18.8, 5), v(-14, 14), v(-12, 26), v(-12, 36)], { width: s.w * 0.55 }),
    stroke(s, [v(-6, 30), v(-2, 22), v(4, 18)], { width: s.w * 0.35, alpha: 0.6 }),
    stroke(s, [v(-15, 46), v(-2, 48), v(13, 46)], { width: s.w * 0.35, alpha: 0.55 }),
  );
  const inHand = or(insidePoly([...fp[3], ...palmR, v(-15, 50), v(-17, 40), v(-21, 30), v(-21, 2), v(-20, -2), ...fp[0]]), ...fp.map((p) => insidePoly(p)), insidePoly(thumbOut));
  const shade = fig(
    ...fingers.map((f, i) => shadeIn(s, and(insidePoly(fp[i]), (p) => { const d = v(f.t.x - f.b.x, f.t.y - f.b.y), L = Math.hypot(d.x, d.y); return ((p.x - f.b.x) * -d.y + (p.y - f.b.y) * d.x) / L < -f.w * 0.12; }), [Math.min(f.b.x, f.t.x) - 6, f.t.y - 2, Math.abs(f.t.x - f.b.x) + 12, f.b.y - f.t.y + 4], { tone: 0.55, spacing: 1, angle: Math.atan2(f.t.y - f.b.y, f.t.x - f.b.x) + 0.25 })),
    shadeIn(s, and(inHand, (p) => p.y > 0 && (p.x > 10 - (p.y - 10) * 0.2 || p.y > 38)), [-21, 0, 43, 51], { tone: (p) => 0.3 + (p.x - 4) / 30 + (p.y - 30) / 60, spacing: 1.1 }),
    shadeIn(s, and(insidePoly(thumbOut), (p) => p.y > -4 + (p.x + 40) * -0.6 + 6), [-46, -14, 26, 46], { tone: 0.5, spacing: 1 }),
    shadeIn(s, and(inHand, insideEllipse(v(-14, 18), 7, 14), (p) => p.x > -16), [-21, 4, 14, 28], { tone: 0.3, spacing: 1.3 }),
  );
  return place(c, { outline: outlineF, creases, shade });
});

// ---------------------------------------------------------------- ideas

/**
 * A lightbulb, the idea: blown-glass bulb, glass stem, support wires and a
 * coiled filament, screw base with threads, contact. `on` (default true)
 * adds rays around it. Parts: glass, filament, screw, shade, rays (the accent).
 */
export const lightbulb = define({
  key: "lightbulb", category: "mind", tr: "ampul", en: "lightbulb",
  use: "an idea, insight, a eureka moment, creativity",
  parts: ["glass", "filament", "screw", "shade", "rays"],
}, (c: Vec, o: ObjOpts & { on?: boolean } = {}) => {
  const s = scale(o, 220);
  const bc = v(0, -16), br = 27;
  const bulb = [v(-11, 20), v(-12, 13), v(-17, 5), ...ellipsePts(bc, br, br, Math.PI * 0.78, Math.PI * 2.22, 40), v(17, 5), v(12, 13), v(11, 20)];
  const glass = fig(stroke(s, bulb, { width: s.w * 1.05 }),
    stroke(s, ellipsePts(bc, br - 6, br - 6, Math.PI * 1.08, Math.PI * 1.42, 12), { width: s.w * 0.6, alpha: 0.7 }),
    stroke(s, ellipsePts(bc, br - 6, br - 6, Math.PI * 1.48, Math.PI * 1.54, 4), { width: s.w * 0.6, alpha: 0.7 }),
  );
  const coil: Vec[] = [];
  for (let i = 0; i <= 120; i++) {
    const t = i / 120, x = -9 + t * 18, sag = -15 + Math.sin(t * Math.PI) * -3;
    coil.push(v(x + Math.cos(t * Math.PI * 16) * 0.9, sag + Math.sin(t * Math.PI * 16) * 1.6));
  }
  const filament = fig(
    stroke(s, [v(-4, 20), v(-3.2, 8), v(-2.4, 2)], { width: s.w * 0.6 }), stroke(s, [v(4, 20), v(3.2, 8), v(2.4, 2)], { width: s.w * 0.6 }),
    stroke(s, [v(-4.6, 4), v(-2, 1), v(2, 1), v(4.6, 4)], { width: s.w * 0.5 }),
    stroke(s, [v(-2.6, 2), v(-6, -6), v(-9, -15)], { width: s.w * 0.45 }), stroke(s, [v(2.6, 2), v(6, -6), v(9, -15)], { width: s.w * 0.45 }),
    seg(s, v(0, 1), v(0, -8), { width: s.w * 0.4 }),
    stroke(s, coil, { width: s.w * 0.55, wobble: 0.1, color: o.on === false ? undefined : undefined }),
  );
  const threads: Stroke[] = [];
  for (let i = 0; i < 4; i++) {
    const y = 23 + i * 5;
    threads.push(stroke(s, [v(-12, y), v(-6, y + 2.6), v(6, y + 1.8), v(12.4, y - 0.8)], { width: s.w * 0.75 }));
    threads.push(stroke(s, [v(-12.4, y + 2.4), v(-13, y + 1.2), v(-12, y)], { width: s.w * 0.6 }));
  }
  const base = fig(
    ellipse(s, v(0, 21), 11.6, 2.4, { width: s.w * 0.8 }),
    seg(s, v(-11.6, 21), v(-11.6, 44)), seg(s, v(11.6, 21), v(11.6, 44)),
    ...threads,
    stroke(s, [v(-11.6, 44), v(-6, 46.4), v(6, 46.4), v(11.6, 44)]),
    stroke(s, [v(-6, 46.4), v(-4.6, 49.4), v(0, 50.4), v(4.6, 49.4), v(6, 46.4)]),
  );
  const shade = fig(
    shadeIn(s, and(insideRect(-11.6, 21, 23.2, 23.6), (p) => p.x > -2), [-12, 21, 24, 24], { tone: (p) => 0.35 + (p.x + 2) / 16, spacing: 0.95, cross: true }),
    shadeIn(s, insidePoly([v(-11.6, 44), v(-6, 46.4), v(6, 46.4), v(11.6, 44), v(11.6, 45.6), v(6, 47), v(-6, 47)]), [-12, 44, 24, 4], { tone: 1, spacing: 0.7 }),
    shadeIn(s, insidePoly([v(-6, 46.4), v(-4.6, 49.4), v(0, 50.4), v(4.6, 49.4), v(6, 46.4)]), [-6, 46, 12, 5], { tone: (p) => 0.3 + p.x / 8, spacing: 0.8 }),
    shadeIn(s, and(insidePoly(bulb), (p) => Math.hypot(p.x - bc.x, p.y - bc.y) > br - 5 && (p.x - bc.x) + (p.y - bc.y) > 8), [-27, -43, 54, 64], { tone: (p) => 0.2 + ((p.x - bc.x) + (p.y - bc.y)) / 70, spacing: 1.2, angle: -0.6 }),
  );
  const rays: Stroke[] = [];
  if (o.on ?? true) {
    for (let i = 0; i < 9; i++) {
      const a = Math.PI * (0.98 + (i / 8) * 1.04);
      const r0 = br + 7, r1 = br + (i % 2 ? 13 : 17);
      rays.push(seg(s, v(bc.x + Math.cos(a) * r0, bc.y + Math.sin(a) * r0), v(bc.x + Math.cos(a) * r1, bc.y + Math.sin(a) * r1), { width: s.w * 0.9, color: o.accent }));
    }
  }
  return place(c, { glass, filament, screw: base, shade, rays: fig(...rays) });
});

// ---------------------------------------------------------------- appearance and reality

/**
 * The machine behind the curtain (the Wizard of Oz): a little stage with a
 * scalloped pelmet; the left curtain is closed, the right one is drawn back
 * and tied, showing gears, a lever and a crank in the dark backstage. "Is it
 * really intelligent, or is there a mechanism behind it?" Parts: frame,
 * backstage, machine, curtainLeft, curtainRight, shade. `machineAt` is the
 * centre of the mechanism (scene coordinates), for a zoom or an arrow.
 */
export const curtainMachine = define({
  key: "curtain-machine", category: "mind", tr: "perde arkasındaki makine", en: "machine behind the curtain",
  use: "is it really intelligent? the mechanism behind an illusion of mind; pay no attention to the man behind the curtain",
  parts: ["frame", "backstage", "machine", "curtainLeft", "curtainRight", "shade"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 240);
  const X0 = -64, X1 = 64, top = -40, floor = 42;
  // pelmet with scallops, side posts, stage floor with its front edge
  const scallops: Vec[] = [];
  for (let i = 0; i <= 8; i++) {
    const x0 = X0 + (i * (X1 - X0)) / 9, x1 = X0 + ((i + 1) * (X1 - X0)) / 9;
    if (i === 9) break;
    scallops.push(...ellipsePts(v((x0 + x1) / 2, top - 1), (x1 - x0) / 2, 4.2, Math.PI, 0, 10));
  }
  const frame = fig(
    ...segs(s, [v(X0 - 4, -50), v(X1 + 4, -50)], { width: s.w * 1.1 }),
    ...segs(s, [v(X0 - 4, -50), v(X0 - 4, 50)]), ...segs(s, [v(X1 + 4, -50), v(X1 + 4, 50)]),
    ...segs(s, [v(X0, -46), v(X0, floor)], { width: s.w * 0.6 }), ...segs(s, [v(X1, -46), v(X1, floor)], { width: s.w * 0.6 }),
    ...segs(s, [v(X0 - 4, -46), v(X1 + 4, -46)], { width: s.w * 0.6 }),
    stroke(s, scallops, { width: s.w * 0.9 }),
    ...segs(s, [v(X0 - 4, floor), v(X1 + 4, floor)]), ...segs(s, [v(X0 - 4, 50), v(X1 + 4, 50)]),
    ...[-40, -14, 14, 40].map((x) => seg(s, v(x, floor), v(x + 0.4, 50), { width: s.w * 0.4, alpha: 0.7 })),
  );
  // the mechanism
  const g1 = v(16, -14), g2 = v(35.4, -3.6), g3 = v(11.6, 4.4);
  const machineR = or(insideEllipse(g1, 14.5, 14.5), insideEllipse(g2, 9.5, 9.5), insideEllipse(g3, 7.5, 7.5),
    insidePoly([v(8, 37), v(10, 35), v(40, 15), v(42, 17), v(12, 39)]), insideEllipse(v(42, 15), 3, 3), insideRect(24, 26, 8, 16));
  const machine = fig(
    gear(s, g1, 14, 14, { spokes: 5, shade: false }),
    gear(s, g2, 9, 9, { phase: 0.35, spokes: 3, shade: false }),
    gear(s, g3, 7, 8, { phase: 0.2, shade: false }),
    // lever on a post, with a ball handle, and a rod from the small gear's crank pin
    stroke(s, [v(8, 37), v(40, 15)], { width: s.w * 1.1 }), stroke(s, [v(10, 39.4), v(42, 17.4)], { width: s.w * 1.1 }), seg(s, v(8, 37), v(10, 39.4), { width: s.w * 0.9 }),
    ring(s, v(42.6, 14.8), 2.8, { width: s.w * 0.8 }),
    ...segs(s, [v(25, 42), v(25, 28), v(31, 28), v(31, 42)], { width: s.w * 0.8 }),
    ring(s, v(28, 27), 1.6, { width: s.w * 0.7 }),
    stroke(s, [v(14.4, 7.6), v(18, 18), v(20, 31)], { width: s.w * 0.6 }),
    ...blot(s, v(14.4, 7.6), 0.9),
  );
  // backstage darkness, visible only where the right curtain is drawn back
  const lEdge = [v(2, top), v(0, -16), v(3, 8), v(1, 28), v(2, floor)];
  const rEdge = [v(36, top), v(44, -18), v(49, 3), v(45, 22), v(40, floor)];
  const opening = insidePoly([...lEdge, ...rEdge.slice().reverse()]);
  const backstage = shadeIn(s, and(opening, not(machineR)), [0, top, 50, floor - top], { tone: 0.85, spacing: 1.35, angle: -1.9, cross: true });
  // left curtain: folds top to bottom, scalloped hem
  const foldsX = [-58, -50, -42, -34, -26, -18, -10, -3];
  const sway = (x: number, y: number) => x + Math.sin(y / 14 + x) * 1.2;
  const curtainLeft = fig(
    stroke(s, lEdge),
    ...foldsX.map((x, i) => stroke(s, [v(x, top + 3), v(sway(x, -10), -10), v(sway(x, 20), 20), v(x + (i % 2 ? 1 : -1), floor - 2)], { width: s.w * (i % 2 ? 0.45 : 0.7), alpha: i % 2 ? 0.7 : 1 })),
    stroke(s, [v(X0, floor - 1), ...foldsX.flatMap((x, i) => [v(x - 4, floor + (i % 2 ? 0.4 : 1.6)), v(x, floor - 1.2)]), v(2, floor)], { width: s.w * 0.8 }),
  );
  // right curtain: gathered at a tie, folds converge there
  const tie = v(53, 3);
  const rTopX = [40, 45, 50, 55, 60];
  const rBotX = [44, 49, 54, 59, 63];
  const curtainRight = fig(
    stroke(s, rEdge),
    ...rTopX.map((x, i) => stroke(s, [v(x, top + 3), v((x + tie.x + (i - 2) * 1.6) / 2 + 1, -18), v(tie.x + (i - 2) * 1.6, tie.y - 2)], { width: s.w * (i % 2 ? 0.45 : 0.65) })),
    ...rBotX.map((x, i) => stroke(s, [v(tie.x + (i - 2) * 1.6, tie.y + 2), v((x + tie.x) / 2, 24), v(x, floor - 1)], { width: s.w * (i % 2 ? 0.45 : 0.65) })),
    stroke(s, [v(47, 0.6), v(53, 1.4), v(62, 0.4)], { width: s.w * 0.9 }), stroke(s, [v(47.6, 5.2), v(53, 6), v(62, 5)], { width: s.w * 0.9 }),
    stroke(s, [v(50, 6), v(49, 12), v(50.6, 16)], { width: s.w * 0.6 }), stroke(s, [v(52, 6), v(52.6, 13), v(51.6, 17)], { width: s.w * 0.6 }),
    stroke(s, [v(40, floor - 1), v(46, floor + 1), v(52, floor - 0.6), v(58, floor + 1.2), v(64, floor)], { width: s.w * 0.8 }),
  );
  // shade: the right side of each fold, deeper toward the bottom; under the pelmet
  const shade = fig(
    ...foldsX.slice(0, -1).map((x, i) => shadeIn(s, (p) => p.x > sway(x, p.y) && p.x < sway(x, p.y) + (i % 2 ? 3.2 : 4.6) && p.y > top + 3 && p.y < floor - 1, [x - 2, top, 10, floor - top], { tone: (p) => 0.45 + (p.y - top) / 140 + (i % 2 ? 0 : 0.2), spacing: 1.25, angle: -1.2 })),
    shadeIn(s, and(insidePoly([...rEdge, v(64, floor), v(64, top)]), (p) => (Math.round((p.x - 38) / 2.5) % 2 === 0)), [36, top, 28, floor - top], { tone: 0.5, spacing: 1.3, angle: -1.2 }),
    shadeIn(s, and(insideRect(X0, top - 6, X1 - X0, 9), (p) => p.y > top - 1 && p.y < top + 3.4), [X0, top - 6, X1 - X0, 10], { tone: 0.5, spacing: 1, angle: 0.9 }),
    shadeIn(s, insideRect(X0 - 4, floor, X1 - X0 + 8, 8), [X0 - 4, floor, X1 - X0 + 8, 8], { tone: (p) => 0.2 + (p.x - X0) / 200, spacing: 1.4, angle: -0.9 }),
  );
  const g = place(c, { frame, backstage, machine, curtainLeft, curtainRight, shade });
  return Object.assign(g, { machineAt: v(c.x + 22 * s.k, c.y - 4 * s.k) });
});

// ---------------------------------------------------------------- Chinese characters, drawn with the brush

/** Stroke paths for a few hanzi on a 0..10 grid (y down), in stroke order. */
const HANZI: Record<string, [number, number][][]> = {
  "你": [[[3, 0.4], [2.2, 2.6], [0.8, 4.6]], [[2, 3.2], [2, 9.6]], [[5.6, 0.4], [5.1, 1.8], [4.2, 3.2]], [[4.9, 2.2], [9.2, 2.2], [8.6, 3.8]], [[6.9, 4], [6.9, 9], [6.1, 8.5]], [[5.4, 5.4], [4.6, 7.4]], [[8.3, 5.4], [9.3, 7.2]]],
  "好": [[[2.6, 0.6], [1.6, 4.2], [1.3, 5], [4.2, 9]], [[3.6, 2.8], [3, 6.4], [0.6, 9.2]], [[0.4, 4.2], [4.6, 4]], [[5.4, 1.4], [9, 1.4], [7.6, 3.4]], [[7.4, 3.4], [7.4, 9.2], [6.5, 8.7]], [[5, 5.2], [9.6, 5.2]]],
  "吗": [[[0.6, 3], [0.6, 7.2]], [[0.6, 3], [3.2, 3], [3.2, 7.2]], [[0.6, 6.8], [3.2, 6.8]], [[4.6, 1.2], [8.4, 1.2], [8, 4.2]], [[5.4, 1.8], [5, 5.2], [9.3, 5.2], [9, 8.6], [7.8, 8.2]], [[4.4, 7], [8.2, 7]]],
  "我": [[[4.8, 0.6], [1.8, 2.2]], [[0.6, 3.9], [9.4, 3.3]], [[3.4, 1.4], [3.4, 9.2], [2.4, 8.6]], [[0.6, 7.6], [5.4, 5.6]], [[5.6, 0.4], [6.2, 4.6], [9.2, 9.2], [9.5, 7.6]], [[8.6, 5.2], [5.4, 8.8]], [[7.3, 0.9], [8.4, 2.1]]],
  "是": [[[2.6, 0.6], [2.6, 4]], [[2.6, 0.6], [7.4, 0.6], [7.4, 4]], [[2.6, 2.3], [7.4, 2.3]], [[2.6, 4], [7.4, 4]], [[0.6, 5.4], [9.4, 5.4]], [[5, 5.4], [5, 8.4]], [[5, 6.9], [8, 6.9]], [[3.2, 6.4], [2.6, 8], [0.8, 9.4]], [[2.8, 8], [6, 9.2], [9.6, 9.4]]],
  "很": [[[3.2, 0.4], [1, 2.6]], [[3.2, 2.8], [0.6, 5.4]], [[2.2, 4.4], [2.2, 9.6]], [[4.6, 0.8], [8.6, 0.8], [8.6, 5.2]], [[4.6, 2.4], [8.6, 2.4]], [[4.6, 3.9], [8.6, 3.9]], [[4.6, 0.8], [4.6, 9], [6.8, 7.6]], [[6.6, 5.2], [7.6, 7.4], [9.6, 9.4]], [[9.2, 5.2], [8, 6.4]]],
  "人": [[[5.2, 0.6], [4.4, 5], [0.8, 9.4]], [[4.8, 4.2], [7, 7.6], [9.6, 9.2]]],
};

/** Draw a hanzi with pen strokes: `size` design units square, top-left at (x, y). */
function hanzi(s: Kit, ch: string, x: number, y: number, size: number): Stroke[] {
  return (HANZI[ch] ?? []).map((path) => stroke(s, path.map(([a, b]) => v(x + (a / 10) * size, y + (b / 10) * size)), { width: s.w * 0.22, wobble: 0.05, taper: [0.05, 0.25] }));
}

const cardW = (n: number, h: number) => n * h * 0.6 + (n - 1) * h * 0.09 + h * 0.4;

/** A paper card with a row of hanzi on it, in design units. */
function hanziCard(s: Kit, chars: string, x: number, y: number, h: number, rot = 0) {
  const cs = h * 0.6, pad = h * 0.2, w = cardW([...chars].length, h);
  const cx = x + w / 2, cy = y + h / 2;
  const R = (p: Vec) => { const dx = p.x - cx, dy = p.y - cy; return v(cx + dx * Math.cos(rot) - dy * Math.sin(rot), cy + dx * Math.sin(rot) + dy * Math.cos(rot)); };
  const corners = [v(x, y), v(x + w, y), v(x + w, y + h), v(x, y + h)].map(R);
  const gl: Stroke[] = [];
  [...chars].forEach((ch, i) => {
    for (const path of HANZI[ch] ?? []) gl.push(stroke(s, path.map(([a, b]) => R(v(x + pad + i * cs * 1.15 + (a / 10) * cs, y + pad + (b / 10) * cs))), { width: s.w * 0.42, wobble: 0.1, taper: [0.05, 0.25] }));
  });
  return { outline: segs(s, corners, { width: s.w * 0.6 }, true), glyphs: gl, corners, w };
}

/**
 * Searle's Chinese room, cut away like a doll's house: a closed room with a
 * slot in each side wall. A card with a question in Chinese (你好吗) comes in
 * on the left; inside, a man at a desk looks up the answer in a big rule book
 * (he understands none of it); the answer card (我很好) goes out on the right.
 * Parts: room, slots, furniture, book, person, hands (the page he turns, the card
 * he writes on, his hands and pen), cardIn, cardOut, shade.
 * Options: `question`, `answer` (strings of the hanzi 你好吗我是很人).
 */
export const chineseRoom = define({
  key: "chinese-room", category: "mind", tr: "Çince odası", en: "Chinese room",
  use: "Searle's Chinese room: symbol manipulation without understanding; does the system understand?",
  parts: ["room", "slots", "furniture", "book", "person", "hands", "cardIn", "cardOut", "shade"],
}, (c: Vec, o: ObjOpts & { question?: string; answer?: string } = {}) => {
  const s = scale(o, 240);
  const F = { x0: -46, x1: 46, y0: -46, y1: 46 }, B = { x0: -28, x1: 28, y0: -28, y1: 20 };
  const room = fig(
    // the cut front edge of the walls, thick
    ...segs(s, [v(F.x0 - 4, F.y0 - 4), v(F.x1 + 4, F.y0 - 4), v(F.x1 + 4, F.y1 + 3), v(F.x0 - 4, F.y1 + 3)], { width: s.w * 1.1 }, true),
    ...segs(s, [v(F.x0, F.y0), v(F.x1, F.y0), v(F.x1, F.y1), v(F.x0, F.y1)], { width: s.w * 0.8 }, true),
    // the back wall and the receding corners
    ...segs(s, [v(B.x0, B.y0), v(B.x1, B.y0), v(B.x1, B.y1), v(B.x0, B.y1)], { width: s.w * 0.75 }, true),
    seg(s, v(F.x0, F.y0), v(B.x0, B.y0), { width: s.w * 0.7 }), seg(s, v(F.x1, F.y0), v(B.x1, B.y0), { width: s.w * 0.7 }),
    seg(s, v(F.x0, F.y1), v(B.x0, B.y1), { width: s.w * 0.7 }), seg(s, v(F.x1, F.y1), v(B.x1, B.y1), { width: s.w * 0.7 }),
    // floorboards converging to the back
    ...[-36, -24, -12, 0, 12, 24, 36].map((x) => seg(s, v(x, F.y1), v(x * (B.x1 / F.x1), B.y1), { width: s.w * 0.35, alpha: 0.6 })),
    // a hanging lamp
    seg(s, v(0, -37), v(0, -24), { width: s.w * 0.45 }),
    stroke(s, [v(-5, -20), v(-2.4, -24), v(2.4, -24), v(5, -20)], { width: s.w * 0.7 }), ellipse(s, v(0, -20), 5, 1.2, { width: s.w * 0.6 }),
    ...blot(s, v(0, -18.6), 0.9),
  );
  // slots: on the left and right walls, halfway back
  const slotL = [v(-40.6, -4.4), v(-34.6, -3.4), v(-34.6, -1.4), v(-40.6, -2)];
  const slotR = slotL.map((p) => v(-p.x, p.y));
  const slots = fig(...segs(s, slotL, { width: s.w * 0.7 }, true), ...segs(s, slotR, { width: s.w * 0.7 }, true),
    shadeIn(s, or(insidePoly(slotL), insidePoly(slotR)), [-42, -5, 84, 4], { tone: 1, spacing: 0.5, angle: 0 }));
  // desk in three-quarter view, a basket of cards on the floor
  const furniture = fig(
    ...segs(s, [v(-19, 12), v(19, 12), v(15, 7), v(-15, 7)], { width: s.w * 0.8 }, true),
    ...segs(s, [v(-19, 12), v(-19, 14.4), v(19, 14.4), v(19, 12)], { width: s.w * 0.7 }),
    seg(s, v(-17.6, 14.4), v(-17.6, 31)), seg(s, v(17.6, 14.4), v(17.6, 31)),
    seg(s, v(-14, 9.6), v(-14, 25), { width: s.w * 0.6 }), seg(s, v(14, 14.4), v(14, 25), { width: s.w * 0.6 }),
    // a stack of incoming cards on the desk, the basket for the answers on the floor
    ...segs(s, [v(-17, 9.2), v(-9.6, 9.2), v(-10.4, 7.6), v(-16.2, 7.6)], { width: s.w * 0.5 }, true),
    seg(s, v(-17, 8.6), v(-9.6, 8.6), { width: s.w * 0.35 }),
    ...segs(s, [v(24, 30), v(36, 30), v(35, 40), v(25, 40)], { width: s.w * 0.7 }, true),
    ellipse(s, v(30, 30), 6, 1.4, { width: s.w * 0.5 }),
    ...segs(s, [v(26, 29.6), v(28, 25.4), v(34, 26.2), v(33.4, 29.8)], { width: s.w * 0.45 }),
    ...[27.6, 30, 32.4].map((x) => seg(s, v(x, 31), v(x - 0.4, 39.4), { width: s.w * 0.3, alpha: 0.7 })),
  );
  // the open rule book
  const BK = (p: Vec) => v(p.x * 1.2, 9.6 + (p.y - 9.6) * 1.2);
  const book = fig(
    ...segs(s, [BK(v(-11, 11.4)), BK(v(-0.4, 11.8)), BK(v(-0.4, 7.8)), BK(v(-9.6, 7.4))], { width: s.w * 0.6 }, true),
    ...segs(s, [BK(v(11, 11.4)), BK(v(0.4, 11.8)), BK(v(0.4, 7.8)), BK(v(9.6, 7.4))], { width: s.w * 0.6 }, true),
    ...[8.4, 9.2, 10, 10.8].flatMap((y) => [seg(s, BK(v(-9.2, y)), BK(v(-1.4, y + 0.3)), { width: s.w * 0.25, alpha: 0.7 }), seg(s, BK(v(1.4, y + 0.3)), BK(v(9.2, y)), { width: s.w * 0.25, alpha: 0.7 })]),
  );
  // the man inside, behind the desk, bent over the book: his left hand turns a page, his right writes
  const headC = v(0, -11);
  const headPts = ellipsePts(headC, 4.8, 5.9, 0, Math.PI * 2, 30);
  const page = [v(0.48, 7.64), v(2.6, 4.6), v(5.2, 2.8), v(7.4, 2.2), v(8.8, 7), v(6.4, 8.2), v(3.4, 9.8), v(0.48, 12.44)];
  // arms as two capsules each (upper arm to the elbow on the desk, forearm to the wrist)
  const upR = capsule(v(11.6, 0), v(15.8, 7.6), 2.2, 1.9), foR = capsule(v(15.8, 8), v(12.6, 5.4), 1.9, 1.5);
  const upL = capsule(v(-11.6, 0), v(-15.8, 7.6), 2.2, 1.9), foL = capsule(v(-15.6, 8.6), v(-10.4, 9.2), 1.9, 1.5);
  const armR = upR, armL = upL;
  const handR = [v(11, 3.4), v(12.8, 3.6), v(13.6, 5.2), v(13, 6.8), v(11, 7.4), v(10, 6.6), v(10.2, 4.4)];
  const fingersR = [[v(10.8, 3.6), v(8.4, 3.1)], [v(10.6, 4.6), v(7.9, 4.2)], [v(10.4, 5.7), v(8.1, 5.5)], [v(10.4, 6.7), v(8.7, 6.7)]];
  const fingerPoly = (a: Vec, b: Vec, r: number) => capsule(a, b, r, r * 0.85);
  const handL = [v(-10.8, 7.8), v(-8.6, 7.2), v(-6.6, 7.6), v(-5.6, 8.8), v(-5.4, 10.4), v(-6.2, 11.3), v(-8, 11.5), v(-9.8, 11.1), v(-11, 10.4)];
  const indexL = capsule(v(-6.6, 8.6), v(-4.4, 10.9), 0.62, 0.5), thumbL = capsule(v(-8.4, 7.6), v(-5.6, 8.1), 0.6, 0.5);
  const card = [v(-6.4, 9.4), v(-0.8, 9.6), v(-0.9, 12.4), v(-6.6, 12.2)];
  const handsR = or(insidePoly(handR), ...fingersR.map(([a, b]) => insidePoly(fingerPoly(a, b, 0.62))));
  const handsL = or(insidePoly(handL), insidePoly(indexL), insidePoly(thumbL));
  const armsR = or(insidePoly(upR), insidePoly(foR), insidePoly(upL), insidePoly(foL));
  const bodyPts = [v(-12.4, -1.4), v(-7, -2.8), v(-2.4, -3.8), v(2.4, -3.8), v(7, -2.8), v(12.4, -1.4), v(12.8, 7.2), v(-12.8, 7.2)];
  const personR = or(insidePoly(headPts), insidePoly(bodyPts), armsR, handsR, handsL);
  const person = fig(
    closedStroke(s, headPts, { width: s.w * 0.75 }),
    // hair, the bowed face: brows, lowered lids, the nose, the mouth
    stroke(s, [v(-4.8, -11.6), v(-4.2, -14.8), v(-1.6, -16.8), v(1.8, -16.8), v(4.2, -14.8), v(4.8, -11.6)], { width: s.w * 0.5 }),
    shadeIn(s, insidePoly([v(-4.8, -11.6), v(-4.2, -14.8), v(-1.6, -16.8), v(1.8, -16.8), v(4.2, -14.8), v(4.8, -11.6), v(4.4, -13.6), v(2, -14.6), v(-2, -14.6), v(-4.4, -13.6)]), [-5, -17, 10, 6], { tone: 0.8, spacing: 0.55, angle: -1.2 }),
    stroke(s, [v(-3, -11.8), v(-2, -12.2), v(-0.9, -11.9)], { width: s.w * 0.35 }), stroke(s, [v(0.9, -11.9), v(2, -12.2), v(3, -11.8)], { width: s.w * 0.35 }),
    stroke(s, [v(-2.8, -10.4), v(-2, -10), v(-1.2, -10.4)], { width: s.w * 0.4 }), stroke(s, [v(1.2, -10.4), v(2, -10), v(2.8, -10.4)], { width: s.w * 0.4 }),
    stroke(s, [v(0.2, -10.2), v(0.6, -8.2), v(-0.2, -7.8)], { width: s.w * 0.35, alpha: 0.8 }),
    stroke(s, [v(-1, -6.6), v(0, -6.4), v(1, -6.6)], { width: s.w * 0.35 }),
    stroke(s, [v(-4.9, -11), v(-5.6, -10.6), v(-5.4, -9), v(-4.7, -8.8)], { width: s.w * 0.35 }), stroke(s, [v(4.9, -11), v(5.6, -10.6), v(5.4, -9), v(4.7, -8.8)], { width: s.w * 0.35 }),
    // neck, shoulders, collar
    seg(s, v(-2, -5.4), v(-2.3, -3.6), { width: s.w * 0.55 }), seg(s, v(2, -5.4), v(2.3, -3.6), { width: s.w * 0.55 }),
    hide(s, fig(stroke(s, [v(-2.4, -3.8), v(-7, -2.8), v(-11.6, -1.8)], { width: s.w * 0.7 }), stroke(s, [v(2.4, -3.8), v(7, -2.8), v(11.6, -1.8)], { width: s.w * 0.7 })), armsR),
    stroke(s, [v(-2.4, -3.8), v(0, -1.2), v(2.4, -3.8)], { width: s.w * 0.45 }),
    seg(s, v(0, -1.2), v(0, 6.4), { width: s.w * 0.3, alpha: 0.6 }),
    // arms in sleeves, with cuffs
    hide(s, fig(closedStroke(s, upR, { width: s.w * 0.7 })), or(insidePoly(foR), handsR)), hide(s, fig(closedStroke(s, foR, { width: s.w * 0.7 })), handsR),
    hide(s, fig(closedStroke(s, upL, { width: s.w * 0.7 })), or(insidePoly(foL), handsL)), hide(s, fig(closedStroke(s, foL, { width: s.w * 0.7 })), handsL),
    // folds at the elbows, cuffs at the wrists
    stroke(s, [v(14.2, 6.4), v(15.4, 7), v(16.2, 6.2)], { width: s.w * 0.3, alpha: 0.7 }), stroke(s, [v(-14.4, 6.6), v(-15.6, 7.2), v(-16.4, 6.4)], { width: s.w * 0.3, alpha: 0.7 }),
    seg(s, v(13.4, 3.8), v(12.2, 6.8), { width: s.w * 0.45 }), seg(s, v(-11.2, 7.8), v(-11.4, 10.6), { width: s.w * 0.45 }),
  );
  // his left hand holds the lifted page by its edge: fingers in front, knuckles and back of the hand behind them
  const hands = fig(
    closedStroke(s, page, { width: s.w * 0.55 }),
    ...[3.6, 4.6, 5.6, 6.6].map((y, k) => seg(s, v(1.6, y + 2.4 - k * 0.2), v(6.6, y - 1.2), { width: s.w * 0.22, alpha: 0.6 })).map((st) => st),
    hide(s, fig(closedStroke(s, handR, { width: s.w * 0.6 })), or(...fingersR.map(([a, b]) => insidePoly(fingerPoly(a, b, 0.62))))),
    ...fingersR.map(([a, b]) => closedStroke(s, fingerPoly(a, b, 0.62), { width: s.w * 0.45 })),
    ...fingersR.map(([a, b]) => seg(s, v(a.x + (b.x - a.x) * 0.55, a.y + (b.y - a.y) * 0.55 - 0.5), v(a.x + (b.x - a.x) * 0.55, a.y + (b.y - a.y) * 0.55 + 0.5), { width: s.w * 0.22, alpha: 0.7 })),
    // the card he is writing on, and his right hand with the pen
    hide(s, fig(...segs(s, card, { width: s.w * 0.45 }, true), ...hanzi(s, "我", -2.6, 9.9, 2.2), ...hanzi(s, "很", -5.9, 9.9, 2.2)), handsL),
    // the pen: its end rises past the thumb, its nib touches the card below the index finger
    hide(s, fig(seg(s, v(-4, 11.8), v(-8.8, 2.6), { width: s.w * 0.55 }), seg(s, v(-3.6, 11.6), v(-8.3, 2.5), { width: s.w * 0.4 })), or(insidePoly(handL), insidePoly(indexL), insidePoly(thumbL))),
    hide(s, fig(closedStroke(s, handL, { width: s.w * 0.6 })), or(insidePoly(indexL), insidePoly(thumbL))),
    hide(s, fig(closedStroke(s, indexL, { width: s.w * 0.45 })), insidePoly(thumbL)),
    closedStroke(s, thumbL, { width: s.w * 0.45 }),
    // curled fingers under the palm: three knuckle creases
    ...[-9.4, -8.2, -7].map((x) => stroke(s, [v(x, 11.3), v(x + 0.3, 10.4), v(x + 0.9, 10)], { width: s.w * 0.28 })),
  );
  const q = o.question ?? "你好吗", a = o.answer ?? "我很好";
  const cin = hanziCard(s, q, F.x0 - 8 - cardW([...q].length, 13), -18, 13, -0.08);
  const cout = hanziCard(s, a, F.x1 + 8, -18, 13, 0.08);
  const arrowTo = (a0: Vec, b0: Vec) => [stroke(s, [a0, v((a0.x + b0.x) / 2, (a0.y + b0.y) / 2 - 2), b0], { width: s.w * 0.55 }),
    seg(s, b0, v(b0.x - Math.sign(b0.x - a0.x) * 2.2, b0.y - 1.6), { width: s.w * 0.55 }), seg(s, b0, v(b0.x - Math.sign(b0.x - a0.x) * 2.2, b0.y + 1.4), { width: s.w * 0.55 })];
  const cardIn = fig(...cin.outline, ...cin.glyphs, ...arrowTo(v(F.x0 - 10, -1), v(F.x0 + 4, -1)));
  const cardOut = fig(...cout.outline, ...cout.glyphs, ...arrowTo(v(F.x1 - 4, -1), v(F.x1 + 10, -1)));
  const deskR = insidePoly([v(-19.4, 6.6), v(19.4, 6.6), v(19.4, 31), v(-19.4, 31)]);
  const shade = fig(
    // back wall: an even, quiet tone; side walls darker toward the back; ceiling
    shadeIn(s, and(insideRect(B.x0, B.y0, B.x1 - B.x0, B.y1 - B.y0), not(personR), not(deskR), not(insideRect(-6, -25, 12, 8))), [B.x0, B.y0, B.x1 - B.x0, B.y1 - B.y0], { tone: 0.3, spacing: 2, angle: -1.2 }),
    shadeIn(s, and(insidePoly([v(F.x1, F.y0), v(B.x1, B.y0), v(B.x1, B.y1), v(F.x1, F.y1)]), not(insidePoly(slotR)), not(insideRect(23, 24, 14, 17))), [B.x1, F.y0, F.x1 - B.x1, F.y1 - F.y0], { tone: (p) => 0.4 + (F.x1 - p.x) / 40, spacing: 1.4, angle: -1.75 }),
    shadeIn(s, and(insidePoly([v(F.x0, F.y0), v(B.x0, B.y0), v(B.x0, B.y1), v(F.x0, F.y1)]), not(insidePoly(slotL))), [F.x0, F.y0, B.x0 - F.x0, F.y1 - F.y0], { tone: (p) => 0.15 + (p.x - F.x0) / 50, spacing: 1.5, angle: -1.4 }),
    shadeIn(s, insidePoly([v(F.x0, F.y0), v(F.x1, F.y0), v(B.x1, B.y0), v(B.x0, B.y0)]), [F.x0, F.y0, F.x1 - F.x0, B.y0 - F.y0], { tone: (p) => 0.25 + (p.y - F.y0) / 40, spacing: 1.6, angle: 0.1 }),
    // under the desk, the desk's front, the man's shadowed side
    shadeIn(s, insideRect(-17.6, 14.4, 35.2, 12), [-18, 14, 36, 13], { tone: (p) => 0.75 - (p.y - 14) / 30, spacing: 1, angle: -0.6 }),
    shadeIn(s, insideRect(-19, 12, 38, 2.4), [-19, 12, 38, 2.4], { tone: 0.8, spacing: 0.7, angle: 1.4 }),
    shadeIn(s, and(or(insidePoly(headPts), insidePoly(bodyPts), armsR), not(handsR), not(insidePoly(page)), (p) => p.x > 1.6 && !(p.y < -15)), [0, -17, 18, 28], { tone: (p) => 0.35 + p.x / 40, spacing: 0.75 }),
    shadeIn(s, and(or(insidePoly(upL), insidePoly(foL)), not(handsL), (p) => p.y > 8.4 || p.x < -15.6), [-18.5, 0, 10, 12], { tone: 0.5, spacing: 0.6 }),
    shadeIn(s, and(handsR, (p) => p.y > 5.4), [8, 3, 6, 5], { tone: 0.55, spacing: 0.5 }),
    shadeIn(s, and(insidePoly(handL), not(insidePoly(indexL)), (p) => p.y > 9.8), [-11, 9.6, 6, 2.2], { tone: 0.45, spacing: 0.45 }),
    shadeIn(s, and(insidePoly(page), (p) => p.x < 4), [0, 2, 9, 11], { tone: 0.3, spacing: 0.7, angle: 1.2 }),
    // the frame's cut edge, solid
    shadeIn(s, and(insideRect(F.x0 - 4, F.y0 - 4, F.x1 - F.x0 + 8, F.y1 - F.y0 + 7), not(insideRect(F.x0, F.y0, F.x1 - F.x0, F.y1 - F.y0))), [F.x0 - 4, F.y0 - 4, F.x1 - F.x0 + 8, F.y1 - F.y0 + 8], { tone: 1, spacing: 0.9 }),
  );
  return place(c, { room, slots, furniture: hide(s, furniture, personR), book: hide(s, book, or(personR, insidePoly(page))), person, hands, cardIn, cardOut, shade });
});

/**
 * A standing (cheval) mirror: an oval glass in a moulded frame, swinging on
 * two posts with arched feet. `reflect`: "none" (default: light streaks on
 * the glass) or "figure" (the faint head and shoulders of whoever stands in
 * front). Parts: frame, stand, glass, reflection, shade.
 */
export const standingMirror = define({
  key: "mirror", category: "mind", tr: "ayna", en: "mirror",
  use: "self-awareness, a model of oneself, reflection, the mirror test",
  parts: ["stand", "frame", "glass", "reflection", "shade"],
}, (c: Vec, o: ObjOpts & { reflect?: "none" | "figure" } = {}) => {
  const s = scale(o, 260);
  const C = v(0, -12), rx = 21, ry = 33;
  const frame = fig(
    ellipse(s, C, rx + 4, ry + 4, { width: s.w * 1.05 }),
    ellipse(s, C, rx + 1.4, ry + 1.4, { width: s.w * 0.55 }),
    ellipse(s, C, rx, ry, { width: s.w * 0.75 }),
    // a small carved crest on top
    stroke(s, [v(-6, -48.6), v(-3, -51.6), v(0, -49.6), v(3, -51.6), v(6, -48.6)], { width: s.w * 0.7 }),
    ...blot(s, v(0, -51.2), 1),
  );
  const post = (x: number) => [
    seg(s, v(x - 1.6, -16), v(x - 1.6, 38)), seg(s, v(x + 1.6, -16), v(x + 1.6, 38)),
    stroke(s, [v(x - 1.6, -16), v(x - 2.4, -19), v(x, -22.6), v(x + 2.4, -19), v(x + 1.6, -16)], { width: s.w * 0.8 }),
    ring(s, v(x, -12), 2, { width: s.w * 0.8 }), ...blot(s, v(x, -12), 0.6),
    stroke(s, [v(x - 1.6, 36), v(x - 7, 42), v(x - 12, 48), v(x - 13.6, 50)]),
    stroke(s, [v(x + 1.6, 36), v(x + 7, 42), v(x + 12, 48), v(x + 13.6, 50)]),
    stroke(s, [v(x - 1.6, 40), v(x - 6, 44.6), v(x - 10, 50)], { width: s.w * 0.6 }),
    stroke(s, [v(x + 1.6, 40), v(x + 6, 44.6), v(x + 10, 50)], { width: s.w * 0.6 }),
  ];
  const stand = fig(...post(-31), ...post(31),
    seg(s, v(-29.4, 30), v(29.4, 30), { width: s.w * 0.8 }), seg(s, v(-29.4, 33), v(29.4, 33), { width: s.w * 0.8 }),
    seg(s, v(-29, -12), v(-25, -12), { width: s.w * 0.9 }), seg(s, v(25, -12), v(29, -12), { width: s.w * 0.9 }));
  const inGlass = insideEllipse(C, rx - 0.6, ry - 0.6);
  const glass = fig(
    ...[[-14, -26, -4, -40], [-16, -16, 2, -42], [-17, -4, -10, -14]].map(([a, b, cc, d]) => hide(s, fig(seg(s, v(a, b), v(cc, d), { width: s.w * 0.45, alpha: 0.75 })), not(inGlass))),
  );
  const refl: (Stroke | Figure)[] = [];
  if (o.reflect === "figure") {
    refl.push(
      ellipse(s, v(1, -22), 6.6, 8.4, { width: s.w * 0.6, alpha: 0.6 }),
      stroke(s, [v(-2.6, -14), v(-3, -11), v(-12, -8), v(-17, -2), v(-19, 8)], { width: s.w * 0.6, alpha: 0.6 }),
      stroke(s, [v(4.6, -14), v(5, -11), v(14, -8), v(18, -2), v(20, 8)], { width: s.w * 0.6, alpha: 0.6 }),
      shadeIn(s, and(inGlass, or(insideEllipse(v(1, -22), 6.6, 8.4), insidePoly([v(-2.6, -14), v(-3, -11), v(-12, -8), v(-19, 8), v(20, 8), v(14, -8), v(5, -11), v(4.6, -14)]))), [-20, -31, 40, 50], { tone: 0.45, spacing: 1.1, angle: 1.1, alpha: 0.5 }),
    );
  }
  const reflection = fig(...refl);
  const shade = fig(
    shadeIn(s, and(inGlass, (p) => (p.x - C.x) / rx + (p.y - C.y) / ry > 0.25), [C.x - rx, C.y - ry, 2 * rx, 2 * ry], { tone: (p) => ((p.x - C.x) / rx + (p.y - C.y) / ry) * 0.5, spacing: 1.3, angle: -0.8 }),
    shadeIn(s, and(insideEllipse(C, rx + 4, ry + 4), not(insideEllipse(C, rx + 1.4, ry + 1.4)), (p) => (p.x - C.x) / rx + (p.y - C.y) / ry > -0.2), [C.x - rx - 4, C.y - ry - 4, 2 * rx + 8, 2 * ry + 8], { tone: 0.85, spacing: 0.8 }),
    shadeIn(s, or(insideRect(29.4, -16, 3.2, 52), insideRect(-32.6, -16, 1.6, 52)), [-33, -16, 66, 52], { tone: 0.75, spacing: 0.9 }),
    groundShadow(s, v(2, 50.4), 46, 1.8, { tone: 0.5 }),
  );
  return place(c, { stand, frame, glass, reflection, shade });
});

/**
 * A theatre mask: the face one shows. Front view with a little thickness on
 * the right edge, hollow eyes and mouth (dark), ribbons at the sides.
 * `mood`: "comedy" (default), "tragedy", or "blank" (a neutral, expressionless
 * mask). Parts: face, features, ribbons, shade, holes.
 */
export const theatreMask = define({
  key: "theatre-mask", category: "mind", tr: "tiyatro maskesi", en: "theatre mask",
  use: "appearance vs reality, a persona, simulated feelings, behaviour vs inner life",
  parts: ["ribbons", "face", "features", "shade", "holes"],
}, (c: Vec, o: ObjOpts & { mood?: "comedy" | "tragedy" | "blank" } = {}) => {
  const s = scale(o, 220);
  const mood = o.mood ?? "comedy";
  const out = [v(0, -46), v(18, -44), v(31, -34), v(34, -18), v(32, -2), v(27, 16), v(18, 32), v(8, 42), v(0, 44), v(-8, 42), v(-18, 32), v(-27, 16), v(-32, -2), v(-34, -18), v(-31, -34), v(-18, -44)];
  const rim = out.map((p) => v(p.x + (p.x > 0 ? 2.4 : 0.6), p.y + 1.8));
  const sad = mood === "tragedy" ? -1 : mood === "comedy" ? 1 : 0;
  const eyeL = (sg: number) => {
    const cx = 13 * sg, cy = -12;
    const tilt = sad * 2.6 * sg; // comedy: outer corners lower (crescent); tragedy: outer corners higher
    return [v(cx - 7.6, cy + tilt * -0.4), v(cx - 3, cy - 3.6 - (sad > 0 ? 1 : 0)), v(cx + 3, cy - 3.6 - (sad > 0 ? 1 : 0)), v(cx + 7.6, cy + tilt * 0.4), v(cx + 3, cy + 2.6 + (sad < 0 ? 0.6 : 0)), v(cx - 3, cy + 2.6)];
  };
  const eL = eyeL(-1), eR = eyeL(1);
  let mouth: Vec[];
  if (sad > 0) mouth = [v(-17, 14), v(-8, 17), v(8, 17), v(17, 14), v(12, 24), v(4, 28.6), v(-4, 28.6), v(-12, 24)];
  else if (sad < 0) mouth = [v(-15, 28), v(-10, 19), v(-4, 16.4), v(4, 16.4), v(10, 19), v(15, 28), v(8, 24), v(0, 23), v(-8, 24)];
  else mouth = [v(-9, 21), v(0, 20.2), v(9, 21), v(0, 22.6)];
  const face = fig(closedStroke(s, out, { width: s.w * 1.1 }),
    hide(s, fig(stroke(s, rim.slice(1, 9), { width: s.w * 0.6 })), insidePoly(out)));
  const browY = (sg: number) => sad < 0 ? [v(4 * sg, -21), v(10 * sg, -25), v(20 * sg, -24)] : [v(4 * sg, -22), v(12 * sg, -26.6), v(21 * sg, -23)];
  const features = fig(
    stroke(s, browY(-1), { width: s.w * 0.8 }), stroke(s, browY(1), { width: s.w * 0.8 }),
    closedStroke(s, eL, { width: s.w * 0.85 }), closedStroke(s, eR, { width: s.w * 0.85 }),
    stroke(s, [v(-1.6, -18), v(-2.6, -4), v(-5, 4), v(-2, 6), v(0, 5.4), v(2, 6), v(4.6, 4)], { width: s.w * 0.7 }),
    closedStroke(s, mouth, { width: s.w * 0.85 }),
    ...(sad > 0 ? [stroke(s, [v(-21, 8), v(-19.6, 14), v(-16, 18)], { width: s.w * 0.55 }), stroke(s, [v(21, 8), v(19.6, 14), v(16, 18)], { width: s.w * 0.55 })] : []),
    ...(sad < 0 ? [stroke(s, [v(-6, -26), v(-3, -24), v(-2, -21)], { width: s.w * 0.5 }), stroke(s, [v(6, -26), v(3, -24), v(2, -21)], { width: s.w * 0.5 })] : []),
  );
  // a cord through an eyelet at each temple, tied off and hanging in a loop
  const ribbon = (sg: number) => [
    ring(s, v(29.6 * sg, -18), 1.3, { width: s.w * 0.6 }),
    stroke(s, [v(30.6 * sg, -18.4), v(38 * sg, -21), v(45 * sg, -16), v(46 * sg, -6), v(42 * sg, 4)], { width: s.w * 0.85 }),
    stroke(s, [v(42 * sg, 4), v(44 * sg, 12), v(41 * sg, 22), v(43 * sg, 30)], { width: s.w * 0.75 }),
    stroke(s, [v(42 * sg, 4), v(47 * sg, 10), v(48 * sg, 18)], { width: s.w * 0.75 }),
    ellipse(s, v(42.4 * sg, 4), 1.4, 1.1, { width: s.w * 0.6 }),
  ];
  const ribbons = fig(...ribbon(-1), ...ribbon(1));
  const holesR = or(insidePoly(eL), insidePoly(eR), insidePoly(mouth));
  const holes = fig(shadeIn(s, holesR, [-22, -20, 44, 50], { tone: 1, spacing: 0.45, angle: -0.5 }), shadeIn(s, holesR, [-22, -20, 44, 50], { tone: 1, spacing: 0.6, angle: 0.7 }));
  const shade = fig(
    shadeIn(s, and(insidePoly(out), not(holesR), (p) => p.x > 8 && p.y > -30 || p.y > 30), [-34, -46, 68, 92], { tone: (p) => lit(v(-6, -12), 44)(p) * 0.9, spacing: 1.2 }),
    shadeIn(s, and(insidePoly(rim), not(insidePoly(out))), [0, -46, 40, 92], { tone: 1, spacing: 0.6, angle: -1.4 }),
    shadeIn(s, insidePoly([v(-1.6, -14), v(1.6, -14), v(4.6, 4), v(2, 6), v(0, 5.4)]), [-2, -14, 7, 20], { tone: 0.55, spacing: 0.8 }),
    // the modelling of brow and cheekbones
    shadeIn(s, and(insidePoly(out), not(holesR), or(insideEllipse(v(-13, -4), 9, 4), insideEllipse(v(13, -4), 9, 4)), (p) => p.y > -4), [-22, -8, 44, 8], { tone: 0.35, spacing: 1, angle: -0.3 }),
  );
  return place(c, { ribbons, face, features, shade, holes });
});

// ---------------------------------------------------------------- puppets, thoughts, tests

/** Outline of a capsule (a limb segment) from a to b with radius r, in design units. */
function capsule(a: Vec, b: Vec, r: number, r2 = r): Vec[] {
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  const pts: Vec[] = [];
  for (let i = 0; i <= 10; i++) { const t = ang + Math.PI / 2 + (i / 10) * Math.PI; pts.push(v(a.x + Math.cos(t) * r, a.y + Math.sin(t) * r)); }
  for (let i = 0; i <= 10; i++) { const t = ang - Math.PI / 2 + (i / 10) * Math.PI; pts.push(v(b.x + Math.cos(t) * r2, b.y + Math.sin(t) * r2)); }
  return pts;
}

/**
 * A marionette: a jointed wooden figure hanging from strings tied to a
 * cross-shaped control bar. One arm is lifted by its string. "Who is pulling
 * the strings?": control, agency, an AI steered by someone else. Parts:
 * control, strings, puppet, joints, shade. `barAt` is the control bar's
 * centre in scene coordinates.
 */
export const marionette = define({
  key: "marionette", category: "mind", tr: "kukla", en: "marionette",
  use: "who pulls the strings? control, agency, autonomy, a system steered from outside",
  parts: ["control", "strings", "puppet", "joints", "shade"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 280);
  // control bar: a crossbar seen a little from below, with a short perpendicular bar
  const control = fig(
    ...segs(s, [v(-26, -48.6), v(26, -48.6), v(26, -45.4), v(-26, -45.4)], { width: s.w * 0.85 }, true),
    ...segs(s, [v(-2.4, -52), v(2.4, -52), v(3.2, -42), v(-3.2, -42)], { width: s.w * 0.85 }, true),
    ring(s, v(0, -53.6), 1.6, { width: s.w * 0.6 }),
  );
  // the puppet's pose (design units)
  const head = v(0, -10), neck = v(0, -3.4);
  const shL = v(-8, 0), shR = v(8, 0);
  const elL = v(-14, 10), haL = v(-17, 19);
  const elR = v(15, -6), haR = v(21, -15);
  const hipL = v(-4.6, 22), hipR = v(4.6, 22);
  const knL = v(-6, 33), anL = v(-6.6, 44);
  const knR = v(7.4, 32.4), anR = v(9.4, 42.6);
  const torso = [v(-9, -1.6), v(9, -1.6), v(10, 4), v(7.4, 14), v(6.4, 18), v(-6.4, 18), v(-7.4, 14), v(-10, 4)];
  const pelvis = [v(-7, 18.6), v(7, 18.6), v(7.6, 23.6), v(-7.6, 23.6)];
  const limbs: [Vec, Vec, number, number][] = [
    [shL, elL, 2.2, 1.9], [elL, haL, 1.9, 1.6], [shR, elR, 2.2, 1.9], [elR, haR, 1.9, 1.6],
    [hipL, knL, 2.8, 2.4], [knL, anL, 2.4, 2], [hipR, knR, 2.8, 2.4], [knR, anR, 2.4, 2],
  ];
  const caps = limbs.map(([a, b, r, r2]) => capsule(a, b, r, r2));
  const footL = [v(-9.6, 44.2), v(-3.6, 44.2), v(-3, 47.8), v(-11.6, 47.8), v(-11.4, 45.6)];
  const footR = [v(6.6, 43.6), v(12, 43.4), v(14.6, 45.6), v(14.4, 47.2), v(6.4, 47.2)];
  const handL = (h: Vec, ang: number) => ellipsePts(h, 2.2, 1.6, 0, Math.PI * 2, 14).map((p) => v(h.x + (p.x - h.x) * Math.cos(ang) - (p.y - h.y) * Math.sin(ang), h.y + (p.x - h.x) * Math.sin(ang) + (p.y - h.y) * Math.cos(ang)));
  const hands = [handL(v(-17.8, 21), 1.2), handL(v(21.8, -16.8), -0.9)];
  const headPts = ellipsePts(head, 5.4, 6.4, 0, Math.PI * 2, 30);
  const regions = [insidePoly(headPts), insidePoly(torso), insidePoly(pelvis), ...caps.map((cp) => insidePoly(cp)), insidePoly(footL), insidePoly(footR), ...hands.map((h) => insidePoly(h))];
  // draw back to front: legs, pelvis, torso, arms, head; each piece hides what is behind it
  const order: { pts: Vec[]; closed: boolean }[] = [
    { pts: caps[5], closed: true }, { pts: caps[7], closed: true }, { pts: footL, closed: true }, { pts: footR, closed: true },
    { pts: caps[4], closed: true }, { pts: caps[6], closed: true }, { pts: pelvis, closed: true }, { pts: torso, closed: true },
    { pts: caps[1], closed: true }, { pts: caps[0], closed: true }, { pts: caps[3], closed: true }, { pts: caps[2], closed: true },
    { pts: hands[0], closed: true }, { pts: hands[1], closed: true }, { pts: headPts, closed: true },
  ];
  const pieces: Figure[] = order.map((pc, i) => {
    let f = fig(closedStroke(s, pc.pts, { width: s.w * 0.85, wobble: 0.2 }));
    for (const later of order.slice(i + 1)) f = hide(s, f, insidePoly(later.pts));
    return f;
  });
  const puppet = fig(...pieces,
    // a carved face: brows, eyes, a nose, a smile; a peg neck; a waistband on the torso
    stroke(s, [v(-3.4, -12.4), v(-1.6, -13), v(-0.6, -12.4)], { width: s.w * 0.4 }), stroke(s, [v(0.6, -12.4), v(1.6, -13), v(3.4, -12.4)], { width: s.w * 0.4 }),
    ...blot(s, v(-2, -10.8), 0.5), ...blot(s, v(2, -10.8), 0.5),
    stroke(s, [v(-1.6, -7.4), v(0, -6.8), v(1.6, -7.4)], { width: s.w * 0.4 }),
    stroke(s, [v(-5.4, -12), v(-4.4, -15.6), v(0, -16.6), v(4.4, -15.6), v(5.4, -12)], { width: s.w * 0.4, alpha: 0.7 }),
    hide(s, fig(seg(s, v(-1.4, -3.8), v(-1.4, -1.6), { width: s.w * 0.6 }), seg(s, v(1.4, -3.8), v(1.4, -1.6), { width: s.w * 0.6 })), insidePoly(headPts)),
    stroke(s, [v(-8, 10), v(0, 10.8), v(8, 10)], { width: s.w * 0.4, alpha: 0.7 }),
  );
  const joints = fig(...[elL, elR, knL, knR, shL, shR, hipL, hipR].map((p) => ring(s, p, 0.9, { width: s.w * 0.5 })));
  // strings: from the bar's ends and centre to head, hands, knees; straight and fine
  const str = (a: Vec, b: Vec) => seg(s, a, b, { width: s.w * 0.32, alpha: 0.85, wobble: 0 });
  const strings = hide(s, fig(
    str(v(-25, -45.4), v(-17.8, 21)), str(v(25, -45.4), v(21.8, -16.8)),
    str(v(-1.6, -42), v(-4.6, -14.4)), str(v(1.6, -42), v(4.6, -14.4)),
    str(v(-12, -45.4), knL), str(v(12, -45.4), knR),
    str(v(0, -42), v(0, 2)),
  ), or(...regions.slice(0, 1).map(() => (p: Vec) => insidePoly(headPts)(p) && p.y > -13), insidePoly(torso)));
  const shade = fig(
    ...regions.map((r, i) => shadeIn(s, and(r, (p) => i === 0 ? (p.x - head.x) + (p.y - head.y) * 0.6 > 1.6 : true), [-22, -18, 44, 66], { tone: (p) => (i === 0 ? lit(head, 6.4)(p) : 0.12 + (p.x + 10) / 40), spacing: 0.95 })),
    shadeIn(s, insideRect(-26, -45.4, 52, 0), [-26, -46, 52, 1], { tone: 0.8 }),
    shadeIn(s, insidePoly([v(-26, -46.8), v(26, -46.8), v(26, -45.4), v(-26, -45.4)]), [-26, -47, 52, 2], { tone: 0.9, spacing: 0.6, angle: 0.3 }),
    shadeIn(s, insidePoly([v(0.8, -52), v(2.4, -52), v(3.2, -42), v(1.2, -42)]), [0, -52, 4, 10], { tone: 0.9, spacing: 0.6, angle: 1.3 }),
    groundShadow(s, v(2, 50), 16, 1.6, { tone: 0.4 }),
  );
  const g = place(c, { control, strings, puppet, joints, shade });
  return Object.assign(g, { barAt: v(c.x, c.y - 47 * s.k) });
});

/** Points of a cloud-shaped bubble: bumps around an ellipse, each bump a separate arc. */
function cloudBumps(c: Vec, rx: number, ry: number, n: number, R: { range: (a: number, b: number) => number }): Vec[][] {
  const base: Vec[] = [];
  for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (i / n) * Math.PI * 2 + R.range(-0.08, 0.08); base.push(v(c.x + Math.cos(a) * rx, c.y + Math.sin(a) * ry)); }
  return base.map((p, i) => {
    const q = base[(i + 1) % n];
    const m = v((p.x + q.x) / 2, (p.y + q.y) / 2), d = Math.hypot(q.x - p.x, q.y - p.y);
    const out = v(m.x - c.x, m.y - c.y), L = Math.hypot(out.x, out.y);
    const h = d * R.range(0.32, 0.42);
    const top = v(m.x + (out.x / L) * h, m.y + (out.y / L) * h);
    const pts: Vec[] = [];
    for (let k = 0; k <= 12; k++) { const t = k / 12; const a = (1 - t) * (1 - t), b = 2 * t * (1 - t), cc = t * t; pts.push(v(a * p.x + b * (2 * top.x - (p.x + q.x) / 2) + cc * q.x, a * p.y + b * (2 * top.y - (p.y + q.y) / 2) + cc * q.y)); }
    return pts;
  });
}

/**
 * A thought bubble with gears turning inside it: thinking as mechanism.
 * `content`: "gears" (default), "bulb" (a small lightbulb: an idea), or
 * "empty" (a blank bubble to fill in the scene). The trailing circles lead
 * to the lower left, toward the thinker. Parts: bubble, trail, content, shade.
 * `inner` gives the bubble's centre and radii in scene coordinates.
 */
export const thoughtBubble = define({
  key: "thought-bubble", category: "mind", tr: "düşünce balonu", en: "thought bubble",
  use: "thinking, an inner process, reasoning steps, what the agent is thinking",
  parts: ["bubble", "trail", "shade", "content"],
}, (c: Vec, o: ObjOpts & { content?: "gears" | "bulb" | "empty" } = {}) => {
  const s = scale(o, 200);
  const C = v(6, -12), rx = 44, ry = 30;
  const bumps = cloudBumps(C, rx, ry, 11, s.R);
  const bubble = fig(...bumps.map((b) => stroke(s, b, { width: s.w * 1.0 })));
  const trail = fig(ring(s, v(-34, 28), 5.2, { width: s.w * 0.9 }), ring(s, v(-43, 39), 3.4, { width: s.w * 0.8 }), ring(s, v(-49, 47), 2, { width: s.w * 0.7 }));
  const inside = or(insidePoly(bumps.flat()), insideEllipse(C, rx, ry));
  const shade = fig(
    shadeIn(s, and(inside, not(insideEllipse(v(C.x - 3, C.y - 3), rx - 2, ry - 2))), [C.x - rx - 10, C.y - ry - 10, 2 * rx + 20, 2 * ry + 20], { tone: (p) => ((p.x - C.x) / rx + (p.y - C.y) / ry) * 0.6, spacing: 1.1 }),
    shadeIn(s, or(insideEllipse(v(-34, 28), 5.2, 5.2), insideEllipse(v(-43, 39), 3.4, 3.4)), [-47, 22, 20, 21], { tone: (p) => 0.2 + ((p.x + 38) + (p.y - 30)) / 14, spacing: 0.9 }),
  );
  let content: Figure;
  const kind = o.content ?? "gears";
  if (kind === "gears") {
    content = fig(
      gear(s, v(-8, -12), 15, 14, { spokes: 5, phase: 0.1 }),
      gear(s, v(14.6, -21.4), 10, 10, { spokes: 4, phase: 0.33 }),
      gear(s, v(17.6, 1.6), 7.4, 8, { phase: 0.05 }),
    );
  } else if (kind === "bulb") {
    const b = v(6, -16);
    content = fig(
      stroke(s, [v(b.x - 5, b.y + 14), v(b.x - 6, b.y + 9), v(b.x - 11, b.y + 2), ...ellipsePts(b, 12, 12, Math.PI * 0.8, Math.PI * 2.2, 26), v(b.x + 11, b.y + 2), v(b.x + 6, b.y + 9), v(b.x + 5, b.y + 14)], { width: s.w * 0.9 }),
      ...[0, 1, 2].map((i) => seg(s, v(b.x - 5, b.y + 15.6 + i * 2.6), v(b.x + 5, b.y + 15 + i * 2.6), { width: s.w * 0.7 })),
      stroke(s, [v(b.x - 2.6, b.y + 13.6), v(b.x - 3, b.y + 4), v(b.x - 1, b.y), v(b.x + 1, b.y + 2), v(b.x + 2.4, b.y - 1), v(b.x + 3, b.y + 4), v(b.x + 2.6, b.y + 13.6)], { width: s.w * 0.5 }),
      ...[-2.2, -1.5, -0.8, 0, 0.8, 1.5, 2.2].map((a) => { const d = v(Math.sin(a), -Math.cos(a)); return seg(s, v(b.x + d.x * 16, b.y + d.y * 16), v(b.x + d.x * 21, b.y + d.y * 21), { width: s.w * 0.7, color: o.accent }); }),
    );
  } else content = fig();
  const g = place(c, { bubble, trail, shade, content });
  return Object.assign(g, { inner: { c: v(c.x + C.x * s.k, c.y + C.y * s.k), rx: rx * s.k, ry: ry * s.k } });
});

/** A seated person in profile facing right, typing at a terminal on a desk. Design units, placed by T. */
function typist(s: Kit, T: (p: Vec) => Vec, f: number) {
  const M = (ps: Vec[]) => ps.map(T);
  const head = M(ellipsePts(v(2, -33), 4.4, 5.2, 0, Math.PI * 2, 24));
  const parts = [
    // chair
    stroke(s, M([v(-10, -20), v(-9, -10), v(-8, 0)]), { width: s.w * 0.8 * f }),
    ...segs(s, M([v(-9, 0), v(4, 0)]), { width: s.w * 0.8 * f }),
    seg(s, T(v(-7.6, 0)), T(v(-8.4, 15)), { width: s.w * 0.7 * f }), seg(s, T(v(3, 0)), T(v(3.6, 15)), { width: s.w * 0.7 * f }),
    // body
    closedStroke(s, head, { width: s.w * 0.8 * f }),
    stroke(s, M([v(-1.6, -28.6), v(-5, -22), v(-6.4, -12), v(-6, -2)]), { width: s.w * 0.8 * f }),
    stroke(s, M([v(3.6, -28.4), v(4.6, -24), v(6, -16), v(5, -6)]), { width: s.w * 0.8 * f }),
    stroke(s, M([v(-6, -2), v(2, -2.6), v(11, -3)]), { width: s.w * 0.8 * f }),
    stroke(s, M([v(5, -6), v(11, -6.6), v(13, -5)]), { width: s.w * 0.8 * f }),
    stroke(s, M([v(13, -5), v(13, 4), v(13.2, 13)]), { width: s.w * 0.8 * f }),
    stroke(s, M([v(11, -3), v(10, 5), v(10, 13)]), { width: s.w * 0.8 * f }),
    stroke(s, M([v(10, 13), v(10, 14.6), v(16, 14.8), v(15, 13), v(13.2, 13)]), { width: s.w * 0.7 * f }),
    // arm to the keyboard
    stroke(s, M([v(0, -24), v(1.6, -16), v(4, -12), v(14, -11.4)]), { width: s.w * 0.7 * f }),
    stroke(s, M([v(3, -24.6), v(4.6, -18), v(6.4, -14.6), v(14, -14)]), { width: s.w * 0.6 * f }),
    // nose and eye
    stroke(s, M([v(6.2, -34.6), v(7.4, -32.6), v(6.2, -32)]), { width: s.w * 0.5 * f }),
    ...blot(s, T(v(4.4, -34.4)), 0.4 * f),
  ];
  const body = M([v(-1.6, -28.6), v(-5, -22), v(-6.4, -12), v(-6, -2), v(2, -2.6), v(11, -3), v(13, -5), v(11, -6.6), v(5, -6), v(6, -16), v(4.6, -24), v(3.6, -28.4)]);
  const legs = M([v(11, -3), v(13, -5), v(13, 4), v(13.2, 13), v(10, 13), v(10, 5)]);
  return { strokes: parts, head, body, legs };
}

/** A desk with a terminal (screen facing left) in design units, placed by T. */
function terminalDesk(s: Kit, T: (p: Vec) => Vec, f: number) {
  const M = (ps: Vec[]) => ps.map(T);
  const screen = M([v(18, -27), v(28, -28), v(28, -12), v(18, -13)]);
  return {
    strokes: [
      ...segs(s, M([v(12, -9), v(36, -9), v(36, -7), v(12, -7)]), { width: s.w * 0.8 * f }, true),
      seg(s, T(v(14, -7)), T(v(14, 15)), { width: s.w * 0.7 * f }), seg(s, T(v(34, -7)), T(v(34, 15)), { width: s.w * 0.7 * f }),
      ...segs(s, screen, { width: s.w * 0.8 * f }, true),
      ...segs(s, M([v(28, -28), v(33, -25), v(33, -13), v(28, -12)]), { width: s.w * 0.7 * f }),
      ...segs(s, M([v(22, -12.4), v(21, -9), v(27, -9), v(26, -12.2)]), { width: s.w * 0.6 * f }),
      ...segs(s, M([v(12.6, -9), v(14, -10.4), v(19, -10.4), v(18, -9)]), { width: s.w * 0.6 * f }),
      // lines of text on the screen
      ...[-24, -21.4, -18.8].map((y) => seg(s, T(v(19.6, y)), T(v(19.6, y + 3.2)), { width: s.w * 0.3 * f, alpha: 0.7 })),
    ],
    screen,
  };
}

/**
 * Turing's imitation game: a judge at a terminal on the left, a wall, and
 * behind it two hidden rooms: a person typing above, a machine (a cabinet
 * with tape reels and lamps) below. Wires run from the judge's terminal
 * through the wall to both. Which one is the machine? Parts: wall, judge,
 * human, machine, wires, shade. Recolor `machine` or `human` to reveal.
 */
export const turingTest = define({
  key: "turing-test", category: "mind", tr: "Turing testi", en: "Turing test",
  use: "the imitation game: can a judge tell the machine from the human by conversation alone?",
  parts: ["wall", "judge", "human", "machine", "wires", "shade"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 220);
  const W0 = -12, W1 = -6;
  const wall = fig(
    ...segs(s, [v(W0, -50), v(W0, 50)], { width: s.w * 1 }), ...segs(s, [v(W1, -48), v(W1, 50)], { width: s.w * 1 }),
    ...segs(s, [v(W0, -50), v(W1 + 2, -50), v(W1, -48)], { width: s.w * 0.8 }),
    // floors: one for the judge, two for the hidden rooms
    ...segs(s, [v(-92, 46), v(W0, 46)], { width: s.w * 0.9 }),
    ...segs(s, [v(W1, 46), v(80, 46)], { width: s.w * 0.9 }), ...segs(s, [v(W1, -2), v(80, -2)], { width: s.w * 0.9 }),
    ...segs(s, [v(W1, 0.6), v(80, 0.6)], { width: s.w * 0.5 }),
    ...segs(s, [v(80, -50), v(80, 50)], { width: s.w * 0.6, alpha: 0.6 }),
    ...segs(s, [v(W1, -48), v(80, -48)], { width: s.w * 0.6, alpha: 0.6 }),
  );
  // the judge: bigger, on the left, facing the wall
  const J = tf(-74, 46 - 15 * 1.25, 1.25);
  const jt = typist(s, J, 1.1), jd = terminalDesk(s, J, 1.1);
  const judge = fig(...jt.strokes, ...jd.strokes);
  // the hidden human, upper room
  const H = tf(16, -2.4 - 15 * 0.82, 0.82);
  const ht = typist(s, H, 0.85), hd = terminalDesk(s, H, 0.85);
  const human = fig(...ht.strokes, ...hd.strokes);
  // the hidden machine, lower room: a cabinet with two tape reels, lamps and a teleprinter
  const mx = 20, my = 8;
  const reel = (cx: number, cy: number) => [ring(s, v(cx, cy), 5, { width: s.w * 0.7 }), ring(s, v(cx, cy), 1.2, { width: s.w * 0.5 }),
    ...[0, 1, 2].map((i) => { const a = i * 2.09 + 0.3; return seg(s, v(cx + Math.cos(a) * 1.4, cy + Math.sin(a) * 1.4), v(cx + Math.cos(a) * 4.4, cy + Math.sin(a) * 4.4), { width: s.w * 0.4 }); })];
  const machine = fig(
    ...segs(s, [v(mx, my), v(mx + 26, my), v(mx + 26, 46), v(mx, 46)], { width: s.w * 0.9 }, true),
    ...segs(s, [v(mx, my), v(mx + 5, my - 4), v(mx + 31, my - 4), v(mx + 26, my)], { width: s.w * 0.8 }),
    ...segs(s, [v(mx + 31, my - 4), v(mx + 31, 42), v(mx + 26, 46)], { width: s.w * 0.8 }),
    ...reel(mx + 7, my + 9), ...reel(mx + 19, my + 9),
    ...segs(s, [v(mx + 3, my + 17), v(mx + 23, my + 17), v(mx + 23, my + 19.6), v(mx + 3, my + 19.6)], { width: s.w * 0.5 }, true),
    ...[0, 1, 2, 3, 4].map((i) => ring(s, v(mx + 5 + i * 4, my + 24), 1, { width: s.w * 0.5 })),
    ...[0, 1, 2].map((i) => ring(s, v(mx + 7 + i * 6, my + 30), 1.8, { width: s.w * 0.55 })),
    ...segs(s, [v(mx + 3, my + 35), v(mx + 23, my + 35)], { width: s.w * 0.45 }),
  );
  // wires: from the back of the judge's screen, through the wall, to each room
  const jb = J(v(33, -18));
  const wires = fig(
    stroke(s, [jb, v(jb.x + 6, jb.y + 4), v(W0 - 4, 10), v(W0, 8)], { width: s.w * 0.5 }),
    stroke(s, [v(W1, 8), v(-2, 4), v(4, -6), v(H(v(-2, 0)).x, -10), H(v(14, -8))], { width: s.w * 0.5 }),
    stroke(s, [v(W1, 8), v(0, 12), v(8, 24), v(mx, 26)], { width: s.w * 0.5 }),
  );
  const shade = fig(
    shadeIn(s, insideRect(W0, -50, W1 - W0, 100), [W0, -50, W1 - W0, 100], { tone: 0.85, spacing: 1, angle: -1.2, cross: true }),
    shadeIn(s, insidePoly([v(mx + 26, my), v(mx + 31, my - 4), v(mx + 31, 42), v(mx + 26, 46)]), [mx + 26, my - 4, 5, 50], { tone: 0.8, spacing: 0.9 }),
    shadeIn(s, and(insideRect(mx, my, 26, 38), not(or(insideEllipse(v(mx + 7, my + 9), 5.4, 5.4), insideEllipse(v(mx + 19, my + 9), 5.4, 5.4))), (p) => p.y > my + 20), [mx, my, 26, 38], { tone: (p) => 0.25 + (p.x - mx) / 60, spacing: 1.3 }),
    // the hidden rooms are in shadow, the judge's side is lit
    ...[jt, ht].map((q) => shadeIn(s, or(insidePoly(q.body), insidePoly(q.legs)), [-80, -50, 160, 100], { tone: (p) => 0.35 + (q === jt ? (p.x + 72) / 30 : (p.x - 12) / 26), spacing: 0.95 })),
    shadeIn(s, and(insidePoly(jd.screen)), [-60, -10, 30, 30], { tone: 0.5, spacing: 0.9, angle: 0.3 }),
    shadeIn(s, insideRect(-92, 46, 172, 4), [-92, 46, 172, 4], { tone: 0.5, spacing: 1, angle: -0.7 }),
  );
  return place(c, { wall, judge, human, machine, wires, shade });
});
