// Level 27 — "The Minotaur's Charge". A direct sequel to level 24's
// Minotaur's Maze: one straight sequence of 4 "hum-coded" rooms (room0,
// p1, p2, p3) instead of level 24's four-way branching hub — every room's
// lights are the plain, uncoded diagonal pair (level 22/24's
// `diagonalTorches`), because the "which exit is correct" signal here is
// audio, not visual (see level26/audio.js's SFX.setHumCue, a single
// high-pitched hum on the correct corridor only, reviving levels 3-6's
// pitch-guides-the-path idea). Every wrong exit spawns a little wrong-turn
// maze via level 20/24's own `makeWrongRoom`, whose dead ends roll a trap
// type -- tiger, floor-collapse, portal (level 23's flavor), or a plain
// "nowhere," same family as before with one more option added.
//
// p3's correct exit leads into `minotaurRoom`, level 24's Path-C Minotaur
// room reused as this level's base, but with its own new mechanic:
// bumping the Minotaur 3 times sends it charging in a straight line from
// wherever the player was standing at that 3rd bump, through the room's
// boundary (see shared/minotaur.js's opt-in charge state machine). Exactly
// one of the room's 3 non-entry walls is secretly `hiddenPathSide` -- true
// wall, no corridor at all, not even an invisible one, until the Minotaur's
// charge lands on it, at which point the corridor + `orbRoom` connection
// (built eagerly here via the ordinary `connect()` helper, then stripped
// back out of `minotaurRoom` alone and stashed on `hiddenConnection`) gets
// spliced back into the live room graph by game.js. After 2 charges that
// miss, that corridor starts humming too (same SFX.setHumCue voice,
// retargeted) as a hint toward the correct wall.
"use strict";

const CANVAS_W = 900, CANVAS_H = 650;
const CORR_W = 70;
const OVERLAP = 35;
const EDGE_MARGIN = 30;
const TRIGGER_INSET = 40;
const SPAWN_INSET = 65;

const MAIN_HUB_SIZE = 100;
const WRONG_HUB_SIZE = 92;

const FLOOR_LIT_MAIN = "#2c3049";
const FLOOR_LIT_WRONG = "#24273a";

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
// The midpoint of a hub's own boundary on a given side -- used for the
// hidden-path corridor's hum-hint centerline (a corridor's near end, before
// it's been walked into), not for spawning.
function hubEdgePoint(side, hub) {
  if (side === "N") return { x: 450, y: hub.y };
  if (side === "S") return { x: 450, y: hub.y + hub.h };
  if (side === "E") return { x: hub.x + hub.w, y: 325 };
  return { x: hub.x, y: 325 }; // W
}

// The plain, uncoded diagonal pair -- every room in this level uses this
// and only this (see the file-header note on why: the code is audio now).
function diagonalTorches(hub) {
  const inset = 6;
  return [
    { x: hub.x + inset, y: hub.y + inset },
    { x: hub.x + hub.w - inset, y: hub.y + hub.h - inset },
  ];
}

const SIDES = ["N", "E", "S", "W"];
const OPPOSITE = { N: "S", S: "N", E: "W", W: "E" };

