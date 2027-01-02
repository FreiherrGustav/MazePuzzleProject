"use strict";
// Level 39 in a Node vm: real engine, echo, tiger art and level code with a
// stubbed DOM. Spoils the puzzle.  node tools/echo39-harness.js .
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
    location: { search: "", pathname: "/level39/index.html", href: "" },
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
  run(read("shared/sprites.js"));
  let vec = { x: 0, y: 0 };
  sandbox.__vec = () => vec;
  const keys = {};
  sandbox.__take = (k) => { const v = !!keys[k]; keys[k] = false; return v; };
  run("Engine.initInput = () => ({ getMoveVec: () => __vec() }); Engine.initIdleVoice = () => {}; Engine.wireWinButtons = () => {}; Engine.initInteract = () => ({ takeBackward: () => __take('q'), takeForward: () => __take('e'), setInteractUIVisible() {} });");
  run(read("shared/tiger-trap.js"));
  run(read("level39/maze-data.js"));
  run(read("level39/audio.js"));
  run(read("level39/game.js"));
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
// Walk somewhere on the tiger's ground and wait to be eaten there.
function feed(g, x, y, dt) {
  walkTo(g, x, y, dt);
  const eaten = until(g, "state.phase === 'eaten'", dt);
  until(g, "state.phase === 'playing'", dt);
  return eaten;
}

let failures = 0;
function check(name, ok, extra) {
  if (ok) console.log("  ok   " + name);
  else { failures++; console.log("  FAIL " + name + (extra !== undefined ? "  -> " + JSON.stringify(extra) : "")); }
}
const room = (g) => g.get("state.roomId");

const route = (g, dt, ...pts) => pts.every(([x, y]) => walkTo(g, x, y, dt));
const phase = (g) => g.get("state.phase");
const ask = (g, dt, spot) => { route(g, dt, spot); wait(g, 0.6, dt); };
const LISTEN_B = [450, 1283], LISTEN_C = [640, 1245];
const A_LEFT = [200, 1340], A_TEST = [290, 1340], B_ALT = [375, 1340], B_TEST = [525, 1340], MID = [450, 1370];
const DOORS = [240, 380, 520, 660];
const py = (g) => g.get("state.player.y");

function makeEchoes(g, dt) {
  for (const spot of [LISTEN_B, LISTEN_C]) {
    route(g, dt, MID, spot); wait(g, 0.6, dt); g.press("e"); wait(g, 0.05, dt);
    until(g, "state.phase === 'playing'", dt, 6);
  }
}
function askBoth(g, dt) {
  for (const spot of [A_TEST, A_LEFT, B_ALT, B_TEST]) { route(g, dt, MID); ask(g, dt, spot); }
  until(g, "state.unlocked", dt, 10);
}
function deduce(g) {
  const [l, a] = g.get(`[["A","left"],["B","alternate"]].map(([id, q]) => state.answers[id + q] !== state.answers[id + "test"])`);
  return l ? (a ? 0 : 1) : (a ? 2 : 3);
}
// through door n to its carving, then on into the hall
function takePath(g, dt, n) {
  const x = DOORS[n];
  route(g, dt, [450, 1115], [x, 1115], [x, 900], [x, 750]);
  const read = g.get(`state.clues[${n}].slice()`);
  route(g, dt, [x, 600], [x, 500]);
  return read;
}
function work(g, dt, order) {
  for (const sign of order) {
    const p = g.get(`MAZE.lock.find((l) => l.sign === "${sign}")`);
    route(g, dt, [450, 375], [p.x, p.y]); wait(g, 0.6, dt);
    if (phase(g) !== "playing") break;
  }
}

for (const dt of [1 / 144, 1 / 60, 1 / 30, 0.05]) {
  console.log(`--- 12 lives at ${Math.round(1 / dt)} fps ---`);
  const g = boot();
  makeEchoes(g, dt);
  let open = 0;
  for (let i = 0; i < 12; i++) {
    g.get("respawn()");
    askBoth(g, dt);
    work(g, dt, takePath(g, dt, deduce(g)));
    open += g.get("state.solved") ? 1 : 0;
  }
  check("the true carving opens the lock every time", open === 12, open);
  route(g, dt, [450, 375], [450, 270], [450, 160]);
  check("and the way out wins", phase(g) === "won", phase(g));
}

console.log("--- what must not work ---");
const dt = 1 / 60;
{
  const g = boot();
  makeEchoes(g, dt);
  askBoth(g, dt);
  const right = deduce(g), wrong = (right + 1) % 4;
  check("the four carvings all differ", g.get("new Set(state.clues.map((c) => c.join())).size") === 4);
  const read = takePath(g, dt, wrong);
  check("a wrong door is not deadly", phase(g) === "playing");
  // try to go back down somebody else's path
  route(g, dt, [DOORS[right], 500], [DOORS[right], 750]);
  check("no other path can be entered from the hall", py(g) < 520, py(g));
  work(g, dt, read);
  check("a false carving fails at the lock", phase(g) === "falling", phase(g));
  until(g, "state.phase === 'playing'", dt, 6);
  check("which keeps both echoes and clears the life", g.get("echo.sys.echoes.length") === 2 && g.get("state.chosen") === null && g.get("state.entered.length") === 0);
}
{
  const g = boot();
  route(g, dt, [380, 1150], [380, 900]);
  check("the doors are shut until the statues have spoken", py(g) > 1090, py(g));
}

console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
