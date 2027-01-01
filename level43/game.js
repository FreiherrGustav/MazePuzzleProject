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
const EATEN_TIME = 1.6, FALL_TIME = 2.2;
const ASK_TIME = 0.4; // stand this long on a stone to ask
const END_TIME = 1.4, IMPACT_AT = 0.75;
const DROP_TIME = 0.25; // how long the anvil is visibly falling
const HELD_BY_PLAYER = "255,190,110";
const GATE_PITCH = { g0: 0.6, lock: 1.1, porter: 1.5 }; // each gate has its own voice

const echo = Echo.create({ maxEchoes: MAZE.maxEchoes });

const state = {
  phase: "playing", // playing -> eaten | crushed -> playing ; playing -> won
  player: { x: MAZE.start.x, y: MAZE.start.y },
  tiger: null,
  holeOpen: false,  // smashed, this life
  pathOpen: false,  // the hidden path, this life
  weight: {}, open: {}, pressed: {}, byEcho: {},
  correct: 0, liars: {}, answers: {}, attended: {}, dwell: {}, unlocked: false,
  chosen: null, clues: [], entered: [], solved: false,
  timer: 0, accum: 0, now: 0,
  wantsAnvil: false, // E waits here for the next world step (some frames have none)
};

// Four different orders, one behind each door.
function rollClues() {
  const clues = [];
  while (clues.length < MAZE.doors.length) {
    const order = MAZE.signs.slice();
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    if (!clues.some((c) => c.join() === order.join())) clues.push(order);
  }
  return clues;
}

// A new life resets the whole world, floor included. The right door, the
// liars and the carvings are rolled again.
function respawn() {
  Object.assign(state.player, MAZE.start);
  state.phase = "playing";
  state.holeOpen = false;
  state.pathOpen = false;
  state.weight = {}; state.open = {}; state.pressed = {}; state.byEcho = {};
  state.correct = Math.floor(Math.random() * MAZE.doors.length);
  for (const s of MAZE.statues) state.liars[s.id] = Math.random() < 0.5;
  state.answers = {}; state.attended = {}; state.dwell = {}; state.unlocked = false;
  state.chosen = null; state.entered = []; state.solved = false;
  state.clues = rollClues();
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

function tigerFloorList() {
  return MAZE.floors.concat(MAZE.gates.filter((g) => state.open[g.id]).map(gapFloor));
}
// Until a door is taken all four mouths are open; after that, only its path.
function currentFloorList() {
  let floors = tigerFloorList().concat(MAZE.niche, MAZE.undercroft, state.pathOpen ? MAZE.path : []);
  if (state.chosen !== null) {
    const d = MAZE.doors[state.chosen];
    floors = floors.concat(d.mouth, d.rest, MAZE.hall, MAZE.exitFloors);
  } else if (state.unlocked) {
    floors = floors.concat(MAZE.doors.map((d) => d.mouth));
  }
  return floors;
}

function onGround(p) {
  const g = MAZE.ground;
  return p.x > g.x && p.x < g.x + g.w - 15 && p.y > g.y && p.y < g.y + g.h;
}

// Echoes still walking: not at their end, and not eaten.
function liveEchoes() { return echo.states().filter((e) => !e.settled && !e.echo.eaten); }
// Echoes that ended under the anvil leave it behind -- unless it went through
// the cracked floor, in which case it is holding the plate underneath.
function anvilEchoes() { return echo.states().filter((e) => e.settled && e.echo.kind === "anvil" && !e.echo.eaten); }
function anvils() { return anvilEchoes().filter((e) => !near(e, MAZE.crack)); }
function fallenAnvil() { return state.holeOpen && anvilEchoes().some((e) => near(e, MAZE.crack)); }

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
    e.echo.landedAt = state.now;
    if (e.echo.kind === "anvil") {
      SFX.clang(0.5);
      if (!e.echo.eaten && near(e, MAZE.crack)) state.holeOpen = true;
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
    const pressed = g.id === "lock" ? state.solved : !!state.pressed[g.plate];
    const w = state.weight[g.id] || 0;
    state.weight[g.id] = pressed ? Math.min(GATE_RISE, w + dt) : Math.max(0, w - dt * 3);
    const open = (pressed && state.weight[g.id] >= GATE_RISE) || (!!g.latch && !!state.open[g.id]);
    if (open !== !!state.open[g.id]) { state.open[g.id] = open; SFX.gateMove(open, GATE_PITCH[g.id]); }
  }
}

