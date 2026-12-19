"use strict";

// ============================================================================
// Constants
// ============================================================================

const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;
const FOG_RADIUS = 130;

const TORCH_COLOR = { r: 255, g: 140, b: 60 };
const EATEN_DURATION = 1.6;
const FALL_DURATION = 1.1; // shared by every portal fall AND the ambient floor-collapse trap
const FLOOR_TRAP_TRIGGER_DIST = 26; // how close to a trap room's hub center before it fires

// ============================================================================
// Room graph — same technique as level 19/21: state.roomId selects which
// room's floors are live. Stage 0 grows lazily; stages 1-4 are pre-built
// in full by buildGuidedStage, so `ensureRoom` is simply absent there.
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

// Forces the first stage-0 portal to show up quickly instead of leaving it
// entirely to the per-room random roll: clockwise compass order N->E->S->
// W->N, so a right turn is exactly one step clockwise from the heading
// that led into the CURRENT room and a left turn exactly one step
// counter-clockwise -- same formula level 19/20 already use for their own
// right-turn counters, just tracking both rotational directions and
// requiring them to be CONSECUTIVE (not cumulative) here.
const DIR_INDEX = { N: 0, E: 1, S: 2, W: 3 };
function turnKind(lastHeading, newSide) {
  if (!lastHeading) return null; // the very first door crossed establishes a heading, isn't relative to anything yet
  const diff = (DIR_INDEX[newSide] - DIR_INDEX[lastHeading] + 4) % 4;
  if (diff === 1) return "right";
  if (diff === 3) return "left";
  return null; // straight through or a full U-turn -- neither extends a turn streak
}

const SAME_DIRECTION_FORCE_THRESHOLD = 4; // "going in 1 direction for 4 consecutive times"
const SAME_TURN_FORCE_THRESHOLD = 3; // "3 rights or 3 lefts" -- "makes a complete circle"

// Updates the two streaks off of an exit that's just been crossed --
// called for EVERY stage-0 transition, including ones into already-built
// rooms (backtracking through a dead end's own return trip, say), since a
// direction change there is just as real as one into brand new territory.
// Only the RETURN VALUE (whether either streak has now cleared its
// threshold) actually matters for forcing anything, and that's only ever
// acted on for a `pending` exit -- see checkExits() below.
function updateStreaksAndCheckForce(exit) {
  const isSameDirection = exit.side === state.lastHeading;
  state.sameDirectionStreak = isSameDirection ? state.sameDirectionStreak + 1 : 1;

  const turn = turnKind(state.lastHeading, exit.side);
  if (turn) {
    state.turnStreakCount = turn === state.turnStreakDir ? state.turnStreakCount + 1 : 1;
    state.turnStreakDir = turn;
  } else if (!isSameDirection) {
    // A straight-through (turn===null with isSameDirection also false only
    // happens on a U-turn) or a genuine reversal breaks any turn streak in
    // progress; a plain continuation of the same heading leaves it alone,
    // since it was never a turn either way.
    state.turnStreakCount = 0;
    state.turnStreakDir = null;
  }

  state.lastHeading = exit.side;

  return state.sameDirectionStreak >= SAME_DIRECTION_FORCE_THRESHOLD
    || state.turnStreakCount >= SAME_TURN_FORCE_THRESHOLD;
}

function checkExits() {
  const room = currentRoom();
  for (const exit of room.exits) {
    if (crossedTrigger(state.player, exit.side, exit.trigger)) {
      const shouldForce = state.stage === 0 ? updateStreaksAndCheckForce(exit) : false;
      const targetRoom = exit.pending ? MAZE.ensureRoom(exit, { forcePortal: shouldForce }) : MAZE.rooms[exit.toRoom];
      state.roomId = targetRoom.id;
      state.player.x = exit.toSpawn.x;
      state.player.y = exit.toSpawn.y;
      return exit;
    }
  }
  return null;
}

// ============================================================================
// State
// ============================================================================

const state = {
  phase: "playing", // playing -> eaten | falling -> playing (respawn) | won
  player: { x: MAZE.start.x, y: MAZE.start.y },
  roomId: MAZE.startRoomId,
  stage: 0,
  pendingAdvance: false, // true while a FALLING sequence is a true-portal advance rather than a death
  chasingTiger: null, // stage-0-only ambient dead-end trap tiger
  eatenTimer: 0,
  fallTimer: 0,
  // Stage-0-only streak tracking that forces the first portal -- see
  // updateStreaksAndCheckForce() above. Reset on every fresh stage-0 maze
  // (a full restart or the very start of a life); irrelevant during
  // stages 1-4, but cleared on advanceStage() too for cleanliness.
  lastHeading: null,
  sameDirectionStreak: 0,
  turnStreakDir: null,
  turnStreakCount: 0,
};

