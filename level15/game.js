"use strict";

// ============================================================================
// Constants
// ============================================================================

const CANVAS_W = 900, CANVAS_H = 650;
const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;
const FOG_RADIUS = 130;

const FLOOR_LIT = "#2c3049";
const TORCH_COLOR = { r: 255, g: 140, b: 60 };

const ELECTRIFY_DURATION = 0.45;
const DEATH_DURATION = 0.6;
const SQUISH_DURATION = 0.6;
// Time from pressing a collapse-triggering button (correct OR falseCollapse)
// to being crushed if you haven't reached the escape orb -- same duration
// levels 12/13/15 use.
const COLLAPSE_DURATION = 4.0;

const TIGER_WAKE_DELAY = 2.0;
const EATEN_DURATION = 1.6;

// The Invisible Door's own branch floor key -- excluded from collision
// entirely (not just left undrawn, like every other hidden branch) unless
// it's actually this round's correct answer. Every other room's floor is
// always walkable/discoverable; this is the one exception, since the
// whole point is that it shouldn't exist at all except on the rounds
// where it's the truth.
const EXTRA_FLOOR_KEY = MAZE.hiddenFloorKeys[MAZE.extraRoomIndex];

function currentFloorList() {
  const list = [];
  for (const key in MAZE.floors) {
    if (key === EXTRA_FLOOR_KEY && puzzle.target !== "EXTRA") continue;
    list.push(MAZE.floors[key]);
  }
  return list;
}

// ============================================================================
// Puzzle roll — re-rolled fresh every time the puzzle is entered (initial
// load AND every retry after a trap fires), so no attempt can be solved
// from memory of a previous one; only decoding the phrase works.
// ============================================================================

function rollPuzzle() {
  const phrase = MAZE.puzzlePhrases[Math.floor(Math.random() * MAZE.puzzlePhrases.length)];
  const target = phrase.target; // one of "I".."X" or "EXTRA"

  const roles = new Array(MAZE.hiddenRooms.length).fill(null);
  const trapIndices = [];
  for (let i = 0; i < MAZE.hiddenRooms.length; i++) {
    if (i === MAZE.extraRoomIndex) continue; // handled separately below
    const numeral = MAZE.hiddenRooms[i].numeral;
    if (target !== "EXTRA" && numeral === target) roles[i] = "correct";
    else trapIndices.push(i);
  }
  roles[MAZE.extraRoomIndex] = target === "EXTRA" ? "correct" : "safe";

  // Every non-correct numbered door is a real trap -- no safe decoys among
  // the ten. Same fixed counts levels 12/13/15 use: 1 tiger, 2 death, the
  // rest falseCollapse (7 when a numbered door is correct and 9 trap slots
  // remain, 8 when the Invisible Door is correct and all 10 numbered doors
  // are up for grabs).
  for (let i = trapIndices.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = trapIndices[i]; trapIndices[i] = trapIndices[j]; trapIndices[j] = tmp;
  }
  trapIndices.forEach((idx, k) => {
    if (k === 0) roles[idx] = "tiger";
    else if (k < 3) roles[idx] = "death";
    else roles[idx] = "falseCollapse";
  });

  return { phrase, target, roles };
}

function buildTigers(roles) {
  const t = {};
  roles.forEach((role, i) => {
    if (role === "tiger") t[i] = Tiger.spawn(MAZE.hiddenRooms[i].roomMouth);
  });
  return t;
}

let puzzle = rollPuzzle();
let tigers = buildTigers(puzzle.roles);

// ============================================================================
// State
// ============================================================================

const state = {
  // playing -> stunned -> playing (electrify bounce; can happen mid-collapse too)
  // playing -> dying -> playing (death-role button, respawn + reroll)
  // playing -> squishing -> playing (collapsing (real or false) and time ran out)
  // playing -> eaten -> playing (tiger catch, respawn + reroll)
  // playing -> won (correct button's collapse, reached escape in time)
  //
  // The collapse itself is NOT a phase -- it's the independent
  // `collapsing`/`collapseTimer` pair below, ticking in the background
  // regardless of momentary phase, exactly like levels 12/13/15.
  phase: "playing",
  player: { x: MAZE.start.x, y: MAZE.start.y },

  wallPassable: false,
  touchingButtons: new Array(MAZE.hiddenRooms.length).fill(false),

  collapsing: false,
  stunTimer: 0,
  deathTimer: 0,
  squishTimer: 0,
  collapseTimer: 0,

  tigerWakeTimers: new Array(MAZE.hiddenRooms.length).fill(0),
  tigerSpawned: new Array(MAZE.hiddenRooms.length).fill(false),
  chasingTiger: null,
  eatenTimer: 0,
};

