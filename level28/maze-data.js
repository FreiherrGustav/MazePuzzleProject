// Level 28 — "The Minotaur's Escape". A direct sequel to level 25's
// hum-guided approach to the Minotaur's room, reworked into a tone-lock
// puzzle: room0 opens onto 3 tones (high/mid/low) plus one silent option;
// whichever tone the player first picks locks in, and following that SAME
// tone 3 times in a row (see STREAK_TO_MINOTAUR below) opens the silent
// door into the Minotaur's room (see buildStage0's own header comment for
// the full shape). The Minotaur's room itself: its three non-entry walls
// are ALL crumble-able, and every one of them hides a guaranteed trap
// (never "nowhere") -- there is no safe wall to find here. The real way
// out is provoking a charge back through the entry itself (a normal wall
// everywhere else in this project, made chargeable here via
// shared/minotaur.js's opts.allowEntryCharge/opts.onEntryCharge) --
// landing that charge doesn't crash the Minotaur into anything, it sends
// it running out and onward into "stage 1," a second, completely
// different MAZE object (same swap-the-whole-maze technique level 22/23
// already use for their own multi-stage levels) -- a blind, unlit 3-room
// chain (x1..x3) with no hum or light code of any kind. Only the
// Minotaur, now in "leading" mode and steered entirely by level27/game.js
// rather than its own internal patrol/charge state machine, knows the
// correct route; the player has to stay close enough to see which exit it
// takes, 3 times in a row, to reach the escape orb. Any trap or wrong
// turn, in EITHER stage, restarts the whole level from a freshly-rerolled
// stage 0 (level 23's own "any mistake, start over" convention) -- a
// fresh tone-lock path AND a fresh, differently-randomized x1..x3 route
// waiting on the other side, matching "the Minotaur's path will be
// random."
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
// The midpoint of a hub's own boundary on a given side -- level 25's own
// helper, reused here for the Minotaur room's entry-corridor hint segment
// (see finalizeMinotaurEntry's entryHintSegment).
function hubEdgePoint(side, hub) {
  if (side === "N") return { x: 450, y: hub.y };
  if (side === "S") return { x: 450, y: hub.y + hub.h };
  if (side === "E") return { x: hub.x + hub.w, y: 325 };
  return { x: hub.x, y: 325 }; // W
}

// The plain, uncoded diagonal pair -- every room in this level uses this,
// stage 0 and stage 1 alike (stage 1's correctSide is read only by the
// Minotaur's own routing, never shown to the player via lights or sound).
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
// Room-graph builder factory -- the makeRoom/connect/wrong-turn-maze
// machinery is shared between stage 0's tone-lock approach rooms and
// stage 1's x1..x3, so it's built fresh (its own rooms dict + wrongCounter)
// for whichever stage is being constructed rather than duplicated.
// ============================================================================

function createGraphBuilder() {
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

  function rollBranchCount() {
    const r = Math.random();
    if (r < 0.25) return 1;
    if (r < 0.65) return 2;
    return 3;
  }
  // 4-way roll -- tiger/floor/portal all roughly equal, "empty" (nowhere)
  // a bit less likely on the boosted (depth-0) roll, same shape level 25
  // already established.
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
  // The minotaur room's own three wall-crumble traps guarantee a real
  // hazard -- "each of those paths leads to a trap," never nowhere.
  function rollGuaranteedTrap() {
    const roll = Math.random();
    if (roll < 1 / 3) return "tiger";
    if (roll < 2 / 3) return "floor";
    return "portal";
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
    shuffled(openSides).slice(0, branchCount).forEach((s) => makeWrongRoom(id, s, depth + 1));
    return id;
  }

  return { rooms, makeRoom, connect, makeWrongRoom, rollGuaranteedTrap };
}

