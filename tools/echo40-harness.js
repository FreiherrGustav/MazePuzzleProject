"use strict";
// Level 40 in a Node vm: real engine, echo, tiger art and level code with a
// stubbed DOM. Spoils the puzzle.  node tools/echo40-harness.js .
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
    location: { search: "", pathname: "/level40/index.html", href: "" },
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
  run(read("level40/maze-data.js"));
  run(read("level40/audio.js"));
  run(read("level40/game.js"));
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
const LISTEN = { A: [260, 345], B: [640, 345], C: [450, 383] };
const STONE = { A: [[200, 440], [290, 440]], B: [[610, 440], [700, 440]], C: [[375, 440], [525, 440]] };
const MID = [450, 470], DOORS = [240, 380, 520, 660];
const said = (g) => g.get("Object.keys(state.answers).sort().join('')");

function leaveEcho(g, dt, id) {
  route(g, dt, MID, LISTEN[id]); wait(g, 0.6, dt); g.press("e"); wait(g, 0.05, dt);
  until(g, "state.phase === 'playing'", dt, 6);
}
function askAll(g, dt) {
  for (const id of ["A", "B", "C"]) for (const spot of STONE[id]) { route(g, dt, MID); ask(g, dt, spot); }
  until(g, "state.unlocked", dt, 10);
}
// For each question, an odd number of ticks means yes.
const yes = (g, pair) => g.get(`["A","B","C"].filter((id) => state.answers[id + "${pair}"]).length`) % 2 === 1;
const deduce = (g) => (yes(g, "left") ? (yes(g, "alternate") ? 0 : 1) : (yes(g, "alternate") ? 2 : 3));
const go = (g, dt, door) => route(g, dt, [450, 225], [DOORS[door], 215], [DOORS[door], 90]);
const setRoll = (g, n) => g.get(`(respawn(), state.liars = { A: ${!!(n & 1)}, B: ${!!(n & 2)}, C: ${!!(n & 4)} }, state.correct = ${n >> 3})`);

for (const dt of [1 / 144, 1 / 60, 1 / 30, 0.05]) {
  console.log(`--- all 32 rolls at ${Math.round(1 / dt)} fps ---`);
  const g = boot();
  for (const id of ["A", "B", "C"]) leaveEcho(g, dt, id);
  let open = 0, right = 0;
  const seen = [];
  for (let n = 0; n < 32; n++) {
    setRoll(g, n);
    askAll(g, dt);
    open += g.get("state.unlocked") ? 1 : 0;
    right += deduce(g) === g.get("state.correct") ? 1 : 0;
    seen.push({ door: n >> 3, ans: Object.fromEntries(["left", "alternate"].map((q) => [q, g.get(`["A","B","C"].map((id) => state.answers[id + "${q}"])`)])) });
  }
  check("the doors open every time", open === 32, open);
  check("odd ticks mean yes, every time", right === 32, right);
  // any two answers to a question must be equally common either way
  const blind = ["left", "alternate"].every((q) => [[0, 1], [1, 2], [0, 2]].every(([i, j]) => {
    const count = {};
    for (const s of seen) {
      const k = `${s.ans[q][i]}${s.ans[q][j]}`, truth = [[0, 1], [0, 2]][q === "left" ? 0 : 1].includes(s.door);
      count[k] = count[k] || [0, 0]; count[k][truth ? 1 : 0]++;
    }
    return Object.values(count).every(([no, ya]) => no === ya);
  }));
  check("no two answers tell you anything", blind);
  setRoll(g, 5); askAll(g, dt); go(g, dt, deduce(g));
  check("the right door wins", phase(g) === "won", phase(g));
}

console.log("--- what must not work ---");
const dt = 1 / 60;
{
  const g = boot();
  for (const id of ["A", "B", "C"]) leaveEcho(g, dt, id);
  for (const spot of [STONE.A[0], STONE.A[1], STONE.B[0], STONE.B[1], STONE.C[0]]) { route(g, dt, MID); ask(g, dt, spot); }
  check("five answers of six leave the doors shut", !g.get("state.unlocked"), said(g));
}
{
  const g = boot();
  for (const id of ["A", "B", "C"]) for (const spot of STONE[id]) ask(g, dt, spot);
  check("alone, no statue ever speaks", said(g) === "", said(g));
  route(g, dt, [380, 225], [380, 90]);
  check("a barred doorway cannot be walked", g.get("state.player.y") > 190);
}
{
  const g = boot();
  leaveEcho(g, dt, "B"); leaveEcho(g, dt, "C");
  askAll(g, dt);
  check("two standing echoes leave the third statue silent", said(g) === "AalternateAleftBalternateBleft" && !g.get("state.unlocked"), said(g));
}
{
  const g = boot();
  for (const id of ["A", "B", "C"]) leaveEcho(g, dt, id);
  askAll(g, dt);
  go(g, dt, (g.get("state.correct") + 1) % 4);
  check("the wrong door drops you", phase(g) === "falling", phase(g));
  until(g, "state.phase === 'playing'", dt, 6);
  check("a fall keeps all three echoes", g.get("echo.sys.echoes.length") === 3);
  check("and clears every answer", said(g) === "" && !g.get("state.unlocked"));
}

console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
