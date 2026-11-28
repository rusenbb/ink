// Objects for search and planning: trees of choices, mazes, maps, boards and
// the instruments of looking (compass, glass, telescope, lantern).
import {
  type Kit, type ObjOpts, type Stroke, type Vec, Figure, Group, and, blot, closedStroke, define, ellipse, ellipsePts, fig,
  groundShadow, insideEllipse, insidePoly, lit, not, place, ring, scale, seg, segs, shadeIn, stroke, v,
} from "./kit.ts";
import { pen } from "../stroke.ts";
import { inPoly, spline } from "../geom.ts";

// ---------------------------------------------------------------- local helpers

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
/** design point -> scene point for an object centred on c */
const toScene = (c: Vec, s: Kit) => (p: Vec) => v(c.x + p.x * s.k, c.y + p.y * s.k);
/** A ruled polyline through design points with sharp corners, in one stroke. */
const poly = (s: Kit, pts: Vec[], o: { width?: number; alpha?: number; color?: string } = {}): Stroke =>
  pen(pts.map((p) => s.P(p.x, p.y)), { width: s.w, wobble: 0.3, taper: [0.02, 0.06], color: s.o.color, ...o, seed: s.n() });
/** Cut away the parts of strokes (local px) that fall where `hide` (design units) is true. */
function cut(s: Kit, strokes: Stroke[], hide: (p: Vec) => boolean): Stroke[] {
  const out: Stroke[] = [];
  for (const st of strokes) {
    let run: Stroke["pts"] = [];
    const flush = () => { if (run.length > 2) out.push({ ...st, pts: run }); run = []; };
    for (const q of st.pts) { if (hide(v(q.x / s.k, q.y / s.k))) flush(); else run.push(q); }
    flush();
  }
  return out;
}
const strokesOf = (...xs: (Stroke | Stroke[] | Figure)[]) => xs.flatMap((x) => (x instanceof Figure ? x.strokes : x));
/** Dashes along a design-space path. */
function dashes(s: Kit, path: Vec[], dash: number, gap: number, o: { width?: number; alpha?: number; color?: string } = {}): Stroke[] {
  const pts = spline(path, 0.4);
  const out: Stroke[] = [];
  let acc = 0, on = true, run: Vec[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    acc += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (on) run.push(pts[i]);
    if (acc >= (on ? dash : gap)) {
      if (on && run.length > 1) out.push(pen(run.map((p) => s.P(p.x, p.y)), { width: s.w * 0.8, wobble: 0.15, taper: [0.1, 0.2], color: s.o.color, ...o, seed: s.n() }));
      on = !on; acc = 0; run = [pts[i]];
    }
  }
  if (on && run.length > 1) out.push(pen(run.map((p) => s.P(p.x, p.y)), { width: s.w * 0.8, wobble: 0.15, color: s.o.color, ...o, seed: s.n() }));
  return out;
}
/** A small tuft of grass at a design point, `h` tall. */
const tuft = (s: Kit, p: Vec, h: number) => [-0.5, -0.15, 0.2, 0.55].map((a, i) =>
  stroke(s, [v(p.x + a * h * 0.4, p.y), v(p.x + a * h * 0.6 + (i % 2 ? 0.3 : -0.3) * h * 0.2, p.y - h * 0.6), v(p.x + a * h * 1.1, p.y - h * (0.8 + (i % 2) * 0.25))], { width: s.w * 0.45, taper: [0.05, 0.6] }));

/**
 * Projection of a flat rectangular board seen from the front and above:
 * u in -1..1 across, t in 0..1 from the near edge to the far edge.
 * Returns the map, its inverse and the foreshortening factor at depth t.
 */
function boardView(cx: number, yNear: number, yFar: number, wNear: number, wFar: number) {
  const r = wNear / wFar;
  const z = (t: number) => 1 + t * (r - 1);
  const at = (u: number, t: number): Vec => v(cx + (u * wNear) / 2 / z(t), yNear + ((yFar - yNear) * (1 - 1 / z(t))) / (1 - 1 / r));
  const inv = (p: Vec) => {
    const iz = 1 - ((p.y - yNear) / (yFar - yNear)) * (1 - 1 / r);
    const zz = 1 / iz;
    return { u: ((p.x - cx) * zz * 2) / wNear, t: (zz - 1) / (r - 1) };
  };
  return { at, inv, k: (t: number) => 1 / z(t) };
}

// ================================================================ decision tree

type TreeNode = { at: Vec; kind: "decision" | "chance" | "leaf"; depth: number; parent: number; children: number[] };

/**
 * A decision tree drawn left to right, as in decision analysis: decision
 * nodes are squares, chance nodes are circles (they alternate by depth),
 * leaves are small triangles with a hatched payoff bar whose length is the
 * payoff. Options: `depth` (default 3), `branching` (default 2), `payoffs`
 * (0..1, one per leaf; seeded if absent).
 * Handles: `nodes` ({at (scene), kind, depth, parent, children}), `edges`
 * ({from, to, fig}: recolor `edges[i].fig` to light a path), `pathTo(i)`
 * (node indices root..i), `edgesTo(i)` (the edge Figures on that path),
 * `payoffs`, `leaves` (node indices of the leaves).
 * Parts: links (one Figure per edge), decisions, chances, ends, bars, shade.
 */
export const decisionTree = define({
  key: "decision-tree", category: "search", tr: "karar ağacı", en: "decision tree",
  use: "decision analysis, expectimax, choosing under uncertainty, game trees",
  parts: ["links", "decisions", "chances", "ends", "bars", "shade"],
}, (c: Vec, o: ObjOpts & { depth?: number; branching?: number; payoffs?: number[] } = {}) => {
  const s = scale(o, 240);
  const D = Math.max(1, Math.min(5, o.depth ?? 3));
  const B = Math.max(2, Math.min(4, o.branching ?? 2));
  const nLeaves = B ** D;
  const gap = Math.min(16, 92 / Math.max(1, nLeaves - 1));
  const span = gap * (nLeaves - 1);
  const x0 = -78, x1 = 34;
  const colX = (d: number) => x0 + ((x1 - x0) * d) / D;
  const nodes: TreeNode[] = [];
  let leafNo = 0;
  const build = (d: number, parent: number): number => {
    const id = nodes.length;
    const kind = d === D ? "leaf" : d % 2 === 0 ? "decision" : "chance";
    nodes.push({ at: v(colX(d), 0), kind, depth: d, parent, children: [] });
    if (d === D) { nodes[id].at = v(colX(d), -span / 2 + gap * leafNo++); return id; }
    for (let b = 0; b < B; b++) nodes[id].children.push(build(d + 1, id));
    const ys = nodes[id].children.map((k) => nodes[k].at.y);
    nodes[id].at = v(colX(d), (ys[0] + ys[ys.length - 1]) / 2);
    return id;
  };
  build(0, -1);
  const r = (d: number) => Math.max(1.6, Math.min(4.2, (gap * B ** (D - d - 1)) * 0.28 + 1.4));
  const leaves = nodes.map((n, i) => (n.kind === "leaf" ? i : -1)).filter((i) => i >= 0);
  const pay = leaves.map((_, i) => clamp01(o.payoffs?.[i] ?? s.R.range(0.15, 1)));
  const rl = Math.min(2.6, gap * 0.3);
  const edgeFigs: { from: number; to: number; fig: Figure }[] = [];
  for (let i = 0; i < nodes.length; i++) for (const k of nodes[i].children) {
    const a = nodes[i], b = nodes[k];
    const rb = b.kind === "leaf" ? rl : r(b.depth);
    const start = v(a.at.x + r(a.depth) + 0.4, a.at.y);
    const knee = v(a.at.x + (b.at.x - a.at.x) * 0.45, b.at.y);
    edgeFigs.push({ from: i, to: k, fig: fig(stroke(s, [start, v(start.x + (knee.x - start.x) * 0.5, a.at.y + (b.at.y - a.at.y) * 0.5), knee], { width: s.w * 0.75 }), seg(s, knee, v(b.at.x - rb - 0.6, b.at.y), { width: s.w * 0.75 })) });
  }
  const decisions: Stroke[] = [], chances: Stroke[] = [], ends: Stroke[] = [], bars: Stroke[] = [];
  const shadeRegions: ((p: Vec) => boolean)[] = [];
  for (const n of nodes) {
    const { x, y } = n.at;
    if (n.kind === "decision") {
      const h = r(n.depth), t = h * 0.35;
      decisions.push(...segs(s, [v(x - h, y - h), v(x + h, y - h), v(x + h, y + h), v(x - h, y + h)], { width: s.w * 0.9 }, true));
      // the box has thickness: its right and lower faces
      decisions.push(...segs(s, [v(x + h, y - h), v(x + h + t, y - h + t), v(x + h + t, y + h + t), v(x - h + t, y + h + t), v(x - h, y + h)], { width: s.w * 0.55 }));
      shadeRegions.push(insidePoly([v(x + h, y - h), v(x + h + t, y - h + t), v(x + h + t, y + h + t), v(x - h + t, y + h + t), v(x - h, y + h), v(x + h, y + h)]));
      shadeRegions.push(and(insidePoly([v(x - h, y - h), v(x + h, y - h), v(x + h, y + h), v(x - h, y + h)]), (p) => p.x - x + (p.y - y) > h * 0.6));
    } else if (n.kind === "chance") {
      const h = r(n.depth);
      chances.push(ring(s, n.at, h, { width: s.w * 0.9 }));
      shadeRegions.push(and(insideEllipse(n.at, h, h), (p) => lit(n.at, h)(p) > 0.3));
    } else {
      ends.push(...segs(s, [v(x - rl, y - rl * 0.9), v(x + rl, y), v(x - rl, y + rl * 0.9)], { width: s.w * 0.75 }, true));
    }
  }
  const bx = x1 + rl + 3, bw = 40, bh = Math.max(0.8, Math.min(4, gap * 0.32));
  leaves.forEach((li, i) => {
    const y = nodes[li].at.y, L = bw * pay[i];
    bars.push(...segs(s, [v(bx, y - bh), v(bx + L, y - bh), v(bx + L, y + bh), v(bx, y + bh)], { width: s.w * 0.6 }, true));
    shadeRegions.push((p) => p.x > bx && p.x < bx + L && p.y > y - bh && p.y < y + bh);
  });
  const shade = shadeIn(s, (p) => shadeRegions.some((f) => f(p)), [-90, -56, 170, 112], { tone: 0.95, spacing: Math.max(0.7, Math.min(1.3, gap * 0.12)) });
  const links = new Group(edgeFigs.map((e) => e.fig));
  const g = place(c, { links, decisions: fig(decisions), chances: fig(chances), ends: fig(ends), bars: fig(bars), shade });
  const S = toScene(c, s);
  const pathTo = (i: number) => { const out: number[] = []; for (let k = i; k >= 0; k = nodes[k].parent) out.unshift(k); return out; };
  return Object.assign(g, {
    nodes: nodes.map((n) => ({ ...n, at: S(n.at) })),
    edges: edgeFigs,
    leaves,
    payoffs: pay,
    pathTo,
    edgesTo: (i: number) => pathTo(i).slice(1).map((k) => edgeFigs.find((e) => e.to === k)!.fig),
  });
});

// ================================================================ maze

/**
 * A garden maze in plan, generated from the seed (depth-first backtracker),
 * entrance at the top-left, exit at the bottom-right. Each wall casts a
 * hatched shadow to its lower right. Options: `cols` (default 12), `rows`
 * (default 10), `solve` (also draw the solution as a dashed line, part `solution`).
 * Handles: `path` (solution, scene points from outside the entrance to outside
 * the exit, for moveAlong), `cell(i, j)` (scene centre of column i, row j),
 * `entrance`, `exit` (scene points), `open(i, j)` (the cells reachable in one
 * step, as [i, j] pairs: for animating BFS/DFS), `cols`, `rows`, `cellSize` (px).
 * Parts: walls, shade, marks, solution.
 */
