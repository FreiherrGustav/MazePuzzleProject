"use strict";

// ============================================================================
// Constants
// ============================================================================

// CANVAS_W/CANVAS_H/CORR_W/MAIN_HUB_SIZE are declared once in maze-data.js
// (which loads first) and reused here.
const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;
const FOG_RADIUS = 130;

const FLOOR_LIT = "#2c3049";
const TORCH_COLOR = { r: 255, g: 140, b: 60 };

const FALL_DURATION = 0.6;
const EATEN_DURATION = 1.6;
const TIGER_WAKE_DELAY = 2.0;
const FLOOR_TRAP_TRIGGER_DIST = 40; // proximity to a room's own center (450,325) that springs a floor/portal trap

// ============================================================================
// Puzzle roll -- every destination room's own sconce pattern + trap is
// rolled fresh on boot and on every full reset (see resetToStart()), same
// "no attempt can be solved from memory of a previous one" convention
// level13/14/15/17 already use for their own riddle/button rolls.
// ============================================================================

let destinationRooms = MAZE.destinationRooms;
let tigers = {};

function rerollPuzzle() {
  destinationRooms = HIDDEN_ROOMS.map((door, i) => buildDestinationRoom(door, i, MINOTAUR_ROOM_INDEX));
  tigers = {};
  destinationRooms.forEach((room, i) => {
    if (room.trapType === "tiger") tigers[i] = Tiger.spawn({ x: 450, y: 325 });
  });
}
rerollPuzzle();

// ============================================================================
// State
// ============================================================================

const state = {
  // "hub": shared big-room frame. "room": inside destinationRooms[currentRoomIdx].
  location: "hub",
  currentRoomIdx: null,
  currentEntrySafe: true, // computed the instant a room is entered -- suppresses that room's own trap for this visit when true

  hintSide: null, // null until the first room is entered -- no wrong answer possible yet
  correctCount: 0,
  unlocked: false,

  phase: "playing", // playing -> falling -> playing (reroll) | playing -> eaten -> playing (reroll) | playing -> won
  player: { x: MAZE.start.x, y: MAZE.start.y },

  touchingButtons: new Array(MAZE.hiddenRooms.length).fill(false),

  fallTimer: 0,
  eatenTimer: 0,
  tigerWakeTimer: 0,
  chasingTiger: null,
};

function resetToStart() {
  rerollPuzzle();
  state.location = "hub";
  state.currentRoomIdx = null;
  state.currentEntrySafe = true;
  state.hintSide = null;
  state.correctCount = 0;
  state.unlocked = false;
  state.phase = "playing";
  state.player.x = MAZE.start.x;
  state.player.y = MAZE.start.y;
  state.touchingButtons.fill(false);
  state.fallTimer = 0;
  state.eatenTimer = 0;
  state.tigerWakeTimer = 0;
  state.chasingTiger = null;
  minotaurGlimpse = null;
  Music.setIntense(false);
}

// ============================================================================
// Input -- via shared Engine.
// ============================================================================

const input = Engine.initInput();

function unlockAudio() {
  SFX.start(); Music.start(); Tiger.preload(); Minotaur.preload();
  Engine.initIdleVoice("../Sounds/");
}
window.addEventListener("pointerdown", unlockAudio, { once: true });
window.addEventListener("keydown", unlockAudio, { once: true });

Engine.wireWinButtons();

// ============================================================================
// Outcomes
// ============================================================================

function triggerFall(cue) {
  state.phase = "falling";
  state.fallTimer = 0;
  cue();
  Engine.playFallScream();
  Music.setIntense(true);
}

function triggerEaten() {
  state.phase = "eaten";
  state.eatenTimer = 0;
  Music.setIntense(true);
}

function triggerWin() {
  state.phase = "won";
  SFX.winChime();
  Music.fadeOutAndStop();
  document.getElementById("winPanel").classList.remove("hidden");
}

// ============================================================================
// Hub mode
// ============================================================================

function currentHubFloorList() {
  const list = [];
  for (const key in MAZE.floors) {
    if (key === MAZE.northBranchKey && !state.unlocked) continue;
    list.push(MAZE.floors[key]);
  }
  return list;
}