// ============================================================================
// Stage 0 -- room0 leads to the Minotaur through a tone-lock puzzle instead
// of level 25's single hum: room0 has all 4 compass sides open, 3 of them
// each carrying one of three tones (high/mid/low, `TONE_FREQ`) and the 4th
// carrying no sound at all. Whichever tone the player picks first "locks
// in" (`exit.tone`, read by game.js's checkExits() the moment that exit is
// actually crossed -- see MAZE.ensureRoom below) -- every following room
// offers that SAME tone again (continuing correctly), a random OTHER tone
// (always a trap), and silence (a trap for the first 2 follow-up rooms,
// but from the 3rd one on, silence is the real door into the Minotaur's
// room -- reaching it takes exactly 4 rooms total on the direct route:
// room0 + 3 more). Sticking with tone past that point doesn't punish you
// either (per "if chosen more than 3 times, the silent path still
// works") -- it just extends the approach by another room, capped at
// MAX_EXTRA_ROOMS so a maximally stubborn player's tail still terminates.
//
// Room0's own 3-way fork is the ONLY genuinely lazy part (level 19/21/23's
// own ensureRoom technique) -- there's real ambiguity there (which tone
// will the player actually pick?), so only ONE of its three branches ever
// needs to actually exist. The instant that pick is made, though, every
// room from there on is fully determined (both "keep going" and "take the
// silent door" are always real, deterministic options), so the entire
// rest of that one branch -- however many rooms deep, up to the cap -- is
// just built in one eager recursive burst right there (`buildLockedBranch`).
// This sidesteps a real structural conflict eagerly pre-building all 3
// branches would hit: the Minotaur's room only has ONE side free for a
// real entrance (the other three are its own guaranteed-trap walls), so
// only one branch can ever actually connect to it -- with laziness,
// that's automatically true, since the other two tones are simply never
// built at all.
// ============================================================================

const TONES = ["high", "mid", "low"];
const TONE_FREQ = { high: 880, mid: 550, low: 330 };
const STREAK_TO_MINOTAUR = 3; // consecutive same-tone rooms before silence opens up
const MAX_EXTRA_ROOMS = 4; // safety cap on the "kept picking tone anyway" tail

