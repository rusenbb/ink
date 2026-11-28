// One folder per reusable drawing, like people/<key>/ for portraits:
//   <INK_DATA>/<kind>/<name>/image.png    the drawing on paper
//                            strokes.json  every stroke in drawing order (loadStrokes() animates it again)
//                            draw.mp4      a few seconds of the pen drawing it (with --video)
//                            entry.json    what it is, the code that makes it, source notes
//   INK_DATA=~/ink-data node --experimental-strip-types examples/items.ts [kind[/name] ...] [--video]
// Kinds: agents, figures, logos. No arguments = everything.
import { execFileSync } from "node:child_process";
import { mkdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  Scene, type Node, Figure, Group, I, matMul, type Mat, v, draw, group, palette, dataDir, saveStrokes,
  agent, reflexAgent, learningAgent, agi, superintelligence, sandbox, occlude, network, logo, logos,
  neuron, robot, dirt, axes, matrix, surface, axes3d, points3d, rng, type V3,
} from "../src/index.ts";

type Item = { title: string; code: string; size: [number, number]; make: () => Node | Promise<Node>; extra?: Record<string, unknown> };

const R = rng(4);
const cloud: V3[] = Array.from({ length: 60 }, () => [1 + R.normal(0.4), 1 + R.normal(0.4), 1 + R.normal(0.4)]);

const items: Record<string, Record<string, Item>> = {
  agents: {
    "reflex-agent": { title: "Simple reflex agent", code: "reflexAgent(v(0, 0), { size: 300 })", size: [900, 900], make: () => reflexAgent(v(0, 40), { seed: 3, size: 300 }) },
    "learning-agent": { title: "Learning agent", code: "learningAgent(v(0, 0), { size: 300 })", size: [900, 900], make: () => learningAgent(v(0, 40), { seed: 4, size: 300 }) },
    agent: { title: "Agent (aligned)", code: "agent(v(0, 0), { size: 300 })", size: [900, 900], make: () => agent(v(0, 60), { seed: 5, size: 300 }) },
    "agent-unaligned": { title: "Agent (unaligned)", code: "agent(v(0, 0), { size: 300, aligned: false })", size: [900, 900], make: () => agent(v(0, 60), { seed: 6, size: 300, aligned: false }) },
    agi: { title: "AGI: one agent for all work", code: "agi(v(0, 0), { size: 420 })", size: [900, 900], make: () => agi(v(0, 20), { seed: 7, size: 420 }) },
    superintelligence: { title: "Superintelligence", code: "superintelligence(v(0, 0), { size: 560 })", size: [900, 900], make: () => superintelligence(v(0, 60), { seed: 8, size: 560 }) },
    "superintelligence-sandbox": {
      title: "Superintelligence in a sandbox", code: "sandbox(v(0, -60), { w: 840, h: 560 }) + superintelligence(v(0, 60), { size: 660 }), occluded by the box", size: [1100, 1000],
      make: () => { const b = sandbox(v(0, 40), { seed: 9, w: 840, h: 560 }); const s = superintelligence(v(0, 160), { seed: 8, size: 660 }); occlude(b, s.inside); return group(b, s); },
    },
  },
  figures: {
    neuron: { title: "Neuron (Cajal style)", code: "neuron({ size: 30, reach: 6, axonLength: 260 })", size: [900, 900], make: () => neuron({ seed: 15, size: 30, reach: 6, axonLength: 260 }).at(0, -60) },
    "robot-vacuum": { title: "Robot vacuum", code: "robot(v(0, 0), 160)", size: [700, 700], make: () => robot(v(0, 0), 160, { seed: 8 }) },
    dirt: { title: "Dirt on the floor", code: "dirt(v(0, 0), 760, 320, { count: 700 })", size: [900, 500], make: () => dirt(v(0, 0), 760, 320, { seed: 9, count: 700 }) },
    network: {
      title: "Neural network [3, 4, 4, 2]", code: "network(v(0, 0), [3, 4, 4, 2], { width: 900, height: 520, r: 34 })", size: [1100, 700],
      make: () => network(v(0, 0), [3, 4, 4, 2], { seed: 3, width: 900, height: 520, r: 34, labels: [["x_1", "x_2", "x_3"], [], [], ["y_1", "y_2"]] }),
    },
    "loss-surface": {
      title: "Loss surface", code: "surface((a, b) => 0.4 * Math.sin(a) * Math.cos(b), { range: [-2.5, 2.5], grid: 16 }, 150)", size: [1200, 820],
      make: () => surface((a, b) => 0.4 * Math.sin(a) * Math.cos(b), { range: [-2.5, 2.5], grid: 16 }, 150).at(0, 40),
    },
    "point-cloud": { title: "Points in 3D", code: "axes3d(1.8, 220) + points3d(cloud, { r: 3.5 }, 220)", size: [900, 800], make: () => group(axes3d(1.8, 220), points3d(cloud, { r: 3.5 }, 220)).at(-40, 130) },
    "axes-plot": {
      title: "Axes with a curve and a vector", code: "axes(-380, -230, 760, 460, { x: [-1, 3], y: [-1, 2] }) + plot + vec", size: [900, 600],
      make: () => { const a = axes(-380, -230, 760, 460, { seed: 10, x: [-1, 3], y: [-1, 2] }); return group(a, a.plot((t) => 0.6 + Math.sin(t * 1.6) * 0.8, { seed: 11 }), a.vec(2, 1.2, { seed: 12, color: palette.red })); },
    },
    "weight-matrix": { title: "Weight matrix", code: "matrix(v(0, 0), [[\"w_{11}\", \"w_{12}\"], [\"w_{21}\", \"w_{22}\"]], { size: 64 })", size: [600, 400], make: () => matrix(v(0, 0), [["w_{11}", "w_{12}"], ["w_{21}", "w_{22}"]], { seed: 13, size: 64, cell: [170, 110] }) },
  },
  logos: Object.fromEntries(Object.entries(logos()).map(([k, e]) => [k, {
    title: e.name, code: `await logo("${k}", { fit: [800, 420] })`, size: [1000, 600] as [number, number],
    make: () => logo(k, { fit: [800, 420] }), extra: { ...e, note: "Trademark of its owner; editorial use only." },
  }])),
};

