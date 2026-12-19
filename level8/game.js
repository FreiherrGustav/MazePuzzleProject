"use strict";

// ============================================================================
// Constants
// ============================================================================

const CANVAS_W = 900, CANVAS_H = 650;
const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;
const FOG_RADIUS = 130;

// Same lit-corridor / neutral-junction floor scheme as level 1, applied
// symmetrically to both fork corridors.
const FLOOR_NEUTRAL = "#1f2130"; // hub only -- entry now matches every other floor, see CORRIDOR_FLOOR_KEYS
const FLOOR_LIT = "#2c3049";     // every visible corridor, both sides equally
const TORCH_COLOR = { r: 255, g: 140, b: 60 };
const CORRIDOR_FLOOR_KEYS = ["entry", "upVert", "upHoriz", "downVert", "downHoriz"];

// ============================================================================
// Rooms — room 0 uses MAZE.floorsStart (short entrance, no backward wrap
// possible), every room after that uses MAZE.floorsRoom (entrance extended
// to the left edge, so walking backward out of it wraps to the previous
// room). Geometry is otherwise identical between the two.
// ============================================================================

function currentFloors() {
  return state.roomIndex === 0 ? MAZE.floorsStart : MAZE.floorsRoom;
}
function floorList() {
  return Object.values(currentFloors());
}

// Torches only sit on the long horizontal stretches — fixed once, since
// upHoriz/downHoriz are identical rects in both floorsStart and
// floorsRoom, so they never need recomputing on a room transition.
const MAZE_TORCHES = [...Engine.torchesForHorizCorridor(MAZE.floorsRoom.upHoriz), ...Engine.torchesForHorizCorridor(MAZE.floorsRoom.downHoriz)];

// Scuffs, unlike torches, cover every visible corridor segment (including
// the vertical connectors) and are re-rolled fresh on every room
// transition, not just once at boot — so no two rooms ever look identical.
function generateScuffs() {
  const floors = currentFloors();
  return CORRIDOR_FLOOR_KEYS.flatMap((key) => Engine.randomScuffsForRect(floors[key]));
}
let corridorScuffs = [];

// The single objective always sits exactly where the player spawned into
// the current room — MAZE.start for room 0, the forward-landing spot for
// every room after that. Reaching it means walking all the way back
// through the room you backed into, not continuing down a fork.
function objectivePos() {
  if (state.roomIndex === 0) return { x: MAZE.start.x, y: MAZE.start.y };
  const entry = MAZE.floorsRoom.entry;
  return { x: MAZE.forwardLandingX, y: entry.y + entry.h / 2 };
}

// ============================================================================
// Collision — identical floor-rect-union approach as level 1/2, just now
// reading whichever room's floor set is currently active.
// ============================================================================

// ============================================================================
// State
// ============================================================================

const state = {
  phase: "playing", // playing -> won
  player: { x: MAZE.start.x, y: MAZE.start.y },
  upIsHigh: false,

  // Room-chain state. roomIndex 0 is the room the player actually starts
  // in. enterStack records, for each room >= 1 currently "open" above room
  // 0, which corridor ('up'/'down') was used to arrive — popped on the
  // way back out so a backward wrap lands at the exact mirror point of the
  // forward wrap that created it.
  roomIndex: 0,
  enterStack: [],

  // The objective is only real — drawn, collidable — in a room the player
  // has backed INTO. Rooms entered by walking forward have no objective:
  // the corridors just run out to the edge and wrap you onward.
  objectiveVisible: false,
};

// A coin flip on every room transition — forward or backward, new room or
// revisited — but not a pure one: see Engine.dampenedFlip in
// shared/engine-core.js for why (long same-result streaks read as broken
// rather than unlucky). forkStreak is this call site's own bookkeeping
// object; state.upIsHigh is kept in sync with its .value after each call.
const forkStreak = {};

function randomizeFork() {
  state.upIsHigh = Engine.dampenedFlip(forkStreak);
  const upFreq = state.upIsHigh ? MAZE.highFreq : MAZE.lowFreq;
  const downFreq = state.upIsHigh ? MAZE.lowFreq : MAZE.highFreq;
  SFX.setUpFrequency(upFreq);
  SFX.setDownFrequency(downFreq);
}

// Player crossed the right edge via the up or down fork corridor: advance
// into a brand new room, entered forward — no objective there yet.
function doForwardTransition(via) {
  state.enterStack.push(via);
  state.roomIndex += 1;
  const entry = MAZE.floorsRoom.entry;
  state.player.x = MAZE.forwardLandingX;
  state.player.y = entry.y + entry.h / 2;
  state.objectiveVisible = false;
  randomizeFork();
  corridorScuffs = generateScuffs();
}

