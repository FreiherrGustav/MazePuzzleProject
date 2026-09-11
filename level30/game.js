"use strict";

// ============================================================================
// Constants
// ============================================================================

const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;
const FOG_RADIUS = 130;
const FALL_DURATION = 1.1;
const EATEN_DURATION = 1.6;
const FLOOR_TRAP_TRIGGER_DIST = 26;

// Root level's own secret-wall dwell-tell, reused verbatim (see DESIGN.md)
// for both hidden clue rooms.
const TELL_RANGE = 55;
const TELL_STATIONARY_SPEED = 20;
const TELL_DWELL_SEC = 0.6;

const SETTLE_DELAY = 1.0; // seconds of no ticks before the gears-settling cue plays

// ============================================================================
// Room graph plumbing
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
      state.roomId = exit.toRoom;
      state.player.x = exit.toSpawn.x;
      state.player.y = exit.toSpawn.y;
      return exit;
    }
  }
  return null;
}

// ============================================================================
// Modular arithmetic — solving "how many presses" for the hidden-room
// clues. Both dials tick 1 position per press (step 1), so this reduces to
// the target value itself -- kept as a real solve (not just `target`
// directly) so the shape stays correct if a level ever gives a pedestal a
// different step again. Brute force over the tiny ring size doubles as an
// acceptance check: if step and n were ever NOT coprime, some target would
// come back null instead of being silently assumed reachable.
// ============================================================================

function pressesToReach(step, n, target) {
  for (let k = 0; k < n; k++) {
    if ((step * k) % n === target) return k;
  }
  return null;
}

// Signed shortest distance from `from` to `to` around an n-ring, in
// [-n/2, n/2] -- positive is forward, negative is backward, magnitude is
// however many presses the shorter way actually takes. Used to animate
// the hidden-room ghost dial sweeping toward its target along whichever
// direction is actually shorter, instead of spelling that out as text.
function shortestRingDelta(from, to, n) {
  let d = ((to - from) % n + n) % n;
  if (d > n / 2) d -= n;
  return d;
}

// ============================================================================
// State
// ============================================================================

const pedestals = {
  inner: DialPedestal.spawn(MAZE.rooms.room2.pedestalDefs[0], { n: MAZE.rooms.room2.pedestalDefs[0].n, step: MAZE.rooms.room2.pedestalDefs[0].step, r: 80 }),
  outer: DialPedestal.spawn(MAZE.rooms.room2.pedestalDefs[1], { n: MAZE.rooms.room2.pedestalDefs[1].n, step: MAZE.rooms.room2.pedestalDefs[1].step, r: 80 }),
};

const state = {
  phase: "playing", // playing -> falling|eaten -> playing (respawn) | won
  player: { x: MAZE.start.x, y: MAZE.start.y },
  roomId: MAZE.startRoomId,
  fallTimer: 0, eatenTimer: 0,
  chasingTiger: null,

  dialIdleTimer: 0,
  dialEverTicked: false,
  gearsStopRequested: false,

  leftTellDwell: 0, leftTellSoundPlayed: false, leftRevealed: false, leftRevealedAt: 0,
  rightTellDwell: 0, rightTellSoundPlayed: false, rightRevealed: false, rightRevealedAt: 0,
};

// One dormant Tiger per room3 trap room whose trapType rolled "tiger" --
// same "one dict, rebuilt whenever the maze's own trap rolls change" shape
// level 20/24/25/26 already use. Level 28's trap rooms themselves are
// built once and never rerolled (only WHICH side leads to one changes),
// so this only ever needs building once too.
let tigers = {};
function spawnHazards() {
  tigers = {};
  for (const [id, room] of Object.entries(MAZE.rooms)) {
    if (room.trapType === "tiger") tigers[id] = Tiger.spawn({ x: 450, y: 325 });
  }
}
spawnHazards();

// Puzzle state is deliberately NOT session-persistent (see maze-data.js's
// own header comment) -- every death rerolls it fresh, unlike this
// project's usual "rolled-once state survives resetAfterDeath" convention.
function resetAfterDeath() {
  state.player.x = MAZE.start.x; state.player.y = MAZE.start.y;
  state.roomId = MAZE.startRoomId;
  state.phase = "playing";
  state.fallTimer = 0; state.eatenTimer = 0;
  state.chasingTiger = null;
  Object.values(tigers).forEach(Tiger.reset);

  MAZE.rerollPuzzle();
  pedestals.inner.pos = 0;
  pedestals.outer.pos = 0;
  pedestals.inner.active = false;
  pedestals.outer.active = false;

  state.dialIdleTimer = 0;
  state.dialEverTicked = false;
  state.gearsStopRequested = false;
  SFX.gearsHardStop();

  state.leftTellDwell = 0; state.leftTellSoundPlayed = false; state.leftRevealed = false;
  state.rightTellDwell = 0; state.rightTellSoundPlayed = false; state.rightRevealed = false;
}