function buildStage0() {
  const { rooms, makeRoom, connect, makeWrongRoom, rollGuaranteedTrap } = createGraphBuilder();
  let approachCounter = 0;
  function newApproachId() { approachCounter += 1; return "a" + approachCounter; }

  // room0's own 3 tone exits -- built as pending (no room behind them yet)
  // exactly like level 19/21/23's own attachPending, with the tone they
  // carry stashed on the exit object itself for checkExits() to read.
  function attachPendingTone(parentRoom, side, tone) {
    const len = branchLength(side, parentRoom.hub);
    parentRoom.floors["b_" + side] = branchRect(side, len, parentRoom.hub);
    const trigger = triggerFor(side, parentRoom.hub, len);
    const backSide = OPPOSITE[side];
    const farHub = makeHub(MAIN_HUB_SIZE); // every approach room shares this exact shape
    const toSpawn = spawnFor(backSide, farHub, branchLength(backSide, farHub));
    parentRoom.exits.push({ side, trigger, toRoom: null, toSpawn, toSide: backSide, pending: true, tone });
    parentRoom.toneSides[side] = tone;
  }

  makeRoom("room0", makeHub(MAIN_HUB_SIZE));
  rooms.room0.spawnPoint = { x: 450, y: 325 };
  rooms.room0.toneSides = {};
  const sides0 = shuffled(SIDES);
  TONES.forEach((tone, i) => attachPendingTone(rooms.room0, sides0[i], tone));
  makeWrongRoom("room0", sides0[3], 0); // silent, this early -- always a trap

  // Minotaur's room base shell -- its entrySide/wall-traps are only
  // finalized once the one real branch that reaches it actually gets
  // built (finalizeMinotaurEntry), since which compass side that'll be
  // depends entirely on which tone the player picks first.
  const hub = makeBigHub(560, 380);
  makeRoom("minotaurRoom", hub);
  const minotaurRoom = rooms.minotaurRoom;
  minotaurRoom.isMinotaurRoom = true;
  minotaurRoom.noFog = true;
  minotaurRoom.minotaurWaypoints = [
    { x: hub.x + 70, y: hub.y + 70 },
    { x: hub.x + hub.w - 70, y: hub.y + 70 },
    { x: hub.x + hub.w - 70, y: hub.y + hub.h - 70 },
    { x: hub.x + 70, y: hub.y + hub.h - 70 },
  ];

  function finalizeMinotaurEntry(fromId, fromSide) {
    const entrySide = OPPOSITE[fromSide];
    minotaurRoom.entrySide = entrySide;
    connect(fromId, fromSide, "minotaurRoom", entrySide);

    // Mercy hint (game.js's updateHumCue): after two failed charges in
    // this room, a hum starts on the entry corridor's own centerline --
    // same threshold/spirit as level 25's hiddenConnection hint, just
    // pointing at a corridor that was already visible (this one was never
    // hidden -- it's how the player walked in) rather than revealing one.
    const entryLen = branchLength(entrySide, hub);
    const entryNear = hubEdgePoint(entrySide, hub);
    const entryFar = spawnFor(entrySide, hub, entryLen);
    minotaurRoom.entryHintSegment = { x1: entryNear.x, y1: entryNear.y, x2: entryFar.x, y2: entryFar.y };

    const trapSides = SIDES.filter((s) => s !== entrySide);
    minotaurRoom.wallConnections = {};
    trapSides.forEach((side) => {
      const trapId = "mt_" + side;
      makeRoom(trapId, makeHub(WRONG_HUB_SIZE), { isWrong: true });
      rooms[trapId].trapType = rollGuaranteedTrap();
      connect("minotaurRoom", side, trapId, OPPOSITE[side]);
      const floorKey = "b_" + side;
      const floorRect = minotaurRoom.floors[floorKey];
      delete minotaurRoom.floors[floorKey];
      const exit = minotaurRoom.exits.pop();
      minotaurRoom.wallConnections[side] = { floorKey, floorRect, exit };
    });
  }

  // Only ONE room ever gets a real silent-to-Minotaur door -- the room's
  // own 4 sides only stretch to 1 entry + 3 guaranteed-trap walls, so
  // there is exactly one side in the entire level free for a genuine
  // entrance, period. That's the room where streak first hits
  // STREAK_TO_MINOTAUR exactly. A player who keeps matching tone instead
  // (streak 4, 5, 6...) is never punished for it -- every later room
  // still offers the same safe "keep going" continuation -- and per
  // "the silent path still works" even after overshooting it, every one
  // of those connections stays bidirectional (plain connect(), same as
  // every other room-to-room link in this file), so walking back to that
  // one room and taking its silent door still works no matter how far
  // past it the player wandered first.
  let minotaurConnected = false;

  // Decides one already-built room's remaining exits (silent-if-eligible/
  // correct-tone/other-tone) and recurses into a brand new room for the
  // correct continuation -- `streak` is how many consecutive correct-tone
  // rooms (including this one) the player will have passed through on
  // arrival. Factored out of ensureRoom below so the "reuse room0's own
  // pending exit instead of double-wiring it" concern there only has to
  // be handled once, for that first hop specifically -- every hop after
  // that is a brand new room on both ends, so plain connect() is fine.
  function decideRoomBody(room, lockedTone, streak) {
    const sides = shuffled(SIDES.filter((s) => s !== room.entrySide));
    const atCap = streak >= STREAK_TO_MINOTAUR + MAX_EXTRA_ROOMS;

    if (streak === STREAK_TO_MINOTAUR && !minotaurConnected) {
      finalizeMinotaurEntry(room.id, sides[0]);
      minotaurConnected = true;
    } else {
      makeWrongRoom(room.id, sides[0], 0);
    }

    if (atCap) {
      // Stubbornness cap -- both remaining sides are now just plain
      // traps (no tone at all, nothing left to "correctly" continue
      // with). This is only ever reached by deliberately ignoring the
      // real silent door for MAX_EXTRA_ROOMS rooms straight -- any trap
      // still just rerolls a fresh stage 0 (resetToStageZero), same as
      // every other wrong turn, so there's no unwinnable dead end.
      makeWrongRoom(room.id, sides[1], 0);
      makeWrongRoom(room.id, sides[2], 0);
      return;
    }

    const correctSide = sides[1], otherSide = sides[2];
    room.toneSides[correctSide] = lockedTone;
    room.toneSides[otherSide] = randChoice(TONES.filter((t) => t !== lockedTone));
    makeWrongRoom(room.id, otherSide, 0);

    const nextId = newApproachId();
    makeRoom(nextId, makeHub(MAIN_HUB_SIZE));
    rooms[nextId].entrySide = OPPOSITE[correctSide];
    rooms[nextId].toneSides = {};
    connect(room.id, correctSide, nextId, OPPOSITE[correctSide]);
    decideRoomBody(rooms[nextId], lockedTone, streak + 1);
  }

  // Called by game.js's checkExits() the first (and only) time one of
  // room0's three pending tone exits is actually crossed. Resolves the
  // ALREADY-EXISTING pending exit object in place (mirroring connect()'s
  // own far-side wiring by hand) rather than calling connect() itself,
  // which would just push a second, duplicate exit onto room0 alongside
  // the original pending one instead of ever completing it.
  function ensureRoom(exit) {
    if (exit.toRoom) return rooms[exit.toRoom];
    const id = newApproachId();
    const hub2 = makeHub(MAIN_HUB_SIZE);
    makeRoom(id, hub2);
    const room = rooms[id];
    const entrySide = exit.toSide;
    room.entrySide = entrySide;
    room.toneSides = {};
    const len = branchLength(entrySide, hub2);
    room.floors["b_" + entrySide] = branchRect(entrySide, len, hub2);
    room.exits.push({
      side: entrySide,
      trigger: triggerFor(entrySide, hub2, len),
      toRoom: "room0",
      toSpawn: spawnFor(exit.side, rooms.room0.hub, branchLength(exit.side, rooms.room0.hub)),
      toSide: exit.side,
    });
    exit.toRoom = id;
    exit.pending = false;

    decideRoomBody(room, exit.tone, 1);
    return room;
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
    stage: 0,
    ensureRoom,
  };
}