// Entering a destination room -- resolves whether this is a "correct"
// continuation of the chain (or the free first pick) BEFORE the player has
// necessarily looked at anything; the sconces they'll see just show what
// this function already decided. A correct entry updates hintSide/
// correctCount and may unlock the exit; an incorrect one just arms this
// room's own pre-rolled trap for the checkRoomHazards() pass below (an
// empty roll stays fully harmless, same as any other dead end).
function enterRoom(i) {
  const room = destinationRooms[i];
  const isCorrect = state.hintSide === null || room.hubSide === state.hintSide;
  state.currentEntrySafe = isCorrect;
  state.location = "room";
  state.currentRoomIdx = i;
  state.player.x = room.spawn.x;
  state.player.y = room.spawn.y;
  state.tigerWakeTimer = 0;

  if (room.isMinotaurRoom) SFX.minotaurBreathing();

  if (isCorrect) {
    state.hintSide = resolveHint(room);
    state.correctCount += 1;
    if (state.correctCount >= 4 && !state.unlocked) {
      state.unlocked = true;
      SFX.doorUnlock();
    }
  }
}

function checkButtons() {
  if (state.phase !== "playing" || state.location !== "hub") return;
  for (let i = 0; i < MAZE.hiddenRooms.length; i++) {
    const b = MAZE.hiddenRooms[i].button;
    const d = Math.hypot(state.player.x - b.x, state.player.y - b.y);
    const touching = d < b.r;
    if (touching && !state.touchingButtons[i]) enterRoom(i);
    state.touchingButtons[i] = touching;
  }
}

function checkEscapeOrb() {
  if (state.phase !== "playing" || state.location !== "hub" || !state.unlocked) return;
  const d = Math.hypot(state.player.x - MAZE.escapeOrb.x, state.player.y - MAZE.escapeOrb.y);
  if (d < MAZE.escapeOrb.r) triggerWin();
}

// ============================================================================
// Room mode
// ============================================================================

function currentRoom() { return destinationRooms[state.currentRoomIdx]; }

function currentRoomFloorList() {
  const room = currentRoom();
  return [room.floors.hub, room.floors.entrance];
}

// Crossing back out this room's own single entrance -- same single-axis
// threshold check every side in this project already uses, safe here
// specifically because each destination room only ever has ONE exit (no
// same-side-ambiguity risk, unlike the hub's own multi-button sides).
function checkRoomExit() {
  const room = currentRoom();
  const hit = room.entranceSide === "N" ? state.player.y <= room.trigger
    : room.entranceSide === "S" ? state.player.y >= room.trigger
    : room.entranceSide === "E" ? state.player.x >= room.trigger
    : state.player.x <= room.trigger; // W
  if (!hit) return;
  const door = MAZE.hiddenRooms[state.currentRoomIdx];
  state.location = "hub";
  state.player.x = door.roomMouth.x;
  state.player.y = door.roomMouth.y;
  state.chasingTiger = null;
}

function checkRoomHazards(dt, floors, playerMoved) {
  const room = currentRoom();
  if (state.currentEntrySafe || !room.trapType) return;

  if (room.trapType === "tiger") {
    if (state.chasingTiger && !state.chasingTiger.caught) {
      const result = Tiger.update(state.chasingTiger, dt, state.player, floors, PLAYER_R, MAX_SPEED, playerMoved);
      if (result.caught) triggerEaten();
      return;
    }
    state.tigerWakeTimer += dt;
    if (state.tigerWakeTimer >= TIGER_WAKE_DELAY) state.chasingTiger = tigers[state.currentRoomIdx];
    return;
  }

  // floor / portal
  const d = Math.hypot(state.player.x - 450, state.player.y - 325);
  if (d < FLOOR_TRAP_TRIGGER_DIST) {
    triggerFall(room.trapType === "portal" ? SFX.portalFallCue : SFX.fallWhistle);
  }
}

// ============================================================================
// Update
// ============================================================================

function update(dt) {
  if (state.phase === "won") return;

  if (state.phase === "falling") {
    state.fallTimer += dt;
    if (state.fallTimer >= FALL_DURATION) resetToStart();
    return;
  }
  if (state.phase === "eaten") {
    state.eatenTimer += dt;
    if (state.eatenTimer >= EATEN_DURATION) resetToStart();
    return;
  }

  const floors = state.location === "hub" ? currentHubFloorList() : currentRoomFloorList();
  const useVec = input.getMoveVec();
  const desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  const desiredY = state.player.y + useVec.y * MAX_SPEED * dt;
  const resolved = Engine.resolveFloor(desiredX, desiredY, floors, PLAYER_R);
  state.player.x = resolved.x; state.player.y = resolved.y;
  const playerMoved = useVec.x !== 0 || useVec.y !== 0;

  if (state.location === "hub") {
    checkButtons();
    checkEscapeOrb();
  } else {
    checkRoomHazards(dt, floors, playerMoved);
    if (state.phase !== "playing") return;
    checkRoomExit();
  }
}

