"use strict";
// Level 38 in a Node vm: real engine, echo, tiger art and level code with a
// stubbed DOM. Spoils the puzzle.  node tools/echo38-harness.js .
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
    location: { search: "", pathname: "/level38/index.html", href: "" },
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
  run(read("shared/sprites.js"));
  run(read("level38/maze-data.js"));
  run(read("level38/audio.js"));
  run(read("level38/game.js"));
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
const HUB = [1100, 850], DEN_DOOR = [805, 850], NICHE_MOUTH = [340, 713], PI = [232, 713];
const GALLERY = [1300, 850], PII = [2040, 850], LOFT_FOOT = [1100, 720], LOFT = [1100, 440];
const G1 = [1100, 1035], G2 = [1100, 1125], G3 = [1100, 1215], EXIT = [1100, 1350];
function nextLife(g, dt) { return until(g, "state.phase === 'playing'", dt, 6); }
function anvil(g, dt) { g.press("e"); wait(g, 0.03, dt); const ok = phase(g) === "crushed"; nextLife(g, dt); return ok; }
function eatenHere(g, dt) { const ok = until(g, "state.phase === 'eaten'", dt, 25); nextLife(g, dt); return ok; }

// The roomy solution: four lives, each with one job. Then the walk out.
const STONE = [950, 950], PATH_TOP = [345, 1045], PATH_LOW = [345, 1235], PIV = [420, 1235];
const HOLD = 10; // the keeper leaves IV this far into its life
function solve(g, dt, hold = HOLD) {
  const steps = {};
  // 1: bait.
  route(g, dt, HUB, DEN_DOOR, [700, 960]);
  steps.bait = eatenHere(g, dt);
  // 2: keeper. Open the path, hold IV, then walk back out.
  walkTo(g, ...STONE, dt);
  steps.stone = g.get("state.pathOpen");
  route(g, dt, HUB);
  until(g, "state.tiger.mode === 'eating'", dt);
  steps.path = route(g, dt, DEN_DOOR, PATH_TOP, PATH_LOW, PIV);
  until(g, `echo.sys.lifeTime >= ${hold}`, dt, 60);
  walkTo(g, ...PATH_LOW, dt); walkTo(g, ...PATH_TOP, dt); walkTo(g, 500, 900, dt);
  steps.keeper = eatenHere(g, dt);
  // 3: breaker.
  route(g, dt, LOFT_FOOT, [1100, 640]);
  steps.g0 = until(g, "state.open.g0", dt, 40);
  route(g, dt, LOFT);
  walkTo(g, 1100, 380, dt);
  steps.breaker = anvil(g, dt);
  // 4: porter.
  until(g, "state.tiger.mode === 'eating'", dt);
  steps.niche = route(g, dt, DEN_DOOR, NICHE_MOUTH, PI);
  wait(g, 1.5, dt);
  steps.gallery = route(g, dt, NICHE_MOUTH, DEN_DOOR, HUB, GALLERY, PII);
  wait(g, 2.5, dt);
  route(g, dt, GALLERY, HUB, LOFT_FOOT, [1100, 640]);
  steps.porterG0 = until(g, "state.open.g0", dt, 40);
  route(g, dt, LOFT);
  steps.hole = until(g, "state.holeOpen", dt);
  walkTo(g, 1100, 330, dt);
  steps.fell = py(g) > 1300;
  steps.porter = anvil(g, dt);
  // 5: follow.
  route(g, dt, G1);
  steps.g1 = until(g, "state.open.g1", dt, 60);
  route(g, dt, G2);
  steps.g2 = until(g, "state.open.g2", dt, 60);
  route(g, dt, G3);
  steps.g3 = until(g, "state.open.g3", dt, 60);
  route(g, dt, EXIT);
  steps.won = phase(g) === "won";
  return steps;
}

for (const dt of [1 / 144, 1 / 60, 1 / 30, 0.05]) {
  console.log(`--- full solve at ${Math.round(1 / dt)} fps ---`);
  const g = boot();
  const steps = solve(g, dt);
  check("every step of the solution works", Object.values(steps).every(Boolean), steps);
  console.log(`  echoes used: ${g.get("echo.sys.echoes.length")}`);
}

