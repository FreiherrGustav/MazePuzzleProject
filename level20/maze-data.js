// Level 20 — "Against the Light" (exactly level 12's room-chain, torch
// rule inverted). In level 12, both torches flanking a side meant "go this
// way." Here, that same tell means the OPPOSITE: the correct exit at every
// lit junction is the side directly across the hub from wherever the
// torches point. Room 0 stays an uninformative blind guess (diagonal
// torches, same as level 12 -- there's nothing to invert about "no hint").
//
// Exactly one junction among rooms 1-5 is a false detour: its torches
// point straight ahead (the natural "keep going" read), which inverts to
// "the correct move is back out the door you just came through." That
// room is real -- correctly reached by faithfully applying the rule -- and
// its own three non-entry branches are all ordinary dead ends, so there is
// nothing to find by pressing on. The genuine continuation was never a
// branch OF this room at all: the room immediately before it (the
// "anchor") reserves one of what would otherwise be one of its own two
// dead-end branches as the real path onward. The anchor's torches stay on
// their original (inverted-rule) reading right up until the player
// actually backtracks into it -- game.js's checkExits() then swaps them to
// point DIRECTLY at the real path (a one-time, un-inverted reveal, not
// another puzzle), so the false-detour trip only has to be made once.
//
// Every other junction's indicated side is restricted to a left/right turn
// (never straight ahead), which is what keeps this a one-time trick rather
// than a chain of backtracks -- there is exactly one false-detour junction
// per maze, never two, let alone two in a row. `backtrackIndex` is also
// restricted to rooms 3-5, so the double-back never happens on the first
// or second correct-path choice. Traps (tiger/floor) are similarly held
// back near the start: a wrong branch can only roll tiger/floor if its
// parent room is at least 3 correct choices from room0 (`TRAP_MIN_DISTANCE`
// in `makeWrongRoom`) -- every wrong branch off room0, room1, or room2 is
// unconditionally "empty."
//
// Everything else -- the two straight final corridors, the far-room escape
// orb, the race-tiger finale, the floor-collapse trap, the tiger trap, the
// safe/empty dead ends, reroll-on-death, no-fog-of-war in the final room --
// is identical to level 12; only buildMaze()'s middle section (rooms 1-5)
// differs from that file.
"use strict";

const CANVAS_W = 900, CANVAS_H = 650;
const CORR_W = 70;
const OVERLAP = 35;
const EDGE_MARGIN = 30;
const TRIGGER_INSET = 40;
const SPAWN_INSET = 65; // must stay > TRIGGER_INSET -- see level11's DESIGN.md note on why

const MAIN_HUB_SIZE = 100;
const WRONG_HUB_SIZE = 92;

const FLOOR_LIT_MAIN = "#2c3049";
const FLOOR_LIT_WRONG = "#24273a";

