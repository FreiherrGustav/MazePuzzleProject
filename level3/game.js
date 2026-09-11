"use strict";

// ============================================================================
// Constants
// ============================================================================

const CANVAS_W = 1000, CANVAS_H = 650;
const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;
const FOG_RADIUS = 130;

const DEFLATE_TROMBONE_AT = 0.45;
const DEFLATE_RESET_AT = 1.7;

const ELECTRIFY_DURATION = 0.45;
// Generous margin around the visual secret-wall rect, same as level 1 —
// this is now a PERMANENT blocker (see update()), not a disarmable one.
const SECRET_WALL_BLOCK = { x: 546, y: 402, w: 28, h: 76 };
const BUTTON_FLASH_DURATION = 0.5;

const FLOOR_LIT = "#2c3049"; // every visible floor, uniform -- see level1's fix note
const TORCH_COLOR = { r: 255, g: 140, b: 60 };
const CONFETTI_COLORS = ["#ff6b6b", "#ffd166", "#ff9e4a", "#8affc1", "#c792ff"];

const BASE_FLOOR_LIST = Object.values(MAZE.floors);
const RANDOM_SCUFF_RECT_KEYS = ["aVert", "aHoriz", "aVert2", "bVert", "bHoriz", "bHoriz2"];
MAZE.scuffs = RANDOM_SCUFF_RECT_KEYS.flatMap((key) => Engine.randomScuffsForRect(MAZE.floors[key]));

// ============================================================================
// State
// ============================================================================

const state = {
  phase: "playing", // playing -> fakeVictory -> playing (full reset) | playing -> won
  player: { x: MAZE.start.x, y: MAZE.start.y },
  deflateTimer: 0,
  deflated: false,
  confetti: [],
  // The wall is permanently live in this level -- pressing the button
  // doesn't disarm it, it opens shortcutFloor instead (see maze-data.js).
  shortcutOpen: false,
  electrifyTimer: 0,
  buttonFlashTimer: 0,
};

function floorList() {
  return state.shortcutOpen ? [...BASE_FLOOR_LIST, MAZE.shortcutFloor] : BASE_FLOOR_LIST;
}

// ============================================================================
// Collision — the secret wall's push-out block, same technique as level 1,
// just unconditional here (never disarmed).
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
    state.shortcutOpen = false; // full reset -- find the button again
    state.electrifyTimer = 0;
    state.buttonFlashTimer = 0;
    state.phase = "playing";
  }
}

function triggerElectrify() {
  state.electrifyTimer = ELECTRIFY_DURATION;
  Engine.playElectrifyClip();
}

function triggerButton() {
  if (state.shortcutOpen) return; // idempotent
  state.shortcutOpen = true;
  state.buttonFlashTimer = BUTTON_FLASH_DURATION;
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

  // ---- Secret wall: PERMANENTLY solid + electrified in this level -- no
  // button ever disarms it, unlike level 1. Route B is a dead end forever;
  // the button's real job is the shortcut below.
  const blocked = pushOutOfBlock(desiredX, desiredY, PLAYER_R, SECRET_WALL_BLOCK);
  if (blocked.hit) {
    desiredX = blocked.x; desiredY = blocked.y;
    triggerElectrify();
  }

  const resolved = Engine.resolveFloor(desiredX, desiredY, floorList(), PLAYER_R);
  state.player.x = resolved.x; state.player.y = resolved.y;

  // ---- Hidden button: same spot as level 1, opens the shortcut instead
  // of disarming the wall.
  if (!state.shortcutOpen) {
    const dButton = Math.hypot(state.player.x - MAZE.button.x, state.player.y - MAZE.button.y);
    if (dButton < MAZE.button.r) triggerButton();
  }
  if (state.buttonFlashTimer > 0) state.buttonFlashTimer = Math.max(0, state.buttonFlashTimer - dt);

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
  // The shortcut stays hidden (pure black, undrawn) even after it's
  // opened -- same "invisible but walkable" convention as phantomDrop/
  // phantomBack. Opening it only changes collision (see floorList()); the
  // button flash is the only visible acknowledgment that it happened.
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
  if (state.buttonFlashTimer <= 0) return;
  const p = 1 - state.buttonFlashTimer / BUTTON_FLASH_DURATION;
  const alpha = 1 - p;
  const radius = 10 + p * 34;
  ctx.save();
  ctx.strokeStyle = `rgba(255,255,255,${alpha * 0.9})`;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(MAZE.button.x, MAZE.button.y, radius, 0, Math.PI * 2);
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
