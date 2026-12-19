"use strict";

// ============================================================================
// Constants
// ============================================================================

const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;
const FOG_RADIUS = 130;

const TORCH_COLOR = { r: 255, g: 140, b: 60 };
const EATEN_DURATION = 1.6;
const FALL_DURATION = 1.1; // ambient dead-end floor-collapse trap
const FLOOR_TRAP_TRIGGER_DIST = 26; // how close to a floor-trap room's hub center before it gives way

// A key held continuously longer than this counts as "running"; anything
// shorter (a tap, or several separate taps) is "sneaking." No speed
// penalty for sneaking -- releasing and re-pressing to stay under the
// threshold is naturally slower on its own, without an artificial cap.
const RUN_HOLD_THRESHOLD = 0.16;

// ============================================================================
// Room graph — same technique as levels 15-18: state.roomId selects which
// room's floors are live. Unlike those levels, MAZE.rooms grows lazily as
// the player explores (see maze-data.js's ensureRoom) instead of being
// fully built upfront.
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

// Clockwise compass order N->E->S->W->N. A right turn is exactly one step
// clockwise from the heading that got the player into their CURRENT room;
// straight-through and doubling back both fall out of the same formula
// without needing separate cases.
const DIR_INDEX = { N: 0, E: 1, S: 2, W: 3 };
function isRightTurn(lastHeading, newSide) {
  if (!lastHeading) return false; // the very first door crossed establishes a heading, isn't relative to anything yet
  return ((DIR_INDEX[newSide] - DIR_INDEX[lastHeading] + 4) % 4) === 1;
}