function resetToStart() {
  Music.noteDeath();
  puzzle = rollPuzzle();
  tigers = buildTigers(puzzle.roles);

  state.player.x = MAZE.start.x;
  state.player.y = MAZE.start.y;
  state.phase = "playing";
  state.wallPassable = false;
  state.collapsing = false;
  state.collapseTimer = 0;
  state.stunTimer = 0;
  state.touchingButtons.fill(false);
  state.tigerWakeTimers.fill(0);
  state.tigerSpawned.fill(false);
  state.chasingTiger = null;
  state.eatenTimer = 0;
  Music.setIntense(false);
}

// ============================================================================
// Input — via shared Engine.
// ============================================================================

const input = Engine.initInput();

function unlockAudio() { SFX.start(); Music.start(); Tiger.preload(); Engine.initIdleVoice("../Sounds/"); }
window.addEventListener("pointerdown", unlockAudio, { once: true });
window.addEventListener("keydown", unlockAudio, { once: true });

Engine.wireWinButtons();

// ============================================================================
// Outcomes
// ============================================================================

function triggerDeath() {
  state.phase = "dying";
  state.deathTimer = 0;
  SFX.deathZap();
  Engine.playFallScream();
  Music.setIntense(true);
}

function triggerSquish() {
  state.phase = "squishing";
  state.squishTimer = 0;
  SFX.squishThud();
  Music.setIntense(true);
}

function triggerWin() {
  state.phase = "won";
  SFX.winChime();
  Music.fadeOutAndStop();
  document.getElementById("winPanel").classList.remove("hidden");
}

function triggerEaten() {
  state.phase = "eaten";
  state.eatenTimer = 0;
}

function checkButtons() {
  // Once a collapse (real or false) has started, further button presses
  // are ignored -- the sequence is already committed, same as levels
  // 12/13/15.
  if (state.phase !== "playing" || state.collapsing) return;
  for (let i = 0; i < MAZE.hiddenRooms.length; i++) {
    const b = MAZE.hiddenRooms[i].button;
    const d = Math.hypot(state.player.x - b.x, state.player.y - b.y);
    const touching = d < b.r;
    if (touching && !state.touchingButtons[i]) {
      SFX.buttonClick();
      const role = puzzle.roles[i];
      if (role === "correct") {
        state.wallPassable = true;
        state.collapsing = true;
        state.collapseTimer = 0;
        SFX.collapseAlarm();
        setTimeout(Engine.playUhOh, 1000); // beat of dread after the alarm, not right on top of it
      } else if (role === "falseCollapse") {
        // Same alarm, same closing-in visual, same timer -- it just never
        // makes the wall passable, so there's nothing to actually reach.
        state.collapsing = true;
        state.collapseTimer = 0;
        SFX.collapseAlarm();
        setTimeout(Engine.playUhOh, 1000);
      } else if (role === "safe") {
        // The Invisible Door, found but not this round's answer -- inert.
      } else if (role === "tiger") {
        // No effect of its own here -- the ambush is driven by how long
        // the player lingers in the room, see checkTigerRooms() below.
      } else {
        triggerDeath();
      }
    }
    state.touchingButtons[i] = touching;
  }
}

function checkTigerRooms(dt, floors, playerMoved) {
  if (state.chasingTiger && !state.chasingTiger.caught) {
    const result = Tiger.update(state.chasingTiger, dt, state.player, floors, PLAYER_R, MAX_SPEED, playerMoved);
    if (result.caught) { triggerEaten(); return; }
  }
  for (let i = 0; i < MAZE.hiddenRooms.length; i++) {
    if (puzzle.roles[i] !== "tiger" || state.tigerSpawned[i]) continue;
    const inside = Engine.isInsideRect(state.player.x, state.player.y, MAZE.hiddenRooms[i].floor, 0);
    if (inside) {
      state.tigerWakeTimers[i] += dt;
      if (state.tigerWakeTimers[i] >= TIGER_WAKE_DELAY) {
        state.tigerSpawned[i] = true;
        state.chasingTiger = tigers[i];
      }
    } else {
      state.tigerWakeTimers[i] = 0;
    }
  }
}

