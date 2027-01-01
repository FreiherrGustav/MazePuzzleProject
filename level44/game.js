// Level 44 -- "The Bell Cloister" (rough prototype). Three kinds of order.
//
//  1. Of making: each wing's latch lets the next life further round.
//  2. Of time: four bells, rung in the carved order, each soon after the last.
//     The order they ring in is not the order the echoes are made in.
//  3. Of testimony: witnesses who may lie say which of two signs comes first.
//
// An echo rings its bell on time, then leaves its weight on a listening plate.
// Signs, and who lies, are rolled each life, so those are left to the living.
"use strict";

const CANVAS_W = 900, CANVAS_H = 650;
const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;
const FOG_RADIUS = 130;
const FLOOR_LIT = "#2c3049";
const ECHO_RGB = "150,190,255";
const STEP = 1 / 60; // fixed steps, so replays meet the same world
const ASK_TIME = 0.4; // stand this long on a stone to ask
const FALL_TIME = 2.2, END_TIME = 1.4, IMPACT_AT = 0.75, DROP_TIME = 0.25;

const echo = Echo.create({ maxEchoes: MAZE.maxEchoes });

const state = {
  phase: "playing", // playing -> crushed | falling -> playing ; playing -> won
  player: { x: MAZE.start.x, y: MAZE.start.y },
  open: {},                              // gates raised this life
  rung: 0, sinceBell: 0, inBell: {}, struck: {}, // the peal
  liars: {}, order: [], answers: {}, dwell: {}, attended: {}, pressed: {},
  entered: [], solved: false,
  timer: 0, accum: 0, now: 0,
  wantsAnvil: false,
};

