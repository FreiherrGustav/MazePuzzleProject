"use strict";

const CANVAS_W = 900, CANVAS_H = 650;
const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;
const FOG_RADIUS = 130;
const FLOOR_LIT = "#2c3049";
const TORCH_COLOR = { r: 255, g: 140, b: 60 };
const ECHO_RGB = "150,190,255";

// The world advances in fixed steps, so a replayed life meets exactly the same
// tiger whatever the frame rate is.
const STEP = 1 / 60;

const WAKE_TIME = 0.9;   // a lighter sleeper than level 35: see tools/echo36-harness.js
const EYES_OPEN = 0.5;   // ...of which this much is still spent sound asleep
const CHARGE_SPEED = MAX_SPEED * 1.4;
const WALK_SPEED = 110;
const EAT_TIME = 2.5;
const NAP_TIME = 4;
const TIGER_R = 22;
const CATCH_DIST = (TIGER_R + PLAYER_R) * 0.8;
const GATE_RISE = 0.6;   // seconds of steady weight to lift the gate
const EATEN_TIME = 1.6;

const echo = Echo.create({ maxEchoes: MAZE.maxEchoes });

const state = {
  phase: "playing", // playing -> eaten -> playing ; playing -> won
  player: { x: MAZE.start.x, y: MAZE.start.y },
  tiger: null,      // { x, y, mode, t, prey, facing, runPhase, r }
  weight: {},       // gate id -> 0..GATE_RISE
  open: {},         // gate id -> bool
  pressed: {},      // plate id -> bool
  eatenTimer: 0,
  accum: 0,
  now: 0,
};

// A new life resets the whole world: tiger asleep at home, gates down.
function respawn() {
  // counted while the phase still says how the life ended
  if (state.phase === "eaten") { Music.noteDeath(); Music.setIntense(false); }
  state.player.x = MAZE.start.x;
  state.player.y = MAZE.start.y;
  state.phase = "playing";
  state.weight = {};
  state.open = {};
  state.pressed = {};
  state.eatenTimer = 0;
  state.accum = 0;
  const h = MAZE.tigerHome;
  state.tiger = { x: h.x, y: h.y, mode: "asleep", t: 0, prey: null, facing: 0, runPhase: 0, r: TIGER_R };
  echo.beginLife(MAZE.start.x, MAZE.start.y);
  for (const e of echo.sys.echoes) e.eaten = false;
}

function forgetEchoes() {
  echo.clear();
  respawn();
  SFX.forget();
}

if (Music.holdFastTrack) Music.holdFastTrack(); // fast music: plays out, then rests (shared/music.js)

const input = Engine.initInput();
const interact = Engine.initInteract(); // only Q is used here
interact.setInteractUIVisible(true);
if (document.querySelectorAll) {
  const btns = document.querySelectorAll(".interact-btn");
  if (btns.length === 2) { btns[0].textContent = "\u21BA"; btns[1].style.display = "none"; }
}

function unlockAudio() { SFX.start(); Music.start(); Engine.initIdleVoice("../Sounds/"); }
window.addEventListener("pointerdown", unlockAudio, { once: true });
window.addEventListener("keydown", unlockAudio, { once: true });

Engine.wireWinButtons();

// ============================================================================
// Floors, prey and the tiger
// ============================================================================

// Echoes still walking: not yet at their end, and not eaten.
function liveEchoes() { return echo.states().filter((e) => !e.settled && !e.echo.eaten); }

function tigerFloorList() {
  return MAZE.floors.concat(MAZE.gates.filter((g) => state.open[g.id]).map(gapFloor));
}

function currentFloorList() { return tigerFloorList().concat(MAZE.niche); }

function onGround(p) {
  const g = MAZE.ground;
  return p.x > g.x && p.x < g.x + g.w && p.y > g.y && p.y < g.y + g.h - 15;
}

// Echoes first, so a tie goes to the earlier self.
function findPrey() {
  for (const e of liveEchoes()) {
    if (onGround(e)) return e.echo;
  }
  return onGround(state.player) ? "player" : null;
}

function preyPosition(prey) {
  if (prey === "player") return state.player;
  return liveEchoes().find((e) => e.echo === prey) || null;
}

function moveTiger(tx, ty, speed, dt, floors) {
  const t = state.tiger;
  const dx = tx - t.x, dy = ty - t.y, d = Math.hypot(dx, dy);
  if (d < 0.5) return true;
  const step = Math.min(d, speed * dt);
  const res = floors ? Engine.resolveFloor(t.x + (dx / d) * step, t.y + (dy / d) * step, floors, 13)
                     : { x: t.x + (dx / d) * step, y: t.y + (dy / d) * step };
  t.x = res.x; t.y = res.y;
  t.facing = Math.atan2(dy, dx);
  t.runPhase += dt * (speed > 200 ? 14 : 7);
  return false;
}

