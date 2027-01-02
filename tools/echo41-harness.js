"use strict";
// Level 41 in a Node vm: real engine, echo and level code with a stubbed DOM.
// Spoils the puzzle.  node tools/echo41-harness.js .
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
    location: { search: "", pathname: "/level41/index.html", href: "" },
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
  run(read("shared/squish.js"));
  sandbox.Tiger = { preload() {}, draw() {}, drawEaten() {} };
  sandbox.Minotaur = { spawn: (w, o) => ({ x: w[0].x, y: w[0].y, r: o.r, walkPhase: 0, facing: 0 }), preload() {}, draw() {}, resolveSolid() {}, playHello() {}, playGoodbye() {} };
  run(read("level41/maze-data.js"));
  run(read("level41/audio.js"));
  run(read("level41/game.js"));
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
function anvil(g, dt) { wait(g, 0.3, dt); g.press("e"); wait(g, 0.05, dt); const ok = phase(g) === "crushed"; until(g, "state.phase === 'playing'", dt, 8); return ok; }

const HOME = [600, 1200], START = [600, 785], HUB = [600, 620], WB = [215, 620], EB = [985, 620], SB = [820, 785];
const G1 = [600, 440], GAL = [865, 355], G2 = [865, 225], UP = [450, 225], G3 = [450, 90], EXIT = [450, 70];

const plate = (g, n) => g.get(`MAZE.plates[${n - 1}]`);
const mouthOf = (p) => [p.mouth + (p.end > p.mouth ? -20 : 20), p.passage.y + 35];
// two lives under anvils: the right plate, then the end of its passage
function openWay(g, dt) {
  const p = plate(g, g.get("state.correct"));
  route(g, dt, [p.x, p.y]);
  const a = anvil(g, dt);
  until(g, `state.passage[${p.n}]`, dt, 20);
  route(g, dt, HOME, mouthOf(p), [p.end, p.passage.y + 35]);
  return a && anvil(g, dt);
}
// from waking, up into the hall
function ascend(g, dt) {
  until(g, "state.wayUp", dt, 25);
  return route(g, dt, HOME, [600, 1030], [600, 785]);
}

// one life: ring the east bell at t1, then the south bell at t2, and stay
function ringer(g, dt, t1, t2) {
  ascend(g, dt);
  route(g, dt, HUB, [900, 620]);
  const a = at(g, t1 + 3, dt);
  route(g, dt, EB, [735, 620], [700, 560], [600, 560], START);
  const b = at(g, t2 + 3, dt);
  route(g, dt, SB);
  return a && b && anvil(g, dt);
}
function run(g, dt) {
  const s = {};
  ascend(g, dt);
  route(g, dt, HUB, WB);
  route(g, dt, [470, 560], [600, 560], [600, 530]);
  s.g1 = until(g, "state.open.I", dt, 20);
  s.through1 = route(g, dt, G1, [600, 355], GAL, [865, 300]) && py(g) < 320;
  s.g2 = until(g, "state.open.II", dt, 30);
  s.through2 = route(g, dt, G2, UP, [450, 165]) && py(g) < 200;
  s.g3 = until(g, "state.open.III", dt, 30);
  route(g, dt, G3, EXIT);
  s.won = phase(g) === "won";
  return s;
}
const mx = (g) => g.get("mino.x");

for (const dt of [1 / 144, 1 / 60, 1 / 30, 0.05]) {
  console.log(`--- full solve at ${Math.round(1 / dt)} fps ---`);
  const g = boot();
  check("two anvils open the way", openWay(g, dt) && g.get("echo.sys.echoes.length") === 2);
  check("the ringing life works", ringer(g, dt, 11, 22));
  const s = run(g, dt);
  check("west, then the echo's east and south: out", Object.values(s).every(Boolean), s);
  console.log(`  that life took ${life(g).toFixed(0)}s`);
}

console.log("--- timing window ---");
{
  const ok = [];
  for (let t1 = 2; t1 <= 30; t1 += 2) { const g = boot(); openWay(g, 1 / 60); ringer(g, 1 / 60, t1, t1 + 11); if (run(g, 1 / 60).won) ok.push(t1); }
  console.log("  first ring times that work: " + ok.join(" "));
  check("there is room to be imprecise", ok.length >= 4, ok);
  check("ringing at once does not work", !ok.includes(2) && !ok.includes(4), ok);
}