function checkExits() {
  const room = currentRoom();
  for (const exit of room.exits) {
    if (crossedTrigger(state.player, exit.side, exit.trigger)) {
      if (isRightTurn(state.lastHeading, exit.side)) state.rightTurnCount++;
      state.lastHeading = exit.side;

      // Lazily generates the room on the other side if this is the first
      // time this exact door has ever been crossed -- see maze-data.js's
      // ensureRoom for why the boss room's placement has to work this way
      // (it depends on the player's own turn history, not the maze's
      // fixed structure).
      const wantsBoss = state.rightTurnCount >= 3;
      const targetRoom = MAZE.ensureRoom(exit, wantsBoss);

      state.roomId = targetRoom.id;
      state.player.x = exit.toSpawn.x;
      state.player.y = exit.toSpawn.y;

      if (targetRoom.isTigerRoom && !state.sneakTiger) {
        state.sneakTiger = Tiger.spawn({ x: 450, y: 325 });
        state.sneakTigerAwake = false;
        state.sneakTigerClock = 0;
        SFX.purr();
      }

      // Ambient dead-end tiger traps are deliberately NOT spawned/assigned
      // here -- see the comment above the equivalent check in update()
      // for why doing it mid-transition was the actual bug (it made a
      // freshly-placed tiger relocate onto the player instead of staying
      // put at the room's hub center).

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
  rightTurnCount: 0,
  lastHeading: null,
  holdTimer: 0, // seconds the current movement input has been continuously held
  sneakTiger: null, // the boss room's own tiger, created the instant that room is first entered
  sneakTigerAwake: false,
  sneakTigerClock: 0, // seconds since the sneak tiger was created -- drives the sleeping z's
  chasingTiger: null, // whichever tiger is actively pursuing right now -- the sneak tiger once woken, OR an ambient dead-end trap tiger
  eatenTimer: 0,
  fallTimer: 0,
};

function resetAfterDeath() {
  Music.noteDeath();
  MAZE = buildMaze(); // a fresh maze from scratch -- previously-explored territory doesn't carry over, same reroll-on-death rule as every other level here
  state.player.x = MAZE.start.x; state.player.y = MAZE.start.y;
  state.roomId = MAZE.startRoomId;
  state.rightTurnCount = 0;
  state.lastHeading = null;
  state.holdTimer = 0;
  state.sneakTiger = null;
  state.sneakTigerAwake = false;
  state.sneakTigerClock = 0;
  state.chasingTiger = null;
  state.phase = "playing";
  state.eatenTimer = 0;
  state.fallTimer = 0;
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
// Input — via shared Engine. Standard free movement; the run/sneak
// distinction (RUN_HOLD_THRESHOLD) is computed locally each frame below,
// not part of the shared input system.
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

function wakeSneakTiger() {
  state.sneakTigerAwake = true;
  state.chasingTiger = state.sneakTiger;
  // Tiger.update() fires the roar/meow cue itself the instant it sees
  // tiger.chasing flip from false to true (its very first call after this),
  // and the scream cue the first time the player is seen moving after
  // that -- "the usual scream and tiger sounds," already built into the
  // shared module, nothing extra to wire here.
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
  if (playerMoved) state.holdTimer += dt; else state.holdTimer = 0;
  const isRunning = state.holdTimer > RUN_HOLD_THRESHOLD;

  const desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  const desiredY = state.player.y + useVec.y * MAX_SPEED * dt;
  const resolved = Engine.resolveFloor(desiredX, desiredY, floors, PLAYER_R);
  state.player.x = resolved.x; state.player.y = resolved.y;

  const room = currentRoom();

  // Ambient dead-end floor-collapse trap -- triggers once the player
  // actually walks into the room's own hub, not just crosses the entry
  // threshold. Unrelated to the tiger mechanics below.
  if (room.trapType === "floor") {
    const d = Math.hypot(state.player.x - 450, state.player.y - 325);
    if (d < FLOOR_TRAP_TRIGGER_DIST) { triggerFall(); return; }
  }

  if (state.sneakTiger) state.sneakTigerClock += dt;

  // Wake condition for the sneak tiger: only matters while standing in
  // the tiger room itself, and only once actually past the entry branch
  // (the corridor leading IN is always safe, run or sneak) -- running
  // anywhere from the hub onward, including the far corridor beyond the
  // tiger, wakes it.
  if (room.isTigerRoom && state.sneakTiger && !state.sneakTigerAwake) {
    const inEntryBranch = room.entrySide && Engine.isInsideRect(state.player.x, state.player.y, room.floors["b_" + room.entrySide], 0);
    if (!inEntryBranch && isRunning) wakeSneakTiger();
  }

  // Ambient dead-end tiger trap -- checked here, tied to whatever room the
  // player is ALREADY standing in this frame, same "dormant tiger wakes
  // the instant you're found in its room" convention levels 12/16-18 use.
  // Deliberately NOT done inside checkExits() at the moment of crossing
  // into the room: doing it there meant the freshly-spawned tiger (placed
  // at the room's true hub center) got immediately run through
  // relocateChasingTiger() on that same frame, which computes its target
  // from the PREVIOUS room's player position -- meaningless for a tiger
  // that was never actually chasing across that transition, and the
  // reported bug ("tiger emerges on top of the player" instead of at the
  // room's center) was exactly that garbage relocation.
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
  if (state.chasingTiger && !state.chasingTiger.caught) {
    Tiger.draw(ctx, state.chasingTiger); // co-located with whatever room state.roomId currently is once actively chasing
    return;
  }
  if (state.sneakTiger && !state.sneakTiger.caught && !state.sneakTigerAwake && currentRoom().isTigerRoom) {
    Tiger.drawSleeping(ctx, state.sneakTiger, state.sneakTigerClock);
  }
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

// Comic "floor gives way" sequence -- same shape as levels 17/18's own
// ambient floor-collapse trap.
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

// The tiger room AND the final room past it both drop fog of war entirely
// -- a stealth challenge only works if the player can actually SEE the
// tiger and judge distances, the same reasoning every other level's
// finalRoom already uses for its own race-tiger finale.
function render() {
  const room = currentRoom();
  if (room.isTigerRoom || room.isFinalRoom) {
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    drawScene();
    return;
  }
  Engine.renderWithFog(ctx, CANVAS_W, CANVAS_H, state.player, FOG_RADIUS, drawScene);
}

Engine.startLoop(update, render);
