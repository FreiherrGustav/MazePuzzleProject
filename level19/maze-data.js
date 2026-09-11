// Level 19 — "No Left Turns" (v4: navigable wrong rooms). Same room-chain
// technique as v3 (state.roomId selects which room's floors are live;
// crossing a branch's far-edge trigger transitions into a new room) but
// generalized from a fixed linear chain into a small graph: EVERY branch
// (not just the "correct" one) is a full corridor reaching out toward the
// canvas edge, and crossing ANY of them is a real room transition -- wrong
// turns lead into genuine "dead" rooms you have to walk back out of, not
// local stubs. A wrong room is marked only by being slightly smaller and a
// shade darker than a real one -- a tell you can only notice once you're
// already standing in it. Wrong-room chains never run more than two rooms
// deep before dead-ending (back-exit only).
//
// Room 0 (start): a 4-way hub. North is permanently blocked by an
// electrified wall -- the escape orb sits beyond it, close enough to spot
// once you're actually at the wall (well within fog range), but the wall
// itself never opens. East is the only path that eventually loops back
// here. South and west both lead into wrong rooms.
//
// Rooms 1-5: each a hub with an entry side and a CLOCKWISE-turn exit that
// continues the loop; any other open side leads into a wrong room instead
// of a local stub. Completing room 5's turn bypasses the wall entirely,
// landing north of it, right by the orb.
//
// Fixed geometry -- never randomized, matching the deduction-style rooms.
"use strict";

const MAZE_CANVAS_W = 900, MAZE_CANVAS_H = 650;
const CORR_W = 70;
const OVERLAP = 35;       // how far every branch reaches back INTO its hub
const EDGE_MARGIN = 30;   // how close a branch's far end gets to the canvas edge
const TRIGGER_INSET = 40; // trigger threshold, measured in from the branch's far end
// Deliberately further in than TRIGGER_INSET: every branch is now a live
// exit in BOTH directions (point 2), so a fresh arrival must land safely on
// the near side of its own room's back-exit trigger, not past it -- landing
// past it would immediately re-fire the exit the instant update() runs.
const SPAWN_INSET = 65;

const MAIN_HUB_SIZE = 100;
const WRONG_HUB_SIZE = 92; // subtly smaller -- the tell that you took a wrong turn

const FLOOR_LIT_MAIN = "#2c3049";
const FLOOR_LIT_WRONG = "#24273a"; // subtly darker -- the other half of the tell

function makeHub(size) {
  const half = size / 2;
  return { x: 450 - half, y: 325 - half, w: size, h: size };
}

// Every branch is centered on the hub's own center line (450,325) --
// hub size only affects where the branch's INNER end overlaps the hub,
// never its centering, so branches from differently-sized hubs still
// line up visually.
function branchRect(side, length, hub) {
  const half = CORR_W / 2;
  if (side === "N") return { x: 450 - half, y: hub.y - length, w: CORR_W, h: length + OVERLAP };
  if (side === "S") return { x: 450 - half, y: hub.y + hub.h - OVERLAP, w: CORR_W, h: length + OVERLAP };
  if (side === "E") return { x: hub.x + hub.w - OVERLAP, y: 325 - half, w: length + OVERLAP, h: CORR_W };
  return { x: hub.x - length, y: 325 - half, w: length + OVERLAP, h: CORR_W }; // W
}

