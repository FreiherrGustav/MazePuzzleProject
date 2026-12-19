"use strict";

// ============================================================================
// Constants
// ============================================================================

const CANVAS_W = 900, CANVAS_H = 650;
const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;
const FOG_RADIUS = 130;

// Same lit-corridor / neutral-junction floor scheme as level 1, applied
// symmetrically to both fork corridors. The hidden west branch AND
// hiddenExit are both untouched by any of this — see hiddenFloorKeys.
const FLOOR_NEUTRAL = "#1f2130"; // hub only -- entry now matches every other floor, see CORRIDOR_FLOOR_KEYS
const FLOOR_LIT = "#2c3049";     // every visible corridor, both sides equally
const TORCH_COLOR = { r: 255, g: 140, b: 60 };
const CORRIDOR_FLOOR_KEYS = ["entry", "upVert", "upHoriz", "downVert", "downHoriz"];

const BUTTON_FLASH_DURATION = 0.4;

// The orb sits this far right of the spawn point rather than exactly on
// it — landing exactly on top of it meant the win triggered before the
// player had any visible moment to register finding it.
const OBJECTIVE_X_OFFSET = 40;

// Whether the hidden exit is open depends on whether the button has been
// pressed. Level 7 inverts level 6: the exit starts OPEN, and pressing
// the button LOCKS it shut. The button goes from "the key" to "the trap."
// The lock isn't permanent, though — it's scoped to the current room;
// every transition function resets buttonPressed, so leaving the room
// (any direction) finds the exit open again wherever you end up.
function hiddenExitOpen() {
  return !state.buttonPressed;
}

// ============================================================================
// Rooms — identical structure to level 5, plus hiddenExit.
// ============================================================================

function currentFloors() {
  return state.roomIndex === 0 ? MAZE.floorsStart : MAZE.floorsRoom;
}
function floorList() {
  return Object.values(currentFloors());
}

const MAZE_TORCHES = [...Engine.torchesForHorizCorridor(MAZE.floorsRoom.upHoriz), ...Engine.torchesForHorizCorridor(MAZE.floorsRoom.downHoriz)];
function generateScuffs() {
  const floors = currentFloors();
  return CORRIDOR_FLOOR_KEYS.flatMap((key) => Engine.randomScuffsForRect(floors[key]));
}
let corridorScuffs = [];

// The single objective always sits exactly where the player spawned into
// the current room — same rule as level 3/4/5.
function objectivePos() {
  if (state.roomIndex === 0) return { x: MAZE.start.x + OBJECTIVE_X_OFFSET, y: MAZE.start.y };
  const entry = MAZE.floorsRoom.entry;
  return { x: MAZE.forwardLandingX + OBJECTIVE_X_OFFSET, y: entry.y + entry.h / 2 };
}

// ============================================================================
// State
// ============================================================================

const state = {
  phase: "playing", // playing -> won
  player: { x: MAZE.start.x, y: MAZE.start.y },

  roomIndex: 0,
  enterStack: [],
  objectiveVisible: false,

  // Button — persists for as long as you stay in the room it was pressed
  // in; every room transition resets it. touchingButton is the
  // edge-detector, buttonPressed is the per-room lock flag. Here it
  // LOCKS hiddenExit (see hiddenExitOpen() above) rather than opening it.
  touchingButton: false,
  buttonPressed: false,
  buttonFlashTimer: 0,

  // The 3-stage pitch-sequence puzzle — identical to level 5, and fully
  // functional here (unlike level 6, the visible corridors are never
  // locked, so completing the sequence still genuinely arms the objective
  // in the next room).
  stage: 1,
  targetDirection: null,
  upPitch: "low",
  downPitch: "high",
};

const sideStreak = {};
const decoyStreak = {};

function assignRoomPitches() {
  let primaryPitch, otherPitch;
  if (state.stage === 1) {
    primaryPitch = "high";
    otherPitch = "low";
  } else if (state.stage === 2) {
    primaryPitch = "medium";
    otherPitch = Engine.dampenedFlip(decoyStreak) ? "high" : "low";
  } else {
    const neededPitch = state.targetDirection === "highToLow" ? "low" : "high";
    const remaining = ["high", "medium", "low"].filter((p) => p !== neededPitch);
    primaryPitch = neededPitch;
    otherPitch = Engine.dampenedFlip(decoyStreak) ? remaining[0] : remaining[1];
  }
  const primaryOnUp = Engine.dampenedFlip(sideStreak);
  state.upPitch = primaryOnUp ? primaryPitch : otherPitch;
  state.downPitch = primaryOnUp ? otherPitch : primaryPitch;

  SFX.setUpFrequency(freqFor(state.upPitch));
  SFX.setDownFrequency(freqFor(state.downPitch));
}
function freqFor(pitch) {
  return pitch === "high" ? MAZE.highFreq : pitch === "medium" ? MAZE.mediumFreq : MAZE.lowFreq;
}

