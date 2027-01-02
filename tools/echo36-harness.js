"use strict";
// Level 36 in a Node vm: real engine, echo, tiger art and level code with a
// stubbed DOM. Spoils the puzzle.  node tools/echo36-harness.js .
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
    location: { search: "", pathname: "/level36/index.html", href: "" },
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
  run(read("level36/maze-data.js"));
  run(read("level36/audio.js"));
  run(read("level36/game.js"));
  return {
    setVec(x, y) { vec = { x, y }; },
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

const route = (g, dt, ...pts) => pts.every(([x, y]) => walkTo(g, x, y, dt));
const py = (g) => g.get("state.player.y");
const phase = (g) => g.get("state.phase");
const START = [500, 550], ENTRY = [500, 468], NICHE_MOUTH = [185, 218], PI = [84, 218], PII = [190, 550];
const GATE1 = [795, 445], GATE2 = [795, 285], EXIT = [795, 90];
// Stand on the tiger's ground until eaten, then wait for the next life.
function die(g, dt) {
  const eaten = until(g, "state.phase === 'eaten'", dt, 20);
  until(g, "state.phase === 'playing'", dt);
  return eaten;
}
const bait = (g, dt, x, y) => { walkTo(g, x, y, dt); return die(g, dt); };
const meal = (g, dt) => until(g, "state.tiger.mode === 'eating'", dt);
// The errand: behind the bait's meal, hold I, come back, hold II, then die.
function errand(g, dt, holdI) {
  meal(g, dt);
  const a = route(g, dt, ENTRY, NICHE_MOUTH, PI);
  wait(g, holdI, dt);
  const b = route(g, dt, NICHE_MOUTH, ENTRY, START, PII);
  wait(g, 3, dt);
  const c = route(g, dt, START, [500, 430]) && die(g, dt);
  return [a, b, c];
}
function escape(g, dt) {
  route(g, dt, [600, 535], [795, 535], GATE1);
  const a = until(g, "state.open.g1", dt, 30);
  route(g, dt, GATE2);
  const b = until(g, "state.open.g2", dt, 30);
  route(g, dt, EXIT);
  return [a, b, phase(g) === "won"];
}

for (const dt of [1 / 144, 1 / 60, 1 / 30, 0.05]) {
  console.log(`--- full solve at ${Math.round(1 / dt)} fps ---`);
  const g = boot();
  check("bait is eaten", bait(g, dt, 500, 440));
  const e = errand(g, dt, 1.5);
  check("the errand: I, back, II, then eaten", e.every(Boolean), e);
  const f = escape(g, dt);
  check("escape behind the errand", f.every(Boolean), f);
}

console.log("--- how forgiving is it ---");
for (const [name, spot] of [["near the den", [500, 440]], ["mid ground", [450, 340]], ["far right", [640, 250]]]) {
  const ok = [0.8, 1.5, 3].filter((hold) => {
    const g = boot(), dt = 1 / 60;
    bait(g, dt, ...spot);
    return errand(g, dt, hold).every(Boolean) && escape(g, dt).every(Boolean);
  });
  console.log(`  bait fed ${name}: solved with plate I held for ${ok.join(", ") || "none"} s`);
}

console.log("--- what must not work ---");
{
  // Alone, can any dash from the den reach the niche?
  let reached = 0, tries = 0;
  for (let x = 445; x <= 565; x += 6) for (const via of [null, [650, 200], [600, 190], [170, 470], [400, 200], [300, 460], [660, 330], [165, 260], [200, 450], [320, 200]]) {
    for (const pause of [0, 0.5, 1.0]) {
      const g = boot(), dt = 1 / 60;
      tries++;
      walkTo(g, x, 468, dt); walkTo(g, x, 462, dt); wait(g, pause, dt);
      if (via) walkTo(g, via[0], via[1], dt);
      walkTo(g, 185, 218, dt); walkTo(g, 120, 218, dt);
      if (phase(g) === "playing" && g.get("state.player.x") < 150) reached++;
    }
  }
  check(`no lone dash reaches the niche (${tries} tried)`, reached === 0, reached);
}
{
  const g = boot(), dt = 1 / 60;
  bait(g, dt, 500, 440);
  meal(g, dt); route(g, dt, ENTRY, NICHE_MOUTH, PI); wait(g, 20, dt);
  route(g, dt, NICHE_MOUTH, [400, 300]); die(g, dt);      // helper 1: holds I only
  route(g, dt, START, PII); wait(g, 25, dt);
  route(g, dt, START, [500, 430]); die(g, dt);            // helper 2: holds II, pushes out the bait
  const f = escape(g, dt);
  check("two one-plate helpers do not work: without bait the runner is eaten", !f[0] && phase(g) !== "won", f);
}

console.log("--- 2000 random lone runs ---");
let seed = 1;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
{
  const g = boot();
  let escaped = 0, niche = 0;
  for (let n = 0; n < 2000; n++) {
    g.get("forgetEchoes()");
    for (let leg = 0; leg < 40 && phase(g) === "playing"; leg++) {
      const a = rnd() * Math.PI * 2;
      g.setVec(rnd() < 0.15 ? 0 : Math.cos(a), Math.sin(a));
      for (let f = 2 + Math.floor(rnd() * 30); f > 0 && phase(g) === "playing"; f--) g.step(1 / 60);
      if (g.get("state.player.x") < 140 && py(g) < 250) niche++;
    }
    if (phase(g) === "won") escaped++;
  }
  check("no lone run escaped or reached the niche", escaped === 0 && niche === 0, [escaped, niche]);
}

console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
