"use strict";

// ============================================================================
// Constants
// ============================================================================

const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;
const FOG_RADIUS = 130;
const PRISM_RADIUS = 16;

const MAX_HOPS = 40; // longer chain than level30's -- needs real headroom
const FLOOR_TRAP_TRIGGER_DIST = 26;
const FALL_DURATION = 1.1;
const EATEN_DURATION = 1.6;
const MELT_DURATION = 1.3; // the death-prism sequence
const ELECTRIFY_DURATION = 0.45; // same brief stun level2's own wall uses

// The permanent wall between mid5 and room6 -- see maze-data.js's own
// MAZE.wallBlocks. Unlike level2's secret wall, there is no disarm
// condition at all; it blocks every single contact, forever. Reusing
// level2's exact "push the player back out + brief electrify stun"
// technique, just with the always-true guard instead of a state flag.

// ============================================================================
// Room graph plumbing — identical to every other level in this project.
// ============================================================================

function currentRoom() { return MAZE.rooms[state.roomId]; }
function currentFloors() { return currentRoom().floors; }
function floorList() { return Object.values(currentFloors()); }

function checkExits() {
  const room = currentRoom();
  for (const exit of room.exits) {
    const hit = exit.side === "N" ? state.player.y <= exit.trigger
      : exit.side === "S" ? state.player.y >= exit.trigger
      : exit.side === "E" ? state.player.x >= exit.trigger
      : state.player.x <= exit.trigger; // W
    if (hit) {
      state.roomId = exit.toRoom;
      state.player.x = exit.toSpawn.x;
      state.player.y = exit.toSpawn.y;
      return exit;
    }
  }
  return null;
}

// ============================================================================
// The beam relay — same lookup-table rotation level30 uses, reused
// verbatim: a prism's exit side is a function of its own state AND its
// entry direction, applied identically to whatever's currently passing
// through it. No crystal type here at all -- this level only ever has one
// live beam, and it either threads all six prisms or it doesn't.
// ============================================================================

// DIR_ORDER/DIR_INDEX are declared once in maze-data.js (which loads
// first, and needs them for its own stepsFor() helper) and reused here.
function rotateCW(dir, steps) { return DIR_ORDER[(DIR_INDEX[dir] + steps) % 4]; }
function prismExitSide(id, entryDir) { return rotateCW(entryDir, state.prisms[id]); }

function simulateBeam() {
  const hops = [];
  const START_ROOM = "room1";
  let roomId = START_ROOM;
  let dir = MAZE.rooms.room1.beamObject.dir;

  for (let i = 0; i < MAX_HOPS; i++) {
    const room = MAZE.rooms[roomId];
    const obj = roomId === START_ROOM ? null : room.beamObject;
    const entryDirForHop = roomId === START_ROOM ? null : dir;
    let exitSide = dir;
    let hitObject = null;

    if (obj) {
      if (obj.type === "prism") {
        exitSide = prismExitSide(obj.id, dir);
        hitObject = "prism";
      } else if (obj.type === "receiver") {
        hops.push({ roomId, entryDir: entryDirForHop, exitSide: null, hitObject: "receiver" });
        return { hops, reachedReceiverLive: true };
      }
    }

    const exit = room.exits.find((e) => e.side === exitSide);
    if (!exit) {
      hops.push({ roomId, entryDir: entryDirForHop, exitSide, hitObject, terminatedAtWall: true });
      return { hops, reachedReceiverLive: false };
    }
    hops.push({ roomId, entryDir: entryDirForHop, exitSide, hitObject });
    roomId = exit.toRoom;
    dir = exitSide;
  }
  return { hops, reachedReceiverLive: false };
}

function isSolved() {
  return state.beam.reachedReceiverLive;
}

// Every room whose beamObject is a prism, discovered from the maze itself
// rather than hand-listed -- six solution prisms (A-F) plus five decoys
// (D1-D5), two of which (see maze-data.js's makeDecoyPrism) are flagged
// isDeathTrap.
const ALL_PRISM_ROOMS = Object.values(MAZE.rooms).filter((r) => r.beamObject && r.beamObject.type === "prism");
const DEATH_TRAP_ROOM_IDS = ALL_PRISM_ROOMS.filter((r) => r.beamObject.isDeathTrap).map((r) => r.id);

