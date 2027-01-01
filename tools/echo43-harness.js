"use strict";
// Level 43 in a Node vm: real engine, echo, tiger art and level code with a
// stubbed DOM. Spoils the puzzle.  node tools/echo43-harness.js .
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
    location: { search: "", pathname: "/level43/index.html", href: "" },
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
  run(read("level43/maze-data.js"));
  run(read("level43/audio.js"));
  run(read("level43/game.js"));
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

// Falls and climbs move you mid-walk, so stop a leg when that happens.
const route = (g, dt, ...pts) => pts.every(([x, y]) => walkTo(g, x, y, dt));
const phase = (g) => g.get("state.phase");
const px = (g) => g.get("state.player.x"), py = (g) => g.get("state.player.y");
const HUB = [1100, 850], DEN_DOOR = [805, 850], NICHE_MOUTH = [340, 713], NICHE = [232, 713];
const LOFT_FOOT = [1100, 720], G0 = [1100, 640], LOFT = [1100, 440], CRACK = [1100, 380], HOLE = [1100, 330];
const STONE = [950, 950], PATH_TOP = [345, 1045], PATH_LOW = [345, 1235], PIV = [420, 1235], PIII = [1100, 1205];
const LADDER = [260, 1405], UNDER = [650, 1485], WEST = [320, 1485];
const ASK = { Atest: [430, 1530], Aleft: [360, 1530], Balternate: [515, 1530], Btest: [585, 1530] };
const GALLERY = [1300, 850], HALL_DOORS = [1900, 850], DOORS = [1950, 2090, 2230, 2370];
const LOCK = { sun: [2000, 90], moon: [2320, 90], water: [2000, 180], mountain: [2320, 180] };

function nextLife(g, dt) { return until(g, "state.phase === 'playing'", dt, 8); }
function anvil(g, dt) { g.press("e"); wait(g, 0.05, dt); const ok = phase(g) === "crushed"; nextLife(g, dt); return ok; }
function eatenHere(g, dt) { const ok = until(g, "state.phase === 'eaten'", dt, 25); nextLife(g, dt); return ok; }

// Four lives, each with one job that never changes.
function prepare(g, dt) {
  const st = {};
  // 1: bait.
  route(g, dt, HUB, DEN_DOOR, [700, 960]);
  st.bait = eatenHere(g, dt);
  // 2: second witness. Past the tiger while it eats, into the niche, and stay.
  route(g, dt, HUB);
  until(g, "state.tiger.mode === 'eating'", dt);
  st.niche = route(g, dt, DEN_DOOR, NICHE_MOUTH, NICHE);
  st.witnessB = anvil(g, dt);
  // 3: weight for the last gate.
  st.weigh = route(g, dt, HUB, PIII);
  st.porter = anvil(g, dt);
  // 4: breaker, and third witness. Stone, hidden path, loft, floor.
  walkTo(g, ...STONE, dt); route(g, dt, HUB);
  until(g, "state.tiger.mode === 'eating'", dt);
  st.path = route(g, dt, DEN_DOOR, PATH_TOP, PATH_LOW, PIV); wait(g, 0.8, dt);
  st.back = route(g, dt, PATH_LOW, PATH_TOP, DEN_DOOR, HUB, LOFT_FOOT, G0);
  st.g0 = g.get("state.open.g0") === true;
  route(g, dt, LOFT, CRACK);
  st.breaker = anvil(g, dt);
  return st;
}

// A living life: down, ask, up, choose, read.
function descend(g, dt) {
  route(g, dt, HUB, LOFT_FOOT, G0);
  until(g, "state.open.g0", dt, 60);
  route(g, dt, LOFT);
  until(g, "state.holeOpen", dt, 60);
  walkTo(g, ...HOLE, dt);
  return py(g) > 1300;
}
function askAll(g, dt) {
  for (const k of ["Atest", "Aleft", "Balternate", "Btest"]) { route(g, dt, UNDER, ASK[k]); wait(g, 0.6, dt); }
  return until(g, "state.unlocked", dt, 5);
}
function deduce(g) {
  const [l, a] = g.get(`[["A","left"],["B","alternate"]].map(([id, q]) => state.answers[id + q] !== state.answers[id + "test"])`);
  return l ? (a ? 0 : 1) : (a ? 2 : 3);
}
function climbAndChoose(g, dt, n) {
  route(g, dt, UNDER, WEST, LADDER);
  const up = py(g) < 500;
  route(g, dt, LOFT, G0, LOFT_FOOT, HUB, GALLERY, HALL_DOORS);
  const x = DOORS[n];
  route(g, dt, [x, 850], [x, 500], [x, 370]);
  const read = g.get(`state.clues[${n}].slice()`);
  route(g, dt, [x, 250], [x, 135]);
  return { up, read };
}
function work(g, dt, order) {
  for (const s of order) { route(g, dt, [LOCK[s][0], 135], LOCK[s]); wait(g, 0.6, dt); if (phase(g) !== "playing") return; route(g, dt, [LOCK[s][0], 135]); }
}
function leave(g, dt) { wait(g, 1, dt); route(g, dt, [1900, 135], [1620, 135]); return phase(g) === "won"; }
const setRoll = (g, n) => g.get(`(state.liars = { A: ${!!(n & 1)}, B: ${!!(n & 2)}, C: ${!!(n & 4)} }, state.correct = ${n >> 3})`);

