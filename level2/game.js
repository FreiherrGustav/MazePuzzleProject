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
const BUTTON_FLASH_DURATION = 0.5; // the "clue" — a brief flash, since the button itself is never visible

const FLOOR_LIT = "#2c3049"; // every visible floor -- entry, hub, and both corridors, equally, no tell
const TORCH_COLOR = { r: 255, g: 140, b: 60 };
// Kept clear of any cyan/blue hues — MAZE.exitTellColor is the real exit's
// exclusive signal, and confetti shouldn't echo anything close to it even
// transiently.
const CONFETTI_COLORS = ["#ff6b6b", "#ffd166", "#ff9e4a", "#8affc1", "#c792ff"];

const FLOOR_LIST = Object.values(MAZE.floors);
// Every visible floor rect gets the same lit color, including entry and
// hub — deliberately symmetric between the two routes (previously Route A
// only, back when its brighter floor and torches were themselves part of
// the "this looks like the intended path" fake-out) AND between the
// pre-fork area and the corridors: entry/hub used to be drawn in a darker
// neutral shade, but every corridor floor rect overlapping into the hub
// (aVert, bVert -- both needed for pinch-point-free collision, see
// maze-data.js's overlap note) painted its lit color on top of part of it
// anyway, leaving a blotchy patchwork of both colors rather than a clean
// single-color room. One color for the whole walkable area (below) is
// what actually made the seams disappear. Hidden floors (phantomDrop/
// phantomBack) are untouched — they're skipped entirely by drawFloors().
// Torches only ever sit on the long horizontal stretches (aHoriz, bHoriz),
// never on the vertical connector segments — same restriction level 1
// always had, just no longer confined to one route.
const RANDOM_SCUFF_RECT_KEYS = ["aVert", "aHoriz", "aVert2", "bVert", "bHoriz", "bHoriz2"];

// Regenerated fresh at boot — replaces the old fixed 4-point array. Route B
// gets its own random scatter now too, matching Route A instead of being
// left bare.
MAZE.scuffs = RANDOM_SCUFF_RECT_KEYS.flatMap((key) => Engine.randomScuffsForRect(MAZE.floors[key]));

const wallCenter = { x: MAZE.secretWall.x + MAZE.secretWall.w / 2, y: MAZE.secretWall.y + MAZE.secretWall.h / 2 };

// ============================================================================
// Collision — floor-rect union. The whole walkable area is the union of
// MAZE.floors; staying inside it is the only rule. The secret wall is
// rendered but deliberately absent from this list, so it never blocks
// movement — bHoriz and bHoriz2 already form one continuous floor strip
// straight through where it's drawn.
// ============================================================================

// Circle-vs-rect push-out, used only for the secret wall's pre-reveal solid
// state (see SECRET_WALL_BLOCK). Everything else in this maze uses the
// floor-union model above; this is a one-off exception for one rect.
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
  confetti: [],
  // The secret wall electrifies on EVERY contact until the hidden button
  // (at the end of the phantomBack branch) is pressed — there is no
  // "learns after one bump" grace anymore. Once pressed, the wall is
  // permanently passable, same as the original design.
  buttonPressed: false,
  electrifyTimer: 0,
  buttonFlashTimer: 0, // the "clue" that the button was pressed — see triggerButton()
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
// Fake exit: premature-victory-that-deflates, then a FULL reset to entrance.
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
    // Full reset — this is a real cost, not an in-place retry.
    state.player.x = MAZE.start.x;
    state.player.y = MAZE.start.y;
    state.confetti = [];
    state.tellDwell = 0;
    state.tellSoundPlayed = false;
    state.buttonPressed = false; // a full reset means a genuinely fresh run — find the button again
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
  if (state.buttonPressed) return; // idempotent — walking back over it again does nothing further
  state.buttonPressed = true;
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
    return; // brief stun — no movement/other checks while the shock plays out
  }

  const useVec = input.getMoveVec();
  let desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  let desiredY = state.player.y + useVec.y * MAX_SPEED * dt;

  // ---- Secret wall: solid + electrifies on EVERY contact until the -----
  // hidden button is pressed. Only pressing the button (see below) flips
  // it to permanently passable — bumping the wall itself never does,
  // no matter how many times.
  if (!state.buttonPressed) {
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

  // ---- Hidden button: at the dead end of phantomBack. Simple proximity —
  // "walking into it" — same pattern as the exit triggers below.
  if (!state.buttonPressed) {
    const dButton = Math.hypot(state.player.x - MAZE.button.x, state.player.y - MAZE.button.y);
    if (dButton < MAZE.button.r) triggerButton();
  }
  if (state.buttonFlashTimer > 0) state.buttonFlashTimer = Math.max(0, state.buttonFlashTimer - dt);

  // ---- Secret-wall tell: proximity AND dwell, not just proximity. -------
  // Only counts up while the player is both within TELL_RANGE of the wall
  // and moving slower than TELL_STATIONARY_SPEED; resets the instant either
  // condition breaks. This is what keeps it invisible/inaudible at a normal
  // walking pace or from a distance, and only perceptible when lingering.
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
  // Every visible corridor, both routes equally — torches + floor scuffs.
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
    // Hairline crack — subtle, only drawn once the dwell threshold is met.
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
    ctx.fillStyle = state.deflateTimer > DEFLATE_TROMBONE_AT ? "#888a92" : p.color; // desaturate once it deflates
    ctx.fillRect(-3, -3, 6, 6);
    ctx.restore();
  }
}

function drawPlayer() {
  let sy = 1, sx = 1, alpha = 1, jx = 0, jy = 0, fillColor = "#eee", ringColor = "rgba(220,220,230,0.9)";
  if (state.phase === "fakeVictory" && state.deflateTimer > DEFLATE_TROMBONE_AT) {
    const p = Math.min(1, (state.deflateTimer - DEFLATE_TROMBONE_AT) / (DEFLATE_RESET_AT - DEFLATE_TROMBONE_AT));
    sy = 1 - p * 0.35; // a small comic slump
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
  // The button and its corridor are never otherwise visible — this pulse is
  // the ONLY moment anything renders there, and only once, on press.
  const p = 1 - state.buttonFlashTimer / BUTTON_FLASH_DURATION; // 0 -> 1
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

  // The victory-text overlays are deliberately OUTSIDE the fog clip —
  // Engine.renderWithFog already restored the clip and drew the fog ring
  // by the time control returns here.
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
