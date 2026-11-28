// Objects for minds: intelligence, perception, and the question "what is a mind?".
// People, a brain, the senses, the idea, and the classic thought experiments
// (the machine behind the curtain, the Chinese room, the Turing test).
import {
  type Kit, type ObjOpts, type Stroke, type Vec, Figure, and, blot, closedStroke, define, ellipse, ellipsePts, fig,
  groundShadow, insideEllipse, insidePoly, insideRect, lit, not, palette, place, ring, scale, seg, segs, shadeIn, stroke, v,
} from "./kit.ts";

// ---------------------------------------------------------------- local helpers

type Pred = (p: Vec) => boolean;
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
 * A human head in profile, facing right: forehead, nose, lips, chin, ear and
 * neck, with what is inside the skull shown through a cutaway. `inside`:
 * "brain" (default: a small brain), "gears" (a mechanism), "empty" (a plain
 * silhouette outline). Parts: profile, ear, inner, shade.
 */
export const headProfile = define({
  key: "head-profile", category: "mind", tr: "profilden baş", en: "head in profile",
  use: "what goes on inside a head: brain, mechanism, or nothing; thinking, perception",
  parts: ["profile", "ear", "shade", "inner"],
}, (c: Vec, o: ObjOpts & { inside?: "brain" | "gears" | "empty" } = {}) => {
  const s = scale(o, 260);
  const ins = o.inside ?? "brain";
  // face on the right; back of the head on the left
  const face = [
    v(-18, 50), v(-20, 36), v(-26, 22), v(-32, 6), v(-35, -10), v(-33, -26), v(-25, -40), v(-12, -48), v(4, -50), v(18, -46), v(27, -36),
    v(30, -24), v(30.6, -16), v(29.6, -12), v(31.6, -9), v(36.2, 0.4), v(36.6, 2.4), v(32.2, 3.6), v(31.6, 5.4),
    v(33.6, 7.4), v(32.4, 9.6), v(33.2, 11.6), v(31.4, 14.8), v(30.4, 18.6), v(28.6, 21.6), v(22.6, 23), v(16, 24), v(12, 28), v(12, 36), v(13.6, 50),
  ];
  const profile = fig(stroke(s, face),
    stroke(s, [v(23.4, -14.8), v(25.6, -15.4), v(27.4, -14.4)], { width: s.w * 0.55 }),
    stroke(s, [v(21.6, -9.6), v(24.4, -10.6), v(27, -9.6)], { width: s.w * 0.7 }),
    ...blot(s, v(25.8, -10.2), 0.7),
    stroke(s, [v(30.6, 0.6), v(29.4, 1.8), v(31, 3)], { width: s.w * 0.5 }),
    stroke(s, [v(31.4, 9.4), v(29.6, 9.6)], { width: s.w * 0.5 }),
    stroke(s, [v(15, 28), v(20, 24)], { width: s.w * 0.4, alpha: 0.6 }),
  );
  const E = (ps: Vec[]) => ps.map((p) => v(p.x - 7, p.y + 2));
  const ear = fig(
    stroke(s, E([v(-4, -8), v(-2, -14), v(3, -14.6), v(6.4, -10), v(6.6, -2), v(4, 4), v(2.2, 9), v(-1.4, 10.4), v(-3.4, 7.4)]), { width: s.w * 0.8 }),
    stroke(s, E([v(-1, -9), v(2.6, -10), v(4, -5), v(2, 0), v(1.6, 4)]), { width: s.w * 0.5 }),
    stroke(s, E([v(-3, -2), v(-0.4, -2.6), v(0.6, 0.6)]), { width: s.w * 0.5 }),
    shadeIn(s, insidePoly(E([v(-2.6, -9), v(2.6, -10), v(4, -5), v(2, 0), v(1.6, 4), v(-1, 3), v(-3, -2)])), [-12, -12, 12, 18], { tone: 0.7, spacing: 0.8 }),
  );
  const T = (p: Vec) => v(-2 + p.x * 0.37, -24 + p.y * 0.37);
  const cerB = cerebrum.map(T);
  const brainR = ins === "brain" ? insidePoly(cerB) : () => false;
  const faceR = insidePoly([...face, v(-18, 50)]);
  const shade = fig(
    shadeIn(s, and(faceR, not(brainR), (p) => p.x < -6 && p.y > -30 || p.y > 18 && p.x < 14), [-36, -40, 52, 92], { tone: (p) => 0.25 + (-6 - p.x) / 40 + (p.y > 20 ? 0.25 : 0), spacing: 1.3 }),
    shadeIn(s, and(faceR, (p) => p.x > 20 && p.y > -6 && p.y < 22), [18, -6, 18, 30], { tone: (p) => (p.y + 6) / 40 + 0.15, spacing: 1.1 }),
    shadeIn(s, and(faceR, (p) => p.y > 23 && p.x > 4), [4, 23, 12, 28], { tone: 0.85, spacing: 1, cross: true }),
  );
  let inner: Figure;
  if (ins === "empty") inner = fig();
  else if (ins === "gears") {
    inner = fig(
      gear(s, v(-10, -26), 11, 12, { spokes: 4 }),
      gear(s, v(8.2, -32), 7.4, 9, { phase: 0.2, spokes: 3 }),
      gear(s, v(10, -21), 4.6, 7, { phase: 0.1 }),
    );
  } else {
    // a small brain inside the cutaway, its outline seated in the skull
    const cer = cerB;
    const inC = insidePoly(cer);
    const inner2 = and(inC, (p) => cer.every((q) => Math.hypot(p.x - q.x, p.y - q.y) > 1.4));
    inner = fig(
      closedStroke(s, cer, { width: s.w * 0.85 }),
      ...gyri(s, inner2, [-24, -42, 44, 30], 5.6, { width: 0.4 }),
      stroke(s, [v(-30, 6), v(-20, 2), v(-6, -4), v(6, -10), v(14, -14)].map(T), { width: s.w * 0.6, color: o.accent }),
      stroke(s, [v(22, 17), v(26, 27), v(34, 33), v(46, 33), v(54, 26), v(55, 17)].map(T), { width: s.w * 0.6 }),
      stroke(s, [v(8, 21), v(10, 34), v(12, 46)].map(T), { width: s.w * 0.55 }),
      stroke(s, [v(20, 18), v(19, 34), v(20, 46)].map(T), { width: s.w * 0.55 }),
      shadeIn(s, and(inC, (p) => p.x + p.y > -24), [-24, -42, 44, 30], { tone: lit(v(-8, -32), 20), spacing: 0.9 }),
    );
  }
  return place(c, { profile, ear, shade, inner });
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
  const dy = 10;
  const T = (ps: Vec[]) => ps.map((p) => v(p.x, p.y + dy));
  const up = T([v(-64, 2), v(-50, -12), v(-30, -26), v(-5, -32), v(22, -28), v(46, -16), v(62, -2), v(66, 2)]);
  const low = T([v(-64, 2), v(-48, 12), v(-26, 20), v(0, 23), v(26, 19), v(48, 11), v(66, 2)]);
  const open = insidePoly([...up, ...low.slice().reverse()]);
  const ic = v(2 + (o.look ?? 0) * 22, -4 + dy), ir = 24;
  const inIris = and(open, insideEllipse(ic, ir, ir));
  const lids = fig(
    stroke(s, up, { width: s.w * 1.3 }), stroke(s, low, { width: s.w * 0.9 }),
    stroke(s, T([v(-58, 5), v(-48, 7), v(-42, 10)]), { width: s.w * 0.5 }),
    stroke(s, T([v(-64, 2), v(-60, -1), v(-56, 3), v(-60, 6), v(-64, 2)]), { width: s.w * 0.5 }),
    stroke(s, T([v(-52, -18), v(-34, -36), v(-6, -44), v(24, -40), v(48, -26), v(60, -12)]), { width: s.w * 0.7 }),
    stroke(s, T([v(-50, 18), v(-26, 28), v(0, 31), v(28, 27), v(50, 16)]), { width: s.w * 0.35, alpha: 0.55 }),
  );
  const browHairs: Stroke[] = [];
  for (let i = 0; i < 46; i++) {
    const t = i / 45;
    const x = -70 + t * 136;
    const yb = -60 + Math.pow((t - 0.42) * 2.1, 2) * 9 + dy;
    const ang = -0.5 + t * 0.85;
    const L = 9 + Math.sin(t * Math.PI) * 6;
    const p0 = v(x + s.R.range(-1, 1), yb + s.R.range(0, 4));
    browHairs.push(stroke(s, [p0, v(p0.x + Math.cos(ang) * L * 0.5, p0.y - 2 + Math.sin(ang) * L * 0.2), v(p0.x + Math.cos(ang) * L, p0.y - 1 + Math.sin(ang) * L * 0.4)], { width: s.w * 0.55 }));
  }
  const brow = fig(...browHairs);
  // iris: a circle clipped by the lids, radial fibres, a darker limbal ring
  const circ = ellipsePts(ic, ir, ir, 0, Math.PI * 2, 90);
  const irisRing = hide(s, fig(stroke(s, circ, { width: s.w * 0.9 })), not(open));
  const fibres: Stroke[] = [];
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2 + s.R.range(-0.04, 0.04);
    const r0 = 10.5 + s.R.range(0, 2), r1 = ir - s.R.range(1, 5);
    fibres.push(stroke(s, [v(ic.x + Math.cos(a) * r0, ic.y + Math.sin(a) * r0), v(ic.x + Math.cos(a + 0.05) * (r0 + r1) / 2, ic.y + Math.sin(a + 0.05) * (r0 + r1) / 2), v(ic.x + Math.cos(a) * r1, ic.y + Math.sin(a) * r1)], { width: s.w * 0.32, alpha: 0.8 }));
  }
  const hl = v(ic.x - 8, ic.y - 8);
  const notHl = not(insideEllipse(hl, 4.2, 3.6));
  const iris = fig(irisRing,
    hide(s, fig(...fibres), or(not(open), not(notHl))),
    hide(s, fig(stroke(s, ellipsePts(ic, ir - 1.6, ir - 1.6, 0, Math.PI * 2, 80), { width: s.w * 0.7, alpha: 0.8 })), or(not(open), not(notHl))),
    hide(s, fig(stroke(s, ellipsePts(ic, 13, 13, 0, Math.PI * 2, 60), { width: s.w * 0.4, alpha: 0.7 })), or(not(open), not(notHl))),
  );
  const pupil = fig(hide(s, fig(...blot(s, ic, 9.5)), not(notHl)), ellipse(s, hl, 4.2, 3.6, { width: s.w * 0.35, alpha: 0.6 }));
  // lashes: curved up and out along the upper lid, short and down below
  const lash: Stroke[] = [];
  const along = (line: Vec[], t: number) => { const f = t * (line.length - 1), i = Math.min(line.length - 2, Math.floor(f)); const u = f - i; return v(line[i].x + (line[i + 1].x - line[i].x) * u, line[i].y + (line[i + 1].y - line[i].y) * u); };
  for (let i = 0; i < 40; i++) {
    const t = 0.1 + (i / 39) * 0.85 + s.R.range(-0.01, 0.01);
    const p = along(up, t);
    const out = (t - 0.5) * 1.6;
    const L = 9 + Math.sin(t * Math.PI) * 7 + s.R.range(-1.5, 1.5);
    lash.push(stroke(s, [p, v(p.x + out * L * 0.3, p.y - L * 0.6), v(p.x + out * L * 0.75 + 2, p.y - L * 0.95)], { width: s.w * 0.55, taper: [0.02, 0.6] }));
  }
  for (let i = 0; i < 22; i++) {
    const t = 0.25 + (i / 21) * 0.65;
    const p = along(low, t);
    const L = 4 + Math.sin(t * Math.PI) * 3;
    lash.push(stroke(s, [p, v(p.x + (t - 0.5) * 4, p.y + L)], { width: s.w * 0.4, taper: [0.02, 0.6], alpha: 0.8 }));
  }
  const lashes = fig(...lash);
  const shade = fig(
    // shadow of the upper lid on the eyeball
    shadeIn(s, and(open, (p) => p.y < -18 + dy + Math.abs(p.x) * 0.08 || p.x > 40, notHl), [-64, -34 + dy, 130, 58], { tone: (p) => 0.6 - (p.y + 22 - dy) / 30 + Math.max(0, p.x - 30) / 50, spacing: 1.3, angle: -0.4 }),
    shadeIn(s, and(inIris, notHl), [ic.x - ir, ic.y - ir, 2 * ir, 2 * ir], { tone: (p) => 0.35 + ((p.x - ic.x) + (p.y - ic.y)) / 60, spacing: 1.2, angle: 0.9 }),
    // the fold of the lid and the corner of the orbit
    shadeIn(s, insidePoly(T([v(-50, -14), v(-30, -30), v(-6, -35), v(22, -31), v(48, -19), v(58, -10), v(60, -12), v(48, -26), v(24, -40), v(-6, -44), v(-34, -36), v(-52, -18)])), [-52, -44 + dy, 112, 34], { tone: (p) => 0.35 + (p.x + 50) / 160, spacing: 1.4, angle: -0.9 }),
    shadeIn(s, insidePoly(T([v(48, 11), v(66, 2), v(72, -8), v(74, 10), v(56, 22), v(40, 22)])), [40, -8 + dy, 34, 32], { tone: 0.5, spacing: 1.6 }),
  );
  return place(c, { lids, brow, iris, lashes, shade, pupil });
});