// ============================================================================
// Input — via shared Engine.
// ============================================================================

const input = Engine.initInput();
const interact = Engine.initInteract();

function unlockAudio() {
  SFX.start();
  Music.start();
  Tiger.preload();
  DialPedestal.preload();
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
// Room 2 — the dials. DialPedestal.updateAll owns proximity/ticking; this
// starts the "ancient gears" cue the instant the player actually moves a
// dial (SFX.gearsBegin -- a no-op if it's already sustaining), and once
// they've gone quiet for SETTLE_DELAY, requests the fade-out (SFX itself
// enforces the minimum play time before that fade actually starts). Also
// makes sure the touch buttons never linger visible outside this room.
// ============================================================================

function updateDials(dt) {
  const room = currentRoom();
  if (room.id !== "room2") { interact.setInteractUIVisible(false); return; }

  const beforeInner = pedestals.inner.pos, beforeOuter = pedestals.outer.pos;
  DialPedestal.updateAll([pedestals.inner, pedestals.outer], state.player, interact);

  if (pedestals.inner.pos !== beforeInner || pedestals.outer.pos !== beforeOuter) {
    state.dialIdleTimer = 0;
    state.dialEverTicked = true;
    state.gearsStopRequested = false;
    SFX.gearsBegin();
  } else if (state.dialEverTicked) {
    state.dialIdleTimer += dt;
    if (state.dialIdleTimer >= SETTLE_DELAY && !state.gearsStopRequested) {
      SFX.gearsRequestStop();
      state.gearsStopRequested = true;
    }
  }
}

// ============================================================================
// Room 3 — live door gating. Each path's TWO segments are independently
// live every frame: the near (room3-adjacent) half only exists in
// room3.floors while the INNER ring matches that path's own assigned
// inner target; the far (destination-adjacent) half likewise for the
// OUTER ring. The permanent entry back to room2 (side S) is never touched
// here at all.
// ============================================================================

// A pedestal's OWN `.pos` is always the honest, literal notch it's
// pointing at (never hidden -- see shared/dial-pedestal.js). The puzzle's
// own gating/clue math instead reads an "effective" ring value derived
// from it via that dial's own `gateStep` (inner 3, outer 1, both coprime
// with RING_N -- see maze-data.js's pedestalDefs for why): the widget
// ticks one visible notch per press either way, this is purely a level-
// side interpretation layered on top, never anything the widget itself
// knows about.
function effectiveValue(pedestal, gateStep) {
  return (pedestal.pos * gateStep) % pedestal.n;
}

function updateRoom3Doors() {
  const room3 = MAZE.rooms.room3;
  const innerGateStep = MAZE.rooms.room2.pedestalDefs[0].gateStep;
  const outerGateStep = MAZE.rooms.room2.pedestalDefs[1].gateStep;
  const innerEffective = effectiveValue(pedestals.inner, innerGateStep);
  const outerEffective = effectiveValue(pedestals.outer, outerGateStep);
  room3.paths.forEach((p) => {
    const innerOpen = innerEffective === p.inner;
    const outerOpen = outerEffective === p.outer;
    const nearKey = "b_" + p.side + "_near", farKey = "b_" + p.side + "_far";
    if (innerOpen) room3.floors[nearKey] = p.nearRect; else delete room3.floors[nearKey];
    if (outerOpen) room3.floors[farKey] = p.farRect; else delete room3.floors[farKey];
    p.innerOpen = innerOpen;
    p.outerOpen = outerOpen;
  });
}

// ============================================================================
// Hidden-room clues — dwell-tell, computed fresh every reveal from
// whatever the CURRENT roll happens to be (never cached), so a post-death
// reroll shows up correctly the very next visit.
// ============================================================================

function updateClueTell(dt, speed) {
  const room = currentRoom();
  const isLeft = room.id === "leftClueRoom";
  const isRight = room.id === "rightClueRoom";
  if (!isLeft && !isRight) return;

  const anchor = room.tellAnchor;
  const dist = Math.hypot(state.player.x - anchor.x, state.player.y - anchor.y);
  const near = dist < TELL_RANGE && speed < TELL_STATIONARY_SPEED;

  const dwellKey = isLeft ? "leftTellDwell" : "rightTellDwell";
  const soundKey = isLeft ? "leftTellSoundPlayed" : "rightTellSoundPlayed";
  const revealedKey = isLeft ? "leftRevealed" : "rightRevealed";
  const revealedAtKey = isLeft ? "leftRevealedAt" : "rightRevealedAt";

  if (near) {
    state[dwellKey] += dt;
  } else {
    state[dwellKey] = 0;
    state[soundKey] = false;
    state[revealedKey] = false;
  }
  if (state[dwellKey] >= TELL_DWELL_SEC) {
    // Timestamp only the false -> true transition, so re-dwelling on a
    // later visit re-triggers the ghosts' own fade-in instead of leaving
    // them permanently at full opacity from the very first reveal.
    if (!state[revealedKey]) state[revealedAtKey] = performance.now();
    state[revealedKey] = true;
    if (!state[soundKey]) { SFX.reveal(); state[soundKey] = true; }
  }
}

// ============================================================================
// Update
// ============================================================================

function update(dt) {
  if (state.phase === "won") return;
  if (state.phase === "falling") { state.fallTimer += dt; if (state.fallTimer >= FALL_DURATION) resetAfterDeath(); return; }
  if (state.phase === "eaten") { state.eatenTimer += dt; if (state.eatenTimer >= EATEN_DURATION) resetAfterDeath(); return; }

  const floors = floorList();
  const useVec = input.getMoveVec();
  const playerMoved = useVec.x !== 0 || useVec.y !== 0;
  const prevX = state.player.x, prevY = state.player.y;
  const desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  const desiredY = state.player.y + useVec.y * MAX_SPEED * dt;
  const resolved = Engine.resolveFloor(desiredX, desiredY, floors, PLAYER_R);
  state.player.x = resolved.x; state.player.y = resolved.y;
  const traveled = Math.hypot(state.player.x - prevX, state.player.y - prevY);
  const speed = dt > 0 ? traveled / dt : 0;

  updateDials(dt);
  updateRoom3Doors();
  updateClueTell(dt, speed);

  const room = currentRoom();

  // Room3's trap rooms use the exact same trapType convention as every
  // other wrong-turn room in this project -- floor/portal collapse near
  // the hub center, tiger wakes on entry.
  if (room.trapType === "floor" || room.trapType === "portal") {
    const d = Math.hypot(state.player.x - 450, state.player.y - 325);
    if (d < FLOOR_TRAP_TRIGGER_DIST) {
      triggerFall(room.trapType === "portal" ? SFX.portalFallCue : SFX.fallWhistle);
      return;
    }
  }

  const exit = checkExits();
  if (exit) return;

  if (room.isEscapeRoom) {
    const orb = room.escapeOrb;
    const d = Math.hypot(state.player.x - orb.x, state.player.y - orb.y);
    if (d < orb.r) { triggerWin(); return; }
  }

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
  if (!room.isEscapeRoom) return;
  Engine.drawOrb(ctx, room.escapeOrb, room.escapeOrb.r, { color: MAZE.orbHaloColor, glow: true });
}
function drawPedestals() {
  const room = currentRoom();
  if (room.id !== "room2") return;
  DialPedestal.draw(ctx, pedestals.inner);
  DialPedestal.draw(ctx, pedestals.outer);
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

// Each path's own two INDEPENDENT doors -- an inner-gated one right at
// room3's own mouth, an outer-gated one further out at the segment seam.
// Each shows only its own ring's match state; a path is only actually
// walkable once BOTH read open. Identical in appearance whether this path
// is the current safe one or a trap -- only which doors are open is ever
// shown, never which kind of destination is behind them.
function drawDoorPair(center, side, open) {
  const horizontal = side === "N" || side === "S";
  const leafLen = 20, gapOpen = 24, gapClosed = 2;
  const gap = open ? gapOpen : gapClosed;
  ctx.save();
  ctx.fillStyle = open ? "#5a4a2a" : "#3a3d4d";
  ctx.strokeStyle = open ? "#c9a24a" : "#50556b";
  ctx.lineWidth = 2;
  if (horizontal) {
    ctx.fillRect(center.x - gap / 2 - leafLen, center.y - 6, leafLen, 12);
    ctx.strokeRect(center.x - gap / 2 - leafLen, center.y - 6, leafLen, 12);
    ctx.fillRect(center.x + gap / 2, center.y - 6, leafLen, 12);
    ctx.strokeRect(center.x + gap / 2, center.y - 6, leafLen, 12);
  } else {
    ctx.fillRect(center.x - 6, center.y - gap / 2 - leafLen, 12, leafLen);
    ctx.strokeRect(center.x - 6, center.y - gap / 2 - leafLen, 12, leafLen);
    ctx.fillRect(center.x - 6, center.y + gap / 2, 12, leafLen);
    ctx.strokeRect(center.x - 6, center.y + gap / 2, 12, leafLen);
  }
  ctx.restore();
}
function drawRoom3Doors() {
  const room = currentRoom();
  if (room.id !== "room3") return;
  room.paths.forEach((p) => {
    drawDoorPair(p.mouthPoint, p.side, p.innerOpen);
    drawDoorPair(p.midPoint, p.side, p.outerOpen);
  });
}

const CLUE_FADE_MS = 900;
const NEEDLE_SWEEP_ARC = (55 * Math.PI) / 180;
const NEEDLE_SWEEP_MS = 850;
const NEEDLE_HOLD_MS = 280;

function drawClue() {
  const room = currentRoom();
  const isLeft = room.id === "leftClueRoom", isRight = room.id === "rightClueRoom";
  if (!isLeft && !isRight) return;
  const revealed = isLeft ? state.leftRevealed : state.rightRevealed;
  if (!revealed) return;

  const room3 = MAZE.rooms.room3;
  const safe = room3.paths[room3.safeIndex];
  const dialDef = isLeft ? MAZE.rooms.room2.pedestalDefs[0] : MAZE.rooms.room2.pedestalDefs[1];
  const livePedestal = isLeft ? pedestals.inner : pedestals.outer;
  const target = isLeft ? safe.inner : safe.outer;
  // The dial's own visible position that actually satisfies the gate
  // condition `(pos * gateStep) % n === target` -- NOT `target` itself
  // once gateStep != 1 (see maze-data.js's pedestalDefs comment). This is
  // the only thing the isolated symbol ever names.
  const requiredPos = pressesToReach(dialDef.gateStep, dialDef.n, target);

  const anchor = room.tellAnchor;
  const now = performance.now();
  const revealedAt = isLeft ? state.leftRevealedAt : state.rightRevealedAt;
  const fadeIn = Math.min(1, (now - revealedAt) / CLUE_FADE_MS);

  // Symbol, left of center: a gentle float + ripple so it never sits
  // perfectly still -- reads as an apparition, not a UI icon. Two
  // different periods (float vs ripple) keep the motion from ever
  // repeating in an obviously mechanical-looking way.
  const floatY = Math.sin(now / 1300) * 6;
  const ripple = 1 + Math.sin(now / 900) * 0.045;
  DialPedestal.drawGhostSymbol(ctx, anchor.x - 40, anchor.y - 96 + floatY, requiredPos, {
    alpha: 0.75 * fadeIn,
    size: 108 * ripple,
  });

  // Needle, right of center, overlapping the symbol slightly: a purely
  // directional gesture, not a precise sweep to a real angle — traces
  // ONE way (forward/backward, matching the shorter real turn's own
  // sign via `shortestRingDelta`) out from straight up, holds briefly,
  // then snaps back to straight up and repeats. Unlike the old full
  // dial-face preview, this never breathes back and forth; it's a
  // generic "turn this way" tell, not a sweep toward any real angle.
  const delta = shortestRingDelta(livePedestal.pos, requiredPos, dialDef.n);
  const direction = delta < 0 ? -1 : 1;
  const cycleMs = NEEDLE_SWEEP_MS + NEEDLE_HOLD_MS;
  const t = now % cycleMs;
  const sweepProgress = t < NEEDLE_SWEEP_MS
    ? 1 - (1 - t / NEEDLE_SWEEP_MS) * (1 - t / NEEDLE_SWEEP_MS) // ease-out on the way out
    : 1; // held at full sweep until the cycle wraps and snaps back to 0
  DialPedestal.drawGhostNeedle(ctx, anchor.x + 44, anchor.y - 48, direction * NEEDLE_SWEEP_ARC * sweepProgress, {
    alpha: 0.7 * fadeIn,
  });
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
  drawRoom3Doors();
  drawPedestals();
  drawTiger();
  drawPlayer();
  drawEatenSequence();
  drawFallingSequence();
}

function render() {
  const room = currentRoom();
  if (room.noFog) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawScene();
    drawClue();
    return;
  }
  Engine.renderWithFog(ctx, canvas.width, canvas.height, state.player, FOG_RADIUS, drawScene, {
    torches: room.torches, torchColor: MAZE.torchColor,
  });
  // Drawn AFTER the fog clip restores -- the ghost hint reaches well past
  // FOG_RADIUS (both images sit ~150-190px from the player), and it's
  // thematically a supernatural apparition anyway, not part of the lit
  // physical scene, so it makes sense for it to ignore the torch-light
  // radius entirely rather than get clipped by it.
  drawClue();
}

Engine.startLoop(update, render);