// One life can open the gate and then break the floor, as the gate stays open.
console.log("--- keeper and breaker in one life ---");
for (const dt of [1 / 60, 1 / 30]) {
  const g = boot(), st = {};
  route(g, dt, HUB, DEN_DOOR, [700, 960]); st.bait = eatenHere(g, dt);
  walkTo(g, ...STONE, dt); route(g, dt, HUB); until(g, "state.tiger.mode === 'eating'", dt);
  st.path = route(g, dt, DEN_DOOR, PATH_TOP, PATH_LOW, PIV); wait(g, 0.8, dt);
  st.back = route(g, dt, PATH_LOW, PATH_TOP, DEN_DOOR, HUB, LOFT_FOOT, [1100, 640]);
  st.stayedOpen = g.get("state.open.g0") === true;
  route(g, dt, LOFT); walkTo(g, 1100, 380, dt); st.breaker = anvil(g, dt);
  until(g, "state.tiger.mode === 'eating'", dt);
  st.niche = route(g, dt, DEN_DOOR, NICHE_MOUTH, PI); wait(g, 1.5, dt);
  st.gallery = route(g, dt, NICHE_MOUTH, DEN_DOOR, HUB, GALLERY, PII); wait(g, 2.5, dt);
  route(g, dt, GALLERY, HUB, LOFT_FOOT, LOFT); st.hole = until(g, "state.holeOpen", dt);
  walkTo(g, 1100, 330, dt); st.porter = anvil(g, dt);
  route(g, dt, G1); until(g, "state.open.g1", dt, 60); route(g, dt, G2); until(g, "state.open.g2", dt, 60);
  route(g, dt, G3); until(g, "state.open.g3", dt, 60); route(g, dt, EXIT);
  st.won = phase(g) === "won";
  check(`three lives are enough at ${Math.round(1 / dt)} fps`, Object.values(st).every(Boolean) && g.get("echo.sys.echoes.length") === 3, st);
}

// skip the gate for checks about the room itself
function inLoft(g) { g.get("state.player.x = 1100, state.player.y = 440"); }

console.log("--- what must not work ---");
{
  const g = boot(), dt = 1 / 60;
  let reached = 0, tries = 0;
  for (const y of [825, 840, 850, 860, 875]) for (const via of [null, [700, 670], [700, 1030], [500, 1030], [560, 670], [330, 1000], [330, 760], [500, 720]]) {
    for (const pause of [0, 0.4, 0.8]) {
      g.get("echo.clear(); respawn()");
      tries++;
      walkTo(g, 800, y, dt); wait(g, pause, dt);
      if (via) walkTo(g, via[0], via[1], dt);
      walkTo(g, 345, 713, dt); walkTo(g, 270, 713, dt);
      if (phase(g) === "playing" && px(g) < 295) reached++;
    }
  }
  check(`no lone dash reaches the niche (${tries} tried)`, reached === 0, reached);
}
{
  const g = boot(), dt = 1 / 60;
  inLoft(g); walkTo(g, 1100, 330, dt);
  check("walking on the crack does not open it", !g.get("state.holeOpen") && py(g) < 400);
  walkTo(g, 1100, 455, dt); g.press("e"); wait(g, 0.03, dt);
  check("E away from the anvil does nothing", phase(g) === "playing" && g.get("echo.sys.echoes.length") === 0);
}
{
  const g = boot(), dt = 1 / 60;
  // press E at the far side of the room: the larger patch still counts
  inLoft(g); walkTo(g, 1030, 390, dt); wait(g, 0.5, dt); check("E works well away from the middle of the crack", anvil(g, dt));
  until(g, "state.holeOpen", dt);
  check("and that opens the hole", g.get("state.holeOpen"));
  inLoft(g); walkTo(g, 1135, 350, dt);
  check("the breaker opens the way down on the next life", py(g) > 1300, py(g));
  walkTo(g, 690, 1445, dt);
  check("the ladder climbs back up", py(g) < 500, py(g));
  g.press("q"); wait(g, dt, dt);
  check("Q forgets an echo", g.get("echo.sys.echoes.length") === 0);
}

{
  const g = boot(), dt = 1 / 60;
  route(g, dt, LOFT_FOOT, [1100, 440]);
  check("the way to the anvil is barred without weight on IV", py(g) > 590 && !g.get("state.open.g0"), py(g));
}
{
  const g = boot(), dt = 1 / 60;
  route(g, dt, HUB, DEN_DOOR);
  walkTo(g, ...PATH_TOP, dt); walkTo(g, ...PATH_LOW, dt);
  check("the hidden path is shut until the stone is found", py(g) < 1060, py(g));
}
{
  // can the path be reached with no bait? (the stone already trodden)
  const g = boot(), dt = 1 / 60;
  let reached = 0, tries = 0;
  const vias = [[], [[700, 960]], [[700, 1030]], [[500, 1030]], [[800, 1040]], [[600, 950]], [[700, 670]], [[500, 850]], [[320, 900]]];
  for (const y of [825, 850, 875]) for (const via of vias) for (const pause of [0, 0.4, 0.8]) for (const tx of [325, 345, 365]) {
    g.get("echo.clear(); respawn()");
    g.get("state.pathOpen = true");
    tries++;
    route(g, dt, [800, y]); wait(g, pause, dt);
    route(g, dt, ...via, [tx, 1045], [tx, 1150]);
    if (phase(g) === "playing" && py(g) > 1100) reached++;
  }
  check(`no lone dash reaches the hidden path (${tries} tried)`, reached === 0, `${reached} of ${tries}`);
}

console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
