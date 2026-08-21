// Level 21 — "Ask the Other Statue," built up as a three-room sequence
// instead of dropping the player straight into the finished mechanism.
// Each room reuses the exact same physical template (one ROOM + one
// ENTRY_VERT, matching the room+rocks family's own footprint) since only
// one room is ever live at a time (see game.js's state.roomId) -- there's
// no need for each to occupy a different patch of the coordinate space,
// same "currentFloors() picks whichever room's rects are live" convention
// levels 16-19 already use.
//
// The query mechanism is a WHO/DOOR token altar: walk over a WHO pickup
// (Self, or -- once discovered -- Other) and a DOOR pickup to carry them,
// then walk into an altar zone (always positioned where the original
// single-room version's bare lever used to sit) to deposit both at once
// and fire one query. Each statue's own altar seals after firing -- same
// one-shot spirit the original lever had, just requiring two tokens
// instead of one touch.
//
// Room 1 (self, verified) -- one statue, one door, zero real risk.
// Room 2 (self vs other, contrast) -- two statues with opposite,
// session-rolled natures; Self alone is provably contradictory between
// them, Other alone is provably reliable (see game.js's room2Query for
// the actual proof). Room 3 (final chamber) -- the original two-statue/
// two-lever-pipe wiring, untouched, gated behind the altar (WHO=Other
// required) instead of a bare lever, plus a commit lever at each door
// that seals off whichever door wasn't chosen the instant it's pulled.
"use strict";

const ROOM = { x: 250, y: 125, w: 400, h: 260 }; // x:250-650, y:125-385, center (450,255)
const ENTRY_VERT = { x: 415, y: 350, w: 70, h: 295 }; // y:350-645, overlaps room's bottom by 35px

const CORRIDOR_W = 70;
const BRANCH_DEPTH = 150;
const OVERLAP = 40;

function doorFloor(x) {
  return { x: x - CORRIDOR_W / 2, y: ROOM.y - BRANCH_DEPTH, w: CORRIDOR_W, h: BRANCH_DEPTH + OVERLAP };
}

// The wrong door's floor gives way ~90px past the room's own top wall;
// the escape orb (room 3's real one) sits a little further still (130px
// in), near its branch's own dead end. Both reused verbatim from the
// original single-room version.
const TRAP_TRIGGER_Y = ROOM.y - 90;
const ORB_Y = ROOM.y - 130;

const DOOR_X = { A: 350, B: 550, SOLO: 450 };

const STATUE_Y = ROOM.y + 90;      // 215 -- same height the original version settled on
const ALTAR_Y = ROOM.y + 150;      // 275 -- each statue's own query altar (was the bare lever spot)
const COMMIT_Y = ROOM.y + 20;      // 145 -- room 3's commit levers, right at each door's mouth
const WHO_TOKEN_Y = ROOM.y + 185;  // 310 -- bottom row, clear of the entry corridor's x-range (415-485)

const STATUE_COLLIDE_R = 30; // same solid-obstacle radius as the original version
const TOKEN_R = 20;          // WHO/DOOR pickup trigger radius
const ALTAR_R = 26;          // deposit trigger radius
const COMMIT_R = 22;         // room 3 commit-lever trigger radius

function statuePos(x) { return { x, y: STATUE_Y }; }
function altarPos(x) { return { x, y: ALTAR_Y, r: ALTAR_R }; }
function commitPos(x) { return { x, y: COMMIT_Y, r: COMMIT_R }; }
// Door tokens sit to the OUTER side of their matching statue -- 70px
// further from room-center than the statue itself, comfortably clear of
// both the statue's own 30px collision circle and the entry corridor.
function doorTokenPos(x, outward) { return { x: x + outward, y: STATUE_Y, r: TOKEN_R }; }

// ============================================================================
// Room 1 -- self, verified. One statue, one door, dead-centered.
// ============================================================================
const ROOM1 = {
  id: "room1",
  floors: { room: ROOM, entryVert: ENTRY_VERT, door: doorFloor(DOOR_X.SOLO) },
  doors: { SOLO: { x: DOOR_X.SOLO } },
  statues: { SOLO: statuePos(DOOR_X.SOLO) },
  altars: { SOLO: altarPos(DOOR_X.SOLO) },
  whoTokens: { self: { x: DOOR_X.SOLO, y: WHO_TOKEN_Y, r: TOKEN_R } },
  doorTokens: { SOLO: doorTokenPos(DOOR_X.SOLO, 70) },
};

// ============================================================================
// Room 2 -- self vs other, contrast. Two statues, two doors, same
// left/right layout the original single-room version used.
// ============================================================================
const ROOM2 = {
  id: "room2",
  floors: { room: ROOM, entryVert: ENTRY_VERT, doorA: doorFloor(DOOR_X.A), doorB: doorFloor(DOOR_X.B) },
  doors: { A: { x: DOOR_X.A }, B: { x: DOOR_X.B } },
  statues: { A: statuePos(DOOR_X.A), B: statuePos(DOOR_X.B) },
  altars: { A: altarPos(DOOR_X.A), B: altarPos(DOOR_X.B) },
  whoTokens: {
    self: { x: 390, y: WHO_TOKEN_Y, r: TOKEN_R },
    other: { x: 510, y: WHO_TOKEN_Y, r: TOKEN_R }, // the discovery beat -- present but "not explained"
  },
  doorTokens: {
    A: doorTokenPos(DOOR_X.A, -70),
    B: doorTokenPos(DOOR_X.B, 70),
  },
};

// ============================================================================
// Room 3 -- final chamber. Same statue/altar layout as room 2, plus a
// commit lever planted at each door's own mouth.
// ============================================================================
const ROOM3 = {
  id: "room3",
  floors: { room: ROOM, entryVert: ENTRY_VERT, doorA: doorFloor(DOOR_X.A), doorB: doorFloor(DOOR_X.B) },
  doors: { A: { x: DOOR_X.A }, B: { x: DOOR_X.B } },
  statues: { A: statuePos(DOOR_X.A), B: statuePos(DOOR_X.B) },
  altars: { A: altarPos(DOOR_X.A), B: altarPos(DOOR_X.B) },
  whoTokens: {
    self: { x: 390, y: WHO_TOKEN_Y, r: TOKEN_R },
    other: { x: 510, y: WHO_TOKEN_Y, r: TOKEN_R },
  },
  doorTokens: {
    A: doorTokenPos(DOOR_X.A, -70),
    B: doorTokenPos(DOOR_X.B, 70),
  },
  commitLevers: {
    A: commitPos(DOOR_X.A),
    B: commitPos(DOOR_X.B),
  },
};

const MAZE = {
  start: { x: 450, y: 465 },
  playerR: 13,

  rooms: { room1: ROOM1, room2: ROOM2, room3: ROOM3 },
  doorX: DOOR_X,
  statueCollideR: STATUE_COLLIDE_R,
  pipeDepthY: ROOM.y + 190,
  trapTriggerY: TRAP_TRIGGER_Y,
  orbY: ORB_Y,

  objectiveR: 26,
  orbHaloColor: "rgba(90, 220, 140, 0.9)",

  torches: [
    { x: ROOM.x + 6, y: ROOM.y + ROOM.h / 2 },
    { x: ROOM.x + ROOM.w - 6, y: ROOM.y + ROOM.h / 2 },
  ],
};