function makeHub(size) {
  const half = size / 2;
  return { x: 450 - half, y: 325 - half, w: size, h: size };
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

// Diagonal (uninformative) torch placement -- level 11/12's default,
// reused here for the blind first room and every wrong room.
function diagonalTorches(hub) {
  const inset = 6;
  return [
    { x: hub.x + inset, y: hub.y + inset },
    { x: hub.x + hub.w - inset, y: hub.y + hub.h - inset },
  ];
}

// Pointing torch placement -- both torches flank whichever side is passed
// in. In level 12 this side WAS the correct exit; in level 13 it's the
// false one -- correct is always OPPOSITE[side] instead.
function pointingTorches(hub, side) {
  const inset = 6;
  if (side === "N") return [{ x: hub.x + inset, y: hub.y + inset }, { x: hub.x + hub.w - inset, y: hub.y + inset }];
  if (side === "S") return [{ x: hub.x + inset, y: hub.y + hub.h - inset }, { x: hub.x + hub.w - inset, y: hub.y + hub.h - inset }];
  if (side === "E") return [{ x: hub.x + hub.w - inset, y: hub.y + inset }, { x: hub.x + hub.w - inset, y: hub.y + hub.h - inset }];
  return [{ x: hub.x + inset, y: hub.y + inset }, { x: hub.x + inset, y: hub.y + hub.h - inset }]; // W
}

const SIDES = ["N", "E", "S", "W"];
const OPPOSITE = { N: "S", S: "N", E: "W", W: "E" };

function randChoice(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

// ============================================================================
// Room graph — wrapped in buildMaze() so game.js can reroll a fresh random
// topology (and fresh trap-type assignments) on every death, not just once
// per page load. Same contract as level 12's.
// ============================================================================

function buildMaze() {
  const rooms = {};

  function makeRoom(id, hubSize) {
    const hub = makeHub(hubSize);
    const r = {
      id, hub,
      isWrong: hubSize < MAIN_HUB_SIZE,
      floors: { hub },
      exits: [],
      torches: diagonalTorches(hub), // default; correct-path rooms overwrite this below
    };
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
    A.exits.push({ side: sideA, trigger: triggerFor(sideA, A.hub, lenA), toRoom: idB, toSpawn: spawnB, toSide: sideB });
    B.exits.push({ side: sideB, trigger: triggerFor(sideB, B.hub, lenB), toRoom: idA, toSpawn: spawnA, toSide: sideA });
  }

  let wrongCounter = 0;
  // `distance` is how many correct choices from room0 this wrong branch's
  // PARENT sits at (room0 = 0, room1 = 1, ... room5 = 5). Traps (tiger/
  // floor) are only allowed at distance >= TRAP_MIN_DISTANCE -- anything
  // closer to the start always rolls "empty," so the player's first couple
  // of wrong guesses are never punished, only the later ones.
  const TRAP_MIN_DISTANCE = 3;

  // How many rooms deep a wrong-turn "little maze" can branch before
  // every remaining thread is forced to terminate -- kept small (2) so it
  // can never rival the main path's own length, just enough to actually
  // get a little lost in.
  const MAX_WRONG_DEPTH = 2;

  function shuffledSides(sides) {
    const a = sides.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }

  // How many of a continuing room's open (non-entry) sides become real,
  // walkable branches -- biased toward genuine forks (2-3 open ways)
  // rather than a single hallway forward, so a wrong turn presents an
  // actual intersection, not just an extended corridor.
  function rollBranchCount() {
    const r = Math.random();
    if (r < 0.25) return 1;
    if (r < 0.65) return 2;
    return 3;
  }

  // Immediate (depth-0) dead ends are heavily trap-weighted -- "some
  // wrong turns should certainly dead-end right away, and those should
  // almost always punish you" -- while a deeper subtree's leaves keep the
  // original even three-way split.
  function rollTrapType(boostedOdds) {
    const roll = Math.random();
    if (boostedOdds) return roll < 0.45 ? "tiger" : roll < 0.9 ? "floor" : "empty";
    return roll < 1 / 3 ? "tiger" : roll < 2 / 3 ? "floor" : "empty";
  }

  // Builds a wrong-turn "little maze" off (parentId, side) -- unlike a
  // single corridor to one dead end, a wrong turn can open into a real
  // intersection (2-3 further branches), each of which can itself branch
  // again once before every remaining thread is forced to terminate
  // (MAX_WRONG_DEPTH) -- so backtracking to the last real junction and
  // "trying another way" is no longer obviously the right move the
  // instant you step through a wrong door. Only true dead ends (leaves)
  // ever get a trapType (and only if `distance` clears
  // TRAP_MIN_DISTANCE) -- every junction/pass-through room inside the
  // subtree stays permanently safe -- and every room in it keeps the
  // plain diagonal "no hint" torches makeRoom() already defaults to.
  function makeWrongRoom(parentId, side, distance, depth) {
    depth = depth || 0;
    wrongCounter += 1;
    const id = "w" + wrongCounter;
    makeRoom(id, WRONG_HUB_SIZE);
    connect(parentId, side, id, OPPOSITE[side]);

    const entrySide = OPPOSITE[side];
    const openSides = SIDES.filter((s) => s !== entrySide);
    const deadEndChance = depth >= MAX_WRONG_DEPTH ? 1 : depth === 0 ? 0.3 : 0.55;
    if (Math.random() < deadEndChance) {
      rooms[id].trapType = distance >= TRAP_MIN_DISTANCE ? rollTrapType(depth === 0) : "empty";
      return id;
    }

    const branchCount = Math.min(openSides.length, rollBranchCount());
    shuffledSides(openSides).slice(0, branchCount).forEach((s) => makeWrongRoom(id, s, distance, depth + 1));
    return id;
  }

  // Exactly one of rooms 1-5 is the false-detour/backtrack junction,
  // decided up front so the room immediately before it can reserve a
  // branch for the real path before that earlier room is even finished
  // being built. Restricted to 3-5 -- the double-back never happens on the
  // first or second correct-path choice (room0->room1 or room1->room2).
  const backtrackIndex = 3 + Math.floor(Math.random() * 3); // 3..5

  // --- Room 0: blind first choice, all four sides open ---------------------
  makeRoom("room0", MAIN_HUB_SIZE);
  rooms.room0.spawnPoint = { x: 450, y: 325 };
  const correct0 = randChoice(SIDES);
  {
    const others = SIDES.filter((s) => s !== correct0);
    // backtrackIndex can never be 1 now, so room0 never needs to reserve a
    // forward branch -- all three non-correct sides are always plain
    // (and, being distance 0, always trap-free) dead ends.
    others.forEach((s) => makeWrongRoom("room0", s, 0));
  }

  // --- Rooms 1-5 -------------------------------------------------------------
  let prevId = "room0", prevSide = correct0;
  for (let i = 1; i <= 5; i++) {
    const id = "room" + i;
    const entrySide = OPPOSITE[prevSide];
    makeRoom(id, MAIN_HUB_SIZE);
    connect(prevId, prevSide, id, entrySide);

    const remaining = SIDES.filter((s) => s !== entrySide); // [straightAhead, turnA, turnB]
    const straightAhead = OPPOSITE[entrySide];

    if (i === backtrackIndex) {
      // False detour: torches point straight ahead (the "keep going"
      // read); inverted, the correct move is back out entrySide. This
      // room genuinely has no forward continuation of its own -- ALL
      // three non-entry branches are ordinary dead ends.
      rooms[id].torches = pointingTorches(rooms[id].hub, straightAhead);
      rooms[id].isBacktrack = true;
      rooms[id].anchorId = prevId; // game.js uses this to know which room's torches to reveal on backtrack
      remaining.forEach((s) => makeWrongRoom(id, s, i));

      // The real path onward comes from the room BEFORE this one, via the
      // branch it reserved for exactly this moment -- revealed only once
      // the player backtracks into it.
      const forwardSide = rooms[prevId].reservedForwardSide;
      prevSide = forwardSide; // prevId deliberately stays the anchor room, not `id`
    } else {
      // Normal junction: indicated side is always a turn (never straight
      // ahead), so this room can never accidentally become a second
      // false-detour junction. Correct is the OTHER turn.
      const turnSides = remaining.filter((s) => s !== straightAhead);
      const indicatedSide = randChoice(turnSides);
      const correctSide = turnSides.find((s) => s !== indicatedSide);
      rooms[id].torches = pointingTorches(rooms[id].hub, indicatedSide);
      rooms[id].correctSide = correctSide;

      const wrongCandidates = remaining.filter((s) => s !== correctSide); // [straightAhead, indicatedSide]
      if (i + 1 === backtrackIndex) {
        // The NEXT room is the false detour -- reserve one of this room's
        // two non-correct branches as the real path onward instead of
        // making it an ordinary dead end.
        const reserved = randChoice(wrongCandidates);
        rooms[id].reservedForwardSide = reserved;
        makeWrongRoom(id, wrongCandidates.find((s) => s !== reserved), i);
      } else {
        wrongCandidates.forEach((s) => makeWrongRoom(id, s, i));
      }

      prevId = id;
      prevSide = correctSide;
    }
  }

  // --- Two straight corridors, then the final room --------------------------
  const corridorDir = prevSide; // keep traveling the same compass direction
  const finalEntrySide = OPPOSITE[corridorDir];

  makeRoom("corridor1", MAIN_HUB_SIZE);
  connect(prevId, prevSide, "corridor1", finalEntrySide);

  makeRoom("corridor2", MAIN_HUB_SIZE);
  connect("corridor1", corridorDir, "corridor2", finalEntrySide);

  makeRoom("finalRoom", MAIN_HUB_SIZE);
  connect("corridor2", corridorDir, "finalRoom", finalEntrySide);

  // finalRoom's far branch is walkable floor leading to the orb -- not a
  // room-transition exit (reaching the orb ends the game directly).
  {
    const room = rooms.finalRoom;
    const farLen = branchLength(corridorDir, room.hub);
    room.floors["b_" + corridorDir] = branchRect(corridorDir, farLen, room.hub);
    const orbSpawn = spawnFor(corridorDir, room.hub, farLen);
    room.escapeOrb = { x: orbSpawn.x, y: orbSpawn.y, r: 26 };

    const enterLen = branchLength(finalEntrySide, room.hub);
    const enterSpawn = spawnFor(finalEntrySide, room.hub, enterLen);
    room.tigerSpawnPoint = enterSpawn; // "behind" the player = back at the entrance
    room.chaseTravelSide = corridorDir; // which side crossedTrigger()-style checks measure progress along
    const midX = (enterSpawn.x + orbSpawn.x) / 2, midY = (enterSpawn.y + orbSpawn.y) / 2;
    room.midTrigger = corridorDir === "N" || corridorDir === "S" ? midY : midX;
  }

  return {
    start: rooms.room0.spawnPoint,
    playerR: 13,
    startRoomId: "room0",

    rooms,
    hiddenFloorKeys: [],

    orbHaloColor: "rgba(120, 170, 255, 0.9)",

    floorLitMain: FLOOR_LIT_MAIN,
    floorLitWrong: FLOOR_LIT_WRONG,

    tigerSpeedMult: 1.4, // trap tigers (same as level 11/12 -- guaranteed catch via exit-blocking)
    finalTigerSpeedMult: 1.4, // finale tiger (beatable -- see game.js, no exit-blocking here)
  };
}

// Reassigned by game.js's resetAfterDeath() on every death -- topology and
// trap-type assignments reroll each time (same as level 12).
let MAZE = buildMaze();