function branchLength(side, hub) {
  if (side === "N") return hub.y - EDGE_MARGIN;
  if (side === "S") return (MAZE_CANVAS_H - EDGE_MARGIN) - (hub.y + hub.h);
  if (side === "E") return (MAZE_CANVAS_W - EDGE_MARGIN) - (hub.x + hub.w);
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

function cornerTorches(hub) {
  const inset = 6;
  return [
    { x: hub.x + inset, y: hub.y + inset },
    { x: hub.x + hub.w - inset, y: hub.y + hub.h - inset },
  ];
}

// ============================================================================
// Room graph
// ============================================================================

const rooms = {};

function makeRoom(id, hubSize) {
  const hub = makeHub(hubSize);
  const r = {
    id, hub,
    isWrong: hubSize < MAIN_HUB_SIZE,
    floors: { hub },
    exits: [],
    torches: cornerTorches(hub),
  };
  rooms[id] = r;
  return r;
}

// Wires two rooms together through a matching pair of full-length branches:
// crossing sideA's far trigger in idA transitions into idB (landing at
// sideB's spawn point), and crossing sideB's far trigger in idB transitions
// right back into idA (landing at sideA's spawn point). Every connection is
// a real, walkable, edge-to-edge corridor -- nothing is ever a local stub.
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

makeRoom("room0", MAIN_HUB_SIZE);
makeRoom("room1", MAIN_HUB_SIZE);
makeRoom("room2", MAIN_HUB_SIZE);
makeRoom("room3", MAIN_HUB_SIZE);
makeRoom("room4", MAIN_HUB_SIZE);
makeRoom("room5", MAIN_HUB_SIZE);

makeRoom("w0s", WRONG_HUB_SIZE);
makeRoom("w0w", WRONG_HUB_SIZE);
makeRoom("w0w2", WRONG_HUB_SIZE);
makeRoom("w1", WRONG_HUB_SIZE);
makeRoom("w2", WRONG_HUB_SIZE);
makeRoom("w3a", WRONG_HUB_SIZE);
makeRoom("w3b", WRONG_HUB_SIZE);
makeRoom("w3b2", WRONG_HUB_SIZE);
makeRoom("w4", WRONG_HUB_SIZE);
makeRoom("w5", WRONG_HUB_SIZE);

// The main loop -- each connection's side pair is the one CLOCKWISE turn
// that keeps the loop going (enter W, correct exit S; enter N, correct
// exit W; and so on -- the same "always turn right" rule as before, just
// no longer computed at runtime since every connection is hand-placed).
connect("room0", "E", "room1", "W");
connect("room1", "S", "room2", "N");
connect("room2", "W", "room3", "E");
connect("room3", "N", "room4", "S");
connect("room4", "E", "room5", "W");

// Wrong turns off the loop. Depth capped at two rooms (w0w->w0w2 and
// w3b->w3b2 are the only two-deep chains; everything else dead-ends
// immediately).
connect("room0", "S", "w0s", "N");
connect("room0", "W", "w0w", "E");
connect("w0w", "W", "w0w2", "E");

connect("room1", "E", "w1", "W");
connect("room2", "E", "w2", "W");
connect("room3", "W", "w3a", "E");
connect("room3", "S", "w3b", "N");
connect("w3b", "S", "w3b2", "N");
connect("room4", "N", "w4", "S");
connect("room5", "N", "w5", "S");

// ============================================================================
// Room 0's special mechanic -- the permanent electrified wall. North is a
// hand-built shaft (not a normal branch): hub -> wall -> orb -> the loop's
// landing spot, all one continuous (but wall-gated) rect. Room 5's correct
// exit bypasses the wall entirely, landing past it -- this is the one
// connection in the graph that's deliberately one-directional.
// ============================================================================

const NORTH_SHAFT = { x: 415, y: -50, w: CORR_W, h: 365 }; // overlaps room0's hub (y275-375)
const WALL_BLOCK = { x: 415, y: 230, w: CORR_W, h: 8 };
const WALL_CONTACT_ZONE = { x: 403, y: 222, w: 94, h: 24 };
const ESCAPE_ORB = { x: 450, y: 140, r: 26 }; // ~82px north of the wall -- well within fog range once you're at it
const NORTH_LANDING = { x: 450, y: 10 };

rooms.room0.floors.northShaft = NORTH_SHAFT;
rooms.room0.torches.push({ x: 450, y: 140 }); // beside the orb
rooms.room0.spawnPoint = { x: 450, y: 400 }; // initial start, south of the hub

{
  const r5 = rooms.room5;
  const lenS = branchLength("S", r5.hub);
  r5.floors["b_S"] = branchRect("S", lenS, r5.hub);
  r5.exits.push({ side: "S", trigger: triggerFor("S", r5.hub, lenS), toRoom: "room0", toSpawn: NORTH_LANDING });
}

// ============================================================================
// Tiger placement — a man-eating tiger waits at the end of SOME of the
// terminal wrong rooms (the ones with nothing beyond them but a way back;
// the two rooms that continue on to a second wrong room, w0w and w3b, are
// mid-chain, not "the end," so they're never candidates). Each candidate
// independently has a 50% chance. The actual roll lives in game.js
// (MAZE.rollTigerRooms()) rather than here, so it can re-run on every
// restart -- a true page load AND a death-respawn both count as
// "restarted" -- not just once when this file first loads.
// ============================================================================

const TIGER_ROOM_CANDIDATES = ["w0s", "w0w2", "w1", "w2", "w3a", "w3b2", "w4", "w5"];
const TIGER_CHANCE = 0.5;
const TIGER_SPAWN = { x: 450, y: 325 }; // every room's own hub center, in its own local frame

const MAZE = {
  start: rooms.room0.spawnPoint,
  playerR: 13,
  startRoomId: "room0",

  rooms,
  hiddenFloorKeys: [], // nothing is invisible here -- every corridor (right or wrong) renders identically

  wallBlock: WALL_BLOCK,
  wallContactZone: WALL_CONTACT_ZONE,
  escapeOrb: ESCAPE_ORB,
  orbHaloColor: "rgba(120, 170, 255, 0.9)",

  floorLitMain: FLOOR_LIT_MAIN,
  floorLitWrong: FLOOR_LIT_WRONG,

  tigerRoomCandidates: TIGER_ROOM_CANDIDATES,
  tigerChance: TIGER_CHANCE,
  tigerSpawn: TIGER_SPAWN,
};
