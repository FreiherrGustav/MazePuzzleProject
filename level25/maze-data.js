// Level 25 — "The Minotaur's Maze". Combines the room-chain architecture
// (levels 18-23) with the Atmosphere Factory puzzle (level 15) and the
// room+rocks hidden-branch/collapse-timer family (level 12), all hanging
// off one shared starting hub.
//
// room0 is the only room in the whole level with all four corner lights
// lit at once (every other room's light state means something specific;
// this one just marks "the choice point"). Its four sides lead to four
// independent paths, each a normal 3-room (or, for the factory approach,
// 4-room) light-coded chain -- reusing this project's existing room-chain
// conventions verbatim:
//   - Path A ("count" mode): level 20's light-COUNT code (1=W,2=N,3=E,4=S).
//     Terminates in a dead end that, after a 2s dwell, reveals a color
//     (borrowed from level 15's Atmosphere Factory palette) via drifting
//     mist -- see level16/game.js's drawMist for the technique this reuses.
//   - Path B ("direct" mode): level 18's pointing-torches code (two lights
//     flank the correct exit directly). Terminates in a dead end that,
//     after a 2s dwell, reveals a Roman numeral I-X (level 12/15's ring
//     numbering).
//   - Path C ("inverted" mode): level 19's inverted pointing-torches code
//     (two lights flank a side, the correct exit is the OPPOSITE side --
//     restricted to a left/right turn, same as level 19, so "straight
//     ahead" is never the false read). Terminates in a large, fog-free
//     room with a patrolling Minotaur (shared/minotaur.js) and several
//     hidden decoy wall-paths that lead nowhere.
//   - Path D ("factory approach"): four rooms with torches placed at
//     random corners purely for decoration (no code to read -- every exit
//     is equally valid, wrong turns are plain, trap-free dead ends, same
//     as the other paths' wrong turns MINUS the trap roll), ending in a
//     plain dead end with one hidden path into the Atmosphere Factory room.
//
// The Atmosphere Factory room is level 15's ten-hidden-room ring plus its
// ten-tile floor grid, repurposed: instead of stepping all ten tiles in a
// full secret sequence, the room's own north exit is an electrified door
// (level 15's wallBlock/wallContactZone pattern) gated on three
// independently-earned conditions instead of one puzzle:
//   1. Stepping the ONE tile matching Path A's revealed color.
//   2. Pressing the ONE hidden-ring button matching Path B's revealed
//      numeral -- the other nine keep level 12's usual button-role
//      assortment (falseCollapse/death/tiger + the timed collapse race),
//      but this one specific button never starts that timer at all.
//   3. Having triggered the Minotaur's "hello" in Path C's room.
// Beyond the door: a second large, fog-free room with the escape orb and
// the same Minotaur (relocated), which plays its escape-cue line once the
// player has walked far enough in.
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

function diagonalTorches(hub) {
  const inset = 6;
  return [
    { x: hub.x + inset, y: hub.y + inset },
    { x: hub.x + hub.w - inset, y: hub.y + hub.h - inset },
  ];
}
function cornerPositions(hub) {
  const inset = 6;
  return [
    { x: hub.x + inset, y: hub.y + inset },
    { x: hub.x + hub.w - inset, y: hub.y + inset },
    { x: hub.x + hub.w - inset, y: hub.y + hub.h - inset },
    { x: hub.x + inset, y: hub.y + hub.h - inset },
  ];
}
function cornerLights(hub, count) {
  return cornerPositions(hub).slice(0, count);
}
// Random (uncoded) corner subset -- Path D's "lights randomly placed"
// decoration. Deliberately never returns all 4 (that look is room0's own
// reserved signature) and doesn't follow the clockwise count-code order,
// so it can't be misread as Path A's light-count convention.
function randomTorches(hub) {
  const corners = cornerPositions(hub);
  for (let i = corners.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = corners[i]; corners[i] = corners[j]; corners[j] = t;
  }
  return corners.slice(0, 1 + Math.floor(Math.random() * 3)); // 1-3
}
function pointingTorches(hub, side) {
  const inset = 6;
  if (side === "N") return [{ x: hub.x + inset, y: hub.y + inset }, { x: hub.x + hub.w - inset, y: hub.y + inset }];
  if (side === "S") return [{ x: hub.x + inset, y: hub.y + hub.h - inset }, { x: hub.x + hub.w - inset, y: hub.y + hub.h - inset }];
  if (side === "E") return [{ x: hub.x + hub.w - inset, y: hub.y + inset }, { x: hub.x + hub.w - inset, y: hub.y + hub.h - inset }];
  return [{ x: hub.x + inset, y: hub.y + inset }, { x: hub.x + inset, y: hub.y + hub.h - inset }]; // W
}

