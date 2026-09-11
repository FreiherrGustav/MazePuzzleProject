// Level 22 — "Four Corners" (level 17's room-chain architecture, with the
// torch mechanic replaced entirely). There is no inversion trick and no
// false-detour backtrack here -- the lights simply tell the truth, but via
// a code instead of a direction: each correct-path room's hub shows some
// number of the four corner lights, lit clockwise starting from the upper
// left (1 = upper-left only, 2 = + upper-right, 3 = + lower-right, 4 = all
// four), and the COUNT (not the position) is what encodes the exit:
// 1 = west, 2 = north, 3 = east, 4 = south. Every wrong room and room0's
// own blind first choice keep the plain diagonal (NW+SE) placement every
// other level in this family already uses for "no hint."
//
// New hazard, unrelated to the light code: corridor2 (the second-to-last
// room, a single straight pass-through same as level 17's) has its entire
// 100x100 hub square rendered as pure black void -- stepping off a narrow,
// completely invisible "bridge" strip crossing it is instant death, same
// comic fall sequence as the wrong-room floor-collapse trap. The bridge's
// lateral position rerolls every life along with the rest of the maze, so
// it can never be memorized by screen position across retries.
//
// Everything else -- wrong-room trap-type rolls (tiger/floor/empty), the
// two straight final corridors, the far-room escape orb, the race-tiger
// finale, reroll-on-death, no-fog-of-war in the final room -- is close to
// level 17's, with one deliberate departure: level 17 gates traps behind
// TRAP_MIN_DISTANCE (only reachable after 3 correct choices in a row)
// because its early junctions are where the player has to learn the
// inverted-torch rule safely. Level 18 has no such rule to learn --
// reading the light code is direct and truthful from room 1 onward -- so
// there's no equivalent reason to withhold traps from early wrong turns,
// and doing so anyway (an earlier version copied level 17's gate as-is)
// meant every trap in the maze sat behind room3/4/5, unreachable without
// already having solved 3 junctions correctly in a row, which combined
// with reroll-on-death made them effectively undiscoverable in practice.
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

// Half-width of the diagonal bridge band, measured perpendicular to its
// own centerline -- full width 60px, noticeably more generous than the
// old axis-aligned version's 32px, since finding and holding a diagonal
// line by feel alone is harder than holding a straight lateral lane.
const BRIDGE_HALF_WIDTH = 30;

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

// Diagonal (uninformative) torch placement -- level 11/12/17's default,
// reused here for the blind first room and every wrong room.
function diagonalTorches(hub) {
  const inset = 6;
  return [
    { x: hub.x + inset, y: hub.y + inset },
    { x: hub.x + hub.w - inset, y: hub.y + hub.h - inset },
  ];
}

// The four corner-light positions, clockwise from the upper left. Reused
// both for the light-code display below and, indirectly, in game.js's
// documentation of the mapping.
function cornerPositions(hub) {
  const inset = 6;
  return [
    { x: hub.x + inset, y: hub.y + inset },                       // upper-left
    { x: hub.x + hub.w - inset, y: hub.y + inset },                // upper-right
    { x: hub.x + hub.w - inset, y: hub.y + hub.h - inset },        // lower-right
    { x: hub.x + inset, y: hub.y + hub.h - inset },                // lower-left
  ];
}

// The light CODE, not a pointer: `count` of the four corners light up (in
// clockwise order starting upper-left), and the count itself -- not which
// corners -- is what a player has to read. See DIRECTION_FOR_LIGHT_COUNT.
function cornerLights(hub, count) {
  return cornerPositions(hub).slice(0, count);
}

const SIDES = ["N", "E", "S", "W"];
const OPPOSITE = { N: "S", S: "N", E: "W", W: "E" };

// The fixed code: 1 light = west, 2 = north, 3 = east, 4 = south. Exposed
// on the maze object so game.js/DESIGN.md never have to duplicate it.
const DIRECTION_FOR_LIGHT_COUNT = { 1: "W", 2: "N", 3: "E", 4: "S" };
const LIGHT_COUNT_FOR_DIRECTION = { W: 1, N: 2, E: 3, S: 4 };

