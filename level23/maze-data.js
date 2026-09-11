// Level 23 — "Hold Still, Then Run". Same lazy-generation room-chain
// architecture as level 19 (rooms are ordinary 4-way hubs -- entry plus up
// to 3 further branches -- generated one at a time, exactly when the
// player is about to step into a not-yet-built one, via MAZE.ensureRoom).
// Every room's corner lights are ambient/meaningless (level 19's own
// cornerPositions/ambientLights, reused verbatim) EXCEPT room0, the very
// first room, which keeps the plain 2-torch NW+SE diagonal placement every
// non-decorated room in this project defaults to -- "their usual diagonal
// position," per the request, is literally that default.
//
// New mechanic, layered on top of level 19's shape: starting with the 4th
// room generated (`roomsGeneratedCount`), exactly one branch gets a locked
// exit -- the corridor itself renders completely normally (full length,
// same floor color, no lock icon anywhere: "not visibly so"), but its
// `exit.locked` flag keeps checkExits() (game.js) from ever firing that
// specific transition, so walking all the way down it just stops the
// player at the corridor's own natural end, same as any ordinary dead
// end would. The only way through is standing motionless for
// `UNLOCK_HOLD_TIME` seconds anywhere in that room, which flips every
// currently-locked exit in it back open (see game.js's stillTimer).
//
// The 4th room's lock is guaranteed and is *the* solution branch: its
// locked exit is wired, eagerly and non-lazily (this project's own
// "buildMaze() already knows exactly what belongs here, so don't bother
// deferring it" convention -- see level 19's attachTigerRoom/
// attachFinalRoom, copied below almost verbatim), straight to a fixed
// 3-room tail: one empty pass-through corridor, then a room with a
// sleeping tiger the player has to RUN through (the opposite of level 19's
// sneak mechanic -- see game.js for the wake condition), then the escape
// orb's own room. The 4th room's other two branches are ordinary,
// never locked, and lead nowhere special -- finding the lock and waiting
// it out is what actually matters, not guessing correctly among three
// doors.
//
// If the player ever leaves a room while one of its exits is STILL locked
// (backing out through a different door rather than waiting it out), that
// sets `state.lockDebtActive` (game.js) for the rest of the life -- from
// then on, every newly generated room independently has a 33% chance of
// also getting a locked exit (on a random one of its own continuing
// branches, never a dead-end alcove -- a lock has to guard something
// worth waiting for). These later locks are pure friction, never
// solution-bearing: the 4th room's own branch is the only one the fixed
// tail is ever wired behind, so ignoring a later lock and pushing on some
// other way never actually costs the player the win, just a possible
// detour back to deal with it.
//
// Every room also now gets a real exit back through its own `entrySide`
// (`opts.parentRoomId`, threaded through from game.js's checkExits(),
// which already knows which room it's leaving FROM at the moment it
// calls ensureRoom on a fresh exit) -- earlier versions never wired this,
// which meant leaving a room via any door immediately made every OTHER
// door in it permanently unreachable, including the 4th room's own lock
// if the player happened to wander off before finding or waiting it out.
// Reported as "the locked door always seems to be behind me" -- not
// actually a bias in which side gets picked (verified empirically: the
// locked side and the room's own entrySide never coincide, and both are
// uniformly distributed across many trials), but the real consequence of
// there being no way back once you'd committed to a wrong door. A genuine
// two-way connection fixes that at the source. Note this does NOT make
// entrySide itself eligible to be the 4th room's lock -- that side is
// always spoken for by the connection back to the room the player just
// came from, same as any of this project's other room-chain levels; the
// lock is still drawn from the OTHER three (openSides), same as before.
//
// The 4th room also now remembers which of its three non-entry sides is
// the real lock (`room.puzzleLockSide`) even after that exit's `locked`
// flag flips to false -- see game.js's own "leaving via any other door
// re-arms it" rule, the literal "consider the puzzle restarted" request.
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

// Which newly-generated room is guaranteed to carry the one true locked
// door (the solution branch); every room after it may roll a friction
// lock instead, once lock debt is active.
const LOCK_ROOM_INDEX = 4;
const LOCK_DEBT_CHANCE = 1 / 3;
const UNLOCK_HOLD_TIME = 5.0; // seconds motionless to spring any locked exit(s) in the current room

// The very first room generated off the starting room (room0 itself is
// generation #1) never rolls a real trap on any of its own dead ends --
// same rule now shared across every level in this lazy-generation family.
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