// ============================================================================
// Stage 1 -- a blind 3-room chain (x1..x3), same generic room-chain shape
// as stage 0's own locked-branch rooms (one random correctSide per room,
// everything else a normal wrong-turn mini-maze), but with no hum or
// light code of any kind: the only way to know which exit is correct is
// having watched the Minotaur (now in "leading" mode, steered by
// level27/game.js) take it. x3's correct exit leads to a plain, fog-free
// orbRoom.
// ============================================================================

function buildStage1() {
  const { rooms, makeRoom, connect, makeWrongRoom } = createGraphBuilder();

  makeRoom("x1", makeHub(MAIN_HUB_SIZE));
  rooms.x1.spawnPoint = { x: 450, y: 325 };
  const correctSide1 = randChoice(SIDES);
  rooms.x1.correctSide = correctSide1;
  SIDES.filter((s) => s !== correctSide1).forEach((s) => makeWrongRoom("x1", s, 0));

  let prevId = "x1", prevSide = correctSide1, depth = 1;
  ["x2", "x3"].forEach((id) => {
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

  const entrySideEnd = OPPOSITE[prevSide];
  const orbHub = makeBigHub(640, 460);
  makeRoom("orbRoom", orbHub);
  connect(prevId, prevSide, "orbRoom", entrySideEnd);
  const orb = rooms.orbRoom;
  orb.isOrbRoom = true;
  orb.noFog = true;
  orb.escapeOrb = { x: orbHub.x + orbHub.w / 2, y: orbHub.y + orbHub.h / 2, r: 26 };

  return {
    start: rooms.x1.spawnPoint,
    playerR: 13,
    startRoomId: "x1",
    rooms,
    orbHaloColor: "rgba(90, 220, 140, 0.9)",
    floorLitMain: FLOOR_LIT_MAIN,
    floorLitWrong: FLOOR_LIT_WRONG,
    torchColor: { r: 255, g: 140, b: 60 },
    stage: 1,
  };
}

function buildMazeForStage(stage) {
  return stage === 0 ? buildStage0() : buildStage1();
}

let MAZE = buildMazeForStage(0);