// Full restart, back to stage 0 -- both an ordinary trap death (tiger/
// floor/false portal) and "took any other path than the lights indicated"
// end up here, since a wrong turn in a guided stage IS a false portal.
function resetToStageZero() {
  Music.noteDeath();
  state.stage = 0;
  MAZE = buildMazeForStage(0);
  state.player.x = MAZE.start.x; state.player.y = MAZE.start.y;
  state.roomId = MAZE.startRoomId;
  state.pendingAdvance = false;
  state.chasingTiger = null;
  state.phase = "playing";
  state.eatenTimer = 0;
  state.fallTimer = 0;
  state.lastHeading = null;
  state.sameDirectionStreak = 0;
  state.turnStreakDir = null;
  state.turnStreakCount = 0;
}

// A true portal's fall sequence finishing -- advance to the next stage's
// freshly-built guided corridor, "recentered at the start of the room."
function advanceStage() {
  state.stage += 1;
  MAZE = buildMazeForStage(state.stage);
  state.player.x = MAZE.start.x; state.player.y = MAZE.start.y;
  state.roomId = MAZE.startRoomId;
  state.pendingAdvance = false;
  state.chasingTiger = null;
  state.phase = "playing";
  state.eatenTimer = 0;
  state.fallTimer = 0;
  state.lastHeading = null;
  state.sameDirectionStreak = 0;
  state.turnStreakDir = null;
  state.turnStreakCount = 0;
}

const OUTWARD = { N: { x: 0, y: -1 }, S: { x: 0, y: 1 }, E: { x: 1, y: 0 }, W: { x: -1, y: 0 } };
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

// ============================================================================
// Input — via shared Engine. Standard free movement.
// ============================================================================

const input = Engine.initInput();

function unlockAudio() { SFX.start(); Music.start(); Tiger.preload(); Engine.initIdleVoice("../Sounds/"); }
window.addEventListener("pointerdown", unlockAudio, { once: true });
window.addEventListener("keydown", unlockAudio, { once: true });

Engine.wireWinButtons();

// ============================================================================
// Outcomes
// ============================================================================

function triggerWin() {
  state.phase = "won";
  SFX.winChime();
  Music.fadeOutAndStop();
  document.getElementById("winPanel").classList.remove("hidden");
}

// An ordinary death -- tiger catch, floor collapse, or a FALSE portal.
// Always the normal fall-whistle/scream cue, always ends at resetToStageZero().
function triggerFall() {
  state.phase = "falling";
  state.fallTimer = 0;
  state.pendingAdvance = false;
  SFX.fallWhistle();
  Engine.playFallScream();
}

// A TRUE portal -- same falling-hole visual, but "Ah portal fall.mp3"
// (echoing away) instead of the falling scream, and it advances the stage
// instead of restarting.
function triggerPortalAdvance() {
  state.phase = "falling";
  state.fallTimer = 0;
  state.pendingAdvance = true;
  SFX.portalFallCue();
}

// ============================================================================
// Update
// ============================================================================

