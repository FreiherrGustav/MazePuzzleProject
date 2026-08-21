// Level 27 — "Hot and Cold". A straight 4-room sequence (room1 -> room2 ->
// room3 -> {leftRoom, rightRoom, escapeRoom}) built as a simplified sibling
// of level 28's own Polar Grid: same `shared/dial-pedestal.js` widget in
// room2, but no reroll-on-death, no gated doors anywhere, and a
// fundamentally different puzzle shape -- a classic hot/cold guessing game
// instead of a hidden-room press-count clue.
//
// room1 (Entrance) is a completely plain hub -- no hidden side-rooms, no
// clues at all, just a single corridor forward. The puzzle here doesn't
// need a "go read a clue" step; it teaches itself entirely through direct
// feedback in rooms reachable from room3.
//
// room2 (The Dials) holds the exact same two `shared/dial-pedestal.js`
// pedestals as level 28's own room2 -- 8-position rings (matching the real
// dial-face art), one visible notch per press. Unlike level 28, there is
// no `gateStep` concept here at all: that existed purely to support level
// 28's OWN door-gating math (a puzzle-only indirection with nothing to do
// with the widget itself). This level's win condition is a direct
// `pedestal.pos === target` comparison, so layering in an unused
// multiplier would only add confusion, not capability -- the dials
// themselves are visually and mechanically identical either way.
//
// room3 is an ordinary 4-sided hub, same "full path to a real room" shape
// every other room-chain in this project uses, and this time genuinely
// plain: no doors, no gating, no trap rooms -- just three real,
// permanently-open corridors (`connect()`, verbatim), decorated with the
// same default diagonal-corner torches every room in this project already
// gets via `makeRoom()`. Left (W) and right (E) lead to the two feedback
// rooms; forward (N) leads to the escape room.
//
// leftRoom/rightRoom are the puzzle itself: large, plain, fully-lit rooms,
// each permanently associated with one dial (`dial: "inner"`/`"outer"`).
// game.js draws that dial's own CURRENT symbol (via
// `DialPedestal.drawGhostSymbol`, reused verbatim from level 28) at the
// room's center every frame, brightness/glow scaled continuously by how
// close the live position is to that dial's own hidden target -- see
// game.js's `drawFeedback()`. The image itself never blurs; only its
// intensity changes.
//
// escapeRoom is level 24/25/26/28's own escape-room shape, but the orb
// itself is withheld: game.js only draws (and only allows contact with)
// `room.escapeOrb` once `pedestals.inner.pos === innerTarget &&
// pedestals.outer.pos === outerTarget` -- a live check, recomputed every
// frame, not a one-way "solved" flag (the dials can't change except while
// standing at them in room2 anyway, so there's no meaningful difference,
// but a live check is simpler and has nothing to accidentally desync).
//
// Targets are rolled ONCE per fresh load (this level does NOT use level
// 28's "never session-persistent" exception -- a combination lock that
// rescrambled itself on every death would undermine the entire hot/cold
// mechanic, which depends on remembering what you've already tried), and
// the skull wedge (index 4) is EXCLUDED from ever being a real target for
// either dial -- see SKULL_INDEX below and game.js's own skull-trap dwell
// check, which punishes dialing skull+skull instead.
"use strict";

const CANVAS_W = 900, CANVAS_H = 650;
const CORR_W = 70;
const OVERLAP = 35;
const EDGE_MARGIN = 30;

const MAIN_HUB_SIZE = 100;
const FLOOR_LIT_MAIN = "#2c3049";

const RING_N = 8; // matches the real dial-face art's own 8 wedges (shared/dial-pedestal.js)
const SKULL_INDEX = 4; // never a valid target for either dial -- see game.js's skull-trap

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

function diagonalTorches(hub) {
  const inset = 6;
  return [
    { x: hub.x + inset, y: hub.y + inset },
    { x: hub.x + hub.w - inset, y: hub.y + hub.h - inset },
  ];
}

const SIDES = ["N", "E", "S", "W"];
const OPPOSITE = { N: "S", S: "N", E: "W", W: "E" };

function buildMaze() {
  const rooms = {};

  function makeRoom(id, hub) {
    const r = { id, hub, floors: { hub }, hiddenKeys: [], exits: [], torches: diagonalTorches(hub) };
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

  // --- room1: Entrance -- plain, no hidden paths, no clues -----------------
  makeRoom("room1", makeHub(MAIN_HUB_SIZE));
  rooms.room1.spawnPoint = { x: 450, y: 325 };

  // --- room2: The Dials -- identical widget setup to level 28's own -------
  const hub2 = makeBigHub(560, 380);
  makeRoom("room2", hub2);
  connect("room1", "N", "room2", "S");
  rooms.room2.noFog = true;
  rooms.room2.pedestalDefs = [
    { x: hub2.x + hub2.w * 0.3, y: 325, n: RING_N, step: 1, dial: "inner" },
    { x: hub2.x + hub2.w * 0.7, y: 325, n: RING_N, step: 1, dial: "outer" },
  ];

  // --- room3: plain 4-sided hub, no doors, no traps ------------------------
  const hub3 = makeHub(MAIN_HUB_SIZE);
  makeRoom("room3", hub3);
  connect("room2", "N", "room3", "S"); // the way back to room2

  // --- leftRoom / rightRoom: the hot/cold feedback rooms -------------------
  const hubLeft = makeBigHub(560, 560);
  makeRoom("leftRoom", hubLeft);
  connect("room3", "W", "leftRoom", "E");
  rooms.leftRoom.noFog = true;
  rooms.leftRoom.dial = "inner";

  const hubRight = makeBigHub(560, 560);
  makeRoom("rightRoom", hubRight);
  connect("room3", "E", "rightRoom", "W");
  rooms.rightRoom.noFog = true;
  rooms.rightRoom.dial = "outer";

  // --- escapeRoom: same shape as every other escape room, orb withheld ----
  const hubEscape = makeBigHub(640, 460);
  makeRoom("escapeRoom", hubEscape);
  connect("room3", "N", "escapeRoom", "S");
  rooms.escapeRoom.isEscapeRoom = true;
  rooms.escapeRoom.noFog = true;
  rooms.escapeRoom.escapeOrb = { x: hubEscape.x + hubEscape.w / 2, y: hubEscape.y + hubEscape.h / 2, r: 26 };

  // Targets: rolled once, excluding the skull wedge for either dial. Rolled
  // independently -- nothing prevents both landing on the same symbol.
  const pool = [0, 1, 2, 3, 5, 6, 7];
  const innerTarget = pool[Math.floor(Math.random() * pool.length)];
  const outerTarget = pool[Math.floor(Math.random() * pool.length)];

  return {
    start: rooms.room1.spawnPoint,
    playerR: 13,
    startRoomId: "room1",
    rooms,
    floorLitMain: FLOOR_LIT_MAIN,
    orbHaloColor: "rgba(90, 220, 140, 0.9)",
    torchColor: { r: 255, g: 140, b: 60 },
    innerTarget,
    outerTarget,
  };
}

let MAZE = buildMaze();
