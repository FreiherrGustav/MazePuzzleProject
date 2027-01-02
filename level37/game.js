"use strict";

const CANVAS_W = 900, CANVAS_H = 650;
const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;
const FOG_RADIUS = 130;
const FLOOR_LIT = "#2c3049";
const ECHO_RGB = "150,190,255";
const STEP = 1 / 60; // fixed steps, so replays meet the same world

const WAKE_TIME = 0.9, EYES_OPEN = 0.5;
const CHARGE_SPEED = MAX_SPEED * 1.4, WALK_SPEED = 110;
const EAT_TIME = 3, NAP_TIME = 8; // longer than 36/37: the distances are bigger
const TIGER_R = 22;
const CATCH_DIST = (TIGER_R + PLAYER_R) * 0.8;
const GATE_RISE = 0.6;
const EATEN_TIME = 1.6;
const END_TIME = 1.4, IMPACT_AT = 0.75;
const DROP_TIME = 0.25; // how long the anvil is visibly falling
const HELD_BY_PLAYER = "255,190,110";
const GATE_PITCH = { g0: 0.6, g1: 0.8, g2: 1.1, g3: 1.5 }; // each gate has its own voice

const echo = Echo.create({ maxEchoes: MAZE.maxEchoes });

const state = {
  phase: "playing", // playing -> eaten | crushed -> playing ; playing -> won
  player: { x: MAZE.start.x, y: MAZE.start.y },
  tiger: null,
  holeOpen: false,  // smashed, this life
  pathOpen: false,  // the hidden path, this life
  weight: {}, open: {}, pressed: {}, byEcho: {},
  timer: 0, refused: 0, accum: 0, now: 0,
  wantsAnvil: false, // E waits here for the next world step (some frames have none)
};

// A new life resets the whole world, floor included.
function respawn() {
  // counted while the phase still says how the life ended
  if (state.phase === "eaten") { Music.noteDeath(); Music.setIntense(false); }
  Object.assign(state.player, MAZE.start);
  state.phase = "playing";
  state.holeOpen = false;
  state.pathOpen = false;
  state.weight = {}; state.open = {}; state.pressed = {}; state.byEcho = {};
  state.timer = 0; state.accum = 0; state.wantsAnvil = false;
  const h = MAZE.tigerHome;
  state.tiger = { x: h.x, y: h.y, mode: "asleep", t: 0, prey: null, facing: 0, runPhase: 0, r: TIGER_R };
  echo.beginLife(MAZE.start.x, MAZE.start.y);
  for (const e of echo.sys.echoes) { e.eaten = false; e.landed = false; }
}

// Q lets go of the newest echo only: earlier work survives a botched life.
function forgetNewest() {
  echo.sys.echoes.pop();
  respawn();
  SFX.forget();
}

if (Music.holdFastTrack) Music.holdFastTrack(); // fast music: plays out, then rests (shared/music.js)

const input = Engine.initInput();
const interact = Engine.initInteract(); // E = anvil, Q = forget the newest echo
interact.setInteractUIVisible(true);
const ANVIL_ICON = '<svg width="30" height="24" viewBox="-26 -28 44 30" fill="currentColor"><path d="M-24-26H16V-18L7-15 6-7 13-4V0H-13V-4L-6-7-7-15-13-18Z"/></svg>';
if (document.querySelectorAll) {
  const btns = document.querySelectorAll(".interact-btn");
  if (btns.length === 2) { btns[0].textContent = "\u21BA"; btns[1].innerHTML = ANVIL_ICON; }
}

function unlockAudio() { SFX.start(); Music.start(); Engine.initIdleVoice("../Sounds/"); }
window.addEventListener("pointerdown", unlockAudio, { once: true });
window.addEventListener("keydown", unlockAudio, { once: true });
Engine.wireWinButtons();

// ============================================================================
// Places
// ============================================================================

const near = (a, spot) => Math.hypot(a.x - spot.x, a.y - spot.y) < spot.r;
const newestEcho = () => echo.sys.echoes[echo.sys.echoes.length - 1];

// The anvil hangs over the cracked floor, and can follow you down the hole.
function anvilReaches(p) { return near(p, MAZE.crack) || near(p, MAZE.landing); }

