// Level 32 — "The Long Relay". Built directly on level30's own room shapes
// and beam-relay mechanics (same makeHub/branchRect/connect() plumbing,
// same lookup-table prism rotation, same single-corridor entrance) but a
// different shape of puzzle: not "light two side branches AND the main
// chain simultaneously," just ONE long chain -- six prisms, each correctly
// aimed, relaying a single beam room to room until it reaches the receiver.
// No crystals, no simultaneous-convergence requirement, no secondary
// emitters -- just a sequence to discover and hold.
//
// --- The room graph -------------------------------------------------------
//
//   room1 (Entrance, single corridor north) -- the light generator, fixed
//     firing north. Exactly like level30's own room1.
//
//   room2 / room3 / room4 / room5 / room6 / room7 -- the six solution
//     prisms (A-F), each a real 4-path junction. Every one of them sits
//     between two OTHER prism rooms via a genuine plain single-corridor
//     buffer room (mid2..mid6, S<->N or E<->W only, no beamObject) -- no
//     two solution prisms are ever directly adjacent, so the correct route
//     never reads as "just keep walking forward." Each solution room's two
//     non-chain sides are wrong turns: some hold their own DECOY prism
//     (their own small dead-end-filled room, holding no significance to
//     the real chain at all -- see makeDecoyPrism below, which never
//     reconnects to anything the real chain uses), the rest are plain
//     dead ends, some hiding a real trap (floor/portal/tiger, same trio
//     every room-chain level in this project already rolls). Because every
//     decoy branch is its own freshly-built sub-tree that never reconnects
//     to an existing room, NO decoy prism's own rotation can ever redirect
//     the beam into a solution room -- there is no edge for it to do that
//     through, by construction, not by careful tuning.
//
//   Two of the five decoy prisms (DECOY_DEATH_ROOMS, named in game.js) are
//     wired into this project's newest hazard: once the LIVE beam actually
//     hits one (an honest consequence of aiming an upstream prism the
//     wrong way, not something hidden), it stays permanently primed for
//     the rest of this attempt -- see game.js's `state.armedDeathPrisms`.
//     Bumping a primed one melts the player instead of just rotating it.
//
//   receiverRoom -- reached only via prism F's own correct exit, always
//     walkable (matching level30's own room4: a destination, not a
//     junction, no dead-end filling). Holds the actual beamObject
//     `{type:"receiver"}` the six-prism trace has to reach LIVE, every
//     frame, for `isSolved()` to hold -- there is no sticky/latching
//     shortcut anywhere in this level; wander one prism off afterward and
//     the vault-open flag stays open (matching level30's own "the vault,
//     once blown open, stays open"), but the beam itself genuinely has to
//     thread all six at once to open it in the first place.
//
//   escapeRoom -- exists at boot, only connected in once solved, exactly
//     like level30's own.
"use strict";

const CANVAS_W = 900, CANVAS_H = 650;
const CORR_W = 70;
const OVERLAP = 35;
const EDGE_MARGIN = 30;

const MAIN_HUB_SIZE = 130;
const FLOOR_LIT_MAIN = "#2c3049";
const FLOOR_LIT_WRONG = "#24273a";

const SIDES = ["N", "E", "S", "W"];
const OPPOSITE = { N: "S", S: "N", E: "W", W: "E" };
const DIR_ORDER = ["N", "E", "S", "W"];
const DIR_INDEX = { N: 0, E: 1, S: 2, W: 3 };

// The one number every solution prism's own `correctState` is derived
// from, rather than hand-computed -- pick whichever exit direction the
// chain should actually take next, and this works out the rotation state
// that turns the room's own known entry direction into that exit. Keeps
// the geometry (which way the chain visually goes) and the puzzle answer
// (what state a prism needs) impossible to accidentally desync.
function stepsFor(entryDir, exitDir) {
  return (DIR_INDEX[exitDir] - DIR_INDEX[entryDir] + 4) % 4;
}

function makeHub(size) {
  const half = size / 2;
  return { x: 450 - half, y: 325 - half, w: size, h: size };
}
function makeBigHub(w, h) {
  return { x: 450 - w / 2, y: 325 - h / 2, w, h };
}

