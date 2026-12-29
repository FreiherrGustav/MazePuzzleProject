"use strict";
// Node vm harness (the project's own testing approach, see DESIGN.md):
// real engine-core.js + the new files, stubbed DOM/audio, manual frame driver.
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = process.argv[2];
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

function makeCtx() {
  const grad = { addColorStop() {} };
  return new Proxy({}, {
    get(t, k) {
      if (k === "createLinearGradient" || k === "createRadialGradient") return () => grad;
      if (k in t) return t[k];
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}
function fakeEl() {
  return {
    classList: { add() {}, remove() {} }, addEventListener() {}, removeEventListener() {},
    getContext: () => makeCtx(), getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    style: {}, appendChild() {}, setAttribute() {}, width: 900, height: 650,
  };
}

function boot() {
  const frames = [];
  const sfxLog = [];
  const sandbox = {
    console, Math, Date, JSON, Object, Array, Set, Map, Promise, setTimeout, clearTimeout, performance,
    document: {
      getElementById: () => fakeEl(), createElement: () => fakeEl(), addEventListener() {},
      body: { appendChild() {} }, head: { appendChild() {} }, readyState: "complete",
    },
    location: { search: "", pathname: "/level34/index.html", href: "" },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    Image: function () { this.complete = false; this.naturalWidth = 0; },
    Audio: function () { this.play = () => Promise.resolve(); this.cloneNode = () => this; this.addEventListener = () => {}; },
    AudioContext: function () {},
    requestAnimationFrame: (f) => { frames.push(f); },
    Music: { start() {}, noteDeath() {}, fadeOutAndStop() {}, reenter() {} },
  };
  sandbox.window = sandbox;
  sandbox.window.addEventListener = () => {};
  sandbox.window.parent = sandbox;
  vm.createContext(sandbox);
  const run = (code, name) => vm.runInContext(code, sandbox, { filename: name });

  run(read("shared/echo.js"), "echo.js");
  run(read("shared/engine-core.js"), "engine-core.js");

  let vec = { x: 0, y: 0 };
  run("Engine.initInput = () => ({ getMoveVec: () => __vec() }); Engine.initIdleVoice = () => {}; Engine.playFallScream = () => {}; Engine.wireWinButtons = () => {}; Engine.initInteract = () => ({ takeBackward: () => __take('q'), takeForward: () => __take('e'), setInteractUIVisible() {} });", "patch");
  sandbox.__vec = () => vec;
  const keys = { q: false, e: false };
  sandbox.__take = (k) => { const v = keys[k]; keys[k] = false; return v; };
  run(read("level34/maze-data.js"), "maze-data.js");
  run(read("level34/audio.js"), "audio.js");
  // SFX needs no AudioContext in the harness: replace with a logger.
  run("SFX_LOG = []; const __real = SFX; for (const k of Object.keys(__real)) { const f = __real[k]; __real[k] = (...a) => { SFX_LOG.push(k); }; }", "sfxpatch");
  run(read("level34/game.js"), "game.js");

  const api = {
    setVec(x, y) { vec = { x, y }; },
    press(k) { keys[k] = true; },
    step(dt) { run(`update(${dt}); render();`, "step"); },
    get(expr) { return run(expr, "get"); },
    sfx() { return run("SFX_LOG", "sfx"); },
    clearSfx() { run("SFX_LOG.length = 0", "sfx"); },
  };
  return api;
}

// Walk toward (tx,ty) at full input until within 3px, or timeout.
function walkTo(g, tx, ty, dt, maxSec) {
  let t = 0;
  const startRoom = g.get("state.roomId");
  while (t < (maxSec || 8)) {
    if (g.get("state.roomId") !== startRoom) { g.setVec(0, 0); return true; }
    const p = g.get("({x: state.player.x, y: state.player.y})");
    const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy);
    if (d < 3) { g.setVec(0, 0); return true; }
    const k = Math.min(1, d / (230 * dt)); // ease in, so big low-fps steps cannot orbit the target
    g.setVec((dx / d) * k, (dy / d) * k);
    g.step(dt);
    t += dt;
    if (g.get("state.phase") !== "playing") return false;
  }
  g.setVec(0, 0);
  return false;
}
function wait(g, sec, dt) {
  g.setVec(0, 0);
  for (let t = 0; t < sec; t += dt) { g.step(dt); if (g.get("state.phase") === "won") return; }
}

let failures = 0;
function check(name, cond, extra) {
  if (cond) console.log("  ok   " + name);
  else { failures++; console.log("  FAIL " + name + (extra !== undefined ? "  -> " + JSON.stringify(extra) : "")); }
}

const DT = 1 / 60;
const room = (g) => g.get("state.roomId");
const py = (g) => g.get("state.player.y");
const px = (g) => g.get("state.player.x");
const clock = (g) => g.get("echo.sys.lifeTime");
// Walk a route of [x,y] points; false if any leg can't be completed.
function route(g, dt, ...pts) { return pts.every(([x, y]) => walkTo(g, x, y, dt, 8)); }
function end(g, dt) { g.press("e"); g.step(dt); wait(g, 0.8, dt); }
// Stand still until a gate is open (or give up).
function until(g, gate, dt) {
  for (let t = 0; t < 15 && !g.get(`!!state.open.${gate}`); t += dt) wait(g, dt, dt);
  return g.get(`!!state.open.${gate}`);
}

const I = [200, 510], II = [700, 510], III = [700, 510], RELAY_II = [225, 340];
const atGate1 = [450, 445], atGate2 = [450, 285], atGate3 = [450, 175];

function solvePorter(g, dt) {
  // Life 1: perform I, then II, and end there.
  route(g, dt, I); wait(g, 1, dt); route(g, dt, II); end(g, dt);
  // Life 2: follow.
  route(g, dt, atGate1);
  const g1 = until(g, "g1", dt);
  route(g, dt, atGate2);
  const g2 = until(g, "g2", dt);
  route(g, dt, [450, 100]);
  return g1 && g2;
}

function solveRelay(g, dt) {
  // Life 1: the porter's performance, I then III.
  route(g, dt, I); wait(g, 1, dt); route(g, dt, III); end(g, dt);
  // Life 2: through gate I on the echo's back, end on the hidden plate.
  route(g, dt, atGate1); until(g, "g1", dt);
  route(g, dt, [450, 340], RELAY_II); end(g, dt);
  // Life 3: through all three.
  route(g, dt, atGate1); const a = until(g, "g1", dt);
  route(g, dt, atGate2); const b = until(g, "g2", dt);
  route(g, dt, atGate3); const c = until(g, "g3", dt);
  route(g, dt, [450, 75]);
  return a && b && c;
}

for (const dt of [1 / 144, DT, 1 / 30, 0.05]) {
  console.log(`--- full solve at ${Math.round(1 / dt)} fps ---`);
  const g = boot();
  check("porter: all gates opened for the player", solvePorter(g, dt));
  check("porter leads into the relay", room(g) === "relay", room(g));
  check("relay starts with no echoes", g.get("echo.sys.echoes.length") === 0);
  check("relay: all gates opened for the player", solveRelay(g, dt));
  check("won", g.get("state.phase") === "won", g.get("state.phase"));
}

console.log("--- gates hold ---");
{
  const g = boot();
  walkTo(g, 450, 445, DT, 4); walkTo(g, 450, 100, DT, 3);
  check("closed gate I blocks the player", py(g) > 415 && room(g) === "porter", py(g));
  route(g, DT, I);
  check("gate I open while the player stands on I", g.get("!!state.open.g1"));
  route(g, DT, atGate1); walkTo(g, 450, 100, DT, 3);
  check("and shuts before the player can reach it", py(g) > 415, py(g));
}

console.log("--- porter: parking an echo on one plate is not enough ---");
for (const [name, spot] of [["I", I], ["II", II]]) {
  const g = boot();
  route(g, DT, spot); end(g, DT);
  route(g, DT, atGate1); wait(g, 5, DT); walkTo(g, 450, 100, DT, 5);
  check(`echo left on ${name}: still in the porter`, room(g) === "porter" && py(g) > 250, py(g));
}

console.log("--- relay: one echo, or two parked echoes, are not enough ---");
{
  const g = boot();
  g.get("loadRoom('relay')");
  route(g, DT, I); wait(g, 1, DT); route(g, DT, III); end(g, DT);
  route(g, DT, atGate1); until(g, "g1", DT); route(g, DT, atGate2); wait(g, 6, DT); walkTo(g, 450, 75, DT, 3);
  check("porter alone stops at gate II", py(g) > 265, py(g));
}
{
  const g = boot();
  g.get("loadRoom('relay')");
  route(g, DT, I); end(g, DT);
  route(g, DT, atGate1, [450, 340], RELAY_II); end(g, DT);
  route(g, DT, atGate1, atGate2, atGate3); wait(g, 6, DT); walkTo(g, 450, 75, DT, 3);
  check("echoes parked on I and II stop at gate III", py(g) > 155 && g.get("state.phase") !== "won", py(g));
}

console.log("--- ending and forgetting ---");
{
  const g = boot();
  g.press("e"); g.step(DT);
  check("E in the first half second is ignored", g.get("echo.sys.echoes.length") === 0 && g.get("state.phase") === "playing");
  route(g, DT, I); end(g, DT);
  check("E leaves an echo and returns to the start", g.get("echo.sys.echoes.length") === 1 && Math.abs(py(g) - 550) < 1);
  g.press("q"); g.step(DT);
  check("Q forgets the echoes", g.get("echo.sys.echoes.length") === 0);
}

console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
