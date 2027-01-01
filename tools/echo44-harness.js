"use strict";
// Level 44 in a Node vm: real engine, echo and level code with a stubbed DOM.
// Spoils the puzzle.  node tools/echo44-harness.js .
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = process.argv[2] || ".";
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

function boot() {
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : /Gradient$/.test(String(k)) ? () => grad : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  const el = () => ({ classList: { add() {}, remove() {} }, addEventListener() {}, getContext: () => ctx, style: {}, appendChild() {}, setAttribute() {} });
  const sandbox = {
    console, setTimeout, clearTimeout, performance,
    document: { getElementById: el, createElement: el, addEventListener() {}, body: el(), head: el(), readyState: "complete" },
    location: { search: "", pathname: "/level44/index.html", href: "" },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    Image: function () {},
    Audio: function () { this.play = () => Promise.resolve(); this.pause = () => {}; this.cloneNode = () => this; this.addEventListener = () => {}; },
    requestAnimationFrame() {},
    Music: { start() {}, noteDeath() {}, fadeOutAndStop() {}, setIntense() {} },
  };
  sandbox.window = sandbox;
  sandbox.addEventListener = () => {};
  sandbox.parent = sandbox;
  vm.createContext(sandbox);
  const run = (code) => vm.runInContext(code, sandbox);
  run(read("shared/echo.js"));
  run(read("shared/engine-core.js"));
  let vec = { x: 0, y: 0 };
  sandbox.__vec = () => vec;
  const keys = {};
  sandbox.__take = (k) => { const v = !!keys[k]; keys[k] = false; return v; };
  run("Engine.initInput = () => ({ getMoveVec: () => __vec() }); Engine.initIdleVoice = () => {}; Engine.wireWinButtons = () => {}; Engine.initInteract = () => ({ takeBackward: () => __take('q'), takeForward: () => __take('e'), setInteractUIVisible() {} });");
  run(read("shared/sprites.js"));
  run(read("level44/maze-data.js"));
  run(read("level44/audio.js"));
  run(read("level44/game.js"));
  return {
    setVec(x, y) { vec = { x, y }; },
    press(k) { keys[k] = true; },
    step(dt) { run(`update(${dt}); render();`); },
    get: (e) => run(e),
  };
}

function walkTo(g, x, y, dt) {
  for (let t = 0; t < 10; t += dt) {
    if (g.get("state.phase") !== "playing") return false;
    const dx = x - g.get("state.player.x"), dy = y - g.get("state.player.y"), d = Math.hypot(dx, dy);
    if (d < 6) { g.setVec(0, 0); return true; }
    const k = Math.min(1, d / (230 * dt));
    g.setVec((dx / d) * k, (dy / d) * k);
    const bx = g.get("state.player.x"), by = g.get("state.player.y");
    g.step(dt);
    // a fall or a climb ends the leg
    if (Math.hypot(g.get("state.player.x") - bx, g.get("state.player.y") - by) > 100 && g.get("state.phase") === "playing") { g.setVec(0, 0); return true; }
  }
  return false;
}
function wait(g, sec, dt) { g.setVec(0, 0); for (let t = 0; t < sec; t += dt) g.step(dt); }
function until(g, expr, dt, max) { for (let t = 0; t < (max || 12) && !g.get(expr); t += dt) wait(g, dt, dt); return g.get(expr); }

let failures = 0;
function check(name, ok, extra) {
  if (ok) console.log("  ok   " + name);
  else { failures++; console.log("  FAIL " + name + (extra !== undefined ? "  -> " + JSON.stringify(extra) : "")); }
}
const route = (g, dt, ...pts) => pts.every(([x, y]) => walkTo(g, x, y, dt));
const phase = (g) => g.get("state.phase");
const px = (g) => g.get("state.player.x"), py = (g) => g.get("state.player.y");
const life = (g) => g.get("echo.sys.lifeTime");
// stand still until the life clock reads t
function at(g, t, dt) { if (life(g) > t) return false; g.setVec(0, 0); while (life(g) < t) g.step(dt); return true; }
function anvil(g, dt) { g.press("e"); wait(g, 0.05, dt); const ok = phase(g) === "crushed"; until(g, "state.phase === 'playing'", dt, 8); return ok; }