const SIDES = ["N", "E", "S", "W"];
const OPPOSITE = { N: "S", S: "N", E: "W", W: "E" };
const DIRECTION_FOR_LIGHT_COUNT = { 1: "W", 2: "N", 3: "E", 4: "S" };
const LIGHT_COUNT_FOR_DIRECTION = { W: 1, N: 2, E: 3, S: 4 };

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
// Atmosphere Factory constants -- geometry copied verbatim from level 15
// (same ROOM rect, same ring generator, same palette/tile grid), since its
// horizontal center (450) already matches this file's own hub convention,
// letting the generic branchRect/connect() below wire straight into it.
// ============================================================================

const FACTORY_ROOM = { x: 250, y: 125, w: 400, h: 260 };

function hiddenRoomsList() {
  const BRANCH_DEPTH = 110, OVERLAP2 = 40, CORRIDOR_W = 70, BUTTON_INSET = 24;
  const R = FACTORY_ROOM;
  function top(x, numeral) {
    return {
      numeral, side: "top",
      floor: { x: x - CORRIDOR_W / 2, y: R.y - BRANCH_DEPTH, w: CORRIDOR_W, h: BRANCH_DEPTH + OVERLAP2 },
      button: { x, y: R.y - BRANCH_DEPTH + BUTTON_INSET, r: 24 },
      roomMouth: { x, y: R.y + OVERLAP2 - BUTTON_INSET },
      numeralPos: { x, y: R.y + 25 },
    };
  }
  function bottom(x, numeral) {
    return {
      numeral, side: "bottom",
      floor: { x: x - CORRIDOR_W / 2, y: R.y + R.h - OVERLAP2, w: CORRIDOR_W, h: BRANCH_DEPTH + OVERLAP2 },
      button: { x, y: R.y + R.h + BRANCH_DEPTH - BUTTON_INSET, r: 24 },
      roomMouth: { x, y: R.y + R.h - OVERLAP2 + BUTTON_INSET },
      numeralPos: { x, y: R.y + R.h - 25 },
    };
  }
  function left(y, numeral) {
    return {
      numeral, side: "left",
      floor: { x: R.x - BRANCH_DEPTH, y: y - CORRIDOR_W / 2, w: BRANCH_DEPTH + OVERLAP2, h: CORRIDOR_W },
      button: { x: R.x - BRANCH_DEPTH + BUTTON_INSET, y, r: 24 },
      roomMouth: { x: R.x + OVERLAP2 - BUTTON_INSET, y },
      numeralPos: { x: R.x + 25, y },
    };
  }
  function right(y, numeral) {
    return {
      numeral, side: "right",
      floor: { x: R.x + R.w - OVERLAP2, y: y - CORRIDOR_W / 2, w: BRANCH_DEPTH + OVERLAP2, h: CORRIDOR_W },
      button: { x: R.x + R.w + BRANCH_DEPTH - BUTTON_INSET, y, r: 24 },
      roomMouth: { x: R.x + R.w - OVERLAP2 + BUTTON_INSET, y },
      numeralPos: { x: R.x + R.w - 25, y },
    };
  }
  return [
    top(320, "I"), top(580, "II"),
    right(155, "III"), right(255, "IV"), right(355, "V"),
    bottom(580, "VI"), bottom(320, "VII"),
    left(355, "VIII"), left(255, "IX"), left(155, "X"),
  ];
}