export const maze = define({
  key: "maze", category: "search", tr: "labirent", en: "maze",
  use: "search problems, BFS/DFS, path finding, planning, getting lost",
  parts: ["walls", "shade", "marks", "solution"],
}, (c: Vec, o: ObjOpts & { cols?: number; rows?: number; solve?: boolean } = {}) => {
  const s = scale(o, 240);
  const C = Math.max(2, o.cols ?? 12), Rw = Math.max(2, o.rows ?? 10);
  const cs = 84 / Math.max(Rw, C * 0.75);
  const X0 = (-C * cs) / 2, Y0 = (-Rw * cs) / 2;
  // walls: v[i][j] vertical line i (0..C) at row j, h[j][i] horizontal line j (0..Rw) at column i
  const vw = Array.from({ length: C + 1 }, () => Array(Rw).fill(true));
  const hw = Array.from({ length: Rw + 1 }, () => Array(C).fill(true));
  const seen = Array.from({ length: C }, () => Array(Rw).fill(false));
  const stack: [number, number][] = [[0, 0]];
  seen[0][0] = true;
  while (stack.length) {
    const [i, j] = stack[stack.length - 1];
    const nb = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).map(([di, dj]) => [i + di, j + dj, di, dj]).filter(([a, b]) => a >= 0 && b >= 0 && a < C && b < Rw && !seen[a][b]);
    if (!nb.length) { stack.pop(); continue; }
    const [a, b, di, dj] = nb[Math.floor(s.R() * nb.length)];
    if (di === 1) vw[i + 1][j] = false; else if (di === -1) vw[i][j] = false; else if (dj === 1) hw[j + 1][i] = false; else hw[j][i] = false;
    seen[a][b] = true;
    stack.push([a, b]);
  }
  hw[0][0] = false; hw[Rw][C - 1] = false;
  const open = (i: number, j: number): [number, number][] => {
    const out: [number, number][] = [];
    if (i + 1 < C && !vw[i + 1][j]) out.push([i + 1, j]);
    if (i > 0 && !vw[i][j]) out.push([i - 1, j]);
    if (j + 1 < Rw && !hw[j + 1][i]) out.push([i, j + 1]);
    if (j > 0 && !hw[j][i]) out.push([i, j - 1]);
    return out;
  };
  // BFS solution
  const prev = new Map<string, string>();
  const q: [number, number][] = [[0, 0]];
  prev.set("0,0", "");
  while (q.length) { const [i, j] = q.shift()!; for (const [a, b] of open(i, j)) { const k = `${a},${b}`; if (!prev.has(k)) { prev.set(k, `${i},${j}`); q.push([a, b]); } } }
  const cells: [number, number][] = [];
  for (let k = `${C - 1},${Rw - 1}`; k; k = prev.get(k)!) cells.unshift(k.split(",").map(Number) as [number, number]);
  const cellD = (i: number, j: number) => v(X0 + (i + 0.5) * cs, Y0 + (j + 0.5) * cs);
  const entD = v(X0 + 0.5 * cs, Y0 - cs * 0.9), exD = v(X0 + (C - 0.5) * cs, Y0 + Rw * cs + cs * 0.9);
  const solD = [entD, ...cells.map(([i, j]) => cellD(i, j)), exD];
  // walls, merged into long runs
  const walls: Stroke[] = [];
  const outer = (a: Vec, b: Vec) => seg(s, a, b, { width: s.w * 1.05 });
  for (let j = 0; j <= Rw; j++) for (let i = 0; i < C;) {
    if (!hw[j][i]) { i++; continue; }
    let e = i; while (e < C && hw[j][e]) e++;
    walls.push((j === 0 || j === Rw ? outer : (a: Vec, b: Vec) => seg(s, a, b, { width: s.w * 0.85 }))(v(X0 + i * cs, Y0 + j * cs), v(X0 + e * cs, Y0 + j * cs)));
    i = e;
  }
  for (let i = 0; i <= C; i++) for (let j = 0; j < Rw;) {
    if (!vw[i][j]) { j++; continue; }
    let e = j; while (e < Rw && vw[i][e]) e++;
    walls.push((i === 0 || i === C ? outer : (a: Vec, b: Vec) => seg(s, a, b, { width: s.w * 0.85 }))(v(X0 + i * cs, Y0 + j * cs), v(X0 + i * cs, Y0 + e * cs)));
    j = e;
  }
  const d = 0.2;
  const shade = shadeIn(s, (p) => {
    const gx = (p.x - X0) / cs, gy = (p.y - Y0) / cs;
    const i = Math.floor(gx), j = Math.floor(gy);
    if (i < 0 || j < 0 || i >= C || j >= Rw) return false;
    const fx = gx - i, fy = gy - j;
    return (fx < d && vw[i][j]) || (fy < d && hw[j][i]) || (fx < d && fy < d && (hw[j][i - 1] ?? false)) || (fy < d && fx < d && i > 0 && j > 0 && vw[i][j - 1]);
  }, [X0, Y0, C * cs, Rw * cs], { tone: 0.95, spacing: Math.max(0.7, cs * 0.11), angle: -Math.PI / 4 });
  const arrowAt = (p: Vec, dir: number) => {
    const L = cs * 0.75, h = cs * 0.28;
    return [seg(s, v(p.x, p.y - (L / 2) * dir), v(p.x, p.y + (L / 2) * dir), { width: s.w * 0.7 }),
      stroke(s, [v(p.x - h, p.y + (L / 2 - h) * dir), v(p.x, p.y + (L / 2) * dir), v(p.x + h, p.y + (L / 2 - h) * dir)], { width: s.w * 0.7 })];
  };
  const marks = fig(...arrowAt(v(entD.x, entD.y + cs * 0.1), 1), ...arrowAt(v(exD.x, exD.y - cs * 0.1), 1));
  const solution = o.solve ? fig(dashes(s, solD.map((p, i) => i === 0 ? v(p.x, p.y + cs * 0.5) : i === solD.length - 1 ? v(p.x, p.y - cs * 0.5) : p), cs * 0.25, cs * 0.18, { width: s.w * 0.7, color: o.accent })) : fig();
  const g = place(c, { walls: fig(walls), shade, marks, solution });
  const S = toScene(c, s);
  return Object.assign(g, { path: solD.map(S), cell: (i: number, j: number) => S(cellD(i, j)), entrance: S(entD), exit: S(exD), open, cols: C, rows: Rw, cellSize: cs * s.k });
});

// ================================================================ search tree

type SNode = { at: Vec; layer: number; parent: number; children: number[] };

/**
 * A search tree being expanded breadth-first, drawn top-down: explored nodes
 * are hatched discs, the frontier (open list) are double rings, nodes not yet
 * generated are faint. Options: `depth` (layers below the root, default 4),
 * `frontier` (which layer is the frontier, default depth - 1), `widths`
 * (max nodes per layer, default [3, 6, 9, 12, 14]).
 * Handles: `nodes` ({at (scene), layer, parent, children}), `layers`
 * (node indices per layer), `edges` ({from, to, fig}), `nodeFigs` (one
 * Figure per node, to recolor a node as it is expanded).
 * Parts: links, explored, frontier, unseen, shade.
 */
export const searchTree = define({
  key: "search-tree", category: "search", tr: "arama ağacı", en: "search tree",
  use: "BFS/DFS frontier, state-space search, tree expansion, game-tree search",
  parts: ["links", "explored", "frontier", "unseen", "shade"],
}, (c: Vec, o: ObjOpts & { depth?: number; frontier?: number; widths?: number[] } = {}) => {
  const s = scale(o, 240);
  const D = Math.max(1, Math.min(5, o.depth ?? 4));
  const F = Math.max(0, Math.min(D, o.frontier ?? D - 1));
  const maxW = o.widths ?? [3, 6, 9, 12, 14];
  const nodes: SNode[] = [{ at: v(0, 0), layer: 0, parent: -1, children: [] }];
  const layers: number[][] = [[0]];
  for (let L = 1; L <= D; L++) {
    const prevL = layers[L - 1];
    const cap = maxW[L - 1] ?? 14;
    const counts = prevL.map(() => 1 + Math.floor(s.R() * 3));
    // trim to the cap, never leaving a parent childless when there is room
    let tot = counts.reduce((a, b) => a + b, 0);
    while (tot > cap) { const k = counts.indexOf(Math.max(...counts)); if (counts[k] <= 1) break; counts[k]--; tot--; }
    while (tot > cap) { const k = counts.lastIndexOf(1); counts[k] = 0; tot--; }
    const row: number[] = [];
    prevL.forEach((p, i) => { for (let k = 0; k < counts[i]; k++) { const id = nodes.length; nodes.push({ at: v(0, 0), layer: L, parent: p, children: [] }); nodes[p].children.push(id); row.push(id); } });
    layers.push(row);
  }
  // tidy layout: leaves of the deepest layer spaced evenly, parents centred over children
  const leafGap = 150 / Math.max(6, layers[D].length + layers.slice(1, D).reduce((a, l) => a + l.filter((k) => !nodes[k].children.length).length, 0));
  let cursor = 0;
  const layY = (L: number) => -44 + (88 * L) / D;
  const lay = (i: number): number => {
    const n = nodes[i];
    if (!n.children.length) { n.at = v(cursor, layY(n.layer)); cursor += leafGap; return n.at.x; }
    const xs = n.children.map(lay);
    n.at = v((xs[0] + xs[xs.length - 1]) / 2, layY(n.layer));
    return n.at.x;
  };
  lay(0);
  const shift = nodes[0].at.x;
  for (const n of nodes) n.at = v(n.at.x - shift, n.at.y);
  const r = Math.min(4.2, leafGap * 0.32);
  const status = (n: SNode) => (n.layer < F ? "explored" : n.layer === F ? "frontier" : "unseen");
  const edges: { from: number; to: number; fig: Figure }[] = [];
  nodes.forEach((n, i) => { for (const k of n.children) {
    const a = n.at, b = nodes[k].at;
    const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy);
    const unseen = status(nodes[k]) === "unseen";
    edges.push({ from: i, to: k, fig: fig(seg(s, v(a.x + (dx / l) * (r + 0.6), a.y + (dy / l) * (r + 0.6)), v(b.x - (dx / l) * (r + 0.6), b.y - (dy / l) * (r + 0.6)), { width: s.w * (unseen ? 0.45 : 0.7), alpha: unseen ? 0.55 : 1 })) });
  } });
  const nodeFigs = nodes.map((n) => {
    const st = status(n);
    if (st === "explored") return fig(ring(s, n.at, r, { width: s.w * 0.85 }));
    if (st === "frontier") return fig(ring(s, n.at, r, { width: s.w * 1.0 }), ring(s, n.at, r * 0.55, { width: s.w * 0.55 }));
    return fig(ring(s, n.at, r * 0.8, { width: s.w * 0.45, alpha: 0.55 }));
  });
  const explored = nodes.filter((n) => status(n) === "explored");
  const shade = shadeIn(s, (p) => explored.some((n) => (p.x - n.at.x) ** 2 + (p.y - n.at.y) ** 2 < (r * 0.92) ** 2 && lit(n.at, r)(p) > 0.12), [-80, -50, 160, 100], { tone: (p) => { const n = explored.find((m) => Math.abs(p.x - m.at.x) < r && Math.abs(p.y - m.at.y) < r); return n ? 0.35 + lit(n.at, r)(p) : 0; }, spacing: Math.max(0.6, r * 0.24), cross: true });
  const pick = (st: string) => new Group(nodes.map((n, i) => (status(n) === st ? nodeFigs[i] : null)).filter((x): x is Figure => !!x));
  const g = place(c, { links: new Group(edges.map((e) => e.fig)), explored: pick("explored"), frontier: pick("frontier"), unseen: pick("unseen"), shade });
  const S = toScene(c, s);
  return Object.assign(g, { nodes: nodes.map((n) => ({ ...n, at: S(n.at) })), layers, edges, nodeFigs });
});

// ================================================================ chess pieces

export type ChessKind = "king" | "queen" | "bishop" | "knight" | "rook" | "pawn";
type Prof = { pts: [number, number][]; rings: number[]; top?: number };
const BASE: [number, number][] = [[0, 21], [3.5, 21], [5, 19], [8, 19], [9.5, 16.5], [12, 15]];
const ballPts = (cy: number, r: number, from = -55): [number, number][] =>
  Array.from({ length: 9 }, (_, i) => { const a = ((from + ((90 - from) * i) / 8) * Math.PI) / 180; return [cy + r * Math.sin(a), Math.max(0, r * Math.cos(a))] as [number, number]; });
/** Staunton profiles: [height above the base, half-width], king = 100 tall. */
const PROFILES: Record<Exclude<ChessKind, "knight">, Prof> = {
  pawn: { pts: [...BASE, [13, 13], [15, 10.5], [24, 7.5], [27, 7.5], [28, 11], [30, 11], [31, 7], [32, 6], ...ballPts(42, 10.5)], rings: [3.5, 8, 28, 30] },
  rook: { pts: [...BASE, [13, 14.5], [16, 13], [45, 11.5], [47, 14.5], [49, 15.5], [62, 15.5], [62, 0]], rings: [3.5, 8, 47, 49], top: 62 },
  bishop: { pts: [...BASE, [13, 13], [16, 11], [44, 6], [46, 6], [47, 10.5], [49, 10.5], [50, 6], [52, 5.5], [55, 8.5], [60, 10], [65, 9.5], [69, 7.5], [72, 4.5], [74, 2.4], [75.5, 2.2], ...ballPts(78.5, 3.2, -40)], rings: [3.5, 8, 47, 49] },
  queen: { pts: [...BASE, [13, 14], [16, 12], [56, 7], [58, 7], [59, 12], [61, 12], [62, 7], [64, 7.5], [72, 11], [78, 14], [80, 14], [81, 9], [82.5, 5.5], [84, 4], ...ballPts(88, 4, -40)], rings: [3.5, 8, 59, 61] },
  king: { pts: [...BASE, [13, 14.5], [16, 12.5], [58, 7.5], [60, 7.5], [61, 12.5], [63, 12.5], [64, 7.5], [66, 8], [76, 13], [80, 13.5], [81, 10], [83, 6], [84.5, 3], [86, 2.5], [91.5, 2.5], [91.5, 7], [94.5, 7], [94.5, 2.5], [100, 2.5], [100, 0]], rings: [3.5, 8, 61, 63, 80] },
};
/** Knight: the turned base and collar (height, half-width), then the head contour (x, height), facing left. */
const KNIGHT_BASE: [number, number][] = [[0, 21], [3.5, 21], [5, 19], [8, 19], [9.5, 16.5], [12, 15], [13, 17.5], [16, 17.5], [17, 15]];
const KNIGHT_HEAD: [number, number][] = [
  [-14.5, 17], [-16.5, 22], [-18.2, 30], [-18, 36], [-15, 40.5], [-21, 42.4], [-28, 43.8], [-35, 45.2], [-41, 46.8], [-44.2, 49.4], [-41, 51.2], [-41, 51.2],
  [-45.6, 52.6], [-47.2, 55.6], [-46.2, 59], [-41.5, 63], [-34.5, 68.5], [-27.5, 74], [-21.5, 79.5], [-18.2, 84], [-16.6, 86.4], [-15.4, 90.5], [-12.6, 98.6], [-12.6, 98.6], [-10.4, 93.5], [-8.6, 90.2],
  [-5, 89.5], [2, 88], [8, 84], [13, 77], [16, 67], [17.5, 55], [17.5, 43], [16.5, 31], [15.2, 22], [14.5, 17],
];