// Corner positions clockwise from upper-left -- identical to level 18/19's
// own cornerPositions.
function cornerPositions(hub) {
  const inset = 6;
  return [
    { x: hub.x + inset, y: hub.y + inset },
    { x: hub.x + hub.w - inset, y: hub.y + inset },
    { x: hub.x + hub.w - inset, y: hub.y + hub.h - inset },
    { x: hub.x + inset, y: hub.y + hub.h - inset },
  ];
}
// 1-4 lights, meaningless -- same as level 19's ambientLights, used for
// every room except room0.
function ambientLights(hub) {
  const count = 1 + Math.floor(Math.random() * 4);
  return cornerPositions(hub).slice(0, count);
}
// The plain "no hint" 2-light diagonal every other undecorated room in
// this project defaults to -- room0's own "usual diagonal position."
function diagonalTorches(hub) {
  const inset = 6;
  return [
    { x: hub.x + inset, y: hub.y + inset },
    { x: hub.x + hub.w - inset, y: hub.y + hub.h - inset },
  ];
}

// ============================================================================
// Lazy maze state — same createMazeState()/ensureRoom() shape as level 19.
// ============================================================================

function buildMaze() {
  const rooms = {};
  let roomCounter = 0;
  let roomsGeneratedCount = 0;
  let solutionPlaced = false;

  function newId() {
    roomCounter += 1;
    return "r" + roomCounter;
  }

  // A short, dead-end alcove off `parentRoom`'s `side` -- built immediately
  // (never lazy, since it has nowhere further to go). Same even three-way
  // trapType split every other level's dead/wrong rooms use, EXCEPT the
  // very first room generated off the starting room (`FIRST_ROOM_OFF_
  // START_INDEX`), whose dead ends are always forced "empty" -- the
  // player's first step out of room0 should never be an ambush. Never
  // eligible for a lock either way -- a lock has to guard a branch worth
  // waiting for.
  function attachDeadEnd(parentRoom, side) {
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
    if (roomsGeneratedCount === FIRST_ROOM_OFF_START_INDEX) {
      deadRoom.trapType = "empty";
    } else {
      const roll = Math.random();
      deadRoom.trapType = roll < 1 / 3 ? "tiger" : roll < 2 / 3 ? "floor" : "empty";
    }
    deadRoom.floors["b_" + backSide] = branchRect(backSide, backLen, hub);
    const backTrigger = triggerFor(backSide, hub, backLen);
    const backSpawn = spawnFor(side, parentRoom.hub, len);
    deadRoom.exits.push({ side: backSide, trigger: backTrigger, toRoom: parentRoom.id, toSpawn: backSpawn, toSide: side, locked: false });
    rooms[id] = deadRoom;

    const toSpawn = spawnFor(backSide, hub, backLen);
    parentRoom.exits.push({ side, trigger, toRoom: id, toSpawn, toSide: backSide, locked: false });
  }

  // A branch that continues the maze but isn't generated yet -- identical
  // to level 19's attachPending. `locked` defaults false; generateRoom (or
  // the designated-lock-room path) flips it after the fact when needed.
  function attachPending(parentRoom, side) {
    const len = branchLength(side, parentRoom.hub);
    parentRoom.floors["b_" + side] = branchRect(side, len, parentRoom.hub);
    const trigger = triggerFor(side, parentRoom.hub, len);
    const backSide = OPPOSITE[side];
    const farHub = makeHub(MAIN_HUB_SIZE);
    const toSpawn = spawnFor(backSide, farHub, branchLength(backSide, farHub));
    parentRoom.exits.push({ side, trigger, toRoom: null, toSpawn, toSide: backSide, pending: true, locked: false });
  }

  // The fixed solution tail's tiger room: a single straight-through
  // corridor (entry on one side, a real exit on the opposite) with a
  // sleeping tiger at its hub center -- built eagerly, same "buildMaze()
  // already knows what belongs here" reasoning as level 19's own
  // attachTigerRoom. Unlike level 19, this tiger stays asleep through a
  // RUN (see game.js) rather than a sneak, so `quarterTrigger` marks the
  // "can't run yet" 25%-of-room-depth line the wake condition checks
  // against.
  function attachTigerRoom(corridor, side) {
    const len = branchLength(side, corridor.hub);
    corridor.floors["b_" + side] = branchRect(side, len, corridor.hub);
    const trigger = triggerFor(side, corridor.hub, len);

    const id = newId();
    const hub = makeHub(MAIN_HUB_SIZE);
    const entrySide = OPPOSITE[side];
    const entryLen = branchLength(entrySide, hub);
    const room = {
      id, hub, floors: { hub }, exits: [], isTigerRoom: true, entrySide,
      travelSide: side,
      torches: ambientLights(hub),
    };
    room.floors["b_" + entrySide] = branchRect(entrySide, entryLen, hub);
    const entryTrigger = triggerFor(entrySide, hub, entryLen);
    const backSpawn = spawnFor(side, corridor.hub, len);
    room.exits.push({ side: entrySide, trigger: entryTrigger, toRoom: corridor.id, toSpawn: backSpawn, toSide: side, locked: false });

    rooms[id] = room;
    const entryPoint = spawnFor(entrySide, hub, entryLen);
    corridor.exits.push({ side, trigger, toRoom: id, toSpawn: entryPoint, toSide: entrySide, locked: false });

    // The far corridor's own deep spawn point, computed the same way
    // attachFinalRoom will independently re-derive it (branchLength/
    // spawnFor are pure functions of side+hub, so both calls agree) --
    // used here only to place the 25%-of-room-depth wake threshold.
    const farLen = branchLength(side, hub);
    const farPoint = spawnFor(side, hub, farLen);
    const quarter = {
      x: entryPoint.x + (farPoint.x - entryPoint.x) * 0.25,
      y: entryPoint.y + (farPoint.y - entryPoint.y) * 0.25,
    };
    room.quarterTrigger = (side === "N" || side === "S") ? quarter.y : quarter.x;

    attachFinalRoom(room, side);
  }

  // The escape orb's own room, straight through the tiger room's far
  // wall -- same shape every other level's finalRoom already uses.
  function attachFinalRoom(tigerRoom, side) {
    const len = branchLength(side, tigerRoom.hub);
    tigerRoom.floors["b_" + side] = branchRect(side, len, tigerRoom.hub);
    const trigger = triggerFor(side, tigerRoom.hub, len);

    const id = newId();
    const hub = makeHub(MAIN_HUB_SIZE);
    const entrySide = OPPOSITE[side];
    const entryLen = branchLength(entrySide, hub);
    const room = { id, hub, floors: { hub }, exits: [], isFinalRoom: true, torches: ambientLights(hub) };
    room.floors["b_" + entrySide] = branchRect(entrySide, entryLen, hub);
    const entryTrigger = triggerFor(entrySide, hub, entryLen);
    const backSpawn = spawnFor(side, tigerRoom.hub, len);
    room.exits.push({ side: entrySide, trigger: entryTrigger, toRoom: tigerRoom.id, toSpawn: backSpawn, toSide: side, locked: false });

    const farLen = branchLength(side, hub);
    room.floors["b_" + side] = branchRect(side, farLen, hub);
    const orbSpawn = spawnFor(side, hub, farLen);
    room.escapeOrb = { x: orbSpawn.x, y: orbSpawn.y, r: 26 };

    rooms[id] = room;
    const toSpawn = spawnFor(entrySide, hub, entryLen);
    tigerRoom.exits.push({ side, trigger, toRoom: id, toSpawn, toSide: entrySide, locked: false });
  }

  // One empty pass-through corridor, then the tiger room (which itself
  // chains into the final/orb room) -- the fixed tail wired eagerly behind
  // the designated room's one locked exit.
  function attachSolutionChain(designatedRoom, side) {
    const len = branchLength(side, designatedRoom.hub);
    designatedRoom.floors["b_" + side] = branchRect(side, len, designatedRoom.hub);
    const trigger = triggerFor(side, designatedRoom.hub, len);

    const corridorId = newId();
    const corridorEntrySide = OPPOSITE[side];
    const corridorHub = makeHub(MAIN_HUB_SIZE);
    const corridorEntryLen = branchLength(corridorEntrySide, corridorHub);
    const corridor = {
      id: corridorId, hub: corridorHub, floors: { hub: corridorHub }, exits: [],
      torches: ambientLights(corridorHub), isSolutionCorridor: true,
    };
    corridor.floors["b_" + corridorEntrySide] = branchRect(corridorEntrySide, corridorEntryLen, corridorHub);
    const corridorEntryTrigger = triggerFor(corridorEntrySide, corridorHub, corridorEntryLen);
    const backToDesignatedSpawn = spawnFor(side, designatedRoom.hub, len);
    corridor.exits.push({ side: corridorEntrySide, trigger: corridorEntryTrigger, toRoom: designatedRoom.id, toSpawn: backToDesignatedSpawn, toSide: side, locked: false });
    rooms[corridorId] = corridor;

    const corridorToSpawn = spawnFor(corridorEntrySide, corridorHub, corridorEntryLen);
    designatedRoom.exits.push({ side, trigger, toRoom: corridorId, toSpawn: corridorToSpawn, toSide: corridorEntrySide, locked: true });

    attachTigerRoom(corridor, side);
  }

  // Fully generates the room reached by crossing `entrySide` into it.
  // `opts.lockDebtActive` (threaded through from game.js's state, same
  // `ensureRoom(exit, opts)` convention as level 19's `wantsBoss`) is what
  // makes friction locks possible once the player has left at least one
  // room with a lock still sprung. `opts.parentRoomId` is the room the
  // player is standing in RIGHT NOW, about to leave via this exit -- used
  // to wire a genuine two-way connection (see the file-header comment on
  // why this matters) rather than a one-way corridor that dead-ends the
  // instant you look away from it.
  function generateRoom(entrySide, opts) {
    opts = opts || {};
    roomsGeneratedCount += 1;
    const id = newId();
    const hub = makeHub(MAIN_HUB_SIZE);
    const room = { id, hub, floors: { hub }, exits: [], entrySide: entrySide || null };
    if (entrySide) {
      const len = branchLength(entrySide, hub);
      room.floors["b_" + entrySide] = branchRect(entrySide, len, hub);
      if (opts.parentRoomId) {
        const backSide = OPPOSITE[entrySide];
        // The real parent's hub is geometrically identical to any other
        // MAIN_HUB_SIZE hub (every room in this maze reuses the same
        // local template centered at 450,325) -- same "independently
        // re-derive it, both calls agree" trick attachTigerRoom's own
        // quarterTrigger calculation already relies on -- so there's no
        // need to look the real parent room object up just to compute
        // where its own matching spawn point sits.
        const parentHub = makeHub(MAIN_HUB_SIZE);
        const parentLen = branchLength(backSide, parentHub);
        const parentSpawn = spawnFor(backSide, parentHub, parentLen);
        const backTrigger = triggerFor(entrySide, hub, len);
        room.exits.push({ side: entrySide, trigger: backTrigger, toRoom: opts.parentRoomId, toSpawn: parentSpawn, toSide: backSide, locked: false });
      }
    }
    room.torches = roomsGeneratedCount === 1 ? diagonalTorches(hub) : ambientLights(hub);
    rooms[id] = room;

    const openSides = entrySide ? SIDES.filter((s) => s !== entrySide) : SIDES;

    if (roomsGeneratedCount === LOCK_ROOM_INDEX && !solutionPlaced) {
      solutionPlaced = true;
      const shuffled = shuffledSides(openSides);
      room.puzzleLockSide = shuffled[0]; // remembered even after `locked` itself flips false -- see game.js's re-arm-on-wrong-exit rule
      attachSolutionChain(room, shuffled[0]);
      shuffled.slice(1).forEach((s) => {
        if (Math.random() < BRANCH_CONTINUE_CHANCE) attachPending(room, s);
        else attachDeadEnd(room, s);
      });
    } else {
      const continuingSides = [];
      openSides.forEach((s) => {
        if (Math.random() < BRANCH_CONTINUE_CHANCE) { attachPending(room, s); continuingSides.push(s); }
        else attachDeadEnd(room, s);
      });
      if (opts.lockDebtActive && continuingSides.length && Math.random() < LOCK_DEBT_CHANCE) {
        const s = randChoice(continuingSides);
        const exit = room.exits.find((e) => e.side === s);
        if (exit) exit.locked = true;
      }
    }
    return room;
  }

  // Room 0: the start, a full 4-way hub, never lockable (roomsGeneratedCount
  // is 1 here, well before LOCK_ROOM_INDEX, and lock debt can't exist yet).
  generateRoom(null, {});

  return {
    rooms,
    startRoomId: "r1",
    start: { x: 450, y: 325 },
    playerR: 13,

    floorLitMain: FLOOR_LIT_MAIN,
    floorLitDead: FLOOR_LIT_DEAD,
    orbHaloColor: "rgba(120, 170, 255, 0.9)",
    unlockHoldTime: UNLOCK_HOLD_TIME,
    lockDebtChance: LOCK_DEBT_CHANCE,

    // Called by game.js's checkExits() the instant the player crosses a
    // `pending` exit's trigger -- opts.lockDebtActive is state.lockDebtActive
    // at that moment, opts.parentRoomId is whichever room the player is
    // leaving (state.roomId, still current at the moment of the call).
    ensureRoom(exit, opts) {
      if (exit.toRoom) return rooms[exit.toRoom];
      const room = generateRoom(exit.toSide, opts || {});
      exit.toRoom = room.id;
      exit.pending = false;
      return room;
    },
  };
}

let MAZE = buildMaze();