// What a statue says the NEXT one would answer. Its own lie and the other's are
// both in the chain, so the truth comes through unless exactly one of them lies.
function answerOf(s, pair) {
  const truth = pair === "test"
    ? bodies().some((b) => near(b, MAZE.testPlate))
    : MAZE.pairs[pair].includes(state.correct);
  return truth !== (state.liars[s.id] !== state.liars[s.next]);
}

// Anything with weight: the living, the walking echoes, the anvils.
function bodies() { return [state.player].concat(liveEchoes(), anvils()); }

function press(key, on) {
  if (on !== !!state.pressed[key]) { if (on) SFX.plateDown(); else SFX.plateUp(); }
  state.pressed[key] = on;
}

// A witness is heard only while someone stands on its listening plate. Only the
// living can ask: the answers change every life.
function updateStatues(dt) {
  const all = bodies();
  press("test", all.some((b) => near(b, MAZE.testPlate)));
  press("C", all.some((b) => near(b, MAZE.landing)));
  state.attended.B = !!state.pressed.B;
  state.attended.C = state.pressed.C || fallenAnvil();
  for (const s of MAZE.statues) {
    for (const stone of s.stones) {
      const key = s.id + stone.pair;
      const on = near(state.player, stone);
      press(key, on);
      const was = state.dwell[key] || 0;
      state.dwell[key] = on ? was + dt : 0;
      if (state.dwell[key] < ASK_TIME || key in state.answers) continue;
      if (!state.attended[s.next]) {
        if (was < ASK_TIME) SFX.refuse();
        continue;
      }
      state.answers[key] = answerOf(s, stone.pair);
      SFX.armSwing(state.answers[key]);
      SFX.linked();
    }
  }
  if (!state.unlocked && "Aleft" in state.answers && "Balternate" in state.answers) {
    state.unlocked = true;
    SFX.doorsOpen();
  }
}

function checkDoors() {
  if (state.chosen !== null || !state.unlocked) return;
  const i = MAZE.doors.findIndex((d) => Math.abs(state.player.x - d.x) < 30 &&
    state.player.y <= MAZE.commitLine && state.player.y > d.mouth.y);
  if (i < 0) return;
  state.chosen = i;
  SFX.plateUp();
}

// The lock takes one order, judged only when all four are in.
function updateLock(dt) {
  if (state.chosen === null || state.solved) return;
  for (const plate of MAZE.lock) {
    const key = "lock" + plate.sign;
    const on = near(state.player, plate);
    const was = state.dwell[key] || 0;
    state.dwell[key] = on ? was + dt : 0;
    if (was < ASK_TIME && state.dwell[key] >= ASK_TIME && !state.entered.includes(plate.sign)) {
      state.entered.push(plate.sign);
      SFX.plateDown();
    }
  }
  if (state.entered.length < MAZE.signs.length) return;
  if (state.entered.join() === state.clues[state.correct].join()) {
    state.solved = true;
    SFX.doorsOpen();
    return;
  }
  state.phase = "falling";
  state.timer = 0;
  Music.noteDeath();
  SFX.purr(0);
  SFX.fallWhistle();
  Engine.playFallScream();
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
  if (state.phase === "falling") {
    state.timer += dt;
    if (state.timer >= FALL_TIME) respawn();
    return;
  }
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
  updateStatues(dt);
  if (wantsAnvil && echo.sys.lifeTime > 0.5) { dropAnvil(); return; }
  checkDoors();
  updateLock(dt);
  if (state.phase === "playing") checkExit();
}