// ============================================================================
// Update
// ============================================================================

function update(dt) {
  if (state.phase === "won") return;

  if (state.phase === "dying") {
    state.deathTimer += dt;
    if (state.deathTimer >= DEATH_DURATION) resetToStart();
    return;
  }
  if (state.phase === "squishing") {
    state.squishTimer += dt;
    if (state.squishTimer >= SQUISH_DURATION) resetToStart();
    return;
  }
  if (state.phase === "eaten") {
    state.eatenTimer += dt;
    if (state.eatenTimer >= EATEN_DURATION) resetToStart();
    return;
  }

  // The collapse timer runs in the background regardless of momentary
  // phase (stunned or playing) once started -- getting zapped by the wall
  // mid-collapse can't pause or cancel the countdown. Checked before the
  // "stunned" early-return specifically so a falseCollapse button can't be
  // cheesed by just walking into the wall and waiting it out.
  if (state.collapsing) {
    state.collapseTimer += dt;
    if (state.collapseTimer >= COLLAPSE_DURATION) { triggerSquish(); return; }
  }

  if (state.phase === "stunned") {
    state.stunTimer += dt;
    if (state.stunTimer >= ELECTRIFY_DURATION) state.phase = "playing";
    return;
  }

  const floorList = currentFloorList();
  const useVec = input.getMoveVec();
  const desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  const desiredY = state.player.y + useVec.y * MAX_SPEED * dt;
  const resolved = Engine.resolveFloor(desiredX, desiredY, floorList, PLAYER_R);
  state.player.x = resolved.x; state.player.y = resolved.y;
  const playerMoved = useVec.x !== 0 || useVec.y !== 0;

  if (!state.wallPassable && Engine.isInsideRect(state.player.x, state.player.y, MAZE.wallContactZone, 0)) {
    const zone = MAZE.wallContactZone;
    const zoneCenterY = zone.y + zone.h / 2;
    const knockedY = state.player.y < zoneCenterY ? zone.y - 15 : zone.y + zone.h + 15;
    const resolvedKnock = Engine.resolveFloor(state.player.x, knockedY, floorList, PLAYER_R);
    state.player.x = resolvedKnock.x; state.player.y = resolvedKnock.y;
    state.phase = "stunned";
    state.stunTimer = 0;
    Engine.playElectrifyClip();
    return;
  }

  checkButtons();
  checkTigerRooms(dt, floorList, playerMoved);
  if (state.phase === "eaten") return;

  if (state.collapsing && state.wallPassable) {
    const d = Math.hypot(state.player.x - MAZE.escapeOrb.x, state.player.y - MAZE.escapeOrb.y);
    if (d < MAZE.escapeOrb.r) { triggerWin(); return; }
  }
}

// ============================================================================
// Render
// ============================================================================

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

function drawFloors() {
  Engine.drawFloors(ctx, MAZE.floors, { hiddenKeys: MAZE.hiddenFloorKeys, litColor: FLOOR_LIT });
}

function drawWallBlock() {
  const w = MAZE.wallBlock;
  ctx.fillStyle = "#3a3d4d";
  ctx.strokeStyle = "#50556b";
  ctx.lineWidth = 2;
  ctx.fillRect(w.x, w.y, w.w, w.h);
  ctx.strokeRect(w.x, w.y, w.w, w.h);
}

function drawTorches() {
  Engine.drawTorches(ctx, MAZE.torches, { color: TORCH_COLOR });
}