function shuffled(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function respawn() {
  Object.assign(state.player, MAZE.start);
  state.phase = "playing";
  state.open = {};
  state.rung = 0; state.sinceBell = 0; state.inBell = {}; state.struck = {};
  for (const s of MAZE.statues) state.liars[s.id] = Math.random() < 0.5;
  state.order = shuffled(MAZE.signs);
  state.answers = {}; state.dwell = {}; state.attended = {}; state.pressed = {};
  state.entered = []; state.solved = false;
  state.timer = 0; state.accum = 0; state.wantsAnvil = false;
  echo.beginLife(MAZE.start.x, MAZE.start.y);
  for (const e of echo.sys.echoes) e.landed = false;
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
// The world
// ============================================================================

const near = (a, spot) => Math.hypot(a.x - spot.x, a.y - spot.y) < spot.r;
const newestEcho = () => echo.sys.echoes[echo.sys.echoes.length - 1];

function liveEchoes() { return echo.states().filter((e) => !e.settled); }
function anvils() { return echo.states().filter((e) => e.settled); }
// Anything with weight: the living, the walking echoes, the anvils.
function bodies() { return [state.player].concat(liveEchoes(), anvils()); }

function currentFloorList() {
  return MAZE.floors.concat(MAZE.gates.filter((g) => state.open[g.id]).map(gapFloor));
}

function openGate(id) {
  if (state.open[id]) return;
  state.open[id] = true;
  SFX.gateMove(true, MAZE.gates.find((g) => g.id === id).pitch);
}

function press(key, on) {
  if (on !== !!state.pressed[key]) { if (on) SFX.plateDown(); else SFX.plateUp(); }
  state.pressed[key] = on;
}

// A latch stays down for the rest of the life once anyone has trodden on it.
function updateLatches() {
  const walkers = [state.player].concat(liveEchoes());
  for (const l of MAZE.latches) {
    if (!state.open[l.gate] && walkers.some((b) => near(b, l))) { SFX.plateDown(); openGate(l.gate); }
  }
}

// A bell sounds when a walker steps onto its stone. The court gate wants all
// four in the carved order, each within MAZE.peal seconds of the one before.
function updateBells(dt) {
  if (state.rung > 0 && state.rung < MAZE.peal.length) {
    state.sinceBell += dt;
    if (state.sinceBell > MAZE.pealGap) state.rung = 0;
  }
  const walkers = [["me", state.player]].concat(liveEchoes().map((e) => [e.index, e]));
  for (const b of MAZE.bells) {
    for (const [who, body] of walkers) {
      const key = b.id + ":" + who;
      const on = near(body, b);
      if (on && !state.inBell[key]) ring(b);
      state.inBell[key] = on;
    }
  }
}

function ring(bell) {
  SFX.bell(bell.freq);
  state.struck[bell.id] = state.now;
  if (state.rung >= MAZE.peal.length) return;
  if (bell.id === MAZE.peal[state.rung]) state.rung++;
  else state.rung = bell.id === MAZE.peal[0] ? 1 : 0;
  state.sinceBell = 0;
  if (state.rung === MAZE.peal.length) openGate("court");
}

// A witness speaks only while its listening plate is weighed down, and only the
// living can ask. The liar answers every question backwards, the test included.
function updateStatues(dt) {
  const all = bodies();
  for (const s of MAZE.statues) {
    const pl = MAZE.listen.find((p) => p.id === s.id);
    const held = all.some((b) => near(b, pl));
    press("listen" + s.id, held);
    state.attended[s.id] = held;
    for (const stone of s.stones) {
      const key = s.id + stone.ask;
      const on = near(state.player, stone);
      press(key, on);
      const was = state.dwell[key] || 0;
      state.dwell[key] = on ? was + dt : 0;
      if (state.dwell[key] < ASK_TIME || key in state.answers) continue;
      if (!held) { if (was < ASK_TIME) SFX.refuse(); continue; }
      state.answers[key] = answerOf(s, stone);
      SFX.armSwing(state.answers[key]);
      SFX.linked();
    }
  }
}

function answerOf(s, stone) {
  const truth = stone.ask === "test" || state.order.indexOf(stone.pair[0]) < state.order.indexOf(stone.pair[1]);
  return truth !== state.liars[s.id];
}

// The lock takes one order, judged only when all four are in.
function updateLock(dt) {
  if (state.solved) return;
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
  if (state.entered.join() === state.order.join()) {
    state.solved = true;
    openGate("lock");
    return;
  }
  state.phase = "falling";
  state.timer = 0;
  Music.noteDeath();
  SFX.fallWhistle();
  Engine.playFallScream();
}

function finishEchoes() {
  for (const e of echo.states()) {
    if (!e.settled || e.echo.landed) continue;
    e.echo.landed = true;
    e.echo.landedAt = state.now;
    SFX.clang(0.5);
  }
}

function dropAnvil() {
  echo.commitDeath(state.player.x, state.player.y);
  state.phase = "crushed";
  state.timer = 0;
  SFX.whistle(IMPACT_AT);
}

function checkExit() {
  if (Math.hypot(state.player.x - MAZE.exit.x, state.player.y - MAZE.exit.y) > MAZE.objectiveR) return;
  state.phase = "won";
  interact.setInteractUIVisible(false);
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
  if (state.phase === "crushed") {
    const was = state.timer;
    state.timer += dt;
    if (was < IMPACT_AT && state.timer >= IMPACT_AT) SFX.clang(1);
    if (state.timer >= END_TIME) respawn();
    return;
  }
  const v = input.getMoveVec();
  Object.assign(state.player, Engine.resolveFloor(
    state.player.x + v.x * MAX_SPEED * dt, state.player.y + v.y * MAX_SPEED * dt, currentFloorList(), PLAYER_R));
  finishEchoes();
  echo.record(dt, state.player.x, state.player.y);
  echo.advance(dt);
  updateLatches();
  updateBells(dt);
  updateStatues(dt);
  if (wantsAnvil && echo.sys.lifeTime > 0.5) { dropAnvil(); return; }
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

// Latches and their gates are paired by a count of diamonds; witnesses and
// their listening plates by a count of dots.
function drawDiamonds(x, y, n, color) {
  ctx.fillStyle = color;
  for (let i = 0; i < n; i++) {
    const cx = x + (i - (n - 1) / 2) * 8;
    ctx.beginPath(); ctx.moveTo(cx, y - 5); ctx.lineTo(cx + 3.5, y); ctx.lineTo(cx, y + 5); ctx.lineTo(cx - 3.5, y); ctx.fill();
  }
}
function drawDots(x, y, n, color) {
  for (let i = 0; i < n; i++) disc(x + (i - (n - 1) / 2) * 8, y, 2.8, color);
}

// A bell, its number tallied beneath it.
function drawBell(x, y, k, n, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x - 9 * k, y + 5 * k);
  ctx.quadraticCurveTo(x - 6 * k, y + 3 * k, x - 6 * k, y - 2 * k);
  ctx.arc(x, y - 2 * k, 6 * k, Math.PI, 0);
  ctx.quadraticCurveTo(x + 6 * k, y + 3 * k, x + 9 * k, y + 5 * k);
  ctx.closePath(); ctx.fill();
  disc(x, y + 7 * k, 2 * k, color);
  for (let i = 0; i < n; i++) ctx.fillRect(x + (i - (n - 1) / 2) * 4 * k - k, y + 11 * k, 2 * k, 5 * k);
}

function drawPlate(spot, held) {
  ctx.fillStyle = "#23263a";
  ctx.strokeStyle = held ? "rgba(255,190,110,0.8)" : "#4a4e63";
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(spot.x, spot.y, spot.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
}

// "Does this one come before that one?"
function drawQuestion(x, y, stone, k, color) {
  if (stone.ask === "test") { // a figure standing on the stone
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(x, y + 6 * k, 9 * k, 3 * k, 0, 0, Math.PI * 2); ctx.stroke();
    disc(x, y - 7 * k, 2.5 * k, color);
    ctx.beginPath(); ctx.moveTo(x, y - 4 * k); ctx.lineTo(x, y + 2 * k);
    ctx.moveTo(x - 3 * k, y + 6 * k); ctx.lineTo(x, y + 2 * k); ctx.lineTo(x + 3 * k, y + 6 * k); ctx.stroke();
    return;
  }
  drawSign(x - 10 * k, y, stone.pair[0], 5 * k, color);
  drawSign(x + 10 * k, y, stone.pair[1], 5 * k, color);
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(x - 2 * k, y - 3 * k); ctx.lineTo(x + 2 * k, y); ctx.lineTo(x - 2 * k, y + 3 * k); ctx.stroke();
}

function drawFeatures() {
  ctx.save();
  for (const l of MAZE.latches) {
    drawPlate(l, state.open[l.gate]);
    drawDiamonds(l.x, l.y, MAZE.gates.find((g) => g.id === l.gate).n, "#a89c82");
  }
  for (const b of MAZE.bells) {
    const since = state.now - (state.struck[b.id] ?? -9);
    drawPlate(b, since < 0.4);
    ctx.save();
    ctx.translate(b.x, b.y - 6);
    if (since < 1.5) ctx.rotate(Math.sin(since * 14) * 0.35 * (1 - since / 1.5));
    drawBell(0, 0, 1.2, b.n, since < 1.5 ? "#ffd9a0" : "#a89c82");
    ctx.restore();
  }
  for (const pl of MAZE.listen) {
    drawPlate(pl, state.attended[pl.id]);
    drawDots(pl.x, pl.y, pl.n, "#a89c82");
  }
  // the order of the peal, carved before the court
  MAZE.peal.forEach((id, i) => {
    const b = MAZE.bells.find((o) => o.id === id);
    drawBell(MAZE.carving.x + (i - 1.5) * 17, MAZE.carving.y, 0.8, b.n, i < state.rung ? "#ffd9a0" : "#d8c9a0");
  });
  for (const s of MAZE.statues) {
    for (const stone of s.stones) {
      drawPlate(stone, state.pressed[s.id + stone.ask]);
      drawQuestion(stone.x, stone.y, stone, 0.9, "#a89c82");
    }
  }
  for (const plate of MAZE.lock) {
    const down = state.entered.includes(plate.sign);
    drawPlate(plate, down);
    drawSign(plate.x, plate.y, plate.sign, 10, down ? "#ffd9a0" : "#a89c82");
  }
  ctx.restore();
}

// A gate stands behind you once you are below it, and in front while you are
// above it.
function drawGates(front) {
  for (const g of [...MAZE.gates].sort((a, b) => a.y - b.y)) {
    const base = g.y + GATE_GAP;
    if ((state.player.y < base) !== front) continue;
    const rise = state.open[g.id] ? 1 : 0;
    if (!Sprites.gate(ctx, g.x, base, rise) && !rise) {
      ctx.fillStyle = "#6a6256";
      ctx.fillRect(g.x - CORRIDOR_W / 2, g.y, CORRIDOR_W, GATE_GAP);
    }
    const color = rise ? "#ffd9a0" : "#a89c82", mx = g.x - 62, my = g.y + 10;
    if (g.id === "court") drawBell(mx, my, 0.8, 0, color);
    else if (g.id === "lock") drawSign(mx, my, "circle", 6, color);
    else drawDiamonds(mx, my, g.n, color);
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
  ctx.restore();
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

function drawEchoAnvils() {
  for (const e of echo.states()) {
    if (e.settled) drawDrop(e.x, e.y, DROP_TIME - (state.now - (e.echo.landedAt || 0)), DROP_TIME);
  }
}

// Bells carry: their sound is seen through the dark, and so is the way out.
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
  for (const b of MAZE.bells) {
    const since = state.now - (state.struck[b.id] ?? -9);
    if (since > 1.5) continue;
    ctx.strokeStyle = `rgba(255,217,160,${0.5 * (1 - since / 1.5)})`;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(b.x, b.y, 20 + since * 120, 0, Math.PI * 2); ctx.stroke();
  }
  const o = ctx.createRadialGradient(MAZE.exit.x, MAZE.exit.y, 0, MAZE.exit.x, MAZE.exit.y, 40);
  o.addColorStop(0, "rgba(90,220,140,0.35)");
  o.addColorStop(1, "rgba(90,220,140,0)");
  disc(MAZE.exit.x, MAZE.exit.y, 40, o);
  drawWitnesses();
  ctx.restore();
  drawPeal();
}

// Four lamps at the top: one for each bell caught in turn. The line beneath is
// the time left to ring the next.
function drawPeal() {
  if (state.rung === 0 || state.open.court) return; // done with, once the court opens
  const cx = CANVAS_W / 2, n = MAZE.peal.length;
  for (let i = 0; i < n; i++) disc(cx + (i - 1.5) * 18, 24, 5, i < state.rung ? "#ffd9a0" : "#3a3d4d");
  if (state.rung < n) {
    const left = 1 - state.sinceBell / MAZE.pealGap;
    ctx.fillStyle = "rgba(255,217,160,0.7)";
    ctx.fillRect(cx - 32 * left, 36, 64 * left, 3);
  }
}

// What each witness has said: the question, then tick or cross.
function drawWitnesses() {
  for (const s of MAZE.statues) {
    if (state.attended[s.id] && near(state.player, { x: s.x, y: s.y, r: 260 })) {
      const g = ctx.createRadialGradient(s.x, s.y - 20, 0, s.x, s.y - 20, 46);
      g.addColorStop(0, `rgba(${ECHO_RGB},0.35)`);
      g.addColorStop(1, `rgba(${ECHO_RGB},0)`);
      disc(s.x, s.y - 20, 46, g);
    }
    s.stones.forEach((stone, i) => {
      const a = state.answers[s.id + stone.ask];
      if (a === undefined) return;
      const color = `rgb(${ECHO_RGB})`, x = s.x + (i - 1) * 40, y = s.y - 84;
      drawQuestion(x, y, stone, 1, color);
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      if (a) { ctx.moveTo(x - 8, y + 15); ctx.lineTo(x - 2, y + 21); ctx.lineTo(x + 9, y + 9); }
      else { ctx.moveTo(x - 7, y + 9); ctx.lineTo(x + 7, y + 22); ctx.moveTo(x + 7, y + 9); ctx.lineTo(x - 7, y + 22); }
      ctx.stroke();
    });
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
    // the floor runs on under a shut gate, so it shows between the bars
    Engine.drawFloors(ctx, currentFloorList().concat(MAZE.gates.map(gapFloor)), { litColor: FLOOR_LIT });
    for (const g of MAZE.torches) Engine.drawTorches(ctx, g.at.map(([x, y]) => ({ x, y })), { color: g.c });
    drawFeatures();
    drawGates(false);
    for (const s of MAZE.statues) { drawStatue(s); drawDots(s.x, s.y + 46, s.n, "#a89c82"); }
    Engine.drawOrb(ctx, MAZE.exit, MAZE.objectiveR, { color: MAZE.orbHaloColor, glow: true });
    drawEchoAnvils();
    for (const e of liveEchoes()) drawEcho(e);
    drawPlayer();
    drawGates(true);
    ctx.restore();
  });
  drawThroughFog(cam);
  drawHud();
}

respawn();

// `?dev` -- inspection hooks only; nothing here is part of the game.
if (/[?&]dev\b/.test(location.search)) window.__echoDebug = { state, echo };

Engine.startLoop(update, render);
