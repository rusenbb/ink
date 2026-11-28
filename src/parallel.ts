// Render a long scene on every core: the script is run again in N worker
// processes, each renders its own slice of frames, and the slices are joined
// without re-encoding. Every frame is a pure function of time, so the slices
// are exactly the frames a single render would make.
//
//   await renderParallel(s, "out/transformer.mp4");      // instead of s.render(...)
import { spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { Scene } from "./scene.ts";

const run = (cmd: string, args: string[], env?: NodeJS.ProcessEnv) =>
  new Promise<void>((res, rej) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "inherit", "inherit"], env: env ?? process.env });
    p.on("close", (c) => (c === 0 ? res() : rej(new Error(`${cmd} exited ${c}`))));
  });

async function slice(s: Scene, path: string, a: number, b: number, W: number, fps: number) {
  const H = Math.round((W * s.height) / s.width);
  const T = s.duration;
  const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-r", String(fps), "-i", "-",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "16", "-preset", "medium", path], { stdio: ["pipe", "inherit", "inherit"] });
  const done = new Promise<void>((res, rej) => ff.on("close", (c) => (c === 0 ? res() : rej(new Error(`ffmpeg exited ${c}`)))));
  for (let i = a; i < b; i++) {
    const cv = s.frame(Math.min(T, i / fps), W);
    const px = Buffer.from((cv as unknown as { data(): Buffer }).data());
    if (!ff.stdin.write(px)) await new Promise((r) => ff.stdin.once("drain", r));
  }
  ff.stdin.end();
  await done;
}

/** Like scene.render(path) for .mp4, split over `workers` processes (default: all cores). */
export async function renderParallel(s: Scene, path: string, o: { workers?: number; width?: number; fps?: number; tail?: number } = {}) {
  const W = o.width ?? s.width, fps = o.fps ?? s.fps;
  const F = Math.ceil((s.duration + (o.tail ?? 0)) * fps) + 1;
  const part = process.env.INK_PART; // "k/n" in a worker
  if (part) {
    const [k, n] = part.split("/").map(Number);
    await slice(s, process.env.INK_PART_PATH!, Math.floor((k * F) / n), Math.floor(((k + 1) * F) / n), W, fps);
    process.exit(0);
  }
  const n = Math.max(1, Math.min(o.workers ?? cpus().length, 16));
  const out = resolve(path);
  const tmp = join(dirname(out), `.parts-${process.pid}`);
  mkdirSync(tmp, { recursive: true });
  const t0 = Date.now();
  const parts = Array.from({ length: n }, (_, k) => join(tmp, `part-${k}.mp4`));
  await Promise.all(parts.map((p, k) => run(process.execPath, [...process.execArgv, ...process.argv.slice(1)], { ...process.env, INK_PART: `${k}/${n}`, INK_PART_PATH: p })));
  writeFileSync(join(tmp, "list.txt"), parts.map((p) => `file '${p}'`).join("\n"));
  await run("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", join(tmp, "list.txt"), "-c", "copy", "-movflags", "+faststart", out]);
  rmSync(tmp, { recursive: true, force: true });
  console.error(`ink: ${F} frames on ${n} workers in ${((Date.now() - t0) / 1000).toFixed(0)} s -> ${path}`);
  return path;
}