// Same small, dark, easy-to-miss treatment as level 13's numerals -- the
// Invisible Door (numeral === null) simply gets nothing drawn.
function drawNumerals() {
  ctx.save();
  ctx.font = "bold 13px Papyrus, Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(0,0,0,0.32)";
  for (const room of MAZE.hiddenRooms) {
    if (!room.numeral) continue;
    ctx.save();
    ctx.translate(room.numeralPos.x, room.numeralPos.y);
    if (room.side === "left") ctx.rotate(-Math.PI / 2);
    else if (room.side === "right") ctx.rotate(Math.PI / 2);
    ctx.fillText(room.numeral, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

// The riddle itself -- rendered plainly at the room's center, in whatever
// case/style the phrase calls for (two of the ten are italicized). This
// is the only clue in the level; nothing else hints at which door is safe.
// Luminari/Papyrus read as "mysterious" without Copperplate's cramped
// small-caps tracking; the lowered alpha (vs. a solid fill) gives it a
// faint, ghostly presence rather than a HUD-style label.
function drawRiddleText() {
  ctx.save();
  ctx.font = (puzzle.phrase.italic ? "italic " : "") + "bold 16px Luminari, Papyrus, Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(230,220,255,0.58)";
  ctx.shadowColor = "rgba(0,0,0,0.6)";
  ctx.shadowBlur = 6;
  ctx.fillText(puzzle.phrase.text, MAZE.floors.room.x + MAZE.floors.room.w / 2, MAZE.floors.room.y + MAZE.floors.room.h / 2);
  ctx.restore();
}

function drawGoalOrb(pos, r) {
  Engine.drawOrb(ctx, pos, r, { color: MAZE.orbHaloColor, glow: true });
}

function drawEscapeOrb() {
  if (!state.wallPassable) return;
  drawGoalOrb(MAZE.escapeOrb, MAZE.escapeOrb.r);
}

function drawTiger() {
  const t = state.chasingTiger;
  if (!t || t.caught) return;
  Tiger.draw(ctx, t);
}

function drawEatenSequence() {
  const t = state.chasingTiger;
  if (state.phase !== "eaten" || !t) return;
  const progress = Math.min(1, state.eatenTimer / EATEN_DURATION);
  Tiger.draw(ctx, t, progress);
  Tiger.drawEaten(ctx, state.player, progress, PLAYER_R);
}

function drawPlayer() {
  if (state.phase === "eaten") return;
  let sx = 1, sy = 1, alpha = 1, rot = 0, jitterX = 0, jitterY = 0;
  let fillColor = "#eee", ringColor = "rgba(220,220,230,0.9)";
  if (state.phase === "stunned") {
    jitterX = (Math.random() - 0.5) * 6;
    jitterY = (Math.random() - 0.5) * 6;
    fillColor = Math.random() > 0.5 ? "#fff7c2" : "#eee";
    ringColor = "rgba(255,240,140,0.95)";
  } else if (state.phase === "dying") {
    const p = Math.min(1, state.deathTimer / DEATH_DURATION);
    sx = sy = 1 - p * 0.9;
    rot = p * Math.PI * 6;
    alpha = 1 - p * 0.7;
  } else if (state.phase === "squishing") {
    const p = Math.min(1, state.squishTimer / SQUISH_DURATION);
    sx = 1 + p * 0.9;
    sy = 1 - p * 0.85;
  }
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(state.player.x + jitterX, state.player.y + jitterY);
  ctx.rotate(rot);
  ctx.scale(sx, sy);
  Engine.drawPlayerFigure(ctx, state.player, PLAYER_R, { color: fillColor, ringColor });
  ctx.restore();
}

function drawElectrify() {
  if (state.phase !== "stunned") return;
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

// Pulse speeds up and deepens as the collapse nears its end -- a slow,
// heavy heartbeat at the start, a frantic strobe right before the crush --
// same shape levels 12/13/15 use.
function drawCollapseOverlay() {
  if (!state.collapsing) return;
  const p = Math.min(1, state.collapseTimer / COLLAPSE_DURATION);
  const pulseHz = 1.3 + p * 3.4;
  const pulse = 0.5 + 0.5 * Math.sin(state.collapseTimer * pulseHz * Math.PI * 2);
  ctx.save();
  ctx.globalAlpha = Math.min(0.92, 0.1 + p * 0.22 + pulse * (0.08 + p * 0.28));
  const grad = ctx.createRadialGradient(
    CANVAS_W / 2, CANVAS_H / 2, Math.min(CANVAS_W, CANVAS_H) * 0.3,
    CANVAS_W / 2, CANVAS_H / 2, Math.max(CANVAS_W, CANVAS_H) * 0.6
  );
  grad.addColorStop(0, "rgba(200,30,20,0)");
  grad.addColorStop(1, "rgba(200,30,20,0.9)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.restore();
}

function render() {
  Engine.renderWithFog(ctx, CANVAS_W, CANVAS_H, state.player, FOG_RADIUS, () => {
    drawFloors();
    drawWallBlock();
    drawTorches();
    drawNumerals();
    drawRiddleText();
    drawEscapeOrb();
    drawTiger();
    drawPlayer();
    drawEatenSequence();
    drawElectrify();
  });

  drawCollapseOverlay();
}

Engine.startLoop(update, render);