/** A Staunton knight standing at design point b (see chessPiece). */
function knightPiece(s: Kit, b: Vec, h: number, black: boolean, e: number) {
  const P = (x: number, y: number) => v(b.x + x * h, b.y - y * h);
  const W = Math.max(0.35, Math.min(1, h * 1.1));
  const head = spline(KNIGHT_HEAD.map(([x, y]) => v(x, y)), 0.5);
  const outlineU = [...KNIGHT_BASE.map(([y, r]) => v(-r, y)), ...head, ...[...KNIGHT_BASE].reverse().map(([y, r]) => v(r, y))];
  const outline = [...outlineU.map((q) => P(q.x, q.y)), ...ellipsePts(P(0, 0), 21 * h, 21 * h * e, 0, Math.PI, 16).slice(1, -1)];
  const inside = insidePoly(outline);
  const ln = (pts: [number, number][], w = 0.5, alpha = 1) => stroke(s, pts.map(([x, y]) => P(x, y)), { width: s.w * w * W, alpha });
  const front = (y: number, r: number, w = 0.55) => poly(s, ellipsePts(P(0, y), r * h, r * h * e, 0, Math.PI, 18), { width: s.w * w * W });
  const detail: Stroke[] = [
    front(3.5, 21), front(8, 19), front(13, 17.5), front(16, 17.5, 0.45),
    // far ear, peeping behind the near one
    ln([[-8.6, 92], [-5.6, 98.6], [-2.4, 90.6]], 0.7),
    // near ear: inner fold
    ln([[-13.6, 89.6], [-12.2, 95.6], [-10.4, 90.8]], 0.4, 0.8),
    // eye: lids, pupil, and the socket under the brow
    ln([[-27.6, 72.6], [-24.2, 75], [-20.6, 73.4]], 0.65), ln([[-27.6, 72.6], [-24, 71.1], [-20.6, 73.4]], 0.45), ...blot(s, P(-23.9, 73), Math.max(0.3, 0.9 * h)),
    ln([[-30.5, 75.6], [-24.6, 79.2], [-18.6, 78], [-15.6, 73.4]], 0.5),
    // nostril, mouth, muzzle plane
    ln([[-45, 55.4], [-43.4, 57.9], [-41.2, 57.6], [-41.8, 55.8]], 0.55),
    ln([[-41, 51.2], [-37, 50.3], [-33.6, 50.6]], 0.55),
    ln([[-35.5, 67.5], [-39.5, 61], [-39, 54]], 0.35, 0.7),
    // the round cheek plate and the jaw
    ln([[-15, 41.6], [-11.2, 47.5], [-10.8, 54.5], [-14, 60.5], [-20, 63], [-26.4, 60.6], [-28.6, 56]], 0.55),
    // throat and chest
    ln([[-9.5, 47], [-6, 37], [-6.5, 25], [-9, 18.5]], 0.35, 0.6),
  ];
  // the mane: a carved ridge set inside the crest, with locks cut across it
  const crest = spline([v(-4, 89.5), v(2, 88), v(8, 84), v(13, 77), v(16, 67), v(17.5, 55), v(17.5, 43), v(16.5, 31)], 0.5);
  const inner = spline([v(-7.5, 87), v(-0.5, 84.4), v(5.5, 80), v(9.4, 73), v(11.8, 64), v(13, 53), v(13, 42), v(12.5, 31)], 0.5);
  detail.push(poly(s, inner.map((q) => P(q.x, q.y)), { width: s.w * 0.55 * W }));
  const at = (pts: Vec[], f: number) => pts[Math.min(pts.length - 1, Math.round(f * (pts.length - 1)))];
  const locks = 13;
  for (let i = 1; i < locks; i++) {
    const f = i / locks, a = at(inner, f), o = at(crest, Math.min(1, f + 0.04));
    detail.push(stroke(s, [P(a.x, a.y), P(a.x + (o.x - a.x) * 0.5 + 0.8, a.y + (o.y - a.y) * 0.5 + 1.6), P(o.x, o.y)], { width: s.w * 0.45 * W }));
  }
  // shading: per-height extents of the head, lit from the upper left
  const ext = new Map<number, [number, number]>();
  for (let y = 17; y <= 98; y += 0.5) {
    let l = Infinity, r = -Infinity;
    for (let x = -48; x <= 22; x += 0.4) if (inPoly(v(x, y), outlineU)) { l = Math.min(l, x); r = Math.max(r, x); }
    ext.set(y, [l, r]);
  }
  const toU = (p: Vec) => v((p.x - b.x) / h, (b.y - p.y) / h);
  const inMane = (q: Vec) => { const i = inner.findIndex((m) => m.y <= q.y); return q.y < 87 && q.y > 30 && i > 0 && q.x > inner[i].x - 0.3; };
  const tone = (p: Vec) => {
    const q = toU(p);
    if (q.y < 17) { const r = Math.max(2, rAt({ pts: KNIGHT_BASE, rings: [] }, q.y)); const u = q.x / r; return black ? (u > -0.78 && u < -0.45 ? 0 : 0.8 + 0.2 * u) : clamp01(0.05 + (u + 0.1) * 1.05); }
    const [l, r] = ext.get(Math.round(q.y * 2) / 2) ?? [-20, 20];
    const u = (q.x - l) / Math.max(1, r - l);
    const jaw = q.y > 39 && q.y < 49 && q.x > -42 && q.x < -9 ? clamp01(1 - Math.abs(q.y - 43.8) / 5) * 0.85 : 0;
    const cheek = Math.hypot(q.x + 19, q.y - 52) < 10.5 ? clamp01(((q.x + 19) + (52 - q.y)) / 13) * 0.75 : 0;
    const chin = q.y < 49.5 && q.x < -36 ? 0.6 : 0;
    const socket = Math.hypot(q.x + 24, q.y - 76.5) < 4.2 && q.y < 77.5 ? 0.45 : 0;
    const mane = inMane(q) ? 0.35 + 0.4 * u : 0;
    if (black) return (u > 0.05 && u < 0.2 && q.y > 22 && q.y < 41) || (u > 0.25 && u < 0.36 && q.y > 64 && q.y < 82) || Math.hypot(q.x + 21, q.y - 57.5) < 3.2 || Math.hypot(q.x + 33, q.y - 67) < 3 ? 0 : 0.82 + 0.18 * u;
    return clamp01(Math.max((u - 0.42) * 1.8, jaw, cheek, chin, socket, mane));
  };
  const xs = outline.map((p) => p.x), ys = outline.map((p) => p.y);
  const bb: [number, number, number, number] = [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
  const sp = Math.max(0.7, 1.7 * h);
  const shade = shadeIn(s, inside, bb, { tone, spacing: black ? sp * 0.6 : sp, cross: black, curl: 0.14, angle: -Math.PI * 0.36 });
  const lines = [poly(s, [...outline, outline[0]], { width: s.w * (h > 0.6 ? 1 : 0.85) })];
  return { strokes: [...lines, ...detail, ...shade.strokes], outline, inside, bb };
}
const rAt = (p: Prof, y: number) => {
  for (let i = 1; i < p.pts.length; i++) {
    const [y0, r0] = p.pts[i - 1], [y1, r1] = p.pts[i];
    if (y >= Math.min(y0, y1) && y <= Math.max(y0, y1)) return y1 === y0 ? Math.max(r0, r1) : r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
  }
  return 0;
};

/**
 * One Staunton chess piece standing at design point `b` (centre of its base),
 * `h` design units per piece unit (king = 100 piece units tall), `e` the
 * squash of horizontal sections. Returns its strokes and its silhouette test.
 */
function chessPiece(s: Kit, kind: ChessKind, b: Vec, h: number, black: boolean, e = 0.3) {
  const P = (x: number, y: number) => v(b.x + x * h, b.y - y * h);
  const lines: Stroke[] = [];
  const detail: Stroke[] = [];
  let outline: Vec[];
  let rOf: (y: number) => number;
  const front = (y: number, r: number, o: { width?: number; alpha?: number } = {}) =>
    poly(s, ellipsePts(P(0, y), r * h, r * h * e, 0, Math.PI, 18), { width: s.w * 0.55, ...o });
  if (kind === "knight") return knightPiece(s, b, h, black, e);
  {
    const pr = PROFILES[kind];
    rOf = (y) => rAt(pr, y);
    const left = pr.pts.map(([y, r]) => P(-r, y));
    const right = pr.pts.map(([y, r]) => P(r, y)).reverse();
    outline = [...left, ...right, ...ellipsePts(P(0, 0), 21 * h, 21 * h * e, 0, Math.PI, 16).slice(1, -1)];
    for (const y of pr.rings) detail.push(front(y, rAt(pr, y)));
    if (pr.top) {
      const rt = rAt(pr, pr.top - 0.01);
      detail.push(ellipse(s, P(0, pr.top), rt * h, rt * h * e, { width: s.w * 0.6 }));
      // battlements: three slots on the visible rim
      for (const a of [0.55, 1.57, 2.6]) {
        const x = Math.cos(a) * rt * 0.92, y = pr.top - Math.sin(a) * rt * e;
        detail.push(poly(s, [P(x - 2.2, y), P(x - 2.2, y - 5), P(x + 2.2, y - 5), P(x + 2.2, y)], { width: s.w * 0.5 }));
      }
    }
    if (kind === "bishop") detail.push(stroke(s, [P(0.5, 70), P(4, 66), P(7.5, 61.5)], { width: s.w * 0.55 }));
    if (kind === "queen") {
      // coronet points round the visible front of the crown
      const pts: Vec[] = [];
      for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI; pts.push(P(Math.cos(a) * 14, 80 + (i % 2 ? 4.5 : 0) - Math.sin(a) * 14 * e)); }
      detail.push(poly(s, pts, { width: s.w * 0.5 }));
    }
    if (kind === "king") detail.push(front(66, 8, { alpha: 0.7 }));
  }
  lines.push(poly(s, [...outline, outline[0]], { width: s.w * (h > 0.6 ? 1 : 0.85) }));
  const inside = insidePoly(outline);
  const xs = outline.map((p) => p.x), ys = outline.map((p) => p.y);
  const bb: [number, number, number, number] = [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
  const rel = (p: Vec) => { const y = (b.y - p.y) / h; const r = Math.max(2, rOf(y)); return (p.x - b.x) / h / r; };
  const sp = Math.max(0.75, 2.1 * h);
  const shade = black
    ? shadeIn(s, inside, bb, { tone: (p) => { const q = rel(p); return q > -0.78 && q < -0.42 ? 0 : 0.78 + 0.22 * q; }, spacing: sp * 0.75, cross: true })
    : shadeIn(s, inside, bb, { tone: (p) => clamp01(0.05 + (rel(p) + 0.1) * 1.05), spacing: sp });
  return { strokes: [...lines, ...detail, ...shade.strokes], outline, inside, bb };
}

const pieceMeta = (kind: ChessKind, tr: string) => ({
  key: `chess-${kind}`, category: "search", tr, en: `chess ${kind}`,
  use: "chess, game playing, adversarial search, strategy",
  parts: ["piece", "shadow"],
});
const makePiece = (kind: ChessKind) => (c: Vec, o: ObjOpts & { black?: boolean } = {}) => {
  const s = scale(o, 200);
  const H = kind === "king" ? 100 : kind === "queen" ? 91 : kind === "knight" ? 98 : kind === "bishop" ? 81 : kind === "rook" ? 62 : 52.5;
  const h = 92 / 100;
  const b = v(0, (H * h) / 2);
  const pc = chessPiece(s, kind, b, h, !!o.black, 0.28);
  const shadow = groundShadow(s, v(b.x + 10, b.y + 1.5), 19, 4, { spacing: 1.1 });
  return place(c, { piece: fig(pc.strokes), shadow: fig(cut(s, shadow.strokes, pc.inside)) });
};
/** A Staunton king (lathe-turned, three-quarter view). `black` hatches it dark. Parts: piece, shadow. */
export const chessKing = define(pieceMeta("king", "satranç şahı"), makePiece("king"));
/** A Staunton queen with a pointed coronet. `black`. Parts: piece, shadow. */
export const chessQueen = define(pieceMeta("queen", "satranç veziri"), makePiece("queen"));
/** A Staunton bishop with the mitre slit. `black`. Parts: piece, shadow. */
export const chessBishop = define(pieceMeta("bishop", "satranç fili"), makePiece("bishop"));
/** A Staunton knight, horse head facing left. `black`. Parts: piece, shadow. */
export const chessKnight = define(pieceMeta("knight", "satranç atı"), makePiece("knight"));
/** A Staunton rook with battlements. `black`. Parts: piece, shadow. */
export const chessRook = define(pieceMeta("rook", "satranç kalesi"), makePiece("rook"));
/** A Staunton pawn. `black`. Parts: piece, shadow. */
export const chessPawn = define(pieceMeta("pawn", "satranç piyonu"), makePiece("pawn"));

// ================================================================ chessboard

type Placed = [ChessKind, number, number, boolean];
/**
 * A chessboard seen from White's side in perspective, with a few Staunton
 * pieces in a middlegame. Options: `pieces` (list of [kind, file 0..7, rank
 * 0..7, black?]; rank 0 is the near edge). Hidden lines are removed: nearer
 * pieces cover farther ones and the squares behind them.
 * Handles: `square(i, j)` (scene centre of file i, rank j), `pieceFigs`
 * (one Figure per piece in the order given, to recolor or lift one).
 * Parts: board, squares, edge, men.
 */
export const chessboard = define({
  key: "chessboard", category: "search", tr: "satranç tahtası", en: "chessboard",
  use: "game playing, minimax, adversarial search, Deep Blue, planning ahead",
  parts: ["board", "squares", "edge", "men"],
}, (c: Vec, o: ObjOpts & { pieces?: Placed[] } = {}) => {
  const s = scale(o, 240);
  const V = boardView(0, 34, -16, 150, 102);
  const sq = (i: number, j: number) => V.at(-1 + (2 * (i + 0.5)) / 8, (j + 0.5) / 8);
  const list: Placed[] = o.pieces ?? [
    ["king", 7, 0, false], ["rook", 3, 0, false], ["pawn", 5, 1, false], ["knight", 2, 2, false], ["pawn", 1, 1, false],
    ["queen", 4, 4, true], ["knight", 6, 3, true], ["pawn", 5, 5, true], ["bishop", 7, 6, true], ["king", 3, 7, true], ["pawn", 0, 6, true],
  ];
  // far to near, so each piece can be cut by the ones in front of it
  const order = list.map((p, i) => i).sort((a, b) => list[b][2] - list[a][2] || list[a][1] - list[b][1]);
  const built = new Map<number, ReturnType<typeof chessPiece>>();
  for (const i of order) {
    const [kind, f, r, black] = list[i];
    const k = V.k((r + 0.5) / 8);
    built.set(i, chessPiece(s, kind, sq(f, r), 0.36 * k, black, 0.4 - 0.1 * ((r + 0.5) / 8)));
  }
  const pieceFigs = list.map((_, i) => {
    const me = built.get(i)!;
    const [, f, r] = list[i];
    const front = list.map((q, j) => j).filter((j) => j !== i && (list[j][2] < r || (list[j][2] === r && list[j][1] > f)));
    return fig(cut(s, me.strokes, (p) => front.some((j) => built.get(j)!.inside(p))));
  });
  const hidden = (p: Vec) => list.some((_, j) => built.get(j)!.inside(p));
  const A = V.at(-1, 0), B = V.at(1, 0), Cc = V.at(1, 1), Dd = V.at(-1, 1);
  const th = 5;
  const boardLines: Stroke[] = [
    ...segs(s, [A, B, Cc, Dd], { width: s.w * 1.05 }, true),
    ...Array.from({ length: 7 }, (_, i) => seg(s, V.at(-1 + (2 * (i + 1)) / 8, 0), V.at(-1 + (2 * (i + 1)) / 8, 1), { width: s.w * 0.5 })),
    ...Array.from({ length: 7 }, (_, j) => seg(s, V.at(-1, (j + 1) / 8), V.at(1, (j + 1) / 8), { width: s.w * 0.5 })),
  ];
  // a margin frame around the playing field
  const m = 0.06;
  const fA = V.at(-1 - m, -m * 0.9), fB = V.at(1 + m, -m * 0.9), fC = V.at(1 + m, 1 + m * 0.6), fD = V.at(-1 - m, 1 + m * 0.6);
  boardLines.push(...segs(s, [fA, fB, fC, fD], { width: s.w * 1.0 }, true));
  const board = fig(cut(s, boardLines, hidden));
  const dark = shadeIn(s, (p) => {
    if (hidden(p)) return false;
    const { u, t } = V.inv(p);
    if (u <= -1 || u >= 1 || t <= 0 || t >= 1) return false;
    const i = Math.floor(((u + 1) / 2) * 8), j = Math.floor(t * 8);
    return (i + j) % 2 === 0;
  }, [-80, -20, 160, 58], { tone: 0.62, spacing: 1.6, angle: -Math.PI * 0.3 });
  const edge = fig(
    seg(s, fA, v(fA.x + 0.6, fA.y + th)), seg(s, fB, v(fB.x - 0.6, fB.y + th)), seg(s, v(fA.x + 0.6, fA.y + th), v(fB.x - 0.6, fB.y + th), { width: s.w * 1.05 }),
    shadeIn(s, (p) => p.y > fA.y + 0.5 && p.y < fA.y + th - 0.3 && p.x > fA.x + 1 && p.x < fB.x - 1, [fA.x, fA.y, fB.x - fA.x, th], { tone: (p) => 0.5 + 0.45 * ((p.x - fA.x) / (fB.x - fA.x)), spacing: 1.1, angle: Math.PI / 2 - 0.25 }),
  );
  const g = place(c, { board, squares: dark, edge, men: new Group(pieceFigs) });
  const S = toScene(c, s);
  return Object.assign(g, { square: (i: number, j: number) => S(sq(i, j)), pieceFigs });
});

// ================================================================ go board

/**
 * A go board in perspective: a thick wooden slab, the ruled grid with its
 * star points, black and white stones (biconvex, so each shows a little
 * thickness). Options: `n` (9, 13 or 19; default 9), `stones` (list of
 * [i, j, "b" | "w"], i across, j from the near edge; a mid-game is seeded if absent).
 * Handles: `point(i, j)` (scene point of an intersection), `n`, `stoneFigs`.
 * Parts: slab, grid, stars, stones, shade.
 */
export const goBoard = define({
  key: "go-board", category: "search", tr: "go tahtası", en: "go board",
  use: "AlphaGo, huge branching factors, Monte Carlo tree search, board games",
  parts: ["slab", "grid", "stars", "stones", "shade"],
}, (c: Vec, o: ObjOpts & { n?: number; stones?: [number, number, "b" | "w"][] } = {}) => {
  const s = scale(o, 240);
  const N = o.n ?? 9;
  const V = boardView(0, 30, -22, 150, 108);
  const mg = 0.55; // margin, in grid cells
  const pt = (i: number, j: number) => V.at(-1 + (2 * (i + mg)) / (N - 1 + 2 * mg), (j + mg) / (N - 1 + 2 * mg));
  let stones = o.stones;
  if (!stones) {
    if (N === 9) stones = [[2, 2, "b"], [2, 3, "b"], [3, 4, "b"], [6, 6, "b"], [5, 3, "b"], [6, 2, "b"], [4, 6, "b"], [3, 2, "w"], [3, 3, "w"], [4, 4, "w"], [6, 5, "w"], [5, 6, "w"], [2, 6, "w"], [6, 3, "w"], [4, 3, "w"]];
    else {
      stones = [];
      const taken = new Set<string>();
      const st = [3, Math.floor(N / 2), N - 4];
      for (let k = 0; k < Math.round(N * 2.2); k++) {
        const a = st[Math.floor(s.R() * 3)] + Math.round(s.R.normal(2)), b = st[Math.floor(s.R() * 3)] + Math.round(s.R.normal(2));
        if (a < 0 || b < 0 || a >= N || b >= N || taken.has(`${a},${b}`)) continue;
        taken.add(`${a},${b}`); stones.push([a, b, k % 2 ? "w" : "b"]);
      }
    }
  }
  const sp = (pt(1, 0).x - pt(0, 0).x);
  const stoneGeo = stones.map(([i, j, col]) => {
    const p = pt(i, j), k = V.k((j + mg) / (N - 1 + 2 * mg));
    const rx = sp * 0.46 * k / V.k(mg / (N - 1 + 2 * mg)), ry = rx * 0.52, th = rx * 0.2;
    const cc = v(p.x, p.y - th * 0.6);
    return { i, j, col, cc, rx, ry, th, inside: (q: Vec) => insideEllipse(cc, rx, ry)(q) || insideEllipse(v(cc.x, cc.y + th), rx, ry)(q) || (Math.abs(q.x - cc.x) < rx && q.y > cc.y && q.y < cc.y + th) };
  });
  const hidden = (q: Vec) => stoneGeo.some((g) => g.inside(q));
  const A = V.at(-1, 0), B = V.at(1, 0), Cc = V.at(1, 1), Dd = V.at(-1, 1), th = 7;
  const slab = fig(
    ...segs(s, [A, B, Cc, Dd], { width: s.w * 1.05 }, true),
    seg(s, A, v(A.x, A.y + th)), seg(s, B, v(B.x, B.y + th)), seg(s, v(A.x, A.y + th), v(B.x, B.y + th), { width: s.w * 1.05 }),
    // wood grain on the front face
    ...[0.3, 0.55, 0.8].map((f) => stroke(s, [v(A.x + 4, A.y + th * f), v(-30, A.y + th * f + 0.4), v(20, A.y + th * f - 0.3), v(B.x - 4, B.y + th * f)], { width: s.w * 0.35, alpha: 0.6 })),
  );
  const gl: Stroke[] = [];
  for (let i = 0; i < N; i++) gl.push(seg(s, pt(i, 0), pt(i, N - 1), { width: s.w * (N > 13 ? 0.35 : 0.5) }), seg(s, pt(0, i), pt(N - 1, i), { width: s.w * (N > 13 ? 0.35 : 0.5) }));
  const grid = fig(cut(s, gl, hidden));
  const hs = N === 9 ? [[2, 2], [6, 2], [2, 6], [6, 6], [4, 4]] : N === 13 ? [[3, 3], [9, 3], [3, 9], [9, 9], [6, 6]] : [3, 9, 15].flatMap((a) => [3, 9, 15].map((b) => [a, b]));
  const stars = fig(hs.filter(([i, j]) => !stoneGeo.some((g) => g.i === i && g.j === j)).flatMap(([i, j]) => blot(s, pt(i, j), sp * (N > 13 ? 0.1 : 0.08))));
  // far stones first so a near stone's outline is not crossed
  const ordered = [...stoneGeo].sort((a, b) => b.j - a.j);
  const stoneFigs = ordered.map((g) => {
    const { cc, rx, ry, th } = g;
    const out = [...ellipsePts(cc, rx, ry, Math.PI, 2 * Math.PI, 20), ...ellipsePts(v(cc.x, cc.y + th), rx, ry, 0, Math.PI, 20).reverse().reverse()];
    const up = ellipsePts(cc, rx, ry, Math.PI, 2 * Math.PI, 20);
    const lo = ellipsePts(v(cc.x, cc.y + th), rx, ry, 0, Math.PI, 20);
    const outline = [...up, ...lo];
    const front = stoneGeo.filter((h) => h.j < g.j);
    const strokesS = [poly(s, [...outline, outline[0]], { width: s.w * 0.7 })];
    if (g.col === "b") strokesS.push(...shadeIn(s, insidePoly(outline), [cc.x - rx, cc.y - ry, 2 * rx, 2 * ry + th], { tone: (q) => { const d = Math.hypot((q.x - cc.x + rx * 0.4) / rx, (q.y - cc.y + ry * 0.35) / ry); return d < 0.3 ? 0 : 1; }, spacing: Math.max(0.4, rx * 0.11), cross: true, width: Math.max(0.8, s.w * 0.55) }).strokes);
    else strokesS.push(
      ...shadeIn(s, and(insidePoly(outline), (q) => !insideEllipse(cc, rx, ry)(q) && q.x > cc.x - rx * 0.5), [cc.x - rx, cc.y, 2 * rx, ry + th], { tone: (q) => 0.4 + 0.6 * (q.x - cc.x) / rx, spacing: Math.max(0.35, rx * 0.09), angle: Math.PI / 2 - 0.35 }).strokes,
      ...shadeIn(s, and(insideEllipse(cc, rx * 0.97, ry * 0.95), not(insideEllipse(v(cc.x - rx * 0.22, cc.y - ry * 0.3), rx * 0.9, ry * 0.88))), [cc.x - rx, cc.y - ry, 2 * rx, 2 * ry], { tone: 0.9, spacing: Math.max(0.35, rx * 0.09), angle: Math.PI / 2 - 0.35 }).strokes,
    );
    void out;
    return fig(cut(s, strokesS, (q) => front.some((h) => h.inside(q))));
  });
  const shade = shadeIn(s, (q) => q.y > A.y + 0.6 && q.y < A.y + th - 0.4 && q.x > A.x + 1 && q.x < B.x - 1, [A.x, A.y, B.x - A.x, th], { tone: (q) => clamp01(0.15 + 0.8 * (q.x - A.x) / (B.x - A.x)), spacing: 1.0, angle: Math.PI / 2 - 0.3 });
  const g = place(c, { slab, grid, stars, stones: new Group(stoneFigs), shade });
  const S = toScene(c, s);
  return Object.assign(g, { point: (i: number, j: number) => S(pt(i, j)), n: N, stoneFigs });
});

// ================================================================ tic-tac-toe

/**
 * Noughts and crosses on a small framed slate: a hand-ruled # grid with X
 * and O marks. Options: `board` (9 characters, "X", "O" or space, row by
 * row; default a won game), `win` ([first, last] cell index of a winning line,
 * found automatically if absent; [] for none). Handles: `cell(k)` (scene
 * centre of cell k = 0..8), `marks` per cell (the Figure or null).
 * Parts: frame, grid, crosses, noughts, strike, shade.
 */
export const ticTacToe = define({
  key: "tic-tac-toe", category: "search", tr: "XOX oyunu", en: "tic-tac-toe",
  use: "a tiny game tree, minimax, solved games, adversarial search",
  parts: ["frame", "shade", "grid", "crosses", "noughts", "strike"],
}, (c: Vec, o: ObjOpts & { board?: string; win?: number[] } = {}) => {
  const s = scale(o, 220);
  const bd = (o.board ?? "XO  XO  X").padEnd(9, " ").slice(0, 9).toUpperCase();
  const H = 40, F = 46, T = 3;
  const frame = fig(
    ...segs(s, [v(-F, -F), v(F, -F), v(F, F), v(-F, F)], { width: s.w * 1.0 }, true),
    ...segs(s, [v(-H, -H), v(H, -H), v(H, H), v(-H, H)], { width: s.w * 0.7 }, true),
    seg(s, v(-F, -F), v(-H, -H), { width: s.w * 0.5 }), seg(s, v(F, -F), v(H, -H), { width: s.w * 0.5 }), seg(s, v(F, F), v(H, H), { width: s.w * 0.5 }), seg(s, v(-F, F), v(-H, H), { width: s.w * 0.5 }),
    // thickness of the slab
    ...segs(s, [v(F, -F), v(F + T, -F + T), v(F + T, F + T), v(-F + T, F + T), v(-F, F)], { width: s.w * 0.7 }),
  );
  const shade = shadeIn(s, (p) => insidePoly([v(F, -F), v(F + T, -F + T), v(F + T, F + T), v(-F + T, F + T), v(-F, F), v(F, F)])(p) || insidePoly([v(H, -H), v(F, -F), v(F, F), v(H, H)])(p) || insidePoly([v(-H, H), v(H, H), v(F, F), v(-F, F)])(p),
    [-F, -F, 2 * F + T, 2 * F + T], { tone: (p) => (p.x > F || p.y > F ? 0.95 : 0.5), spacing: 1.2 });
  const g3 = (2 * H) / 3;
  const ctr = (k: number) => v(-H + g3 * ((k % 3) + 0.5), -H + g3 * (Math.floor(k / 3) + 0.5));
  const j = () => s.R.range(-0.8, 0.8);
  const grid = fig(
    stroke(s, [v(-H / 3 + j(), -H + 4), v(-H / 3 + j(), 0), v(-H / 3 + j(), H - 4)], { width: s.w * 1.1 }),
    stroke(s, [v(H / 3 + j(), -H + 4), v(H / 3 + j(), 0), v(H / 3 + j(), H - 4)], { width: s.w * 1.1 }),
    stroke(s, [v(-H + 4, -H / 3 + j()), v(0, -H / 3 + j()), v(H - 4, -H / 3 + j())], { width: s.w * 1.1 }),
    stroke(s, [v(-H + 4, H / 3 + j()), v(0, H / 3 + j()), v(H - 4, H / 3 + j())], { width: s.w * 1.1 }),
  );
  const m = g3 * 0.3;
  const markFigs: (Figure | null)[] = [];
  const crosses: Figure[] = [], noughts: Figure[] = [];
  for (let k = 0; k < 9; k++) {
    const p = ctr(k);
    if (bd[k] === "X") { const f = fig(stroke(s, [v(p.x - m, p.y - m), v(p.x + j() * 0.5, p.y + j() * 0.5), v(p.x + m, p.y + m)], { width: s.w * 1.2 }), stroke(s, [v(p.x + m, p.y - m), v(p.x - m, p.y + m)], { width: s.w * 1.2 })); crosses.push(f); markFigs.push(f); }
    else if (bd[k] === "O") { const f = fig(ellipse(s, p, m * 1.05, m * 1.15, { width: s.w * 1.2, from: -2, to: -2 + Math.PI * 2 + 0.35 })); noughts.push(f); markFigs.push(f); }
    else markFigs.push(null);
  }
  let win = o.win;
  if (!win) {
    win = [];
    for (const [a, b, d] of [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]]) if (bd[a] !== " " && bd[a] === bd[b] && bd[b] === bd[d]) { win = [a, d]; break; }
  }
  let strike = fig();
  if (win.length === 2) {
    const a = ctr(win[0]), b = ctr(win[1]);
    const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1, ex = g3 * 0.45;
    strike = fig(stroke(s, [v(a.x - (dx / l) * ex, a.y - (dy / l) * ex), v((a.x + b.x) / 2 + 0.6, (a.y + b.y) / 2 - 0.6), v(b.x + (dx / l) * ex, b.y + (dy / l) * ex)], { width: s.w * 1.3, color: o.accent ?? s.o.color }));
  }
  const g = place(c, { frame, shade, grid, crosses: new Group(crosses), noughts: new Group(noughts), strike });
  const S = toScene(c, s);
  return Object.assign(g, { cell: (k: number) => S(ctr(k)), marks: markFigs });
});