/** Ink bounds of 2D strokes (labels and 3D are left to the given size). */
function bounds(n: Node, m: Mat = I, b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }) {
  if (n instanceof Figure) for (const s of n.strokes) for (const q of s.pts) {
    const x = m[0] * q.x + m[2] * q.y + m[4], y = m[1] * q.x + m[3] * q.y + m[5];
    b.x0 = Math.min(b.x0, x); b.y0 = Math.min(b.y0, y); b.x1 = Math.max(b.x1, x); b.y1 = Math.max(b.y1, y);
  } else if (n instanceof Group) for (const c of n.items) bounds(c, matMul(m, c.localMatrix()), b);
  return b;
}
const has3D = (n: Node): boolean => n.constructor.name === "Figure3D" || (n instanceof Group && n.items.some(has3D));

const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const video = process.argv.includes("--video");
const want = (kind: string, name: string) => !args.length || args.includes(kind) || args.includes(`${kind}/${name}`);

for (const [kind, list] of Object.entries(items)) {
  for (const [name, it] of Object.entries(list)) {
    if (!want(kind, name)) continue;
    const dir = join(dataDir(), kind, name);
    mkdirSync(dir, { recursive: true });
    const root = group(await it.make());
    root.reset();
    // fit the paper to the drawing: same margin all round, drawing centred
    let [W, H] = it.size, cx = 0, cy = 0;
    if (!has3D(root)) {
      const b = bounds(root), pad = 90;
      W = Math.ceil((b.x1 - b.x0 + 2 * pad) / 2) * 2; H = Math.ceil((b.y1 - b.y0 + 2 * pad) / 2) * 2;
      cx = (b.x0 + b.x1) / 2; cy = (b.y0 + b.y1) / 2;
    }
    const s = new Scene({ width: W, height: H });
    s.add(root.at(W / 2 - cx, H / 2 - cy));
    const img = join(dir, "image.png");
    s.snap(img);
    execFileSync("python3", ["-c", "import sys;from PIL import Image;p=sys.argv[1];Image.open(p).convert('RGB').quantize(64,method=Image.Quantize.MEDIANCUT,dither=Image.Dither.NONE).save(p,optimize=True)", img]);
    root.at(-cx, -cy);
    saveStrokes(group(root), join(dir, "strokes.json"), { name: it.title, size: [W, H] });
    root.at(W / 2 - cx, H / 2 - cy);
    writeFileSync(join(dir, "entry.json"), JSON.stringify({ name, kind, title: it.title, code: it.code, size: [W, H], ...(it.extra ?? {}) }, null, 1));
    let note = "";
    if (video) {
      const vs = new Scene({ width: W, height: H });
      const n = group(await it.make()).at(W / 2 - cx, H / 2 - cy);
      const d = draw(n);
      d.duration = Math.min(8, Math.max(3, d.duration));
      vs.play(d);
      vs.wait(1.2);
      const out = join(dir, "draw.mp4");
      // x264 wants even frame sizes
      let vw = Math.min(W, 960) & ~1;
      while (Math.round((vw * H) / W) % 2) vw -= 2;
      await vs.render(out, { width: vw });
      if (statSync(out).size > 2.8e6) {
        const tmp = out.replace(".mp4", ".big.mp4");
        renameSync(out, tmp);
        const kbps = Math.floor((2.7e6 * 8) / vs.duration / 1000);
        execFileSync("ffmpeg", ["-y", "-v", "error", "-i", tmp, "-c:v", "libx264", "-b:v", `${kbps}k`, "-maxrate", `${kbps}k`, "-bufsize", `${2 * kbps}k`, "-pix_fmt", "yuv420p", "-movflags", "+faststart", out]);
        execFileSync("rm", [tmp]);
      }
      note = ` ${Math.round(statSync(out).size / 1e3)} kB video`;
    }
    console.log(`${kind}/${name}${note}`);
  }
}