console.log("--- the first room ---");
{
  const dt = 1 / 60;
  const g = boot();
  const seen = new Set();
  for (let i = 0; i < 60; i++) { g.get("startAfresh()"); seen.add(g.get("state.correct")); if (g.get("state.lit.length") !== g.get("state.correct")) seen.add("bad"); }
  check("the sconces count out the safe plate, all four of them", seen.size === 4 && !seen.has("bad"), [...seen]);
  route(g, dt, [600, 1030], [600, 900]);
  check("the way up is shut at first", py(g) > 1000, py(g));
  const before = g.get("JSON.stringify([state.correct, state.trapOf, state.lit])");
  route(g, dt, HOME);
  anvil(g, dt);
  check("an anvil changes nothing else", g.get("JSON.stringify([state.correct, state.trapOf, state.lit])") === before && g.get("echo.sys.echoes.length") === 1);
  for (const trap of ["tiger", "portal", "alarm"]) {
    g.get("startAfresh()");
    const n = g.get(`+Object.keys(state.trapOf).find((k) => state.trapOf[k] === "${trap}")`);
    const p = plate(g, n);
    route(g, dt, [p.x, p.y]);
    wait(g, 1, dt);
    check(`${trap}: standing on a plate opens nothing`, !g.get(`state.passage[${n}]`));
    anvil(g, dt);
    until(g, `state.passage[${n}]`, dt, 20);
    route(g, dt, HOME, mouthOf(p), [p.end, p.passage.y + 35]);
    if (trap === "alarm") {
      const from = px(g);
      check("alarm: the player keeps running", phase(g) === "playing" && g.get("state.alarm") !== null, phase(g));
      g.press("e");
      route(g, dt, mouthOf(p), HOME);
      check("alarm: back to the room, and no anvil to hide behind", Math.abs(px(g) - from) > 100 && g.get("echo.sys.echoes.length") === 1, [from, px(g)]);
      until(g, "state.phase === 'squishing'", dt, 6);
    }
    check(`${trap}: its passage kills`, phase(g) !== "playing", phase(g));
    until(g, "state.phase === 'playing'", dt, 10);
    check(`${trap}: and everything starts afresh`, g.get("echo.sys.echoes.length") === 0 && Math.abs(py(g) - 1200) < 1 && !g.get(`state.passage[${n}]`));
  }
  g.get("startAfresh()");
  const p = plate(g, g.get("state.correct"));
  route(g, dt, [p.x, p.y]); anvil(g, dt); until(g, `state.passage[${p.n}]`, dt, 20);
  route(g, dt, HOME, mouthOf(p), [p.end, p.passage.y + 35]);
  wait(g, 1, dt);
  check("the safe passage is safe, and its end plate needs an anvil", phase(g) === "playing" && !g.get("state.wayUp"));
}

console.log("--- what must not work ---");
const dt = 1 / 60;
{
  const g = boot();
  openWay(g, dt); ascend(g, dt);
  route(g, dt, HUB, [600, 300]);
  check("he cannot be walked past in the first passage", py(g) > 560, py(g));
}
{
  // slide along each wall of the passage
  for (const x of [578, 622]) {
    const g = boot();
  openWay(g, dt); ascend(g, dt);
    route(g, dt, HUB, [x, 575], [x, 500]);
    check(`nor squeezed past at x=${x}`, py(g) > 540, py(g));
  }
}
{
  const g = boot();
  openWay(g, dt); ascend(g, dt);
  route(g, dt, HUB, WB);
  wait(g, 6, dt);
  route(g, dt, HUB);
  check("linger at a bell and he pens you in", px(g) < mx(g), [px(g), mx(g)]);
  route(g, dt, [200, 620]);
  check("but E still works there", anvil(g, dt));
}
{
  // every bell rung by the living alone, and dashes for each gate
  const g = boot();
  openWay(g, dt); ascend(g, dt);
  route(g, dt, HUB, WB, [470, 560], [600, 560]);
  until(g, "state.open.I", dt, 20);
  route(g, dt, [600, 355], GAL, [865, 300]);
  wait(g, 20, dt);
  check("without an echo gate II stays shut", !g.get("state.open.II"));
}
{
  const g = boot();
  openWay(g, dt);
  ringer(g, dt, 11, 11.1);
  const s = run(g, dt);
  check("ringing the second bell too soon fails", !s.won, s);
}

console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