// ================================================================ road map

const segX = (a: Vec, b: Vec, c: Vec, d: Vec) => {
  const o = (p: Vec, q: Vec, r: Vec) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
};
/** A little hill as on an old map: a mound with hatching on its right flank. */
const mound = (s: Kit, p: Vec, w: number, h: number) => {
  const out = [p.x - w, p.x - w * 0.5, p.x - w * 0.1, p.x + w * 0.35, p.x + w].map((x, i) => v(x, p.y - [0, h * 0.7, h, h * 0.75, 0][i]));
  return [stroke(s, out, { width: s.w * 0.6 }),
    ...shadeIn(s, and(insidePoly(out), (q) => q.x > p.x - w * 0.05), [p.x - w, p.y - h, 2 * w, h], { tone: 0.8, spacing: Math.max(0.6, w * 0.16), angle: Math.PI / 2 - 0.35, curl: 0.1 }).strokes];
};

/**
 * A road map as an old engraved chart: walled towns (ringed dots) joined by
 * double-lined roads, a river, hills and copses, inside a ruled border.
 * Generated from the seed; the roads form a connected graph for shortest-path
 * stories (Dijkstra, A*, the travelling salesman).
 * Options: `towns` (count, default 9). Handles: `towns` (scene points),
 * `roads` ({a, b, length (px), path (scene points a->b), fig}), `road(a, b)`
 * (that road's entry or undefined): recolor `fig`, moveAlong `path`.
 * Parts: border, river, terrain, roads, towns.
 */
