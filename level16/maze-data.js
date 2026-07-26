// Level 10 — same room + 10-hidden-room geometry as level 8/9, unchanged.
// This level's new mechanic: the correct hidden room (rock-count match)
// doesn't touch the electrified fence at all — pressing its button is
// silent and looks like it does nothing. What it actually does is add a
// hidden corridor to the floor union: a spoke from that ONE room's dead
// end out to a ring that runs all the way around the OUTSIDE of the room
// and its branches, then down to the escape orb — entering from below the
// fence's contact zone, so the electrified fence is bypassed entirely
// rather than ever becoming passable. See level10/game.js for how the
// ring/spoke/connector below get stitched together and gated behind that
// one button.
"use strict";

const ROOM = { x: 250, y: 125, w: 400, h: 260 }; // x:250-650, y:125-385, center (450,255)

const ENTRY_VERT = { x: 415, y: 350, w: 70, h: 295 }; // y:350-645, overlaps room's bottom by 35px

// The visual wall cap (rendered, level-1 style) partway down the entrance
// corridor. Never actually blocks collision — ENTRY_VERT is one
// continuous floor rect straight through it — but touching its contact
// zone electrifies the player (brief comic stun) until wallPassable. In
// this level wallPassable never becomes true; the fence is a permanent
// red herring, and the electrify-knockback (see game.js) makes it a real
// barrier all the same — the only way past is the hidden outer path.
const WALL_BLOCK = { x: 415, y: 606, w: 70, h: 8 };
const WALL_CONTACT_ZONE = { x: 403, y: 598, w: 94, h: 24 }; // y:598-622

// Shared with the hidden-room builder below and with the outer-ring
// geometry further down — hoisted here so both stay in sync.
const BRANCH_DEPTH = 110; // outward extension past the room wall
const OVERLAP = 40;       // overlap back into the room
const CORRIDOR_W = 70;    // branch/ring width, same convention as every other level's corridors
const BUTTON_INSET = 24;  // distance from the branch's outer dead-end

function hiddenRoomsList() {
  // `side` drives the numeral's reading direction in game.js — top/bottom
  // numerals sit upright, left numerals read bottom-to-top, right
  // numerals read top-to-bottom — and it's also what level10's game.js
  // uses to pick which of the four spoke shapes to build for the
  // correct room.
  // `roomMouth` is a second anchor point, mirroring `button`'s own
  // BUTTON_INSET but from the branch's INNER (room-facing) end instead of
  // its outer dead-end -- this is where a trap room's tiger spawns (see
  // game.js), not at the button itself. Spawning at the button put the
  // tiger right on top of the player the instant it woke (the player has
  // to be standing at the button for TIGER_WAKE_DELAY to even elapse),
  // so the catch and the wake cue landed on the same frame and the
  // roar/scream never had time to register as separate beats. roomMouth
  // gives it the branch's full depth to close, so the growl, then (once
  // the player bolts) the scream, both play out before the catch -- the
  // wake TIMING itself (TIGER_WAKE_DELAY) is untouched.
  function top(x, numeral) {
    return {
      numeral, side: "top",
      floor: { x: x - CORRIDOR_W / 2, y: ROOM.y - BRANCH_DEPTH, w: CORRIDOR_W, h: BRANCH_DEPTH + OVERLAP },
      button: { x, y: ROOM.y - BRANCH_DEPTH + BUTTON_INSET, r: 24 },
      roomMouth: { x, y: ROOM.y + OVERLAP - BUTTON_INSET },
      numeralPos: { x, y: ROOM.y + 25 },
    };
  }
  function bottom(x, numeral) {
    return {
      numeral, side: "bottom",
      floor: { x: x - CORRIDOR_W / 2, y: ROOM.y + ROOM.h - OVERLAP, w: CORRIDOR_W, h: BRANCH_DEPTH + OVERLAP },
      button: { x, y: ROOM.y + ROOM.h + BRANCH_DEPTH - BUTTON_INSET, r: 24 },
      roomMouth: { x, y: ROOM.y + ROOM.h - OVERLAP + BUTTON_INSET },
      numeralPos: { x, y: ROOM.y + ROOM.h - 25 },
    };
  }
  function left(y, numeral) {
    return {
      numeral, side: "left",
      floor: { x: ROOM.x - BRANCH_DEPTH, y: y - CORRIDOR_W / 2, w: BRANCH_DEPTH + OVERLAP, h: CORRIDOR_W },
      button: { x: ROOM.x - BRANCH_DEPTH + BUTTON_INSET, y, r: 24 },
      roomMouth: { x: ROOM.x + OVERLAP - BUTTON_INSET, y },
      numeralPos: { x: ROOM.x + 25, y },
    };
  }
  function right(y, numeral) {
    return {
      numeral, side: "right",
      floor: { x: ROOM.x + ROOM.w - OVERLAP, y: y - CORRIDOR_W / 2, w: BRANCH_DEPTH + OVERLAP, h: CORRIDOR_W },
      button: { x: ROOM.x + ROOM.w + BRANCH_DEPTH - BUTTON_INSET, y, r: 24 },
      roomMouth: { x: ROOM.x + ROOM.w - OVERLAP + BUTTON_INSET, y },
      numeralPos: { x: ROOM.x + ROOM.w - 25, y },
    };
  }

  return [
    top(320, "I"),
    top(580, "II"),
    right(155, "III"),
    right(255, "IV"),
    right(355, "V"),
    bottom(580, "VI"),
    bottom(320, "VII"),
    left(355, "VIII"),
    left(255, "IX"),
    left(155, "X"),
  ];
}

