"use strict";

// ============================================================================
// Constants
// ============================================================================

const CANVAS_W = 900, CANVAS_H = 650;
const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;
const FOG_RADIUS = 130;

// Same lit-corridor / neutral-junction floor scheme as level 1, applied
// symmetrically to both fork corridors. The hidden button branch is
// untouched by any of this — see hiddenFloorKeys below.
const FLOOR_NEUTRAL = "#1f2130"; // hub only -- entry now matches every other floor, see CORRIDOR_FLOOR_KEYS
const FLOOR_LIT = "#2c3049";     // every visible corridor, both sides equally
const TORCH_COLOR = { r: 255, g: 140, b: 60 };
const CORRIDOR_FLOOR_KEYS = ["entry", "upVert", "upHoriz", "downVert", "downHoriz"];

const BUTTON_FLASH_DURATION = 0.4;

// The orb sits this far right of the spawn point rather than exactly on
// it — landing exactly on top of it meant the win triggered before the
// player had any visible moment to register finding it.
const OBJECTIVE_X_OFFSET = 40;

// ============================================================================
// Rooms — room 0 uses MAZE.floorsStart (short entrance, no backward wrap
// possible), every room after that uses MAZE.floorsRoom (entrance extended
// to the left edge, so walking backward out of it wraps to the previous
// room). Geometry is otherwise identical between the two, including the
// hidden button branch.
// ============================================================================

function currentFloors() {
  return state.roomIndex === 0 ? MAZE.floorsStart : MAZE.floorsRoom;
}

// Torches only sit on the long horizontal stretches — fixed once, since
// upHoriz/downHoriz are identical rects in both floorsStart and
// floorsRoom, so they never need recomputing on a room transition.
const MAZE_TORCHES = [...Engine.torchesForHorizCorridor(MAZE.floorsRoom.upHoriz), ...Engine.torchesForHorizCorridor(MAZE.floorsRoom.downHoriz)];

// Scuffs, unlike torches, cover every visible corridor segment (including
// the vertical connectors) and are re-rolled fresh on every room
// transition — never the hidden branch, only CORRIDOR_FLOOR_KEYS.
function generateScuffs() {
  const floors = currentFloors();
  return CORRIDOR_FLOOR_KEYS.flatMap((key) => Engine.randomScuffsForRect(floors[key]));
}
let corridorScuffs = [];
function floorList() {
  return Object.values(currentFloors());
}

// The single objective always sits exactly where the player spawned into
// the current room — MAZE.start for room 0, the forward-landing spot for
// every room after that. Same rule as level 3.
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

  // Room-chain state. roomIndex 0 is the room the player actually starts
  // in. enterStack records, for each room >= 1 currently "open" above room
  // 0, which corridor ('up'/'down') was used to arrive — popped on the
  // way back out so a backward wrap lands at the exact mirror point of the
  // forward wrap that created it.
  roomIndex: 0,
  enterStack: [],

  // The objective is only real — drawn, collidable — in a room that was
  // armed by pressing the hidden button in the PREVIOUS room. Consumed
  // the instant a transition happens: only the very next room entered
  // gets it, regardless of direction.
  objectiveVisible: false,
  buttonArmed: false,

  // Edge-detected so holding still on the button doesn't re-fire every
  // frame — only the transition from not-touching to touching counts.
  touchingButton: false,
  buttonFlashTimer: 0,

  // The button's pitch — a pure audio false flag, no functional meaning.
  // Re-rolled on every room transition, streak-dampened via
  // Engine.dampenedFlip so it doesn't produce long same-result runs that
  // read as broken.
  buttonIsHigh: false,
};

const buttonPitchStreak = {};

function randomizeButtonPitch() {
  state.buttonIsHigh = Engine.dampenedFlip(buttonPitchStreak);
  SFX.setFrequency(state.buttonIsHigh ? MAZE.highFreq : MAZE.lowFreq);
}

// Player crossed the right edge via the up or down fork corridor: advance
// into a brand new room, entered forward. The objective there is real
// only if the button in the room just left was pressed.
function doForwardTransition(via) {
  state.enterStack.push(via);
  state.roomIndex += 1;
  const entry = MAZE.floorsRoom.entry;
  state.player.x = MAZE.forwardLandingX;
  state.player.y = entry.y + entry.h / 2;
  state.objectiveVisible = state.buttonArmed;
  state.buttonArmed = false;
  state.touchingButton = false;
  randomizeButtonPitch();
  corridorScuffs = generateScuffs();
}

// Player walked backward out of the current room's entrance corridor and
// crossed the left edge: return to the room they just came from, landing
// at the mirror point of whichever corridor originally brought them
// forward into the room they're now leaving.
function doBackwardTransition() {
  if (state.roomIndex === 0 || state.enterStack.length === 0) return;
  const via = state.enterStack.pop();
  state.roomIndex -= 1;
  const floors = currentFloors();
  const targetFloor = via === "up" ? floors.upHoriz : floors.downHoriz;
  state.player.x = targetFloor.x + targetFloor.w - MAZE.backwardLandingXOffset;
  state.player.y = targetFloor.y + targetFloor.h / 2;
  state.objectiveVisible = state.buttonArmed;
  state.buttonArmed = false;
  state.touchingButton = false;
  randomizeButtonPitch();
  corridorScuffs = generateScuffs();
}

randomizeButtonPitch(); // initial pitch assignment at boot
corridorScuffs = generateScuffs(); // initial scuff scatter at boot

// ============================================================================
// Input — shared with every level, see shared/engine-core.js.
// ============================================================================

const input = Engine.initInput();

function unlockAudio() { SFX.start(); Music.start(); Engine.initIdleVoice("../Sounds/"); randomizeButtonPitch(); }
window.addEventListener("pointerdown", unlockAudio, { once: true });
window.addEventListener("keydown", unlockAudio, { once: true });

Engine.wireWinButtons();

// ============================================================================
// Win
// ============================================================================

function triggerWin() {
  state.phase = "won";
  SFX.setVolume(0);
  SFX.winChime();
  Music.fadeOutAndStop();
  document.getElementById("winPanel").classList.remove("hidden");
}

// ============================================================================
// Update
// ============================================================================

function update(dt) {
  if (state.buttonFlashTimer > 0) state.buttonFlashTimer = Math.max(0, state.buttonFlashTimer - dt);

  if (state.phase === "won") return;

  const useVec = input.getMoveVec();
  const desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  const desiredY = state.player.y + useVec.y * MAX_SPEED * dt;
  const resolved = Engine.resolveFloor(desiredX, desiredY, floorList(), PLAYER_R);
  state.player.x = resolved.x; state.player.y = resolved.y;

  // Button proximity pitch — the only audio in this level, and the only
  // way the hidden button is findable at all.
  const dButton = Math.hypot(state.player.x - MAZE.buttonPos.x, state.player.y - MAZE.buttonPos.y);
  SFX.setVolume(Math.max(0, 1 - dButton / MAZE.buttonAudibleRange));

  const isTouchingButton = dButton < MAZE.buttonPos.r;
  if (isTouchingButton && !state.touchingButton) {
    state.buttonArmed = true;
    state.buttonFlashTimer = BUTTON_FLASH_DURATION;
    SFX.buttonClick();
  }
  state.touchingButton = isTouchingButton;

  // The real objective, only live in a room armed by the previous room's
  // button press.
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

// The button itself is never drawn — it's genuinely invisible, found only
// by ear. This flash is the only visual acknowledgment it exists, and
// only fires for BUTTON_FLASH_DURATION right after it's pressed.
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