export const roadMap = define({
  key: "road-map", category: "search", tr: "yol haritası", en: "road map",
  use: "shortest path, graph search, Dijkstra / A*, route planning, TSP",
  parts: ["border", "river", "terrain", "roads", "towns"],
}, (c: Vec, o: ObjOpts & { towns?: number } = {}) => {
  const s = scale(o, 240);
  const W = 76, Hh = 46;
  const n = o.towns ?? 9;
  const towns: Vec[] = [];
  for (let k = 0; k < 2000 && towns.length < n; k++) {
    const p = v(s.R.range(-W + 10, W - 10), s.R.range(-Hh + 9, Hh - 9));
    if (towns.every((q) => Math.hypot(p.x - q.x, p.y - q.y) > 26 - k * 0.004)) towns.push(p);
  }
  const D = (i: number, j: number) => Math.hypot(towns[i].x - towns[j].x, towns[i].y - towns[j].y);
  // a spanning tree (Prim) plus short extra roads that cross nothing
  const E: [number, number][] = [];
  const inT = new Set([0]);
  while (inT.size < towns.length) {
    let best: [number, number] = [0, 0], bd = Infinity;
    for (const i of inT) for (let j = 0; j < towns.length; j++) if (!inT.has(j) && D(i, j) < bd) { bd = D(i, j); best = [i, j]; }
    E.push(best); inT.add(best[1]);
  }
  const cand: [number, number][] = [];
  for (let i = 0; i < towns.length; i++) for (let j = i + 1; j < towns.length; j++) cand.push([i, j]);
  cand.sort((a, b) => D(...a) - D(...b));
  for (const [i, j] of cand) {
    if (E.some(([a, b]) => (a === i && b === j) || (a === j && b === i))) continue;
    if (D(i, j) > 62) break;
    if (E.some(([a, b]) => a !== i && a !== j && b !== i && b !== j && segX(towns[a], towns[b], towns[i], towns[j]))) continue;
    if (E.filter(([a, b]) => a === i || b === i).length > 3) continue;
    E.push([i, j]);
    if (E.length >= towns.length + 4) break;
  }
  const tr = 3.6;
  const nearTown = (p: Vec, pad = 0) => towns.some((t) => Math.hypot(p.x - t.x, p.y - t.y) < tr + pad);
  const roadPaths = E.map(([i, j]) => {
    const a = towns[i], b = towns[j];
    const dx = b.x - a.x, dy = b.y - a.y;
    const bend = s.R.range(-0.13, 0.13);
    const m1 = v(a.x + dx * 0.33 - dy * bend, a.y + dy * 0.33 + dx * bend), m2 = v(a.x + dx * 0.66 - dy * bend * 0.8, a.y + dy * 0.66 + dx * bend * 0.8);
    return spline([a, m1, m2, b], 0.8);
  });
  const offsetPath = (pts: Vec[], d: number) => pts.map((p, k) => {
    const q = pts[Math.min(pts.length - 1, k + 1)], r = pts[Math.max(0, k - 1)];
    const tx = q.x - r.x, ty = q.y - r.y, l = Math.hypot(tx, ty) || 1;
    return v(p.x - (ty / l) * d, p.y + (tx / l) * d);
  });
  const roadFigs = roadPaths.map((pts) => fig(cut(s, [poly(s, offsetPath(pts, -0.75), { width: s.w * 0.6 }), poly(s, offsetPath(pts, 0.75), { width: s.w * 0.4, alpha: 0.85 })], (p) => nearTown(p, 0.8))));
  // river: a meandering double line from the top edge to the bottom edge
  const rx0 = s.R.range(-W * 0.5, W * 0.5);
  const riverC = Array.from({ length: 9 }, (_, k) => v(rx0 + Math.sin(k * 1.3 + s.R() * 0.6) * 9 + (k - 4) * s.R.range(-2, 2), -Hh + (2 * Hh * k) / 8));
  const rv = spline(riverC, 0.8);
  const river = fig(cut(s, [poly(s, offsetPath(rv, -1.1), { width: s.w * 0.55 }), poly(s, offsetPath(rv, 1.1), { width: s.w * 0.55 }),
    ...[0.3, 0.6].map((f) => poly(s, offsetPath(rv.slice(Math.floor(rv.length * f), Math.floor(rv.length * f) + 18), 0), { width: s.w * 0.3, alpha: 0.6 }))], (p) => nearTown(p, 0.5)));
  // terrain: hills and copses where there is room
  const busy = (p: Vec, pad: number) => nearTown(p, pad) || roadPaths.some((r) => r.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < pad)) || rv.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < pad);
  const terrain: Stroke[] = [];
  let hills = 0, copses = 0;
  for (let k = 0; k < 400 && (hills < 9 || copses < 6); k++) {
    const p = v(s.R.range(-W + 8, W - 8), s.R.range(-Hh + 8, Hh - 4));
    if (busy(p, 7)) continue;
    if (hills < 9) { terrain.push(...mound(s, p, 5, 3.6), ...(s.R() < 0.6 ? mound(s, v(p.x + 6, p.y + 1.5), 3.6, 2.6) : [])); hills++; }
    else { for (let t = 0; t < 4; t++) { const q = v(p.x + s.R.range(-3, 3), p.y + s.R.range(-2, 2)); terrain.push(ring(s, q, 1.1, { width: s.w * 0.45 }), seg(s, v(q.x, q.y + 1.1), v(q.x, q.y + 2.2), { width: s.w * 0.4 })); } copses++; }
  }
  const border = fig(...segs(s, [v(-W - 4, -Hh - 4), v(W + 4, -Hh - 4), v(W + 4, Hh + 4), v(-W - 4, Hh + 4)], { width: s.w * 1.05 }, true),
    ...segs(s, [v(-W - 2, -Hh - 2), v(W + 2, -Hh - 2), v(W + 2, Hh + 2), v(-W - 2, Hh + 2)], { width: s.w * 0.45 }, true));
  const townsF = fig(...towns.flatMap((t) => [ring(s, t, tr, { width: s.w * 0.8 }), ring(s, t, tr * 0.62, { width: s.w * 0.4 }), ...blot(s, t, 1.0),
    ...shadeIn(s, (p) => { const d = Math.hypot(p.x - t.x, p.y - t.y); return d > tr * 0.66 && d < tr * 0.95 && p.x - t.x + p.y - t.y > 0; }, [t.x - tr, t.y - tr, 2 * tr, 2 * tr], { tone: 0.95, spacing: 0.55 }).strokes]));
  const g = place(c, { border, river, terrain: fig(terrain), roads: new Group(roadFigs), towns: townsF });
  const S = toScene(c, s);
  const roads = E.map(([a, b], k) => ({ a, b, length: roadPaths[k].reduce((acc, p, i, ar) => acc + (i ? Math.hypot(p.x - ar[i - 1].x, p.y - ar[i - 1].y) : 0), 0) * s.k, path: roadPaths[k].filter((_, i, ar) => i % 3 === 0 || i === ar.length - 1).map(S), fig: roadFigs[k] }));
  return Object.assign(g, { towns: towns.map(S), roads, road: (a: number, b: number) => { const r = roads.find((q) => (q.a === a && q.b === b) || (q.a === b && q.b === a)); return r && r.a !== a ? { ...r, path: [...r.path].reverse() } : r; } });
});

// ================================================================ treasure map

/**
 * A treasure map on a scroll: an island with a hatched coastline and
 * waterline, hills and palms, a dotted route from the landing to the X,
 * and a small compass rose. Options: none beyond the seed (island shape and
 * route vary). Handles: `route` (scene points, landing to X), `x` (scene
 * point of the treasure). Parts: scroll, island, terrain, rose, route, cross
 * (the X takes `accent` if given).
 */
export const treasureMap = define({
  key: "treasure-map", category: "search", tr: "hazine haritası", en: "treasure map",
  use: "goal states, planning a route, exploration vs exploitation, reward",
  parts: ["scroll", "island", "terrain", "rose", "route", "cross"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 240);
  const W = 70, Hh = 44, rr = 4.2;
  // the sheet with two rolled ends
  const top = Array.from({ length: 9 }, (_, k) => v(-W + (2 * W * k) / 8, -Hh + Math.sin(k * 1.7) * 0.8 + (k % 3 === 1 ? 0.8 : 0)));
  const bot = Array.from({ length: 9 }, (_, k) => v(-W + (2 * W * k) / 8, Hh + Math.sin(k * 2.3) * 0.8));
  const roll = (x: number) => [
    ellipse(s, v(x, -Hh - 1), rr, rr * 0.42, { width: s.w * 0.7 }),
    seg(s, v(x - rr, -Hh - 1), v(x - rr, Hh + 1)), seg(s, v(x + rr, -Hh - 1), v(x + rr, Hh + 1)),
    poly(s, ellipsePts(v(x, Hh + 1), rr, rr * 0.42, 0, Math.PI, 14), { width: s.w * 0.9 }),
    ring(s, v(x, -Hh - 1), rr * 0.35, { width: s.w * 0.4, squash: 0.42 }),
  ];
  const rollShade = (x: number) => shadeIn(s, (p) => p.x > x - rr * 0.1 && p.x < x + rr * 0.95 && p.y > -Hh - 0.5 && p.y < Hh + 1 + rr * 0.4 * Math.sqrt(Math.max(0, 1 - ((p.x - x) / rr) ** 2)), [x - rr, -Hh, 2 * rr, 2 * Hh + rr], { tone: (p) => 0.35 + ((p.x - x) / rr) * 0.6, spacing: 1.0, angle: Math.PI / 2 - 0.1 });
  const scroll = fig(stroke(s, top, { width: s.w * 0.8 }), stroke(s, bot, { width: s.w * 0.8 }), ...roll(-W - rr), ...roll(W + rr), rollShade(-W - rr), rollShade(W + rr));
  // island: a noisy closed curve
  const ph = [s.R() * 6, s.R() * 6, s.R() * 6];
  const isl = (a: number, k = 1) => { const r = 1 + 0.16 * Math.sin(2 * a + ph[0]) + 0.1 * Math.sin(3 * a + ph[1]) + 0.06 * Math.sin(5 * a + ph[2]); return v(4 + Math.cos(a) * 40 * r * k, 2 + Math.sin(a) * 25 * r * k); };
  const coastPts = Array.from({ length: 40 }, (_, k) => isl((k / 40) * Math.PI * 2));
  const inIsland = insidePoly(coastPts);
  const water = Array.from({ length: 60 }, (_, k) => isl((k / 60) * Math.PI * 2, 1.12));
  const island = fig(
    closedStroke(s, coastPts, { width: s.w * 0.95 }),
    ...dashes(s, [...water, water[0]], 1.4, 1.3, { width: s.w * 0.4, alpha: 0.75 }),
    // shore hatching just inside the lower right coast
    shadeIn(s, (p) => inIsland(p) && !insidePoly(Array.from({ length: 40 }, (_, k) => isl((k / 40) * Math.PI * 2, 0.9)))(p) && (p.x - 4) / 40 + (p.y - 2) / 25 > 0.2, [-40, -30, 90, 62], { tone: 0.8, spacing: 1.1 }),
  );
  // sea: little wave marks
  const waves: Stroke[] = [];
  for (let k = 0, m = 0; k < 300 && m < 14; k++) {
    const p = v(s.R.range(-W + 6, W - 8), s.R.range(-Hh + 5, Hh - 5));
    if (inIsland(p) || insidePoly(water)(v(p.x, p.y)) || insidePoly(Array.from({ length: 40 }, (_, j) => isl((j / 40) * Math.PI * 2, 1.25)))(p) || (p.x > W - 26 && p.y < -Hh + 24)) continue;
    waves.push(stroke(s, [v(p.x - 3, p.y), v(p.x - 1.5, p.y - 1), v(p.x, p.y), v(p.x + 1.5, p.y - 1), v(p.x + 3, p.y)], { width: s.w * 0.45 })); m++;
  }
  // hills and palms on the island
  const xT = isl(0.6 + s.R() * 0.6, 0.45);
  const land = isl(2.6 + s.R() * 0.6, 0.97);
  const terrain: Stroke[] = [...waves];
  const spots = [isl(4.2, 0.45), isl(4.9, 0.5), v(-6, -4)];
  for (const p of spots) if (Math.hypot(p.x - xT.x, p.y - xT.y) > 12) terrain.push(...mound(s, p, 6, 4.5), ...mound(s, v(p.x + 7, p.y + 1.5), 4, 3));
  const palm = (p: Vec) => {
    const t = v(p.x + 1.5, p.y - 8);
    terrain.push(stroke(s, [p, v(p.x + 1.2, p.y - 4), t], { width: s.w * 0.6 }));
    for (const a of [-2.7, -2.1, -1.2, -0.5, 0.2]) terrain.push(stroke(s, [t, v(t.x + Math.cos(a) * 3, t.y + Math.sin(a) * 2.6 - 0.6), v(t.x + Math.cos(a) * 5, t.y + Math.sin(a) * 2.6 + 1.6)], { width: s.w * 0.5 }));
  };
  palm(isl(1.9, 0.75)); palm(v(isl(1.9, 0.75).x + 5, isl(1.9, 0.75).y + 1)); palm(isl(5.6, 0.7));
  // compass rose in the upper right sea
  const rc = v(W - 14, -Hh + 13), R1 = 8;
  const star: Vec[] = Array.from({ length: 8 }, (_, k) => { const a = -Math.PI / 2 + (k * Math.PI) / 4; const r = k % 2 ? R1 * 0.28 : R1; return v(rc.x + Math.cos(a) * r, rc.y + Math.sin(a) * r); });
  const rose = fig(closedStroke(s, star, { width: s.w * 0.6, wobble: 0.1 }), ring(s, rc, R1 * 0.55, { width: s.w * 0.4 }),
    shadeIn(s, and(insidePoly(star), (p) => ((Math.atan2(p.y - rc.y, p.x - rc.x) + Math.PI * 2) % (Math.PI / 2)) > Math.PI / 4), [rc.x - R1, rc.y - R1, 2 * R1, 2 * R1], { tone: 0.95, spacing: 0.6 }),
    seg(s, v(rc.x, rc.y - R1 - 1), v(rc.x, rc.y - R1 - 3.5), { width: s.w * 0.6 }));
  // route: from the landing, meandering inland to the X
  const mid1 = v(land.x + (xT.x - land.x) * 0.3 + s.R.range(-5, 5), land.y + (xT.y - land.y) * 0.3 + s.R.range(6, 10));
  const mid2 = v(land.x + (xT.x - land.x) * 0.65 + s.R.range(-4, 4), land.y + (xT.y - land.y) * 0.65 - s.R.range(5, 9));
  const routeD = spline([land, mid1, mid2, xT], 1);
  const route = fig(dashes(s, routeD.slice(0, -3), 1.3, 1.4, { width: s.w * 0.75 }));
  const xs = 3.4;
  const cross = fig(stroke(s, [v(xT.x - xs, xT.y - xs), v(xT.x + xs, xT.y + xs)], { width: s.w * 1.4, color: o.accent ?? s.o.color }), stroke(s, [v(xT.x + xs, xT.y - xs), v(xT.x - xs, xT.y + xs)], { width: s.w * 1.4, color: o.accent ?? s.o.color }));
  const g = place(c, { scroll, island, terrain: fig(terrain), rose, route, cross });
  const S = toScene(c, s);
  return Object.assign(g, { route: routeD.filter((_, i, a) => i % 3 === 0 || i === a.length - 1).map(S), x: S(xT) });
});

