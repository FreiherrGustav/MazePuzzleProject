// Level 28 — "The Polar Grid". A straight 4-room sequence
// (room1 -> room2 -> room3 -> room4) whose puzzle answer is deliberately
// NOT session-persistent -- rerollPuzzle() below runs on first load AND
// on every death inside room3, picking a brand new random assignment each
// time. This is an intentional exception to this project's usual "rolled-
// once state survives resetToStart()" convention (see DESIGN.md): the
// room is meant to be un-memorizable, re-solved from its own clues every
// single attempt.
//
// room1 (Entrance) has two hidden side-rooms (the project's standard
// hiddenKeys "invisible but walkable" convention), each home to a
// dwell-tell clue (see level28/game.js) that reveals, freshly computed
// from whatever the CURRENT roll is, how many dial presses reach the
// safe path's target.
//
// room2 (The Dials) holds two shared/dial-pedestal.js pedestals -- both
// plain 8-position rings (matching the real dial-face art's own 8
// symbols), ticking exactly one visible notch per press. The widget
// itself is otherwise identical for both ("inner"/"outer" is purely a
// naming/gating distinction, not a widget difference) -- what actually
// differs is `gateStep` (see pedestalDefs below), a puzzle-only concept
// the widget itself knows nothing about. 224px apart against an 80px
// interact radius each, comfortably clear of the "never both live at
// once" requirement.
//
// room3 (The Three Paths) is an ordinary 4-sided hub, same "full path to
// a real room" shape every other room-chain in this project uses: the
// entry back to room2 (side S) is a normal, permanently-open corridor,
// never gated by anything. Its other three sides (N/E/W, fixed compass
// roles -- only the *assignment* on top of them rerolls) each lead to a
// REAL, always-existing small room -- by default a guaranteed-hazard trap
// room (`rollGuaranteedTrap`, same tiger/floor/portal grab bag every
// other wrong turn in this project uses), except for whichever ONE is
// currently `safeIndex`, whose same corridor instead leads to room4 (see
// rerollPuzzle -- it MUTATES that one exit's own toRoom/toSpawn between
// its trap room and room4, rather than adding/removing exits, so
// room3.exits itself never needs touching after the room is first built).
//
// Each of the three corridors is physically split into two sequential
// segments (buildGatedPath's near/far rects) -- the near half (room3-
// adjacent) is only part of the floor union while the INNER ring's
// current position matches that path's own assigned inner target; the
// far half (destination-adjacent) likewise for the OUTER ring. Passing
// both is required to physically reach the destination at all -- two
// distinct, independently-responsive doors in a genuine sequence, not one
// monolithic gate. Gated live, every frame, in game.js's
// updateRoom3Doors().
//
// room4 (Escape Room) is level 24/25/26's own escape-room shape verbatim
// -- its own hub/orb/noFog are built once, but which WALL the entrance
// corridor opens on is not: since the safe path can be any of room3's
// three sides, rerollPuzzle() re-cuts that single opening every reroll
// too, always on the side OPPOSITE the one just departed -- exactly the
// same "keep walking the same visual direction across the transition"
// convention `connect()` uses everywhere else in this project, just
// applied by hand since room4's own far side varies instead of being
// fixed at build time the way `connect()` assumes.
"use strict";

const CANVAS_W = 900, CANVAS_H = 650;
const CORR_W = 70;
const OVERLAP = 35;
const EDGE_MARGIN = 30;
const TRIGGER_INSET = 40;
const SPAWN_INSET = 65;

const MAIN_HUB_SIZE = 100;
const CLUE_HUB_SIZE = 92;
const TRAP_HUB_SIZE = 92;

const FLOOR_LIT_MAIN = "#2c3049";
const FLOOR_LIT_WRONG = "#24273a";