// Circle-vs-rect push-out for the permanent mid5/room6 wall -- same
// technique level2's own secret wall uses, just with no disarm condition.
function pushOutOfBlock(px, py, r, rect) {
  const closestX = Math.max(rect.x, Math.min(px, rect.x + rect.w));
  const closestY = Math.max(rect.y, Math.min(py, rect.y + rect.h));
  let dx = px - closestX, dy = py - closestY;
  const distSq = dx * dx + dy * dy;
  if (distSq >= r * r) return { hit: false, x: px, y: py };
  let dist = Math.sqrt(distSq);
  if (dist === 0) { dx = 0; dy = -1; dist = 1; }
  const overlap = r - dist;
  return { hit: true, x: px + (dx / dist) * overlap, y: py + (dy / dist) * overlap };
}

// Whichever half of the wall applies to the room the player's CURRENTLY
// standing in -- null everywhere else, so this is a no-op the instant
// you're not in mid5 or room6 at all.
function currentWallBlock() {
  return MAZE.wallBlocks[state.roomId] || null;
}

// ============================================================================
// State
// ============================================================================

const state = {
  phase: "playing", // playing -> falling|eaten|melting -> playing (reset) | won
  player: { x: MAZE.start.x, y: MAZE.start.y },
  roomId: MAZE.startRoomId,
  prisms: Object.fromEntries(ALL_PRISM_ROOMS.map((r) => [r.beamObject.id, 0])),
  prismTouching: Object.fromEntries(ALL_PRISM_ROOMS.map((r) => [r.beamObject.id, false])),
  // Sticky per death-trap ROOM (not prism id) -- once the live beam has
  // actually hit it once, it stays primed for the rest of this attempt,
  // even if the beam later moves off it. Cleared only by a full reset.
  armedDeathPrisms: Object.fromEntries(DEATH_TRAP_ROOM_IDS.map((id) => [id, false])),
  vaultOpen: false,
  wasSolved: false,
  beam: { hops: [], reachedReceiverLive: false },
  fallTimer: 0, eatenTimer: 0, meltTimer: 0, electrifyTimer: 0,
  chasingTiger: null,
};
state.beam = simulateBeam();

let tigers = {};
function spawnHazards() {
  tigers = {};
  for (const [id, room] of Object.entries(MAZE.rooms)) {
    if (room.trapType === "tiger") tigers[id] = Tiger.spawn({ x: 450, y: 325 });
  }
}
spawnHazards();

// ============================================================================
// Input — via shared Engine.
// ============================================================================

const input = Engine.initInput();

