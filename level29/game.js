"use strict";

// ============================================================================
// Constants
// ============================================================================

const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;
const FOG_RADIUS = 130;
const PRISM_RADIUS = 16; // small enough that the 130px-wide hub leaves real clearance to walk around it

const MAX_HOPS = 20; // safety cap against a beam bouncing between two rooms forever
// OPPOSITE is declared once in maze-data.js (which loads first) and reused here.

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

// ============================================================================
// The beam relay — a lookup-table redirect, not literal optics, now hopping
// across ROOMS rather than staying inside one. Every beam-relevant object
// (`room.beamObject`) sits at its own room's hub center (450,325); the
// relay walks the exact same room graph the player does, via each room's
// own `exits` array, redirecting at each prism exactly like the original
// single-room version's local raycast did — just one room-hop at a time.
// ============================================================================

const DIR_ORDER = ["N", "E", "S", "W"]; // clockwise compass order
const DIR_INDEX = { N: 0, E: 1, S: 2, W: 3 };

function rotateCW(dir, steps) {
  return DIR_ORDER[(DIR_INDEX[dir] + steps) % 4];
}

// Recomputed fresh from scratch every single frame, regardless of which
// room the player is currently standing in — never incremental, never
// cached across a bump. Starts at room1's own fixed emitter and hops
// room-to-room until it dead-ends at a wall, gets absorbed by a crystal
// (which latches permanently the first time this happens — see the
// `state.crystals` write below, the one deliberately STICKY exception to
// "live every frame"), or reaches the final receiver.
function simulateBeam() {
  const hops = [];
  const START_ROOM = "room1";
  let roomId = START_ROOM;
  let dir = MAZE.rooms.room1.beamObject.dir; // the emitter's fixed direction, read once

  for (let i = 0; i < MAX_HOPS; i++) {
    const room = MAZE.rooms[roomId];
    // room1's own emitter only ever sets the INITIAL direction above --
    // it is never treated as a live redirector if a beam somehow bounces
    // back into room1 later (a reversed prism sends it right back south,
    // into a room with no south exit of its own: a dead end, not a
    // portal back to full re-emission).
    const obj = roomId === START_ROOM ? null : room.beamObject;
    const entryDirForHop = roomId === START_ROOM ? null : dir;
    let exitSide = dir;
    let hitObject = null;

    if (obj) {
      if (obj.type === "prism") {
        exitSide = rotateCW(dir, state.prisms[obj.id]);
        hitObject = "prism";
      } else if (obj.type === "crystal") {
        hitObject = "crystal";
        hops.push({ roomId, entryDir: entryDirForHop, exitSide: null, hitObject, objId: obj.id });
        if (!state.crystals[obj.id]) {
          state.crystals[obj.id] = true; // sticky -- never un-set
          state.crystalPaths[obj.id] = hops.slice(); // the exact path that lit it, frozen forever -- lets its light stay visible in every room along that path, not just its own
        }
        return { hops, reachedReceiverLive: false };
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
  return { hops, reachedReceiverLive: false }; // safety cap hit -- treat as unsolved
}

function isSolved() {
  return state.beam.reachedReceiverLive && state.crystals.right && state.crystals.left;
}

// ============================================================================
// State
// ============================================================================

const state = {
  phase: "playing", // playing -> won
  player: { x: MAZE.start.x, y: MAZE.start.y },
  roomId: MAZE.startRoomId,
  prisms: { A: 0, R: 0, L: 0 }, // each 0..3 -- the only thing a bump ever changes
  prismTouching: { A: false, R: false, L: false }, // edge-trigger tracking, one bump per contact
  crystals: { right: false, left: false }, // sticky -- once true, never false again
  crystalPaths: { right: null, left: null }, // sticky -- the full room-by-room path that first lit each crystal, frozen at that moment
  vaultOpen: false, // sticky -- room4's own N exit + escapeRoom connection, latched once
  beam: { hops: [], reachedReceiverLive: false },
};
state.beam = simulateBeam();

// ============================================================================
// Input — via shared Engine. This room deliberately does NOT use
// Engine.initInteract() (Q/E) -- bump-triggering is a different
// interaction style on purpose, for variety from the dial rooms.
// ============================================================================

const input = Engine.initInput();

function unlockAudio() {
  SFX.start();
  Music.start();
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

// The "even stronger light" moment -- reuses `connectRooms` (the exact same
// `connect()` maze-data.js already uses for every other corridor in this
// level) to wire room4's own N side to the escape room for real, the
// instant all three inputs are simultaneously true. Latches permanently
// (the early-return guard), so it can never be called twice and never
// un-does itself even though the "live" S-input could later go dark again
// if the player wandered back and disturbed prism A -- the vault, once
// blown open, stays open.
function openVault() {
  if (state.vaultOpen) return;
  state.vaultOpen = true;
  MAZE.connectRooms("room4", "N", "escapeRoom", "S");
  SFX.reveal();
}

// ============================================================================
// Prism bumps — same solid-body-plus-edge-trigger shape as
// shared/minotaur.js's own resolveSolid: `touching && !wasTouching` fires
// the state change exactly once per discrete contact. Whichever prism (if
// any) lives in the player's CURRENT room is the only one this can ever
// touch -- the other two are simply elsewhere.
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
    state.prisms[id] = (state.prisms[id] + 1) % 4;
  }
  state.prismTouching[id] = touching;
  return { x: outX, y: outY };
}

// ============================================================================
// Update
// ============================================================================

function update(dt) {
  if (state.phase === "won") return;

  const floors = floorList();
  const useVec = input.getMoveVec();
  const desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  const desiredY = state.player.y + useVec.y * MAX_SPEED * dt;
  const resolved = Engine.resolveFloor(desiredX, desiredY, floors, PLAYER_R);
  state.player.x = resolved.x; state.player.y = resolved.y;

  const pushed = resolvePrismBump(state.player.x, state.player.y);
  state.player.x = pushed.x; state.player.y = pushed.y;

  // Recomputed every frame, from scratch, off the CURRENT prism states --
  // this is what may newly latch a crystal (state.crystals) the instant
  // its chain is correct, and what drives the live S-input tone/render.
  state.beam = simulateBeam();
  SFX.setToneCue("S", state.beam.reachedReceiverLive ? 1 : 0, 0);
  SFX.setToneCue("R", state.crystals.right ? 1 : 0, 0.6);
  SFX.setToneCue("L", state.crystals.left ? 1 : 0, -0.6);

  if (isSolved()) openVault();

  const exit = checkExits();
  if (exit) return;

  const room = currentRoom();
  if (room.isEscapeRoom) {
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

// The two crystal chains are colored distinctly from each other and from
// the main chain (which stays the original blue) specifically so a player
// standing somewhere multiple beams overlap -- room2, the final room -- can
// still tell at a glance which light is which, rather than everything
// blurring into one indistinguishable blue tangle.
const BEAM_COLOR = { main: "150,220,255", right: "255,107,94", left: "99,232,138" };
const EMITTER_COLOR = "255,226,122"; // the generator's own dot stays its original warm yellow -- it isn't part of either crystal chain

// A small glowing dot -- shared by the emitter and the crystals, which are
// deliberately visually IDENTICAL in FORM (a crystal, once lit, becomes its
// own permanent light source, exactly like the generator that started it
// all) and just as deliberately distinct from the diamond-shaped prisms,
// which merely redirect light rather than producing it. Color still tells
// them apart: the emitter is always warm yellow; each crystal takes on its
// own chain's color once lit.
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
  drawGlowDot(450, 325, 12, true); // always lit -- the one fixed, unconditional light source
}

// A plain diamond, built from explicit points -- never a rotated shape,
// matching "no rotation of any rendered geometry" -- reused for prisms,
// crystals, and the final receiver alike, distinguished only by fill/glow.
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

function drawPrism() {
  const room = currentRoom();
  if (!room.beamObject || room.beamObject.type !== "prism") return;
  drawDiamond(450, 325, PRISM_RADIUS, currentRoomInBeam(), "#bfe9ff", "#3a3f52", "rgba(150,220,255,0.9)", "#5a6079");
}

function drawCrystal() {
  const room = currentRoom();
  if (!room.beamObject || room.beamObject.type !== "crystal") return;
  const id = room.beamObject.id;
  const lit = state.crystals[id]; // sticky, not the live hop lookup
  drawGlowDot(450, 325, 12, lit, BEAM_COLOR[id]);
  // The crystal's own outgoing light (visible here and in every other room
  // its lighting path passed through) is drawn by drawCrystalPaths(), not
  // here -- there's nothing special about the crystal's own room, it's just
  // one more room its stored path happens to include.
}

// The final prism: its own body reflects the live S-input (or full white
// once solved), plus a full-length glowing beam converging in from each of
// the E/W walls for the two STICKY crystal inputs -- each crystal's own
// light, permanently "trained" on this room once activated, visible even
// when the live main-chain beam isn't currently arriving from the south at
// all, since those two inputs don't need to be "live" anymore once
// latched. All three beams visibly converging on this one prism at once is
// what it actually looks like to have the puzzle solved.
function drawReceiver() {
  const room = currentRoom();
  if (!room.beamObject || room.beamObject.type !== "receiver") return;
  const solved = state.vaultOpen;
  const live = state.beam.reachedReceiverLive;
  drawDiamond(450, 325, PRISM_RADIUS + 4, solved || live, solved ? "#ffffff" : "#bfe9ff", "#3a3f52", solved ? "rgba(255,255,255,0.95)" : "rgba(150,220,255,0.9)", "#5a6079");

  const center = { x: 450, y: 325 };
  [["E", "right"], ["W", "left"]].forEach(([side, id]) => {
    if (state.crystals[id]) drawBeamSegment(MAZE.corridorFarPoint(side, room.hub), center, BEAM_COLOR[id]);
  });
}

// One straight, glowing, axis-aligned line segment -- the single rendering
// primitive every beam-shaped visual in this level shares, so every light
// on screen is drawn the same way and differs only by which `rgb` triple
// (see BEAM_COLOR) it's given: the live main-chain trace, a crystal's own
// sticky light along its whole recorded path, and the final room's own
// converging crystal-input indicators.
function drawBeamSegment(from, to, rgb) {
  const color = rgb || BEAM_COLOR.main;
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

// Draws whichever piece of a given hops trace passes through the player's
// CURRENT room, in the given color. Shared by the live main-chain trace and
// each crystal's own frozen lighting path -- same lookup, same rendering,
// different source array. Straight axis-aligned segments only, terminating
// cleanly at the object or the wall, never drawn through either, and
// running all the way to `corridorFarPoint` (the corridor's own far end),
// not just to the hub's own near wall (`hubEdgePoint`) -- otherwise the
// light would visually vanish the instant it left the hub square, even
// though the corridor itself continues on.
function drawPathSegmentsForRoom(hops, rgb) {
  const hop = hops.find((h) => h.roomId === state.roomId);
  if (!hop) return;
  const hub = currentRoom().hub;
  const center = { x: 450, y: 325 };

  if (hop.entryDir != null) {
    const entryWallSide = OPPOSITE[hop.entryDir];
    drawBeamSegment(MAZE.corridorFarPoint(entryWallSide, hub), center, rgb);
  }
  if (hop.exitSide) {
    drawBeamSegment(center, MAZE.corridorFarPoint(hop.exitSide, hub), rgb);
  }
}

// The live main-chain trace -- looked up from the SAME `state.beam.hops`
// the audio and prism lighting already use, so it can't fall out of sync.
// Only ever shows in whichever rooms the beam is CURRENTLY routed through;
// unlike a crystal's own path (see drawCrystalPaths below), this one isn't
// sticky, since the live 3rd input is deliberately the one thing in this
// puzzle that stays honest to the player's current prism settings.
function drawLocalBeam() {
  drawPathSegmentsForRoom(state.beam.hops, BEAM_COLOR.main);
}

// Each crystal's own light, once lit, stays visible in EVERY room its
// original lighting path passed through -- not just its own dead-end room
// -- for as long as the level runs, using the exact path frozen in
// `state.crystalPaths` the instant it first latched (see simulateBeam).
// This is what makes a crystal's light actually travel; without it, the
// glow was stranded inside the crystal's own single room the moment the
// player re-aimed prism A elsewhere to work on the other chain.
function drawCrystalPaths() {
  if (state.crystalPaths.right) drawPathSegmentsForRoom(state.crystalPaths.right, BEAM_COLOR.right);
  if (state.crystalPaths.left) drawPathSegmentsForRoom(state.crystalPaths.left, BEAM_COLOR.left);
}

function drawEscapeOrb() {
  const room = currentRoom();
  if (!room.isEscapeRoom) return;
  Engine.drawOrb(ctx, room.escapeOrb, room.escapeOrb.r, { color: MAZE.orbHaloColor, glow: true });
}

function drawPlayer() {
  ctx.save();
  ctx.translate(state.player.x, state.player.y);
  Engine.drawPlayerFigure(ctx, state.player, PLAYER_R, { color: "#eee", ringColor: "rgba(220,220,230,0.9)" });
  ctx.restore();
}

function drawScene() {
  drawFloors();
  drawTorches();
  drawEscapeOrb();
  drawEmitter();
  drawPrism();
  drawCrystal();
  drawReceiver();
  drawCrystalPaths();
  drawLocalBeam();
  drawPlayer();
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
