"use strict";

// ============================================================================
// Constants
// ============================================================================

const CANVAS_W = 1000, CANVAS_H = 650;
const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;
const FOG_RADIUS = 130; // fixed, simple — no shrinking, no memory, no decay

const TELL_RANGE = 55;        // px from the secret wall's center
const TELL_DWELL_SEC = 0.6;   // must stay near AND near-stationary this long
const TELL_STATIONARY_SPEED = 20; // px/s — "near-stationary" threshold

const DEFLATE_TROMBONE_AT = 0.45;
const DEFLATE_RESET_AT = 1.7;

const ELECTRIFY_DURATION = 0.45; // brief stun/comic-beat, matches other fail-beat timings in this project family
// Generous margin around the visual secret-wall rect (x556-564,y408-472) so
// a fast, continuous approach reliably registers contact in a single frame.
const SECRET_WALL_BLOCK = { x: 546, y: 402, w: 28, h: 76 };

const FLOOR_LIT = "#2c3049"; // every visible floor -- entry, hub, and both corridors, equally, no tell
const TORCH_COLOR = { r: 255, g: 140, b: 60 };

const FLOOR_LIST = Object.values(MAZE.floors);
const RANDOM_SCUFF_RECT_KEYS = ["aVert", "aHoriz", "aVert2", "bVert", "bHoriz", "bHoriz2"];
MAZE.scuffs = RANDOM_SCUFF_RECT_KEYS.flatMap((key) => Engine.randomScuffsForRect(MAZE.floors[key]));

const wallCenter = { x: MAZE.secretWall.x + MAZE.secretWall.w / 2, y: MAZE.secretWall.y + MAZE.secretWall.h / 2 };

// ============================================================================
// Collision — floor-rect union, identical model to level2. The secret wall
// is rendered but deliberately absent from the floors list (bHoriz and
// bHoriz2 already form one continuous strip through it); blocking it while
// armed is a separate one-off push-out check, same as level2's.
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
  phase: "playing", // playing -> fakeVictory -> playing (full reset) | playing -> won
  player: { x: MAZE.start.x, y: MAZE.start.y },
  tellDwell: 0,
  tellSoundPlayed: false,
  deflateTimer: 0,
  deflated: false,
  // The wall disarms the instant the player first falls into the fake
  // exit -- see triggerFakeVictory below -- and STAYS disarmed forever
  // after that, even through the full reset a fake "victory" triggers.
  // This is the one deliberate difference from level2's own buttonPressed,
  // which DOES get cleared on every reset (there, finding the button again
  // is part of the point; here, falling for the fake exit once is the
  // entire solution, so undoing it on reset would make the level
  // unwinnable).
  wallDisarmed: false,
  electrifyTimer: 0,
};

// ============================================================================
// Input — shared with every level, see shared/engine-core.js.
// ============================================================================

const input = Engine.initInput();

function unlockAudio() { SFX.start(); Music.start(); Engine.initIdleVoice("../Sounds/"); }
window.addEventListener("pointerdown", unlockAudio, { once: true });
window.addEventListener("keydown", unlockAudio, { once: true });

Engine.wireWinButtons();

// ============================================================================
// Fake exit: the SAME premature-victory-that-deflates-then-fully-resets
// beat as level2's -- the sad trombone, then a full reset to the entrance.
// The one addition: it permanently disarms the
// wall the very moment it triggers, before any of the deflate animation
// even plays. A player who's played level2 first will very reasonably
// expect this to be a pure red herring -- discovering it's actually
// productive here is the whole twist.
// ============================================================================

function triggerFakeVictory() {
  if (state.phase !== "playing") return;
  state.phase = "fakeVictory";
  state.deflateTimer = 0;
  state.deflated = false;
  state.wallDisarmed = true; // sticky -- survives the reset below, unlike level2's buttonPressed
  SFX.fanfare();
}

function updateFakeVictory(dt) {
  state.deflateTimer += dt;
  if (!state.deflated && state.deflateTimer >= DEFLATE_TROMBONE_AT) {
    SFX.sadTrombone();
    Engine.playFallScream();
    state.deflated = true;
  }

  if (state.deflateTimer >= DEFLATE_RESET_AT) {
    // Full reset — same real cost level2's has. wallDisarmed is
    // deliberately NOT touched here (see the state comment above).
    // Counts toward shared/stats.js's lifetime death tally -- same call
    // every other level's own resetToStart(isDeath)/equivalent makes at
    // its own reset point. This level has no literal "death" screen, but
    // falling for the fake exit IS its one failure condition, and the
    // level1 lore passage (shared/lore-passages.js) explicitly narrates
    // it as one ("the door that only pretended to lead outward") -- that
    // line can only ever be reachable from real play if this call exists.
    if (typeof Music !== "undefined" && Music.noteDeath) Music.noteDeath();
    state.player.x = MAZE.start.x;
    state.player.y = MAZE.start.y;
    state.tellDwell = 0;
    state.tellSoundPlayed = false;
    state.electrifyTimer = 0;
    state.phase = "playing";
  }
}

function triggerElectrify() {
  state.electrifyTimer = ELECTRIFY_DURATION;
  Engine.playElectrifyClip();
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
    return; // brief stun — no movement/other checks while the shock plays out
  }

  const useVec = input.getMoveVec();
  let desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  let desiredY = state.player.y + useVec.y * MAX_SPEED * dt;

  // ---- Secret wall: solid + electrifies on EVERY contact until the -----
  // wall disarms (see triggerFakeVictory) -- bumping the wall itself
  // never disarms it, no matter how many times.
  if (!state.wallDisarmed) {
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

  // ---- Secret-wall tell: proximity AND dwell, not just proximity. -------
  // Same mechanic as level2's -- lingering near the wall gets a faint
  // audio/visual tell -- kept for visual/behavioral parity even though
  // there's no hidden path here to actually "confirm."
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

function render() {
  Engine.renderWithFog(ctx, CANVAS_W, CANVAS_H, state.player, FOG_RADIUS, () => {
    drawFloors();
    drawDecor();
    drawSecretWall();
    drawExits();
    drawPlayer();
    drawElectrify();
  });
}

Engine.startLoop(update, render);
