// Level 25 — "Portal Progression". Same basic lazy room-chain shape level
// 21 uses, plus a new hazard/mechanic replacing the locked door entirely:
// portals. Falling into one is never fatal by itself -- what matters is
// whether it's a TRUE portal (progresses the level, `portalTrue: true`) or
// a FALSE one (kills you, same as any other trap in this family). The
// entire level is one continuous state machine of `state.stage` (0-4, see
// game.js): stage 0 is a real, lazily-generated wandering maze (level 19/
// 21's own `ensureRoom` technique, unchanged) where portals are just one
// more dead-end trap type, weighted more heavily than tiger/floor/empty
// per the request ("more of the portal traps"), and every portal found
// there is TRUE -- there's no wrong direction yet to fail, so the very
// first one found always advances to stage 1. None of the first three
// rooms the player enters in stage 0 ever roll a portal (`PORTAL_SAFE_
// ROOM_COUNT`), so the player always gets a genuinely portal-free look
// around before any hazard of this new kind can appear.
//
// The purely-random roll above has no upper bound on how long the FIRST
// portal can take to find -- a player who keeps landing on the 60% "no
// portal" side of the coin every time could wander a long while. game.js
// tracks two streaks across stage-0 room transitions (consecutive exits
// taken in the identical compass direction, and consecutive turns in the
// same rotational direction) and passes `opts.forcePortal` into
// `ensureRoom`/`generateRoom` once either hits its threshold (4 straight,
// or 3 turns the same way -- "if the player makes a complete circle").
// When set, `generateRoom` guarantees the new room has a real portal among
// its branches (`attachForcedPortalDeadEnd`) instead of leaving it to the
// normal per-side roll, which could easily have produced zero dead ends
// at all that room. Nothing else about stage 0's generation changes --
// the other (non-forced) sides of that same room still roll normally,
// including still being subject to `PORTAL_SAFE_ROOM_COUNT` if somehow
// reached that early (it can't be in practice, since both streak
// thresholds require at least 4 room transitions to trigger).
//
// Stages 1-4 are a completely different shape: not a wandering maze at
// all, but a fixed, eagerly-built, three-room-long STRAIGHT corridor in
// one compass direction (the "left halls for three straight rooms"
// request) -- reusing the SAME `DIRECTION_FOR_LIGHT_COUNT`/`cornerLights`
// convention levels 18/19 already established (1 light=W, 2=N, 3=E, 4=S).
// Unlike the level's first version, the direction is NOT tied to the
// stage number anymore -- each stage independently rolls a fresh random
// light count (1-4) at build time, and ONLY the stage's first room (the
// one the player recenters into right after falling through the previous
// portal) actually shows it. Every room after that -- roomB, roomC, and
// the stage's own terminus (a portal or, for whichever stage is last, the
// real final room) -- is deliberately unlit: the player reads the
// direction once, then has to hold onto it with no further confirmation
// for the rest of the stage. Every one of the three rooms' non-correct
// exits leads to a short dead-end alcove holding a FALSE portal -- falling
// into any of them, in any of the three rooms, is what "takes any other
// path... restarts the level from the beginning" actually means: there's
// no separate wrong-turn mechanic, a wrong turn just walks the player
// straight into a portal that happens to be false. The third room's own
// correct exit is a TRUE portal for stages 1-3 (advancing to the next
// stage, where a brand new random light count gets rolled) or the real
// escape orb's room for stage 4 (per "the exit," no portal at all --
// reusing the family's ordinary `finalRoom` shape, just unlit like every
// other non-first room on the path).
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

// Stage 0's dead ends stay portal-free for this many generated hub rooms
// (room0 counts as the first), matching "none... in the first three
// rooms you'd enter."
const PORTAL_SAFE_ROOM_COUNT = 3;

// The very first room generated off the starting room (room0 itself is
// generation #1) never rolls ANY real trap -- tiger/floor included, not
// just portal -- on any of its own dead ends. Same rule now shared across
// every level in this lazy-generation family (20, 21, 22).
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

// The fixed code every guided stage keys off of, identical to level 18/19's
// own mapping: the stage NUMBER is both the light count shown and the
// index into this table for which single direction is safe.
const DIRECTION_FOR_LIGHT_COUNT = { 1: "W", 2: "N", 3: "E", 4: "S" };

