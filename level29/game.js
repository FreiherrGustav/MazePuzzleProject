"use strict";

// ============================================================================
// Constants
// ============================================================================

const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;
const FOG_RADIUS = 130;

const SKULL_TRAP_DWELL_SEC = 1.5; // both dials held on skull this long -> trap fires
const SKULL_TRAP_DURATION = 1.4;  // red-overlay build-up before the reset

// ============================================================================
// Room graph plumbing — identical to every other level in this project.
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

// Shortest distance between two ring positions, in [0, n/2] -- 0 is an
// exact match, n/2 is as far as two positions on this ring can ever be
// (directly opposite). Purely the "how close is my current guess"
// feedback metric; nothing here cares about which DIRECTION is shorter
// the way level 28's own needle-sweep hint does, since this level never
// tells the player which way to turn, only how warm they are.
function ringDistance(a, b, n) {
  const d = Math.abs(a - b);
  return Math.min(d, n - d);
}

function isSolved() {
  return pedestals.inner.pos === MAZE.innerTarget && pedestals.outer.pos === MAZE.outerTarget;
}

// ============================================================================
// State
// ============================================================================

const pedestals = {
  inner: DialPedestal.spawn(MAZE.rooms.room2.pedestalDefs[0], { n: MAZE.rooms.room2.pedestalDefs[0].n, step: MAZE.rooms.room2.pedestalDefs[0].step, r: 80 }),
  outer: DialPedestal.spawn(MAZE.rooms.room2.pedestalDefs[1], { n: MAZE.rooms.room2.pedestalDefs[1].n, step: MAZE.rooms.room2.pedestalDefs[1].step, r: 80 }),
};

const state = {
  phase: "playing", // playing -> skullTrap -> playing (reset) | won
  player: { x: MAZE.start.x, y: MAZE.start.y },
  roomId: MAZE.startRoomId,
  skullDwell: 0,
  skullTrapTimer: 0,
  solvedAnnounced: false,
};

// Targets are rolled once by maze-data.js at load and never touched again
// here -- unlike level 28's own Polar Grid, this puzzle is a genuine
// combination lock: rescrambling it on every death would erase whatever
// the player had already learned from the hot/cold feedback, undermining
// the entire mechanic. Death only sends the player back to try the SAME
// combination again.
function resetAfterDeath() {
  state.player.x = MAZE.start.x; state.player.y = MAZE.start.y;
  state.roomId = MAZE.startRoomId;
  state.phase = "playing";
  state.skullDwell = 0;
  state.skullTrapTimer = 0;

  pedestals.inner.pos = 0;
  pedestals.outer.pos = 0;
  pedestals.inner.active = false;
  pedestals.outer.active = false;
  Music.setIntense(false);
}

// ============================================================================
// Input — via shared Engine.
// ============================================================================

const input = Engine.initInput();
const interact = Engine.initInteract();