function tigerFloorList() {
  return MAZE.floors.concat(MAZE.gates.filter((g) => state.open[g.id]).map(gapFloor));
}
function currentFloorList() { return tigerFloorList().concat(MAZE.niche, MAZE.undercroft, state.pathOpen ? MAZE.path : []); }

function onGround(p) {
  const g = MAZE.ground;
  return p.x > g.x && p.x < g.x + g.w - 15 && p.y > g.y && p.y < g.y + g.h;
}

// Echoes still walking: not at their end, and not eaten.
function liveEchoes() { return echo.states().filter((e) => !e.settled && !e.echo.eaten); }
// Echoes that ended under the anvil leave it behind -- unless it went through
// the cracked floor.
function anvils() { return echo.states().filter((e) => e.settled && e.echo.kind === "anvil" && !near(e, MAZE.crack)); }

// ============================================================================
// Tiger
// ============================================================================

function findPrey() {
  for (const e of liveEchoes()) if (onGround(e)) return e.echo;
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
  const nx = t.x + (dx / d) * step, ny = t.y + (dy / d) * step;
  const res = floors ? Engine.resolveFloor(nx, ny, floors, 13) : { x: nx, y: ny };
  t.x = res.x; t.y = res.y;
  t.facing = Math.atan2(dy, dx);
  t.runPhase += dt * (speed > 200 ? 14 : 7);
  return false;
}
function startMeal(x, y) {
  Object.assign(state.tiger, { x, y, mode: "eating", t: 0, prey: null });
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
    if (!p || !onGround(p)) { t.mode = "asleep"; t.prey = null; }
    else {
      t.facing = Math.atan2(p.y - t.y, p.x - t.x);
      if (t.t >= EYES_OPEN && t.t - dt < EYES_OPEN) SFX.roar();
      if (t.t >= WAKE_TIME) { t.mode = "charging"; t.t = 0; if (t.prey === "player") SFX.scream(); }
    }
  } else if (t.mode === "charging") {
    const p = preyPosition(t.prey);
    if (p) moveTiger(p.x, p.y, CHARGE_SPEED, dt, tigerFloorList());
    const caught = p && Math.hypot(p.x - t.x, p.y - t.y) < CATCH_DIST;
    if (caught && t.prey === "player") {
      echo.commitDeath(state.player.x, state.player.y);
      newestEcho().kind = "tiger";
      if (typeof Stats !== "undefined") Stats.recordTigerCatch();
      Music.setIntense(true);
      state.phase = "eaten";
      state.timer = 0;
      startMeal(state.player.x, state.player.y);
    } else if (caught) { t.prey.eaten = true; startMeal(p.x, p.y); }
    else if (!p) { t.mode = "returning"; t.prey = null; } // it got away for good
  } else if (t.mode === "eating") {
    if (t.t >= EAT_TIME) { t.mode = "napping"; t.t = 0; SFX.burp(); }
  } else if (t.mode === "napping") {
    if (t.t >= NAP_TIME) { t.mode = "returning"; t.t = 0; }
  } else if (t.mode === "returning") {
    const h = MAZE.tigerHome;
    if (moveTiger(h.x, h.y, WALK_SPEED, dt, null)) { t.mode = "asleep"; t.t = 0; }
  }
}

// ============================================================================
// The world
// ============================================================================

// Each echo's end happens again, on schedule: the anvil falls, or the tiger
// (if it is not busy) has its meal.
function finishEchoes() {
  const t = state.tiger;
  for (const e of echo.states()) {
    if (!e.settled || e.echo.landed) continue;
    e.echo.landed = true;
    e.echo.landedAt = state.now;
    if (e.echo.kind === "anvil") {
      SFX.clang(0.5);
      if (near(e, MAZE.crack)) state.holeOpen = true;
    } else if (!e.echo.eaten && (t.mode === "asleep" || ((t.mode === "waking" || t.mode === "charging") && t.prey === e.echo))) {
      startMeal(e.x, e.y);
    }
  }
}

