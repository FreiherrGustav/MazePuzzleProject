"use strict";

// ============================================================================
// Constants
// ============================================================================

const CANVAS_W = 1000, CANVAS_H = 650;
const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;
const FOG_RADIUS = 130;

const TELL_RANGE = 55;
const TELL_DWELL_SEC = 0.6;
const TELL_STATIONARY_SPEED = 20;

const DEFLATE_TROMBONE_AT = 0.45;
const DEFLATE_RESET_AT = 1.7;

const ELECTRIFY_DURATION = 0.45;
const SECRET_WALL_BLOCK = { x: 546, y: 402, w: 28, h: 76 };
const BUTTON_FLASH_DURATION = 0.5;

const FLOOR_LIT = "#2c3049";
const TORCH_COLOR = { r: 255, g: 140, b: 60 };
const CONFETTI_COLORS = ["#ff6b6b", "#ffd166", "#ff9e4a", "#8affc1", "#c792ff"];

const FLOOR_LIST = Object.values(MAZE.floors);
const RANDOM_SCUFF_RECT_KEYS = ["aVert", "aHoriz", "aVert2", "bVert", "bHoriz", "bHoriz2"];
MAZE.scuffs = RANDOM_SCUFF_RECT_KEYS.flatMap((key) => Engine.randomScuffsForRect(MAZE.floors[key]));

const wallCenter = { x: MAZE.secretWall.x + MAZE.secretWall.w / 2, y: MAZE.secretWall.y + MAZE.secretWall.h / 2 };

// ============================================================================
// Collision
// ============================================================================

function pushOutOfBlock(px, py, r, rect) {
  const closestX = Math.max(rect.x, Math.min(px, rect.x + rect.w));
  const closestY = Math.max(rect.y, Math.min(py, rect.y + rect.h));
  let dx = px - closestX, dy = py - closestY;
  const distSq = dx * dx + dy * dy;
  if (distSq >= r * r) return { hit: false, x: px, y: py };
  let dist = Math.sqrt(distSq);
  if (dist === 0) { dx = 0; dy = -1; dist = 1; }
  const overlap = r - dist;
  return { hit: true, x: px + (dx / dist) * overlap, y: py + (dy / dist) * overlap };
}

// ============================================================================
// State
// ============================================================================

const state = {
  phase: "playing",
  player: { x: MAZE.start.x, y: MAZE.start.y },
  tellDwell: 0,
  tellSoundPlayed: false,
  deflateTimer: 0,
  deflated: false,
  confetti: [],
  // The wall stays live until BOTH buttons have been pressed -- order
  // doesn't matter, only the count.
  button1Pressed: false,
  button2Pressed: false,
  electrifyTimer: 0,
  buttonFlashTimer: 0,
  buttonFlashPos: null, // which button just flashed -- they're in different spots
};

function wallDisarmed() {
  return state.button1Pressed && state.button2Pressed;
}

// ============================================================================
// Input
// ============================================================================

const input = Engine.initInput();

function unlockAudio() { SFX.start(); Music.start(); Engine.initIdleVoice("../Sounds/"); }
window.addEventListener("pointerdown", unlockAudio, { once: true });
window.addEventListener("keydown", unlockAudio, { once: true });

Engine.wireWinButtons();

// ============================================================================
// Outcomes
// ============================================================================

function triggerFakeVictory() {
  if (state.phase !== "playing") return;
  state.phase = "fakeVictory";
  state.deflateTimer = 0;
  state.deflated = false;
  state.confetti = [];
  for (let i = 0; i < 28; i++) {
    const ang = Math.random() * Math.PI * 2;
    const speed = 60 + Math.random() * 140;
    state.confetti.push({
      x: state.player.x, y: state.player.y,
      vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed - 80,
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      life: 1, rot: Math.random() * Math.PI * 2, vrot: (Math.random() - 0.5) * 8,
    });
  }
  SFX.fanfare();
}

function updateFakeVictory(dt) {
  state.deflateTimer += dt;
  for (const p of state.confetti) {
    p.vy += 260 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.rot += p.vrot * dt;
    if (state.deflateTimer > DEFLATE_TROMBONE_AT - 0.05) p.life -= dt * 1.3;
  }
  state.confetti = state.confetti.filter((p) => p.life > 0);

  if (!state.deflated && state.deflateTimer >= DEFLATE_TROMBONE_AT) {
    SFX.sadTrombone();
    Engine.playFallScream();
    state.deflated = true;
  }

  if (state.deflateTimer >= DEFLATE_RESET_AT) {
    state.player.x = MAZE.start.x;
    state.player.y = MAZE.start.y;
    state.confetti = [];
    state.tellDwell = 0;
    state.tellSoundPlayed = false;
    state.button1Pressed = false; // full reset -- find both buttons again
    state.button2Pressed = false;
    state.electrifyTimer = 0;
    state.buttonFlashTimer = 0;
    state.phase = "playing";
  }
}

