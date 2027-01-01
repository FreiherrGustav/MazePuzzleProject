"use strict";

const CANVAS_W = 900, CANVAS_H = 650;
const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;
const FOG_RADIUS = 150;
const FLOOR_LIT = "#2c3049";
const TORCH_COLOR = { r: 255, g: 140, b: 60 };
const ECHO_RGB = "150,190,255";
const STEP = 1 / 60;
const ASK_TIME = 0.4; // stand this long on a stone to ask; walking over it asks nothing
const END_TIME = 1.4, IMPACT_AT = 0.75, DROP_TIME = 0.25, FALL_TIME = 2.2;

const echo = Echo.create({ maxEchoes: MAZE.maxEchoes });

const state = {
  phase: "playing", // playing -> ending | falling -> playing ; playing -> won
  player: { x: MAZE.start.x, y: MAZE.start.y },
  correct: 0,        // which door, this life
  liars: {},         // statue id -> does it lie, this life
  answers: {},       // statue id + pair -> yes (bool), once it has spoken
  attended: {},      // statue id -> someone stands before it
  pressed: {},       // plate key -> bool
  dwell: {},         // stone key -> seconds someone has stood on it
  unlocked: false,
  timer: 0, accum: 0, now: 0, wantsAnvil: false,
};

// Every life: a new right door and new liars. Nothing learned carries over
// except how to ask.
function respawn() {
  Object.assign(state.player, MAZE.start);
  state.phase = "playing";
  state.correct = Math.floor(Math.random() * MAZE.doors.length);
  for (const s of MAZE.statues) state.liars[s.id] = Math.random() < 0.5;
  state.answers = {}; state.attended = {}; state.pressed = {}; state.dwell = {};
  state.unlocked = false;
  state.timer = 0; state.accum = 0; state.wantsAnvil = false;
  echo.beginLife(MAZE.start.x, MAZE.start.y);
  for (const e of echo.sys.echoes) e.landed = false;
}

function forgetEchoes() { echo.clear(); respawn(); SFX.forget(); }

const input = Engine.initInput();
const interact = Engine.initInteract(); // E = anvil, Q = forget the echoes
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
// The riddle
// ============================================================================

const near = (a, spot) => Math.hypot(a.x - spot.x, a.y - spot.y) < spot.r;

// What a statue says the NEXT one would answer. Its own lie and the other's are
// both in the chain, so the truth comes through unless exactly one of them lies.
function answerOf(s, pair) {
  const truth = pair === "test"
    ? bodies().some((b) => near(b, MAZE.testPlate))
    : MAZE.pairs[pair].includes(state.correct);
  return truth !== (state.liars[s.id] !== state.liars[s.next]);
}

// The player, plus each echo. A finished echo leaves its anvil behind, and
// an anvil weighs on a plate just as well.
function bodies() { return [state.player].concat(echo.states()); }

function press(key, on) {
  if (on !== !!state.pressed[key]) { if (on) SFX.plateDown(); else SFX.plateUp(); }
  state.pressed[key] = on;
}

