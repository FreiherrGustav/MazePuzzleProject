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

// The tiger room's own "can't run yet" opening stretch -- a real speed cap
// (not just a suggestion), forcing the player to ease in rather than
// blitzing the whole room at full tilt before the wake condition even
// applies. Lifted the instant `room.quarterTrigger` is crossed.
const EARLY_ZONE_SPEED_MULT = 0.5;

// ============================================================================
// Room graph — same technique as level 19: state.roomId selects which
// room's floors are live; MAZE.rooms grows lazily as the player explores.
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

// Locked exits are never even checked for crossing -- the corridor still
// reads as an ordinary full-length dead end (there's real floor all the
// way to the screen edge), it just never actually transitions. Leaving the
// room via any OTHER exit while a lock is still sprung here is what flips
// `state.lockDebtActive` on for the rest of the life.
function checkExits() {
  const room = currentRoom();
  for (const exit of room.exits) {
    if (exit.locked) continue;
    if (crossedTrigger(state.player, exit.side, exit.trigger)) {
      // The 4th room's own puzzle re-arms itself the instant the player
      // leaves via anything other than its remembered lock side --
      // `room.puzzleLockSide` stays put even after that exit's own
      // `locked` flag has already flipped false, so this catches BOTH
      // "never found/waited out the lock at all" and "solved it, then
      // wandered off through a different door instead of using it" --
      // literally "consider the puzzle restarted... locked again."
      if (room.puzzleLockSide && exit.side !== room.puzzleLockSide) {
        const lockExit = room.exits.find((e) => e.side === room.puzzleLockSide);
        if (lockExit) lockExit.locked = true;
      }

      if (room.exits.some((e) => e.locked)) state.lockDebtActive = true;

      const targetRoom = MAZE.ensureRoom(exit, { lockDebtActive: state.lockDebtActive, parentRoomId: state.roomId });

      state.roomId = targetRoom.id;
      state.player.x = exit.toSpawn.x;
      state.player.y = exit.toSpawn.y;
      state.stillTimer = 0;

      if (targetRoom.isTigerRoom && !state.raceTiger) {
        state.raceTiger = Tiger.spawn({ x: 450, y: 325 });
        state.raceTigerAwake = false;
        state.raceTigerClock = 0;
        SFX.purr();
      }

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
  stillTimer: 0, // seconds the player has stood motionless in the current room
  lockDebtActive: false, // true once a room has been left with a lock still sprung
  raceTiger: null, // the fixed solution tail's own tiger, created the instant that room is first entered
  raceTigerAwake: false,
  raceTigerClock: 0, // seconds since the race tiger was created -- drives the sleeping z's
  chasingTiger: null, // whichever tiger is actively pursuing right now -- the race tiger once woken, OR an ambient dead-end trap tiger
  eatenTimer: 0,
  fallTimer: 0,
};

function resetAfterDeath() {
  Music.noteDeath();
  MAZE = buildMaze(); // a fresh maze from scratch -- previously-explored territory doesn't carry over, same reroll-on-death rule as every other level in this family
  state.player.x = MAZE.start.x; state.player.y = MAZE.start.y;
  state.roomId = MAZE.startRoomId;
  state.stillTimer = 0;
  state.lockDebtActive = false;
  state.raceTiger = null;
  state.raceTigerAwake = false;
  state.raceTigerClock = 0;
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

function triggerFall() {
  state.phase = "falling";
  state.fallTimer = 0;
  SFX.fallWhistle();
  Engine.playFallScream();
}

function wakeRaceTiger() {
  state.raceTigerAwake = true;
  state.chasingTiger = state.raceTiger;
  // Tiger.update() fires the roar/meow cue itself the instant it sees
  // tiger.chasing flip from false to true (its very first call after this),
  // and the scream cue a beat later -- nothing extra to wire here.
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
  if (playerMoved) state.stillTimer = 0; else state.stillTimer += dt;

  const room = currentRoom();

  // The tiger room's own opening stretch -- a real speed cap, not just a
  // pacing suggestion, lifted the instant the player clears quarterTrigger.
  const pastQuarter = !room.isTigerRoom || crossedTrigger(state.player, room.travelSide, room.quarterTrigger);
  const speedMult = (room.isTigerRoom && !pastQuarter) ? EARLY_ZONE_SPEED_MULT : 1;

  const desiredX = state.player.x + useVec.x * MAX_SPEED * speedMult * dt;
  const desiredY = state.player.y + useVec.y * MAX_SPEED * speedMult * dt;
  const resolved = Engine.resolveFloor(desiredX, desiredY, floors, PLAYER_R);
  state.player.x = resolved.x; state.player.y = resolved.y;

  // Any locked exit(s) in the CURRENT room spring open once the player has
  // stood motionless for unlockHoldTime seconds -- flipping `locked` back
  // to false here makes this naturally edge-triggered: the very next frame
  // the room has no locked exits left, so the SFX/branch never repeats.
  const lockedExits = room.exits.filter((e) => e.locked);
  if (lockedExits.length && state.stillTimer >= MAZE.unlockHoldTime) {
    lockedExits.forEach((e) => { e.locked = false; });
    SFX.doorUnlock();
  }

  // Ambient dead-end floor-collapse trap -- triggers once the player
  // actually walks into the room's own hub, not just crosses the entry
  // threshold.
  if (room.trapType === "floor") {
    const d = Math.hypot(state.player.x - 450, state.player.y - 325);
    if (d < FLOOR_TRAP_TRIGGER_DIST) { triggerFall(); return; }
  }

  if (state.raceTiger) state.raceTigerClock += dt;

  // Wake condition for the race tiger: only matters while standing in its
  // own room, only once actually past the 25%-of-room-depth mark (before
  // that the tiger is unconditionally dormant, matching the enforced speed
  // cap above), and -- unlike level 19's sneak mechanic -- inverted: any
  // frame with zero movement input wakes it, while active movement (at
  // full speed, once past the cap) keeps it asleep.
  if (room.isTigerRoom && state.raceTiger && !state.raceTigerAwake) {
    if (pastQuarter && !playerMoved) wakeRaceTiger();
  }

  // Ambient dead-end tiger trap -- same "dormant tiger tied to a room,
  // wakes the instant you're found in it" convention as levels 12/16-19.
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
    Tiger.draw(ctx, state.chasingTiger);
    return;
  }
  if (state.raceTiger && !state.raceTiger.caught && !state.raceTigerAwake && currentRoom().isTigerRoom) {
    Tiger.drawSleeping(ctx, state.raceTiger, state.raceTigerClock);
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

// Comic "floor gives way" sequence -- same shape as every other level's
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
// -- same reasoning every other level's race-tiger finale already uses:
// a run-past-it challenge only works if the player can actually see the
// tiger and judge distance/timing.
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