function randChoice(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function shuffled(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

// ============================================================================
// Wrong-turn "little maze" generator -- copied from level 20/24's own
// makeWrongRoom, with one addition: rollTrapType now has a 4th outcome,
// "portal" (level 23's flavor), alongside tiger/floor/empty.
// ============================================================================

function buildMaze() {
  const rooms = {};
  let wrongCounter = 0;
  const MAX_WRONG_DEPTH = 2;

  function makeRoom(id, hub, opts) {
    opts = opts || {};
    const r = {
      id, hub,
      isWrong: !!opts.isWrong,
      floors: { hub },
      hiddenKeys: [],
      exits: [],
      torches: diagonalTorches(hub),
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
    const exitA = { side: sideA, trigger: triggerFor(sideA, A.hub, lenA), toRoom: idB, toSpawn: spawnB, toSide: sideB };
    const exitB = { side: sideB, trigger: triggerFor(sideB, B.hub, lenB), toRoom: idA, toSpawn: spawnA, toSide: sideA };
    A.exits.push(exitA);
    B.exits.push(exitB);
    return { exitA, exitB };
  }

  function shuffledSides(sides) { return shuffled(sides); }

  function rollBranchCount() {
    const r = Math.random();
    if (r < 0.25) return 1;
    if (r < 0.65) return 2;
    return 3;
  }
  // 4-way roll -- tiger/floor/portal all roughly equal, "empty" (nowhere)
  // a bit less likely on the boosted (depth-0) roll, same shape the
  // original 3-way roll used.
  function rollTrapType(boostedOdds) {
    const roll = Math.random();
    if (boostedOdds) {
      if (roll < 0.32) return "tiger";
      if (roll < 0.64) return "floor";
      if (roll < 0.88) return "portal";
      return "empty";
    }
    if (roll < 0.25) return "tiger";
    if (roll < 0.5) return "floor";
    if (roll < 0.75) return "portal";
    return "empty";
  }
  function makeWrongRoom(parentId, side, depth) {
    depth = depth || 0;
    wrongCounter += 1;
    const id = "w" + wrongCounter;
    makeRoom(id, makeHub(WRONG_HUB_SIZE), { isWrong: true });
    connect(parentId, side, id, OPPOSITE[side]);
    const entrySide = OPPOSITE[side];
    const openSides = SIDES.filter((s) => s !== entrySide);
    // depth 0 only ever happens directly off room0 (every recursive call
    // below passes depth+1, and p1/p2/p3's own wrong turns start at depth
    // 1/2/3) -- so this is specifically "the very first room entered from
    // the starting room." That room must never be an instant trap with no
    // further choice: forcing deadEndChance to 0 here guarantees it's
    // always another branching room instead, offering a real (if still
    // ultimately wrong) path onward before any trap can appear.
    const deadEndChance = depth >= MAX_WRONG_DEPTH ? 1 : depth === 0 ? 0 : 0.55;
    if (Math.random() < deadEndChance) {
      rooms[id].trapType = rollTrapType(depth === 0);
      return id;
    }
    const branchCount = Math.min(openSides.length, rollBranchCount());
    shuffledSides(openSides).slice(0, branchCount).forEach((s) => makeWrongRoom(id, s, depth + 1));
    return id;
  }

  // --- room0 -> p1 -> p2 -> p3: the 4-room hum-coded chain ------------------
  makeRoom("room0", makeHub(MAIN_HUB_SIZE));
  rooms.room0.spawnPoint = { x: 450, y: 325 };
  {
    const correctSide0 = randChoice(SIDES);
    rooms.room0.correctSide = correctSide0;
    SIDES.filter((s) => s !== correctSide0).forEach((s) => makeWrongRoom("room0", s, 0));

    let prevId = "room0", prevSide = correctSide0, depth = 1;
    ["p1", "p2", "p3"].forEach((id) => {
      const entrySide = OPPOSITE[prevSide];
      makeRoom(id, makeHub(MAIN_HUB_SIZE));
      rooms[id].entrySide = entrySide;
      connect(prevId, prevSide, id, entrySide);
      const remaining = SIDES.filter((s) => s !== entrySide);
      const correctSide = randChoice(remaining);
      rooms[id].correctSide = correctSide;
      remaining.filter((s) => s !== correctSide).forEach((s) => makeWrongRoom(id, s, depth));
      prevId = id; prevSide = correctSide; depth += 1;
    });

    // --- minotaurRoom: level 24's Path-C room, reused as this level's own,
    // with a hidden wall the Minotaur's charge can break open. ------------
    const entrySide = OPPOSITE[prevSide];
    const hub = makeBigHub(560, 380);
    makeRoom("minotaurRoom", hub);
    const room = rooms.minotaurRoom;
    room.isMinotaurRoom = true;
    room.noFog = true;
    room.entrySide = entrySide;
    connect(prevId, prevSide, "minotaurRoom", entrySide);
    room.minotaurWaypoints = [
      { x: hub.x + 70, y: hub.y + 70 },
      { x: hub.x + hub.w - 70, y: hub.y + 70 },
      { x: hub.x + hub.w - 70, y: hub.y + hub.h - 70 },
      { x: hub.x + 70, y: hub.y + hub.h - 70 },
    ];

    // The other two non-entry sides are left with no floor rect at all --
    // genuinely solid walls, not merely invisible-but-walkable like this
    // project's usual hiddenKeys convention. Only hiddenPathSide ever gets
    // a corridor, and only once the Minotaur breaks it open.
    const candidateSides = SIDES.filter((s) => s !== entrySide);
    const hiddenPathSide = randChoice(candidateSides);
    room.hiddenPathSide = hiddenPathSide;

    const orbHub = makeBigHub(640, 460);
    makeRoom("orbRoom", orbHub);
    const orb = rooms.orbRoom;
    orb.isOrbRoom = true;
    orb.noFog = true;
    orb.escapeOrb = { x: orbHub.x + orbHub.w / 2, y: orbHub.y + orbHub.h / 2, r: 26 };

    // Built eagerly with the ordinary connect() helper (reusing all its
    // trigger/spawn math), then the corridor is stripped back OUT of
    // minotaurRoom alone -- orbRoom's own side is harmless to leave wired
    // up, since there's no way to reach it except through this very
    // connector. connect() always appends its new exit to the end of each
    // room's own exits array, so popping it right back off is exactly the
    // just-added one.
    // orbRoom's own entrance sits on the logical opposite of whichever wall
    // the charge actually broke through -- crash out minotaurRoom's north
    // wall, arrive through orbRoom's south wall, same "walk the same
    // direction across the transition" convention every other connect()
    // call in this project already follows (this one was hardcoded to
    // "S" regardless of hiddenPathSide, which only matched by coincidence
    // when hiddenPathSide happened to be "N").
    connect("minotaurRoom", hiddenPathSide, "orbRoom", OPPOSITE[hiddenPathSide]);
    const floorKey = "b_" + hiddenPathSide;
    const floorRect = room.floors[floorKey];
    delete room.floors[floorKey];
    const exit = room.exits.pop();

    const len = branchLength(hiddenPathSide, hub);
    const near = hubEdgePoint(hiddenPathSide, hub);
    const far = spawnFor(hiddenPathSide, hub, len);
    room.hiddenConnection = {
      floorKey, floorRect, exit,
      hintSegment: { x1: near.x, y1: near.y, x2: far.x, y2: far.y },
    };
  }

  return {
    start: rooms.room0.spawnPoint,
    playerR: 13,
    startRoomId: "room0",

    rooms,

    orbHaloColor: "rgba(90, 220, 140, 0.9)",
    floorLitMain: FLOOR_LIT_MAIN,
    floorLitWrong: FLOOR_LIT_WRONG,

    torchColor: { r: 255, g: 140, b: 60 },
  };
}

let MAZE = buildMaze();