function update(dt) {
  state.now += dt;
  const forget = interact.takeBackward();
  if (interact.takeForward()) state.wantsAnvil = true;
  if (state.phase === "won") return;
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

// The test question: a figure standing on a plate.
function drawTestMark(x, y, k, color) {
  ctx.fillStyle = ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.ellipse(x, y + 6 * k, 9 * k, 3 * k, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y - 7 * k, 2.5 * k, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x, y - 4 * k); ctx.lineTo(x, y + 2 * k);
  ctx.moveTo(x - 3 * k, y + 6 * k); ctx.lineTo(x, y + 2 * k); ctx.lineTo(x + 3 * k, y + 6 * k);
  ctx.stroke();
}

// A question: four dots, one per door; the ones asked about are filled.
function drawPairMark(x, y, pair, color, gap) {
  ctx.fillStyle = ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  if (pair === "test") { drawTestMark(x, y - gap / 2, gap / 8, color); return; }
  for (let i = 0; i < 4; i++) {
    ctx.beginPath(); ctx.arc(x + (i - 1.5) * gap, y, gap * 0.32, 0, Math.PI * 2);
    if (MAZE.pairs[pair].includes(i)) ctx.fill(); else ctx.stroke();
  }
}

// Sword up for yes, down for no, half raised before any question.
function drawStatue(s) {
  const given = Object.keys(state.answers).filter((k) => k.startsWith(s.id));
  const a = state.answers[given[given.length - 1]];
  const W = 64, BASE = 36;
  ctx.save();
  ctx.translate(s.x, s.y);
  if (statueImg.complete && statueImg.naturalWidth) {
    const h = W * (statueImg.naturalHeight / statueImg.naturalWidth);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(statueImg, -W / 2, BASE - h, W, h);
    if (swordImg.complete && swordImg.naturalWidth) {
      const scale = (W / statueImg.naturalWidth) * 1.5;
      const sw = swordImg.naturalWidth * scale, sh = swordImg.naturalHeight * scale;
      ctx.translate(0, BASE - h + 178 * (W / statueImg.naturalWidth));
      ctx.rotate(a === undefined ? -0.35 : a ? Math.PI : 0);
      ctx.drawImage(swordImg, -sw / 2, 0, sw, sh);
    }
  } else {
    ctx.fillStyle = "#5a5f70";
    ctx.fillRect(-16, -8, 32, 38);
  }
  ctx.restore();
}

// Who looks at whom: a carved ring of chevrons, each stretch lighting once
// that statue has spoken.
function drawRing() {
  for (const s of MAZE.statues.filter((o) => o.next)) {
    const t = MAZE.statues.find((o) => o.id === s.next);
    const dx = t.x - s.x, dy = t.y - s.y, a = Math.atan2(dy, dx), len = Math.hypot(dx, dy);
    ctx.strokeStyle = (s.id + s.stones[0].pair) in state.answers ? `rgba(${ECHO_RGB},0.8)` : "#5a5648";
    ctx.lineWidth = 2;
    for (let d = 50; d < len - 40; d += 22) {
      ctx.save();
      ctx.translate(s.x + (dx / len) * d, s.y + (dy / len) * d);
      ctx.rotate(a);
      ctx.beginPath(); ctx.moveTo(-4, -6); ctx.lineTo(3, 0); ctx.lineTo(-4, 6); ctx.stroke();
      ctx.restore();
    }
  }
}

function drawSign(x, y, sign, r, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  if (sign === "circle") ctx.arc(x, y, r, 0, Math.PI * 2);
  else if (sign === "square") ctx.rect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7);
  else if (sign === "triangle") { ctx.moveTo(x, y - r); ctx.lineTo(x + r, y + r * 0.8); ctx.lineTo(x - r, y + r * 0.8); ctx.closePath(); }
  else { ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r); ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r); }
  ctx.stroke();
}