function triggerElectrify() {
  state.electrifyTimer = ELECTRIFY_DURATION;
  Engine.playElectrifyClip();
}

function triggerButton(which) {
  const key = which === 1 ? "button1Pressed" : "button2Pressed";
  if (state[key]) return; // idempotent
  state[key] = true;
  state.buttonFlashTimer = BUTTON_FLASH_DURATION;
  state.buttonFlashPos = which === 1 ? MAZE.button1 : MAZE.button2;
  SFX.buttonClick();
}

function triggerWin() {
  if (state.phase !== "playing") return;
  state.phase = "won";
  SFX.winChime();
  Music.fadeOutAndStop();
  document.getElementById("winPanel").classList.remove("hidden");
}

// ============================================================================
// Update
// ============================================================================

function update(dt) {
  if (state.phase === "fakeVictory") { updateFakeVictory(dt); return; }
  if (state.phase === "won") return;

  if (state.electrifyTimer > 0) {
    state.electrifyTimer = Math.max(0, state.electrifyTimer - dt);
    return;
  }

  const useVec = input.getMoveVec();
  let desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  let desiredY = state.player.y + useVec.y * MAX_SPEED * dt;

  if (!wallDisarmed()) {
    const blocked = pushOutOfBlock(desiredX, desiredY, PLAYER_R, SECRET_WALL_BLOCK);
    if (blocked.hit) {
      desiredX = blocked.x; desiredY = blocked.y;
      triggerElectrify();
    }
  }

  const prevX = state.player.x, prevY = state.player.y;
  const resolved = Engine.resolveFloor(desiredX, desiredY, FLOOR_LIST, PLAYER_R);
  state.player.x = resolved.x; state.player.y = resolved.y;
  const traveled = Math.hypot(state.player.x - prevX, state.player.y - prevY);
  const speed = dt > 0 ? traveled / dt : 0;

  if (!state.button1Pressed) {
    const d1 = Math.hypot(state.player.x - MAZE.button1.x, state.player.y - MAZE.button1.y);
    if (d1 < MAZE.button1.r) triggerButton(1);
  }
  if (!state.button2Pressed) {
    const d2 = Math.hypot(state.player.x - MAZE.button2.x, state.player.y - MAZE.button2.y);
    if (d2 < MAZE.button2.r) triggerButton(2);
  }
  if (state.buttonFlashTimer > 0) state.buttonFlashTimer = Math.max(0, state.buttonFlashTimer - dt);

  const distToWall = Math.hypot(state.player.x - wallCenter.x, state.player.y - wallCenter.y);
  if (distToWall < TELL_RANGE && speed < TELL_STATIONARY_SPEED) {
    state.tellDwell += dt;
  } else {
    state.tellDwell = 0;
    state.tellSoundPlayed = false;
  }
  if (state.tellDwell >= TELL_DWELL_SEC && !state.tellSoundPlayed) {
    SFX.draft();
    state.tellSoundPlayed = true;
  }

  const dFake = Math.hypot(state.player.x - MAZE.fakeExit.x, state.player.y - MAZE.fakeExit.y);
  if (dFake < MAZE.fakeExit.r) { triggerFakeVictory(); return; }

  const dReal = Math.hypot(state.player.x - MAZE.realExit.x, state.player.y - MAZE.realExit.y);
  if (dReal < MAZE.realExit.r) { triggerWin(); return; }
}

// ============================================================================
// Render
// ============================================================================

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

function drawFloors() {
  Engine.drawFloors(ctx, MAZE.floors, {
    hiddenKeys: MAZE.hiddenFloorKeys || [],
    litColor: FLOOR_LIT,
  });
}

function drawDecor() {
  Engine.drawDecor(ctx, MAZE.scuffs, MAZE.torches, { color: TORCH_COLOR });
}