function randChoice(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

// ============================================================================
// Room graph — wrapped in buildMaze() so game.js can reroll a fresh random
// topology (and fresh trap-type/bridge assignments) on every death, not
// just once per page load. Same contract as level 17's.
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
  // `distance` (how many correct choices from room0 this wrong branch's
  // PARENT sits at) is still threaded through for parity with level 17's
  // signature, but level 18 doesn't gate traps by it -- unlike level 17,
  // there's no inverted rule the player needs a trap-free window to learn
  // safely, so withholding traps from early wrong turns just meant every
  // trap in the maze sat behind room3/4/5, unreachable without already
  // solving 3 junctions correctly in a row (undiscoverable in practice,
  // especially combined with reroll-on-death). TRAP_MIN_DISTANCE stays at
  // 0 so every wrong-turn leaf, from room0's onward, is trap-eligible.
  const TRAP_MIN_DISTANCE = 0;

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

  // --- Room 0: blind first choice, all four sides open ---------------------
  makeRoom("room0", MAIN_HUB_SIZE);
  rooms.room0.spawnPoint = { x: 450, y: 325 };
  const correct0 = randChoice(SIDES);
  SIDES.filter((s) => s !== correct0).forEach((s) => makeWrongRoom("room0", s, 0));

  // --- Rooms 1-5: each shows its own correct exit via the light code -------
  let prevId = "room0", prevSide = correct0;
  for (let i = 1; i <= 5; i++) {
    const id = "room" + i;
    const entrySide = OPPOSITE[prevSide];
    makeRoom(id, MAIN_HUB_SIZE);
    connect(prevId, prevSide, id, entrySide);

    const remaining = SIDES.filter((s) => s !== entrySide);
    const correctSide = randChoice(remaining);
    rooms[id].correctSide = correctSide;
    rooms[id].torches = cornerLights(rooms[id].hub, LIGHT_COUNT_FOR_DIRECTION[correctSide]);
    remaining.filter((s) => s !== correctSide).forEach((s) => makeWrongRoom(id, s, i));

    prevId = id;
    prevSide = correctSide;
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

  // --- corridor2's void: the whole hub reads as pure black, crossable only
  // via a narrow (and completely invisible) bridge strip. `floors.hub` AND
  // `floors.b_*` stay exactly as connect() built them -- full 35px overlap,
  // identical to every other room in the game -- so collision never has a
  // seam to fall into. (An earlier version trimmed the branch rects back to
  // stop exactly at the hub's edge for a cleaner-looking void; that broke
  // movement, since it opened up a real dead zone: for player-radius margin
  // at the trimmed boundary, neither the shortened branch nor the hub
  // satisfied `isInsideAnyFloor`'s margin check for a ~2*playerR-wide band
  // straddling the seam, so `resolveFloor` kept snapping the player back to
  // whichever rect's clamped edge was nearest instead of letting them walk
  // through -- reported as "can't fall in, can't cross the bridge," which
  // was really "can't even get near either one.") The clean-void look is
  // achieved purely on the RENDER side instead -- see `room.voidDrawRects`
  // below and game.js's drawFloors, which draws those pre-cropped rects in
  // place of the room's real (overlapping) b_* floors for corridor2 only,
  // and skips `hub` entirely, same convention every hiddenFloorKeys level
  // already uses. This only affects how corridor2 is DRAWN -- the
  // `floors` object collision resolveFloor() actually reads from is
  // untouched.
  {
    const room = rooms.corridor2;
    room.isVoid = true;
    // room.torches is left at its makeRoom() default (diagonalTorches --
    // the same NW+SE placement every wrong room and room0 already use for
    // "no hint") rather than overridden -- the two lights double as the
    // bridge's own visible endpoints (see room.bridge below), so the
    // corners the player already knows to look for ARE where the safe
    // crossing actually is.

    function croppedToEdge(side) {
      const r = room.floors["b_" + side];
      const copy = { x: r.x, y: r.y, w: r.w, h: r.h };
      if (side === "N") { copy.h -= OVERLAP; }
      else if (side === "S") { copy.y += OVERLAP; copy.h -= OVERLAP; }
      else if (side === "E") { copy.x += OVERLAP; copy.w -= OVERLAP; }
      else { copy.w -= OVERLAP; } // W
      return copy;
    }
    room.voidDrawRects = {
      ["b_" + finalEntrySide]: croppedToEdge(finalEntrySide),
      ["b_" + corridorDir]: croppedToEdge(corridorDir),
    };

    // The bridge itself: a straight diagonal band running corner-to-corner
    // between the room's own two lights (NW and SE, same points
    // diagonalTorches() places) -- stored as a line SEGMENT plus a half-
    // width rather than an axis-aligned rect, since this engine's
    // collision system (Engine.resolveFloor/isInsideRect) only knows
    // plain rects and a rotated one isn't expressible that way. game.js's
    // fall check instead measures point-to-segment distance each frame
    // (see distToSegment/sideOfSegment there) -- movement itself is never
    // blocked either way, since `floors.hub` still covers the entire
    // square, exactly like the rest of this room's floors.
    const corners = cornerPositions(room.hub); // [NW, NE, SE, SW]
    room.bridge = {
      x1: corners[0].x, y1: corners[0].y,
      x2: corners[2].x, y2: corners[2].y,
      halfWidth: BRIDGE_HALF_WIDTH,
    };
  }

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

    tigerSpeedMult: 1.4, // trap tigers (guaranteed catch via exit-blocking)
    finalTigerSpeedMult: 1.4, // finale tiger (beatable -- see game.js, no exit-blocking here)
  };
}

// Reassigned by game.js's resetAfterDeath() on every death -- topology,
// trap-type assignments, and the void bridge's position all reroll each
// time (same as level 17).
let MAZE = buildMaze();