function updateGates(dt) {
  const bodies = liveEchoes().concat(anvils());
  if (!state.pathOpen && (near(state.player, MAZE.secret) || bodies.some((b) => near(b, MAZE.secret)))) {
    state.pathOpen = true;
    SFX.plateDown();
    SFX.gateMove(true, 0.5);
  }
  for (const pl of MAZE.plates) {
    const pressed = near(state.player, pl) || bodies.some((b) => near(b, pl));
    if (pressed !== !!state.pressed[pl.id]) { if (pressed) SFX.plateDown(); else SFX.plateUp(); }
    state.pressed[pl.id] = pressed;
    state.byEcho[pl.id] = bodies.some((b) => near(b, pl));
  }
  for (const g of MAZE.gates) {
    const pressed = state.pressed[g.plate];
    const w = state.weight[g.id] || 0;
    state.weight[g.id] = pressed ? Math.min(GATE_RISE, w + dt) : Math.max(0, w - dt * 3);
    const open = (pressed && state.weight[g.id] >= GATE_RISE) || (!!g.latch && !!state.open[g.id]);
    if (open !== !!state.open[g.id]) { state.open[g.id] = open; SFX.gateMove(open, GATE_PITCH[g.id]); }
  }
}

function useStairs() {
  const p = state.player;
  if (state.holeOpen && Math.hypot(p.x - MAZE.crack.x, p.y - MAZE.crack.y) < MAZE.crack.hole) {
    Object.assign(p, { x: MAZE.landing.x, y: MAZE.landing.y });
    SFX.fallWhistle();
    Engine.playFallScream();
  } else if (near(p, MAZE.ladder)) {
    Object.assign(p, MAZE.ladderTop);
    Engine.playStoneStep();
  }
}

function dropAnvil() {
  if (!anvilReaches(state.player)) { state.refused = 0.5; SFX.refuse(); return; }
  echo.commitDeath(state.player.x, state.player.y);
  newestEcho().kind = "anvil";
  state.phase = "crushed";
  state.timer = 0;
  SFX.whistle(IMPACT_AT);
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

function worldStep(dt) {
  const wantsAnvil = state.wantsAnvil;
  state.wantsAnvil = false;
  if (state.phase === "eaten" || state.phase === "crushed") {
    const was = state.timer;
    state.timer += dt;
    if (state.phase === "crushed" && was < IMPACT_AT && state.timer >= IMPACT_AT) SFX.clang(1);
    if (state.timer >= (state.phase === "eaten" ? EATEN_TIME : END_TIME)) respawn();
    return;
  }
  const v = input.getMoveVec();
  Object.assign(state.player, Engine.resolveFloor(
    state.player.x + v.x * MAX_SPEED * dt, state.player.y + v.y * MAX_SPEED * dt, currentFloorList(), PLAYER_R));
  finishEchoes();
  useStairs();
  echo.record(dt, state.player.x, state.player.y);
  echo.advance(dt);
  updateTiger(dt);
  if (state.phase !== "playing") return;
  updateGates(dt);
  if (wantsAnvil && echo.sys.lifeTime > 0.5) { dropAnvil(); return; }
  checkExit();
}

function update(dt) {
  state.now += dt;
  const forget = interact.takeBackward();
  if (interact.takeForward()) state.wantsAnvil = true;
  if (state.phase === "won") return;
  state.refused = Math.max(0, state.refused - dt);
  if (forget && state.phase === "playing") { forgetNewest(); return; }
  state.accum += dt;
  while (state.accum >= STEP - 1e-9 && state.phase !== "won") {
    state.accum -= STEP;
    worldStep(STEP);
  }
  const t = state.tiger;
  SFX.purr(isSleeping(t) ? Math.max(0, 1 - Math.hypot(t.x - state.player.x, t.y - state.player.y) / 600) : 0);
}

// ============================================================================
// Render (world coordinates under a camera that follows the player)
// ============================================================================

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

function camera() {
  const clamp = (v, max) => Math.max(0, Math.min(v, max));
  return {
    x: clamp(state.player.x - CANVAS_W / 2, MAZE.world.w - CANVAS_W),
    y: clamp(state.player.y - CANVAS_H / 2, MAZE.world.h - CANVAS_H),
  };
}

function disc(x, y, r, fill) { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }

function drawPips(x, y, n, color) {
  ctx.fillStyle = color;
  for (let i = 0; i < n; i++) ctx.fillRect(x + (i - (n - 1) / 2) * 7 - 1.5, y - 6, 3, 12);
}

// Plates and gates are paired by count, or by the anvil mark.
function drawMark(x, y, plate, color) {
  if (plate.mark === "anvil") drawAnvil(x, y + 6, 0.4, color);
  else drawPips(x, y, plate.n, color);
}

function drawAnvil(x, y, scale, color) {
  // flat colour means an icon or a carving; otherwise it is the real thing
  if (!color && Sprites.anvil(ctx, x, y, scale)) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.fillStyle = color || "#6f7482";
  ctx.beginPath();
  [[-24, -26], [16, -26], [16, -18], [7, -15], [6, -7], [13, -4], [13, 0], [-13, 0], [-13, -4], [-6, -7], [-7, -15], [-13, -18]]
    .forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.22)";
  ctx.fillRect(-22, -26, 38, 2);
  ctx.restore();
}