// ================================================================ ground in perspective

/** Ground plane seen from eye height 1: X across, Z ahead. y = horizon + f / Z. */
const groundView = (horizon: number, f: number, fx = f) => (X: number, Z: number) => v((fx * X) / Z, horizon + f / Z);
/** Offset a ground-plane polyline sideways by d (left of the walking direction is negative). */
const offsetG = (pts: Vec[], d: number) => pts.map((p, k) => {
  const q = pts[Math.min(pts.length - 1, k + 1)], r = pts[Math.max(0, k - 1)];
  const tx = q.x - r.x, ty = q.y - r.y, l = Math.hypot(tx, ty) || 1;
  return v(p.x + (ty / l) * d, p.y - (tx / l) * d);
});
/** A small tree in three-quarter view: trunk and a hatched round crown. */
const tree = (s: Kit, p: Vec, h: number) => {
  const cr = v(p.x, p.y - h * 0.62), r = h * 0.36;
  const crown = Array.from({ length: 11 }, (_, i) => { const a = (i / 11) * Math.PI * 2; const rr = r * (1 + 0.12 * Math.sin(a * 3 + p.x)); return v(cr.x + Math.cos(a) * rr, cr.y + Math.sin(a) * rr * 0.92); });
  return [
    closedStroke(s, crown, { width: s.w * 0.55 }),
    seg(s, v(p.x - h * 0.04, p.y), v(p.x - h * 0.03, cr.y + r * 0.7), { width: s.w * 0.55 }), seg(s, v(p.x + h * 0.04, p.y), v(p.x + h * 0.03, cr.y + r * 0.75), { width: s.w * 0.55 }),
    ...shadeIn(s, and(insidePoly(crown), (q) => lit(cr, r)(q) > 0.35), [cr.x - r, cr.y - r, 2 * r, 2 * r], { tone: lit(cr, r), spacing: Math.max(0.5, h * 0.06) }).strokes,
  ];
};

// ================================================================ fork in the road

/**
 * A country road running away from the viewer and forking in two, in true
 * perspective, with a tree in the fork, distant hills and grass tufts.
 * Handles: `left`, `right` (scene points along each way, from the near end
 * to the horizon, for moveAlong), `fork` (scene point of the split).
 * Parts: land, road, leftWay, rightWay, verdure, shade.
 */
export const forkInRoad = define({
  key: "fork-in-the-road", category: "search", tr: "yol ayrımı", en: "fork in the road",
  use: "a choice point, branching, two plans, exploration",
  parts: ["land", "road", "leftWay", "rightWay", "verdure", "shade"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 240);
  const hz = -18;
  const G0 = groundView(hz, 62, 64);
  const G = (X: number, Z: number) => { const p = G0(X, Z); return v(p.x, hz + (p.y - hz) * 2.5); };
  const Z0 = 2.4, Zf = 5, Wd = 1.4;
  const trunk = Array.from({ length: 40 }, (_, k) => v(0, Z0 + ((Zf - Z0) * k) / 39));
  const L = spline([v(0, Zf), v(-0.3, 6.2), v(-1, 7.6), v(-2.2, 9.6), v(-4.5, 13.5), v(-9, 21), v(-18, 36)], 0.15);
  const Rr = spline([v(0, Zf), v(0.3, 6.3), v(1, 7.8), v(2.1, 10), v(4.2, 14), v(8.5, 22), v(17, 37)], 0.15);
  const fullL = [...trunk, ...L.slice(1)], fullR = [...trunk, ...Rr.slice(1)];
  const prj = (pts: Vec[]) => pts.map((p) => G(p.x, p.y)).filter((p) => p.y > hz + 0.6 && Math.abs(p.x) < 80);
  const lOut = prj(offsetG(fullL, -Wd / 2)), rOut = prj(offsetG(fullR, Wd / 2));
  const lIn = offsetG(L, Wd / 2), rIn = offsetG(Rr, -Wd / 2);
  // the inner edges start where they part (the tip of the grass wedge)
  let k0 = 0;
  while (k0 < Math.min(lIn.length, rIn.length) - 1 && G(lIn[k0].x, lIn[k0].y).x > G(rIn[k0].x, rIn[k0].y).x - 0.15) k0++;
  const tip = G((lIn[k0].x + rIn[k0].x) / 2, (lIn[k0].y + rIn[k0].y) / 2);
  const lInP = [tip, ...prj(lIn.slice(k0 + 1))], rInP = [tip, ...prj(rIn.slice(k0 + 1))];
  const nT = trunk.length;
  const road = fig(poly(s, lOut.slice(0, nT), { width: s.w * 1.0 }), poly(s, rOut.slice(0, nT), { width: s.w * 1.0 }));
  const leftWay = fig(poly(s, lOut.slice(nT - 1), { width: s.w * 0.8 }), poly(s, lInP, { width: s.w * 0.8 }));
  const rightWay = fig(poly(s, rOut.slice(nT - 1), { width: s.w * 0.8 }), poly(s, rInP, { width: s.w * 0.8 }));
  // land: horizon and distant hills
  const hills: Stroke[] = [];
  const hillLine = Array.from({ length: 25 }, (_, k) => { const x = -78 + (156 * k) / 24; return v(x, hz - 2.5 - 4 * Math.max(0, Math.sin(k * 0.55 + 1)) - 2.5 * Math.max(0, Math.sin(k * 1.3))); });
  hills.push(stroke(s, hillLine, { width: s.w * 0.6 }), seg(s, v(-78, hz), v(78, hz), { width: s.w * 0.4, alpha: 0.7 }));
  const hillShade = shadeIn(s, (p) => { const k = ((p.x + 78) / 156) * 24; const i = Math.max(0, Math.min(23, Math.floor(k))); const y = hillLine[i].y + (hillLine[i + 1].y - hillLine[i].y) * (k - i); return p.y > y + 0.6 && p.y < hz - 0.3; }, [-78, hz - 12, 156, 12], { tone: (p) => 0.3 + 0.3 * Math.sin(p.x * 0.09 + 1), spacing: 1.1, angle: Math.PI / 2 - 0.3 });
  // verdure: a tree in the fork, trees along the ways, tufts by the road
  const verdure: Stroke[] = [];
  const treeAt = (X: number, Z: number, h: number) => { const p = G(X, Z); verdure.push(...tree(s, p, (62 * h) / Z)); };
  treeAt(0.1, 12, 3); treeAt(-5.6, 6, 2.4); treeAt(4.5, 17, 3); treeAt(-8, 24, 3); treeAt(1.6, 26, 2.6);
  const onRoad = (X: number, Z: number) => Math.abs(X) < Wd * 0.8 && Z < Zf + 0.4 || [L, Rr].some((pp) => pp.some((q) => Math.hypot(q.x - X, q.y - Z) < Wd * 0.8));
  for (let k = 0, m = 0; k < 400 && m < 26; k++) {
    const Z = 2.5 + s.R() ** 1.5 * 10, X = s.R.range(-1, 1) * Z * 1.0;
    if (onRoad(X, Z)) continue;
    const p = G(X, Z);
    if (Math.abs(p.x) > 74 || p.y < hz + 2) continue;
    verdure.push(...tuft(s, p, 10 / Z)); m++;
  }
  // shade: ruts and the grass in the fork
  const shade = fig(
    ...[-0.24, 0.2].map((d) => poly(s, prj(offsetG(trunk, d)), { width: s.w * 0.35, alpha: 0.5 })),
    hillShade,
    // the verges: a little hatching along the outside of each edge
    shadeIn(s, (p) => p.y > hz + 4 && [lOut, rOut].some((e, k) => { const i = e.findIndex((q) => q.y < p.y); if (i < 1) return false; const x = e[i].x + (e[i - 1].x - e[i].x) * (p.y - e[i].y) / (e[i - 1].y - e[i].y || 1); const d = (p.x - x) * (k ? 1 : -1); return d > 0.4 && d < 1.2 + (p.y - hz) * 0.06; }), [-80, hz, 160, 70], { tone: 0.5, spacing: 1.1, angle: Math.PI / 2 - 0.2 }),
  );
  const g = place(c, { land: fig(hills), road, leftWay, rightWay, verdure: fig(verdure), shade });
  const S = toScene(c, s);
  const centre = (pts: Vec[]) => prj(pts).filter((_, i, a) => i % 4 === 0 || i === a.length - 1).map(S);
  return Object.assign(g, { left: centre(fullL), right: centre(fullR), fork: S(G(0, Zf)) });
});

// ================================================================ signpost

/**
 * A weathered wooden signpost at a crossroads: a square post with a pointed
 * cap, three arrow boards (plank thickness, grain, nails) pointing different
 * ways, two roads crossing on the ground in perspective, grass and a cast
 * shadow. No lettering. Handles: `arms` (the three board Figures, top first).
 * Parts: roads, post, arms, verdure, shade.
 */
export const signpost = define({
  key: "signpost", category: "search", tr: "yol tabelası", en: "signpost at a crossroads",
  use: "choosing a direction, heuristics, actions available in a state",
  parts: ["roads", "post", "arms", "verdure", "shade"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 260);
  const G = groundView(22, 26, 40);
  const base = v(0, 44);
  // three boards: [y at post, direction (+1 right / -1 left), length, slope]
  const spec: [number, number, number, number][] = [[-35, 1, 44, -0.08], [-22, -1, 40, 0.06], [-9, 1, 34, 0.12]];
  const armData = spec.map(([y0, dir, len, sl]) => {
    const h = 7.5, t = 1.8, tipL = 6;
    const P = (x: number, y: number) => v(-dir * 5 + dir * x, y0 + y + dir * x * sl);
    const outline = [P(0, -h / 2), P(len - tipL, -h / 2), P(len, 0), P(len - tipL, h / 2), P(0, h / 2)];
    const under = [P(0, h / 2), P(len - tipL, h / 2), P(len, 0)].map((p) => v(p.x + 0.4 * dir, p.y + t));
    return { outline, under, P, h, len, dir, t };
  });
  const insideArms = (p: Vec) => armData.some((a) => inPoly(p, a.outline) || inPoly(p, [a.outline[4], a.outline[3], a.outline[2], a.under[2], a.under[1], a.under[0]]));
  const arms = armData.map((a) => fig(
    poly(s, [...a.outline, a.outline[0]], { width: s.w * 0.95 }),
    poly(s, a.under, { width: s.w * 0.7 }),
    seg(s, a.outline[4], a.under[0], { width: s.w * 0.6 }),
    ...[-0.18, 0.15].map((f) => stroke(s, [a.P(3, a.h * f), a.P(a.len * 0.45, a.h * f + 0.5), a.P(a.len - 9, a.h * f - 0.3)], { width: s.w * 0.3, alpha: 0.6 })),
    ...blot(s, a.P(2.5, -1.8), 0.6), ...blot(s, a.P(2.5, 1.8), 0.6),
    shadeIn(s, insidePoly([a.outline[4], a.outline[3], a.outline[2], a.under[2], a.under[1], a.under[0]]), [-60, -50, 120, 60], { tone: 0.95, spacing: 0.6, angle: Math.PI / 2 - 0.4 }),
  ));
  const top = -46, pw = 3.2, sd = 2.2;
  const postLines = [
    seg(s, v(-pw, top), v(-pw, base.y)), seg(s, v(pw, top), v(pw, base.y)),
    seg(s, v(pw, top), v(pw + sd, top - 1.2), { width: s.w * 0.7 }), seg(s, v(pw + sd, top - 1.2), v(pw + sd, base.y - 1.2), { width: s.w * 0.7 }),
    ...segs(s, [v(-pw, top), v(0, top - 5), v(pw, top)], { width: s.w * 0.8 }), seg(s, v(0, top - 5), v(pw + sd, top - 1.2), { width: s.w * 0.7 }),
    stroke(s, [v(-1, top + 8), v(-0.6, top + 30), v(-1.2, base.y - 6)], { width: s.w * 0.3, alpha: 0.6 }),
  ];
  const post = fig(cut(s, postLines, insideArms));
  // ground: two roads crossing behind the post
  const cx = 0, cz = 2.3, rw = 0.5;
  const roadEdges: Stroke[] = [];
  const inRoad = (X: number, Z: number, ang: number) => Math.abs(-(X - cx) * Math.sin(ang) + (Z - cz) * Math.cos(ang)) < rw;
  for (const [ang, other] of [[0.5, -0.5], [-0.5, 0.5]]) for (const side of [-1, 1]) {
    let run: Vec[] = [];
    const flush = () => { if (run.length > 1) roadEdges.push(poly(s, run, { width: s.w * 0.6 })); run = []; };
    for (let t = -3; t <= 9; t += 0.08) {
      const X = cx + Math.cos(ang) * t - Math.sin(ang) * rw * side, Z = cz + Math.sin(ang) * t + Math.cos(ang) * rw * side;
      const p = G(X, Z);
      if (Z < 1.05 || Z > 7 || Math.abs(p.x) > 58 || inRoad(X, Z, other) || (Math.abs(p.x) < pw + sd + 0.3 && p.y < base.y + 0.5)) { flush(); continue; }
      run.push(p);
    }
    flush();
  }
  const verdure: Stroke[] = [...tuft(s, v(-pw - 1, base.y + 0.5), 4), ...tuft(s, v(pw + 2.5, base.y + 0.2), 3.5)];
  for (let k = 0, m = 0; k < 300 && m < 14; k++) {
    const Z = 1.1 + s.R() * 5, X = s.R.range(-1, 1) * Z * 1.3;
    if (inRoad(X, Z, 0.5) || inRoad(X, Z, -0.5)) continue;
    const p = G(X, Z);
    if (Math.abs(p.x) > 52 || Math.abs(p.x) < 7) continue;
    verdure.push(...tuft(s, p, 3.6 / Z)); m++;
  }
  const shade = fig(
    shadeIn(s, (p) => p.x > 0.4 && p.x < pw && p.y > top + 1 && p.y < base.y && !insideArms(p), [0, top, pw, base.y - top], { tone: 0.45, spacing: 1.0 }),
    shadeIn(s, (p) => p.x > pw && p.x < pw + sd && p.y > top + (p.x - pw) * -0.55 && p.y < base.y - (p.x - pw) * 0.55 && !insideArms(p), [pw, top - 2, sd, base.y - top + 2], { tone: 0.95, spacing: 0.7, cross: true }),
    // cast shadow of the post on the ground, falling to the lower right
    shadeIn(s, insidePoly([v(pw, base.y - 1), v(pw + 30, base.y + 7), v(pw + 31, base.y + 8.8), v(-pw + 1, base.y + 1)]), [-pw, base.y - 1, 40, 12], { tone: 0.8, spacing: 0.8, angle: 0.25 }),
  );
  const g = place(c, { roads: fig(roadEdges), post, arms: new Group(arms), verdure: fig(verdure), shade });
  return Object.assign(g, { arms });
});

