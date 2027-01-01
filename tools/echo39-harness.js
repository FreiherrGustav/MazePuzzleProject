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
const LISTEN_A = [260, 345], LISTEN_B = [640, 345];
const A_LEFT = [205, 440], A_ALT = [325, 440], B_LEFT = [575, 440], B_ALT = [695, 440], MID = [450, 400];
const DOORS = [240, 380, 520, 660];
const linked = (g, id) => g.get(`!!(state.answers.${id} && state.answers.${id}.linked)`);
const ask = (g, dt, spot) => { route(g, dt, spot); wait(g, 0.6, dt); };

// One echo: attend B for a while, then attend A, and stay.
function makeEcho(g, dt, linger = 5) {
  route(g, dt, MID, LISTEN_B);
  wait(g, linger, dt);
  route(g, dt, MID, LISTEN_A);
  g.press("e"); wait(g, 0.03, dt);
  until(g, "state.phase === 'playing'", dt, 6);
}
// Ask both, then read: both answers are lies.
function askBoth(g, dt) {
  ask(g, dt, A_LEFT);
  until(g, "state.answers.A && state.answers.A.linked", dt, 10);
  route(g, dt, MID);
  until(g, "echo.states()[0].settled", dt, 20);
  ask(g, dt, B_ALT);
  until(g, "state.unlocked", dt, 10);
}
// The one door that fits when both borrowed answers are read as lies.
function deduce(g) {
  const fits = g.get("MAZE.doors.map((d, i) => i).filter((i) => Object.values(state.answers).every((a) => MAZE.pairs[a.pair].includes(i) === !a.yes))");
  return fits.length === 1 ? fits[0] : -1;
}
function go(g, dt, door) { return route(g, dt, [450, 300], [DOORS[door], 215], [DOORS[door], 90]); }

for (const dt of [1 / 144, 1 / 60, 1 / 30, 0.05]) {
  console.log(`--- 40 lives at ${Math.round(1 / dt)} fps ---`);
  const g = boot();
  makeEcho(g, dt);
  let unlocked = 0, right = 0;
  const rolls = new Set();
  for (let i = 0; i < 40; i++) {
    g.get("respawn()");
    askBoth(g, dt);
    unlocked += g.get("state.unlocked") ? 1 : 0;
    right += deduce(g) === g.get("state.correct") ? 1 : 0;
    rolls.add(g.get("state.liar + state.correct"));
  }
  check("the doors open every time", unlocked === 40, unlocked);
  check("reading both answers as lies always finds the door", right === 40, right);
  check("the roll really varies", rolls.size >= 6, rolls.size);
  g.get("respawn()"); askBoth(g, dt); go(g, dt, deduce(g));
  check("walking through that door wins", phase(g) === "won", phase(g));
}

console.log("--- the plain way: leave an echo standing before each statue ---");
const dt = 1 / 60;
for (const step of [1 / 144, 1 / 30]) {
  const g = boot();
  for (const spot of [LISTEN_B, LISTEN_A]) {
    route(g, step, MID, spot); wait(g, 0.6, step); g.press("e"); wait(g, 0.05, step);
    until(g, "state.phase === 'playing'", step, 6);
  }
  ask(g, step, A_LEFT); until(g, "state.answers.A && state.answers.A.linked", step, 10);
  ask(g, step, B_ALT); until(g, "state.unlocked", step, 10);
  check(`two standing echoes open the doors at ${Math.round(1 / step)} fps`, g.get("state.unlocked"));
  go(g, step, deduce(g));
  check("and the right door wins", phase(g) === "won", phase(g));
}

console.log("--- what must not work ---");
{
  const g = boot();
  for (const spot of [A_LEFT, A_ALT, MID, B_LEFT, B_ALT, LISTEN_B, MID, LISTEN_A, MID, A_LEFT, B_ALT]) ask(g, dt, spot);
  check("alone, no answer is ever borrowed", !linked(g, "A") && !linked(g, "B"));
  check("alone, the doors stay shut", !g.get("state.unlocked"));
  route(g, dt, [380, 300], [380, 90]);
  check("a barred doorway cannot be walked", g.get("state.player.y") > 190, g.get("state.player.y"));
}
{
  // an echo that only ever attends one statue
  const g = boot();
  route(g, dt, MID, LISTEN_B); g.press("e"); wait(g, 0.03, dt); until(g, "state.phase === 'playing'", dt, 6);
  wait(g, 2, dt);
  for (const spot of [A_LEFT, A_ALT, MID, B_LEFT, B_ALT, LISTEN_A, MID, B_ALT]) ask(g, dt, spot);
  check("one echo that never moves cannot open the doors", !g.get("state.unlocked"));
}
{
  const g = boot();
  makeEcho(g, dt);
  ask(g, dt, A_LEFT); until(g, "state.answers.A && state.answers.A.linked", dt, 10);
  route(g, dt, MID); until(g, "echo.states()[0].settled", dt, 20); ask(g, dt, B_LEFT);
  check("asking both the same thing leaves the doors shut", linked(g, "B") && !g.get("state.unlocked"));
  ask(g, dt, B_ALT);
  check("...and asking again puts it right", g.get("state.unlocked"));
  const wrong = (g.get("state.correct") + 1) % 4;
  go(g, dt, wrong);
  check("the wrong door drops you", phase(g) === "falling", phase(g));
  until(g, "state.phase === 'playing'", dt, 6);
  check("a fall keeps the echo", g.get("echo.sys.echoes.length") === 1);
  check("and clears every answer", !g.get("state.answers.A") && !g.get("state.unlocked"));
}
{
  // spoken for itself, a statue's word depends on which one lies
  const g = boot();
  const seen = new Set();
  for (let i = 0; i < 40; i++) {
    g.get("respawn()");
    ask(g, dt, A_LEFT);
    const truth = [0, 1].includes(g.get("state.correct"));
    seen.add(`${g.get("state.liar")}:${g.get("state.answers.A.yes") === truth}`);
  }
  check("asked alone, the liar lies and the other does not", [...seen].sort().join() === "A:false,B:true", [...seen]);
}

console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
