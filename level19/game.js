"use strict";

// ============================================================================
// Constants
// ============================================================================

const CANVAS_W = 900, CANVAS_H = 650;
const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;
const FOG_RADIUS = 130;

const TORCH_COLOR = { r: 255, g: 140, b: 60 };
const ELECTRIFY_DURATION = 0.45; // same brief comic stun every other level's electrified wall uses
const EATEN_DURATION = 1.6; // comic tiger-catch sequence before respawn

// ============================================================================
// Room graph — `state.roomId` selects which room's floors are currently
// live. Every branch in every room (right turn or wrong) is a real,
// full-length corridor with its own transition trigger, so leaving a room
// via ANY open side always travels into a genuinely new room. There's no
// "correct" special-casing here at all — the puzzle is purely topological:
// only one chain of rooms happens to loop back around to the orb, and
// every other branch dead-ends (after at most one more room) into a room
// with nothing but a way back.
// ============================================================================

function currentRoom() {
  return MAZE.rooms[state.roomId];
}
function currentFloors() {
  return currentRoom().floors;
}
function floorList() {
  return Object.values(currentFloors());
}

function crossedTrigger(player, side, triggerValue) {
  if (side === "N") return player.y <= triggerValue;
  if (side === "S") return player.y >= triggerValue;
  if (side === "E") return player.x >= triggerValue;
  return player.x <= triggerValue; // W
}

// ============================================================================
// State
// ============================================================================

const state = {
  phase: "playing", // playing -> stunned -> playing | eaten -> won
  player: { x: MAZE.start.x, y: MAZE.start.y },
  roomId: MAZE.startRoomId,
  stunTimer: 0,
  eatenTimer: 0,
  chasingTiger: null, // set once some room's tiger wakes; follows the player across rooms until caught
};

// One Tiger instance per room that rolled true this pass — keyed by roomId
// so game.js only ever has to look up "is there a dormant hazard in the
// room I'm currently in." Rebuilt by rollTigers() on every restart (initial
// boot AND every death-respawn), not just a true page reload.
let tigers = {};
function rollTigers() {
  tigers = {};
  for (const id of MAZE.tigerRoomCandidates) {
    if (Math.random() < MAZE.tigerChance) tigers[id] = Tiger.spawn(MAZE.tigerSpawn);
  }
}
rollTigers();

function resetAfterDeath() {
  Music.noteDeath();
  state.player.x = MAZE.start.x; state.player.y = MAZE.start.y;
  state.roomId = MAZE.startRoomId;
  state.phase = "playing";
  state.stunTimer = 0;
  state.eatenTimer = 0;
  state.chasingTiger = null;
  rollTigers(); // a fresh placement roll every restart, not just a page reload
}

// The four compass directions a follow-along tiger gets pushed toward when
// it lands in a new room, so it re-appears BEHIND the player (further out
// along the corridor they just arrived through) rather than on top of them.
const OUTWARD = { N: { x: 0, y: -1 }, S: { x: 0, y: 1 }, E: { x: 1, y: 0 }, W: { x: -1, y: 0 } };

// Keeps a chase alive across a room transition: the tiger reappears in the
// NEW room at the same gap distance it had behind the player a moment ago
// (measured just before the transition), pushed back along the corridor
// the player just came through. Preserving that gap — rather than resetting
// it — is what keeps "the tiger always eventually catches you" true even
// though it can now follow through any number of rooms: the gap can only
// ever shrink (the tiger is strictly faster), never get a free reset.
function relocateChasingTiger(exit, playerPosBeforeTransition) {
  const tiger = state.chasingTiger;
  if (!tiger) return;
  const gapDist = Math.hypot(tiger.x - playerPosBeforeTransition.x, tiger.y - playerPosBeforeTransition.y);
  let targetX = exit.toSpawn.x, targetY = exit.toSpawn.y;
  const dir = exit.toSide && OUTWARD[exit.toSide];
  if (dir) { targetX += dir.x * gapDist; targetY += dir.y * gapDist; }
  const resolved = Engine.resolveFloor(targetX, targetY, floorList(), tiger.r);
  tiger.x = resolved.x; tiger.y = resolved.y;
}

function checkExits() {
  const room = currentRoom();
  for (const exit of room.exits) {
    if (crossedTrigger(state.player, exit.side, exit.trigger)) {
      state.roomId = exit.toRoom;
      state.player.x = exit.toSpawn.x;
      state.player.y = exit.toSpawn.y;
      return exit;
    }
  }
  return null;
}

// ============================================================================
// Input — via shared Engine. Standard free movement, no special handling.
// ============================================================================

const input = Engine.initInput();

function unlockAudio() { SFX.start(); Music.start(); Tiger.preload(); Engine.initIdleVoice("../Sounds/"); }
window.addEventListener("pointerdown", unlockAudio, { once: true });
window.addEventListener("keydown", unlockAudio, { once: true });

Engine.wireWinButtons();

// ============================================================================
// Win
// ============================================================================

function triggerWin() {
  state.phase = "won";
  SFX.winChime();
  Music.fadeOutAndStop();
  document.getElementById("winPanel").classList.remove("hidden");
}

// ============================================================================
// Update
// ============================================================================

