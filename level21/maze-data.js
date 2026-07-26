// Level 19 — "Sneak Past the Tiger". A genuinely different architecture
// from every level before it in this family: levels 15-18 all pre-build
// their ENTIRE room graph in one buildMaze() call, because they need to
// know the whole thing upfront (a correct path to light up, trap-type
// rolls gated by distance, etc). This level has no correct path at all —
// the corner lights every room shows (1-4, same visual language as level
// 18's cornerLights()) are purely decorative, meaning nothing, and the
// only thing that actually matters is a runtime counter game.js keeps of
// how many RIGHT turns the player has made (cumulative, not consecutive)
// while wandering. Since which room the player is standing in when that
// counter hits 3 depends entirely on which doors they happened to choose,
// there's no way to decide in advance which node of a pre-built tree
// should become the special no-lights encounter room — so instead this
// file generates the maze LAZILY, one room at a time, exactly when the
// player is about to step into it for the first time (see MAZE.ensureRoom
// below, called from game.js's checkExits()). A branching-heavy random
// tree that could rival a pre-built one in size would be computationally
// enormous if built all at once (even a modest branching factor compounds
// fast over many levels of depth); generating on demand means only the
// sliver the player actually explores ever gets built.
//
// Every room the player can reach independently rolls 1-4 ambient corner
// lights (ambientLights()) with zero correlation to whether that room is
// a dead end or a through-room — deliberately, so light presence/absence
// never becomes an accidental tell despite the fiction that they mean
// nothing. Each non-entry side of a normal room independently has a 78%
// chance of continuing into a fresh (also-lazy) room and a 22% chance of
// being a short, small, unlit-relative-to-nothing (still gets the normal
// ambient roll) dead-end alcove — biased hard toward "keep branching," so
// most junctions really are real 4-way intersections, matching the
// request that almost every path lead to another one.
"use strict";

const CANVAS_W = 900, CANVAS_H = 650;
const CORR_W = 70;
const OVERLAP = 35;
const EDGE_MARGIN = 30;
const TRIGGER_INSET = 40;
const SPAWN_INSET = 65;

const MAIN_HUB_SIZE = 100;
const DEAD_HUB_SIZE = 92;

const FLOOR_LIT_MAIN = "#2c3049";
const FLOOR_LIT_DEAD = "#24273a";

const BRANCH_CONTINUE_CHANCE = 0.78;

// The very first room generated off the starting room (room0 itself is
// generation #1) never rolls a real trap on any of its own dead ends --
// room0's OWN dead ends are unaffected by this (that's "the starting
// room," not "off" it), only the one the player reaches on their first
// step out of it.
const FIRST_ROOM_OFF_START_INDEX = 2;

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

const SIDES = ["N", "E", "S", "W"];
const OPPOSITE = { N: "S", S: "N", E: "W", W: "E" };

function randChoice(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}
function shuffledSides(sides) {
  const a = sides.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
  }
  return a;
}

// Corner positions clockwise from upper-left -- same shape as level 18's
// cornerPositions(), reused here purely for decoration (see ambientLights).
function cornerPositions(hub) {
  const inset = 6;
  return [
    { x: hub.x + inset, y: hub.y + inset },
    { x: hub.x + hub.w - inset, y: hub.y + inset },
    { x: hub.x + hub.w - inset, y: hub.y + hub.h - inset },
    { x: hub.x + inset, y: hub.y + hub.h - inset },
  ];
}
// 1-4 lights, meaningless -- unlike level 18, the count/position encodes
// nothing at all. Every room gets this roll (dead ends included), so
// light presence can never accidentally become a tell for room type.
function ambientLights(hub) {
  const count = 1 + Math.floor(Math.random() * 4);
  return cornerPositions(hub).slice(0, count);
}

// ============================================================================
// Lazy maze state — createMazeState() returns a fresh, empty-but-for-room0
// object with an ensureRoom() method game.js calls the moment the player is
// about to cross into a room that hasn't been generated yet. Rebuilt from
// scratch (via buildMaze()) on every death, exactly like every other level
// in this family reroll their whole graph -- here that just means throwing
// away everything generated so far and starting over at a fresh room0.
// ============================================================================