// ============================================================================
// Render
// ============================================================================

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

function drawHubFloors() {
  const floors = { ...MAZE.floors };
  if (!state.unlocked) delete floors[MAZE.northBranchKey];
  Engine.drawFloors(ctx, floors, { hiddenKeys: MAZE.hiddenFloorKeys, litColor: FLOOR_LIT });
}

function drawTorches() {
  Engine.drawTorches(ctx, MAZE.torches, { color: TORCH_COLOR });
}

function drawNumerals() {
  ctx.save();
  ctx.font = "bold 13px Papyrus, Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(0,0,0,0.32)";
  for (const room of MAZE.hiddenRooms) {
    ctx.save();
    ctx.translate(room.numeralPos.x, room.numeralPos.y);
    if (room.hubSide === "left") ctx.rotate(-Math.PI / 2);
    else if (room.hubSide === "right") ctx.rotate(Math.PI / 2);
    ctx.fillText(room.numeral, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

function drawGoalOrb(pos, r) {
  Engine.drawOrb(ctx, pos, r, { color: MAZE.orbHaloColor, glow: true });
}

function drawEscapeOrb() {
  if (!state.unlocked) return;
  drawGoalOrb(MAZE.escapeOrb, MAZE.escapeOrb.r);
}

function drawRoomFloors() {
  const room = currentRoom();
  Engine.drawFloors(ctx, room.floors, { litColor: FLOOR_LIT });
}

// Each sconce is a small dot on its wall, lit (warm glow) or dark
// (plain, unlit) per that room's own rolled pattern -- the entire puzzle
// hint, nothing else in the room tells the player anything.
// Lit sconces are drawn as genuine torches -- Engine.drawTorches, same
// TORCH_COLOR every other torch in this level (and most of this project)
// already uses, so they're visually identical to the hub's own torches,
// not a distinct custom look. A missing sconce draws nothing at all: the
// wall is simply bare where a torch would otherwise be, not a dark/
// "unlit" marker -- the absence itself is the tell.
function drawSconces() {
  const room = currentRoom();
  const litPositions = room.sconces.filter((s) => s.lit).map((s) => s.pos);
  Engine.drawTorches(ctx, litPositions, { color: TORCH_COLOR });
}

function drawMinotaurVignette() {
  const room = currentRoom();
  if (!room.isMinotaurRoom) return;
  if (!minotaurGlimpse) minotaurGlimpse = Minotaur.spawn([room.minotaurSpot]);
  Minotaur.draw(ctx, minotaurGlimpse);
}
let minotaurGlimpse = null;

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

function drawFallingSequence() {
  if (state.phase !== "falling") return;
  const p = Math.min(1, state.fallTimer / FALL_DURATION);
  ctx.save();
  ctx.globalAlpha = Math.max(0, 1 - p);
  ctx.translate(state.player.x, state.player.y);
  ctx.scale(1 - p * 0.85, 1 - p * 0.85);
  ctx.rotate(p * Math.PI * 2);
  Engine.drawPlayerFigure(ctx, { x: 0, y: 0 }, PLAYER_R, {});
  ctx.restore();
}

function drawPlayer() {
  if (state.phase === "eaten" || state.phase === "falling") return;
  ctx.save();
  ctx.translate(state.player.x, state.player.y);
  Engine.drawPlayerFigure(ctx, state.player, PLAYER_R, {});
  ctx.restore();
}

function drawHubScene() {
  drawHubFloors();
  drawTorches();
  drawNumerals();
  drawEscapeOrb();
  drawPlayer();
}

function drawRoomScene() {
  drawRoomFloors();
  drawSconces();
  drawMinotaurVignette();
  drawTiger();
  drawPlayer();
  drawEatenSequence();
  drawFallingSequence();
}

function render() {
  Engine.renderWithFog(ctx, CANVAS_W, CANVAS_H, state.player, FOG_RADIUS, () => {
    if (state.location === "hub") drawHubScene();
    else drawRoomScene();
  });
}

Engine.startLoop(update, render);
