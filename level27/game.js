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
const HUM_CUE_RANGE = 220; // how far out the guiding hum is audible from -- stage 0 only
const CHARGE_HINT_THRESHOLD = 2; // failed charges in the Minotaur's room before its entry corridor starts humming -- same as level 25's own mercy hint
const HINT_TONE = "mid"; // reuses this otherwise-silent-in-minotaurRoom tone voice rather than adding a 4th
const PROGRESS_STALL_THRESHOLD = 20; // seconds stuck in the same room before the Minotaur's chatter switches to a "not making progress" line

const LEAD_PAUSE_DURATION = 1.6; // stage 1: how long the Minotaur waits per room before moving on
const LEAD_SPEED = 85; // a walking pace, faster than patrol (55) but well under a charge (340) -- bumped slightly from 70
// The hub<->corridor OVERLAP (35px, in maze-data.js) was only ever sized
// for the PLAYER's 13px radius (needs 2*13 of overlap to clear the seam
// with room to spare) -- the Minotaur's own 30px body needs 2*30, well
// more than 35 provides, and gets stuck exactly on that seam if it tries
// to navigate corridors at its full radius. Collision (this constant) and
// bump/visual size (m.r, unchanged at 30) are deliberately different
// numbers only while leading -- it just needs to be safely under half of
// OVERLAP (17.5) to always find a rect whose own inset margin still
// covers the seam.
const LEAD_NAV_R = 15;
const LEAD_WALK_CYCLE_RATE = 5; // matches shared/minotaur.js's own patrol WALK_CYCLE_RATE
const OUTWARD = { N: { x: 0, y: -1 }, S: { x: 0, y: 1 }, E: { x: 1, y: 0 }, W: { x: -1, y: 0 } };

const SHAKE_MAGNITUDE = 5; // px
const SHAKE_DURATION = 0.14; // sec -- about 3-5 frames at 60fps

// ============================================================================
// Room graph plumbing — same state.roomId technique as level 25.
// ============================================================================

function currentRoom() { return MAZE.rooms[state.roomId]; }
function currentFloors() { return currentRoom().floors; }
function floorList() { return Object.values(currentFloors()); }

function crossedTrigger(pos, side, triggerValue) {
  if (side === "N") return pos.y <= triggerValue;
  if (side === "S") return pos.y >= triggerValue;
  if (side === "E") return pos.x >= triggerValue;
  return pos.x <= triggerValue; // W
}

function checkExits() {
  const room = currentRoom();
  for (const exit of room.exits) {
    if (crossedTrigger(state.player, exit.side, exit.trigger)) {
      // room0's own 3 tone exits are the only ever-pending ones (see
      // MAZE.ensureRoom in maze-data.js) -- exactly one of the three
      // actually gets built, the first time the player commits to it.
      const targetRoom = exit.pending ? MAZE.ensureRoom(exit) : MAZE.rooms[exit.toRoom];
      state.roomId = targetRoom.id;
      state.player.x = exit.toSpawn.x;
      state.player.y = exit.toSpawn.y;
      // The second "stop following" cue -- fires off the PLAYER actually
      // arriving in the orb room, independent of wherever the Minotaur
      // itself currently is (it's usually already there waiting, but this
      // is about the player's own arrival, not its own).
      if (targetRoom.id === "orbRoom" && !state.leadStopFollowing2Played) {
        SFX.minotaurStopFollowing2();
        state.leadStopFollowing2Played = true;
      }
      return exit;
    }
  }
  return null;
}

