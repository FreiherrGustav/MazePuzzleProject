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
  destinationRooms = HIDDEN_ROOMS.map((door, i) => buildDestinationRoom(door, i));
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
  // "escape": inside MAZE.escapeRoom, its own separately-rendered frame.
  location: "hub",
  currentRoomIdx: null,
  currentEntrySafe: true, // computed the instant a room is entered -- suppresses that room's own trap for this visit when true

  hintSide: null, // null until the first room is entered -- no wrong answer possible yet
  correctCount: 0,
  unlocked: false,
  roomEntryCount: 0, // every enterRoom() call this attempt, correct or not
  minotaurRoomIdx: null, // whichever room is entered 3RD each attempt (see enterRoom()) -- guarantees the encounter every playthrough, never the very first room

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
  state.roomEntryCount = 0;
  state.minotaurRoomIdx = null;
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

  // Whichever room is entered 3RD this attempt (correct or not -- this
  // counts every entry, not just correct ones) hosts the Minotaur --
  // guaranteed every single playthrough, regardless of which specific
  // room that turns out to be, rather than one fixed slot the puzzle's
  // own random hint chain might never actually lead to. Never the very
  // first room, so it doesn't front-load the whole level's one surprise.
  state.roomEntryCount += 1;
  if (state.roomEntryCount === 3) {
    state.minotaurRoomIdx = i;
    minotaurGlimpse = Minotaur.spawn(room.minotaurPatrol.waypoints);
    SFX.minotaurBreathing();
  }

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