function startMeal(x, y) {
  const t = state.tiger;
  t.x = x; t.y = y;
  t.mode = "eating";
  t.t = 0;
  t.prey = null;
  SFX.chomp();
}

function updateTiger(dt) {
  const t = state.tiger;
  t.t += dt;
  if (t.mode === "asleep") {
    const prey = findPrey();
    if (prey) {
      t.mode = "waking"; t.t = 0; t.prey = prey;
      if (prey === "player" && typeof Stats !== "undefined") Stats.recordTigerEncounter();
    }
  } else if (t.mode === "waking") {
    const p = preyPosition(t.prey);
    if (!p || !onGround(p)) {
      t.mode = "asleep"; t.prey = null; // whoever it was thought better of it
    } else {
      t.facing = Math.atan2(p.y - t.y, p.x - t.x);
      if (t.t >= EYES_OPEN && t.t - dt < EYES_OPEN) SFX.roar();
      if (t.t >= WAKE_TIME) { t.mode = "charging"; t.t = 0; if (t.prey === "player") SFX.scream(); }
    }
  } else if (t.mode === "charging") {
    // Once it charges there is no stepping back: it follows wherever you go.
    const p = preyPosition(t.prey);
    if (p) moveTiger(p.x, p.y, CHARGE_SPEED, dt, tigerFloorList());
    // An echo can be caught as surely as you can.
    if (p && t.prey !== "player" && Math.hypot(p.x - t.x, p.y - t.y) < CATCH_DIST) {
      t.prey.eaten = true;
      startMeal(p.x, p.y);
    } else if (t.prey === "player" && Math.hypot(state.player.x - t.x, state.player.y - t.y) < CATCH_DIST) {
      echo.commitDeath(state.player.x, state.player.y);
      if (typeof Stats !== "undefined") Stats.recordTigerCatch();
      Music.setIntense(true);
      state.phase = "eaten";
      state.eatenTimer = 0;
      startMeal(state.player.x, state.player.y);
    }
  } else if (t.mode === "eating") {
    if (t.t >= EAT_TIME) { t.mode = "napping"; t.t = 0; SFX.burp(); }
  } else if (t.mode === "napping") {
    if (t.t >= NAP_TIME) { t.mode = "returning"; t.t = 0; }
  } else if (t.mode === "returning") {
    const h = MAZE.tigerHome;
    if (moveTiger(h.x, h.y, WALK_SPEED, dt, null)) { t.mode = "asleep"; t.t = 0; }
  }
}

// An echo's recording ends where that life was eaten, so that is where (and
// when) the tiger eats it again -- unless it is busy with somebody else.
function finishEchoes() {
  const t = state.tiger;
  for (const e of echo.states()) {
    if (!e.settled || e.echo.settledFired) continue;
    e.echo.settledFired = true;
    const free = t.mode === "asleep" || ((t.mode === "waking" || t.mode === "charging") && t.prey === e.echo);
    if (free && !e.echo.eaten) startMeal(e.x, e.y);
  }
}

function updateGates(dt) {
  const echoes = liveEchoes();
  for (const pl of MAZE.plates) {
    const on = (a) => Math.hypot(a.x - pl.x, a.y - pl.y) < pl.r;
    const pressed = on(state.player) || echoes.some(on) || Math.hypot(state.tiger.x - pl.x, state.tiger.y - pl.y) < pl.r + 10;
    if (pressed !== !!state.pressed[pl.id]) { if (pressed) SFX.plateDown(); else SFX.plateUp(); }
    state.pressed[pl.id] = pressed;
  }
  for (const g of MAZE.gates) {
    const pressed = state.pressed[g.plate];
    const w = state.weight[g.id] || 0;
    state.weight[g.id] = pressed ? Math.min(GATE_RISE, w + dt) : Math.max(0, w - dt * 3);
    const open = pressed && state.weight[g.id] >= GATE_RISE;
    if (open !== !!state.open[g.id]) { state.open[g.id] = open; SFX.gateMove(open); }
  }
}

function checkExit() {
  if (Math.hypot(state.player.x - MAZE.exit.x, state.player.y - MAZE.exit.y) > MAZE.objectiveR) return;
  state.phase = "won";
  interact.setInteractUIVisible(false);
  SFX.purr(0);
  SFX.winChime();
  Music.fadeOutAndStop();
  document.getElementById("winPanel").classList.remove("hidden");
}

// ============================================================================
// Update
// ============================================================================

