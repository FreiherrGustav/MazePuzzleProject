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
  run(read("shared/sprites.js"));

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
function end(g, dt) { g.press("e"); g.step(dt); wait(g, 1.6, dt); }
// Stand still until a gate is open (or give up).
function until(g, gate, dt) {
  for (let t = 0; t < 15 && !g.get(`!!state.open.${gate}`); t += dt) wait(g, dt, dt);
  return g.get(`!!state.open.${gate}`);
}

const I = [190, 510], II = [700, 510], PI = [200, 510], RII = [225, 340], III = [710, 510], A = [320, 555];
const atGate1 = [450, 445], atGate2 = [450, 285], atGate3 = [450, 175];
const atAnvilGate = [635, 395], anvilSpot = [648, 265];

function solvePorter(g, dt) {
  route(g, dt, PI); wait(g, 1, dt); route(g, dt, II); end(g, dt);
  route(g, dt, atGate1);
  const g1 = until(g, "g1", dt);
  route(g, dt, atGate2);
  const g2 = until(g, "g2", dt);
  route(g, dt, [450, 100]);
  return g1 && g2;
}

// From plate A: race the slow gate into the anvil room and end the life.
function toAnvil(g, dt) {
  route(g, dt, A);
  const ok = route(g, dt, atAnvilGate, anvilSpot);
  end(g, dt);
  return ok;
}

// The solver's three lives, replayed in the real level.
function solveRelay(g, dt) {
  // Life 1: hold I a while, then die.
  route(g, dt, I); wait(g, 5, dt);
  const a = toAnvil(g, dt);
  // Life 2: through gate I, stand on II, come back, visit III, die.
  route(g, dt, atGate1);
  const b = until(g, "g1", dt) && route(g, dt, [450, 340], RII);
  wait(g, 1.5, dt);
  route(g, dt, [450, 385]);
  const c = route(g, dt, atGate1, III);
  wait(g, 1, dt);
  const d = toAnvil(g, dt);
  // Life 3: through all three.
  route(g, dt, atGate1); const e = until(g, "g1", dt);
  route(g, dt, atGate2); const f = until(g, "g2", dt);
  route(g, dt, atGate3); const h = until(g, "g3", dt);
  route(g, dt, [450, 75]);
  return [a, b, c, d, e, f, h];
}

for (const dt of [1 / 144, DT, 1 / 30, 0.05]) {
  console.log(`--- full solve at ${Math.round(1 / dt)} fps ---`);
  const g = boot();
  check("porter: solved", solvePorter(g, dt));
  check("porter leads into the relay, no echoes", room(g) === "relay" && g.get("echo.sys.echoes.length") === 0, room(g));
  const steps = solveRelay(g, dt);
  check("relay: every step of the solution works", steps.every(Boolean), steps);
  check("won with two echoes", g.get("state.phase") === "won" && g.get("echo.sys.echoes.length") === 2, g.get("state.phase"));
}

console.log("--- gates ---");
{
  const g = boot();
  route(g, DT, PI); route(g, DT, atGate1); walkTo(g, 450, 100, DT, 3);
  check("a plate gate shuts before the player can reach it", py(g) > 415, py(g));
  g.get("loadRoom('relay')");
  route(g, DT, A); wait(g, 0.2, DT); route(g, DT, I);
  wait(g, 3, DT);
  check("the slow gate has landed after its hold", !g.get("!!state.open.gA"));
}

console.log("--- the anvil ---");
{
  const g = boot();
  g.get("loadRoom('relay')");
  route(g, DT, I); g.press("e"); g.step(DT);
  check("E does nothing outside the anvil room", g.get("state.phase") === "playing" && g.get("echo.sys.echoes.length") === 0);
  toAnvil(g, DT);
  check("E inside it leaves an echo", g.get("echo.sys.echoes.length") === 1);
  g.press("q"); g.step(DT);
  check("Q forgets the echoes", g.get("echo.sys.echoes.length") === 0);
}

console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
