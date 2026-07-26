// Level 12 — "Follow the Light" (a third variant of level 11's room-chain
// architecture: state.roomId selects which room's floors are live, every
// branch is a full-length corridor reaching the canvas edge, crossing a
// branch's far trigger transitions into a new room). The navigation rule
// is different from level 11's fixed "always turn clockwise": here the
// correct direction at each junction is randomized fresh every page load,
// and the room you're STANDING IN tells you which way to go via torch
// placement -- both torches flanking a side means that side is correct;
// the plain diagonal (NW+SE) placement, same as level 11's default, means
// "no hint" (used for the blind first room, and for every wrong room,
// where it doubles as the same "subtle tell you're off the path" level 11
// used, just via torches instead of hub size/floor tint).
//
// Room 0 (start): a 4-way hub with all four sides open (no permanent wall
// this time) and uninformative diagonal torches -- the first choice is a
// blind guess. Rooms 1-5: each reached by a correct choice, each showing
// (via its own torches) which of its open sides continues the correct
// path. Six correct choices total (room0 through room5) lead into two
// straight corridor rooms (no branches -- "no option to turn the wrong
// way") and then the final room, where the escape orb sits at the far
// end and a scripted tiger ambush becomes a race, not a guaranteed catch.
//
// Every wrong turn leads into its own terminal room, each independently
// (and randomly) assigned one of three fates: a tiger trap (identical
// mechanic to level 11's -- wakes, chases, exit-blocked, guaranteed
// catch), a floor-collapse trap (new this level), or nothing at all
// (safe, backtrack-only). No trap type gets its own visual tell -- same
// diagonal torches as every other wrong room -- so which fate (if any)
// a given dead end holds is never knowable before walking into it.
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

// Diagonal (uninformative) torch placement -- level 11's default, reused
// here for the blind first room and every wrong room.
function diagonalTorches(hub) {
  const inset = 6;
  return [
    { x: hub.x + inset, y: hub.y + inset },
    { x: hub.x + hub.w - inset, y: hub.y + hub.h - inset },
  ];
}

// Pointing (informative) torch placement -- both torches flank whichever
// side is passed in, the "this way" tell for a correct-path room.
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
// per page load.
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
  // original even three-way split, so the "reward" for wandering further
  // in is still mostly nothing, occasionally a trap, not a guaranteed one.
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
  // instant you step through a wrong door; there's actually somewhere to
  // wander and get turned around in first. Only true dead ends (leaves of
  // this little tree) ever get a trapType -- every junction/pass-through
  // room inside it stays permanently safe -- and every room in it (leaf
  // or junction) keeps the plain diagonal "no hint" torches makeRoom()
  // already defaults to.
  function makeWrongRoom(parentId, side, depth) {
    depth = depth || 0;
    wrongCounter += 1;
    const id = "w" + wrongCounter;
    makeRoom(id, WRONG_HUB_SIZE);
    connect(parentId, side, id, OPPOSITE[side]);

    const entrySide = OPPOSITE[side];
    const openSides = SIDES.filter((s) => s !== entrySide);
    const deadEndChance = depth >= MAX_WRONG_DEPTH ? 1 : depth === 0 ? 0.3 : 0.55;
    if (Math.random() < deadEndChance) {
      rooms[id].trapType = rollTrapType(depth === 0);
      return id;
    }

    const branchCount = Math.min(openSides.length, rollBranchCount());
    shuffledSides(openSides).slice(0, branchCount).forEach((s) => makeWrongRoom(id, s, depth + 1));
    return id;
  }

  // --- Room 0: blind first choice, all four sides open ---------------------
  makeRoom("room0", MAIN_HUB_SIZE);
  rooms.room0.spawnPoint = { x: 450, y: 325 };
  const correct0 = randChoice(SIDES);
  SIDES.filter((s) => s !== correct0).forEach((s) => makeWrongRoom("room0", s));

  // --- Rooms 1-5: each lit to show its own correct exit ---------------------
  let prevId = "room0", prevCorrectSide = correct0;
  for (let i = 1; i <= 5; i++) {
    const id = "room" + i;
    const entrySide = OPPOSITE[prevCorrectSide];
    makeRoom(id, MAIN_HUB_SIZE);
    connect(prevId, prevCorrectSide, id, entrySide);
    const remaining = SIDES.filter((s) => s !== entrySide);
    const correctSide = randChoice(remaining);
    remaining.filter((s) => s !== correctSide).forEach((s) => makeWrongRoom(id, s));
    rooms[id].correctSide = correctSide;
    rooms[id].torches = pointingTorches(rooms[id].hub, correctSide);
    prevId = id;
    prevCorrectSide = correctSide;
  }

  // --- Two straight corridors, then the final room --------------------------
  const corridorDir = prevCorrectSide; // keep traveling the same compass direction
  const finalEntrySide = OPPOSITE[corridorDir];

  makeRoom("corridor1", MAIN_HUB_SIZE);
  connect(prevId, prevCorrectSide, "corridor1", finalEntrySide);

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

    tigerSpeedMult: 1.4, // trap tigers (same as level 11 -- guaranteed catch via exit-blocking)
    finalTigerSpeedMult: 1.4, // finale tiger (beatable -- see game.js, no exit-blocking here)
  };
}

// Reassigned by game.js's resetAfterDeath() on every death -- topology and
// trap-type assignments reroll each time, unlike level 11's tiger, since
// here the maze layout itself is the puzzle and staying static within a
// single life (but not across lives) is what keeps it fair rather than
// memorizable across a whole session.
let MAZE = buildMaze();