function worldStep(dt) {
  if (state.phase === "eaten") {
    state.eatenTimer += dt;
    if (state.eatenTimer >= EATEN_TIME) respawn();
    return;
  }
  const useVec = input.getMoveVec();
  const resolved = Engine.resolveFloor(
    state.player.x + useVec.x * MAX_SPEED * dt, state.player.y + useVec.y * MAX_SPEED * dt,
    currentFloorList(), PLAYER_R);
  state.player.x = resolved.x;
  state.player.y = resolved.y;

  echo.record(dt, state.player.x, state.player.y);
  echo.advance(dt);
  finishEchoes();
  updateTiger(dt);
  if (state.phase !== "playing") return;
  updateGates(dt);
  checkExit();
}

function update(dt) {
  state.now += dt;
  const forget = interact.takeBackward();
  interact.takeForward();
  if (state.phase === "won") return;
  if (forget && state.phase === "playing") { forgetEchoes(); return; }
  state.accum += dt;
  while (state.accum >= STEP - 1e-9 && state.phase !== "won") {
    state.accum -= STEP;
    worldStep(STEP);
  }
  const t = state.tiger;
  SFX.purr(isSleeping(t) ? Math.max(0, 1 - Math.hypot(t.x - state.player.x, t.y - state.player.y) / 600) : 0);
}

// ============================================================================
// Render
// ============================================================================

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