const START = [750, 1285], FOOT = [750, 1200], BL = [300, 1200], TL = [300, 300], TM = [750, 300], TR = [1200, 300], RM = [1200, 750];
const LATCH1 = [960, 1200], LATCH2 = [200, 900], LATCH3 = [1000, 205];
const SBELL = [900, 1300], WBELL = [200, 750], NBELL = [750, 205], EBELL = [1300, 750];
const LA = [500, 1300], LB = [400, 750], LC = [750, 380];
const T = { W: 9, S: 11, E: 14, N: 17 };

// Three lives. Each latches the way on, rings on cue, and leaves its weight.
function south(g, dt, ring) {
  route(g, dt, START, FOOT, LATCH1, [900, 1200]);
  const ok = at(g, ring, dt);
  route(g, dt, SBELL, [900, 1200], [500, 1200], LA);
  return ok && anvil(g, dt);
}
function west(g, dt, ring) {
  route(g, dt, FOOT, BL);
  if (!until(g, "state.open.I", dt, 30)) return false;
  route(g, dt, [300, 900], LATCH2, [300, 900], [300, 750]);
  const ok = at(g, ring, dt);
  route(g, dt, WBELL, [300, 750], LB);
  return ok && anvil(g, dt);
}
function north(g, dt, ring) {
  route(g, dt, FOOT, BL);
  if (!until(g, "state.open.I", dt, 30)) return false;
  route(g, dt, [300, 1040]);
  if (!until(g, "state.open.II", dt, 30)) return false;
  // latch the east gate, then come back for the bell
  route(g, dt, TL, [1000, 300], LATCH3, [1000, 300], TM);
  const ok = at(g, ring, dt);
  route(g, dt, NBELL, TM, LC);
  return ok && anvil(g, dt);
}

function prepare(g, dt) {
  return { south: south(g, dt, T.S), west: west(g, dt, T.W), north: north(g, dt, T.N) };
}
// The living ring the third bell, in the east, then go round to the court.
function ringEast(g, dt) {
  route(g, dt, FOOT, BL);
  until(g, "state.open.I", dt, 30); route(g, dt, [300, 1040]);
  until(g, "state.open.II", dt, 30); route(g, dt, TL, [1000, 300]);
  until(g, "state.open.III", dt, 30); route(g, dt, TR, RM);
  at(g, T.E, dt); route(g, dt, EBELL);
}
function toCourt(g, dt) {
  route(g, dt, RM, TR, TL, BL, FOOT);
  until(g, "state.open.court", dt, 15);
  route(g, dt, [750, 960]);
  return py(g) < 1000;
}
function askAll(g, dt) {
  const stones = g.get("MAZE.statues.flatMap((s) => s.stones.map((t) => [t.x, t.y]))");
  for (const [x, y] of stones) { route(g, dt, [x, y]); wait(g, 0.5, dt); }
  return g.get("Object.keys(state.answers).length");
}
function deduce(g) {
  return g.get(`(() => {
    const before = {};
    for (const s of MAZE.statues) {
      const lies = !state.answers[s.id + "test"];
      for (const t of s.stones.filter((t) => t.ask !== "test")) {
        const first = state.answers[s.id + t.ask] !== lies;
        before[t.pair[first ? 0 : 1]] = (before[t.pair[first ? 0 : 1]] || 0) + 1;
      }
    }
    return MAZE.signs.slice().sort((a, b) => (before[b] || 0) - (before[a] || 0));
  })()`);
}
function work(g, dt, order) {
  for (const s of order) {
    const p = g.get(`MAZE.lock.find((l) => l.sign === "${s}")`);
    route(g, dt, [p.x, p.y]); wait(g, 0.6, dt);
    if (phase(g) !== "playing") return;
  }
}
const leave = (g, dt) => { route(g, dt, [750, 640], [750, 600], [750, 495]); return phase(g) === "won"; };
const setRoll = (g, liars, order) => g.get(`(state.liars = { A: ${!!(liars & 1)}, B: ${!!(liars & 2)}, C: ${!!(liars & 4)} }, state.order = ${JSON.stringify(order)})`);
const ORDERS = [];
(function perm(a, rest) { if (!rest.length) ORDERS.push(a); else rest.forEach((s, i) => perm([...a, s], rest.filter((_, j) => j !== i))); })([], ["circle", "triangle", "square", "cross"]);

