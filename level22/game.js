"use strict";

// ============================================================================
// Constants
// ============================================================================

const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;
const FOG_RADIUS = 130;

const TORCH_COLOR = { r: 255, g: 140, b: 60 };
const EATEN_DURATION = 1.6; // matches level 17's tiger-catch comic sequence
const FALL_DURATION = 1.1; // floor-collapse trap AND the void bridge -- same comic sequence either way
const FLOOR_TRAP_TRIGGER_DIST = 26; // how close to a floor-trap room's hub center before it gives way
const BRIDGE_CUE_RANGE = 140; // how far out the void bridge's guiding hum is audible from

// ============================================================================
// Room graph — same technique as level 17: state.roomId selects which
// room's floors are live; every branch is a real, full-length corridor
// with its own transition trigger.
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

// The void bridge is stored as a line segment (see maze-data.js's
// room.bridge) rather than a rect, since it's diagonal and this engine's
// collision system only knows axis-aligned rects. These two helpers are
// the only place that matters: unsigned point-to-segment distance for
// "how far off the bridge am I" (fall check + cue loudness), and a signed
// perpendicular distance for "which side is the bridge on" (cue panning).
function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq > 0 ? ((px - x1) * dx + (py - y1) * dy) / lenSq : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}
function sideOfSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  return (dx * (py - y1) - dy * (px - x1)) / len;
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
// State
// ============================================================================

const state = {
  phase: "playing", // playing -> eaten | falling -> playing (respawn) | won
  player: { x: MAZE.start.x, y: MAZE.start.y },
  roomId: MAZE.startRoomId,
  eatenTimer: 0,
  fallTimer: 0,
  chasingTiger: null, // the roaming trap tiger, once woken (follows across rooms, guaranteed catch)
  finalTiger: null, // the finale's scripted, beatable chase
  finalTigerSpawned: false,
};

// One Tiger instance per room maze-data.js assigned trapType "tiger". Both
// the maze topology and these trap assignments reroll on every death (see
// resetAfterDeath), so `tigers` is rebuilt alongside a fresh MAZE rather
// than being a fixed, page-load-only set.
let tigers = {};
function spawnTrapTigers() {
  tigers = {};
  for (const [id, room] of Object.entries(MAZE.rooms)) {
    if (room.trapType === "tiger") tigers[id] = Tiger.spawn({ x: 450, y: 325 });
  }
}
spawnTrapTigers();