function randChoice(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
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
function cornerLights(hub, count) {
  return cornerPositions(hub).slice(0, count);
}
// The plain "no hint" 2-light diagonal -- every stage-0 room uses this
// (uniformly, not just room0), per "upon first entering the level, the
// lights in every room are the standard diagonal."
function diagonalTorches(hub) {
  const inset = 6;
  return [
    { x: hub.x + inset, y: hub.y + inset },
    { x: hub.x + hub.w - inset, y: hub.y + hub.h - inset },
  ];
}

// ============================================================================
// Stage 0 — the lazy wandering maze, level 19/21's own ensureRoom shape.
// ============================================================================

function buildStage0Maze() {
  const rooms = {};
  let roomCounter = 0;
  let roomsGeneratedCount = 0;

  function newId() {
    roomCounter += 1;
    return "s0r" + roomCounter;
  }

  // A short, dead-end alcove -- same shape as level 19/21's attachDeadEnd,
  // except the trap-type roll is weighted toward "portal" (and excludes it
  // entirely) below `PORTAL_SAFE_ROOM_COUNT`. Every stage-0 portal is TRUE
  // -- there's no wrong direction to fail yet, so whichever one the player
  // finds first is simply "the" portal that advances to stage 1. The very
  // first room off the start (`FIRST_ROOM_OFF_START_INDEX`) forces "empty"
  // unconditionally, overriding even the ordinary tiger/floor roll that
  // rooms 1 and 3 (still inside the portal-safe window) otherwise keep.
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
      torches: diagonalTorches(hub),
    };
    const roll = Math.random();
    if (roomsGeneratedCount === FIRST_ROOM_OFF_START_INDEX) {
      deadRoom.trapType = "empty";
    } else if (roomsGeneratedCount <= PORTAL_SAFE_ROOM_COUNT) {
      deadRoom.trapType = roll < 1 / 3 ? "tiger" : roll < 2 / 3 ? "floor" : "empty";
    } else {
      // Portal weighted well above the other three -- "more of the portal
      // traps" than level 21's own even split ever used.
      deadRoom.trapType = roll < 0.4 ? "portal" : roll < 0.6 ? "tiger" : roll < 0.8 ? "floor" : "empty";
      if (deadRoom.trapType === "portal") deadRoom.portalTrue = true;
    }
    deadRoom.floors["b_" + backSide] = branchRect(backSide, backLen, hub);
    const backTrigger = triggerFor(backSide, hub, backLen);
    const backSpawn = spawnFor(side, parentRoom.hub, len);
    deadRoom.exits.push({ side: backSide, trigger: backTrigger, toRoom: parentRoom.id, toSpawn: backSpawn, toSide: side });
    rooms[id] = deadRoom;

    const toSpawn = spawnFor(backSide, hub, backLen);
    parentRoom.exits.push({ side, trigger, toRoom: id, toSpawn, toSide: backSide });
  }

  // A forced portal -- same dead-end shape as attachDeadEnd, but skips the
  // random trapType roll entirely: this side is unconditionally a TRUE
  // portal. Used for exactly one side of a room when game.js's streak
  // tracking calls for it; every other side of that same room still goes
  // through the normal attachPending/attachDeadEnd roll below.
  function attachForcedPortalDeadEnd(parentRoom, side) {
    const len = branchLength(side, parentRoom.hub);
    parentRoom.floors["b_" + side] = branchRect(side, len, parentRoom.hub);
    const trigger = triggerFor(side, parentRoom.hub, len);

    const id = newId();
    const hub = makeHub(DEAD_HUB_SIZE);
    const backSide = OPPOSITE[side];
    const backLen = branchLength(backSide, hub);
    const deadRoom = {
      id, hub, floors: { hub }, exits: [], isDeadEnd: true,
      torches: diagonalTorches(hub),
      trapType: "portal", portalTrue: true,
    };
    deadRoom.floors["b_" + backSide] = branchRect(backSide, backLen, hub);
    const backTrigger = triggerFor(backSide, hub, backLen);
    const backSpawn = spawnFor(side, parentRoom.hub, len);
    deadRoom.exits.push({ side: backSide, trigger: backTrigger, toRoom: parentRoom.id, toSpawn: backSpawn, toSide: side });
    rooms[id] = deadRoom;

    const toSpawn = spawnFor(backSide, hub, backLen);
    parentRoom.exits.push({ side, trigger, toRoom: id, toSpawn, toSide: backSide });
  }

  function attachPending(parentRoom, side) {
    const len = branchLength(side, parentRoom.hub);
    parentRoom.floors["b_" + side] = branchRect(side, len, parentRoom.hub);
    const trigger = triggerFor(side, parentRoom.hub, len);
    const backSide = OPPOSITE[side];
    const farHub = makeHub(MAIN_HUB_SIZE);
    const toSpawn = spawnFor(backSide, farHub, branchLength(backSide, farHub));
    parentRoom.exits.push({ side, trigger, toRoom: null, toSpawn, toSide: backSide, pending: true });
  }

  function generateRoom(entrySide, opts) {
    opts = opts || {};
    roomsGeneratedCount += 1;
    const id = newId();
    const hub = makeHub(MAIN_HUB_SIZE);
    const room = { id, hub, floors: { hub }, exits: [], entrySide: entrySide || null, torches: diagonalTorches(hub) };
    if (entrySide) {
      const len = branchLength(entrySide, hub);
      room.floors["b_" + entrySide] = branchRect(entrySide, len, hub);
    }
    rooms[id] = room;

    const openSides = entrySide ? SIDES.filter((s) => s !== entrySide) : SIDES;
    let forcedSide = null;
    if (opts.forcePortal) forcedSide = randChoice(openSides);

    openSides.forEach((s) => {
      if (s === forcedSide) { attachForcedPortalDeadEnd(room, s); return; }
      if (Math.random() < BRANCH_CONTINUE_CHANCE) attachPending(room, s);
      else attachDeadEnd(room, s);
    });
    return room;
  }

  generateRoom(null, {});

  return {
    stage: 0,
    rooms,
    startRoomId: "s0r1",
    start: { x: 450, y: 325 },
    playerR: 13,
    floorLitMain: FLOOR_LIT_MAIN,
    floorLitDead: FLOOR_LIT_DEAD,
    orbHaloColor: "rgba(120, 170, 255, 0.9)",
    ensureRoom(exit, opts) {
      if (exit.toRoom) return rooms[exit.toRoom];
      const room = generateRoom(exit.toSide, opts || {});
      exit.toRoom = room.id;
      exit.pending = false;
      return room;
    },
  };
}

