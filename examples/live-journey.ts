// Demo 1: one notebook page, the camera travels; an object is carried and becomes the next one.
// Hourglass drains (its sand is the moving part) -> it travels along a pen thread to the next
// station and morphs into a clock -> the clock's hands sweep back -> the camera pulls out and the
// whole page is the map of what was said.
import { Scene, object, draw, morph, cameraTo, curve, ease, palette, v, liveObject, set, fadeIn, renderParallel } from "../src/index.ts";

const s = new Scene({ fps: 30 });
const A = v(960, 560), B = v(3100, 980), C = v(4900, 420);

const die = object("die", v(640, 640), { size: 190, seed: 3, value: 5 } as any);
const hg = liveObject("hourglass", { fill: 0.05 }, { size: 360, seed: 5 }).at(A.x, A.y);
s.play(draw(die, { duration: 1.4 }));
s.play(draw(hg, { duration: 2.2, ease: ease.pen }));
s.play(set(hg, { fill: 0.95 }, { duration: 2.6, ease: ease.inOut }));

// the carry: the hourglass rides a pen line to the next station (the camera follows), then the
// pen lifts it off and draws the clock in its place
import { spline, moveAlong, undraw } from "../src/index.ts";
const route = spline([A, v(1700, 470), v(2350, 930), B], 4);
const ground = curve(route.map((p) => v(p.x, p.y + 182)), { width: 2.2, color: palette.faded });
s.play(
  draw(ground, { duration: 3.4, ease: ease.inOut }),
  moveAlong(hg, route, { duration: 3.4, ease: ease.inOut }),
  cameraTo(s.camera, { cx: B.x + 160, cy: B.y - 40 }, { duration: 3.6, ease: ease.inOut }),
);
const clock = liveObject("clock", { time: [10, 10] }, { size: 380, seed: 9 }).at(B.x, B.y);
s.play(undraw(hg, { duration: 0.7 }));
s.play(draw(clock, { duration: 1.4, ease: ease.pen }));
// rewind: the hands sweep back, the minute hand doing most of the travel
s.play(set(clock, { time: [7, 40] }, { duration: 2.6, ease: ease.inOut }));
const man = object("human-figure", v(B.x + 400, B.y + 20), { size: 420, seed: 2 });
s.play(draw(man, { duration: 2.0, ease: ease.pen }));

// on to a third station, then pull out: the page is the summary
const thread2 = curve(spline([v(B.x, B.y + 182), v(3700, 1170), v(4200, 760), v(C.x, C.y + 192)], 4), { width: 2.2, color: palette.faded });
const scale = object("balance-scale", C, { size: 380, seed: 4, tilt: 0.12 } as any);
s.play(draw(thread2, { duration: 2.2, ease: ease.inOut }), cameraTo(s.camera, { cx: C.x - 100, cy: C.y + 40 }, { duration: 2.4, ease: ease.inOut }));
s.play(draw(scale, { duration: 1.8, ease: ease.pen }));
s.wait(0.4);
s.play(cameraTo(s.camera, { cx: 2850, cy: 700, zoom: 0.36 }, { duration: 3.2, ease: ease.inOut }));
s.wait(1.5);

if (!process.env.INK_PART) { s.storyboard("out/journey-board.png", 8); console.log("dur", s.duration); }
if (process.argv.includes("--video")) await renderParallel(s, "out/journey.mp4");
if (process.argv.includes("--mid")) { s.snap("out/journey-mid.png", { time: 7.9, width: 960 }); }
