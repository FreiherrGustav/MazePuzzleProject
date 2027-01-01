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

const echo = Echo.create({ maxEchoes: MAZE.maxEchoes });

const state = {
  phase: "playing", // playing -> eaten | crushed -> playing ; playing -> won
  player: { x: MAZE.start.x, y: MAZE.start.y },
  tiger: null,
  holeOpen: false,  // smashed, this life
  pathOpen: false,  // the hidden path, this life
  weight: {}, open: {}, pressed: {},
  timer: 0, refused: 0, accum: 0, now: 0,
  wantsAnvil: false, // E waits here for the next world step (some frames have none)
};

// A new life resets the whole world, floor included.
function respawn() {
  Object.assign(state.player, MAZE.start);
  state.phase = "playing";
  state.holeOpen = false;
  state.pathOpen = false;
  state.weight = {}; state.open = {}; state.pressed = {};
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
    if (prey) { t.mode = "waking"; t.t = 0; t.prey = prey; }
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
    if (e.echo.kind === "anvil") {
      SFX.clang();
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
    SFX.gateMove(true);
  }
  for (const pl of MAZE.plates) {
    const pressed = near(state.player, pl) || bodies.some((b) => near(b, pl));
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

function useStairs() {
  const p = state.player;
  if (state.holeOpen && Math.hypot(p.x - MAZE.crack.x, p.y - MAZE.crack.y) < MAZE.crack.hole) {
    Object.assign(p, { x: MAZE.landing.x, y: MAZE.landing.y });
    SFX.fall();
  } else if (near(p, MAZE.ladder)) {
    Object.assign(p, MAZE.ladderTop);
    SFX.fall();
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
    if (state.phase === "crushed" && was < IMPACT_AT && state.timer >= IMPACT_AT) SFX.clang();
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
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.fillStyle = color || "#6f7482";
  ctx.beginPath();
  [[-24, -26], [16, -26], [16, -18], [7, -15], [6, -7], [13, -4], [13, 0], [-13, 0], [-13, -4], [-6, -7], [-7, -15], [-13, -18]]
    .forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawFeatures() {
  ctx.save();
  // bones in the den
  ctx.strokeStyle = "rgba(225,220,200,0.45)";
  ctx.lineWidth = 3;
  MAZE.bones.forEach(([x, y], i) => {
    const dx = Math.cos(i * 1.9) * 8, dy = Math.sin(i * 1.9) * 8;
    ctx.beginPath(); ctx.moveTo(x - dx, y - dy); ctx.lineTo(x + dx, y + dy); ctx.stroke();
  });
  // the crack, and what is left of it
  const c = MAZE.crack;
  if (state.holeOpen) disc(c.x, c.y, c.hole, "#000");
  else {
    ctx.strokeStyle = "rgba(0,0,0,0.75)";
    ctx.lineWidth = 2;
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9;
      ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(c.x + Math.cos(a) * 16, c.y + Math.sin(a) * 16);
      ctx.lineTo(c.x + Math.cos(a + 0.3) * 32, c.y + Math.sin(a + 0.3) * 32); ctx.stroke();
    }
  }
  // the rope the anvil hangs from
  ctx.strokeStyle = "#8a7a55";
  ctx.beginPath(); ctx.moveTo(c.x, 250); ctx.lineTo(c.x, c.y - 96); ctx.stroke();
  drawAnvil(c.x, c.y - 70, 0.9);
  // a carving by the crack: an anvil above, a gap below
  drawAnvil(975, 410, 0.45, "#a89c82");
  disc(975, 428, 7, "#000");
  // light under the hole, and the ladder back up
  disc(MAZE.landing.x, MAZE.landing.y, MAZE.landing.r, "rgba(220,210,120,0.08)");
  ctx.strokeStyle = "#8a7a55";
  ctx.lineWidth = 3;
  const l = MAZE.ladder;
  for (const side of [-12, 12]) { ctx.beginPath(); ctx.moveTo(l.x + side, l.y - 40); ctx.lineTo(l.x + side, l.y + 24); ctx.stroke(); }
  for (let y = l.y - 30; y <= l.y + 20; y += 12) { ctx.beginPath(); ctx.moveTo(l.x - 12, y); ctx.lineTo(l.x + 12, y); ctx.stroke(); }

  // the unmarked stone: barely there until it is found
  const u = MAZE.secret;
  disc(u.x, u.y, u.r, state.pathOpen ? "#1f2233" : "#272b42");

  for (const pl of MAZE.plates) {
    ctx.strokeStyle = state.pressed[pl.id] ? "rgba(255,190,110,0.8)" : "#4a4e63";
    disc(pl.x, pl.y, pl.r, "#23263a");
    ctx.beginPath(); ctx.arc(pl.x, pl.y, pl.r, 0, Math.PI * 2); ctx.stroke();
    drawMark(pl.x, pl.y, pl, "#a89c82");
  }
  for (const g of MAZE.gates) {
    const rise = state.open[g.id] ? 1 : (state.weight[g.id] || 0) / GATE_RISE;
    const x0 = g.x - CORRIDOR_W / 2, h = GATE_GAP * (1 - rise);
    ctx.fillStyle = "#4a443a";
    ctx.fillRect(x0 - 6, g.y, 6, GATE_GAP);
    ctx.fillRect(x0 + CORRIDOR_W, g.y, 6, GATE_GAP);
    if (h > 0.5) { ctx.fillStyle = "#6a6256"; for (let bx = x0 + 6; bx <= x0 + CORRIDOR_W - 6; bx += 12) ctx.fillRect(bx - 1.5, g.y, 3, h); }
    drawMark(x0 - 24, g.y + 10, MAZE.plates.find((pl) => pl.id === g.plate), state.open[g.id] ? "#ffd9a0" : "#a89c82");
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
  ctx.lineWidth = 2.5;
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

function drawPlayer() {
  const p = state.player;
  if (state.phase === "eaten") { Tiger.drawEaten(ctx, p, Math.min(1, state.timer / 0.8), PLAYER_R); return; }
  if (state.phase === "crushed" && state.timer >= IMPACT_AT) return;
  ctx.save();
  ctx.translate(p.x, p.y);
  Engine.drawPlayerFigure(ctx, p, PLAYER_R, { color: "#eee", ringColor: "rgba(220,220,230,0.9)" });
  ctx.restore();
}

function drawAnvilFall() {
  if (state.phase !== "crushed") return;
  const p = state.player;
  const f = Math.max(0, (IMPACT_AT - state.timer) / IMPACT_AT);
  drawAnvil(p.x, p.y + 18 - 170 * f * f, 1.1);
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
  for (const e of liveEchoes()) disc(e.x, e.y, 5, `rgba(${ECHO_RGB},0.35)`);
  const t = state.tiger;
  if (isSleeping(t)) {
    ctx.fillStyle = "#cfe0ff";
    for (let i = 0; i < 3; i++) {
      const ph = (state.now / 2.2 + i / 3) % 1;
      ctx.globalAlpha = 0.6 * Math.sin(ph * Math.PI);
      ctx.font = `bold ${Math.round(10 + ph * 8)}px system-ui, sans-serif`;
      ctx.fillText("z", t.x + 8 + ph * 16, t.y - 26 - ph * 30);
    }
  } else if (t.mode !== "eating") {
    const side = Math.cos(t.facing) < 0 ? -1 : 1;
    const waking = t.mode === "waking";
    const xs = waking ? [5, 13] : [side * 6, side * 16];
    for (const dx of xs) disc(t.x + dx, t.y - (waking ? 3 : 18), 2.5, "rgba(255,190,40,0.9)");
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
  // one mote per echo held
  echo.sys.echoes.forEach((_, i) => disc(cx + 56 + i * 12, y, 4, `rgb(${ECHO_RGB})`));
  ctx.restore();
}

function render() {
  const cam = camera();
  Engine.renderWithFog(ctx, CANVAS_W, CANVAS_H, { x: state.player.x - cam.x, y: state.player.y - cam.y }, FOG_RADIUS, () => {
    ctx.save();
    ctx.translate(-cam.x, -cam.y);
    Engine.drawFloors(ctx, currentFloorList(), { litColor: FLOOR_LIT });
    for (const g of MAZE.torches) Engine.drawTorches(ctx, g.at.map(([x, y]) => ({ x, y })), { color: g.c });
    drawFeatures();
    Engine.drawOrb(ctx, MAZE.exit, MAZE.objectiveR, { color: MAZE.orbHaloColor, glow: true });
    for (const a of anvils()) drawAnvil(a.x, a.y + 18, 1.1);
    for (const e of liveEchoes()) drawEcho(e);
    drawPlayer();
    drawAnvilFall();
    drawTiger();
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