// Same distance/side-of-line helpers level 20/25 use for their own guiding
// hum -- reused here for the correct-path corridor's centerline (stage 0
// only; stage 1 never calls this, its rooms are deliberately silent).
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
  stage: 0, // 0: hum-guided approach to the Minotaur's room. 1: follow it out.
  player: { x: MAZE.start.x, y: MAZE.start.y },
  roomId: MAZE.startRoomId,

  fallTimer: 0, eatenTimer: 0,
  chasingTiger: null,

  // "Not making progress" detection for the Minotaur's own chatter (see
  // updateMinotaur) -- same plain "how long has state.roomId sat unchanged"
  // timer level 25 uses; only ever consulted while the Minotaur is actually
  // speaking (stage 0, mode "patrol"), so stage 1's own room-to-room
  // progression never spuriously counts as "stuck."
  lastRoomId: MAZE.startRoomId,
  roomStableTimer: 0,

  minotaurM: null,

  // One-shot cues for stage 1's leading walk -- see checkLeadStopFollowingCues
  // below. Reset every time a fresh stage 1 begins (advanceStage) so a
  // second attempt (after a wrong turn/trap sends the whole level back to
  // stage 0 and the player earns their way back here) plays both again.
  leadStopFollowing1Played: false,
  leadStopFollowing2Played: false,
};

// One dormant Tiger per wrong-turn (or minotaur-room trap-wall) room whose
// trapType rolled "tiger" -- rebuilt fresh every time MAZE itself is
// rebuilt (both buildMazeForStage(0) rerolls and the 0->1 stage advance),
// same "one dict, rebuilt whenever the maze changes" contract level 20/24/
// 25 already use, just called more than once per level here.
let tigers = {};
function spawnHazards() {
  tigers = {};
  for (const [id, room] of Object.entries(MAZE.rooms)) {
    if (room.trapType === "tiger") tigers[id] = Tiger.spawn({ x: 450, y: 325 });
  }
}
spawnHazards();

// Any trap or wrong turn, in EITHER stage, restarts the whole level from a
// freshly-rerolled stage 0 -- level 23's own "any mistake, start over"
// convention, and the direct mechanism behind "the Minotaur's path will be
// random": stage 1 only ever exists as of the most recent advanceStage(),
// so a fresh stage 0 attempt gets an entirely new (and entirely
// unrelated) stage 1 waiting on the other side once reached again. The old
// Minotaur instance is discarded outright rather than reset in place --
// unlike level 24/25's own resetAfterDeath, the maze itself just changed
// out from under it, so its `leadRoomId`/waypoints would be pointing at
// rooms that no longer exist. A fresh one lazily spawns the same way it
// did on first load, the moment the player re-enters the new minotaurRoom.
function resetToStageZero() {
  state.stage = 0;
  MAZE = buildMazeForStage(0);
  state.player.x = MAZE.start.x; state.player.y = MAZE.start.y;
  state.roomId = MAZE.startRoomId;
  state.phase = "playing";

  state.fallTimer = 0; state.eatenTimer = 0;
  state.chasingTiger = null;
  state.lastRoomId = MAZE.startRoomId;
  state.roomStableTimer = 0;
  state.minotaurM = null;
  state.leadStopFollowing1Played = false;
  state.leadStopFollowing2Played = false;

  spawnHazards();
}