function branchRect(side, length, hub) {
  const half = CORR_W / 2;
  if (side === "N") return { x: 450 - half, y: hub.y - length, w: CORR_W, h: length + OVERLAP };
  if (side === "S") return { x: 450 - half, y: hub.y + hub.h - OVERLAP, w: CORR_W, h: length + OVERLAP };
  if (side === "E") return { x: hub.x + hub.w - OVERLAP, y: 325 - half, w: length + OVERLAP, h: CORR_W };
  return { x: hub.x - length, y: 325 - half, w: length + OVERLAP, h: CORR_W }; // W
}
function branchLength(side, hub) {
  if (side === "N") return hub.y - EDGE_MARGIN;
  if (side === "S") return (CANVAS_H - EDGE_MARGIN) - (hub.y + hub.h);
  if (side === "E") return (CANVAS_W - EDGE_MARGIN) - (hub.x + hub.w);
  return hub.x - EDGE_MARGIN; // W
}
function triggerFor(side, hub, length) {
  if (side === "N") return hub.y - length + 40;
  if (side === "S") return hub.y + hub.h + length - 40;
  if (side === "E") return hub.x + hub.w + length - 40;
  return hub.x - length + 40; // W
}
function spawnFor(side, hub, length) {
  if (side === "N") return { x: 450, y: hub.y - length + 65 };
  if (side === "S") return { x: 450, y: hub.y + hub.h + length - 65 };
  if (side === "E") return { x: hub.x + hub.w + length - 65, y: 325 };
  return { x: hub.x - length + 65, y: 325 }; // W
}
function hubEdgePoint(side, hub) {
  if (side === "N") return { x: 450, y: hub.y };
  if (side === "S") return { x: 450, y: hub.y + hub.h };
  if (side === "E") return { x: hub.x + hub.w, y: 325 };
  return { x: hub.x, y: 325 }; // W
}
function corridorFarPoint(side, hub) {
  const length = branchLength(side, hub);
  if (side === "N") return { x: 450, y: hub.y - length };
  if (side === "S") return { x: 450, y: hub.y + hub.h + length };
  if (side === "E") return { x: hub.x + hub.w + length, y: 325 };
  return { x: hub.x - length, y: 325 }; // W
}

function diagonalTorches(hub) {
  const inset = 6;
  return [
    { x: hub.x + inset, y: hub.y + inset },
    { x: hub.x + hub.w - inset, y: hub.y + hub.h - inset },
  ];
}

// Trap rolled for a plain dead end -- same trio (tiger/floor/portal) every
// room-chain level in this project already uses. `chance` lets a caller
// leave some dead ends genuinely empty, so a trap is never guaranteed the
// instant you see an unfamiliar room.
function rollTrap(chance) {
  if (Math.random() > chance) return null;
  const roll = Math.random();
  if (roll < 1 / 3) return "tiger";
  if (roll < 2 / 3) return "floor";
  return "portal";
}