// A statue speaks only while someone stands before the one it looks at. It
// never speaks for itself: its own word beside a borrowed one would give the
// door away without the whole ring.
function updateStatues(dt) {
  const all = bodies();
  press("test", all.some((b) => near(b, MAZE.testPlate)));
  for (const s of MAZE.statues) {
    if (!s.listen) continue;
    state.attended[s.id] = all.some((b) => near(b, s.listen));
    press(s.id, state.attended[s.id]);
  }
  for (const s of MAZE.statues) {
    for (const stone of s.stones) {
      const key = s.id + stone.pair;
      const on = all.some((b) => near(b, stone));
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
  // The doors open on the two answers about them. Testing a witness is up to you.
  if (!state.unlocked && "Aleft" in state.answers && "Balternate" in state.answers) {
    state.unlocked = true;
    SFX.doorsOpen();
  }
}

// ============================================================================
// World
// ============================================================================

function currentFloorList() {
  return MAZE.floors.concat(state.unlocked ? MAZE.doors.map((d) => d.floor) : []);
}

function resolveStatues(p) {
  for (const s of MAZE.statues) {
    const dx = p.x - s.x, dy = p.y - s.y, d = Math.hypot(dx, dy), min = MAZE.statueCollideR + PLAYER_R;
    if (d < min && d > 0.01) { p.x = s.x + (dx / d) * min; p.y = s.y + (dy / d) * min; }
  }
}

function dropAnvil() {
  echo.commitDeath(state.player.x, state.player.y);
  state.phase = "ending";
  state.timer = 0;
  SFX.whistle(IMPACT_AT);
}

// The wrong door is not a death that leaves an echo: it only ends this life.
function checkDoors() {
  if (!state.unlocked || state.player.y > MAZE.doorLine) return;
  const i = MAZE.doors.findIndex((d) => Math.abs(state.player.x - d.x) < 30);
  if (i === state.correct) {
    state.phase = "won";
    interact.setInteractUIVisible(false);
    SFX.winChime();
    Music.fadeOutAndStop();
    document.getElementById("winPanel").classList.remove("hidden");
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

function worldStep(dt) {
  const wantsAnvil = state.wantsAnvil;
  state.wantsAnvil = false;
  if (state.phase === "ending" || state.phase === "falling") {
    const was = state.timer;
    state.timer += dt;
    if (state.phase === "ending" && was < IMPACT_AT && state.timer >= IMPACT_AT) SFX.clang(1);
    if (state.timer >= (state.phase === "ending" ? END_TIME : FALL_TIME)) respawn();
    return;
  }
  const v = input.getMoveVec();
  Object.assign(state.player, Engine.resolveFloor(
    state.player.x + v.x * MAX_SPEED * dt, state.player.y + v.y * MAX_SPEED * dt, currentFloorList(), PLAYER_R));
  resolveStatues(state.player);
  echo.record(dt, state.player.x, state.player.y);
  echo.advance(dt);
  finishEchoes();
  updateStatues(dt);
  if (wantsAnvil && echo.sys.lifeTime > 0.5) { dropAnvil(); return; }
  checkDoors();
}

function update(dt) {
  state.now += dt;
  const forget = interact.takeBackward();
  if (interact.takeForward()) state.wantsAnvil = true;
  if (state.phase === "won") return;
  if (forget && state.phase === "playing") { forgetEchoes(); return; }
  state.accum += dt;
  while (state.accum >= STEP - 1e-9 && state.phase !== "won") {
    state.accum -= STEP;
    worldStep(STEP);
  }
}

// ============================================================================
// Render
// ============================================================================

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

const statueImg = new Image();
statueImg.src = "statue.png";
const swordImg = new Image();
swordImg.src = "sword.png";

function disc(x, y, r, fill) { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }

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

function drawPlate(spot, held) {
  ctx.fillStyle = "#23263a";
  ctx.strokeStyle = held ? "rgba(255,190,110,0.8)" : "#4a4e63";
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(spot.x, spot.y, spot.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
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

function drawFeatures() {
  ctx.save();
  drawRing();
  // the test plate: a double ring, marked like the stones that ask about it
  const t = MAZE.testPlate;
  drawPlate(t, state.pressed.test);
  ctx.strokeStyle = "#a89c82";
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(t.x, t.y, t.r + 6, 0, Math.PI * 2); ctx.stroke();
  drawTestMark(t.x, t.y, 1.3, "#a89c82");
  for (const s of MAZE.statues) {
    if (s.listen) drawPlate(s.listen, state.pressed[s.id]);
    for (const stone of s.stones) {
      drawPlate(stone, state.pressed[s.id + stone.pair]);
      drawPairMark(stone.x, stone.y, stone.pair, "#a89c82", 7);
    }
  }
  // bars across the doorways
  if (!state.unlocked) {
    ctx.strokeStyle = "#6a6256";
    ctx.lineWidth = 3;
    for (const d of MAZE.doors) {
      for (let bx = d.x - 24; bx <= d.x + 24; bx += 12) {
        ctx.beginPath(); ctx.moveTo(bx, MAZE.barY - 14); ctx.lineTo(bx, MAZE.barY + 8); ctx.stroke();
      }
    }
  }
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

function drawEchoes() {
  for (const e of echo.states()) {
    if (!e.settled) { drawEcho(e); continue; }
    drawDrop(e.x, e.y, DROP_TIME - (state.now - (e.echo.landedAt || 0)), DROP_TIME);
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

// Above the fog: what each statue has said, who is attended, where the echoes
// are, and -- while you fall -- which door it was.
function drawThroughFog() {
  ctx.save();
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
  for (const e of echo.states()) {
    if (e.settled) continue;
    const g = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, 14);
    g.addColorStop(0, `rgba(${ECHO_RGB},0.4)`);
    g.addColorStop(1, `rgba(${ECHO_RGB},0)`);
    disc(e.x, e.y, 14, g);
  }
  if (state.phase === "falling") {
    const d = MAZE.doors[state.correct];
    const g = ctx.createRadialGradient(d.x, 140, 0, d.x, 140, 55);
    g.addColorStop(0, "rgba(90,220,140,0.8)");
    g.addColorStop(1, "rgba(90,220,140,0)");
    disc(d.x, 140, 55, g);
  }
  ctx.restore();
}

function drawHud() {
  const y = CANVAS_H - 22, cx = CANVAS_W / 2 + 150;
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = "13px system-ui, sans-serif";
  ctx.lineWidth = 1.5;
  ctx.globalAlpha = 0.75;
  ctx.strokeStyle = ctx.fillStyle = "#cfd2dd";
  ctx.strokeRect(cx - 71, y - 11, 22, 22);
  ctx.fillText("E", cx - 60, y + 5);
  drawAnvil(cx - 24, y + 9, 0.7, "#cfd2dd");
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = "#cfd2dd";
  ctx.strokeRect(cx + 19, y - 11, 22, 22);
  ctx.fillText("Q", cx + 30, y + 5);
  ctx.beginPath(); ctx.arc(cx + 64, y - 4, 4, 0, Math.PI * 2); ctx.fill();
  ctx.fillRect(cx + 62, y, 4, 9);
  ctx.beginPath(); ctx.moveTo(cx + 54, y + 9); ctx.lineTo(cx + 74, y - 9); ctx.stroke();
  echo.sys.echoes.forEach((_, i) => disc(cx + 90 + i * 12, y, 4, `rgb(${ECHO_RGB})`));
  ctx.restore();
}

function render() {
  Engine.renderWithFog(ctx, CANVAS_W, CANVAS_H, state.player, FOG_RADIUS, () => {
    Engine.drawFloors(ctx, currentFloorList(), { litColor: FLOOR_LIT });
    Engine.drawTorches(ctx, MAZE.torches, { color: TORCH_COLOR });
    drawFeatures();
    for (const s of MAZE.statues) drawStatue(s);
    drawEchoes();
    drawPlayer();
  }, { torches: MAZE.torches });
  drawThroughFog();
  drawHud();
}

respawn();

// `?dev` -- inspection hooks only; nothing here is part of the game.
if (/[?&]dev\b/.test(location.search)) window.__echoDebug = { state, echo };

Engine.startLoop(update, render);