// Fired the instant the Minotaur's charge lands on the entry side (see
// updateMinotaur's onEntryCharge below) -- swaps in the blind 3-room
// stage 1 maze and hands the SAME Minotaur instance off into "leading"
// mode, already positioned at the new maze's own start room.
function advanceStage() {
  state.stage = 1;
  MAZE = buildMazeForStage(1);
  state.roomId = MAZE.startRoomId;
  state.lastRoomId = MAZE.startRoomId;
  state.roomStableTimer = 0;
  state.player.x = MAZE.start.x; state.player.y = MAZE.start.y;
  state.phase = "playing";
  spawnHazards();
  state.leadStopFollowing1Played = false;
  state.leadStopFollowing2Played = false;

  const m = state.minotaurM;
  m.mode = "leading";
  m.leadRoomId = MAZE.startRoomId;
  m.x = MAZE.start.x + 40; m.y = MAZE.start.y; // offset a little, not exactly on the player
  m.leadPhase = "toCenter";
  m.leadPauseTimer = LEAD_PAUSE_DURATION;
  m.moving = false;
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
// The guiding tones — stage 0 only. Every stage-0 room carries its own
// room.toneSides map (side -> "high"/"mid"/"low", built in maze-data.js),
// with anywhere from 0 to 3 entries live at once (room0 has all 3
// simultaneously, since no tone is locked in yet; later rooms have at
// most 2: the locked tone plus one decoy). Each tone gets its own
// independent proximity cue, same technique as level 20/25's own single
// guiding hum, just three voices instead of one -- whichever side has no
// entry in toneSides is the silent option and gets no cue at all. Stage
// 1's x1..x3 carry a correctSide field too, but purely for the Minotaur's
// own routing (see updateLeadingMinotaur) -- game.js never feeds it into
// any tone cue, so those rooms stay exactly as silent as "only the
// Minotaur can find the correct path" requires.
// ============================================================================

// The loudest currently-live tone cue also drives the score's own adaptive
// lowpass filter (shared/music.js) -- muffled by default, opening up the
// closer the player gets to whichever tone they're actually tracking, and
// pinned fully open any time the Minotaur is sharing the player's own
// current room (stage 0's minotaurRoom, or stage 1 while it's still
// visibly leading right alongside them).
function updateHumCue() {
  const room = currentRoom();
  const toneSides = state.stage === 0 ? (room.toneSides || {}) : {};
  let maxCloseness = 0;
  TONES.forEach((tone) => {
    const side = Object.keys(toneSides).find((s) => toneSides[s] === tone);
    if (!side) { SFX.setToneCue(tone, 0, 0); return; }
    const len = branchLength(side, room.hub);
    const far = spawnFor(side, room.hub, len);
    const dist = distToSegment(state.player.x, state.player.y, 450, 325, far.x, far.y);
    const sideOf = sideOfSegment(state.player.x, state.player.y, 450, 325, far.x, far.y);
    const closeness = 1 - Math.min(1, dist / HUM_CUE_RANGE);
    SFX.setToneCue(tone, closeness, Math.max(-1, Math.min(1, sideOf / HUM_CUE_RANGE)));
    if (closeness > maxCloseness) maxCloseness = closeness;
  });

  // Mercy hint: the Minotaur's room has no visual or audio tell for which
  // of its 4 walls is the real (entry-side) one -- three guesses out of
  // four crumble a wall into a guaranteed hazard instead. After 2 failed
  // charges in this same visit (chargeCount only resets on a full level
  // restart, not between individual charges), the entry corridor -- the
  // one the player already walked in through -- starts humming on the
  // otherwise-silent "mid" tone voice, same threshold/spirit as level 25's
  // own hiddenConnection hint. Guarded on mode !== "leading"/"idle" so this
  // never fires once the real entry charge has already landed and handed
  // off to stage 1.
  const m = state.minotaurM;
  if (room.isMinotaurRoom && m && m.mode !== "leading" && m.mode !== "idle" && m.chargeCount >= CHARGE_HINT_THRESHOLD) {
    const seg = room.entryHintSegment;
    const dist = distToSegment(state.player.x, state.player.y, seg.x1, seg.y1, seg.x2, seg.y2);
    const sideOf = sideOfSegment(state.player.x, state.player.y, seg.x1, seg.y1, seg.x2, seg.y2);
    const closeness = 1 - Math.min(1, dist / HUM_CUE_RANGE);
    SFX.setToneCue(HINT_TONE, closeness, Math.max(-1, Math.min(1, sideOf / HUM_CUE_RANGE)));
    if (closeness > maxCloseness) maxCloseness = closeness;
  }

  Music.duckForCue(maxCloseness);
}

// ============================================================================
// The Minotaur — stage 0's patrol + charge (shared/minotaur.js), and stage
// 1's "leading" walk, driven entirely by this file (see shared/minotaur.js's
// own note: once a charge lands on the entry side, it hands off "leading"
// mode to the level rather than managing it internally).
// ============================================================================

// Is the Minotaur currently something the player, in their own current
// room, should actually see/collide with? Stage 0: only while it's still
// "about" minotaurRoom (not once it's left into "leading"). Stage 1: only
// while its own independent leadRoomId matches whichever room the player
// is standing in right now.
function minotaurInCurrentRoom() {
  const m = state.minotaurM;
  if (!m) return false;
  if (m.mode === "leading" || m.mode === "idle") return m.leadRoomId === state.roomId;
  return currentRoom().isMinotaurRoom;
}

// Note this deliberately does NOT gate on the player's own currentRoom()
// the way level 24/25's version does -- a charge aimed at the entry can
// shove the player back out through the corridor ahead of it (resolveSolid
// pushing them along its own charge line), which would otherwise stall the
// Minotaur's own state machine mid-charge the instant the player's room
// changed out from under it. Once spawned, it keeps progressing on its own
// schedule regardless of where the player currently is, using
// minotaurRoom's own fixed floors rather than floorList().
function updateMinotaur(dt) {
  if (state.stage !== 0) return;
  const room = MAZE.rooms.minotaurRoom;
  if (!state.minotaurM) {
    if (!currentRoom().isMinotaurRoom) return; // lazy first spawn still waits for the player to arrive
    state.minotaurM = Minotaur.spawn(room.minotaurWaypoints);
  }
  const m = state.minotaurM;
  if (m.mode === "leading" || m.mode === "idle") return; // already handed off, see updateLeadingMinotaur
  Minotaur.update(m, dt, Object.values(room.floors), {
    playerPresent: currentRoom().isMinotaurRoom,
    noticeDelay: MINOTAUR_NOTICE_DELAY,
    returningEncounter: true, // "it's you again" + insults/progress-lines instead of level 24's hello/phrases
    playerStuck: state.roomStableTimer >= PROGRESS_STALL_THRESHOLD,
    chargeEnabled: true,
    hub: room.hub,
    entrySide: room.entrySide,
    allowEntryCharge: true,
    onEntryCharge: () => advanceStage(),
    onCrash: (side) => {
      Engine.triggerScreenShake(SHAKE_MAGNITUDE, SHAKE_DURATION);
      const wc = room.wallConnections[side];
      if (!wc || room.floors[wc.floorKey]) return; // not a real wall, or already crumbled
      room.floors[wc.floorKey] = wc.floorRect;
      room.exits.push(wc.exit);
    },
  });
}

// Stage 1 only: walks the Minotaur, room by room, toward each room's own
// correctSide exit -- pausing a beat on arrival in a fresh room before
// setting off, exactly mirroring checkExits()'s own crossedTrigger/toSpawn
// teleport but for the Minotaur's own independent `leadRoomId` instead of
// state.roomId. Every room in this engine is independently centered on the
// same local (450,325) hub point, so this keeps working correctly even
// while the player is standing in a completely different room.
function updateLeadingMinotaur(dt) {
  const m = state.minotaurM;
  if (!m || m.mode !== "leading") return;
  const room = MAZE.rooms[m.leadRoomId];
  if (!room) return;

  if (m.leadPauseTimer > 0) {
    m.leadPauseTimer -= dt;
    m.moving = false;
    if (m.leadPauseTimer > 0) return;
  }

  const exit = room.exits.find((e) => e.side === room.correctSide);
  if (!exit) { m.moving = false; return; }

  // Steer via the hub center first, then straight down the correct
  // corridor's own axis -- heading directly for a fixed far point can cut
  // a diagonal corner tight enough to clip a corridor wall (the Minotaur's
  // 30px radius leaves far less slack in a 70px-wide corridor than the
  // player's 13px radius does).
  //
  // `m.leadPhase` is a one-way switch ("toCenter" -> "toExit"), not a live
  // distance check -- checking distance-to-center fresh every frame flips
  // back and forth right at the threshold once the Minotaur settles near
  // it (target changes -> direction reverses -> distance crosses back over
  // the threshold -> target changes again), which never actually
  // converges. Reset to "toCenter" only happens on an actual room change.
  if (m.leadPhase === "toCenter" && Math.hypot(450 - m.x, 325 - m.y) < 4) {
    m.leadPhase = "toExit";
  }

  let vx, vy;
  if (m.leadPhase === "toCenter") {
    const dx = 450 - m.x, dy = 325 - m.y;
    const dist = Math.hypot(dx, dy) || 1;
    vx = (dx / dist) * LEAD_SPEED; vy = (dy / dist) * LEAD_SPEED;
  } else {
    // "toExit" walks a fixed compass direction rather than aiming at a
    // point -- spawnFor()'s own point is meant as a TELEPORT destination
    // (SPAWN_INSET back from the corridor's far end), which sits BEFORE
    // exit.trigger, not past it; aiming there would arrive and stop short
    // of ever actually crossing the trigger. A constant heading needs no
    // such point -- crossedTrigger fires whenever it actually gets there.
    const dir = OUTWARD[exit.side];
    vx = dir.x * LEAD_SPEED; vy = dir.y * LEAD_SPEED;
  }
  m.facing = Math.atan2(vy, vx);
  m.walkPhase += dt * LEAD_WALK_CYCLE_RATE;
  const resolved = Engine.resolveFloor(m.x + vx * dt, m.y + vy * dt, Object.values(room.floors), LEAD_NAV_R);
  m.x = resolved.x; m.y = resolved.y;
  m.moving = true;

  if (crossedTrigger(m, exit.side, exit.trigger)) {
    m.leadRoomId = exit.toRoom;
    m.x = exit.toSpawn.x; m.y = exit.toSpawn.y;
    m.leadPhase = "toCenter";
    // The "stop following" cue -- the Minotaur is walking to the exit now,
    // this just marks that it's actually left the first room of the walk.
    if (exit.toRoom === "x2" && !state.leadStopFollowing1Played) {
      SFX.minotaurStopFollowing1();
      state.leadStopFollowing1Played = true;
    }
    if (exit.toRoom === "orbRoom") {
      m.mode = "idle";
      m.moving = false;
    } else {
      m.leadPauseTimer = LEAD_PAUSE_DURATION;
    }
  }
}

// ============================================================================
// Update
// ============================================================================

function update(dt) {
  Engine.updateDust(dt);
  if (state.phase === "won") return;
  if (state.phase === "falling") { state.fallTimer += dt; if (state.fallTimer >= FALL_DURATION) resetToStageZero(); return; }
  if (state.phase === "eaten") { state.eatenTimer += dt; if (state.eatenTimer >= EATEN_DURATION) resetToStageZero(); return; }

  const stageAtStart = state.stage;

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

  // Wrong-turn floor-collapse / portal traps (both stages) and the
  // Minotaur room's own three guaranteed-trap walls (same trapType field,
  // same trigger-near-hub-center check) -- identical mechanism either way.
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
  updateLeadingMinotaur(dt);

  // advanceStage() may have just fired (inside updateMinotaur's
  // onEntryCharge) and already relocated the player/MAZE cleanly -- the
  // rest of this frame's checks below all assume `room` is still the
  // room the player is actually standing in, which is no longer true.
  if (state.stage !== stageAtStart) return;

  // The Minotaur's body is solid -- push the player back out on overlap,
  // even mid-charge (non-lethal: getting run into just shoves you aside).
  // Only while it's actually sharing the player's own current room.
  if (minotaurInCurrentRoom()) {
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
  if (minotaurInCurrentRoom()) Minotaur.draw(ctx, state.minotaurM);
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