// ============================================================================
// Stages 1-4 — a fixed, eager, three-room-straight guided corridor. No
// laziness needed: the whole thing is small and fully determined by the
// stage number, so it's simplest to just build every room right away.
// ============================================================================

function buildGuidedStage(stageNum) {
  const rooms = {};
  let roomCounter = 0;
  function newId() {
    roomCounter += 1;
    return "g" + stageNum + "r" + roomCounter;
  }

  // Rolled fresh per stage, independent of stageNum -- "after the first
  // time through the portal, it'll be a random number of lights."
  const lightCount = 1 + Math.floor(Math.random() * 4);
  const direction = DIRECTION_FOR_LIGHT_COUNT[lightCount];

  // A dead-end alcove holding a portal -- `isTrue` false for every wrong
  // turn in every one of the three guided rooms (falling into ANY of them
  // is exactly what "takes any other path... restarts the level from the
  // beginning" means), true only for the one the third room's own correct
  // exit leads to (stages 1-3 only -- stage 4 uses a real final room
  // instead, see attachFinalRoom below).
  function attachPortalDeadEnd(parentRoom, side, isTrue) {
    const len = branchLength(side, parentRoom.hub);
    parentRoom.floors["b_" + side] = branchRect(side, len, parentRoom.hub);
    const trigger = triggerFor(side, parentRoom.hub, len);

    const id = newId();
    const hub = makeHub(DEAD_HUB_SIZE);
    const backSide = OPPOSITE[side];
    const backLen = branchLength(backSide, hub);
    const deadRoom = {
      id, hub, floors: { hub }, exits: [], isDeadEnd: true,
      torches: [], // deliberately unlit -- every portal alcove reads as "this is different," true or false alike
      trapType: "portal", portalTrue: isTrue,
    };
    deadRoom.floors["b_" + backSide] = branchRect(backSide, backLen, hub);
    const backTrigger = triggerFor(backSide, hub, backLen);
    const backSpawn = spawnFor(side, parentRoom.hub, len);
    deadRoom.exits.push({ side: backSide, trigger: backTrigger, toRoom: parentRoom.id, toSpawn: backSpawn, toSide: side });
    rooms[id] = deadRoom;

    const toSpawn = spawnFor(backSide, hub, backLen);
    parentRoom.exits.push({ side, trigger, toRoom: id, toSpawn, toSide: backSide });
  }

  // Stage 4 only: the third room's correct exit leads here instead of a
  // portal -- a real, ordinary escape-orb room, same shape every other
  // level's finalRoom already uses. Unlit, same as every other non-first
  // room on the path.
  function attachFinalRoom(parentRoom, side) {
    const len = branchLength(side, parentRoom.hub);
    parentRoom.floors["b_" + side] = branchRect(side, len, parentRoom.hub);
    const trigger = triggerFor(side, parentRoom.hub, len);

    const id = newId();
    const hub = makeHub(MAIN_HUB_SIZE);
    const entrySide = OPPOSITE[side];
    const entryLen = branchLength(entrySide, hub);
    const room = { id, hub, floors: { hub }, exits: [], isFinalRoom: true, torches: [] };
    room.floors["b_" + entrySide] = branchRect(entrySide, entryLen, hub);
    const entryTrigger = triggerFor(entrySide, hub, entryLen);
    const backSpawn = spawnFor(side, parentRoom.hub, len);
    room.exits.push({ side: entrySide, trigger: entryTrigger, toRoom: parentRoom.id, toSpawn: backSpawn, toSide: side });

    const farLen = branchLength(side, hub);
    room.floors["b_" + side] = branchRect(side, farLen, hub);
    const orbSpawn = spawnFor(side, hub, farLen);
    room.escapeOrb = { x: orbSpawn.x, y: orbSpawn.y, r: 26 };

    rooms[id] = room;
    const toSpawn = spawnFor(entrySide, hub, entryLen);
    parentRoom.exits.push({ side, trigger, toRoom: id, toSpawn, toSide: entrySide });
  }

  // A guided hub room: `entrySide` null only for the very first (the
  // stage's own recenter/start point). Every non-entry, non-correct side
  // is a false-portal dead end; the correct side either continues the
  // straight line (roomA -> roomB -> roomC) or terminates the stage.
  // `lit` is true only for roomA -- "subsequent rooms on this path will
  // have no lights."
  function makeGuidedRoom(entrySide, lit) {
    const id = newId();
    const hub = makeHub(MAIN_HUB_SIZE);
    const room = { id, hub, floors: { hub }, exits: [], torches: lit ? cornerLights(hub, lightCount) : [] };
    if (entrySide) {
      const len = branchLength(entrySide, hub);
      room.floors["b_" + entrySide] = branchRect(entrySide, len, hub);
    }
    rooms[id] = room;
    return room;
  }

  const roomA = makeGuidedRoom(null, true);
  SIDES.filter((s) => s !== direction).forEach((s) => attachPortalDeadEnd(roomA, s, false));

  // roomA's correct exit connects straight to roomB (built manually here,
  // not via attachPortalDeadEnd/attachFinalRoom, since it's a real
  // continuing hub, not a terminal alcove). Every room this reaches is
  // unlit -- only roomA itself ever carries the light hint.
  function connectStraight(parentRoom) {
    const len = branchLength(direction, parentRoom.hub);
    parentRoom.floors["b_" + direction] = branchRect(direction, len, parentRoom.hub);
    const trigger = triggerFor(direction, parentRoom.hub, len);
    const entrySide = OPPOSITE[direction];
    const child = makeGuidedRoom(entrySide, false);
    const backSpawn = spawnFor(direction, parentRoom.hub, len);
    const childEntryLen = branchLength(entrySide, child.hub);
    const toSpawn = spawnFor(entrySide, child.hub, childEntryLen);
    parentRoom.exits.push({ side: direction, trigger, toRoom: child.id, toSpawn, toSide: entrySide });
    const childEntryTrigger = triggerFor(entrySide, child.hub, childEntryLen);
    child.exits.push({ side: entrySide, trigger: childEntryTrigger, toRoom: parentRoom.id, toSpawn: backSpawn, toSide: direction });
    return child;
  }

  const roomB = connectStraight(roomA);
  SIDES.filter((s) => s !== direction && s !== OPPOSITE[direction]).forEach((s) => attachPortalDeadEnd(roomB, s, false));

  const roomC = connectStraight(roomB);
  SIDES.filter((s) => s !== direction && s !== OPPOSITE[direction]).forEach((s) => attachPortalDeadEnd(roomC, s, false));

  if (stageNum < 4) attachPortalDeadEnd(roomC, direction, true);
  else attachFinalRoom(roomC, direction);

  return {
    stage: stageNum,
    rooms,
    startRoomId: roomA.id,
    start: { x: 450, y: 325 },
    playerR: 13,
    floorLitMain: FLOOR_LIT_MAIN,
    floorLitDead: FLOOR_LIT_DEAD,
    orbHaloColor: "rgba(120, 170, 255, 0.9)",
  };
}

function buildMazeForStage(stage) {
  return stage === 0 ? buildStage0Maze() : buildGuidedStage(stage);
}

let MAZE = buildMazeForStage(0);