const HIDDEN_ROOMS = hiddenRoomsList();

const FLOORS = { room: ROOM, entryVert: ENTRY_VERT };
const HIDDEN_FLOOR_KEYS = [];
HIDDEN_ROOMS.forEach((r, i) => {
  const key = "hidden" + i;
  FLOORS[key] = r.floor;
  HIDDEN_FLOOR_KEYS.push(key);
});

// ============================================================================
// The outer ring — a rectangular loop running RING_GAP clear of every
// branch's dead end (not overlapping any of them — see below), plus two
// mirrored connectors (west AND east of the entrance corridor) dropping
// from the ring's south side down to the escape orb. None of this is ever
// added to `floors` above — it's collision-only, appended to game.js's
// floor list solely once the correct button is pressed, and never
// rendered (there's nothing to skip-render — it simply isn't part of
// MAZE.floors until then).
//
// RING_GAP is a genuine GAP, not an overlap: the ring's near edge sits
// RING_GAP past every branch's outward tip, so it never enters a branch's
// own floor rect. That matters because branches on the same wall share
// one x (or y) band — if the ring dipped into that band at all, it would
// pass within trigger range of EVERY button on that wall, not just the
// correct room's, letting the player accidentally set off a neighboring
// room's death/false-collapse just by walking the ring past it. Only the
// one per-session SPOKE (below, in game.js) is allowed to reach in close
// enough to touch a button — and it's shaped narrow enough (70px, exactly
// the correct room's own branch width) that it can't reach any neighbor's.
//
// Both escape connectors are routed to stay clear of WALL_CONTACT_ZONE
// (x:403-497, y:598-622) at every point: the west leg sits entirely west
// of x=403, the east leg entirely east of x=497, and both horizontal jogs
// into the escape orb sit entirely below y=622 — so walking the hidden
// path never triggers the fence's zap, unlike approaching from straight
// down the entrance corridor.
// ============================================================================

const RING_GAP = 40; // clearance between a branch's outward tip and the ring's near edge