// Applies the consequence of choosing a fork corridor with the given
// pitch, mutating state.stage/targetDirection. Returns true only when
// this choice completes the full sequence (stage 3, correct pitch).
function resolveForwardChoice(chosenPitch) {
  if (state.stage === 1) {
    state.targetDirection = chosenPitch === "high" ? "highToLow" : "lowToHigh";
    state.stage = 2;
    return false;
  }
  if (state.stage === 2) {
    if (chosenPitch === "medium") { state.stage = 3; return false; }
    state.stage = 1; state.targetDirection = null;
    return false;
  }
  const neededPitch = state.targetDirection === "highToLow" ? "low" : "high";
  const success = chosenPitch === neededPitch;
  state.stage = 1; state.targetDirection = null;
  return success;
}

// Player crossed the right edge via the up or down fork corridor — never
// blocked in this level, exactly like level 5. The pitch sequence still
// resolves (stage still advances/resets, tones still change) so it keeps
// sounding exactly as functional as it did in level 5 — but it can never
// actually arm the objective here. Only hiddenExit can do that; the
// sequence is a permanent red herring in levels 6 and 7 alike.
function doForwardTransition(via) {
  const chosenPitch = via === "up" ? state.upPitch : state.downPitch;
  resolveForwardChoice(chosenPitch);

  state.enterStack.push(via);
  state.roomIndex += 1;
  const entry = MAZE.floorsRoom.entry;
  state.player.x = MAZE.forwardLandingX;
  state.player.y = entry.y + entry.h / 2;
  state.objectiveVisible = false;
  state.touchingButton = false;
  state.buttonPressed = false; // the lock is scoped to the room — leaving re-opens the exit for whatever's next
  assignRoomPitches();
  corridorScuffs = generateScuffs();
}

// A second way out: reaching the far end of hiddenExit while it's open
// (i.e. the button has NOT been pressed — see hiddenExitOpen()). Functions
// like a forward transition (same room-chain machinery) but
// unconditionally arms the objective — no pitch gating at all.
function doHiddenExitTransition() {
  state.enterStack.push("hidden");
  state.roomIndex += 1;
  const entry = MAZE.floorsRoom.entry;
  state.player.x = MAZE.forwardLandingX;
  state.player.y = entry.y + entry.h / 2;
  state.objectiveVisible = true;
  state.touchingButton = false;
  state.buttonPressed = false;
  assignRoomPitches();
  corridorScuffs = generateScuffs();
}

// Player walked backward out of the current room's entrance corridor —
// pure retreat, doesn't touch the puzzle stage, but DOES reset the lock:
// the button's effect is scoped to the room you pressed it in, not
// permanent, so backing out into the previous room finds its exit open
// again too.
// Lands at the mirror point of whichever branch originally brought them
// forward into the room they're leaving (up/down/hidden).
function doBackwardTransition() {
  if (state.roomIndex === 0 || state.enterStack.length === 0) return;
  const via = state.enterStack.pop();
  state.roomIndex -= 1;
  const floors = currentFloors();
  const targetFloor = via === "up" ? floors.upHoriz : via === "down" ? floors.downHoriz : floors.hiddenExit;
  state.player.x = targetFloor.x + targetFloor.w - MAZE.backwardLandingXOffset;
  state.player.y = targetFloor.y + targetFloor.h / 2;
  state.objectiveVisible = false;
  state.touchingButton = false;
  state.buttonPressed = false;
  assignRoomPitches();
  corridorScuffs = generateScuffs();
}

assignRoomPitches(); // initial stage-1 assignment at boot
corridorScuffs = generateScuffs(); // initial scuff scatter at boot

// ============================================================================
// Input — via shared Engine.
// ============================================================================

const input = Engine.initInput();

function unlockAudio() {
  SFX.start(); Music.start();
  Engine.initIdleVoice("../Sounds/");
  SFX.setUpFrequency(freqFor(state.upPitch));
  SFX.setDownFrequency(freqFor(state.downPitch));
}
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
  SFX.setHiddenExitVolume(0);
  SFX.winChime();
  Music.fadeOutAndStop();
  document.getElementById("winPanel").classList.remove("hidden");
}

// ============================================================================
// Update
// ============================================================================

