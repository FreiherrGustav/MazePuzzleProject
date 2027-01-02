"use strict";
// Level 35 in a Node vm: real engine, echo, tiger art and level code with a
// stubbed DOM. Spoils the puzzle.  node tools/echo35-harness.js .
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
    location: { search: "", pathname: "/level35/index.html", href: "" },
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
  run("Engine.initInput = () => ({ getMoveVec: () => __vec() }); Engine.initIdleVoice = () => {}; Engine.wireWinButtons = () => {}; Engine.initInteract = () => ({ takeBackward: () => false, takeForward: () => false, setInteractUIVisible() {} });");
  run(read("shared/tiger-trap.js"));
  run(read("level35/maze-data.js"));
  run(read("level35/audio.js"));
  run(read("level35/game.js"));
  return {
    setVec(x, y) { vec = { x, y }; },
    step(dt) { run(`update(${dt}); render();`); },
    get: (e) => run(e),
  };
}

function walkTo(g, x, y, dt) {
  const room = g.get("state.roomId");
  for (let t = 0; t < 10; t += dt) {
    if (g.get("state.roomId") !== room) return true;
    if (g.get("state.phase") !== "playing") return false;
    const dx = x - g.get("state.player.x"), dy = y - g.get("state.player.y"), d = Math.hypot(dx, dy);
    if (d < 6) { g.setVec(0, 0); return true; }
    const k = Math.min(1, d / (230 * dt));
    g.setVec((dx / d) * k, (dy / d) * k);
    g.step(dt);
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

for (const dt of [1 / 144, 1 / 60, 1 / 30, 0.05]) {
  console.log(`--- full solve at ${Math.round(1 / dt)} fps ---`);
  const g = boot();
  check("meal: first life is eaten away from the door", feed(g, 450, 440, dt));
  check("meal: the echo draws the tiger", until(g, "state.tiger.mode === 'eating'", dt));
  check("meal: walks out past it", walkTo(g, 450, 300, dt) && walkTo(g, 450, 100, dt) && room(g) === "belly", room(g));
  check("belly: first life is eaten on the plate", feed(g, 232, 312, dt));
  check("belly: wait at the gate until it lifts", walkTo(g, 805, 535, dt) && walkTo(g, 805, 385, dt) && until(g, "state.gateOpen", dt));
  walkTo(g, 805, 100, dt);
  check("won", g.get("state.phase") === "won", g.get("state.phase"));
}

console.log("--- what must not work ---");
{
  const g = boot();
  walkTo(g, 450, 100, 1 / 60);
  check("meal: alone, you do not get past the tiger", room(g) === "meal" && g.get("state.player.y") > 200);
}
{
  const g = boot();
  feed(g, 450, 330, 1 / 60);
  until(g, "state.tiger.mode === 'napping'", 1 / 60);
  walkTo(g, 450, 100, 1 / 60);
  check("meal: feeding it at the door leaves the door blocked", room(g) === "meal", room(g));
}
{
  const g = boot();
  g.get("loadRoom('belly')");
  feed(g, 600, 430, 1 / 60);
  walkTo(g, 805, 535, 1 / 60); walkTo(g, 805, 385, 1 / 60);
  check("belly: feeding it off the plate never lifts the gate", !until(g, "state.gateOpen", 1 / 60));
}

// Lone runs along random routes: none may finish a room.
console.log("--- 3000 random lone runs per room ---");
let seed = 1;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
for (const id of ["meal", "belly"]) {
  const g = boot();
  let escaped = 0;
  for (let n = 0; n < 3000; n++) {
    g.get(`loadRoom('${id}')`);
    for (let leg = 0; leg < 40 && g.get("state.phase") === "playing" && room(g) === id; leg++) {
      const a = rnd() * Math.PI * 2, still = rnd() < 0.15;
      g.setVec(still ? 0 : Math.cos(a), still ? 0 : Math.sin(a));
      // Sometimes head straight for the way out, to probe the obvious dashes.
      if (rnd() < 0.3) {
        const t = id === "meal" ? [450, 100] : [805, g.get("state.player.x") < 780 ? 535 : 100];
        const dx = t[0] - g.get("state.player.x"), dy = t[1] - g.get("state.player.y"), d = Math.hypot(dx, dy) || 1;
        g.setVec(dx / d, dy / d);
      }
      const frames = 2 + Math.floor(rnd() * 30);
      for (let f = 0; f < frames && g.get("state.phase") === "playing" && room(g) === id; f++) g.step(1 / 60);
    }
    if (room(g) !== id || g.get("state.phase") === "won") escaped++;
  }
  check(`${id}: no lone run got out`, escaped === 0, escaped);
}

console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
