"use strict";
// Exhaustive search over the Relay's layout (spoils the puzzle).
//   node tools/echo35-solver.js [maxEchoes]
// Every life starts at the same instant, so "k echoes plus the player" is one
// joint search over k+1 walkers on a graph of the room, in 0.5s ticks. A walker
// crosses a plate gate only if an EARLIER life is on its plate. The slow anvil
// gate uses one shared timer, which only makes the search more generous: "no
// solution" is trustworthy, and a solution is confirmed by replaying it in the
// real level (tools/echo35-harness.js).
const path = require("node:path");
const fs = require("node:fs");
const MAZE = new Function(fs.readFileSync(path.join(__dirname, "../level35/maze-data.js"), "utf8") + "; return MAZE;")();
const R = MAZE.rooms.relay;

const TICK = 0.5, SPEED = 230;
const maxEchoes = Number(process.argv[2] || 3);
const gates = R.gates;
const holdTicks = Math.round((gates.find((g) => g.hold)?.hold || 0) / TICK);

const pt = {}; // waypoint name -> [x,y]
pt.S = [MAZE.start.x, MAZE.start.y];
for (const p of R.plates) pt[p.id] = [p.x, p.y];
for (const g of gates) { pt["f" + g.id] = [g.x, g.y + 40]; pt["b" + g.id] = [g.x, g.y - 20]; }
pt.X = [R.exit.x, R.exit.y];
pt.R = [R.anvilRoom.x + R.anvilRoom.w / 2, R.anvilRoom.y + R.anvilRoom.h / 2];

const clique = (...n) => n.flatMap((a, i) => n.slice(i + 1).map((b) => [a, b]));
const edges = [
  ...clique("S", "I", "A", "III", "fg1", "fgA"), // the hall
  ...clique("bg1", "II", "fg2"),                 // hidden chamber
  ["bg2", "fg3"], ["bg3", "X"],
  ["bgA", "R"],                                  // anvil room
  ...gates.map((g) => ["f" + g.id, "b" + g.id, g.id]),
];
const names = Object.keys(pt), adj = names.map(() => []);
const id = (n) => names.indexOf(n);
function add(a, b, gate) { adj[a].push({ to: b, gate }); }
for (const [a, b, gate] of edges) {
  const ticks = gate ? 1 : Math.max(1, Math.round(Math.hypot(pt[a][0] - pt[b][0], pt[a][1] - pt[b][1]) / (SPEED * TICK)));
  for (const [u, v] of [[a, b], [b, a]]) {
    let prev = id(u);
    for (let i = 1; i < ticks; i++) { const mid = names.push(`${u}>${v}${i}`) - 1; adj.push([]); add(prev, mid); prev = mid; }
    add(prev, id(v), gate);
  }
}
const END = names.push("end") - 1; // flattened: walks no more
adj.push([]);
adj.forEach((list, i) => list.push({ to: i }));
for (const n of ["R", "bgA"]) add(id(n), END);

const N = names.length;
const plateNode = Object.fromEntries(R.plates.map((p) => [p.id, id(p.id)]));
const isOn = (pos, plate) => pos === plateNode[plate];

function solve(echoes) {
  const k = echoes + 1, T = holdTicks + 1;
  const size = N ** k * T;
  const parent = new Int32Array(size).fill(-1);
  const enc = (pos, t) => pos.reduceRight((acc, p) => acc * N + p, 0) * T + t;
  const dec = (s) => { let t = s % T, v = (s - t) / T; const pos = []; for (let i = 0; i < k; i++) { pos.push(v % N); v = Math.floor(v / N); } return { pos, t }; };
  const start = enc(new Array(k).fill(id("S")), 0);
  parent[start] = start;
  let frontier = [start], ticks = 0;
  while (frontier.length) {
    const next = [];
    for (const s of frontier) {
      const { pos, t } = dec(s);
      const options = pos.map((p, i) => adj[p].filter((e) => {
        if (i === k - 1 && e.to === END) return false; // the player must walk out
        if (!e.gate) return true;
        const g = gates.find((x) => x.id === e.gate);
        if (g.hold && t > 0) return true;
        return g.plates.some((pl) => pos.some((q, j) => j < i && isOn(q, pl)));
      }).map((e) => e.to));
      const move = new Array(k);
      const rec = (i) => {
        if (i < k) { for (const to of options[i]) { move[i] = to; rec(i + 1); } return; }
        const slow = gates.find((g) => g.hold);
        const t2 = slow && move.some((q) => slow.plates.some((pl) => isOn(q, pl))) ? holdTicks : Math.max(0, t - 1);
        const n = enc(move, t2);
        if (parent[n] !== -1) return;
        parent[n] = s;
        next.push(n);
      };
      rec(0);
    }
    ticks++;
    const goal = next.find((s) => { const { pos } = dec(s); return pos[k - 1] === id("X") && pos.slice(0, -1).every((p) => p === END); });
    if (goal !== undefined) {
      const trail = [];
      for (let s = goal; s !== start; s = parent[s]) trail.push(dec(s).pos.map((p) => names[p]));
      return { ticks, trail: trail.reverse() };
    }
    frontier = next;
  }
  return null;
}

// Each life as a list of "waypoint" or "waypoint xN ticks".
function plans(trail) {
  return trail[0].map((_, i) => {
    const out = [];
    for (const step of trail) {
      const n = step[i];
      if (n.includes(">")) continue;
      if (out.length && out[out.length - 1].at === n) out[out.length - 1].ticks++;
      else out.push({ at: n, ticks: 1 });
      if (n === "end") break;
    }
    return out;
  });
}

module.exports = { solve, plans };
if (require.main === module) {
  for (let e = 0; e <= maxEchoes; e++) {
    const began = Date.now();
    const found = solve(e);
    console.log(`${e} echoes: ${found ? "solvable in " + found.ticks * TICK + "s" : "no solution"}  (${((Date.now() - began) / 1000).toFixed(1)}s search)`);
    if (found) { plans(found.trail).forEach((p, i) => console.log(`  life ${i + 1}: ` + p.map((s) => s.at + (s.ticks > 1 ? "x" + s.ticks : "")).join(" "))); break; }
  }
}