const RING_N = 8; // matches the real dial-face art's own 8 wedges (shared/dial-pedestal.js)
const DOOR_SEG_PAD = 20; // near/far segment overlap at the seam, once both are open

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
  if (side === "N") return hub.y - length + TRIGGER_INSET;
  if (side === "S") return hub.y + hub.h + length - TRIGGER_INSET;
  if (side === "E") return hub.x + hub.w + length - TRIGGER_INSET;
  return hub.x - length + TRIGGER_INSET; // W
}
function spawnFor(side, hub, length) {
  if (side === "N") return { x: 450, y: hub.y - length + SPAWN_INSET };
  if (side === "S") return { x: 450, y: hub.y + hub.h + length - SPAWN_INSET };
  if (side === "E") return { x: hub.x + hub.w + length - SPAWN_INSET, y: 325 };
  return { x: hub.x - length + SPAWN_INSET, y: 325 }; // W
}
function hubEdgePoint(side, hub) {
  if (side === "N") return { x: 450, y: hub.y };
  if (side === "S") return { x: 450, y: hub.y + hub.h };
  if (side === "E") return { x: hub.x + hub.w, y: 325 };
  return { x: hub.x, y: 325 }; // W
}
// The point where a path's two door segments meet -- used both for the
// physical rect split below and to place the "outer" door graphic.
function midPointFor(side, hub, length) {
  const half = length / 2;
  if (side === "N") return { x: 450, y: hub.y - half };
  if (side === "S") return { x: 450, y: hub.y + hub.h + half };
  if (side === "E") return { x: hub.x + hub.w + half, y: 325 };
  return { x: hub.x - half, y: 325 }; // W
}
// Splits branchRect(side, length, hub) lengthwise into a hub-adjacent
// "near" half and a destination-adjacent "far" half, each padded a
// little past the midpoint so a 13px-radius player never pinches at the
// seam once BOTH are open; when only one is present the other half of
// the corridor is simply absent (solid), same as any other wall in this
// project.
function splitBranchRect(side, length, hub, half) {
  const w = CORR_W, segLen = length / 2, pad = DOOR_SEG_PAD;
  const c = 450 - w / 2;
  if (side === "N") {
    if (half === "near") return { x: c, y: hub.y - segLen - pad, w, h: segLen + pad + OVERLAP };
    return { x: c, y: hub.y - length, w, h: segLen + pad };
  }
  if (side === "S") {
    if (half === "near") return { x: c, y: hub.y + hub.h - OVERLAP, w, h: segLen + pad + OVERLAP };
    return { x: c, y: hub.y + hub.h + segLen - pad, w, h: segLen + pad };
  }
  if (side === "E") {
    if (half === "near") return { x: hub.x + hub.w - OVERLAP, y: 325 - w / 2, w: segLen + pad + OVERLAP, h: w };
    return { x: hub.x + hub.w + segLen - pad, y: 325 - w / 2, w: segLen + pad, h: w };
  }
  // W
  if (half === "near") return { x: hub.x - segLen - pad, y: 325 - w / 2, w: segLen + pad + OVERLAP, h: w };
  return { x: hub.x - length, y: 325 - w / 2, w: segLen + pad, h: w };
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

function shuffled(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}
function rollGuaranteedTrap() {
  const roll = Math.random();
  if (roll < 1 / 3) return "tiger";
  if (roll < 2 / 3) return "floor";
  return "portal";
}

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

  // --- room1: Entrance --------------------------------------------------
  makeRoom("room1", makeHub(MAIN_HUB_SIZE));
  rooms.room1.spawnPoint = { x: 450, y: 325 };

  makeRoom("leftClueRoom", makeHub(CLUE_HUB_SIZE));
  connect("room1", "W", "leftClueRoom", "E");
  rooms.room1.hiddenKeys.push("b_W");
  rooms.leftClueRoom.tellAnchor = { x: rooms.leftClueRoom.hub.x + rooms.leftClueRoom.hub.w / 2, y: 325 };
  rooms.leftClueRoom.dial = "inner";

  makeRoom("rightClueRoom", makeHub(CLUE_HUB_SIZE));
  connect("room1", "E", "rightClueRoom", "W");
  rooms.room1.hiddenKeys.push("b_E");
  rooms.rightClueRoom.tellAnchor = { x: rooms.rightClueRoom.hub.x + rooms.rightClueRoom.hub.w / 2, y: 325 };
  rooms.rightClueRoom.dial = "outer";

  // --- room2: The Dials ---------------------------------------------------
  const hub2 = makeBigHub(560, 380);
  makeRoom("room2", hub2);
  connect("room1", "N", "room2", "S");
  rooms.room2.noFog = true;
  // `step` is the WIDGET's own visual tick (always 1 -- one notch per
  // press, "just as our current dial does," never a jump). `gateStep` is
  // a separate, puzzle-only concept: the door-gating/hidden-clue math
  // (game.js) reads a target off `(pedestal.pos * gateStep) % n`, not off
  // `pos` directly -- inner uses 3, outer 1. 3 (like 1) is coprime with 8,
  // so every one of the 8 targets is still reachable on the inner dial;
  // 2 would NOT have been (gcd(2,8)=2), which is why this isn't just "the
  // old step 2, updated for a smaller ring."
  rooms.room2.pedestalDefs = [
    { x: hub2.x + hub2.w * 0.3, y: 325, n: RING_N, step: 1, gateStep: 3, dial: "inner" },
    { x: hub2.x + hub2.w * 0.7, y: 325, n: RING_N, step: 1, gateStep: 1, dial: "outer" },
  ];

  // --- room3: The Three Paths ----------------------------------------------
  const hub3 = makeHub(MAIN_HUB_SIZE);
  makeRoom("room3", hub3);
  connect("room2", "N", "room3", "S"); // the way back to room2 -- permanent, never gated, never touched again
  rooms.room3.pathSides = ["N", "E", "W"];

  // One real, permanent trap room per side, and one mutable exit object
  // per side (starts pointing at that trap room) -- rerollPuzzle() only
  // ever mutates .toRoom/.toSpawn/.toSide on these, never adds or removes
  // exits, so room3.exits (and the entry exit within it) is never at risk
  // of being clobbered by a reroll.
  rooms.room3.paths = rooms.room3.pathSides.map((side) => {
    const len = branchLength(side, hub3);
    const trapId = "trap_" + side;
    const trapHub = makeHub(TRAP_HUB_SIZE);
    makeRoom(trapId, trapHub);
    rooms[trapId].isWrong = true;
    rooms[trapId].trapType = rollGuaranteedTrap();

    const entrySideDest = OPPOSITE[side];
    const trapLen = branchLength(entrySideDest, trapHub);
    rooms[trapId].floors["b_" + entrySideDest] = branchRect(entrySideDest, trapLen, trapHub);

    const exit = {
      side, trigger: triggerFor(side, hub3, len),
      toRoom: trapId, toSpawn: spawnFor(entrySideDest, trapHub, trapLen), toSide: entrySideDest,
    };
    rooms.room3.exits.push(exit);

    return {
      side, trapId, exit,
      nearRect: splitBranchRect(side, len, hub3, "near"),
      farRect: splitBranchRect(side, len, hub3, "far"),
      midPoint: midPointFor(side, hub3, len),
      mouthPoint: hubEdgePoint(side, hub3),
      inner: -1, outer: -1, // assigned fresh by rerollPuzzle()
    };
  });
  rooms.room3.safeIndex = -1;

  // --- room4: Escape Room (hub/orb built once; entrance re-cut per reroll) -
  const hub4 = makeBigHub(640, 460);
  makeRoom("room4", hub4);
  rooms.room4.isEscapeRoom = true;
  rooms.room4.noFog = true;
  rooms.room4.entrySide = null; // set fresh by the first rerollPuzzle() call below
  rooms.room4.escapeOrb = { x: hub4.x + hub4.w / 2, y: hub4.y + hub4.h / 2, r: 26 };

  // Every death inside room3 (and the very first load) calls this: picks
  // 3 distinct (inner,outer) pairs out of the 81 possible, hands one to
  // each of room3's three fixed sides, designates one as safe, and
  // re-points ONLY that side's own already-existing exit at room4 instead
  // of its usual trap room (restoring whichever side was safe LAST time
  // back to its own trap room first).
  function rerollPuzzle() {
    const room3 = rooms.room3, room4 = rooms.room4;

    if (room3.safeIndex >= 0) {
      const prev = room3.paths[room3.safeIndex];
      const trapHub = rooms[prev.trapId].hub;
      const entrySideDest = OPPOSITE[prev.side];
      const trapLen = branchLength(entrySideDest, trapHub);
      prev.exit.toRoom = prev.trapId;
      prev.exit.toSpawn = spawnFor(entrySideDest, trapHub, trapLen);
      prev.exit.toSide = entrySideDest;
    }

    const allPairs = [];
    for (let i = 0; i < RING_N; i++) for (let o = 0; o < RING_N; o++) allPairs.push({ inner: i, outer: o });
    const chosen = shuffled(allPairs).slice(0, 3);
    room3.paths.forEach((p, i) => { p.inner = chosen[i].inner; p.outer = chosen[i].outer; });
    room3.safeIndex = Math.floor(Math.random() * 3);

    const safe = room3.paths[room3.safeIndex];

    // room4's own entrance wall varies by which of room3's three sides is
    // safe this time -- OPPOSITE the side just departed, same convention
    // `connect()` uses everywhere else, so crossing the threshold keeps
    // heading the same visual direction rather than jumping to an
    // arbitrary wall. Only one entrance ever exists at a time: drop the
    // previous reroll's own corridor before cutting the new one.
    if (room4.entrySide) delete room4.floors["b_" + room4.entrySide];
    const entrySide4 = OPPOSITE[safe.side];
    const len4 = branchLength(entrySide4, room4.hub);
    room4.floors["b_" + entrySide4] = branchRect(entrySide4, len4, room4.hub);
    room4.entrySide = entrySide4;

    safe.exit.toRoom = "room4";
    safe.exit.toSpawn = spawnFor(entrySide4, room4.hub, len4);
    safe.exit.toSide = entrySide4;
  }

  return {
    start: rooms.room1.spawnPoint,
    playerR: 13,
    startRoomId: "room1",
    rooms,
    orbHaloColor: "rgba(90, 220, 140, 0.9)",
    floorLitMain: FLOOR_LIT_MAIN,
    floorLitWrong: FLOOR_LIT_WRONG,
    torchColor: { r: 255, g: 140, b: 60 },
    rerollPuzzle,
  };
}

let MAZE = buildMaze();
MAZE.rerollPuzzle();