function drawBones() {
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = "rgba(225,220,200,0.45)";
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  MAZE.bones.forEach(([x, y], i) => {
    if (Sprites.bone(ctx, x, y, i * 1.9)) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(i * 1.9);
    ctx.beginPath(); ctx.moveTo(-8, 0); ctx.lineTo(8, 0); ctx.stroke();
    for (const ex of [-9, 9]) for (const ey of [-3, 3]) { ctx.beginPath(); ctx.arc(ex, ey, 2.5, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  });
  ctx.restore();
}

// Plate and gate share the paw mark.
// Roman-numeral pips tie a plate to its gate.
function drawPips(x, y, n, color) {
  ctx.fillStyle = color;
  for (let i = 0; i < n; i++) ctx.fillRect(x + (i - (n - 1) / 2) * 7 - 1.5, y - 6, 3, 12);
}

function drawPlatesAndGates() {
  ctx.save();
  for (const pl of MAZE.plates) {
    ctx.fillStyle = "#23263a";
    ctx.strokeStyle = state.pressed[pl.id] ? "rgba(255,190,110,0.8)" : "#4a4e63";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(pl.x, pl.y, pl.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    Sprites.plate(ctx, pl.x, pl.y, pl.r, state.pressed[pl.id], state.pressed[pl.id] && "rgba(255,190,110,0.8)");
    drawPips(pl.x, pl.y, pl.n, "#a89c82");
  }
  for (const g of MAZE.gates) {
    const rise = state.open[g.id] ? 1 : (state.weight[g.id] || 0) / GATE_RISE;
    const x0 = g.x - CORRIDOR_W / 2;
    ctx.fillStyle = FLOOR_LIT;
    ctx.fillRect(x0, g.y, CORRIDOR_W, GATE_GAP);
    Sprites.gate(ctx, g.x, g.y + GATE_GAP, rise);
    drawPips(x0 - 24, g.y + 10, MAZE.plates.find((pl) => pl.id === g.plate).n, state.open[g.id] ? "#ffd9a0" : "#a89c82");
  }
  ctx.restore();
}

// A gate is in front of anyone standing above it.
function drawGateFronts() {
  for (const g of MAZE.gates) {
    if (state.player.y < g.y + GATE_GAP) Sprites.gate(ctx, g.x, g.y + GATE_GAP, state.open[g.id] ? 1 : (state.weight[g.id] || 0) / GATE_RISE);
  }
}

function isSleeping(t) {
  return t.mode === "asleep" || t.mode === "napping" || (t.mode === "waking" && t.t < EYES_OPEN);
}

function drawTiger() {
  const t = state.tiger;
  if (isSleeping(t) || t.mode === "waking") { Tiger.drawSleeping(ctx, t, state.now); return; }
  const eating = t.mode === "eating";
  Tiger.draw(ctx, { x: t.x, y: t.y, r: t.r, facing: t.facing, runPhase: t.runPhase, chasing: t.mode === "charging" || t.mode === "returning", caught: false },
    eating ? (t.t % 0.6) / 0.6 : 0);
}

function drawEcho(e) {
  const swing = e.moving ? Math.sin(state.now * 11) * 6 : 0;
  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = ctx.fillStyle = `rgb(${ECHO_RGB})`;
  ctx.shadowColor = `rgba(${ECHO_RGB},0.9)`;
  ctx.shadowBlur = 12;
  ctx.lineWidth = 2.5;
  ctx.lineCap = "round";
  ctx.beginPath(); ctx.arc(0, -17, 5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, -11); ctx.lineTo(0, 4);
  ctx.moveTo(0, -8); ctx.lineTo(-7 - swing * 0.5, 0);
  ctx.moveTo(0, -8); ctx.lineTo(7 + swing * 0.5, 0);
  ctx.moveTo(0, 4); ctx.lineTo(-5 + swing, 16);
  ctx.moveTo(0, 4); ctx.lineTo(5 - swing, 16);
  ctx.stroke();
  ctx.restore();
}

function drawEchoes() {
  for (const e of liveEchoes()) drawEcho(e);
}

function drawPlayer() {
  const p = state.player;
  if (state.phase === "eaten") { Tiger.drawEaten(ctx, p, Math.min(1, state.eatenTimer / 0.8), PLAYER_R); return; }
  ctx.save();
  ctx.translate(p.x, p.y);
  Engine.drawPlayerFigure(ctx, p, PLAYER_R, { color: "#eee", ringColor: "rgba(220,220,230,0.9)" });
  ctx.restore();
}

// Above the fog: a mote per echo, and the tiger's eyes whenever it is awake.
function drawThroughFog() {
  ctx.save();
  for (const e of liveEchoes()) {
    const g = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, 14);
    g.addColorStop(0, `rgba(${ECHO_RGB},0.4)`);
    g.addColorStop(1, `rgba(${ECHO_RGB},0)`);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(e.x, e.y, 14, 0, Math.PI * 2); ctx.fill();
  }
  const t = state.tiger;
  if (isSleeping(t)) drawSnores(t);
  else if (t.mode === "waking") { // lids open, still lying down
    drawEyes(t.x + 5, t.x + 13, t.y - 3, Math.min(1, (t.t - EYES_OPEN) / 0.2));
    ctx.fillStyle = "#ffd23f";
    ctx.font = "bold 22px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("!", t.x, t.y - 40);
  } else if (t.mode === "charging" || t.mode === "returning") {
    const side = Math.cos(t.facing) < 0 ? -1 : 1;
    drawEyes(t.x + side * 6, t.x + side * 16, t.y - 18, 1);
  }
  ctx.restore();
}

function drawEyes(x1, x2, y, alpha) {
  ctx.save();
  ctx.fillStyle = `rgba(255,190,40,${0.9 * alpha})`;
  ctx.shadowColor = "rgba(255,170,20,0.9)";
  ctx.shadowBlur = 8;
  for (const x of [x1, x2]) { ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
}

// Rising z's, seen even in the dark.
function drawSnores(t) {
  ctx.save();
  ctx.textAlign = "center";
  ctx.fillStyle = "#cfe0ff";
  for (let i = 0; i < 3; i++) {
    const phase = (state.now / 2.2 + i / 3) % 1;
    ctx.globalAlpha = 0.6 * Math.sin(phase * Math.PI);
    ctx.font = `bold ${Math.round(10 + phase * 8)}px system-ui, sans-serif`;
    ctx.fillText("z", t.x + 8 + phase * 16, t.y - 26 - phase * 30);
  }
  ctx.restore();
}

function drawHud() {
  const y = CANVAS_H - 22, cx = CANVAS_W / 2;
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = "13px system-ui, sans-serif";
  ctx.lineWidth = 1.5;
  ctx.globalAlpha = 0.45;
  ctx.strokeStyle = ctx.fillStyle = "#cfd2dd";
  ctx.strokeRect(cx - 27, y - 11, 22, 22);
  ctx.fillText("Q", cx - 16, y + 5);
  ctx.beginPath(); ctx.arc(cx + 18, y - 4, 4, 0, Math.PI * 2); ctx.fill();
  ctx.fillRect(cx + 16, y, 4, 9);
  ctx.beginPath(); ctx.moveTo(cx + 8, y + 9); ctx.lineTo(cx + 28, y - 9); ctx.stroke();
  ctx.restore();
}

function render() {
  Engine.renderWithFog(ctx, CANVAS_W, CANVAS_H, state.player, FOG_RADIUS, () => {
    Engine.drawFloors(ctx, currentFloorList(), { litColor: FLOOR_LIT });
    drawBones();
    Engine.drawTorches(ctx, MAZE.torches, { color: TORCH_COLOR });
    drawPlatesAndGates();
    Engine.drawOrb(ctx, MAZE.exit, MAZE.objectiveR, { color: MAZE.orbHaloColor, glow: true });
    drawEchoes();
    drawPlayer();
    drawGateFronts();
    drawTiger();
  }, { torches: MAZE.torches });
  drawThroughFog();
  drawHud();
}

Tiger.preload();
respawn();

// `?dev` -- inspection hooks only; nothing here is part of the game.
if (/[?&]dev\b/.test(location.search)) window.__echoDebug = { state, echo, forgetEchoes };

Engine.startLoop(update, render);