function buildMaze() {
  const rooms = {};
  let roomCounter = 0;
  let roomsGeneratedCount = 0; // counts hub rooms only (generateRoom calls), not dead-end alcoves -- see FIRST_ROOM_OFF_START_INDEX
  let bossPlaced = false; // true once the special no-lights/tiger room has been generated -- only ever one per life

  function newId() {
    roomCounter += 1;
    return "r" + roomCounter;
  }

  // A short, dead-end alcove off `parentRoom`'s `side` -- fully generated
  // immediately (never lazy, since it has nowhere further to go). Gets the
  // same ambient light roll as every other room and the smaller/darker
  // "off the main path" tint every level in this family already uses,
  // purely as a spatial read (small + dim = you've hit the end), which
  // never leaks any information about whether ambient lights meant
  // anything (they never do, everywhere, including here).
  //
  // Unless `noTrap` is set (used only for the boss room's own two dead
  // ends, which the level's own design keeps unconditionally safe) OR
  // this is the very first room generated off the starting room
  // (`FIRST_ROOM_OFF_START_INDEX` -- forced to "empty" unconditionally,
  // so the player's first step out of room0 is never an ambush), each
  // dead end rolls the same even three-way split every other level's
  // wrong/dead rooms use: 1/3 tiger, 1/3 floor-collapse, 1/3 genuinely
  // empty. Only `trapType` is set here -- matching this project's
  // established split (maze-data.js decides roles, game.js is the one
  // that actually calls `Tiger.spawn`) -- game.js creates and wakes the
  // dormant Tiger instance the moment the player first stands in a
  // `tiger`-role room, same "ambush" convention as levels 12/16-18's
  // dead-end tiger traps, and unrelated to the boss room's own
  // sneak-past-a-sleeping-tiger mechanic.
  function attachDeadEnd(parentRoom, side, noTrap) {
    const len = branchLength(side, parentRoom.hub);
    parentRoom.floors["b_" + side] = branchRect(side, len, parentRoom.hub);
    const trigger = triggerFor(side, parentRoom.hub, len);

    const id = newId();
    const hub = makeHub(DEAD_HUB_SIZE);
    const backSide = OPPOSITE[side];
    const backLen = branchLength(backSide, hub);
    const deadRoom = {
      id, hub, floors: { hub }, exits: [], isDeadEnd: true,
      torches: ambientLights(hub),
    };
    if (!noTrap) {
      if (roomsGeneratedCount === FIRST_ROOM_OFF_START_INDEX) {
        deadRoom.trapType = "empty";
      } else {
        const roll = Math.random();
        deadRoom.trapType = roll < 1 / 3 ? "tiger" : roll < 2 / 3 ? "floor" : "empty";
      }
    }
    deadRoom.floors["b_" + backSide] = branchRect(backSide, backLen, hub);
    const backTrigger = triggerFor(backSide, hub, backLen);
    const backSpawn = spawnFor(side, parentRoom.hub, len);
    deadRoom.exits.push({ side: backSide, trigger: backTrigger, toRoom: parentRoom.id, toSpawn: backSpawn, toSide: side });
    rooms[id] = deadRoom;

    const toSpawn = spawnFor(backSide, hub, backLen);
    parentRoom.exits.push({ side, trigger, toRoom: id, toSpawn, toSide: backSide });
  }

  // A branch that continues the maze but isn't generated yet -- `toRoom`
  // stays null until game.js's checkExits() actually needs it (the player
  // has crossed the trigger). Since every eventually-generated continuing
  // room uses the same fixed MAIN_HUB_SIZE hub, the far end's spawn point
  // can be computed right now without knowing the child's identity yet --
  // hub geometry is identical for any room of a given size, only WHICH
  // room it becomes (and what's further inside it) is still undecided.
  function attachPending(parentRoom, side) {
    const len = branchLength(side, parentRoom.hub);
    parentRoom.floors["b_" + side] = branchRect(side, len, parentRoom.hub);
    const trigger = triggerFor(side, parentRoom.hub, len);
    const backSide = OPPOSITE[side];
    const farHub = makeHub(MAIN_HUB_SIZE);
    const toSpawn = spawnFor(backSide, farHub, branchLength(backSide, farHub));
    parentRoom.exits.push({ side, trigger, toRoom: null, toSpawn, toSide: backSide, pending: true });
  }

  // The tiger room: a single straight-through corridor (entry on one side,
  // a real exit on the opposite side, matching every other level's
  // "corridor" rooms) with a sleeping tiger at its hub center. Unlike an
  // ordinary finalRoom, the escape orb does NOT sit in this room's own far
  // branch -- it's one room further, in a dedicated room just past the
  // tiger (attachFinalRoom below), so reaching the goal takes actually
  // leaving the tiger's own square behind, not just walking to its far
  // wall.
  function attachTigerRoom(bossRoom, side) {
    const len = branchLength(side, bossRoom.hub);
    bossRoom.floors["b_" + side] = branchRect(side, len, bossRoom.hub);
    const trigger = triggerFor(side, bossRoom.hub, len);

    const id = newId();
    const hub = makeHub(MAIN_HUB_SIZE);
    const entrySide = OPPOSITE[side];
    const farSide = OPPOSITE[entrySide]; // straight through, same direction of travel
    const entryLen = branchLength(entrySide, hub);
    const room = {
      id, hub, floors: { hub }, exits: [], isTigerRoom: true, entrySide,
      torches: ambientLights(hub), // the tiger's own square still has the normal ambient lights
    };
    room.floors["b_" + entrySide] = branchRect(entrySide, entryLen, hub);
    const entryTrigger = triggerFor(entrySide, hub, entryLen);
    const backSpawn = spawnFor(side, bossRoom.hub, len);
    room.exits.push({ side: entrySide, trigger: entryTrigger, toRoom: bossRoom.id, toSpawn: backSpawn, toSide: side });

    rooms[id] = room;
    const toSpawn = spawnFor(entrySide, hub, entryLen);
    bossRoom.exits.push({ side, trigger, toRoom: id, toSpawn, toSide: entrySide });

    attachFinalRoom(room, farSide);
  }

  // The escape orb's own room, connected straight through the tiger
  // room's far wall -- this level's actual finalRoom equivalent. A simple
  // entry-plus-orb-branch room, same shape every other level in this
  // family already uses for its own finalRoom, just one hop further out
  // than usual (past the tiger, not at its own far wall).
  function attachFinalRoom(tigerRoom, side) {
    const len = branchLength(side, tigerRoom.hub);
    tigerRoom.floors["b_" + side] = branchRect(side, len, tigerRoom.hub);
    const trigger = triggerFor(side, tigerRoom.hub, len);

    const id = newId();
    const hub = makeHub(MAIN_HUB_SIZE);
    const entrySide = OPPOSITE[side];
    const farSide = OPPOSITE[entrySide];
    const entryLen = branchLength(entrySide, hub);
    const room = {
      id, hub, floors: { hub }, exits: [], isFinalRoom: true,
      torches: ambientLights(hub),
    };
    room.floors["b_" + entrySide] = branchRect(entrySide, entryLen, hub);
    const entryTrigger = triggerFor(entrySide, hub, entryLen);
    const backSpawn = spawnFor(side, tigerRoom.hub, len);
    room.exits.push({ side: entrySide, trigger: entryTrigger, toRoom: tigerRoom.id, toSpawn: backSpawn, toSide: side });

    const farLen = branchLength(farSide, hub);
    room.floors["b_" + farSide] = branchRect(farSide, farLen, hub);
    const orbSpawn = spawnFor(farSide, hub, farLen);
    room.escapeOrb = { x: orbSpawn.x, y: orbSpawn.y, r: 26 };

    rooms[id] = room;
    const toSpawn = spawnFor(entrySide, hub, entryLen);
    tigerRoom.exits.push({ side, trigger, toRoom: id, toSpawn, toSide: entrySide });
  }

  // Fully generates the room reached by crossing `entrySide` into it
  // (i.e. entrySide is the side of the NEW room the player is entering
  // FROM -- the wall they just walked through). `forceBoss` is set by
  // game.js the moment its own right-turn counter clears the threshold
  // and no boss room has been placed yet this life.
  function generateRoom(entrySide, forceBoss) {
    roomsGeneratedCount += 1;
    const id = newId();
    const isBoss = !!forceBoss;
    const hub = makeHub(MAIN_HUB_SIZE);
    const room = { id, hub, floors: { hub }, exits: [], entrySide: entrySide || null, isBoss };

    if (entrySide) {
      const len = branchLength(entrySide, hub);
      room.floors["b_" + entrySide] = branchRect(entrySide, len, hub);
    }

    rooms[id] = room;

    if (isBoss) {
      bossPlaced = true;
      room.torches = []; // the one lightless room in the whole level
      const openSides = SIDES.filter((s) => s !== entrySide);
      const [dead1, dead2, tigerSide] = shuffledSides(openSides);
      attachDeadEnd(room, dead1, true); // noTrap -- the boss room's own two dead ends stay unconditionally safe
      attachDeadEnd(room, dead2, true);
      attachTigerRoom(room, tigerSide);
    } else {
      room.torches = ambientLights(hub);
      const openSides = entrySide ? SIDES.filter((s) => s !== entrySide) : SIDES;
      openSides.forEach((s) => {
        if (Math.random() < BRANCH_CONTINUE_CHANCE) attachPending(room, s);
        else attachDeadEnd(room, s);
      });
    }
    return room;
  }

  // Room 0: the start, a full 4-way hub (no entry side to exclude), always
  // an ordinary room (the boss room can never BE room0 -- you can't have
  // made 3 right turns before making any turns at all).
  generateRoom(null, false);

  return {
    rooms,
    startRoomId: "r1",
    start: { x: 450, y: 325 },
    playerR: 13,

    floorLitMain: FLOOR_LIT_MAIN,
    floorLitDead: FLOOR_LIT_DEAD,
    orbHaloColor: "rgba(120, 170, 255, 0.9)",

    // Called by game.js's checkExits() the instant the player crosses a
    // `pending` exit's trigger -- generates the room on the other side of
    // that specific door right now (never earlier, never for doors not
    // actually walked through), wiring the exit's `toRoom` in place so
    // future crossings of the same door are instant. `wantsBoss` is
    // game.js's own call (rightTurnCount >= 3 and no boss room yet).
    ensureRoom(exit, wantsBoss) {
      if (exit.toRoom) return rooms[exit.toRoom];
      const forceBoss = wantsBoss && !bossPlaced;
      const room = generateRoom(exit.toSide, forceBoss);
      exit.toRoom = room.id;
      exit.pending = false;
      return room;
    },
  };
}

let MAZE = buildMaze();