for (const [dt, liars] of [[1 / 144, [0, 5]], [1 / 60, [1, 2, 3, 4, 6, 7]], [1 / 30, [2, 7]], [0.05, [1, 4]]]) {
  console.log(`--- full solve at ${Math.round(1 / dt)} fps ---`);
  const g = boot();
  const st = prepare(g, dt);
  check("the three echo lives work", Object.values(st).every(Boolean) && g.get("echo.sys.echoes.length") === 3, st);
  liars.forEach((l, i) => {
    g.get("respawn()"); setRoll(g, l, ORDERS[(l * 7 + i * 5 + 3) % 24]);
    const s = {};
    ringEast(g, dt);
    s.court = toCourt(g, dt);
    wait(g, 3, dt);
    s.peal = g.get("state.open.court") === true;
    s.asked = askAll(g, dt) === 9;
    const order = deduce(g);
    s.deduced = order.join() === g.get("state.order.join()");
    work(g, dt, order);
    s.solved = g.get("state.solved");
    s.won = leave(g, dt);
    check(`liars ${l}: peal, ask, lock, out`, Object.values(s).every(Boolean), s);
    if (i === 0) console.log(`  that life took ${life(g).toFixed(0)}s`);
  });
}

console.log("--- what must not work ---");
const dt = 1 / 60;
{
  const g = boot();
  route(g, dt, FOOT, BL, [300, 900]);
  check("the west is shut without the first latch", py(g) > 1000, py(g));
  route(g, dt, BL, FOOT, [750, 960]);
  check("the court is shut without the peal", py(g) > 1090, py(g));
}
{
  // ring the first bell at once, and the west cannot get in ahead of it
  const g = boot();
  south(g, dt, 0);
  west(g, dt, T.W);
  north(g, dt, T.N);
  g.get("respawn()"); ringEast(g, dt); wait(g, 6, dt);
  check("echoes made to ring in the order they were made never open the court", !g.get("state.open.court"));
}
for (const [name, key, v] of [["the south echo a little late", "S", 16], ["the north echo far too late", "N", 26]]) {
  const g = boot(), keep = T[key];
  T[key] = v; prepare(g, dt); T[key] = keep;
  g.get("respawn()"); ringEast(g, dt); wait(g, 20, dt);
  check(`${name} breaks the peal`, !g.get("state.open.court"));
}
{
  const g = boot();
  prepare(g, dt);
  g.get("respawn()"); ringEast(g, dt); toCourt(g, dt); askAll(g, dt);
  const right = deduce(g);
  work(g, dt, [right[1], right[0], right[2], right[3]]);
  check("a wrong order at the lock is a fall", phase(g) === "falling", phase(g));
  until(g, "state.phase === 'playing'", dt, 8);
  check("and all three echoes remain", g.get("echo.sys.echoes.length") === 3);
}
{
  const g = boot();
  prepare(g, dt);
  g.get("echo.sys.echoes[0].samples.length && echo.sys.echoes.splice(0, 1); respawn()");
  route(g, dt, FOOT, BL, [300, 900]);
  check("without the first life nothing further round opens for the living", py(g) > 1000, py(g));
}

console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
