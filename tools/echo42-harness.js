"use strict";
// Level 42 in a Node vm: real engine, echo, tiger art and level code with a
// stubbed DOM. Spoils the puzzle.  node tools/echo42-harness.js .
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
    location: { search: "", pathname: "/level42/index.html", href: "" },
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
  run(read("shared/tiger-trap.js"));
  run(read("level42/maze-data.js"));
  run(read("level42/audio.js"));
  run(read("level42/game.js"));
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
const LISTEN = { B: [450, 383], C: [640, 345] };
const A_DOOR = [200, 440], A_TEST = [290, 440], B_DOOR = [375, 440], B_TEST = [525, 440];
const MID = [450, 470], DOORS = [240, 380, 520, 660], TEST_PLATE = [670, 430];

function leaveEcho(g, dt, spot) {
  route(g, dt, MID, spot); wait(g, 0.6, dt); g.press("e"); wait(g, 0.05, dt);
  until(g, "state.phase === 'playing'", dt, 6);
}
function askAll(g, dt) {
  for (const spot of [A_TEST, A_DOOR, B_DOOR, B_TEST]) { route(g, dt, MID); ask(g, dt, spot); }
  until(g, "state.unlocked", dt, 10);
}
// Nobody stands on the test plate, so a "yes" there means the answer is bent.
const TRUSTING = `[["A","left"],["B","alternate"]].map(([id, q]) => state.answers[id + q] !== state.answers[id + "test"])`;
const HABIT = `[!state.answers.Aleft, !state.answers.Balternate]`;
const door = (g, how) => { const [l, a] = g.get(how); return l ? (a ? 0 : 1) : (a ? 2 : 3); };
const go = (g, dt, n) => route(g, dt, [450, 225], [DOORS[n], 215], [DOORS[n], 90]);
const setRoll = (g, n) => g.get(`(respawn(), state.liars = { A: ${!!(n & 1)}, B: ${!!(n & 2)}, C: ${!!(n & 4)} }, state.correct = ${n >> 3})`);

for (const dt of [1 / 144, 1 / 60, 1 / 30, 0.05]) {
  console.log(`--- all 32 rolls at ${Math.round(1 / dt)} fps ---`);
  const g = boot();
  leaveEcho(g, dt, LISTEN.B); leaveEcho(g, dt, LISTEN.C);
  let open = 0, right = 0, habit = 0;
  for (let n = 0; n < 32; n++) {
    setRoll(g, n);
    askAll(g, dt);
    open += g.get("state.unlocked") ? 1 : 0;
    right += door(g, TRUSTING) === g.get("state.correct") ? 1 : 0;
    habit += door(g, HABIT) === g.get("state.correct") ? 1 : 0;
  }
  check("the doors open every time", open === 32, open);
  check("testing each witness finds the door every time", right === 32, right);
  check("the old habit wins exactly one time in four", habit === 8, habit);
  setRoll(g, 5); askAll(g, dt); go(g, dt, door(g, TRUSTING));
  check("the right door wins", phase(g) === "won", phase(g));
}

console.log("--- what must not work ---");
const dt = 1 / 60;
{
  const g = boot();
  for (const spot of [A_TEST, A_DOOR, B_DOOR, B_TEST]) ask(g, dt, spot);
  check("alone, no statue ever speaks", g.get("Object.keys(state.answers).length") === 0);
  route(g, dt, [380, 225], [380, 90]);
  check("a barred doorway cannot be walked", g.get("state.player.y") > 190);
}
{
  const g = boot();
  leaveEcho(g, dt, LISTEN.B); leaveEcho(g, dt, LISTEN.C);
  ask(g, dt, A_TEST); ask(g, dt, B_TEST);
  check("tests alone do not open the doors", !g.get("state.unlocked"));
  askAll(g, dt);
  go(g, dt, (g.get("state.correct") + 1) % 4);
  check("the wrong door drops you", phase(g) === "falling", phase(g));
  until(g, "state.phase === 'playing'", dt, 6);
  check("a fall keeps both echoes", g.get("echo.sys.echoes.length") === 2);
  check("and clears every answer", g.get("Object.keys(state.answers).length") === 0 && !g.get("state.unlocked"));
}
{
  // the test answers what is really there
  const g = boot();
  leaveEcho(g, dt, TEST_PLATE); leaveEcho(g, dt, LISTEN.B);
  g.get("state.liars = { A: false, B: false, C: false }");
  ask(g, dt, A_TEST);
  check("with someone on the test plate, an honest pair says yes", g.get("state.answers.Atest") === true);
}

console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