const statueImg = new Image();
statueImg.src = "statue.png";
const swordImg = new Image();
swordImg.src = "sword.png";

function drawPlate(spot, held) {
  ctx.fillStyle = "#23263a";
  ctx.strokeStyle = held ? "rgba(255,190,110,0.8)" : "#4a4e63";
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(spot.x, spot.y, spot.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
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
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(i * 1.9);
    ctx.beginPath(); ctx.moveTo(-8, 0); ctx.lineTo(8, 0); ctx.stroke();
    for (const ex of [-9, 9]) for (const ey of [-3, 3]) { ctx.beginPath(); ctx.arc(ex, ey, 2.5, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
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
  ctx.strokeStyle = "#8a7a55";
  ctx.lineWidth = 3;
  const l = MAZE.ladder;
  for (const side of [-12, 12]) { ctx.beginPath(); ctx.moveTo(l.x + side, l.y - 40); ctx.lineTo(l.x + side, l.y + 24); ctx.stroke(); }
  for (let y = l.y - 30; y <= l.y + 20; y += 12) { ctx.beginPath(); ctx.moveTo(l.x - 12, y); ctx.lineTo(l.x + 12, y); ctx.stroke(); }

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
    drawMark(pl.x, pl.y, pl, "#a89c82");
  }
  for (const g of MAZE.gates) {
    const rise = state.open[g.id] ? 1 : (state.weight[g.id] || 0) / GATE_RISE;
    const h = GATE_GAP * (1 - rise), half = CORRIDOR_W / 2, lit = state.open[g.id] ? "#ffd9a0" : "#a89c82";
    ctx.save();
    // a sideways gate is the same gate, turned
    if (g.across) { ctx.translate(g.x + GATE_GAP, g.y); ctx.rotate(Math.PI / 2); }
    else ctx.translate(g.x, g.y);
    ctx.fillStyle = "#4a443a";
    ctx.fillRect(-half - 6, 0, 6, GATE_GAP);
    ctx.fillRect(half, 0, 6, GATE_GAP);
    if (h > 0.5) {
      ctx.fillStyle = "#17171d";
      ctx.fillRect(-half, 0, CORRIDOR_W, h);
      ctx.strokeStyle = "#6a6256";
      ctx.lineWidth = 3;
      for (let bx = -half + 6; bx <= half - 6; bx += 12) { ctx.beginPath(); ctx.moveTo(bx, 0); ctx.lineTo(bx, h); ctx.stroke(); }
    }
    ctx.restore();
    const mx = g.across ? g.x + 10 : g.x - half - 24, my = g.across ? g.y - half - 16 : g.y + 10;
    if (g.id === "lock") drawSign(mx, my, "circle", 6, lit);
    else drawMark(mx, my, MAZE.plates.find((pl) => pl.id === g.plate), lit);
  }

  // the witnesses: who speaks for whom, their stones, the test plate
  drawRing();
  const t = MAZE.testPlate;
  drawPlate(t, state.pressed.test);
  ctx.strokeStyle = "#a89c82";
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(t.x, t.y, t.r + 6, 0, Math.PI * 2); ctx.stroke();
  drawTestMark(t.x, t.y, 1.3, "#a89c82");
  drawPlate(MAZE.landing, state.attended.C);
  drawPips(MAZE.landing.x, MAZE.landing.y, 3, "#a89c82");
  for (const s of MAZE.statues) {
    for (const stone of s.stones) {
      drawPlate(stone, state.pressed[s.id + stone.pair]);
      drawPairMark(stone.x, stone.y, stone.pair, "#a89c82", 7);
    }
  }

  // bars across whichever doorways are shut
  ctx.strokeStyle = "#6a6256";
  ctx.lineWidth = 3;
  MAZE.doors.forEach((d, n) => {
    if (state.chosen === null ? state.unlocked : state.chosen === n) return;
    for (let bx = d.x - 24; bx <= d.x + 24; bx += 12) {
      ctx.beginPath(); ctx.moveTo(bx, MAZE.barY - 14); ctx.lineTo(bx, MAZE.barY + 8); ctx.stroke();
    }
  });
  if (state.chosen !== null) {
    const c = MAZE.doors[state.chosen].carving;
    ctx.fillStyle = "#1c1e2e";
    ctx.fillRect(c.x - 50, c.y - 16, 100, 32);
    state.clues[state.chosen].forEach((sign, i) => drawSign(c.x + (i - 1.5) * 23, c.y, sign, 8, "#d8c9a0"));
  }
  for (const plate of MAZE.lock) {
    const down = state.entered.includes(plate.sign);
    drawPlate(plate, down);
    drawSign(plate.x, plate.y, plate.sign, 10, down ? "#ffd9a0" : "#a89c82");
  }
  for (let i = 0; i < MAZE.signs.length; i++) disc(2136 + i * 16, 62, 4, i < state.entered.length ? "#ffd9a0" : "#3a3d4d");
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

function drawFalling() {
  const p = state.player, f = Math.min(1, state.timer / 1.1);
  disc(p.x, p.y, PLAYER_R * (1.5 + f * 3), "#000");
  const shrink = Math.max(0.02, 1 - f);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(f * 10);
  ctx.scale(shrink, shrink);
  ctx.globalAlpha = Math.max(0, 1 - f * 1.2);
  Engine.drawPlayerFigure(ctx, { x: 0, y: 0 }, PLAYER_R, { color: "#eee", ringColor: "rgba(220,220,230,0.9)" });
  ctx.restore();
}

// The player, and what happens to them.
function drawPlayer() {
  const p = state.player;
  if (state.phase === "falling") { drawFalling(); return; }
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
  drawWitnesses();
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

// What each witness has said, and who is heard.
function drawWitnesses() {
  for (const s of MAZE.statues) {
    if (state.attended[s.id]) {
      const g = ctx.createRadialGradient(s.x, s.y - 20, 0, s.x, s.y - 20, 46);
      g.addColorStop(0, `rgba(${ECHO_RGB},0.35)`);
      g.addColorStop(1, `rgba(${ECHO_RGB},0)`);
      disc(s.x, s.y - 20, 46, g);
    }
    // its two answers side by side: the question, then tick or cross
    s.stones.forEach((stone, i) => {
      const a = state.answers[s.id + stone.pair];
      if (a === undefined) return;
      const color = `rgb(${ECHO_RGB})`, x = s.x + (i ? 24 : -24), y = s.y - 88;
      drawPairMark(x, y, stone.pair, color, 10);
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      if (a) { ctx.moveTo(x - 9, y + 16); ctx.lineTo(x - 2, y + 23); ctx.lineTo(x + 10, y + 10); }
      else { ctx.moveTo(x - 8, y + 10); ctx.lineTo(x + 8, y + 24); ctx.moveTo(x + 8, y + 10); ctx.lineTo(x - 8, y + 24); }
      ctx.stroke();
    });
  }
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
  const shake = 0;
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = "13px system-ui, sans-serif";
  ctx.lineWidth = 1.5;
  ctx.globalAlpha = 0.75;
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
    Engine.drawFloors(ctx, currentFloorList(), { litColor: FLOOR_LIT });
    for (const g of MAZE.torches) Engine.drawTorches(ctx, g.at.map(([x, y]) => ({ x, y })), { color: g.c });
    drawFeatures();
    for (const s of MAZE.statues) { drawStatue(s); drawPips(s.x, s.y + 48, s.n, "#a89c82"); }
    Engine.drawOrb(ctx, MAZE.exit, MAZE.objectiveR, { color: MAZE.orbHaloColor, glow: true });
    drawEchoAnvils();
    for (const e of liveEchoes()) drawEcho(e);
    drawPlayer();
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
