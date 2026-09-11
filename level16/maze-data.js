// Level 16 — "Atmosphere Factory" (ten-color sequence puzzle). Reuses the
// room+rocks family's shared base layout verbatim -- `hiddenRoomsList()`,
// the same ring-of-10 mirror-symmetric branch generator levels 12-14 (and
// 16) already established, copied here unchanged rather than building new
// geometry from scratch. This is a genuinely new mechanic within that
// base, not a variant of the rock-counting/button-role systems those
// levels use: no rocks, no button roles, no death/falseCollapse/tiger
// rooms at all. Instead, ten colored floor tiles sit directly in the
// central room (visible, walkable-over, one color each, no repeats), and
// the ten hidden rooms are purely informational this time -- each one
// eventually reveals (via the project's existing dwell-time proximity
// tell, not a new detection method -- see game.js) which color belongs at
// that room's own fixed sequence position. Room I's numeral already means
// "step 1" in this family's existing convention; the new part is the
// colored mist tint that room reveals, telling you WHICH color step 1
// actually is. Stepping the ten tiles in that order, in one unbroken run,
// unlocks the exit -- reusing the family's own electrified-wall/
// sealed-wall-becomes-passable pattern, its simplest form (a straight
// toggle, no collapse-timer race, since nothing here is meant to kill you).
"use strict";

// Identical to level 12's own numbers -- same reasoning documented there
// for why the room sits shifted up and the entrance corridor runs long
// (keeping the electrified wall just past FOG_RADIUS from the start).
const ROOM = { x: 250, y: 125, w: 400, h: 260 }; // x:250-650, y:125-385, center (450,255)
const ENTRY_VERT = { x: 415, y: 350, w: 70, h: 295 };

const WALL_BLOCK = { x: 415, y: 606, w: 70, h: 8 };
const WALL_CONTACT_ZONE = { x: 403, y: 598, w: 94, h: 24 };

// ============================================================================
// The room+rocks family's own hidden-branch generator, copied verbatim
// from level 12 -- one source of truth for the ring-of-10 wall math,
// reused rather than reinvented. `button` (each room's own dwell-tell
// anchor here, not a press-button) and `roomMouth` are kept even though
// this level never spawns a tiger or wires a real button click, purely so
// this stays a drop-in copy of the shared generator rather than a
// diverging fork of it.
// ============================================================================

function hiddenRoomsList() {
  const BRANCH_DEPTH = 110;
  const OVERLAP = 40;
  const CORRIDOR_W = 70;
  const BUTTON_INSET = 24;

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

// ============================================================================
// The ten-color mechanic.
// ============================================================================

// Ten distinct, easily-separable hues. This array's own ORDER never
// shuffles -- it's the fixed palette-to-tile-grid mapping (see TILES
// below), so the tiles themselves sit in the same place with the same
// color every session, staying learnable across replays. Only the
// REQUIRED STEP ORDER (SOLUTION_ORDER) is randomized.
const COLOR_PALETTE = [
  { name: "red", hex: "#e5484d" },
  { name: "orange", hex: "#f5a623" },
  { name: "yellow", hex: "#f2d94e" },
  { name: "green", hex: "#3ecf6c" },
  { name: "teal", hex: "#22c7c7" },
  { name: "blue", hex: "#4c8dff" },
  { name: "violet", hex: "#9b6bf2" },
  { name: "magenta", hex: "#e964c6" },
  { name: "brown", hex: "#b5651d" },
  { name: "white", hex: "#f0f0f0" },
];

// A plain 2x5 grid embedded in the central room's own floor -- no new
// floor rects needed (ROOM already covers this whole area), just visual
// + proximity-trigger circles. 75px column/row spacing is comfortably
// wider than 2x TILE_R (36px), so adjacent tiles' trigger circles can
// never touch, and both rows sit clear of the entrance corridor's own
// mouth (y:350-385) and every wall. Shrunk from the original 26 so the
// stone images read as tiles set into the floor rather than crowding it.
const TILE_R = 18;
function tileGrid() {
  const cols = [300, 375, 450, 525, 600];
  const rows = [195, 315];
  const tiles = [];
  let i = 0;
  rows.forEach((y) => {
    cols.forEach((x) => {
      tiles.push({ x, y, r: TILE_R, colorIndex: i });
      i++;
    });
  });
  return tiles;
}
const TILES = tileGrid();

// The one thing decided once per session: a random permutation of all 10
// color indices. SOLUTION_ORDER[k] is the color required at step k+1 --
// and, since HIDDEN_ROOMS is built in hiddenRoomsList()'s own fixed
// clockwise I-X order, also the color hidden room k's mist reveals once
// discovered: room I (step 1) tells you SOLUTION_ORDER[0], room II
// (step 2) tells you SOLUTION_ORDER[1], and so on. The room's existing
// numeral is what already means "this is step N" in this family's
// convention (levels 12-14/16 use it for "the correct room," here it's
// "the room for this sequence position") -- the new mist tint is what
// ties it to a specific color.
function shuffledIndices(n) {
  const a = [];
  for (let i = 0; i < n; i++) a.push(i);
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
  }
  return a;
}
const SOLUTION_ORDER = shuffledIndices(COLOR_PALETTE.length);
HIDDEN_ROOMS.forEach((room, i) => { room.requiredColorIndex = SOLUTION_ORDER[i]; });

// floors + hiddenFloorKeys: same convention every level in this project
// uses -- everything in `floors` is part of the collidable union, but
// drawFloors() skips whatever key is listed in hiddenFloorKeys, so the 10
// hidden rooms are fully walkable and never rendered as ordinary lit
// floor (their own mist tint, once revealed, is drawn separately).
const FLOORS = { room: ROOM, entryVert: ENTRY_VERT };
const HIDDEN_FLOOR_KEYS = [];
HIDDEN_ROOMS.forEach((r, i) => {
  const key = "hidden" + i;
  FLOORS[key] = r.floor;
  HIDDEN_FLOOR_KEYS.push(key);
});

const MAZE = {
  start: { x: 450, y: 465 },
  playerR: 13,

  floors: FLOORS,
  hiddenFloorKeys: HIDDEN_FLOOR_KEYS,
  wallBlock: WALL_BLOCK,
  wallContactZone: WALL_CONTACT_ZONE,
  hiddenRooms: HIDDEN_ROOMS,

  colorPalette: COLOR_PALETTE,
  tiles: TILES,
  solutionOrder: SOLUTION_ORDER,

  escapeOrb: { x: 450, y: 625, r: 26 },
  objectiveR: 26,
  orbHaloColor: "rgba(90, 220, 140, 0.9)",

  torches: [
    { x: 450, y: ROOM.y + 6 },
    { x: ROOM.x + 6, y: ROOM.y + ROOM.h / 2 },
    { x: ROOM.x + ROOM.w - 6, y: ROOM.y + ROOM.h / 2 },
  ],
};