// ================================================================ compass

/**
 * A pocket compass in three-quarter view: a round brass case with a visible
 * rim and side, a bail ring, a graduated dial with an eight-point rose and
 * the needle. Options: `heading` (radians the needle is turned from the
 * rose's north, default -0.3). Parts: case, dial, rose, needle, north (the
 * north half of the needle; takes `accent`), shade.
 */
export const compass = define({
  key: "compass", category: "search", tr: "pusula", en: "compass",
  use: "heuristics, a sense of direction, the gradient, orientation",
  parts: ["case", "shade", "dial", "rose", "needle", "north"],
}, (c: Vec, o: ObjOpts & { heading?: number } = {}) => {
  const s = scale(o, 200);
  const cy = 8, rx = 46, ry = 28, T = 8, sq = ry / rx;
  const E = (r: number, a: number) => v(Math.cos(a) * r, cy + Math.sin(a) * r * sq);
  const kase = fig(
    ellipse(s, v(0, cy), rx, ry, { width: s.w * 1.05 }),
    ellipse(s, v(0, cy), rx * 0.9, ry * 0.9, { width: s.w * 0.6 }),
    seg(s, v(-rx, cy), v(-rx, cy + T)), seg(s, v(rx, cy), v(rx, cy + T)),
    poly(s, ellipsePts(v(0, cy + T), rx, ry, 0, Math.PI, 40), { width: s.w * 1.05 }),
    poly(s, ellipsePts(v(0, cy + T * 0.45), rx, ry, 0.15, Math.PI - 0.15, 36), { width: s.w * 0.35, alpha: 0.7 }),
    // the stem and the bail ring
    ...segs(s, [v(-3.2, cy - ry + 0.5), v(-3.2, cy - ry - 4), v(3.2, cy - ry - 4), v(3.2, cy - ry + 0.5)], { width: s.w * 0.8 }),
    ellipse(s, v(0, cy - ry - 4), 3.2, 1.2, { width: s.w * 0.6 }),
    ellipse(s, v(0, cy - ry - 11), 4.2, 7, { width: s.w * 0.9 }),
    ellipse(s, v(0.6, cy - ry - 11), 2.6, 5.4, { width: s.w * 0.45 }),
  );
  const shade = fig(
    shadeIn(s, (p) => Math.abs(p.x) < rx && p.y > cy + sq * Math.sqrt(Math.max(0, rx * rx - p.x * p.x)) + 0.3 && p.y < cy + T + sq * Math.sqrt(Math.max(0, rx * rx - p.x * p.x)) - 0.3, [-rx, cy, 2 * rx, ry + T], { tone: (p) => 0.25 + 0.7 * ((p.x + rx) / (2 * rx)), spacing: 1.0, angle: Math.PI / 2 - 0.3 }),
    shadeIn(s, (p) => { const d = Math.hypot(p.x / rx, (p.y - cy) / ry); return d > 0.91 && d < 0.99 && p.x + (p.y - cy) * 1.5 > 4; }, [-rx, cy - ry, 2 * rx, 2 * ry], { tone: 0.9, spacing: 0.8 }),
    shadeIn(s, (p) => p.x > 1.5 && p.x < 3.2 && p.y > cy - ry - 4 && p.y < cy - ry, [0, cy - ry - 4, 4, 4], { tone: 0.9, spacing: 0.6 }),
  );
  const dial = fig(
    ellipse(s, v(0, cy), rx * 0.78, ry * 0.78, { width: s.w * 0.5 }),
    ...Array.from({ length: 48 }, (_, i) => { const a = (i / 48) * Math.PI * 2; const long = i % 6 === 0; return seg(s, E(rx * 0.88, a), E(rx * (long ? 0.74 : 0.81), a), { width: s.w * (long ? 0.5 : 0.35) }); }),
    // a glint on the glass
    poly(s, ellipsePts(v(0, cy), rx * 0.7, ry * 0.7, 3.55, 4.25, 10), { width: s.w * 0.45, alpha: 0.8 }),
  );
  const pts: Vec[] = [];
  for (let k = 0; k < 16; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 8; const r = k % 4 === 0 ? 0.64 : k % 2 === 0 ? 0.38 : 0.1; pts.push(E(rx * r, a)); }
  const unsq = (p: Vec) => v(p.x, (p.y - cy) / sq);
  const rose = fig(closedStroke(s, pts, { width: s.w * 0.6, wobble: 0.1 }),
    ...[0, 2, 4, 6].map((k) => seg(s, v(0, cy), pts[k * 2], { width: s.w * 0.35 })),
    shadeIn(s, and(insidePoly(pts), (p) => { const q = unsq(p); const a = (Math.atan2(q.y, q.x) + Math.PI * 4) % (Math.PI / 4); return a < Math.PI / 8; }), [-rx, cy - ry, 2 * rx, 2 * ry], { tone: 0.85, spacing: 0.7 }));
  const hd = -Math.PI / 2 + (o.heading ?? -0.3);
  const nw = 3.2, nl = rx * 0.68;
  const tipN = E(nl, hd), tipS = E(nl * 0.9, hd + Math.PI), sideA = E(nw, hd + Math.PI / 2), sideB = E(nw, hd - Math.PI / 2);
  const nTri = [tipN, sideA, sideB], sTri = [tipS, sideA, sideB];
  const needle = fig(poly(s, [sideA, tipS, sideB], { width: s.w * 0.7 }), ring(s, v(0, cy), 1.8, { width: s.w * 0.6, squash: 0.6 }));
  const north = fig(poly(s, [sideB, tipN, sideA], { width: s.w * 0.8, color: o.accent }),
    shadeIn(s, insidePoly(nTri), [-rx, cy - ry, 2 * rx, 2 * ry], { tone: 1, spacing: 0.55, color: o.accent }));
  void sTri;
  const g = place(c, { case: kase, shade, dial, rose: fig(cut(s, rose.strokes, (p) => inPoly(p, nTri) || inPoly(p, sTri))), needle, north });
  return g;
});

// ================================================================ magnifying glass

/**
 * A magnifying glass: a round lens in a rim with visible thickness, glints
 * on the glass, a turned wooden handle with a brass ferrule. Handles:
 * `lens` (scene centre of the glass) and `radius` (px), so a scene can put
 * something under it. Parts: rim, glass, handle, shade.
 */
export const magnifyingGlass = define({
  key: "magnifying-glass", category: "search", tr: "büyüteç", en: "magnifying glass",
  use: "search, looking closely, inspection, interpretability",
  parts: ["rim", "glass", "handle", "shade"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 220);
  const L = v(-14, -14), R = 30, Rw = 4.2;
  const rim = fig(
    ring(s, L, R, { width: s.w * 0.8 }), ring(s, L, R + Rw, { width: s.w * 1.0 }),
    poly(s, ellipsePts(v(L.x + 1.8, L.y + 1.8), R + Rw, R + Rw, -0.75, 2.3, 40), { width: s.w * 0.8 }),
  );
  const glass = fig(
    poly(s, ellipsePts(L, R * 0.8, R * 0.8, 3.5, 4.3, 12), { width: s.w * 0.6 }),
    poly(s, ellipsePts(L, R * 0.68, R * 0.68, 3.75, 4.05, 6), { width: s.w * 0.5 }),
    poly(s, ellipsePts(L, R * 0.82, R * 0.82, 0.35, 0.8, 8), { width: s.w * 0.35, alpha: 0.6 }),
  );
  const a = Math.PI / 4 + 0.05, d = v(Math.cos(a), Math.sin(a)), n = v(-d.y, d.x);
  const h0 = v(L.x + d.x * (R + Rw - 0.6), L.y + d.y * (R + Rw - 0.6));
  const prof: [number, number][] = [[0, 2.4], [3, 2.4], [3.4, 3.5], [9, 3.5], [9.4, 2.7], [10.6, 4.3], [13, 4.3], [14, 3.3], [22, 4.4], [34, 5.1], [43, 4.7], [45, 5.6], [48, 5.6], [49.5, 4.2], [51, 0]];
  const A = (t: number, w: number) => v(h0.x + d.x * t + n.x * w, h0.y + d.y * t + n.y * w);
  const outline = [...prof.map(([t, w]) => A(t, -w)), ...[...prof].reverse().map(([t, w]) => A(t, w))];
  const handle = fig(
    poly(s, [...outline, outline[0]], { width: s.w * 0.95 }),
    ...[3.4, 9, 10.6, 13, 45, 48].map((t) => { const w = prof.find(([tt]) => tt >= t)![1]; return stroke(s, [A(t, -w), A(t + 0.6, 0), A(t, w)], { width: s.w * 0.5 }); }),
    stroke(s, [A(17, -1.2), A(30, -1.8), A(41, -1.4)], { width: s.w * 0.3, alpha: 0.6 }),
  );
  const rel = (p: Vec) => { const q = v(p.x - h0.x, p.y - h0.y); return { t: q.x * d.x + q.y * d.y, w: q.x * n.x + q.y * n.y }; };
  const wAt = (t: number) => { for (let i = 1; i < prof.length; i++) if (t <= prof[i][0]) { const [t0, w0] = prof[i - 1], [t1, w1] = prof[i]; return w0 + ((w1 - w0) * (t - t0)) / (t1 - t0 || 1); } return 0; };
  const shade = fig(
    shadeIn(s, insidePoly(outline), [h0.x - 8, h0.y - 8, 50, 50], { tone: (p) => { const { t, w } = rel(p); const f = w / Math.max(1, wAt(t)); return t < 14 ? clamp01(0.3 + f * 0.7) : clamp01(0.05 + f * 0.95); }, spacing: 0.8 }),
    shadeIn(s, (p) => { const r = Math.hypot(p.x - L.x, p.y - L.y), r2 = Math.hypot(p.x - L.x - 1.8, p.y - L.y - 1.8); return (r > R + 0.4 && r < R + Rw - 0.4 && (p.x - L.x) + (p.y - L.y) > R * 0.3) || (r > R + Rw + 0.3 && r2 < R + Rw); }, [L.x - R - 6, L.y - R - 6, 2 * R + 14, 2 * R + 14], { tone: (p) => clamp01(0.3 + ((p.x - L.x) + (p.y - L.y)) / (2 * R)), spacing: 0.75, angle: -Math.PI / 4 }),
  );
  const g = place(c, { rim, glass, handle: fig(cut(s, handle.strokes, (p) => Math.hypot(p.x - L.x, p.y - L.y) < R + Rw - 0.8)), shade });
  return Object.assign(g, { lens: toScene(c, s)(L), radius: R * s.k });
});

// ================================================================ telescope

/**
 * A brass refracting telescope on a wooden tripod, pointing up to the right:
 * tapered tube in three sections with collars, a dew shield and objective
 * lens, a small finder scope. Handles: `aim` (unit vector the tube points)
 * and `objective` (scene point of the lens), to draw a line of sight.
 * Parts: tripod, tube, fittings, shade.
 */
export const telescope = define({
  key: "telescope", category: "search", tr: "teleskop", en: "telescope",
  use: "looking ahead, lookahead search, exploration, long-horizon planning",
  parts: ["tripod", "tube", "fittings", "shade"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 240);
  const M = v(-2, -8), a = -0.45, u = v(Math.cos(a), Math.sin(a)), n = v(-u.y, u.x);
  const A = (t: number, w: number) => v(M.x + u.x * t + n.x * w, M.y + u.y * t + n.y * w);
  const secs: [number, number, number, number][] = [[-52, -44, 2.4, 2.4], [-44, -24, 3.8, 3.8], [-24, 40, 6, 7.4], [40, 52, 8.8, 8.8]];
  const tubeOut: Vec[][] = secs.map(([t0, t1, r0, r1]) => [A(t0, -r0), A(t1, -r1), A(t1, r1), A(t0, r0)]);
  const end = (t: number, r: number, full = false, w = 0.6) => {
    const pts = ellipsePts(v(0, 0), r * 0.32, r, full ? 0 : -Math.PI / 2, full ? Math.PI * 2 : Math.PI / 2, 20).map((p) => A(t + p.x, p.y));
    return poly(s, pts, { width: s.w * w });
  };
  const tube = fig(
    ...tubeOut.flatMap((q) => [seg(s, q[0], q[1]), seg(s, q[3], q[2])]),
    ...secs.map(([t0, , r0]) => end(t0, r0)),
    end(52, 8.8, true, 0.9), end(52, 6.6, true, 0.5),
    end(-52, 2.4, true, 0.6),
  );
  const fittings = fig(
    ...[-24, -21, 12, 15, 40].map((t) => end(t, (t < 0 ? 6.1 : 6 + (1.4 * (t + 24)) / 64) + 0.5, false, 0.7)),
    // the mount: a fork and its knob
    ring(s, M, 2.2, { width: s.w * 0.7 }), ...blot(s, M, 0.8),
    ...segs(s, [v(M.x - 3, M.y + 4), v(M.x - 3, M.y + 13), v(M.x + 3, M.y + 13), v(M.x + 3, M.y + 4)], { width: s.w * 0.8 }),
  );
  const head = v(M.x, M.y + 13);
  const leg = (to: Vec, w = 1.3, alpha = 1) => { const dx = to.x - head.x, dy = to.y - head.y, l = Math.hypot(dx, dy), nx = -dy / l, ny = dx / l; return [seg(s, v(head.x + nx * w * 0.6, head.y + ny * w * 0.6), v(to.x + nx * w, to.y + ny * w), { width: s.w * 0.8, alpha }), seg(s, v(head.x - nx * w * 0.6, head.y - ny * w * 0.6), v(to.x - nx * w, to.y - ny * w), { width: s.w * 0.8, alpha }), seg(s, v(to.x - nx * w, to.y - ny * w), v(to.x + nx * w, to.y + ny * w), { width: s.w * 0.6, alpha })]; };
  const feet = [v(-30, 50), v(26, 50), v(4, 42)];
  const tubeIn = (p: Vec) => tubeOut.some((q) => inPoly(p, q)) || inPoly(p, ellipsePts(v(0, 0), 8.8 * 0.32, 8.8, 0, Math.PI * 2, 16).map((q) => A(52 + q.x, q.y)));
  const tripod = fig(cut(s, [...leg(feet[2], 1.1, 0.7), ...leg(feet[0]), ...leg(feet[1]),
  ], tubeIn));
  const rel = (p: Vec) => (p.x - M.x) * n.x + (p.y - M.y) * n.y;
  const shade = fig(
    shadeIn(s, tubeIn, [-60, -45, 115, 50], { tone: (p) => { const t = (p.x - M.x) * u.x + (p.y - M.y) * u.y; const r = t < -44 ? 2.4 : t < -24 ? 3.8 : t < 40 ? 6 + (1.4 * (t + 24)) / 64 : 8.8; return clamp01(0.15 + (rel(p) / r) * 0.95); }, spacing: 0.9, angle: a + Math.PI / 2 - 0.25 }),
    shadeIn(s, (p) => inPoly(p, ellipsePts(v(0, 0), 6.6 * 0.32, 6.6, 0, Math.PI * 2, 16).map((q) => A(52 + q.x, q.y))), [M.x + 30, M.y - 40, 30, 30], { tone: 0.95, spacing: 0.55, cross: true }),
  );
  const g = place(c, { tripod, tube, fittings, shade });
  return Object.assign(g, { aim: u, objective: toScene(c, s)(A(52, 0)) });
});

