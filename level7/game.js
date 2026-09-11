"use strict";

// ============================================================================
// Constants
// ============================================================================

const CANVAS_W = 900, CANVAS_H = 650;
const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;
const FOG_RADIUS = 130; // fixed, simple — same as level 1, no shrinking/memory

const AUDIBLE_RANGE = 280; // px from an orb before its tone starts fading in
const WIN_AT_PROGRESS = 3;

const DEATH_DURATION = 0.55;
const WARP_DURATION = 0.55;

// Same lit-corridor / neutral-junction floor scheme as level 1, applied
// symmetrically to both corridors — no corridor distinguishes itself
// visually from the other in any way, just like before, only now the
// floor itself carries level 1's warmer color instead of a single flat one.
const FLOOR_NEUTRAL = "#1f2130"; // entry + hub
const FLOOR_LIT = "#2c3049";     // every visible corridor, both sides equally
const TORCH_COLOR = { r: 255, g: 140, b: 60 };

const FLOOR_LIST = Object.values(MAZE.floors);
const CORRIDOR_FLOOR_KEYS = ["upVert", "upHoriz", "downVert", "downHoriz"];

// Torches only ever sit on the long horizontal stretches, same restriction
// level 1 uses — 2 evenly-spaced pairs for a wide corridor, 1 centered
// pair for a short one, so the rule scales without hand-tuning per level.
const MAZE_TORCHES = [...Engine.torchesForHorizCorridor(MAZE.floors.upHoriz), ...Engine.torchesForHorizCorridor(MAZE.floors.downHoriz)];

// Scuffs cover every visible corridor segment (including the vertical
// connectors, unlike torches) and are randomized fresh at boot — a
// different count and different placement every load.
function generateScuffs() {
  return CORRIDOR_FLOOR_KEYS.flatMap((key) => Engine.randomScuffsForRect(MAZE.floors[key]));
}
let corridorScuffs = generateScuffs();

// ============================================================================
// State
// ============================================================================

const state = {
  phase: "playing", // playing -> dying -> playing (reset) | playing -> warping -> playing | playing -> won
  player: { x: MAZE.start.x, y: MAZE.start.y },
  progress: 0,      // cumulative low-pitch successes; persists across warps, zeroed by any death
  upIsHigh: false,  // which corridor currently carries the high pitch — re-rolled every reset
  deathTimer: 0,
  warpTimer: 0,
  particles: [],
};

// This is the ONLY place randomness enters the fork assignment: a fresh,
// independent coin flip every single time the player is placed back at
// start (after a death, after a warp, and once at boot). Nothing here
// depends on the previous outcome — nothing alternates.
function randomizeFork() {
  state.upIsHigh = Math.random() < 0.5;
  const upFreq = state.upIsHigh ? MAZE.highFreq : MAZE.lowFreq;
  const downFreq = state.upIsHigh ? MAZE.lowFreq : MAZE.highFreq;
  SFX.setUpFrequency(upFreq);
  SFX.setDownFrequency(downFreq);
}

function resetToStart(isDeath) {
  state.player.x = MAZE.start.x;
  state.player.y = MAZE.start.y;
  if (isDeath) state.progress = 0;
  randomizeFork();
  state.phase = "playing";
  SFX.setUpVolume(0);
  SFX.setDownVolume(0);
  Music.setIntense(false);
}

randomizeFork(); // initial fork assignment at boot

// ============================================================================
// Input — shared with every level, see shared/engine-core.js.
// ============================================================================

const input = Engine.initInput();

function unlockAudio() { SFX.start(); Music.start(); Engine.initIdleVoice("../Sounds/"); randomizeFork(); }
window.addEventListener("pointerdown", unlockAudio, { once: true });
window.addEventListener("keydown", unlockAudio, { once: true });

Engine.wireWinButtons();

// ============================================================================
// Orb outcomes
// ============================================================================

function spawnParticles(kind, x, y) {
  const count = 22;
  for (let i = 0; i < count; i++) {
    const ang = Math.random() * Math.PI * 2;
    const speed = kind === "death" ? 40 + Math.random() * 90 : 90 + Math.random() * 160;
    state.particles.push({
      x, y,
      vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed,
      life: 1, maxLife: 1,
      kind,
      inward: kind === "warp", // warp particles converge instead of scattering
    });
  }
}

function triggerDeath(orbX, orbY) {
  if (state.phase !== "playing") return;
  state.phase = "dying";
  state.deathTimer = 0;
  state.particles = [];
  spawnParticles("death", orbX, orbY);
  SFX.deathYelp();
  Engine.playFallScream();
  SFX.setUpVolume(0);
  SFX.setDownVolume(0);
  Music.setIntense(true);
}

function triggerWarp(orbX, orbY) {
  if (state.phase !== "playing") return;
  state.phase = "warping";
  state.warpTimer = 0;
  state.particles = [];
  spawnParticles("warp", orbX, orbY);
  SFX.warpWhoosh();
  SFX.setUpVolume(0);
  SFX.setDownVolume(0);
}

function triggerWin() {
  state.phase = "won";
  SFX.setUpVolume(0);
  SFX.setDownVolume(0);
  SFX.winChime();
  Music.fadeOutAndStop();
  document.getElementById("winPanel").classList.remove("hidden");
}