function unlockAudio() {
  SFX.start();
  Music.start();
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

// ============================================================================
// Room 2 — the dials. DialPedestal.updateAll owns proximity/ticking; this
// just makes sure the touch buttons never linger visible outside this room.
// ============================================================================

function updateDials() {
  const room = currentRoom();
  if (room.id !== "room2") { interact.setInteractUIVisible(false); return; }
  DialPedestal.updateAll([pedestals.inner, pedestals.outer], state.player, interact);
}

// ============================================================================
// The skull trap — dialing (skull, skull) and leaving it there for
// SKULL_TRAP_DWELL_SEC springs it, regardless of which room the player is
// currently standing in (the dials can't actually change anywhere but
// room2, but "leaves the selector there" is about the SELECTOR's own
// state persisting, not about the player still standing next to it).
// ============================================================================

function updateSkullTrap(dt) {
  const bothSkull = pedestals.inner.pos === SKULL_INDEX && pedestals.outer.pos === SKULL_INDEX;
  if (!bothSkull) { state.skullDwell = 0; return; }

  state.skullDwell += dt;
  if (state.skullDwell >= SKULL_TRAP_DWELL_SEC) {
    state.phase = "skullTrap";
    state.skullTrapTimer = 0;
    Engine.playUhOh();
    Music.setIntense(true);
  }
}

// ============================================================================
// Update
// ============================================================================

function update(dt) {
  if (state.phase === "won") return;

  if (state.phase === "skullTrap") {
    state.skullTrapTimer += dt;
    if (state.skullTrapTimer >= SKULL_TRAP_DURATION) resetAfterDeath();
    return;
  }

  const floors = floorList();
  const useVec = input.getMoveVec();
  const desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  const desiredY = state.player.y + useVec.y * MAX_SPEED * dt;
  const resolved = Engine.resolveFloor(desiredX, desiredY, floors, PLAYER_R);
  state.player.x = resolved.x; state.player.y = resolved.y;

  updateDials();
  updateSkullTrap(dt);
  if (state.phase !== "playing") return; // the skull trap just fired this frame

  if (isSolved()) {
    if (!state.solvedAnnounced) { SFX.reveal(); state.solvedAnnounced = true; }
  } else {
    state.solvedAnnounced = false;
  }

  const exit = checkExits();
  if (exit) return;

  const room = currentRoom();
  if (room.isEscapeRoom && isSolved()) {
    const orb = room.escapeOrb;
    const d = Math.hypot(state.player.x - orb.x, state.player.y - orb.y);
    if (d < orb.r) { triggerWin(); return; }
  }
}

// ============================================================================
// Render
// ============================================================================

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

function drawFloors() {
  Engine.drawFloors(ctx, currentFloors(), { hiddenKeys: currentRoom().hiddenKeys || [], litColor: MAZE.floorLitMain });
}
function drawTorches() {
  Engine.drawTorches(ctx, currentRoom().torches || [], { color: MAZE.torchColor });
}
function drawPedestals() {
  if (currentRoom().id !== "room2") return;
  DialPedestal.draw(ctx, pedestals.inner);
  DialPedestal.draw(ctx, pedestals.outer);
}

const FEEDBACK_SIZE = 68; // small -- a quiet focal point, not a room-filling centerpiece

// Explicit per-distance transparency, keyed by ringDistance (0..4) rather
// than a smooth lerp -- a geometric decay anchored on the two values that
// actually matter: 1 off reads at 50%, the farthest possible (4 off) fades
// to almost nothing (1.5%), with an exact match capped at fully solid.
// Alpha is deliberately the PRIMARY signal here -- the misty haze behind
// the icon (opts.haze below) also ramps with proximity, but stays capped
// well under the icon's own alpha at every distance, so it can never
// overpower the icon's own silhouette the way a brighter/bigger glow
// would; alpha (and, secondarily, the tint shade) are what the player is
// actually reading.
const ALPHA_BY_DIST = [1.0, 0.35, 0.12, 0.035, 0.015];

// The puzzle itself: whichever dial this room is tied to, its OWN current
// symbol is shown -- never the target -- at full crispness always (never
// blurred or shrunk to suggest distance). The icon's own color (via
// `opts.tint`) ramps from near-black -- almost swallowed by the dark room
// -- up to plain white as it nears the hidden target, and its alpha
// follows the steep `ALPHA_BY_DIST` curve above. Symbol identity and this
// progression are the only two pieces of information this level ever
// gives the player; there is no number, no direction, no text anywhere.
function drawFeedback() {
  const room = currentRoom();
  const isLeft = room.id === "leftRoom", isRight = room.id === "rightRoom";
  if (!isLeft && !isRight) return;

  const pedestal = isLeft ? pedestals.inner : pedestals.outer;
  const target = isLeft ? MAZE.innerTarget : MAZE.outerTarget;
  const dist = ringDistance(pedestal.pos, target, RING_N);
  const proximity = 1 - dist / (RING_N / 2); // 0 (farthest/opposite) .. 1 (exact match)

  const alpha = ALPHA_BY_DIST[dist];
  const shade = Math.round(18 + 237 * proximity); // ~18 (near-black) .. 255 (white)
  const tint = `rgb(${shade},${shade},${shade})`;
  const haze = 0.08 + 0.45 * proximity; // faint even at exact match, relative to the icon's own alpha=1 there

  DialPedestal.drawGhostSymbol(ctx, 450, 325, pedestal.pos, {
    alpha,
    size: FEEDBACK_SIZE,
    haze,
    tint,
  });
}

function drawEscapeOrb() {
  const room = currentRoom();
  if (!room.isEscapeRoom || !isSolved()) return;
  Engine.drawOrb(ctx, room.escapeOrb, room.escapeOrb.r, { color: MAZE.orbHaloColor, glow: true });
}

function drawPlayer() {
  ctx.save();
  ctx.translate(state.player.x, state.player.y);
  Engine.drawPlayerFigure(ctx, state.player, PLAYER_R, { color: "#eee", ringColor: "rgba(220,220,230,0.9)" });
  ctx.restore();
}

// The ominous red pulsing overlay from level 12's own collapsing-wall
// trap (drawCollapseOverlay), reused for the skull+skull punishment --
// same pulse-speeds-up-and-deepens formula, just over a much shorter
// window: there's no "try to escape in time" beat here, only "you already
// sprang it."
function drawSkullTrapOverlay() {
  if (state.phase !== "skullTrap") return;
  const p = Math.min(1, state.skullTrapTimer / SKULL_TRAP_DURATION);
  const pulseHz = 1.3 + p * 3.4;
  const pulse = 0.5 + 0.5 * Math.sin(state.skullTrapTimer * pulseHz * Math.PI * 2);
  ctx.save();
  ctx.globalAlpha = Math.min(0.92, 0.1 + p * 0.22 + pulse * (0.08 + p * 0.28));
  const grad = ctx.createRadialGradient(
    canvas.width / 2, canvas.height / 2, Math.min(canvas.width, canvas.height) * 0.3,
    canvas.width / 2, canvas.height / 2, Math.max(canvas.width, canvas.height) * 0.6
  );
  grad.addColorStop(0, "rgba(200,30,20,0)");
  grad.addColorStop(1, "rgba(200,30,20,0.9)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
}

function drawScene() {
  drawFloors();
  drawTorches();
  drawEscapeOrb();
  drawPedestals();
  drawFeedback();
  drawPlayer();
}

function render() {
  const room = currentRoom();
  if (room.noFog) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawScene();
    drawSkullTrapOverlay();
    return;
  }
  Engine.renderWithFog(ctx, canvas.width, canvas.height, state.player, FOG_RADIUS, drawScene, {
    torches: room.torches, torchColor: MAZE.torchColor,
  });
  drawSkullTrapOverlay();
}

Engine.startLoop(update, render);