// ================================================================ lantern

/**
 * A hurricane lantern with its flame lit, held in the dark: wire bail,
 * vented cap, glass globe with guard wires, side tubes and fuel tank. The
 * darkness around it is cross-hatching that thins towards the light, so the
 * lantern seems to carve a lit circle out of the night (`dark: false` leaves
 * it out). Handles: `flamePoint` (scene centre of the flame), `glow` (px
 * radius of the clear circle). Parts: darkness, frame, globe, flame (takes
 * `accent`), shade.
 */
export const lantern = define({
  key: "lantern", category: "search", tr: "fener", en: "lantern",
  use: "searching in the dark, partial observability, exploration, local knowledge",
  parts: ["darkness", "frame", "globe", "flame", "shade"],
}, (c: Vec, o: ObjOpts & { dark?: boolean } = {}) => {
  const s = scale(o, 240);
  const gr = (y: number) => 13 + 4.5 * Math.cos(((y + 1) / 25) * Math.PI / 2) ** 1.2; // globe half-width
  const gy0 = -24, gy1 = 22;
  const gl = Array.from({ length: 13 }, (_, k) => { const y = gy0 + ((gy1 - gy0) * k) / 12; return v(-gr(y), y); });
  const grt = gl.map((p) => v(-p.x, p.y)).reverse();
  const e = 0.28;
  const globeOutline = [...gl, ...grt];
  const frame = fig(
    // bail
    stroke(s, [v(-23, -26), v(-22.5, -36), v(-15, -46), v(0, -50), v(15, -46), v(22.5, -36), v(23, -26)], { width: s.w * 0.55 }),
    stroke(s, [v(-6, -49.3), v(0, -50.6), v(6, -49.3)], { width: s.w * 1.6 }),
    
    // cap: chimney, cone, rim
    ellipse(s, v(0, -38), 5, 5 * e, { width: s.w * 0.7 }),
    seg(s, v(-5, -38), v(-5, -34)), seg(s, v(5, -38), v(5, -34)),
    stroke(s, [v(-5, -34), v(-12, -29), v(-17, -26)]), stroke(s, [v(5, -34), v(12, -29), v(17, -26)]),
    poly(s, ellipsePts(v(0, -26), 17, 17 * e, 0, Math.PI, 22), { width: s.w * 0.9 }),
    ...[-0.6, 0, 0.6].map((x) => ellipse(s, v(x * 14, -30.4 + Math.abs(x) * 1.6), 1.6, 0.8, { width: s.w * 0.45 })),
    // collar under the globe, burner, tank
    poly(s, ellipsePts(v(0, gy1), 14, 14 * e, 0, Math.PI, 20), { width: s.w * 0.7 }),
    seg(s, v(-14, gy1), v(-14, gy1 + 4)), seg(s, v(14, gy1), v(14, gy1 + 4)),
    poly(s, ellipsePts(v(0, gy1 + 4), 14, 14 * e, 0, Math.PI, 20), { width: s.w * 0.7 }),
    stroke(s, [v(-14, gy1 + 4), v(-20, gy1 + 7), v(-21, gy1 + 13), v(-20, gy1 + 19)]), stroke(s, [v(14, gy1 + 4), v(20, gy1 + 7), v(21, gy1 + 13), v(20, gy1 + 19)]),
    poly(s, ellipsePts(v(0, gy1 + 19), 20, 20 * e, 0, Math.PI, 26), { width: s.w * 1.0 }),
    poly(s, ellipsePts(v(0, gy1 + 8), 20.6, 20.6 * e, 0.1, Math.PI - 0.1, 24), { width: s.w * 0.4, alpha: 0.7 }),
    // side tubes from the tank to the cap
    ...[-1, 1].flatMap((sd) => [seg(s, v(sd * 20.5, gy1 + 8), v(sd * 20.5, -24), { width: s.w * 0.7 }), seg(s, v(sd * 23, gy1 + 9), v(sd * 23, -25), { width: s.w * 0.7 }),
      stroke(s, [v(sd * 23, -25), v(sd * 22, -27.5), v(sd * 17, -27)], { width: s.w * 0.6 })]),
    // burner knob
    ring(s, v(15.5, gy1 + 2), 1.6, { width: s.w * 0.6 }), seg(s, v(14, gy1 + 2), v(13.9, gy1 + 2), {}),
  );
  const globe = fig(
    poly(s, gl, { width: s.w * 0.8 }), poly(s, grt, { width: s.w * 0.8 }),
    poly(s, ellipsePts(v(0, gy0), gr(gy0), gr(gy0) * e, 0, Math.PI, 18), { width: s.w * 0.55 }),
    // guard wires bow over the glass
    ...[-0.72, -0.25, 0.25, 0.72].map((f) => poly(s, Array.from({ length: 12 }, (_, k) => { const y = gy0 + 1 + ((gy1 - gy0 - 2) * k) / 11; return v(f * (gr(y) + 1.2), y + Math.sqrt(1 - f * f) * 1.2); }), { width: s.w * 0.45 })),
    poly(s, ellipsePts(v(0, 0), gr(0) + 1.2, (gr(0) + 1.2) * e, 0, Math.PI, 22), { width: s.w * 0.45 }),
    // glints
    stroke(s, [v(-11, -14), v(-12.5, -6), v(-12.2, 2)], { width: s.w * 0.5 }), stroke(s, [v(-9, -10), v(-9.6, -6)], { width: s.w * 0.4 }),
  );
  const fl = [v(0, -9), v(2.4, -3), v(3.2, 2), v(2, 5.5), v(0, 6.5), v(-2, 5.5), v(-3.2, 2), v(-2.4, -3)];
  const flame = fig(closedStroke(s, fl, { width: s.w * 0.8, color: o.accent }), closedStroke(s, fl.map((p) => v(p.x * 0.45, 2 + (p.y - 2) * 0.5)), { width: s.w * 0.45, color: o.accent }),
    // wick and its holder
    seg(s, v(-4, 9.5), v(4, 9.5), { width: s.w * 0.6 }), seg(s, v(0, 6.5), v(0, 9.5), { width: s.w * 0.5 }));
  const lanternIn = (p: Vec) => inPoly(p, globeOutline) || (Math.abs(p.x) < 24 && p.y > gy1 - 2 && p.y < gy1 + 19 + 20 * e) || (Math.abs(p.x) < 24 && p.y > -40 && p.y < gy0 + 1) || (Math.abs(p.x) > 19 && Math.abs(p.x) < 24.5 && p.y > -28 && p.y < gy1 + 10) || (p.y < -24 && p.y > -53 && Math.abs(p.x) < 18.5 && Math.abs(p.x) > (p.y < -46 ? 0 : 14) - 4 && !(Math.abs(p.x) < 14 && p.y > -46 && p.y < -40));
  const shade = fig(
    shadeIn(s, (p) => p.y > gy1 + 4 && p.y < gy1 + 19 + 20 * e * Math.sqrt(Math.max(0, 1 - (p.x / 20) ** 2)) && Math.abs(p.x) < 20.5 - (p.y < gy1 + 7 ? (gy1 + 7 - p.y) * 2 : 0), [-21, gy1 + 4, 42, 21], { tone: (p) => 0.3 + 0.65 * ((p.x + 20) / 40), spacing: 0.9, angle: Math.PI / 2 - 0.3 }),
    shadeIn(s, (p) => p.y > -34 && p.y < -26 + 17 * e * Math.sqrt(Math.max(0, 1 - (p.x / 17) ** 2)) && Math.abs(p.x) < 5 + (p.y + 34) * (12 / 8) && p.x > 0, [0, -34, 18, 13], { tone: 0.8, spacing: 0.8 }),
    shadeIn(s, (p) => Math.abs(p.x) > 20.6 && Math.abs(p.x) < 22.9 && p.y > -24 && p.y < gy1 + 8, [-23, -24, 46, 54], { tone: (p) => (p.x > 0 ? 0.95 : 0.35), spacing: 0.7, angle: Math.PI / 2 - 0.15 }),
  );
  const glowR = 30;
  const darkness = o.dark === false ? fig() : fig(shadeIn(s, (p) => !lanternIn(p) && Math.hypot(p.x, p.y + 2) < 64, [-64, -66, 128, 128], {
    tone: (p) => { const d = Math.hypot(p.x, (p.y + 2) / 1.55), D = Math.hypot(p.x, p.y + 2); return clamp01((d - glowR) / 20) * (D > 58 ? clamp01((64 - D) / 6) : 1); }, spacing: 1.5, cross: true, angle: -Math.PI * 0.32,
  }));
  const g = place(c, { darkness, frame, globe, flame, shade });
  return Object.assign(g, { flamePoint: toScene(c, s)(v(0, 0)), glow: glowR * s.k });
});

// ================================================================ summit flag

/**
 * A mountain with a flag planted on its summit, Leonardo-style: crisp
 * ridges, rock hatched on the faces turned from the light, snow left white
 * near the top, and a dotted zig-zag trail climbing the lit face.
 * Handles: `trail` (scene points from the foot to the summit, for moveAlong),
 * `summit` (scene point). Parts: rock, ridges, shade, trail, pole, flag (takes `accent`).
 */
export const summitFlag = define({
  key: "summit-flag", category: "search", tr: "zirvede bayrak", en: "flag on a summit",
  use: "reaching the goal, hill climbing, global optimum, achievement",
  parts: ["rock", "ridges", "shade", "trail", "pole", "flag"],
}, (c: Vec, o: ObjOpts = {}) => {
  const s = scale(o, 240);
  const top = v(4, -28);
  const outline = [v(-74, 46), v(-60, 30), v(-50, 22), v(-42, 10), v(-34, 2), v(-28, 6), v(-22, 0), v(-14, -8), v(-6, -18), top, v(12, -20), v(18, -14), v(24, -12), v(30, -4), v(38, 4), v(44, 2), v(50, 10), v(58, 22), v(66, 32), v(76, 46)];
  const rock = fig(poly(s, outline.slice(0, 10), { width: s.w * 1.0 }), poly(s, outline.slice(9), { width: s.w * 1.0 }), seg(s, v(-76, 46), v(78, 46), { width: s.w * 0.5, alpha: 0.7 }));
  // spines from each peak: the boundary between lit and shaded faces
  const spine = [top, v(8, -14), v(6, -2), v(11, 12), v(9, 26), v(14, 46)];
  const spine3 = [v(44, 2), v(46, 16), v(43, 30), v(47, 46)];
  const ridges = fig(stroke(s, spine, { width: s.w * 0.7 }), stroke(s, spine3, { width: s.w * 0.55 }),
    // snow line around the summit and a few strata on the lit face
    stroke(s, [v(-8, -14), v(-4, -10), v(-1, -13), v(3, -8), v(7, -11)], { width: s.w * 0.45 }),
    stroke(s, [v(9, -11), v(13, -8), v(16, -11), v(19, -8)], { width: s.w * 0.45 }),
    ...[[v(-20, 8), v(-14, 6), v(-8, 9)], [v(-12, 22), v(-4, 19), v(2, 23)], [v(-46, 30), v(-40, 27), v(-36, 31)], [v(-26, 34), v(-18, 31), v(-12, 35)], [v(24, 6), v(30, 4), v(36, 8)]].map((p) => stroke(s, p, { width: s.w * 0.35, alpha: 0.7 })));
  const xAt = (pts: Vec[], y: number) => { for (let i = 1; i < pts.length; i++) if (y >= pts[i - 1].y && y <= pts[i].y) return pts[i - 1].x + ((pts[i].x - pts[i - 1].x) * (y - pts[i - 1].y)) / (pts[i].y - pts[i - 1].y || 1); return NaN; };
  const inside = insidePoly([...outline, v(76, 47), v(-74, 47)]);
  const snow = (p: Vec) => p.y < -11 + Math.sin(p.x * 0.8) * 1.5;
  const shade = shadeIn(s, (p) => inside(p) && p.y < 45.5 && ((p.x > xAt(spine, p.y) + 0.6 && !snow(p)) || (p.x > xAt(spine3, p.y) + 0.6)), [-74, -28, 150, 74], {
    tone: (p) => clamp01(0.3 + (p.y + 10) / 110 + (p.x > xAt(spine, p.y) && p.x - xAt(spine, p.y) < 10 ? 0.3 : 0)), spacing: 1.05, cross: true, curl: 0.08,
  });
  const trailD = [v(-46, 45), v(-24, 40), v(-38, 32), v(-16, 26), v(-28, 17), v(-8, 10), v(-16, 1), v(-3, -6), v(-6, -14), v(0, -21), v(top.x - 1, top.y + 2)];
  const trail = fig(dashes(s, trailD, 1.2, 1.4, { width: s.w * 0.6 }));
  const pole = fig(seg(s, top, v(top.x, top.y - 26), { width: s.w * 0.9 }), ...blot(s, v(top.x, top.y - 26.5), 0.9));
  const fy = top.y - 25;
  const flagPts = [v(top.x, fy), v(top.x + 7, fy - 2.2), v(top.x + 14, fy + 0.4), v(top.x + 21, fy - 1), v(top.x + 20, fy + 5.5), v(top.x + 13, fy + 7.4), v(top.x + 6, fy + 5.2), v(top.x, fy + 8.5)];
  const flag = fig(poly(s, [...flagPts, flagPts[0]], { width: s.w * 0.8, color: o.accent }),
    shadeIn(s, and(insidePoly(flagPts), (p) => p.x > top.x + 8 && p.x < top.x + 15), [top.x, fy - 3, 22, 12], { tone: 0.8, spacing: 0.8, color: o.accent }));
  const g = place(c, { rock, ridges, shade, trail, pole, flag });
  const S = toScene(c, s);
  return Object.assign(g, { trail: spline(trailD, 3).map(S), summit: S(top) });
});