// Player walked backward out of the current room's entrance corridor and
// crossed the left edge: return to the room they just came from, landing
// at the mirror point of whichever corridor originally brought them
// forward into the room they're now leaving. That previous room's
// objective becomes real.
function doBackwardTransition() {
  if (state.roomIndex === 0 || state.enterStack.length === 0) return;
  const via = state.enterStack.pop();
  state.roomIndex -= 1;
  const floors = currentFloors();
  const targetFloor = via === "up" ? floors.upHoriz : floors.downHoriz;
  state.player.x = targetFloor.x + targetFloor.w - MAZE.backwardLandingXOffset;
  state.player.y = targetFloor.y + targetFloor.h / 2;
  state.objectiveVisible = true;
  randomizeFork();
  corridorScuffs = generateScuffs();
}

randomizeFork(); // initial fork assignment at boot
corridorScuffs = generateScuffs(); // initial scuff scatter at boot

// ============================================================================
// Input — identical pattern to level 1/2.
// ============================================================================

const input = Engine.initInput();

function unlockAudio() { SFX.start(); Music.start(); Engine.initIdleVoice("../Sounds/"); randomizeFork(); }
window.addEventListener("pointerdown", unlockAudio, { once: true });
window.addEventListener("keydown", unlockAudio, { once: true });

Engine.wireWinButtons();

// ============================================================================
// Win
// ============================================================================

function triggerWin() {
  state.phase = "won";
  SFX.setUpVolume(0);
  SFX.setDownVolume(0);
  SFX.winChime();
  Music.fadeOutAndStop();
  document.getElementById("winPanel").classList.remove("hidden");
}

// ============================================================================
// Update
// ============================================================================

// Which fork corridor (if any) the player currently occupies, and how far
// along it they've progressed — 0 right at the hub, 1 at the canvas edge.
// Drives the false-flag pitch cue: pure audio, no gameplay consequence.
function corridorProgress() {
  const floors = currentFloors();
  const inUp = Engine.isInsideRect(state.player.x, state.player.y, floors.upVert, 0) || Engine.isInsideRect(state.player.x, state.player.y, floors.upHoriz, 0);
  const inDown = Engine.isInsideRect(state.player.x, state.player.y, floors.downVert, 0) || Engine.isInsideRect(state.player.x, state.player.y, floors.downHoriz, 0);
  const t = Math.max(0, Math.min(1, (state.player.x - MAZE.corridorRampStartX) / (CANVAS_W - MAZE.corridorRampStartX)));
  if (inUp) return { side: "up", t };
  if (inDown) return { side: "down", t };
  return null;
}

function update(dt) {
  if (state.phase === "won") return;

  const useVec = input.getMoveVec();
  const desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  const desiredY = state.player.y + useVec.y * MAX_SPEED * dt;
  const resolved = Engine.resolveFloor(desiredX, desiredY, floorList(), PLAYER_R);
  state.player.x = resolved.x; state.player.y = resolved.y;

  // False-flag pitch — tied to the corridor itself, always audible while
  // walking either fork, regardless of whether the objective exists here.
  const cp = corridorProgress();
  SFX.setUpVolume(cp && cp.side === "up" ? cp.t : 0);
  SFX.setDownVolume(cp && cp.side === "down" ? cp.t : 0);

  // The real objective, only live once backed into this room.
  if (state.objectiveVisible) {
    const obj = objectivePos();
    const d = Math.hypot(state.player.x - obj.x, state.player.y - obj.y);
    if (d < MAZE.objectiveR) { triggerWin(); return; }
  }

  // Edge-wrap triggers — checked after normal movement/collision so the
  // player has to have actually walked into the relevant corridor's floor.
  const floors = currentFloors();
  if (state.player.x >= MAZE.edgeRightTriggerX) {
    if (Engine.isInsideRect(state.player.x, state.player.y, floors.upHoriz, 0)) { doForwardTransition("up"); return; }
    if (Engine.isInsideRect(state.player.x, state.player.y, floors.downHoriz, 0)) { doForwardTransition("down"); return; }
  }
  if (state.roomIndex >= 1 && state.player.x <= MAZE.edgeLeftTriggerX) {
    if (Engine.isInsideRect(state.player.x, state.player.y, floors.entry, 0)) { doBackwardTransition(); return; }
  }
}

// ============================================================================
// Render
// ============================================================================

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

function drawFloors() {
  Engine.drawFloors(ctx, currentFloors(), { litKeys: CORRIDOR_FLOOR_KEYS, litColor: FLOOR_LIT, neutralColor: FLOOR_NEUTRAL });
}

function drawDecor() {
  Engine.drawDecor(ctx, corridorScuffs, MAZE_TORCHES, { color: TORCH_COLOR });
}

function drawGoalOrb(pos, r) {
  Engine.drawOrb(ctx, pos, r, { color: MAZE.orbHaloColor, glow: true });
}

function drawObjective() {
  if (!state.objectiveVisible) return;
  drawGoalOrb(objectivePos(), MAZE.objectiveR);
}

function render() {
  Engine.renderWithFog(ctx, CANVAS_W, CANVAS_H, state.player, FOG_RADIUS, () => {
    drawFloors();
    drawDecor();
    drawObjective();
    Engine.drawPlayer(ctx, state.player, PLAYER_R);
  });
}

Engine.startLoop(update, render);
