"use strict";

// ============================================================================
// Constants
// ============================================================================

const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;
const FOG_RADIUS = 130;

const EATEN_DURATION = 1.6;
const FALL_DURATION = 1.1;
const FLOOR_TRAP_TRIGGER_DIST = 26;

const MINOTAUR_NOTICE_DELAY = 3.0;
const CHARGE_HINT_THRESHOLD = 2; // "charges twice but doesn't break the wall" -> start humming
const HUM_CUE_RANGE = 220; // how far out the guiding hum is audible from
const PROGRESS_STALL_THRESHOLD = 20; // seconds stuck in the same room before the Minotaur's chatter switches to a "not making progress" line

const SHAKE_MAGNITUDE = 5; // px
const SHAKE_DURATION = 0.14; // sec -- about 3-5 frames at 60fps

// ============================================================================
// Room graph plumbing — same state.roomId technique as level 24.
// ============================================================================

function currentRoom() { return MAZE.rooms[state.roomId]; }
function currentFloors() { return currentRoom().floors; }
function floorList() { return Object.values(currentFloors()); }

function crossedTrigger(player, side, triggerValue) {
  if (side === "N") return player.y <= triggerValue;
  if (side === "S") return player.y >= triggerValue;
  if (side === "E") return player.x >= triggerValue;
  return player.x <= triggerValue; // W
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

// Same distance/side-of-line helpers level 20 uses for its own guiding hum
// (void bridge) -- reused here for the correct-path corridor's centerline.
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

// ============================================================================
// State
// ============================================================================

const state = {
  phase: "playing", // playing -> falling|eaten -> playing (respawn) | won
  player: { x: MAZE.start.x, y: MAZE.start.y },
  roomId: MAZE.startRoomId,

  fallTimer: 0, eatenTimer: 0,
  chasingTiger: null,

  // "Not making progress" detection for the Minotaur's own chatter (see
  // updateMinotaur) -- a plain, level-wide "how long has state.roomId sat
  // unchanged" timer, since reaching the Minotaur's room already means no
  // further room change happens until the charge actually lands or a trap
  // resets everything, so this doubles as "stuck fighting the charge" with
  // no extra bookkeeping needed.
  lastRoomId: MAZE.startRoomId,
  roomStableTimer: 0,

  minotaurM: null,
  // Whether the Minotaur has broken the hidden wall open -- permanent for
  // the whole play session once true, same as level 24's own puzzle-state
  // fields (stoneActivated etc.), unlike the transient per-life state below
  // that DOES reset on death.
  wallBroken: false,
};

// One dormant Tiger per wrong-turn room whose trapType rolled "tiger,"
// built once (the maze itself is fixed for the page's whole life) and just
// reset back to dormant on every death, same as level 20/24's own tigers
// dict.
let tigers = {};
function spawnHazards() {
  tigers = {};
  for (const [id, room] of Object.entries(MAZE.rooms)) {
    if (room.trapType === "tiger") tigers[id] = Tiger.spawn({ x: 450, y: 325 });
  }
}
spawnHazards();

// Dying returns the player to the starting room; the maze itself (topology,
// wrong-turn trap placement, which side is correct in each room, which wall
// hides the path) was only ever random on first load and stays fixed from
// then on. Only transient per-life state resets here -- position, phase,
// timers, each hazard's own chase/patrol/charge state. `wallBroken`, once
// true, stays true (same "discoveries survive death" convention level 24
// uses for its own door conditions).
function resetAfterDeath() {
  state.player.x = MAZE.start.x; state.player.y = MAZE.start.y;
  state.roomId = MAZE.startRoomId;
  state.phase = "playing";

  state.fallTimer = 0; state.eatenTimer = 0;
  state.chasingTiger = null;
  state.lastRoomId = MAZE.startRoomId;
  state.roomStableTimer = 0;

  Object.values(tigers).forEach(Tiger.reset);
  if (state.minotaurM) Minotaur.reset(state.minotaurM);
}

// ============================================================================
// Input — via shared Engine.
// ============================================================================

const input = Engine.initInput();

function unlockAudio() {
  SFX.start();
  Music.start();
  Tiger.preload();
  Minotaur.preload();
  Engine.initIdleVoice("../Sounds/");
}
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
function triggerFall(cue) {
  state.phase = "falling";
  state.fallTimer = 0;
  cue();
  Engine.playFallScream();
}

// ============================================================================
// The guiding hum — one high-pitched voice, retargeted per frame at
// whichever corridor currently carries it: the correct exit in room0/p1/
// p2/p3, or (once hinted) the Minotaur room's hidden wall. The same
// closeness value also drives the score's own adaptive lowpass filter
// (shared/music.js) -- muffled by default, opening up as the cue itself
// gets louder, plus fully open any time the Minotaur's room itself is the
// one active objective in play.
// ============================================================================

function updateHumCue() {
  const room = currentRoom();
  let segment = null;
  if (room.correctSide) {
    const len = branchLength(room.correctSide, room.hub);
    const near = hubEdgePoint(room.correctSide, room.hub);
    const far = spawnFor(room.correctSide, room.hub, len);
    segment = { x1: near.x, y1: near.y, x2: far.x, y2: far.y };
  } else if (room.isMinotaurRoom && !state.wallBroken && state.minotaurM && state.minotaurM.chargeCount >= CHARGE_HINT_THRESHOLD) {
    segment = room.hiddenConnection.hintSegment;
  }
  if (!segment) {
    SFX.setHumCue(0, 0);
    Music.duckForCue(0); // nothing to protect -- full presence (this is also minotaurRoom's own "felt" state before the charge-hint hum kicks in)
    return;
  }
  const dist = distToSegment(state.player.x, state.player.y, segment.x1, segment.y1, segment.x2, segment.y2);
  const side = sideOfSegment(state.player.x, state.player.y, segment.x1, segment.y1, segment.x2, segment.y2);
  const closeness = 1 - Math.min(1, dist / HUM_CUE_RANGE);
  SFX.setHumCue(closeness, Math.max(-1, Math.min(1, side / HUM_CUE_RANGE)));
  // No more room.isMinotaurRoom special-case here -- a real segment in the
  // Minotaur room only ever means the charge-hint hum is genuinely active,
  // and it deserves the same duck-so-it's-audible treatment as every other
  // guiding hum, not a hardcoded "stay fully open" that used to drown it out.
  Music.duckForCue(closeness);
}

// ============================================================================
// The Minotaur — patrol + the opt-in charge mechanic (shared/minotaur.js).
// ============================================================================

function updateMinotaur(dt) {
  const room = currentRoom();
  if (!room.isMinotaurRoom) return;
  if (!state.minotaurM) state.minotaurM = Minotaur.spawn(room.minotaurWaypoints);
  Minotaur.update(state.minotaurM, dt, floorList(), {
    playerPresent: true,
    noticeDelay: MINOTAUR_NOTICE_DELAY,
    returningEncounter: true, // "it's you again" + insults/progress-lines instead of level 24's hello/phrases
    playerStuck: state.roomStableTimer >= PROGRESS_STALL_THRESHOLD,
    chargeEnabled: true,
    hub: room.hub,
    entrySide: room.entrySide,
    onCrash: (side) => {
      Engine.triggerScreenShake(SHAKE_MAGNITUDE, SHAKE_DURATION);
      if (state.wallBroken || side !== room.hiddenPathSide) return;
      state.wallBroken = true;
      room.floors[room.hiddenConnection.floorKey] = room.hiddenConnection.floorRect;
      room.exits.push(room.hiddenConnection.exit);
    },
  });
}

// ============================================================================
// Update
// ============================================================================

function update(dt) {
  Engine.updateDust(dt);
  if (state.phase === "won") return;
  if (state.phase === "falling") { state.fallTimer += dt; if (state.fallTimer >= FALL_DURATION) resetAfterDeath(); return; }
  if (state.phase === "eaten") { state.eatenTimer += dt; if (state.eatenTimer >= EATEN_DURATION) resetAfterDeath(); return; }

  const floors = floorList();
  const useVec = input.getMoveVec();
  const playerMoved = useVec.x !== 0 || useVec.y !== 0;
  const desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  const desiredY = state.player.y + useVec.y * MAX_SPEED * dt;
  const resolved = Engine.resolveFloor(desiredX, desiredY, floors, PLAYER_R);
  state.player.x = resolved.x; state.player.y = resolved.y;

  const room = currentRoom();

  if (state.roomId !== state.lastRoomId) { state.lastRoomId = state.roomId; state.roomStableTimer = 0; }
  else { state.roomStableTimer += dt; }

  // Wrong-turn floor-collapse / portal traps -- same "collapse near hub
  // center" trigger as level 20/24, just two different SFX cues on the
  // same falling-hole sequence.
  if (room.trapType === "floor" || room.trapType === "portal") {
    const d = Math.hypot(state.player.x - 450, state.player.y - 325);
    if (d < FLOOR_TRAP_TRIGGER_DIST) {
      if (room.trapType === "floor") Engine.triggerScreenShake(SHAKE_MAGNITUDE, SHAKE_DURATION);
      triggerFall(room.trapType === "portal" ? SFX.portalFallCue : SFX.fallWhistle);
      return;
    }
  }

  updateHumCue();
  updateMinotaur(dt);

  // The Minotaur's body is solid -- push the player back out on overlap,
  // even mid-charge (non-lethal: getting run into just shoves you aside).
  if (room.isMinotaurRoom && state.minotaurM) {
    const pushed = Minotaur.resolveSolid(state.minotaurM, state.player.x, state.player.y, PLAYER_R, { chargeEnabled: true });
    state.player.x = pushed.x; state.player.y = pushed.y;
  }

  const exit = checkExits();
  if (exit) return;

  if (room.isOrbRoom) {
    const orb = room.escapeOrb;
    const d = Math.hypot(state.player.x - orb.x, state.player.y - orb.y);
    if (d < orb.r) { triggerWin(); return; }
  }

  // Wrong-turn tiger trap -- wakes the instant the player is in a room
  // whose trapType rolled "tiger."
  if (!state.chasingTiger) {
    const dormant = tigers[state.roomId];
    if (dormant && !dormant.caught) state.chasingTiger = dormant;
  }
  if (state.chasingTiger && !state.chasingTiger.caught) {
    const result = Tiger.update(state.chasingTiger, dt, state.player, floors, PLAYER_R, MAX_SPEED, playerMoved);
    if (result.caught) { state.phase = "eaten"; state.eatenTimer = 0; }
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
  Engine.drawFloors(ctx, currentFloors(), { hiddenKeys: room.hiddenKeys || [], litColor });
}

function drawTorches() {
  Engine.drawTorches(ctx, currentRoom().torches || [], { color: MAZE.torchColor });
}

function drawOrb() {
  const room = currentRoom();
  if (!room.isOrbRoom) return;
  Engine.drawOrb(ctx, room.escapeOrb, room.escapeOrb.r, { color: MAZE.orbHaloColor, glow: true });
}

function drawMinotaur() {
  const room = currentRoom();
  if (room.isMinotaurRoom && state.minotaurM) Minotaur.draw(ctx, state.minotaurM);
}

function activeTiger() { return state.chasingTiger; }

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
  drawOrb();
  drawMinotaur();
  drawTiger();
  drawPlayer();
  drawEatenSequence();
  drawFallingSequence();
  Engine.drawDust(ctx);
}

// The Minotaur room and the orb room both drop fog of war entirely -- same
// "you should be able to see across it" convention every other finale room
// in this project uses.
function render() {
  const room = currentRoom();
  ctx.save();
  Engine.applyScreenShake(ctx);
  if (room.noFog) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawScene();
  } else {
    Engine.renderWithFog(ctx, canvas.width, canvas.height, state.player, FOG_RADIUS, drawScene, {
      torches: room.torches, torchColor: MAZE.torchColor,
    });
  }
  ctx.restore();
}

Engine.startLoop(update, render);