function update(dt) {
  if (state.phase === "won") return;

  if (state.phase === "eaten") {
    state.eatenTimer += dt;
    if (state.eatenTimer >= EATEN_DURATION) resetAfterDeath();
    return;
  }

  if (state.phase === "stunned") {
    state.stunTimer += dt;
    if (state.stunTimer >= ELECTRIFY_DURATION) state.phase = "playing";
    return;
  }

  const floors = floorList();
  const useVec = input.getMoveVec();
  const playerMoved = useVec.x !== 0 || useVec.y !== 0;
  const desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  const desiredY = state.player.y + useVec.y * MAX_SPEED * dt;
  const resolved = Engine.resolveFloor(desiredX, desiredY, floors, PLAYER_R);
  state.player.x = resolved.x; state.player.y = resolved.y;

  // Room 0's permanent electrified wall — never opens, exactly like
  // level 10's fence. Only relevant while actually in room 0.
  if (state.roomId === "room0" && Engine.isInsideRect(state.player.x, state.player.y, MAZE.wallContactZone, 0)) {
    const zone = MAZE.wallContactZone;
    const zoneCenterY = zone.y + zone.h / 2;
    const knockedY = state.player.y < zoneCenterY ? zone.y - 15 : zone.y + zone.h + 15;
    const resolvedKnock = Engine.resolveFloor(state.player.x, knockedY, floors, PLAYER_R);
    state.player.x = resolvedKnock.x; state.player.y = resolvedKnock.y;
    state.phase = "stunned";
    state.stunTimer = 0;
    Engine.playElectrifyClip();
    return;
  }

  // Exits are never blocked, even mid-chase — a tiger that's already awake
  // follows the player straight through into whichever room they flee to
  // (relocateChasingTiger keeps its distance behind them intact across the
  // jump, which is what actually guarantees the eventual catch now; see
  // that function's comment).
  const playerPosBeforeExit = { x: state.player.x, y: state.player.y };
  const exit = checkExits();
  if (exit) {
    if (state.chasingTiger) relocateChasingTiger(exit, playerPosBeforeExit);
    return;
  }

  // The escape orb only ever matters in room 0 (it's the only room it's
  // defined in) -- reachable exclusively via the north landing spot.
  if (state.roomId === "room0") {
    const d = Math.hypot(state.player.x - MAZE.escapeOrb.x, state.player.y - MAZE.escapeOrb.y);
    if (d < MAZE.escapeOrb.r) { triggerWin(); return; }
  }

  // A dormant tiger in whatever room the player is now in wakes the
  // instant they're in it (and stays "the" chase until caught — only one
  // tiger is ever active at a time, so wandering into a second hazard room
  // mid-chase doesn't wake it yet).
  if (!state.chasingTiger) {
    const dormant = tigers[state.roomId];
    if (dormant && !dormant.caught) state.chasingTiger = dormant;
  }
  if (state.chasingTiger && !state.chasingTiger.caught) {
    const result = Tiger.update(state.chasingTiger, dt, state.player, floors, PLAYER_R, MAX_SPEED, playerMoved);
    if (result.caught) {
      state.phase = "eaten";
      state.eatenTimer = 0;
    }
  }
}

// ============================================================================
// Render
// ============================================================================

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

function drawFloors() {
  const litColor = currentRoom().isWrong ? MAZE.floorLitWrong : MAZE.floorLitMain;
  Engine.drawFloors(ctx, currentFloors(), { litColor });
}

function drawWallBlock() {
  if (state.roomId !== "room0") return;
  const w = MAZE.wallBlock;
  ctx.fillStyle = "#3a3d4d";
  ctx.strokeStyle = "#50556b";
  ctx.lineWidth = 2;
  ctx.fillRect(w.x, w.y, w.w, w.h);
  ctx.strokeRect(w.x, w.y, w.w, w.h);
}

function drawTorches() {
  Engine.drawTorches(ctx, currentRoom().torches, { color: TORCH_COLOR });
}

function drawEscapeOrb() {
  if (state.roomId !== "room0") return;
  Engine.drawOrb(ctx, MAZE.escapeOrb, MAZE.escapeOrb.r, { color: MAZE.orbHaloColor, glow: true });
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
  if (state.phase === "eaten") return; // drawEatenSequence takes over instead
  let fillColor = "#eee", ringColor = "rgba(220,220,230,0.9)";
  let jitterX = 0, jitterY = 0;
  if (state.phase === "stunned") {
    jitterX = (Math.random() - 0.5) * 6;
    jitterY = (Math.random() - 0.5) * 6;
    fillColor = Math.random() > 0.5 ? "#fff7c2" : "#eee";
    ringColor = "rgba(255,240,140,0.95)";
  }
  ctx.save();
  ctx.translate(state.player.x + jitterX, state.player.y + jitterY);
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

function render() {
  Engine.renderWithFog(ctx, CANVAS_W, CANVAS_H, state.player, FOG_RADIUS, () => {
    drawFloors();
    drawWallBlock();
    drawTorches();
    drawEscapeOrb();
    drawTiger();
    drawPlayer();
    drawEatenSequence();
    drawElectrify();
  });
}

Engine.startLoop(update, render);
