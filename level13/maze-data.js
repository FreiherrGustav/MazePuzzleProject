// Level 13 (redesign) — the old two-corridor fork is gone. The entrance
// corridor now opens into one large room, ringed by X hidden rooms placed
// with mirror symmetry (left-right AND top-bottom) around it. X is fixed
// at design time — see the note below — while WHICH hidden room holds the
// correct button re-randomizes every fresh load.
//
// Why X = 10: the room markers are Roman numerals I through X, which caps
// out at 10 as a single-symbol numeral (XI would need a second symbol,
// breaking the "I to X" range). 10 also comfortably fits with full mirror
// symmetry around a rectangular room: 2 hidden rooms on the top wall, 2 on
// the bottom (both pairs straddling center, clear of the entrance
// corridor which sits bottom-center), and 3 on each side wall (evenly
// spaced, centered on the room's vertical midpoint). 2+2+3+3 = 10, and
// both mirror axes hold exactly.
"use strict";

// Every hidden branch overlaps the room's wall by 40px (or the entrance
// corridor's own overlap of 35px) — comfortably past playerR=13's 26px
// minimum, avoiding the pinch-point issue documented since level 1.
//
// The room sits shifted up from its original position, and the entrance
// corridor runs much longer than it looks like it needs to — both so the
// electrified wall lands outside FOG_RADIUS (130, set in game.js) from
// the start position. The wall used to be only 35px from start (visible
// immediately, defeating the point of hiding it); it's now 145px away,
// comfortably past the fog edge, while the room itself is still only 80px
// from start — close enough to read as the level 2 lesson intends (the
// room should be visible from boot, just not what's beyond the wall).
const ROOM = { x: 250, y: 125, w: 400, h: 260 }; // x:250-650, y:125-385, center (450,255)

const ENTRY_VERT = { x: 415, y: 350, w: 70, h: 295 }; // y:350-645, overlaps room's bottom by 35px

// The visual wall cap (rendered, level-1 style) partway down the entrance
// corridor. Never actually blocks collision — ENTRY_VERT is one
// continuous floor rect straight through it — but touching its contact
// zone electrifies the player (brief comic stun) until the correct
// button has been found. The escape orb sits just past it, invisible and
// uncollectable until solved.
const WALL_BLOCK = { x: 415, y: 606, w: 70, h: 8 };
const WALL_CONTACT_ZONE = { x: 403, y: 598, w: 94, h: 24 }; // generous margin around WALL_BLOCK for reliable single-frame contact

function hiddenRoomsList() {
  // Defined as a function (not a static array) so the 10 entries can be
  // built from a compact per-wall spec — one source of truth for the
  // room-wall math, rather than 10 hand-typed rects that could drift out
  // of sync with each other.
  const BRANCH_DEPTH = 110; // outward extension past the room wall
  const OVERLAP = 40;       // overlap back into the room
  const CORRIDOR_W = 70;    // branch width, same convention as every other level's corridors
  const BUTTON_INSET = 24;  // distance from the branch's outer dead-end

  // `side` drives the numeral's reading direction in game.js — top/bottom
  // numerals sit upright, left numerals read bottom-to-top, right
  // numerals read top-to-bottom, so each one visually "faces" its own
  // door the way a sign would.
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

  // Clockwise from top-left, matching the numerals I through X. Left/right
  // y-positions are scaled to the room's shorter height (260, was 350) —
  // same ±100px spread from center instead of ±125, keeping all three
  // comfortably inside the room's margin-shrunk bounds.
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

// floors + hiddenFloorKeys follow the exact same convention every other
// level uses: everything in `floors` is part of the collidable union,
// but drawFloors() skips whatever key is listed in hiddenFloorKeys — so
// the 10 hidden rooms are fully walkable and never rendered, same
// technique as level 1's phantom branches and levels 4-7's hidden exits.
const FLOORS = { room: ROOM, entryVert: ENTRY_VERT };
const HIDDEN_FLOOR_KEYS = [];
HIDDEN_ROOMS.forEach((r, i) => {
  const key = "hidden" + i;
  FLOORS[key] = r.floor;
  HIDDEN_FLOOR_KEYS.push(key);
});

const MAZE = {
  start: { x: 450, y: 465 }, // 80px from the room (visible in fog), 145px from the wall (not visible)
  playerR: 13,

  floors: FLOORS,
  hiddenFloorKeys: HIDDEN_FLOOR_KEYS,
  wallBlock: WALL_BLOCK,
  wallContactZone: WALL_CONTACT_ZONE,
  hiddenRooms: HIDDEN_ROOMS,

  escapeOrb: { x: 450, y: 625, r: 26 },
  objectiveR: 26,
  orbHaloColor: "rgba(90, 220, 140, 0.9)",

  // Three wall-mounted torches around the room, same warm color as every
  // other level. The fourth (south wall, dead center) sat right at the
  // entrance corridor's mouth — removed so the walkway into the room
  // isn't pre-lit.
  torches: [
    { x: 450, y: ROOM.y + 6 },
    { x: ROOM.x + 6, y: ROOM.y + ROOM.h / 2 },
    { x: ROOM.x + ROOM.w - 6, y: ROOM.y + ROOM.h / 2 },
  ],
};