function drawFeatures() {
  ctx.save();
  // bones in the den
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
  // the crack, and what is left of it
  const c = MAZE.crack;
  if (state.holeOpen) { if (!Sprites.hole(ctx, c.x, c.y, c.hole)) disc(c.x, c.y, c.hole, "#000"); }
  else if (!Sprites.crack(ctx, c.x, c.y)) {
    ctx.strokeStyle = "rgba(0,0,0,0.75)";
    ctx.lineWidth = 2;
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9;
      ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(c.x + Math.cos(a) * 16, c.y + Math.sin(a) * 16);
      ctx.lineTo(c.x + Math.cos(a + 0.3) * 32, c.y + Math.sin(a + 0.3) * 32); ctx.stroke();
    }
  }
  // the anvil, swaying on its rope
  const sway = c.x + Math.sin(state.now * 1.3) * 3;
  ctx.strokeStyle = "#8a7a55";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(c.x, 250); ctx.lineTo(sway, c.y - 94); ctx.stroke();
  drawAnvil(sway, c.y - 70, 0.9);
  // a carving by the crack: an anvil above, a gap below
  drawAnvil(975, 410, 0.45, "#a89c82");
  disc(975, 428, 7, "#000");
  // light under the hole, and the ladder back up
  disc(MAZE.landing.x, MAZE.landing.y, MAZE.landing.r, "rgba(220,210,120,0.08)");
  if (!Sprites.ladder(ctx, MAZE.ladder.x, MAZE.ladder.y)) {
    ctx.strokeStyle = "#8a7a55";
    ctx.lineWidth = 3;
    const l = MAZE.ladder;
    for (const side of [-12, 12]) { ctx.beginPath(); ctx.moveTo(l.x + side, l.y - 40); ctx.lineTo(l.x + side, l.y + 24); ctx.stroke(); }
    for (let y = l.y - 30; y <= l.y + 20; y += 12) { ctx.beginPath(); ctx.moveTo(l.x - 12, y); ctx.lineTo(l.x + 12, y); ctx.stroke(); }
  }

  // the unmarked stone: barely there until it is found
  const u = MAZE.secret;
  disc(u.x, u.y, u.r, state.pathOpen ? "#1f2233" : "#272b42");

  for (const pl of MAZE.plates) {
    const held = state.pressed[pl.id];
    ctx.fillStyle = "#23263a";
    ctx.strokeStyle = held ? `rgba(${state.byEcho[pl.id] ? ECHO_RGB : HELD_BY_PLAYER},0.8)` : "#4a4e63";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(pl.x, pl.y, pl.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    disc(pl.x, pl.y, pl.r - (held ? 9 : 6), held ? "#15172a" : "#34384f");
    Sprites.plate(ctx, pl.x, pl.y, pl.r, held, held && `rgba(${state.byEcho[pl.id] ? ECHO_RGB : HELD_BY_PLAYER},0.8)`);
    drawMark(pl.x, pl.y, pl, "#a89c82");
  }
  ctx.restore();
}

// A gate stands behind you once you are below it, and in front while you are
// above it (or inside it).
function drawGates(front) {
  for (const g of [...MAZE.gates].sort((a, b) => a.y - b.y)) {
    const base = g.y + GATE_GAP;
    if ((state.player.y < base) !== front) continue;
    const rise = state.open[g.id] ? 1 : (state.weight[g.id] || 0) / GATE_RISE;
    const drawn = Sprites.gate(ctx, g.x, base, rise);
    if (!drawn) drawBars(g, rise);
    drawMark(g.x - (drawn ? 62 : CORRIDOR_W / 2 + 24), g.y + 10, MAZE.plates.find((pl) => pl.id === g.plate), state.open[g.id] ? "#ffd9a0" : "#a89c82");
  }
}