function corridorProgress() {
  const floors = currentFloors();
  const inUp = Engine.isInsideRect(state.player.x, state.player.y, floors.upVert, 0) || Engine.isInsideRect(state.player.x, state.player.y, floors.upHoriz, 0);
  const inDown = Engine.isInsideRect(state.player.x, state.player.y, floors.downVert, 0) || Engine.isInsideRect(state.player.x, state.player.y, floors.downHoriz, 0);
  const hubRight = floors.hub.x + floors.hub.w;
  const t = Math.max(0, Math.min(1, (state.player.x - hubRight) / (CANVAS_W - hubRight)));
  if (inUp) return { side: "up", t };
  if (inDown) return { side: "down", t };
  return null;
}

function update(dt) {
  if (state.buttonFlashTimer > 0) state.buttonFlashTimer = Math.max(0, state.buttonFlashTimer - dt);

  if (state.phase === "won") return;

  const useVec = input.getMoveVec();
  const desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  const desiredY = state.player.y + useVec.y * MAX_SPEED * dt;
  const resolved = Engine.resolveFloor(desiredX, desiredY, floorList(), PLAYER_R);
  state.player.x = resolved.x; state.player.y = resolved.y;

  // Corridor pitch cue.
  const cp = corridorProgress();
  SFX.setUpVolume(cp && cp.side === "up" ? cp.t : 0);
  SFX.setDownVolume(cp && cp.side === "down" ? cp.t : 0);

  // hiddenExit's own tone — audible via proximity regardless of whether
  // it's currently open, same discovery-by-ear pattern as everything else.
  const dExit = Math.hypot(state.player.x - MAZE.hiddenExitTonePos.x, state.player.y - MAZE.hiddenExitTonePos.y);
  SFX.setHiddenExitVolume(Math.max(0, 1 - dExit / MAZE.hiddenExitAudibleRange));

  // Button — silent, edge-detected press.
  const dButton = Math.hypot(state.player.x - MAZE.buttonPos.x, state.player.y - MAZE.buttonPos.y);
  const isTouchingButton = dButton < MAZE.buttonPos.r;
  if (isTouchingButton && !state.touchingButton) {
    state.buttonPressed = true;
    state.buttonFlashTimer = BUTTON_FLASH_DURATION;
    SFX.buttonClick();
  }
  state.touchingButton = isTouchingButton;

  // The real objective — live in a room reached either by correctly
  // finishing the pitch sequence via the visible corridors, or via
  // hiddenExit while it's open.
  if (state.objectiveVisible) {
    const obj = objectivePos();
    const d = Math.hypot(state.player.x - obj.x, state.player.y - obj.y);
    if (d < MAZE.objectiveR) { triggerWin(); return; }
  }

  const floors = currentFloors();

  // Visible fork corridors — never blocked in this level.
  if (state.player.x >= MAZE.edgeRightTriggerX) {
    if (Engine.isInsideRect(state.player.x, state.player.y, floors.upHoriz, 0)) { doForwardTransition("up"); return; }
    if (Engine.isInsideRect(state.player.x, state.player.y, floors.downHoriz, 0)) { doForwardTransition("down"); return; }
  }

  // hiddenExit — a second way out, open by default, locked shut once the
  // button has been pressed.
  if (hiddenExitOpen() && state.player.x >= MAZE.edgeRightTriggerX && Engine.isInsideRect(state.player.x, state.player.y, floors.hiddenExit, 0)) {
    doHiddenExitTransition();
    return;
  }

  // Backward wrap — always available.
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
  Engine.drawFloors(ctx, currentFloors(), { hiddenKeys: MAZE.hiddenFloorKeys, litKeys: CORRIDOR_FLOOR_KEYS, litColor: FLOOR_LIT, neutralColor: FLOOR_NEUTRAL });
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

function drawButtonFlash() {
  if (state.buttonFlashTimer <= 0) return;
  const p = state.buttonFlashTimer / BUTTON_FLASH_DURATION;
  ctx.save();
  ctx.globalAlpha = p;
  ctx.strokeStyle = "rgba(220,220,255,0.9)";
  ctx.lineWidth = 3;
  const r = MAZE.buttonPos.r + (1 - p) * 30;
  ctx.beginPath(); ctx.arc(MAZE.buttonPos.x, MAZE.buttonPos.y, r, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}

function render() {
  Engine.renderWithFog(ctx, CANVAS_W, CANVAS_H, state.player, FOG_RADIUS, () => {
    drawFloors();
    drawDecor();
    drawObjective();
    drawButtonFlash();
    Engine.drawPlayer(ctx, state.player, PLAYER_R);
  });
}

Engine.startLoop(update, render);
