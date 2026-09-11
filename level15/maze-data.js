// Level 15 — same one-large-room + 10-hidden-door geometry as level 13,
// plus one 11th door that gets no numeral at all: the Invisible Door,
// tucked into the one wall slot level 13's symmetric layout leaves empty
// (dead center of the top wall — level 13 only ever uses x=320/580 up
// there). The room displays a single riddle phrase at its center, freshly
// rolled by game.js every time the puzzle is (re)entered; decoding it is
// the only way to know which of the 11 doors is actually safe this round.
"use strict";

// Identical footprint to level 13 — same reasoning: hidden branches
// overlap the wall by 40px (past playerR=13's 26px pinch-point minimum),
// room sits close enough to spawn to read at a glance but the electrified
// wall lands outside FOG_RADIUS (130) until it's found.
const ROOM = { x: 250, y: 125, w: 400, h: 260 }; // x:250-650, y:125-385, center (450,255)

const ENTRY_VERT = { x: 415, y: 350, w: 70, h: 295 }; // y:350-645, overlaps room's bottom by 35px

const WALL_BLOCK = { x: 415, y: 606, w: 70, h: 8 };
const WALL_CONTACT_ZONE = { x: 403, y: 598, w: 94, h: 24 };

function hiddenRoomsList() {
  const BRANCH_DEPTH = 110;
  const OVERLAP = 40;
  const CORRIDOR_W = 70;
  const BUTTON_INSET = 24;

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

  // Same clockwise I-X layout as level 13, plus one extra top-center
  // branch (x=450) that gets no numeral — level 13's own layout never
  // uses that slot, so it reads as part of the plain wall to anyone who
  // hasn't specifically gone looking for an eleventh door.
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
    top(450, null), // the Invisible Door
  ];
}

const HIDDEN_ROOMS = hiddenRoomsList();
const EXTRA_ROOM_INDEX = HIDDEN_ROOMS.length - 1; // the unnumbered 11th door

const FLOORS = { room: ROOM, entryVert: ENTRY_VERT };
const HIDDEN_FLOOR_KEYS = [];
HIDDEN_ROOMS.forEach((r, i) => {
  const key = "hidden" + i;
  FLOORS[key] = r.floor;
  HIDDEN_FLOOR_KEYS.push(key);
});

// The 11 possible center-room riddle phrases, one fixed to each of the 11
// doors (the ten numerals plus the Invisible Door). `target` is the door
// THIS phrase actually opens — always the phrase's own numeral, never
// whatever number the phrase's wording happens to name (most of them
// name a different door on purpose, as a deliberate red herring: seeing
// "Door Nine" does NOT mean IX is safe, it means I is, because "Door
// Nine" is I's own fixed phrase). The pairing itself never changes
// between attempts -- only which one of the 11 gets displayed is
// re-rolled (see game.js's rollPuzzle()) -- so it's a fixed lookup a
// player can eventually learn through repeated attempts, not a cipher to
// decode from the wording itself.
const PUZZLE_PHRASES = [
  { target: "I", text: "Door Nine" },
  { target: "II", text: "Door Two" },
  { target: "III", text: "Door Indiscernible" },
  { target: "IV", text: "Door Five" },
  { target: "V", text: "Door Seven" },
  { target: "VI", text: "Door Veiled" },
  { target: "VII", text: "Very Important, Indeed", italic: true },
  { target: "VIII", text: "Very Interesting, Isn't It", italic: true },
  { target: "IX", text: "Door Six" },
  { target: "X", text: "Extra Door" },
  { target: "EXTRA", text: "Invisible Door" },
];

const MAZE = {
  start: { x: 450, y: 465 },
  playerR: 13,

  floors: FLOORS,
  hiddenFloorKeys: HIDDEN_FLOOR_KEYS,
  wallBlock: WALL_BLOCK,
  wallContactZone: WALL_CONTACT_ZONE,
  hiddenRooms: HIDDEN_ROOMS,
  extraRoomIndex: EXTRA_ROOM_INDEX,
  puzzlePhrases: PUZZLE_PHRASES,

  escapeOrb: { x: 450, y: 625, r: 26 },
  objectiveR: 26,
  orbHaloColor: "rgba(90, 220, 140, 0.9)",

  // Same three wall torches as level 13 — south wall dead center is left
  // dark so the entrance corridor's mouth isn't pre-lit.
  torches: [
    { x: 450, y: ROOM.y + 6 },
    { x: ROOM.x + 6, y: ROOM.y + ROOM.h / 2 },
    { x: ROOM.x + ROOM.w - 6, y: ROOM.y + ROOM.h / 2 },
  ],
};