// The hub's own hidden north door -- once unlocked, touching it (same
// button-proximity convention as every other hidden door) leads into the
// real, separately-rendered escape room instead of just an area within
// this shared hub frame.
let touchingNorthDoor = false;
function checkNorthPath() {
  if (state.phase !== "playing" || state.location !== "hub" || !state.unlocked) return;
  const b = MAZE.northDoor.button;
  const d = Math.hypot(state.player.x - b.x, state.player.y - b.y);
  const touching = d < b.r;
  if (touching && !touchingNorthDoor) {
    state.location = "escape";
    state.player.x = MAZE.escapeRoom.spawn.x;
    state.player.y = MAZE.escapeRoom.spawn.y;
  }
  touchingNorthDoor = touching;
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
// Escape mode -- MAZE.escapeRoom, its own separately-rendered frame, same
// "isEscapeRoom" shape level24-32's own finale rooms already use.
// ============================================================================

function currentEscapeFloorList() {
  return [MAZE.escapeRoom.floors.hub, MAZE.escapeRoom.floors.entrance];
}

function checkEscapeExit() {
  const room = MAZE.escapeRoom;
  const hit = room.entranceSide === "N" ? state.player.y <= room.trigger
    : room.entranceSide === "S" ? state.player.y >= room.trigger
    : room.entranceSide === "E" ? state.player.x >= room.trigger
    : state.player.x <= room.trigger; // W
  if (!hit) return;
  state.location = "hub";
  state.player.x = MAZE.northDoor.roomMouth.x;
  state.player.y = MAZE.northDoor.roomMouth.y;
  touchingNorthDoor = false;
}

function checkEscapeOrb() {
  const orb = MAZE.escapeRoom.escapeOrb;
  const d = Math.hypot(state.player.x - orb.x, state.player.y - orb.y);
  if (d < orb.r) triggerWin();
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

  const floors = state.location === "hub" ? currentHubFloorList()
    : state.location === "escape" ? currentEscapeFloorList()
    : currentRoomFloorList();
  const useVec = input.getMoveVec();
  const desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  const desiredY = state.player.y + useVec.y * MAX_SPEED * dt;
  const resolved = Engine.resolveFloor(desiredX, desiredY, floors, PLAYER_R);
  state.player.x = resolved.x; state.player.y = resolved.y;
  const playerMoved = useVec.x !== 0 || useVec.y !== 0;

  if (state.location === "hub") {
    checkButtons();
    checkNorthPath();
  } else if (state.location === "escape") {
    checkEscapeExit();
    checkEscapeOrb();
  } else {
    checkRoomHazards(dt, floors, playerMoved);
    if (state.phase !== "playing") return;
    checkRoomExit();
    if (minotaurGlimpse && state.currentRoomIdx === state.minotaurRoomIdx) {
      Minotaur.update(minotaurGlimpse, dt, [currentRoom().minotaurPatrol.floor]);
    }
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

// The Minotaur room's own floor, same FLOOR_LIT color as every other room
// in this level -- so whatever's visible of it across the gap reads as
// "the side of an actual room," not a lit patch of empty void.
function drawMinotaurRoomFloor() {
  if (state.currentRoomIdx !== state.minotaurRoomIdx) return;
  const floor = currentRoom().minotaurPatrol.floor;
  ctx.fillStyle = FLOOR_LIT;
  ctx.fillRect(floor.x, floor.y, floor.w, floor.h);
}

function drawMinotaurVignette() {
  if (!minotaurGlimpse || state.currentRoomIdx !== state.minotaurRoomIdx) return;
  Minotaur.draw(ctx, minotaurGlimpse);
}
let minotaurGlimpse = null;

// Once the player nears this room's own center, the fog radius grows to
// swallow the whole canvas -- "the fog fades away," revealing whatever of
// the (genuinely oversized) Minotaur room sits on-screen across the gap,
// him included even out toward the edges. Only active in the room
// game.js designated as this attempt's Minotaur room; every other room
// keeps the plain fixed FOG_RADIUS.
const MINOTAUR_REVEAL_FULL_DIST = 20;
const MINOTAUR_REVEAL_START_DIST = 100;
const MINOTAUR_REVEAL_RADIUS = 1600; // comfortably covers the whole 900x650 canvas from any point on it
function currentFogRadius() {
  if (state.location !== "room" || state.currentRoomIdx !== state.minotaurRoomIdx) return FOG_RADIUS;
  const d = Math.hypot(state.player.x - 450, state.player.y - 325);
  if (d <= MINOTAUR_REVEAL_FULL_DIST) return MINOTAUR_REVEAL_RADIUS;
  if (d >= MINOTAUR_REVEAL_START_DIST) return FOG_RADIUS;
  const t = 1 - (d - MINOTAUR_REVEAL_FULL_DIST) / (MINOTAUR_REVEAL_START_DIST - MINOTAUR_REVEAL_FULL_DIST);
  return FOG_RADIUS + t * (MINOTAUR_REVEAL_RADIUS - FOG_RADIUS);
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
  drawPlayer();
}

function drawRoomScene() {
  drawMinotaurRoomFloor();
  drawRoomFloors();
  drawSconces();
  drawMinotaurVignette();
  drawTiger();
  drawPlayer();
  drawEatenSequence();
  drawFallingSequence();
}

function drawEscapeFloors() {
  Engine.drawFloors(ctx, MAZE.escapeRoom.floors, { litColor: FLOOR_LIT });
}

function drawEscapeScene() {
  drawEscapeFloors();
  drawGoalOrb(MAZE.escapeRoom.escapeOrb, MAZE.escapeRoom.escapeOrb.r);
  drawPlayer();
}

function render() {
  // The escape room is noFog, same "always fully visible, no fog-of-war"
  // convention level24-32's own finale rooms already use -- skip the fog
  // wrapper entirely rather than passing an oversized radius.
  if (state.location === "escape") {
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    drawEscapeScene();
    return;
  }
  const fogRadius = state.location === "room" ? currentFogRadius() : FOG_RADIUS;
  Engine.renderWithFog(ctx, CANVAS_W, CANVAS_H, state.player, fogRadius, () => {
    if (state.location === "hub") drawHubScene();
    else drawRoomScene();
  });
}

Engine.startLoop(update, render);
