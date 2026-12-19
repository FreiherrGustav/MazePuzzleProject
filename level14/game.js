"use strict";

// ============================================================================
// Constants
// ============================================================================

const CANVAS_W = 900, CANVAS_H = 650;
const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;
const FOG_RADIUS = 130;

// Same lit-corridor color as every other level — the room is what used to
// be "the corridor," just enlarged, so it keeps the same treatment.
const FLOOR_LIT = "#2c3049";
const TORCH_COLOR = { r: 255, g: 140, b: 60 };

const ELECTRIFY_DURATION = 0.45; // brief comic stun, same duration level 1 uses
const DEATH_DURATION = 0.6;      // wrong-button comic zap-death
const SQUISH_DURATION = 0.6;     // failed-escape comic squish
// Time from pressing a collapse-triggering button (correct OR false) to
// being crushed if you haven't reached the escape orb.
const COLLAPSE_DURATION = 4.0;

const TIGER_WAKE_DELAY = 2.0;  // seconds standing in a tiger room before it emerges and gives chase
const EATEN_DURATION = 1.6;    // matches level 15/16/17's tiger-catch comic sequence

const FLOOR_LIST = Object.values(MAZE.floors);
const ROOM_CENTER_X = MAZE.floors.room.x + MAZE.floors.room.w / 2;

// ============================================================================
// Rocks — same rock-count clue as level 8.
// ============================================================================

function generateRocks(count) {
  const marginX = 40, marginY = 40;
  const rocks = [];
  for (let i = 0; i < count; i++) {
    rocks.push({
      x: MAZE.floors.room.x + marginX + Math.random() * (MAZE.floors.room.w - marginX * 2),
      y: MAZE.floors.room.y + marginY + Math.random() * (MAZE.floors.room.h - marginY * 2),
      r: 7 + Math.random() * 5,
    });
  }
  return rocks;
}

// ============================================================================
// State
// ============================================================================

const rockCount = 1 + Math.floor(Math.random() * 10); // 1-10, fixed for the session

// Room 1 — the rock-count match — is now a SAFE "reveal" button, not the
// real exit. Pressing it relocates one of the two side-wall torches (the
// one on the wall NOT adjacent to room 1 — the "far" wall you can't see
// from inside it) onto a second door: the real correct room. Which wall
// moves depends purely on which half of the room room 1 sits in.
const room1Index = rockCount - 1;
const room1 = MAZE.hiddenRooms[room1Index];
const movingSide = room1.numeralPos.x < ROOM_CENTER_X ? "right" : "left";

// The two side torches start out already sitting over rooms IV (right)
// and IX (left) — a coincidence of the room's symmetric geometry, not
// something authored specifically for this level. Whichever wall is
// moving, its currently-lit door is excluded from the pool: the second
// correct room can never be the one already lit.
const currentlyLitNumeral = movingSide === "right" ? "IV" : "IX";
const currentlyLitIndex = MAZE.hiddenRooms.findIndex((r) => r.numeral === currentlyLitNumeral);
const wallCandidates = MAZE.hiddenRooms
  .map((r, i) => i)
  .filter((i) => MAZE.hiddenRooms[i].side === movingSide && i !== currentlyLitIndex);
const room2Index = wallCandidates[Math.floor(Math.random() * wallCandidates.length)];

// Every button falls into one of five roles now: room 1 (rockCount match)
// is "reveal" — always safe, moves the light, never collapses or kills.
// Room 2 (the door the light moves to) is "correct" — opens the wall for
// real. Of the remaining 8, 5 falsely trigger the collapse sequence
// (alarm, walls closing in, no way through), 2 kill outright, and 1 is a
// tiger trap (reusing level 15-17's Tiger module, no new sounds). Rolled
// fresh each session, alongside rockCount.
const buttonRoles = new Array(MAZE.hiddenRooms.length).fill("death");
buttonRoles[room1Index] = "reveal";
buttonRoles[room2Index] = "correct";
{
  const remaining = [];
  for (let i = 0; i < MAZE.hiddenRooms.length; i++) {
    if (i !== room1Index && i !== room2Index) remaining.push(i);
  }
  for (let i = remaining.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = remaining[i]; remaining[i] = remaining[j]; remaining[j] = tmp;
  }
  remaining.slice(0, 5).forEach((i) => { buttonRoles[i] = "falseCollapse"; });
  remaining.slice(5, 7).forEach((i) => { buttonRoles[i] = "death"; }); // (redundant with the fill, kept explicit)
  buttonRoles[remaining[7]] = "tiger";
}