for (const [dt, rolls] of [[1 / 144, [0, 13, 30]], [1 / 60, [1, 6, 10, 15, 19, 20, 27, 28]], [1 / 30, [5, 16, 31]], [0.05, [2, 11, 24]]]) {
  console.log(`--- full solve at ${Math.round(1 / dt)} fps ---`);
  const g = boot();
  const st = prepare(g, dt);
  check("the four echo lives work", Object.values(st).every(Boolean) && g.get("echo.sys.echoes.length") === 4, st);
  for (const n of rolls) {
    g.get("respawn()"); setRoll(g, n);
    const s = {};
    s.fell = descend(g, dt);
    s.asked = askAll(g, dt);
    const door = deduce(g);
    s.deduced = door === g.get("state.correct");
    const c = climbAndChoose(g, dt, door);
    s.climbed = c.up;
    work(g, dt, c.read);
    s.solved = g.get("state.solved");
    s.won = leave(g, dt);
    check(`roll ${n}: down, ask, choose, lock, out`, Object.values(s).every(Boolean), s);
    if (n === rolls[0]) console.log(`  that life took ${g.get("echo.sys.lifeTime").toFixed(0)}s`);
  }
}

console.log("--- what must not work ---");
const dt = 1 / 60;
{
  const g = boot();
  let reached = 0, tries = 0;
  for (const y of [825, 850, 875]) for (const via of [null, [700, 670], [700, 1030], [500, 1030], [330, 1000], [330, 760]]) {
    for (const pause of [0, 0.4, 0.8]) {
      g.get("echo.clear(); respawn()"); tries++;
      walkTo(g, 800, y, dt); wait(g, pause, dt);
      if (via) walkTo(g, via[0], via[1], dt);
      walkTo(g, 345, 713, dt); walkTo(g, 270, 713, dt);
      if (phase(g) === "playing" && px(g) < 295) reached++;
    }
  }
  check(`no lone dash reaches the niche (${tries} tried)`, reached === 0, reached);
}
{
  const g = boot();
  route(g, dt, HUB, LOFT_FOOT, LOFT);
  check("the loft is barred without weight on IV", py(g) > 590, py(g));
  route(g, dt, HUB, GALLERY, HALL_DOORS, [2090, 850], [2090, 500]);
  check("the doors are shut before anything is asked", py(g) > 690, py(g));
}
{
  // without the weight left behind, the last gate stays down
  const g = boot();
  prepare(g, dt);
  g.get("echo.sys.echoes.splice(2, 1); respawn()");
  const fell = descend(g, dt), asked = askAll(g, dt), c = climbAndChoose(g, dt, deduce(g));
  work(g, dt, c.read);
  check("the lock alone does not open the way out", fell && asked && g.get("state.solved") && !leave(g, dt) && px(g) > 1730, [fell, asked, px(g)]);
}
{
  // without the second witness, A is silent
  const g = boot();
  prepare(g, dt);
  g.get("echo.sys.echoes.splice(1, 1); respawn()");
  descend(g, dt);
  askAll(g, dt);
  check("without the witness in the niche, the doors never open", !g.get("state.unlocked") && !("Aleft" in g.get("state.answers")));
  check("and the other still speaks for the third", "Balternate" in g.get("state.answers"));
}
{
  const g = boot();
  prepare(g, dt);
  g.get("respawn()");
  descend(g, dt); askAll(g, dt);
  const wrong = (deduce(g) + 1) % 4, c = climbAndChoose(g, dt, wrong);
  work(g, dt, c.read);
  check("a false carving fails at the lock", phase(g) === "falling", phase(g));
  nextLife(g, dt);
  check("and all four echoes remain", g.get("echo.sys.echoes.length") === 4);
}

console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