function buildMaze() {
  const rooms = {};
  let deadEndCount = 0;
  let decoyCount = 0;

  function makeRoom(id, hub, opts) {
    opts = opts || {};
    const r = { id, hub, floors: { hub }, hiddenKeys: [], exits: [], torches: diagonalTorches(hub), isWrong: !!opts.isWrong };
    rooms[id] = r;
    return r;
  }
  function connect(idA, sideA, idB, sideB) {
    const A = rooms[idA], B = rooms[idB];
    const lenA = branchLength(sideA, A.hub);
    const lenB = branchLength(sideB, B.hub);
    A.floors["b_" + sideA] = branchRect(sideA, lenA, A.hub);
    B.floors["b_" + sideB] = branchRect(sideB, lenB, B.hub);
    const spawnA = spawnFor(sideA, A.hub, lenA);
    const spawnB = spawnFor(sideB, B.hub, lenB);
    const exitA = { side: sideA, trigger: triggerFor(sideA, A.hub, lenA), toRoom: idB, toSpawn: spawnB, toSide: sideB };
    const exitB = { side: sideB, trigger: triggerFor(sideB, B.hub, lenB), toRoom: idA, toSpawn: spawnA, toSide: sideA };
    A.exits.push(exitA);
    B.exits.push(exitB);
    return { exitA, exitB };
  }

  // Bends one branch corridor into a genuine L instead of connect()'s usual
  // straight rect -- a near leg keeps running in `side`'s own direction
  // close to the hub, then a far leg actually turns 90 degrees and runs
  // toward `bendTo`, so the corridor visually curves toward whatever
  // cardinal direction the connected room's own entrance needs, instead of
  // a straight shot that pops the player out of a wall facing an unrelated
  // direction. Only meant for a connect() whose two sides AREN'T already
  // opposites (an ordinary N<->S or E<->W pair never needs this) -- the
  // exit trigger itself is untouched (still whatever single-axis threshold
  // connect() already set up on `side`), the far leg is just positioned so
  // that threshold is still comfortably inside it. `roomId`/`side` is the
  // corridor being bent; `farRoomId`/`farSide` is the OTHER room on this
  // same connect(), whose own toSpawn (arrival point into `roomId`) needs
  // to be dragged along into the new far leg too, or a player would arrive
  // standing in what's now empty space.
  // Where `side`'s own straight branch would be after `dist` (not
  // necessarily the room's full branchLength) -- same shape as
  // corridorFarPoint, just at an arbitrary distance so the turn can happen
  // short of the canvas edge.
  function pointAlong(side, hub, dist) {
    if (side === "N") return { x: 450, y: hub.y - dist };
    if (side === "S") return { x: 450, y: hub.y + hub.h + dist };
    if (side === "E") return { x: hub.x + hub.w + dist, y: 325 };
    return { x: hub.x - dist, y: 325 }; // W
  }
  function bendBranch(roomId, side, bendTo, farRoomId, farSide, bendDepth) {
    const room = rooms[roomId];
    const hub = room.hub;
    const half = CORR_W / 2;
    // Turn exactly where the exit trigger already fires (40px shy of the
    // room's true full-length branch edge, same margin triggerFor always
    // uses) -- so the near leg alone still reaches the threshold connect()
    // already set on `side`, and the far leg (which turns away from that
    // axis) straddles it too, rather than the trigger sitting somewhere
    // the bent corridor can no longer actually reach.
    const turnDist = branchLength(side, hub) - 40;
    const near = branchRect(side, turnDist, hub);
    const turnPoint = pointAlong(side, hub, turnDist);
    let far;
    if (bendTo === "N") far = { x: turnPoint.x - half, y: turnPoint.y - bendDepth, w: CORR_W, h: bendDepth + OVERLAP };
    else if (bendTo === "S") far = { x: turnPoint.x - half, y: turnPoint.y - OVERLAP, w: CORR_W, h: bendDepth + OVERLAP };
    else if (bendTo === "E") far = { x: turnPoint.x - OVERLAP, y: turnPoint.y - half, w: bendDepth + OVERLAP, h: CORR_W };
    else far = { x: turnPoint.x - bendDepth, y: turnPoint.y - half, w: bendDepth + OVERLAP, h: CORR_W }; // W

    room.floors["b_" + side] = near;
    room.floors["b_" + side + "_bend"] = far;

    // The far room's own exit back into this one has to spawn the player
    // just past the bend (in the near leg, heading toward the hub), not
    // the old straight corridor's now-gone midpoint -- spawnFor's usual
    // "65px back from the far point" convention, just anchored to the new
    // shorter turnDist instead of the room's full branchLength.
    const newSpawn = spawnFor(side, hub, turnDist);
    const farExit = rooms[farRoomId].exits.find((e) => e.side === farSide && e.toRoom === roomId);
    if (farExit) farExit.toSpawn = newSpawn;
  }

  // A plain wrong turn -- optionally trapped. Never reconnects to an
  // existing room, so it can never be part of any shortcut.
  function addDeadEnd(fromRoomId, side, trapChance) {
    const id = "dead" + (deadEndCount++);
    makeRoom(id, makeHub(MAIN_HUB_SIZE), { isWrong: true });
    connect(fromRoomId, side, id, OPPOSITE[side]);
    if (trapChance) rooms[id].trapType = rollTrap(trapChance);
    return id;
  }
  function fillRemainingWithDeadEnds(roomId, trapChance) {
    const room = rooms[roomId];
    const used = new Set(room.exits.map((e) => e.side));
    SIDES.forEach((side) => { if (!used.has(side)) addDeadEnd(roomId, side, trapChance); });
  }

  // A decoy prism room -- its own small 4-path junction, one real prism
  // (irrelevant to the true chain, its state never checked by anything but
  // the death-trap logic below), every OTHER side a plain dead end. Fresh
  // room IDs throughout, so nothing it does can ever reach a solution room.
  function makeDecoyPrism(fromRoomId, side, isDeathTrap) {
    const id = "decoy" + (decoyCount++);
    makeRoom(id, makeHub(MAIN_HUB_SIZE), { isWrong: true });
    connect(fromRoomId, side, id, OPPOSITE[side]);
    rooms[id].beamObject = { type: "prism", id: "D" + decoyCount, isDeathTrap: !!isDeathTrap };
    fillRemainingWithDeadEnds(id, 0.5);
    return id;
  }

  // --- room1: Entrance -- the light generator ------------------------------
  makeRoom("room1", makeHub(MAIN_HUB_SIZE));
  rooms.room1.spawnPoint = { x: 450, y: 325 };
  rooms.room1.beamObject = { type: "emitter", dir: "N" };

  // --- room2: prism A (chain link 1) ---------------------------------------
  makeRoom("room2", makeHub(MAIN_HUB_SIZE));
  connect("room1", "N", "room2", "S");
  rooms.room2.beamObject = { type: "prism", id: "A", correctState: stepsFor("N", "N") };
  makeDecoyPrism("room2", "E", true); // DEATH TRAP
  addDeadEnd("room2", "W", 0.7);

  makeRoom("mid2", makeHub(MAIN_HUB_SIZE));
  connect("room2", "N", "mid2", "S");

  // --- room3: prism B (chain link 2) ---------------------------------------
  makeRoom("room3", makeHub(MAIN_HUB_SIZE));
  connect("mid2", "N", "room3", "S");
  rooms.room3.beamObject = { type: "prism", id: "B", correctState: stepsFor("N", "W") };
  makeDecoyPrism("room3", "N", false);
  addDeadEnd("room3", "E", 0.7);

  makeRoom("mid3", makeHub(MAIN_HUB_SIZE));
  connect("room3", "W", "mid3", "E");

  // --- room4: prism C (chain link 3) ---------------------------------------
  makeRoom("room4", makeHub(MAIN_HUB_SIZE));
  connect("mid3", "W", "room4", "E");
  rooms.room4.beamObject = { type: "prism", id: "C", correctState: stepsFor("W", "S") };
  addDeadEnd("room4", "N", 0);
  makeDecoyPrism("room4", "W", true); // DEATH TRAP

  makeRoom("mid4", makeHub(MAIN_HUB_SIZE));
  connect("room4", "S", "mid4", "N");

  // --- room5: prism D (chain link 4) ---------------------------------------
  makeRoom("room5", makeHub(MAIN_HUB_SIZE));
  connect("mid4", "S", "room5", "N");
  rooms.room5.beamObject = { type: "prism", id: "D", correctState: stepsFor("S", "E") };
  makeDecoyPrism("room5", "S", false);
  addDeadEnd("room5", "W", 0.7);

  makeRoom("mid5", makeHub(MAIN_HUB_SIZE));
  connect("room5", "E", "mid5", "W");

  // --- room6: prism E (chain link 5) ---------------------------------------
  // The W corridor back to mid5 is where the permanent wall goes (see
  // WALL_BLOCK_MID5/WALL_BLOCK_ROOM6 below) -- the beam itself still uses
  // this exit exactly as before (prism D's correctState is unchanged), the
  // wall only ever blocks the PLAYER'S own physical movement, checked
  // manually in game.js the same way level2's own secret wall is. S used
  // to be a plain dead end; it's now the far end of a real detour (see
  // "the long way to room6" below), the only way a player can physically
  // reach this room once the wall goes up.
  makeRoom("room6", makeHub(MAIN_HUB_SIZE));
  connect("mid5", "E", "room6", "W");
  rooms.room6.beamObject = { type: "prism", id: "E", correctState: stepsFor("E", "N") };
  makeDecoyPrism("room6", "E", false);

  makeRoom("mid6", makeHub(MAIN_HUB_SIZE));
  connect("room6", "N", "mid6", "S");

  // --- room7: prism F (chain link 6, the last one) --------------------------
  makeRoom("room7", makeHub(MAIN_HUB_SIZE));
  connect("mid6", "N", "room7", "S");
  rooms.room7.beamObject = { type: "prism", id: "F", correctState: stepsFor("N", "E") };
  addDeadEnd("room7", "N", 0.7);
  addDeadEnd("room7", "W", 0);

  // --- the long way to room6 ------------------------------------------------
  // With the wall permanently up on the mid5<->room6 corridor, this is the
  // ONLY physical route a player can ever use to actually stand in room6 --
  // branching off mid2's own free W side (mid2 only ever uses N/S for the
  // beam chain, so a W exit there is never queried by the beam relay at
  // all: it just isn't the direction the light happens to be traveling
  // when it passes through). Four rooms, each dropping its own remaining
  // free sides to plain (sometimes trapped) dead ends via
  // fillRemainingWithDeadEnds, same as everywhere else in this maze --
  // "a lengthy detour," not a single hallway. The beam is never routed
  // through any of these rooms in normal play; even if a wrong prism state
  // somewhere upstream did send it wandering down here, none of it has a
  // beamObject, so it just continues straight in whatever direction it
  // arrived and eventually dead-ends -- no accidental backdoor solve.
  // Every forward connect() for the whole chain is wired FIRST, and only
  // THEN does each room get its remaining sides filled with dead ends --
  // fillRemainingWithDeadEnds() has to run after a room's outgoing
  // connection exists, not before, or it claims that still-unused side
  // for a dead end itself and the real connect() below it just pushes a
  // second, shadowed exit for the same side that checkExits() (which
  // takes the first array match for a given side) can never actually
  // reach. Bit the detour chain exactly this way the first time: each
  // room's fillRemainingWithDeadEnds ran immediately after its OWN
  // connect() but before the NEXT room's connect() had claimed the
  // forward side yet, so every forward step silently dead-ended.
  makeRoom("detour1", makeHub(MAIN_HUB_SIZE));
  connect("mid2", "W", "detour1", "E");
  makeRoom("detour2", makeHub(MAIN_HUB_SIZE));
  connect("detour1", "S", "detour2", "N");
  makeRoom("detour3", makeHub(MAIN_HUB_SIZE));
  connect("detour2", "E", "detour3", "W");
  makeRoom("detour4", makeHub(MAIN_HUB_SIZE));
  connect("detour3", "S", "detour4", "N");
  connect("detour4", "W", "room6", "S");
  // detour4's W exit and room6's S entrance are the one place in this
  // level a connect() pairs non-opposite sides (every other connect() here
  // is a plain N<->S or E<->W pair) -- a straight shot between them would
  // read as a flat-out teleport (exit the bottom of a room, pop out the
  // side of another). Bend each room's own corridor into a genuine L
  // instead, curving toward the direction the OTHER room's entrance
  // actually needs, so it reads as "this passage doglegs" rather than a
  // spatial glitch.
  bendBranch("detour4", "W", "S", "room6", "S", 140);
  bendBranch("room6", "S", "W", "detour4", "W", 140);

  fillRemainingWithDeadEnds("detour1", 0.5); // fills N, W (S is the way on)
  fillRemainingWithDeadEnds("detour2", 0.5); // fills S, W (E is the way on)
  fillRemainingWithDeadEnds("detour3", 0.5); // fills N, E (S is the way on)
  fillRemainingWithDeadEnds("detour4", 0.5); // fills S, E (W is the way on)

  // --- receiverRoom: destination, not a junction -- north sealed until solved
  makeRoom("receiverRoom", makeHub(MAIN_HUB_SIZE));
  connect("room7", "E", "receiverRoom", "W");
  rooms.receiverRoom.beamObject = { type: "receiver" };

  // --- escapeRoom: exists at boot, only reachable once openVault() wires it in
  const hubEscape = makeBigHub(640, 460);
  makeRoom("escapeRoom", hubEscape);
  rooms.escapeRoom.isEscapeRoom = true;
  rooms.escapeRoom.noFog = true;
  rooms.escapeRoom.escapeOrb = { x: hubEscape.x + hubEscape.w / 2, y: hubEscape.y + hubEscape.h / 2, r: 26 };

  // The permanent wall between mid5 and room6 -- unlike level2's own
  // secret wall, this one never disarms. Every room shares the exact same
  // hub shape/position (makeHub(MAIN_HUB_SIZE), always centered at
  // 450,325), so its two halves -- one rendered/blocked from mid5's own
  // side, one from room6's -- sit at genuinely identical local
  // coordinates; game.js picks whichever applies based on state.roomId,
  // the same way it already reads any other per-room data.
  const genericHub = makeHub(MAIN_HUB_SIZE);
  const mid5Door = hubEdgePoint("E", genericHub);
  const room6Door = hubEdgePoint("W", genericHub);
  const wallBlockMid5 = { x: mid5Door.x, y: mid5Door.y - 35, w: 14, h: 70 };
  const wallBlockRoom6 = { x: room6Door.x - 14, y: room6Door.y - 35, w: 14, h: 70 };

  return {
    start: rooms.room1.spawnPoint,
    playerR: 13,
    startRoomId: "room1",
    rooms,
    floorLitMain: FLOOR_LIT_MAIN,
    floorLitWrong: FLOOR_LIT_WRONG,
    orbHaloColor: "rgba(120, 210, 255, 0.9)",
    torchColor: { r: 255, g: 140, b: 60 },
    hubEdgePoint,
    corridorFarPoint,
    connectRooms: connect,
    wallBlocks: { mid5: wallBlockMid5, room6: wallBlockRoom6 },
  };
}

let MAZE = buildMaze();