const state = {
  // playing -> stunned -> playing (electrify bounce; can happen mid-collapse too)
  // playing -> dying -> playing (death-role button, respawn)
  // playing -> squishing -> playing (collapsing (real or false) and time ran out)
  // playing -> won (correct button's collapse, reached escape in time)
  //
  // The collapse itself is NOT a phase — it's the independent
  // `collapsing`/`collapseTimer` pair below, ticking in the background
  // regardless of momentary phase, so a stun mid-collapse can't pause or
  // cancel the countdown (that would let a false-collapse button be
  // cheesed by just touching the wall).
  phase: "playing",
  player: { x: MAZE.start.x, y: MAZE.start.y },

  rockCount,
  room1Index,
  room2Index,
  movingSide,
  buttonRoles,
  rocks: generateRocks(rockCount),

  lightRevealed: false, // room 1 found — the far-wall torch has moved to room 2's door

  wallPassable: false,
  touchingButtons: new Array(MAZE.hiddenRooms.length).fill(false),

  collapsing: false,
  stunTimer: 0,
  deathTimer: 0,
  squishTimer: 0,
  collapseTimer: 0,

  // Tiger trap: one hidden room's dead end. Standing inside it starts a
  // 1s warm-up timer (per room, reset the instant the player leaves
  // before it fires); at 1s the tiger spawns and starts chasing, using
  // the same Tiger module and cues levels 15-17 do.
  tigerWakeTimers: new Array(MAZE.hiddenRooms.length).fill(0),
  tigerRoomInside: new Array(MAZE.hiddenRooms.length).fill(false),
  tigerSpawned: new Array(MAZE.hiddenRooms.length).fill(false),
  chasingTiger: null,
  eatenTimer: 0,
};

// One dormant Tiger instance per "tiger"-role room, created up front (not
// spawned in the sense of waking) so resetToStart() has something to call
// Tiger.reset() on. buttonRoles itself is fixed for the whole session —
// only each tiger's own dormant/chasing state resets.
const tigers = {};
MAZE.hiddenRooms.forEach((room, i) => {
  if (state.buttonRoles[i] === "tiger") tigers[i] = Tiger.spawn(room.roomMouth);
});

function resetToStart() {
  Music.noteDeath();
  state.player.x = MAZE.start.x;
  state.player.y = MAZE.start.y;
  state.phase = "playing";
  state.wallPassable = false;
  state.collapsing = false;
  state.collapseTimer = 0;
  state.stunTimer = 0;
  state.touchingButtons.fill(false);
  state.tigerWakeTimers.fill(0);
  state.tigerRoomInside.fill(false);
  state.tigerSpawned.fill(false);
  state.chasingTiger = null;
  state.eatenTimer = 0;
  Object.values(tigers).forEach(Tiger.reset);
  Music.setIntense(false);
  // lightRevealed intentionally NOT reset — same "learned knowledge
  // persists across a retry" rule buttonRoles/rockCount already follow.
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
  // are ignored — the sequence is already committed, same as before.
  if (state.phase !== "playing" || state.collapsing) return;
  for (let i = 0; i < MAZE.hiddenRooms.length; i++) {
    const b = MAZE.hiddenRooms[i].button;
    const d = Math.hypot(state.player.x - b.x, state.player.y - b.y);
    const touching = d < b.r;
    if (touching && !state.touchingButtons[i]) {
      SFX.buttonClick();
      const role = state.buttonRoles[i];
      if (role === "correct") {
        state.wallPassable = true;
        state.collapsing = true;
        state.collapseTimer = 0;
        SFX.collapseAlarm();
        setTimeout(Engine.playUhOh, 1000); // beat of dread after the alarm, not right on top of it
      } else if (role === "falseCollapse") {
        // Same alarm, same closing-in visual, same timer — it just never
        // makes the wall passable, so there's nothing to actually reach.
        state.collapsing = true;
        state.collapseTimer = 0;
        SFX.collapseAlarm();
        setTimeout(Engine.playUhOh, 1000); // beat of dread after the alarm, not right on top of it
      } else if (role === "reveal") {
        // Always safe. Moves the far-wall torch onto room 2's door —
        // rendering picks this up via currentTorches() below.
        state.lightRevealed = true;
        SFX.lightReveal();
      } else if (role === "tiger") {
        // No effect of its own -- the ambush is driven entirely by how
        // long the player lingers in the room (see checkTigerRooms()
        // below), not by reaching the button specifically.
      } else {
        triggerDeath();
      }
    }
    state.touchingButtons[i] = touching;
  }
}