function update(dt) {
  if (state.phase === "won") return;

  if (state.phase === "eaten") {
    state.eatenTimer += dt;
    if (state.eatenTimer >= EATEN_DURATION) resetToStageZero();
    return;
  }

  if (state.phase === "falling") {
    state.fallTimer += dt;
    if (state.fallTimer >= FALL_DURATION) {
      if (state.pendingAdvance) advanceStage();
      else resetToStageZero();
    }
    return;
  }

  const floors = floorList();
  const useVec = input.getMoveVec();
  const playerMoved = useVec.x !== 0 || useVec.y !== 0;

  const desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  const desiredY = state.player.y + useVec.y * MAX_SPEED * dt;
  const resolved = Engine.resolveFloor(desiredX, desiredY, floors, PLAYER_R);
  state.player.x = resolved.x; state.player.y = resolved.y;

  const room = currentRoom();

  if (room.trapType === "floor" || room.trapType === "portal") {
    const d = Math.hypot(state.player.x - 450, state.player.y - 325);
    if (d < FLOOR_TRAP_TRIGGER_DIST) {
      if (room.trapType === "floor") { triggerFall(); return; }
      if (room.portalTrue) triggerPortalAdvance(); else triggerFall();
      return;
    }
  }

  // Ambient dead-end tiger trap -- stage 0 only, same "dormant tiger tied
  // to a room, wakes the instant you're found in it" convention as every
  // other level in this family.
  if (!state.chasingTiger && room.trapType === "tiger") {
    if (!room.trapTiger) room.trapTiger = Tiger.spawn({ x: 450, y: 325 });
    state.chasingTiger = room.trapTiger;
  }

  if (state.chasingTiger && !state.chasingTiger.caught) {
    const result = Tiger.update(state.chasingTiger, dt, state.player, floors, PLAYER_R, MAX_SPEED, playerMoved);
    if (result.caught) { state.phase = "eaten"; state.eatenTimer = 0; return; }
  }

  const playerPosBeforeExit = { x: state.player.x, y: state.player.y };
  const exit = checkExits();
  if (exit) {
    if (state.chasingTiger) relocateChasingTiger(exit, playerPosBeforeExit);
    return;
  }

  if (room.escapeOrb) {
    const d = Math.hypot(state.player.x - room.escapeOrb.x, state.player.y - room.escapeOrb.y);
    if (d < room.escapeOrb.r) { triggerWin(); return; }
  }
}

// ============================================================================
// Render
// ============================================================================

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

function drawFloors() {
  const room = currentRoom();
  const litColor = room.isDeadEnd ? MAZE.floorLitDead : MAZE.floorLitMain;
  Engine.drawFloors(ctx, currentFloors(), { litColor });
}

function drawTorches() {
  Engine.drawTorches(ctx, currentRoom().torches, { color: TORCH_COLOR });
}

function drawEscapeOrb() {
  const room = currentRoom();
  if (!room.escapeOrb) return;
  Engine.drawOrb(ctx, room.escapeOrb, room.escapeOrb.r, { color: MAZE.orbHaloColor, glow: true });
}

function drawTiger() {
  if (state.chasingTiger && !state.chasingTiger.caught) Tiger.draw(ctx, state.chasingTiger);
}

function drawEatenSequence() {
  if (state.phase !== "eaten" || !state.chasingTiger) return;
  const progress = Math.min(1, state.eatenTimer / EATEN_DURATION);
  Tiger.draw(ctx, state.chasingTiger, progress);
  Tiger.drawEaten(ctx, state.player, progress, PLAYER_R);
}

function drawPlayer() {
  if (state.phase === "eaten" || state.phase === "falling") return;
  ctx.save();
  ctx.translate(state.player.x, state.player.y);
  Engine.drawPlayerFigure(ctx, state.player, PLAYER_R, { color: "#eee", ringColor: "rgba(220,220,230,0.9)" });
  ctx.restore();
}

// Comic "floor gives way" sequence -- shared visual for every fall,
// portal or otherwise; only the SFX differs (see triggerFall/
// triggerPortalAdvance above).
function drawFallingSequence() {
  if (state.phase !== "falling") return;
  const progress = Math.min(1, state.fallTimer / FALL_DURATION);
  const p = state.player;
  const holeR = PLAYER_R * (1.5 + progress * 3);
  ctx.save();
  ctx.globalAlpha = Math.min(1, progress * 2.5);
  ctx.fillStyle = "#000";
  ctx.beginPath(); ctx.arc(p.x, p.y, holeR, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  const shrink = Math.max(0.02, 1 - progress);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(progress * 10);
  ctx.scale(shrink, shrink);
  ctx.globalAlpha = Math.max(0, 1 - progress * 1.2);
  Engine.drawPlayerFigure(ctx, { x: 0, y: 0 }, PLAYER_R, { color: "#eee", ringColor: "rgba(220,220,230,0.9)" });
  ctx.restore();
}

function drawScene() {
  drawFloors();
  drawTorches();
  drawEscapeOrb();
  drawTiger();
  drawPlayer();
  drawEatenSequence();
  drawFallingSequence();
}

function render() {
  Engine.renderWithFog(ctx, CANVAS_W, CANVAS_H, state.player, FOG_RADIUS, drawScene);
}

Engine.startLoop(update, render);
