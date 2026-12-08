// Demo 3: linked views. A loss landscape in ink, coloured contour lines by height,
// a heavy ball (gradient descent with momentum) that is simulated, not keyframed,
// the loss-vs-step curve drawn on the right in sync, then the camera tips over the
// landscape until it is a contour map: the same thing, seen from above.
import { Scene, surface, path3d, points3d, draw, drawTo, cameraTo, custom, text, opacityTo, axes, palette, ease, contour, Figure3D, blend, v, renderParallel, type V3 } from "../src/index.ts";

const f = (x: number, z: number) => 0.9 * Math.exp(-((x - 1) ** 2 + (z + 0.6) ** 2) / 1.2) - 1.3 * Math.exp(-((x + 0.9) ** 2 + (z - 0.8) ** 2) / 1.6) + 0.06 * (x * x + z * z) + 0.15 * Math.sin(1.7 * x) * Math.cos(1.3 * z);
const s = new Scene({ fps: 30 });
s.camera.base.yaw = -0.75; s.camera.base.pitch = 0.5;
const U = 125, O = v(680, 600);
const land = surface(f, { range: [-3, 3], grid: 14, shade: true, color: palette.faded, width: 1.1 }, U).at(O.x, O.y);

// colour layer: contour lines tinted by height, low = indigo, high = sanguine
const levels = Array.from({ length: 9 }, (_, i) => -1.0 + i * 0.25);
const stops = [palette.indigo, palette.blue, palette.teal, palette.olive, palette.gold, palette.ochre, palette.sanguine];
const ramp = (t: number) => { const k = t * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(k)); return blend(stops[i], stops[i + 1], k - i); };
const iso = new Figure3D(U).at(O.x, O.y);
levels.forEach((lv, i) => {
  for (const c of contour(f, -3, 3, 90, lv)) iso.lines.push({ pts: c.map(([x, z]) => [x, lv + 0.02, z] as V3), width: 2.6, color: ramp(i / (levels.length - 1)), seed: 300 + i });
});
iso.behind(land);

// heavy ball: v <- 0.82 v - 0.09 grad, x <- x + v
const path: V3[] = []; const loss: number[] = [];
let x = 2.4, z = 2.2, vx = 0, vz = 0;
for (let i = 0; i < 70; i++) {
  path.push([x, f(x, z) + 0.04, z]); loss.push(f(x, z));
  const e = 1e-3, gx = (f(x + e, z) - f(x - e, z)) / (2 * e), gz = (f(x, z + e) - f(x, z - e)) / (2 * e);
  vx = 0.82 * vx - 0.09 * gx; vz = 0.82 * vz - 0.09 * gz; x += vx; z += vz;
}
const trail = path3d(path, { color: palette.red, width: 2.6 }, U).at(O.x, O.y).behind(land);
const ball = points3d([path[0]], { r: 9, color: palette.red }, U).at(O.x, O.y);

// right: loss vs step, drawn in step with the ball
const ax = axes(1250, 330, 560, 380, { x: [0, 70], y: [0, 2.3], ticks: 0, seed: 5 });
const curveL = ax.plot((t) => { const i = Math.min(loss.length - 1, Math.floor(t)), u = t - i; return 1.4 + loss[i] + ((loss[Math.min(loss.length - 1, i + 1)] ?? loss[i]) - loss[i]) * u; }, { from: 0, to: 69, samples: 280, color: palette.red, width: 2.4 });
const lab = text("loss", { size: 34, color: palette.faded }).at(1228, 300);
const lab2 = text("step", { size: 34, color: palette.faded }).at(1800, 760);

s.play(draw(land, { duration: 5 }), cameraTo(s.camera, { yaw: -0.35 }, { duration: 5, ease: ease.inOut }));
s.play(draw(iso, { duration: 2.4, ease: ease.inOut }));
s.play(draw(ax, { duration: 1.2 }), draw(lab, { duration: 0.6 }), draw(lab2, { duration: 0.6 }));
s.add(ball, trail, curveL);
const D = 6;
const L = [0]; for (let i = 1; i < path.length; i++) L.push(L[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1], path[i][2] - path[i - 1][2]));
// the ball's clock is the optimiser's step; trail and loss curve follow the same clock
const stepAt = (p: number) => p * (path.length - 1);
s.play(
  custom([ball, trail, curveL], (p) => {
    const k = stepAt(p), i = Math.min(path.length - 2, Math.floor(k)), u = k - i;
    ball.lines[0].pts[0] = [0, 1, 2].map((j) => path[i][j] + (path[i + 1][j] - path[i][j]) * u) as V3;
    trail.state.drawn = (L[i] + (L[i + 1] - L[i]) * u) / L[L.length - 1];
    curveL.state.drawn = k / (path.length - 1);
  }, { duration: D, ease: ease.inOut }),
);
// tip the camera over: the landscape becomes a map
s.play(cameraTo(s.camera, { pitch: 1.5, yaw: 0 }, { duration: 3.5, ease: ease.inOut }), opacityTo(land, 0.3, { duration: 3.5 }));
s.wait(1.5);
if (!process.env.INK_PART) { s.storyboard("out/descent-board.png", 9); console.log("dur", s.duration); }
if (process.argv.includes("--video")) await renderParallel(s, "out/descent.mp4");