function drawSecretWall() {
  const w = MAZE.secretWall;
  ctx.fillStyle = "#3a3d4d";
  ctx.strokeStyle = "#50556b";
  ctx.lineWidth = 2;
  ctx.fillRect(w.x, w.y, w.w, w.h);
  ctx.strokeRect(w.x, w.y, w.w, w.h);

  const tellProgress = Math.min(1, state.tellDwell / TELL_DWELL_SEC);
  if (tellProgress >= 1) {
    ctx.save();
    ctx.strokeStyle = "rgba(210,210,225,0.55)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(w.x + 2, w.y + 10);
    ctx.lineTo(w.x + 5, w.y + 24);
    ctx.lineTo(w.x + 2, w.y + 33);
    ctx.lineTo(w.x + 6, w.y + 48);
    ctx.lineTo(w.x + 3, w.y + 58);
    ctx.stroke();
    ctx.restore();
  }
}

function drawExits() {
  Engine.drawOrb(ctx, MAZE.fakeExit, MAZE.fakeExit.r, { color: "rgba(255,255,255,0.35)", glow: false });
  Engine.drawOrb(ctx, MAZE.realExit, MAZE.realExit.r, { color: MAZE.exitTellColor, glow: true });
}

function drawConfetti() {
  for (const p of state.confetti) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.fillStyle = state.deflateTimer > DEFLATE_TROMBONE_AT ? "#888a92" : p.color;
    ctx.fillRect(-3, -3, 6, 6);
    ctx.restore();
  }
}

function drawPlayer() {
  let sy = 1, sx = 1, jx = 0, jy = 0, fillColor = "#eee", ringColor = "rgba(220,220,230,0.9)";
  if (state.phase === "fakeVictory" && state.deflateTimer > DEFLATE_TROMBONE_AT) {
    const p = Math.min(1, (state.deflateTimer - DEFLATE_TROMBONE_AT) / (DEFLATE_RESET_AT - DEFLATE_TROMBONE_AT));
    sy = 1 - p * 0.35;
  }
  if (state.electrifyTimer > 0) {
    jx = (Math.random() - 0.5) * 6;
    jy = (Math.random() - 0.5) * 6;
    fillColor = Math.random() > 0.5 ? "#fff7c2" : "#eee";
    ringColor = "rgba(255,240,140,0.95)";
  }
  ctx.save();
  ctx.translate(state.player.x + jx, state.player.y + jy);
  ctx.scale(sx, sy);
  Engine.drawPlayerFigure(ctx, state.player, PLAYER_R, { color: fillColor, ringColor });
  ctx.restore();
}

function drawElectrify() {
  if (state.electrifyTimer <= 0) return;
  ctx.save();
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = Math.random() > 0.5 ? "rgba(255,250,180,0.9)" : "rgba(190,225,255,0.85)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    let x = state.player.x, y = state.player.y;
    ctx.moveTo(x, y);
    for (let s = 0; s < 4; s++) {
      x += (Math.random() - 0.5) * 22;
      y += (Math.random() - 0.5) * 22;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawButtonFlash() {
  if (state.buttonFlashTimer <= 0 || !state.buttonFlashPos) return;
  const p = 1 - state.buttonFlashTimer / BUTTON_FLASH_DURATION;
  const alpha = 1 - p;
  const radius = 10 + p * 34;
  ctx.save();
  ctx.strokeStyle = `rgba(255,255,255,${alpha * 0.9})`;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(state.buttonFlashPos.x, state.buttonFlashPos.y, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function render() {
  Engine.renderWithFog(ctx, CANVAS_W, CANVAS_H, state.player, FOG_RADIUS, () => {
    drawFloors();
    drawDecor();
    drawSecretWall();
    drawExits();
    drawConfetti();
    drawButtonFlash();
    drawPlayer();
    drawElectrify();
  });

  if (state.phase === "fakeVictory" && state.deflateTimer < DEFLATE_TROMBONE_AT) {
    ctx.save();
    ctx.font = "bold 28px system-ui, sans-serif";
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.textAlign = "center";
    ctx.fillText("YOU ESCAPED!", state.player.x, state.player.y - FOG_RADIUS - 16);
    ctx.restore();
  } else if (state.phase === "fakeVictory") {
    ctx.save();
    const p = Math.min(1, (state.deflateTimer - DEFLATE_TROMBONE_AT) / 0.5);
    ctx.font = `${Math.max(10, 28 - p * 18)}px system-ui, sans-serif`;
    ctx.fillStyle = `rgba(200,200,210,${0.9 - p * 0.7})`;
    ctx.textAlign = "center";
    ctx.fillText("...oh.", state.player.x, state.player.y - FOG_RADIUS - 16);
    ctx.restore();
  }
}

Engine.startLoop(update, render);