/**
 * A human ear, left side: helix and its rolled rim, the antihelix with its
 * two crura, the dark bowl of the concha, tragus, antitragus and lobe.
 * Parts: helix, folds, shade, canal.
 */
export const ear = define({
  key: "ear", category: "mind", tr: "kulak", en: "ear",
  use: "hearing, listening, audio input, perception",
  parts: ["helix", "folds", "shade", "canal"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 200);
  const outer = [v(-16, -26), v(-14, -38), v(-4, -47), v(10, -49), v(24, -42), v(31, -28), v(31, -10), v(27, 6), v(19, 20), v(16, 32), v(14, 42), v(6, 49), v(-4, 48), v(-9, 40), v(-10, 30), v(-13, 22)];
  const rim = [v(-10, -30), v(-6, -39), v(6, -43), v(18, -38), v(24, -26), v(24.6, -10), v(21, 4), v(14, 16), v(10, 24)];
  const antiStem = [v(1, 26), v(7, 18), v(12, 6), v(14, -6), v(13, -16)];
  const supCrus = [v(13, -16), v(12, -26), v(6, -34)];
  const infCrus = [v(13, -16), v(6, -18), v(-4, -20)];
  const crusHelix = [v(-16, -14), v(-10, -16), v(-4, -14), v(2, -10)];
  const concha = [v(-12, -10), v(-4, -12), v(4, -6), v(9, 4), v(6, 14), v(0, 22), v(-8, 22), v(-12, 14)];
  const tragus = [v(-13, 22), v(-12, 14), v(-17, 10), v(-17, 2), v(-13, -2), v(-14, -8), v(-16, -14)];
  const antitragus = [v(-4, 30), v(-2, 24), v(2, 22), v(5, 24)];
  const helix = fig(stroke(s, outer, { width: s.w * 1.1 }), stroke(s, tragus, { width: s.w * 0.9 }), stroke(s, [v(-16, -26), v(-17, -20), v(-16, -14)], { width: s.w * 0.9 }));
  const folds = fig(
    stroke(s, rim, { width: s.w * 0.8 }), stroke(s, antiStem), stroke(s, supCrus, { width: s.w * 0.8 }), stroke(s, infCrus, { width: s.w * 0.8 }),
    stroke(s, crusHelix, { width: s.w * 0.8 }), stroke(s, antitragus, { width: s.w * 0.8 }),
    stroke(s, [v(4, 26), v(8, 30), v(10, 38)], { width: s.w * 0.4, alpha: 0.6 }),
  );
  const canal = fig(...blot(s, v(-9.4, 5.4), 2.2));
  const shade = fig(
    shadeIn(s, insidePoly(concha), [-14, -14, 24, 38], { tone: (p) => 0.55 + (p.x + 12) / 40, spacing: 1, cross: true }),
    // the groove between rim and antihelix (scapha)
    shadeIn(s, and(insidePoly([...rim, ...antiStem.slice().reverse(), ...supCrus.slice(1), v(-6, -39)])), [-10, -44, 36, 70], { tone: (p) => 0.35 + (p.y + 30) / 90, spacing: 1.1 }),
    shadeIn(s, insidePoly([...supCrus, ...infCrus.slice(1).reverse()].concat([v(-4, -20), v(-6, -26), v(0, -32)])), [-6, -34, 20, 20], { tone: 0.55, spacing: 1.1 }),
    shadeIn(s, and(insidePoly(outer), (p) => p.x > 4 && p.y > 26), [4, 24, 14, 26], { tone: (p) => 0.3 + (p.y - 26) / 40, spacing: 1.2 }),
    shadeIn(s, insidePoly([...outer.slice(5, 9), ...rim.slice(5, 9).reverse()]), [14, -28, 18, 50], { tone: 0.65, spacing: 1 }),
  );
  return place(c, { helix, folds, shade, canal });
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
 * Parts: room, slots, furniture, person, book, cardIn, cardOut, shade.
 * Options: `question`, `answer` (strings of the hanzi 你好吗我是很人).
 */
export const chineseRoom = define({
  key: "chinese-room", category: "mind", tr: "Çince odası", en: "Chinese room",
  use: "Searle's Chinese room: symbol manipulation without understanding; does the system understand?",
  parts: ["room", "slots", "furniture", "book", "person", "cardIn", "cardOut", "shade"],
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
  // the man inside, behind the desk, bent over the book
  const PS = (p: Vec) => v(p.x * 1.35, 9.6 + (p.y - 9.6) * 1.35);
  const headC = PS(v(0, -4.6));
  const person = fig(
    ellipse(s, headC, 3.8 * 1.35, 4.6 * 1.35, { width: s.w * 0.75 }),
    stroke(s, [PS(v(-3.8, -5.4)), PS(v(-3, -8.4)), PS(v(0, -9.4)), PS(v(3, -8.4)), PS(v(3.8, -5.4))], { width: s.w * 0.5 }),
    stroke(s, [PS(v(-2, -4.4)), PS(v(-0.8, -4.2))], { width: s.w * 0.35 }), stroke(s, [PS(v(0.8, -4.2)), PS(v(2, -4.4))], { width: s.w * 0.35 }),
    seg(s, PS(v(-1.6, -0.2)), PS(v(-1.8, 1.4)), { width: s.w * 0.5 }), seg(s, PS(v(1.6, -0.2)), PS(v(1.8, 1.4)), { width: s.w * 0.5 }),
    stroke(s, [PS(v(-1.8, 1.4)), PS(v(-6, 2)), PS(v(-9, 3.6)), PS(v(-10, 7.4))], { width: s.w * 0.7 }),
    stroke(s, [PS(v(1.8, 1.4)), PS(v(6, 2)), PS(v(9, 3.6)), PS(v(10, 7.4))], { width: s.w * 0.7 }),
    stroke(s, [PS(v(-6.4, 4.4)), PS(v(-6, 7.6)), PS(v(-4, 9.4))], { width: s.w * 0.6 }),
    stroke(s, [PS(v(6.4, 4.4)), PS(v(6, 7.6)), PS(v(4, 9.4))], { width: s.w * 0.6 }),
    ellipse(s, PS(v(-3.4, 9.6)), 1.9, 1.2, { width: s.w * 0.5 }), ellipse(s, PS(v(3.4, 9.6)), 1.9, 1.2, { width: s.w * 0.5 }),
  );
  const q = o.question ?? "你好吗", a = o.answer ?? "我很好";
  const cin = hanziCard(s, q, F.x0 - 8 - cardW([...q].length, 13), -18, 13, -0.08);
  const cout = hanziCard(s, a, F.x1 + 8, -18, 13, 0.08);
  const arrowTo = (a0: Vec, b0: Vec) => [stroke(s, [a0, v((a0.x + b0.x) / 2, (a0.y + b0.y) / 2 - 2), b0], { width: s.w * 0.55 }),
    seg(s, b0, v(b0.x - Math.sign(b0.x - a0.x) * 2.2, b0.y - 1.6), { width: s.w * 0.55 }), seg(s, b0, v(b0.x - Math.sign(b0.x - a0.x) * 2.2, b0.y + 1.4), { width: s.w * 0.55 })];
  const cardIn = fig(...cin.outline, ...cin.glyphs, ...arrowTo(v(F.x0 - 10, -1), v(F.x0 + 4, -1)));
  const cardOut = fig(...cout.outline, ...cout.glyphs, ...arrowTo(v(F.x1 - 4, -1), v(F.x1 + 10, -1)));
  const personR = or(insideEllipse(headC, 5.6, 6.6), insidePoly([v(-10.4, 8), v(-9, 3.4), v(-1.8, 1), v(1.8, 1), v(9, 3.4), v(10.4, 8)].map(PS)));
  const deskR = insidePoly([v(-19.4, 6.6), v(19.4, 6.6), v(19.4, 31), v(-19.4, 31)]);
  const shade = fig(
    // back wall: an even, quiet tone; side walls darker toward the back; ceiling
    shadeIn(s, and(insideRect(B.x0, B.y0, B.x1 - B.x0, B.y1 - B.y0), not(personR), not(deskR), not(insideRect(-6, -25, 12, 8))), [B.x0, B.y0, B.x1 - B.x0, B.y1 - B.y0], { tone: 0.3, spacing: 1.7, angle: -1.2 }),
    shadeIn(s, and(insidePoly([v(F.x1, F.y0), v(B.x1, B.y0), v(B.x1, B.y1), v(F.x1, F.y1)]), not(insidePoly(slotR)), not(insideRect(23, 24, 14, 17))), [B.x1, F.y0, F.x1 - B.x1, F.y1 - F.y0], { tone: (p) => 0.4 + (F.x1 - p.x) / 40, spacing: 1.4, angle: -1.75 }),
    shadeIn(s, and(insidePoly([v(F.x0, F.y0), v(B.x0, B.y0), v(B.x0, B.y1), v(F.x0, F.y1)]), not(insidePoly(slotL))), [F.x0, F.y0, B.x0 - F.x0, F.y1 - F.y0], { tone: (p) => 0.15 + (p.x - F.x0) / 50, spacing: 1.5, angle: -1.4 }),
    shadeIn(s, insidePoly([v(F.x0, F.y0), v(F.x1, F.y0), v(B.x1, B.y0), v(B.x0, B.y0)]), [F.x0, F.y0, F.x1 - F.x0, B.y0 - F.y0], { tone: (p) => 0.25 + (p.y - F.y0) / 40, spacing: 1.6, angle: 0.1 }),
    // under the desk, the desk's front, the man's shadowed side
    shadeIn(s, insideRect(-17.6, 14.4, 35.2, 12), [-18, 14, 36, 13], { tone: (p) => 0.75 - (p.y - 14) / 30, spacing: 1, angle: -0.6 }),
    shadeIn(s, insideRect(-19, 12, 38, 2.4), [-19, 12, 38, 2.4], { tone: 0.8, spacing: 0.7, angle: 1.4 }),
    shadeIn(s, and(personR, (p) => p.x > 2 && p.y < 6.4), [0, -18, 15, 26], { tone: 0.55, spacing: 0.8 }),
    // the frame's cut edge, solid
    shadeIn(s, and(insideRect(F.x0 - 4, F.y0 - 4, F.x1 - F.x0 + 8, F.y1 - F.y0 + 7), not(insideRect(F.x0, F.y0, F.x1 - F.x0, F.y1 - F.y0))), [F.x0 - 4, F.y0 - 4, F.x1 - F.x0 + 8, F.y1 - F.y0 + 8], { tone: 1, spacing: 0.9 }),
  );
  return place(c, { room, slots, furniture, book, person, cardIn, cardOut, shade });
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