function unlockAudio() {
  SFX.start();
  Music.start();
  Tiger.preload();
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

function openVault() {
  if (state.vaultOpen) return;
  state.vaultOpen = true;
  // S/N, not N/S -- the tail of the maze from room6 on was mirrored N<->S
  // (see maze-data.js's own comment on room6) so the detour into it could
  // stay a plain opposite pair instead of a bent corner; receiverRoom's
  // own exit here follows the same mirror.
  MAZE.connectRooms("receiverRoom", "S", "escapeRoom", "N");
  SFX.reveal();
}

function triggerFall(cue) {
  state.phase = "falling";
  state.fallTimer = 0;
  cue();
  Engine.playFallScream();
}

function triggerElectrify() {
  state.electrifyTimer = ELECTRIFY_DURATION;
  Engine.playElectrifyClip();
}

// A "soft" reset -- position only. Ordinary wrong-turn traps (floor/
// portal/tiger) cost you the walk back, not the six-prism sequence you'd
// already worked out; unlike the death prisms below, nothing about a plain
// trapped dead end was ever telegraphed, so wiping real puzzle progress
// for finding one would just be punishing, not fair.
function resetPositionOnly() {
  state.player.x = MAZE.start.x; state.player.y = MAZE.start.y;
  state.roomId = MAZE.startRoomId;
  state.phase = "playing";
  state.fallTimer = 0; state.eatenTimer = 0; state.electrifyTimer = 0;
  state.chasingTiger = null;
  Music.setIntense(false); // no-op unless a death (eaten/melt) actually swapped the score
}

// The "hard" reset -- a primed decoy prism was a real, visible warning
// (it was already glowing red) that got ignored, so this genuinely starts
// the six-prism sequence over, same as this project's other "you knew
// better" consequences.
function resetFull() {
  resetPositionOnly();
  ALL_PRISM_ROOMS.forEach((r) => { state.prisms[r.beamObject.id] = 0; });
  DEATH_TRAP_ROOM_IDS.forEach((id) => { state.armedDeathPrisms[id] = false; });
  state.beam = simulateBeam();
}

function triggerMelt() {
  state.phase = "melting";
  state.meltTimer = 0;
  SFX.meltZap();
  Music.setIntense(true);
}

// ============================================================================
// Prism bumps — same solid-body-plus-edge-trigger shape level30 uses. A
// primed death-trap prism melts the player instead of rotating.
// ============================================================================

function resolvePrismBump(x, y) {
  const room = currentRoom();
  if (!room.beamObject || room.beamObject.type !== "prism") return { x, y };
  const id = room.beamObject.id;
  const cx = 450, cy = 325;
  const dx = x - cx, dy = y - cy;
  const dist = Math.hypot(dx, dy);
  const minDist = PRISM_RADIUS + PLAYER_R;
  let outX = x, outY = y;
  const touching = dist < minDist;
  if (touching) {
    if (dist < 0.01) { outX = cx; outY = cy - minDist; }
    else { const push = minDist / dist; outX = cx + dx * push; outY = cy + dy * push; }
  }
  if (touching && !state.prismTouching[id]) {
    if (state.armedDeathPrisms[room.id]) {
      triggerMelt();
    } else {
      state.prisms[id] = (state.prisms[id] + 1) % 4;
    }
  }
  state.prismTouching[id] = touching;
  return { x: outX, y: outY };
}

// ============================================================================
// Update
// ============================================================================

function update(dt) {
  if (state.phase === "won") return;
  if (state.phase === "falling") { state.fallTimer += dt; if (state.fallTimer >= FALL_DURATION) resetPositionOnly(); return; }
  if (state.phase === "eaten") { state.eatenTimer += dt; if (state.eatenTimer >= EATEN_DURATION) resetPositionOnly(); return; }
  if (state.phase === "melting") { state.meltTimer += dt; if (state.meltTimer >= MELT_DURATION) resetFull(); return; }

  if (state.electrifyTimer > 0) {
    state.electrifyTimer = Math.max(0, state.electrifyTimer - dt);
    return; // brief stun — no movement/other checks while the shock plays out
  }

  const floors = floorList();
  const useVec = input.getMoveVec();
  const playerMoved = useVec.x !== 0 || useVec.y !== 0;
  let desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  let desiredY = state.player.y + useVec.y * MAX_SPEED * dt;

  // The permanent mid5<->room6 wall -- unlike level2's, always solid.
  const wallBlock = currentWallBlock();
  if (wallBlock) {
    const blocked = pushOutOfBlock(desiredX, desiredY, PLAYER_R, wallBlock);
    if (blocked.hit) {
      desiredX = blocked.x; desiredY = blocked.y;
      triggerElectrify();
    }
  }

  const resolved = Engine.resolveFloor(desiredX, desiredY, floors, PLAYER_R);
  state.player.x = resolved.x; state.player.y = resolved.y;

  const pushed = resolvePrismBump(state.player.x, state.player.y);
  state.player.x = pushed.x; state.player.y = pushed.y;
  if (state.phase !== "playing") return; // resolvePrismBump may have just triggered a melt

  state.beam = simulateBeam();
  DEATH_TRAP_ROOM_IDS.forEach((id) => {
    if (state.beam.hops.some((h) => h.roomId === id && h.hitObject === "prism")) {
      state.armedDeathPrisms[id] = true;
    }
  });

  const solved = isSolved();
  if (solved && !state.wasSolved) SFX.chainComplete();
  state.wasSolved = solved;
  if (solved) openVault();

  const room = currentRoom();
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

const BEAM_COLOR = "150,220,255";
const MERGE_COLOR = "255,255,255";
const DEATH_COLOR = "255,70,70";
const EMITTER_COLOR = "255,226,122";

function drawGlowDot(cx, cy, r, lit, rgb) {
  const color = rgb || EMITTER_COLOR;
  ctx.save();
  ctx.fillStyle = lit ? `rgb(${color})` : "#4a4a4a";
  if (lit) { ctx.shadowColor = `rgba(${color},0.85)`; ctx.shadowBlur = 16; }
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawEmitter() {
  const room = currentRoom();
  if (!room.beamObject || room.beamObject.type !== "emitter") return;
  drawGlowDot(450, 325, 12, true);
}

function drawDiamond(cx, cy, r, lit, fillLit, fillDim, strokeLit, strokeDim) {
  ctx.save();
  ctx.translate(cx, cy);
  if (lit) { ctx.shadowColor = strokeLit; ctx.shadowBlur = 20; }
  ctx.fillStyle = lit ? fillLit : fillDim;
  ctx.strokeStyle = lit ? strokeLit : strokeDim;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, -r); ctx.lineTo(r, 0); ctx.lineTo(0, r); ctx.lineTo(-r, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function currentRoomInBeam() {
  return state.beam.hops.some((h) => h.roomId === state.roomId);
}

// A primed death-trap prism reads unmistakably differently from every
// other prism in the level -- pulsing red instead of the calm blue every
// normal prism (solution or harmless decoy) uses, whether or not the live
// beam is currently sitting on it.
function drawPrism() {
  const room = currentRoom();
  if (!room.beamObject || room.beamObject.type !== "prism") return;
  if (state.armedDeathPrisms[room.id]) {
    const pulse = 0.65 + 0.35 * Math.sin(performance.now() / 180);
    drawDiamond(450, 325, PRISM_RADIUS, true, `rgba(${DEATH_COLOR},${pulse})`, `rgba(${DEATH_COLOR},${pulse})`, `rgba(${DEATH_COLOR},0.95)`, `rgba(${DEATH_COLOR},0.95)`);
    return;
  }
  drawDiamond(450, 325, PRISM_RADIUS, currentRoomInBeam(), "#bfe9ff", "#3a3f52", "rgba(150,220,255,0.9)", "#5a6079");
}

function drawReceiver() {
  const room = currentRoom();
  if (!room.beamObject || room.beamObject.type !== "receiver") return;
  const solved = state.vaultOpen;
  const live = state.beam.reachedReceiverLive;
  drawDiamond(450, 325, PRISM_RADIUS + 4, solved || live, solved || live ? "#ffffff" : "#bfe9ff", "#3a3f52", solved || live ? "rgba(255,255,255,0.95)" : "rgba(150,220,255,0.9)", "#5a6079");
}

function drawBeamSegment(from, to, rgb) {
  const color = rgb || BEAM_COLOR;
  ctx.save();
  ctx.strokeStyle = `rgba(${color},0.95)`;
  ctx.shadowColor = `rgba(${color},0.8)`;
  ctx.shadowBlur = 10;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
  ctx.restore();
}
function drawMergedBeamSegment(from, to) {
  ctx.save();
  ctx.strokeStyle = `rgba(${MERGE_COLOR},0.98)`;
  ctx.shadowColor = `rgba(${MERGE_COLOR},0.95)`;
  ctx.shadowBlur = 22;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
  ctx.restore();
}

// Once the last prism in the chain is finally aimed correctly and the
// whole six-link relay reaches the receiver live, the ENTIRE chain --
// every room state.beam.hops passes through, not just the receiver's own
// room -- switches from blue to this wide white glow, same "just as in
// level30" treatment.
function drawLocalBeam() {
  const merged = isSolved();
  const hop = state.beam.hops.find((h) => h.roomId === state.roomId);
  if (!hop) return;
  const hub = currentRoom().hub;
  const center = { x: 450, y: 325 };
  const draw = merged ? drawMergedBeamSegment : (from, to) => drawBeamSegment(from, to, BEAM_COLOR);

  if (hop.entryDir != null) {
    const entryWallSide = OPPOSITE[hop.entryDir];
    draw(MAZE.corridorFarPoint(entryWallSide, hub), center);
  }
  if (hop.exitSide) {
    const endPoint = hop.terminatedAtWall ? MAZE.hubEdgePoint(hop.exitSide, hub) : MAZE.corridorFarPoint(hop.exitSide, hub);
    draw(center, endPoint);
  }
}

function drawEscapeOrb() {
  const room = currentRoom();
  if (!room.isEscapeRoom) return;
  Engine.drawOrb(ctx, room.escapeOrb, room.escapeOrb.r, { color: MAZE.orbHaloColor, glow: true });
}

function drawPlayer() {
  if (state.phase === "eaten" || state.phase === "falling") return;
  let sy = 1, jx = 0, jy = 0, fillColor = "#eee", ringColor = "rgba(220,220,230,0.9)";
  if (state.phase === "melting") {
    const p = Math.min(1, state.meltTimer / MELT_DURATION);
    sy = Math.max(0.05, 1 - p * 0.9);
    jx = (Math.random() - 0.5) * 4 * (1 - p);
    jy = (Math.random() - 0.5) * 4 * (1 - p);
    fillColor = `rgb(${Math.round(238 - p * 20)},${Math.round(238 - p * 168)},${Math.round(238 - p * 168)})`;
    ringColor = `rgba(255,${Math.round(80 - p * 60)},${Math.round(80 - p * 60)},0.9)`;
  }
  if (state.electrifyTimer > 0) {
    jx = (Math.random() - 0.5) * 6;
    jy = (Math.random() - 0.5) * 6;
    fillColor = Math.random() > 0.5 ? "#fff7c2" : "#eee";
    ringColor = "rgba(255,240,140,0.95)";
  }
  ctx.save();
  ctx.translate(state.player.x + jx, state.player.y + jy);
  ctx.scale(1, sy);
  Engine.drawPlayerFigure(ctx, state.player, PLAYER_R, { color: fillColor, ringColor });
  ctx.restore();
}

// The wall itself -- plain and clearly solid-looking (unlike level2's own
// secret wall, there's nothing hidden about this one: it's exactly as
// dangerous as it looks). Drawn whenever the current room has a
// wallBlocks entry, straddling that room's own hub doorway.
function drawWall() {
  const w = currentWallBlock();
  if (!w) return;
  ctx.fillStyle = "#3a3d4d";
  ctx.strokeStyle = "#50556b";
  ctx.lineWidth = 2;
  ctx.fillRect(w.x, w.y, w.w, w.h);
  ctx.strokeRect(w.x, w.y, w.w, w.h);
}

function drawElectrify() {
  if (state.electrifyTimer <= 0) return;
  ctx.save();
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = Math.random() > 0.5 ? "rgba(255,250,180,0.9)" : "rgba(190,225,255,0.85)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    let x = state.player.x, y = state.player.y;
    ctx.moveTo(x, y);
    for (let s = 0; s < 4; s++) {
      x += (Math.random() - 0.5) * 22;
      y += (Math.random() - 0.5) * 22;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

// The burst itself -- an expanding, fading red ring from the primed
// prism's own center (always 450,325, the room's hub) out toward wherever
// the player currently is, drawn only in the room it actually happened in.
function drawMeltBurst() {
  if (state.phase !== "melting") return;
  const p = Math.min(1, state.meltTimer / MELT_DURATION);
  const cx = 450, cy = 325;
  ctx.save();
  ctx.globalAlpha = Math.max(0, 1 - p);
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, 60 + p * 260);
  grad.addColorStop(0, `rgba(${DEATH_COLOR},0.55)`);
  grad.addColorStop(1, `rgba(${DEATH_COLOR},0)`);
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.arc(cx, cy, 60 + p * 260, 0, Math.PI * 2); ctx.fill();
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

function drawScene() {
  drawFloors();
  drawTorches();
  drawEscapeOrb();
  drawEmitter();
  drawPrism();
  drawReceiver();
  drawWall();
  drawLocalBeam();
  drawTiger();
  drawPlayer();
  drawEatenSequence();
  drawFallingSequence();
  drawMeltBurst();
  drawElectrify();
}

function render() {
  const room = currentRoom();
  if (room.noFog) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawScene();
    return;
  }
  Engine.renderWithFog(ctx, canvas.width, canvas.height, state.player, FOG_RADIUS, drawScene, {
    torches: room.torches, torchColor: MAZE.torchColor,
  });
}

Engine.startLoop(update, render);
