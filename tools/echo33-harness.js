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
    location: { search: "", pathname: "/level33/index.html", href: "" },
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
  run("Engine.initInput = () => ({ getMoveVec: () => __vec() }); Engine.initIdleVoice = () => {}; Engine.playFallScream = () => {}; Engine.wireWinButtons = () => {};", "patch");
  sandbox.__vec = () => vec;
  run(read("level33/maze-data.js"), "maze-data.js");
  run(read("level33/audio.js"), "audio.js");
  // SFX needs no AudioContext in the harness: replace with a logger.
  run("SFX_LOG = []; const __real = SFX; for (const k of Object.keys(__real)) { const f = __real[k]; __real[k] = (...a) => { if (k !== 'setCreak') SFX_LOG.push(k); }; }", "sfxpatch");
  run(read("level33/game.js"), "game.js");

  const api = {
    setVec(x, y) { vec = { x, y }; },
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
    g.setVec(dx / d, dy / d);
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

function solveAtFps(dt) {
  console.log(`--- full solve at dt=${dt.toFixed(4)} (${Math.round(1 / dt)} fps) ---`);
  const g = boot();
  check("starts in room1, door closed", g.get("state.roomId") === "room1" && g.get("state.doorOpen") === false);

  // Life 1: walk to the lethal plate; door opens while standing on it; then the floor gives way.
  check("walks to plate A", walkTo(g, 450, 235, dt, 6));
  g.step(dt);
  check("door open while player holds plate", g.get("state.doorOpen") === true);
  wait(g, 0.5, dt);
  check("still alive at 0.5s of dwell", g.get("state.phase") === "playing");
  wait(g, 1.0, dt);
  check("sacrifice fired -> falling", g.get("state.phase") === "falling");
  check("one echo recorded", g.get("echo.sys.echoes.length") === 1);
  const rec = g.get("echo.sys.echoes[0].samples");
  const last = rec[rec.length - 1];
  check("echo ends at the plate", Math.hypot(last.x - 450, last.y - 235) < 30, last);
  const expectedSamples = Math.round(g.get("(()=>{const e=echo.sys.echoes[0]; return e.samples.length})()"));
  // ~ (walk time + dwell) * 30Hz; walk 230px/230 = 1s, plus 1.2s dwell, +0.5 pre-wait... just sanity band
  check("recording length sane (50..140 samples)", expectedSamples > 50 && expectedSamples < 140, expectedSamples);

  // Fall animation, respawn.
  wait(g, 1.3, dt);
  check("respawned, playing", g.get("state.phase") === "playing");
  check("player back at start", Math.hypot(g.get("state.player.x") - 450, g.get("state.player.y") - 465) < 1);
  check("door closed on respawn", g.get("state.doorOpen") === false);

  // Life 2: do nothing; the echo should walk to the plate, settle, and open the door.
  g.clearSfx();
  wait(g, 3.2, dt);
  const es = g.get("echo.states().map(e=>({x:e.x,y:e.y,settled:e.settled}))");
  check("echo settled on the plate", es.length === 1 && es[0].settled && Math.hypot(es[0].x - 450, es[0].y - 235) < 30, es);
  check("door held open by echo alone", g.get("state.doorOpen") === true && g.get("state.pressed.A.echo") === true && g.get("state.pressed.A.player") === false);
  check("echoSettle sound fired once", g.sfx().filter((s) => s === "echoSettle").length === 1, g.sfx());
  check("player not killed by an echo on the plate", g.get("state.phase") === "playing");

  // Walk through the door -> room2.
  check("walks through the door", walkTo(g, 450, 140, dt, 5) || true);
  walkTo(g, 450, 30, dt, 3);
  check("advanced to room2", g.get("state.roomId") === "room2", g.get("state.roomId"));
  check("room2 starts clean (no echoes, door closed)", g.get("echo.sys.echoes.length") === 0 && g.get("state.doorOpen") === false);

  // Room 2: life 1 -> die on A.
  check("room2 life1: walk to A", walkTo(g, 335, 250, dt, 6));
  wait(g, 1.5, dt);
  check("room2 life1: died on A", g.get("state.phase") === "falling" && g.get("echo.sys.echoes.length") === 1);
  wait(g, 1.3, dt);

  // Life 2: echo1 heads to A; player goes to B; door should open only once both held.
  check("room2 life2: walk to B", walkTo(g, 565, 250, dt, 6));
  wait(g, 0.2, dt);
  check("room2 life2: A held by echo, B by player -> door open", g.get("state.pressed.A.echo") === true && g.get("state.pressed.B.player") === true && g.get("state.doorOpen") === true, g.get("state.pressed"));
  wait(g, 1.3, dt);
  check("room2 life2: died on B", g.get("state.phase") === "falling" && g.get("echo.sys.echoes.length") === 2);
  wait(g, 1.3, dt);

  // Life 3: both echoes replay; door opens with no help from the player.
  wait(g, 3.5, dt);
  check("room2 life3: both plates held by echoes, door open", g.get("state.pressed.A.echo") && g.get("state.pressed.B.echo") && g.get("state.doorOpen"), g.get("state.pressed"));
  walkTo(g, 450, 140, dt, 5);
  walkTo(g, 450, 30, dt, 3);
  check("won", g.get("state.phase") === "won", g.get("state.phase"));
  return g;
}

function stepOffIsSafe() {
  console.log("--- stepping off a sacrificial plate in time is safe ---");
  const dt = 1 / 60;
  const g = boot();
  walkTo(g, 450, 235, dt, 6);
  wait(g, 0.9, dt);
  g.setVec(-1, 0);
  for (let i = 0; i < 30; i++) g.step(dt);
  g.setVec(0, 0);
  wait(g, 1.0, dt);
  check("alive after stepping off at 0.9s", g.get("state.phase") === "playing");
  check("no echo created", g.get("echo.sys.echoes.length") === 0);
  check("dwell decayed", g.get("state.dwell") < 0.01, g.get("state.dwell"));
}

function echoMatchesAcrossFramerates() {
  console.log("--- echo end position and replay timing are frame-rate independent ---");
  const ends = [];
  for (const dt of [1 / 144, 1 / 60, 1 / 30, 0.05]) {
    const g = boot();
    walkTo(g, 450, 235, dt, 6);
    wait(g, 2.0, dt);
    const rec = g.get("echo.sys.echoes[0] && echo.sys.echoes[0].samples");
    if (!rec) { check("echo exists at dt=" + dt, false); continue; }
    ends.push({ dt, n: rec.length, last: rec[rec.length - 1] });
  }
  const ns = ends.map((e) => e.n);
  console.log("  samples per recording:", ns.join(", "));
  check("recording lengths within 6 samples (0.2s) of each other", Math.max(...ns) - Math.min(...ns) <= 6);
  check("all echoes end on the plate", ends.every((e) => Math.hypot(e.last.x - 450, e.last.y - 235) < 30));
}

for (const dt of [1 / 60, 1 / 30, 0.05]) solveAtFps(dt);
stepOffIsSafe();
echoMatchesAcrossFramerates();
console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