const RING_NEAR_TOP = ROOM.y - BRANCH_DEPTH - RING_GAP;                    // -25
const RING_OUTER_TOP = RING_NEAR_TOP - CORRIDOR_W;                         // -95
const RING_NEAR_BOTTOM = ROOM.y + ROOM.h + BRANCH_DEPTH + RING_GAP;        // 535
const RING_OUTER_BOTTOM = RING_NEAR_BOTTOM + CORRIDOR_W;                   // 605
const RING_NEAR_LEFT = ROOM.x - BRANCH_DEPTH - RING_GAP;                   // 100
const RING_OUTER_LEFT = RING_NEAR_LEFT - CORRIDOR_W;                       // 30
const RING_NEAR_RIGHT = ROOM.x + ROOM.w + BRANCH_DEPTH + RING_GAP;         // 800
const RING_OUTER_RIGHT = RING_NEAR_RIGHT + CORRIDOR_W;                     // 870

const RING_TOP_RECT = { x: RING_OUTER_LEFT, y: RING_OUTER_TOP, w: RING_OUTER_RIGHT - RING_OUTER_LEFT, h: CORRIDOR_W };
const RING_BOTTOM_RECT = { x: RING_OUTER_LEFT, y: RING_NEAR_BOTTOM, w: RING_OUTER_RIGHT - RING_OUTER_LEFT, h: CORRIDOR_W };
const RING_LEFT_RECT = { x: RING_OUTER_LEFT, y: RING_OUTER_TOP, w: CORRIDOR_W, h: RING_OUTER_BOTTOM - RING_OUTER_TOP };
const RING_RIGHT_RECT = { x: RING_NEAR_RIGHT, y: RING_OUTER_TOP, w: CORRIDOR_W, h: RING_OUTER_BOTTOM - RING_OUTER_TOP };

// West leg: entirely west of the fence's contact zone (x<403 throughout).
const ESCAPE_CONNECTOR_VERT_WEST = { x: 320, y: RING_NEAR_BOTTOM, w: 70, h: 128 }; // y:535-663, x:320-390
const ESCAPE_JOG_WEST = { x: 320, y: 623, w: 200, h: 57 };                        // y:623-680, x:320-520

// East leg: mirrors the west one, entirely east of the zone (x>497 throughout).
const ESCAPE_CONNECTOR_VERT_EAST = { x: 530, y: RING_NEAR_BOTTOM, w: 70, h: 128 }; // y:535-663, x:530-600
const ESCAPE_JOG_EAST = { x: 380, y: 623, w: 200, h: 57 };                        // y:623-680, x:380-580

const MAZE = {
  start: { x: 450, y: 465 }, // 80px from the room (visible in fog), 145px from the wall (not visible)
  playerR: 13,

  floors: FLOORS,
  hiddenFloorKeys: HIDDEN_FLOOR_KEYS,
  wallBlock: WALL_BLOCK,
  wallContactZone: WALL_CONTACT_ZONE,
  hiddenRooms: HIDDEN_ROOMS,

  // Outer-path pieces, exposed individually (not just as a list) so
  // game.js can align each side's spoke against the matching ring
  // segment's exact coordinates.
  ringTop: RING_TOP_RECT,
  ringBottom: RING_BOTTOM_RECT,
  ringLeft: RING_LEFT_RECT,
  ringRight: RING_RIGHT_RECT,
  escapeConnectorVertWest: ESCAPE_CONNECTOR_VERT_WEST,
  escapeJogWest: ESCAPE_JOG_WEST,
  escapeConnectorVertEast: ESCAPE_CONNECTOR_VERT_EAST,
  escapeJogEast: ESCAPE_JOG_EAST,

  escapeOrb: { x: 450, y: 625, r: 26 },
  objectiveR: 26,
  orbHaloColor: "rgba(90, 220, 140, 0.9)",

  // Three wall-mounted torches around the room, same warm color as every
  // other level. The fourth (south wall, dead center) sat right at the
  // entrance corridor's mouth — omitted so the walkway into the room
  // isn't pre-lit. Unlike level 9, nothing moves these — level 10's twist
  // is entirely about the hidden path, not the lights.
  torches: [
    { x: 450, y: ROOM.y + 6 },
    { x: ROOM.x + 6, y: ROOM.y + ROOM.h / 2 },
    { x: ROOM.x + ROOM.w - 6, y: ROOM.y + ROOM.h / 2 },
  ],
};