function resetAfterDeath() {
  Music.noteDeath();
  MAZE = buildMaze(); // fresh topology + trap-type rolls + bridge position every life
  state.player.x = MAZE.start.x; state.player.y = MAZE.start.y;
  state.roomId = MAZE.startRoomId;
  state.phase = "playing";
  state.eatenTimer = 0;
  state.fallTimer = 0;
  state.chasingTiger = null;
  state.finalTiger = null;
  state.finalTigerSpawned = false;
  spawnTrapTigers();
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
// Input — via shared Engine. Standard free movement, no special handling.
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

function triggerFall() {
  state.phase = "falling";
  state.fallTimer = 0;
  SFX.fallWhistle();
  Engine.playFallScream();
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

  if (state.phase === "falling") {
    state.fallTimer += dt;
    if (state.fallTimer >= FALL_DURATION) resetAfterDeath();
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

  // Floor-collapse trap (wrong rooms) -- triggers once the player actually
  // walks into the room's own hub, not just crosses the entry threshold.
  if (room.trapType === "floor") {
    const d = Math.hypot(state.player.x - 450, state.player.y - 325);
    if (d < FLOOR_TRAP_TRIGGER_DIST) { triggerFall(); return; }
  }

  // The void bridge (corridor2 only) -- `floors.hub` still covers the
  // whole square (so movement itself is never blocked), but standing
  // anywhere in it OFF the diagonal bridge band is instant death.
  if (room.isVoid) {
    const b = room.bridge;
    const dist = distToSegment(state.player.x, state.player.y, b.x1, b.y1, b.x2, b.y2);
    // A guiding hum, same "discover the hidden safe path by ear" pattern
    // as level 10's hiddenExitVoice -- louder the closer the player is to
    // the bridge's own centerline, panned toward whichever side it's on.
    const side = sideOfSegment(state.player.x, state.player.y, b.x1, b.y1, b.x2, b.y2);
    SFX.setBridgeCue(1 - Math.min(1, dist / BRIDGE_CUE_RANGE), Math.max(-1, Math.min(1, side / BRIDGE_CUE_RANGE)));

    const overHub = Engine.isInsideRect(state.player.x, state.player.y, room.hub, 0);
    if (overHub && dist > b.halfWidth) { triggerFall(); return; }
  } else {
    SFX.setBridgeCue(0, 0);
  }

  // Exits are never blocked -- a tiger that's already awake follows the
  // player straight through into whichever room they flee to (see
  // relocateChasingTiger, which is what actually guarantees the eventual
  // catch now, by preserving the distance-behind across the jump).
  const playerPosBeforeExit = { x: state.player.x, y: state.player.y };
  const exit = checkExits();
  if (exit) {
    if (state.chasingTiger) relocateChasingTiger(exit, playerPosBeforeExit);
    return;
  }

  // The escape orb only matters in the final room.
  if (state.roomId === "finalRoom") {
    const orb = room.escapeOrb;
    const d = Math.hypot(state.player.x - orb.x, state.player.y - orb.y);
    if (d < orb.r) { triggerWin(); return; }
  }

  // A dormant trap tiger in whatever room the player is now in wakes the
  // instant they're in it, and stays "the" chase until caught.
  if (!state.chasingTiger) {
    const dormant = tigers[state.roomId];
    if (dormant && !dormant.caught) state.chasingTiger = dormant;
  }
  if (state.chasingTiger && !state.chasingTiger.caught) {
    const result = Tiger.update(state.chasingTiger, dt, state.player, floors, PLAYER_R, MAX_SPEED, playerMoved);
    if (result.caught) { state.phase = "eaten"; state.eatenTimer = 0; return; }
  }

  // The finale's scripted, beatable chase -- only if a trap tiger isn't
  // already hunting the player.
  if (state.roomId === "finalRoom" && !state.chasingTiger) {
    if (!state.finalTigerSpawned && crossedTrigger(state.player, room.chaseTravelSide, room.midTrigger)) {
      state.finalTiger = Tiger.spawn(room.tigerSpawnPoint, { speedMult: MAZE.finalTigerSpeedMult });
      state.finalTigerSpawned = true;
    }
    if (state.finalTiger && !state.finalTiger.caught) {
      const result = Tiger.update(state.finalTiger, dt, state.player, floors, PLAYER_R, MAX_SPEED, playerMoved);
      if (result.caught) { state.phase = "eaten"; state.eatenTimer = 0; }
    }
  }
}

// ============================================================================
// Render
// ============================================================================

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

function drawFloors() {
  const room = currentRoom();
  const litColor = room.isWrong ? MAZE.floorLitWrong : MAZE.floorLitMain;
  if (!room.isVoid) {
    Engine.drawFloors(ctx, currentFloors(), { litColor, hiddenKeys: [] });
    return;
  }
  // The void room: `hub` and the room's own two branches are real floor
  // (for collision -- untouched, full overlap, same as every other room),
  // but drawn from a SEPARATE set of rects that stop exactly at the hub's
  // edge (`room.voidDrawRects`, built once in maze-data.js) instead of the
  // real ones -- painting the real (overlapping) rects would bleed 35px of
  // lit floor into the void; painting nothing at all for those keys would
  // leave a gap between the lit corridor and the black square. `hub`
  // itself is skipped entirely, same hiddenFloorKeys convention every
  // other level already uses, leaving it to read as pure black against
  // the canvas's own black background.
  const visualFloors = {};
  for (const [key, rect] of Object.entries(currentFloors())) {
    if (key === "hub") continue;
    visualFloors[key] = room.voidDrawRects[key] || rect;
  }
  Engine.drawFloors(ctx, visualFloors, { litColor, hiddenKeys: [] });
}

function drawTorches() {
  Engine.drawTorches(ctx, currentRoom().torches, { color: TORCH_COLOR });
}

function drawEscapeOrb() {
  if (state.roomId !== "finalRoom") return;
  const orb = currentRoom().escapeOrb;
  Engine.drawOrb(ctx, orb, orb.r, { color: MAZE.orbHaloColor, glow: true });
}

function activeTiger() {
  return state.chasingTiger || state.finalTiger;
}

function drawTiger() {
  const t = activeTiger();
  if (!t || t.caught) return;
  Tiger.draw(ctx, t);
}

function drawEatenSequence() {
  const t = activeTiger();
  if (state.phase !== "eaten" || !t) return;
  const progress = Math.min(1, state.eatenTimer / EATEN_DURATION);
  Tiger.draw(ctx, t, progress);
  Tiger.drawEaten(ctx, state.player, progress, PLAYER_R);
}

function drawPlayer() {
  if (state.phase === "eaten" || state.phase === "falling") return;
  ctx.save();
  ctx.translate(state.player.x, state.player.y);
  Engine.drawPlayerFigure(ctx, state.player, PLAYER_R, { color: "#eee", ringColor: "rgba(220,220,230,0.9)" });
  ctx.restore();
}

// Comic "floor gives way" sequence -- the player shrinks and spins down
// into a growing dark hole. Reused as-is for the void bridge's fall too --
// visually it's still "you dropped into blackness," just from a different
// trigger.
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

// The final room drops fog of war entirely -- the tiger ambush there is a
// timed race, not a stealth reveal, and being unable to see the tiger
// spawn behind you made the otherwise-fair chase feel like it was
// catching the player by surprise.
function render() {
  if (state.roomId === "finalRoom") {
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    drawScene();
    return;
  }
  Engine.renderWithFog(ctx, CANVAS_W, CANVAS_H, state.player, FOG_RADIUS, drawScene);
}

Engine.startLoop(update, render);