function enterOrb(which, orbX, orbY) {
  const isHigh = which === "up" ? state.upIsHigh : !state.upIsHigh;
  if (isHigh) {
    triggerDeath(orbX, orbY);
  } else {
    state.progress += 1;
    if (state.progress >= WIN_AT_PROGRESS) triggerWin();
    else triggerWarp(orbX, orbY);
  }
}

// ============================================================================
// Update
// ============================================================================

function updateParticles(dt) {
  for (const p of state.particles) {
    if (p.inward) {
      p.x += p.vx * dt * (1 - p.life);
      p.y += p.vy * dt * (1 - p.life);
    } else {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    p.life -= dt / 0.5;
  }
  state.particles = state.particles.filter((p) => p.life > 0);
}

function update(dt) {
  if (state.phase === "dying") {
    state.deathTimer += dt;
    updateParticles(dt);
    if (state.deathTimer >= DEATH_DURATION) resetToStart(true);
    return;
  }
  if (state.phase === "warping") {
    state.warpTimer += dt;
    updateParticles(dt);
    if (state.warpTimer >= WARP_DURATION) resetToStart(false);
    return;
  }
  if (state.phase === "won") return;

  const useVec = input.getMoveVec();
  const desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  const desiredY = state.player.y + useVec.y * MAX_SPEED * dt;
  const resolved = Engine.resolveFloor(desiredX, desiredY, FLOOR_LIST, PLAYER_R);
  state.player.x = resolved.x; state.player.y = resolved.y;

  const dUp = Math.hypot(state.player.x - MAZE.orbUp.x, state.player.y - MAZE.orbUp.y);
  const dDown = Math.hypot(state.player.x - MAZE.orbDown.x, state.player.y - MAZE.orbDown.y);

  SFX.setUpVolume(Math.max(0, 1 - dUp / AUDIBLE_RANGE));
  SFX.setDownVolume(Math.max(0, 1 - dDown / AUDIBLE_RANGE));

  if (dUp < MAZE.orbUp.r) { enterOrb("up", MAZE.orbUp.x, MAZE.orbUp.y); return; }
  if (dDown < MAZE.orbDown.r) { enterOrb("down", MAZE.orbDown.x, MAZE.orbDown.y); return; }
}

// ============================================================================
// Render
// ============================================================================

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

function drawFloors() {
  Engine.drawFloors(ctx, MAZE.floors, { litKeys: CORRIDOR_FLOOR_KEYS, litColor: FLOOR_LIT, neutralColor: FLOOR_NEUTRAL });
}

function drawDecor() {
  Engine.drawDecor(ctx, corridorScuffs, MAZE_TORCHES, { color: TORCH_COLOR });
}

// Level 2's exit visual structure (filled inner circle + ring + soft outer
// glow), reused verbatim, but with the ring always green and always shown
// — no tellOn parameter, no branching, nothing that could differ between
// the two calls below besides position. That's the whole point: both
// orbs are visually the same object, called identically.
function drawGoalOrb(pos, r) {
  Engine.drawOrb(ctx, pos, r, { color: MAZE.orbHaloColor, glow: true });
}

function drawOrbs() {
  drawGoalOrb(MAZE.orbUp, MAZE.orbUp.r);
  drawGoalOrb(MAZE.orbDown, MAZE.orbDown.r);
}

function drawSconces() {
  MAZE.sconces.forEach((s, i) => {
    const lit = i < state.progress;
    if (lit) {
      const grad = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, 14);
      grad.addColorStop(0, "rgba(255,205,120,0.7)");
      grad.addColorStop(1, "rgba(255,205,120,0)");
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(s.x, s.y, 14, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = lit ? "#ffd27a" : "#3a3c46";
    ctx.beginPath(); ctx.arc(s.x, s.y, 4, 0, Math.PI * 2); ctx.fill();
  });
}

function drawParticles() {
  for (const p of state.particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.kind === "death" ? "#e05a4e" : "#7fe0ff";
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.kind === "death" ? 3 : 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawPlayer() {
  let sx = 1, sy = 1, alpha = 1, rot = 0;
  if (state.phase === "dying") {
    const p = Math.min(1, state.deathTimer / DEATH_DURATION);
    sx = sy = 1 - p * 0.9;
    rot = p * Math.PI * 4; // comic spin into the hole
    alpha = 1 - p * 0.7;
  } else if (state.phase === "warping") {
    const p = Math.min(1, state.warpTimer / WARP_DURATION);
    sx = sy = 1 - p * 0.9;
    alpha = 1 - p * 0.5;
  }
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(state.player.x, state.player.y);
  ctx.rotate(rot);
  ctx.scale(sx, sy);
  Engine.drawPlayerFigure(ctx, state.player, PLAYER_R, {});
  ctx.restore();
}

function render() {
  Engine.renderWithFog(ctx, CANVAS_W, CANVAS_H, state.player, FOG_RADIUS, () => {
    drawFloors();
    drawDecor();
    drawSconces();
    drawOrbs();
    drawParticles();
    drawPlayer();
  });
}

Engine.startLoop(update, render);