const COLOR_PALETTE = [
  { name: "red", hex: "#e5484d" }, { name: "orange", hex: "#f5a623" },
  { name: "yellow", hex: "#f2d94e" }, { name: "green", hex: "#3ecf6c" },
  { name: "teal", hex: "#22c7c7" }, { name: "blue", hex: "#4c8dff" },
  { name: "violet", hex: "#9b6bf2" }, { name: "magenta", hex: "#e964c6" },
  { name: "brown", hex: "#b5651d" }, { name: "white", hex: "#f0f0f0" },
];

const TILE_R = 18;
function tileGrid() {
  const cols = [300, 375, 450, 525, 600];
  const rows = [195, 315];
  const tiles = [];
  let i = 0;
  rows.forEach((y) => { cols.forEach((x) => { tiles.push({ x, y, r: TILE_R, colorIndex: i }); i++; }); });
  return tiles;
}
const TILES = tileGrid();

const FACTORY_DOOR_BLOCK = { x: 415, y: 121, w: 70, h: 8 };
const FACTORY_DOOR_CONTACT = { x: 403, y: 113, w: 94, h: 24 };

// ============================================================================
// Wrong-turn "little maze" generator -- copied from level 20's makeWrongRoom,
// shared by Paths A/B/C (the three that "borrow puzzle mechanics from
// earlier mazes," including their trap consequences).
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
  function rollTrapType(boostedOdds) {
    const roll = Math.random();
    if (boostedOdds) return roll < 0.45 ? "tiger" : roll < 0.9 ? "floor" : "empty";
    return roll < 1 / 3 ? "tiger" : roll < 2 / 3 ? "floor" : "empty";
  }
  function makeWrongRoom(parentId, side, depth) {
    depth = depth || 0;
    wrongCounter += 1;
    const id = "w" + wrongCounter;
    makeRoom(id, makeHub(WRONG_HUB_SIZE), { isWrong: true });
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

  // Path D's own (trap-free) plain dead end -- "4 exits through any path
  // will take you to a regular dead end."
  function makePlainDeadEnd(parentId, side) {
    wrongCounter += 1;
    const id = "pd" + wrongCounter;
    makeRoom(id, makeHub(WRONG_HUB_SIZE), { isWrong: true });
    connect(parentId, side, id, OPPOSITE[side]);
    return id;
  }

  // --- room0: the only four-corner-lit room, four independent paths -------
  makeRoom("room0", makeHub(MAIN_HUB_SIZE));
  rooms.room0.spawnPoint = { x: 450, y: 325 };
  rooms.room0.torches = cornerLights(rooms.room0.hub, 4);
  const [sideA, sideB, sideC, sideD] = shuffled(SIDES);

  // --- generic light-coded chain builder, shared by Paths A/B/C -----------
  function buildChain(startSide, chainLen, prefix, torchMode) {
    let prevId = "room0", prevSide = startSide;
    for (let i = 1; i <= chainLen; i++) {
      const id = prefix + i;
      const entrySide = OPPOSITE[prevSide];
      makeRoom(id, makeHub(MAIN_HUB_SIZE));
      connect(prevId, prevSide, id, entrySide);
      const remaining = SIDES.filter((s) => s !== entrySide);
      let correctSide;
      if (torchMode === "count") {
        correctSide = randChoice(remaining);
        rooms[id].torches = cornerLights(rooms[id].hub, LIGHT_COUNT_FOR_DIRECTION[correctSide]);
      } else if (torchMode === "direct") {
        correctSide = randChoice(remaining);
        rooms[id].torches = pointingTorches(rooms[id].hub, correctSide);
      } else { // "inverted" -- never indicates "straight ahead" (see level 19's own note)
        const indicatedPool = remaining.filter((s) => s !== OPPOSITE[entrySide]);
        const indicatedSide = randChoice(indicatedPool);
        correctSide = OPPOSITE[indicatedSide];
        rooms[id].torches = pointingTorches(rooms[id].hub, indicatedSide);
      }
      rooms[id].correctSide = correctSide;
      remaining.filter((s) => s !== correctSide).forEach((s) => makeWrongRoom(id, s, i - 1));
      prevId = id; prevSide = correctSide;
    }
    return { prevId, prevSide };
  }

  // --- Path A: light-count code -> color-reveal dead end -------------------
  {
    const { prevId, prevSide } = buildChain(sideA, 3, "a", "count");
    const entrySide = OPPOSITE[prevSide];
    makeRoom("colorRoom", makeHub(WRONG_HUB_SIZE));
    connect(prevId, prevSide, "colorRoom", entrySide);
    rooms.colorRoom.isColorRoom = true;
  }

  // --- Path B: direct pointing-torches code -> numeral-reveal dead end -----
  {
    const { prevId, prevSide } = buildChain(sideB, 3, "b", "direct");
    const entrySide = OPPOSITE[prevSide];
    makeRoom("numeralRoom", makeHub(WRONG_HUB_SIZE));
    connect(prevId, prevSide, "numeralRoom", entrySide);
    rooms.numeralRoom.isNumeralRoom = true;
  }

  // --- Path C: inverted pointing-torches code -> Minotaur's room -----------
  {
    const { prevId, prevSide } = buildChain(sideC, 3, "c", "inverted");
    const entrySide = OPPOSITE[prevSide];
    // Sized to leave real margin (~100px) on every side for the decoy
    // corridors below -- the earlier, larger hub left barely 65px before
    // the canvas edge, only enough for a token stub, not an actual
    // time-waster to wander down.
    const hub = makeBigHub(560, 380);
    makeRoom("minotaurRoom", hub);
    connect(prevId, prevSide, "minotaurRoom", entrySide);
    const room = rooms.minotaurRoom;
    room.isMinotaurRoom = true;
    room.noFog = true;
    room.minotaurWaypoints = [
      { x: hub.x + 70, y: hub.y + 70 },
      { x: hub.x + hub.w - 70, y: hub.y + 70 },
      { x: hub.x + hub.w - 70, y: hub.y + hub.h - 70 },
      { x: hub.x + 70, y: hub.y + hub.h - 70 },
    ];
    // Hidden decoy wall-paths that go nowhere -- one invisible (drawn as
    // pure black, per this project's own hiddenFloorKeys convention) corridor
    // poking out from each of the room's three non-entry walls (the entry
    // wall is skipped so a decoy can never be mistaken for the way in).
    // Deep enough (85px, close to the canvas-edge budget every side has)
    // and wide enough (72px, room-corridor width rather than a narrow
    // crack) that walking blindly into the dark along a wall has a real
    // chance of finding one -- the "time-waster" is discovering it exists
    // and then walking all the way down before finding out it's nothing.
    const stubSides = SIDES.filter((s) => s !== entrySide);
    stubSides.forEach((s, i) => {
      const key = "decoy" + i;
      const depth = 85, width = 72;
      let rect;
      if (s === "N") rect = { x: hub.x + hub.w * 0.3, y: hub.y - depth, w: width, h: depth + 10 };
      else if (s === "S") rect = { x: hub.x + hub.w * 0.6, y: hub.y + hub.h - 10, w: width, h: depth + 10 };
      else if (s === "E") rect = { x: hub.x + hub.w - 10, y: hub.y + hub.h * 0.4, w: depth + 10, h: width };
      else rect = { x: hub.x - depth, y: hub.y + hub.h * 0.55, w: depth + 10, h: width };
      room.floors[key] = rect;
      room.hiddenKeys.push(key);
    });
  }

  // --- Path D: decorative (uncoded) lights -> factory-approach dead end ---
  {
    let prevId = "room0", prevSide = sideD;
    for (let i = 1; i <= 4; i++) {
      const id = "d" + i;
      const entrySide = OPPOSITE[prevSide];
      makeRoom(id, makeHub(MAIN_HUB_SIZE));
      connect(prevId, prevSide, id, entrySide);
      const remaining = SIDES.filter((s) => s !== entrySide);
      const forwardSide = randChoice(remaining);
      rooms[id].torches = randomTorches(rooms[id].hub);
      remaining.filter((s) => s !== forwardSide).forEach((s) => makePlainDeadEnd(id, s));
      prevId = id; prevSide = forwardSide;
    }
    const entrySideEnd = OPPOSITE[prevSide];
    makeRoom("deadEndD", makeHub(WRONG_HUB_SIZE));
    connect(prevId, prevSide, "deadEndD", entrySideEnd);
    rooms.deadEndD.torches = randomTorches(rooms.deadEndD.hub);

    // The hidden path onward to the Atmosphere Factory room -- invisible
    // (drawn as pure black, same hiddenFloorKeys convention as the decoys
    // above and every other secret-wall/crack in this project), continuing
    // straight ahead through the wall opposite the dead end's own entry
    // (FACTORY_ROOM's own horizontal center is already 450, so the generic
    // branchRect/connect() machinery wires in cleanly here exactly as it
    // does for every other room). Large (standard 70px corridor width) so
    // it's easy to walk through once found, even though finding it still
    // means walking into the dark.
    const exitSideD = OPPOSITE[entrySideEnd];
    makeRoom("factoryRoom", FACTORY_ROOM);
    const { exitA: toFactoryExit } = connect("deadEndD", exitSideD, "factoryRoom", "S");
    rooms.deadEndD.hiddenKeys.push("b_" + exitSideD);
    void toFactoryExit;

    const factory = rooms.factoryRoom;
    factory.isFactory = true;
    factory.hiddenRooms = hiddenRoomsList();
    factory.tiles = TILES;
    factory.hiddenRooms.forEach((r, i) => {
      const key = "hidden" + i;
      factory.floors[key] = r.floor;
      factory.hiddenKeys.push(key);
    });

    const numeralHintIndex = Math.floor(Math.random() * factory.hiddenRooms.length);
    const colorHintIndex = Math.floor(Math.random() * COLOR_PALETTE.length);
    const buttonRoles = new Array(factory.hiddenRooms.length).fill("death");
    buttonRoles[numeralHintIndex] = "correct";
    {
      const remaining = [];
      for (let i = 0; i < factory.hiddenRooms.length; i++) if (i !== numeralHintIndex) remaining.push(i);
      const shuffledRemaining = shuffled(remaining);
      shuffledRemaining.slice(0, 6).forEach((i) => { buttonRoles[i] = "falseCollapse"; });
      shuffledRemaining.slice(6, 8).forEach((i) => { buttonRoles[i] = "death"; });
      buttonRoles[shuffledRemaining[8]] = "tiger";
    }
    factory.numeralHintIndex = numeralHintIndex;
    factory.colorHintIndex = colorHintIndex;
    factory.buttonRoles = buttonRoles;
    factory.wallBlock = FACTORY_DOOR_BLOCK;
    factory.wallContactZone = FACTORY_DOOR_CONTACT;

    // --- The Escape Room, beyond the electrified door -----------------------
    const escHub = makeBigHub(640, 460);
    makeRoom("escapeRoom", escHub);
    const { exitA: doorExit } = connect("factoryRoom", "N", "escapeRoom", "S");
    doorExit.gated = true; // game.js: only crossable once the 3-condition door is unlocked
    const esc = rooms.escapeRoom;
    esc.isEscapeRoom = true;
    esc.noFog = true;
    esc.escapeOrb = { x: escHub.x + escHub.w / 2, y: escHub.y + escHub.h / 2, r: 26 };
    esc.minotaurWaypoints = [
      { x: escHub.x + 90, y: escHub.y + escHub.h - 90 },
      { x: escHub.x + escHub.w - 90, y: escHub.y + escHub.h - 90 },
      { x: escHub.x + escHub.w / 2, y: escHub.y + 90 },
    ];
    esc.deepTriggerY = escHub.y + escHub.h * 0.45; // "walked far enough in"
  }

  return {
    start: rooms.room0.spawnPoint,
    playerR: 13,
    startRoomId: "room0",

    rooms,

    orbHaloColor: "rgba(90, 220, 140, 0.9)",
    floorLitMain: FLOOR_LIT_MAIN,
    floorLitWrong: FLOOR_LIT_WRONG,

    colorPalette: COLOR_PALETTE,
    tiles: TILES,

    torchColor: { r: 255, g: 140, b: 60 },
  };
}

let MAZE = buildMaze();