// A tiger room's 1s warm-up only counts while the player is actually
// standing inside that room's own branch floor -- walking back out before
// it fires cancels the countdown. Once it elapses, Tiger.update() is
// called on it for the very first time, which is what fires its wake
// roar/meow (see shared/tiger-trap.js).
function checkTigerRooms(dt, floors, playerMoved) {
  if (state.chasingTiger && !state.chasingTiger.caught) {
    const result = Tiger.update(state.chasingTiger, dt, state.player, floors, PLAYER_R, MAX_SPEED, playerMoved);
    if (result.caught) { triggerEaten(); return; }
  }
  for (let i = 0; i < MAZE.hiddenRooms.length; i++) {
    if (state.buttonRoles[i] !== "tiger" || state.tigerSpawned[i]) continue;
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
    state.tigerRoomInside[i] = inside;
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
  // phase (stunned or playing) once started — getting zapped by the wall
  // mid-collapse can't pause or cancel the countdown. Checked before the
  // "stunned" early-return specifically so a false-collapse button can't
  // be cheesed by just walking into the wall and waiting it out.
  if (state.collapsing) {
    state.collapseTimer += dt;
    if (state.collapseTimer >= COLLAPSE_DURATION) { triggerSquish(); return; }
  }

  if (state.phase === "stunned") {
    state.stunTimer += dt;
    if (state.stunTimer >= ELECTRIFY_DURATION) state.phase = "playing";
    return;
  }

  // Movement.
  const useVec = input.getMoveVec();
  const playerMoved = useVec.x !== 0 || useVec.y !== 0;
  const desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  const desiredY = state.player.y + useVec.y * MAX_SPEED * dt;
  const resolved = Engine.resolveFloor(desiredX, desiredY, FLOOR_LIST, PLAYER_R);
  state.player.x = resolved.x; state.player.y = resolved.y;

  // The electrified wall — never actually blocks (the floor union is
  // continuous straight through it), but stuns on every contact until
  // the correct button has been found (a false-collapse button never
  // makes it passable, so touching it mid-collapse still zaps — one more
  // reason a false collapse can't be survived by hiding at the wall).
  // Knocks the player back clear of the contact zone (toward whichever
  // side they approached from) so standing still through the stun can't
  // cause an infinite re-zap loop once movement resumes — without input,
  // they'd otherwise stay parked inside the zone forever.
  if (!state.wallPassable && Engine.isInsideRect(state.player.x, state.player.y, MAZE.wallContactZone, 0)) {
    const zone = MAZE.wallContactZone;
    const zoneCenterY = zone.y + zone.h / 2;
    const knockedY = state.player.y < zoneCenterY ? zone.y - 15 : zone.y + zone.h + 15;
    const resolvedKnock = Engine.resolveFloor(state.player.x, knockedY, FLOOR_LIST, PLAYER_R);
    state.player.x = resolvedKnock.x; state.player.y = resolvedKnock.y;
    state.phase = "stunned";
    state.stunTimer = 0;
    Engine.playElectrifyClip();
    return;
  }

  checkButtons();
  checkTigerRooms(dt, FLOOR_LIST, playerMoved);
  if (state.phase === "eaten") return; // just got caught this frame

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

function drawRocks() {
  Engine.drawScuffs(ctx, state.rocks);
}

// The left/right torches are no longer fixed — once room 1 (the reveal
// button) has been found, whichever wall is "moving" relocates its torch
// from its starting position (over IV or IX) to room 2's door. The other
// side's torch never moves.
function currentTorches() {
  const base = MAZE.torches; // [top, left, right]
  const leftTorch = { x: base[1].x, y: base[1].y };
  const rightTorch = { x: base[2].x, y: base[2].y };
  if (state.lightRevealed) {
    const target = MAZE.hiddenRooms[state.room2Index].numeralPos;
    if (state.movingSide === "left") leftTorch.y = target.y;
    else rightTorch.y = target.y;
  }
  return [base[0], leftTorch, rightTorch];
}

function drawTorches() {
  Engine.drawTorches(ctx, currentTorches(), { color: TORCH_COLOR });
}

// Small, dark, and easy to miss at a glance — same tone as the rocks, so
// reading them as "the clue" takes deliberate attention, not a HUD-style
// callout. Each numeral is rotated to face its own door: top/bottom stay
// upright, left reads bottom-to-top, right reads top-to-bottom — like a
// sign oriented toward someone walking along that wall.
function drawNumerals() {
  ctx.save();
  ctx.font = "bold 13px Papyrus, Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(0,0,0,0.32)";
  for (const room of MAZE.hiddenRooms) {
    ctx.save();
    ctx.translate(room.numeralPos.x, room.numeralPos.y);
    if (room.side === "left") ctx.rotate(-Math.PI / 2);
    else if (room.side === "right") ctx.rotate(Math.PI / 2);
    ctx.fillText(room.numeral, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

function drawGoalOrb(pos, r) {
  Engine.drawOrb(ctx, pos, r, { color: MAZE.orbHaloColor, glow: true });
}

function drawEscapeOrb() {
  if (!state.wallPassable) return; // invisible and uncollectable until solved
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
// instead of a flat linear fade.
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
    drawRocks();
    drawNumerals();
    drawEscapeOrb();
    drawTiger();
    drawPlayer();
    drawEatenSequence();
    drawElectrify();
  });

  drawCollapseOverlay();
}

Engine.startLoop(update, render);