// Line-drawn fallback while the art loads.
function drawBars(g, rise) {
  const x0 = g.x - CORRIDOR_W / 2, h = GATE_GAP * (1 - rise);
  ctx.save();
  ctx.fillStyle = "#4a443a";
  ctx.fillRect(x0 - 6, g.y, 6, GATE_GAP);
  ctx.fillRect(x0 + CORRIDOR_W, g.y, 6, GATE_GAP);
  if (h > 0.5) {
    ctx.fillStyle = "#17171d";
    ctx.fillRect(x0, g.y, CORRIDOR_W, h);
    ctx.strokeStyle = "#6a6256";
    ctx.lineWidth = 3;
    for (let bx = x0 + 6; bx <= x0 + CORRIDOR_W - 6; bx += 12) { ctx.beginPath(); ctx.moveTo(bx, g.y); ctx.lineTo(bx, g.y + h); ctx.stroke(); }
  }
  ctx.restore();
}

function isSleeping(t) { return t.mode === "asleep" || t.mode === "napping" || (t.mode === "waking" && t.t < EYES_OPEN); }

function drawTiger() {
  const t = state.tiger;
  if (isSleeping(t) || t.mode === "waking") { Tiger.drawSleeping(ctx, t, state.now); return; }
  Tiger.draw(ctx, { x: t.x, y: t.y, r: t.r, facing: t.facing, runPhase: t.runPhase, chasing: t.mode !== "eating", caught: false },
    t.mode === "eating" ? (t.t % 0.6) / 0.6 : 0);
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

// A falling anvil: its shadow, then the anvil itself, then dust. `t` is
// seconds until impact (negative once landed), `lead` how long the shadow grows.
function drawDrop(x, y, t, lead) {
  const f = Math.max(0, Math.min(1, 1 - t / lead));
  ctx.save();
  ctx.fillStyle = `rgba(0,0,0,${0.25 + 0.4 * f})`;
  ctx.beginPath(); ctx.ellipse(x, y + 16, 6 + 22 * f, 3 + 6 * f, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  if (t < DROP_TIME) {
    const fall = Math.max(0, t / DROP_TIME);
    drawAnvil(x, y + 18 - 170 * fall * fall, 1.1);
  }
  if (t < 0 && t > -0.35) {
    ctx.save();
    ctx.fillStyle = `rgba(190,180,160,${0.6 * (1 + t / 0.35)})`;
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        ctx.beginPath(); ctx.arc(x + side * (20 - t * 90 + i * 8), y + 16 - i * 4, 4 - i, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  }
}

// An echo's anvil falls again on schedule. One that hits the cracked floor
// goes straight through.
function drawEchoAnvils() {
  for (const e of echo.states()) {
    if (!e.settled || e.echo.kind !== "anvil") continue;
    const since = state.now - (e.echo.landedAt || 0);
    if (near(e, MAZE.crack) && since > 0.35) continue;
    drawDrop(e.x, e.y, DROP_TIME - since, DROP_TIME);
  }
}

// The player, and what happens to them.
function drawPlayer() {
  const p = state.player;
  if (state.phase === "eaten") { Tiger.drawEaten(ctx, p, Math.min(1, state.timer / 0.8), PLAYER_R); return; }
  const crushed = state.phase === "crushed";
  const left = IMPACT_AT - state.timer;
  if (!crushed || left > 0) {
    ctx.save();
    ctx.translate(p.x, p.y);
    Engine.drawPlayerFigure(ctx, p, PLAYER_R, { color: "#eee", ringColor: "rgba(220,220,230,0.9)" });
    ctx.restore();
    if (crushed && state.timer > 0.2) { // noticing
      ctx.save();
      ctx.fillStyle = "#ffd23f";
      ctx.font = "bold 18px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("!", p.x, p.y - 28);
      ctx.restore();
    }
  }
  if (!crushed) return;
  drawDrop(p.x, p.y, left, IMPACT_AT);
  if (left <= 0) { // two feet, twitching
    const kick = Math.sin(state.timer * 28) * 3 * Math.max(0, 1 + left * 2);
    ctx.save();
    ctx.strokeStyle = "#eee";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(p.x - 12, p.y + 16); ctx.lineTo(p.x - 24, p.y + 19 + kick);
    ctx.moveTo(p.x + 12, p.y + 16); ctx.lineTo(p.x + 24, p.y + 19 - kick);
    ctx.stroke();
    ctx.restore();
  }
}

// A faint glow from torches just past the light, in their area's own colour.
function drawTorchBleed() {
  const edge = FOG_RADIUS * 1.15, range = 90;
  for (const group of MAZE.torches) {
    const { r, g, b } = group.c;
    for (const [x, y] of group.at) {
      const d = Math.hypot(x - state.player.x, y - state.player.y);
      if (d <= edge || d > edge + range) continue;
      const a = 0.35 * Math.pow(1 - (d - edge) / range, 2);
      const grad = ctx.createRadialGradient(x, y, 0, x, y, 30);
      grad.addColorStop(0, `rgba(${r},${g},${b},${a})`);
      grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
      disc(x, y, 30, grad);
    }
  }
}

function drawThroughFog(cam) {
  ctx.save();
  ctx.translate(-cam.x, -cam.y);
  drawTorchBleed();
  for (const e of liveEchoes()) {
    const g = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, 14);
    g.addColorStop(0, `rgba(${ECHO_RGB},0.4)`);
    g.addColorStop(1, `rgba(${ECHO_RGB},0)`);
    disc(e.x, e.y, 14, g);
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
  const shake = state.refused > 0 ? Math.sin(state.refused * 60) * 4 : 0;
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = "13px system-ui, sans-serif";
  ctx.lineWidth = 1.5;
  ctx.globalAlpha = anvilReaches(state.player) ? 0.8 : 0.28;
  ctx.strokeStyle = ctx.fillStyle = "#cfd2dd";
  ctx.strokeRect(cx - 71 + shake, y - 11, 22, 22);
  ctx.fillText("E", cx - 60 + shake, y + 5);
  drawAnvil(cx - 24 + shake, y + 9, 0.7, "#cfd2dd");
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = "#cfd2dd";
  ctx.strokeRect(cx + 19, y - 11, 22, 22);
  ctx.fillText("Q", cx + 30, y + 5);
  ctx.beginPath(); ctx.arc(cx + 64, y - 4, 4, 0, Math.PI * 2); ctx.fill();
  ctx.fillRect(cx + 62, y, 4, 9);
  ctx.beginPath(); ctx.moveTo(cx + 54, y + 9); ctx.lineTo(cx + 74, y - 9); ctx.stroke();
  // one mote per echo held
  echo.sys.echoes.forEach((_, i) => disc(cx + 90 + i * 12, y, 4, `rgb(${ECHO_RGB})`));
  ctx.restore();
}

function render() {
  const cam = camera();
  Engine.renderWithFog(ctx, CANVAS_W, CANVAS_H, { x: state.player.x - cam.x, y: state.player.y - cam.y }, FOG_RADIUS, () => {
    ctx.save();
    ctx.translate(-cam.x, -cam.y);
    // the floor runs on under a shut gate, so it shows between the bars
    Engine.drawFloors(ctx, currentFloorList().concat(MAZE.gates.map(gapFloor)), { litColor: FLOOR_LIT });
    for (const g of MAZE.torches) Engine.drawTorches(ctx, g.at.map(([x, y]) => ({ x, y })), { color: g.c });
    drawFeatures();
    drawGates(false);
    Engine.drawOrb(ctx, MAZE.exit, MAZE.objectiveR, { color: MAZE.orbHaloColor, glow: true });
    drawEchoAnvils();
    for (const e of liveEchoes()) drawEcho(e);
    drawPlayer();
    drawTiger();
    drawGates(true);
    ctx.restore();
  });
  drawThroughFog(cam);
  drawHud();
}

Tiger.preload();
respawn();

// `?dev` -- inspection hooks only; nothing here is part of the game.
if (/[?&]dev\b/.test(location.search)) window.__echoDebug = { state, echo };

Engine.startLoop(update, render);
