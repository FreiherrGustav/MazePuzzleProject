// Level 18 — "The Sconce Chain". Same one-large-room + 10-hidden-door
// geometry as level 13/15/17, but each door now leads to a real,
// independently-rendered small room (same shape as a level27-32 "4-way
// maze" dead-end room) instead of a button/trap in the shared frame. Each
// destination room has 3 sconces on its 3 non-entrance walls; which one
// (if any) is unlit tells the player which hub side to try next. Chain 4
// correct guesses to unlock a hidden path at the hub's own top-center into
// the escape room. A wrong guess risks whatever trap that specific room
// rolled (tiger/floor/portal), same trio every dead end in this project
// uses -- an empty roll is simply harmless, same as everywhere else.
//
// Two coordinate frames share this one file: the HUB (one shared frame,
// same convention as level13/15/17 -- multiHub geometry, `button` proximity
// circles rather than the generic connect()/exits side+threshold system,
// since that system can't tell apart two exits on the same cardinal side --
// confirmed this exact failure mode this session with the level32 detour
// bug) and each destination ROOM (independently recentered at local
// (450,325), exactly like level27-32's own dead-end rooms).
"use strict";

const CANVAS_W = 900, CANVAS_H = 650;
const CORR_W = 70;
const MAIN_HUB_SIZE = 130;

// ---------------------------------------------------------------------------
// Hub frame (shared, single coordinate space)
// ---------------------------------------------------------------------------

const HUB_ROOM = { x: 250, y: 125, w: 400, h: 260 }; // x:250-650, y:125-385, center (450,255)
const ENTRY_VERT = { x: 415, y: 350, w: 70, h: 295 }; // south spawn corridor, y:350-645

// The hidden path north -- genuinely not part of the floor union (not just
// undecorated, like every other hidden branch) until state.correctCount
// reaches 4, same convention level15's own Invisible Door uses
// (EXTRA_FLOOR_KEY excluded from currentFloorList() unless it's this
// round's answer). Nothing to walk on, nothing to see, until it's earned.
const NORTH_BRANCH = { x: 415, y: 15, w: 70, h: 150 }; // y:15-165, overlaps HUB_ROOM's north edge by 40
const ESCAPE_ORB = { x: 450, y: 32, r: 20 };

function hiddenRoomsList() {
  const BRANCH_DEPTH = 110;
  const OVERLAP = 40;
  const BUTTON_INSET = 24;

  function top(x, numeral) {
    return {
      numeral, hubSide: "top",
      floor: { x: x - CORR_W / 2, y: HUB_ROOM.y - BRANCH_DEPTH, w: CORR_W, h: BRANCH_DEPTH + OVERLAP },
      button: { x, y: HUB_ROOM.y - BRANCH_DEPTH + BUTTON_INSET, r: 24 },
      roomMouth: { x, y: HUB_ROOM.y + OVERLAP - BUTTON_INSET },
      numeralPos: { x, y: HUB_ROOM.y + 25 },
    };
  }
  function bottom(x, numeral) {
    return {
      numeral, hubSide: "bottom",
      floor: { x: x - CORR_W / 2, y: HUB_ROOM.y + HUB_ROOM.h - OVERLAP, w: CORR_W, h: BRANCH_DEPTH + OVERLAP },
      button: { x, y: HUB_ROOM.y + HUB_ROOM.h + BRANCH_DEPTH - BUTTON_INSET, r: 24 },
      roomMouth: { x, y: HUB_ROOM.y + HUB_ROOM.h - OVERLAP + BUTTON_INSET },
      numeralPos: { x, y: HUB_ROOM.y + HUB_ROOM.h - 25 },
    };
  }
  function left(y, numeral) {
    return {
      numeral, hubSide: "left",
      floor: { x: HUB_ROOM.x - BRANCH_DEPTH, y: y - CORR_W / 2, w: BRANCH_DEPTH + OVERLAP, h: CORR_W },
      button: { x: HUB_ROOM.x - BRANCH_DEPTH + BUTTON_INSET, y, r: 24 },
      roomMouth: { x: HUB_ROOM.x + OVERLAP - BUTTON_INSET, y },
      numeralPos: { x: HUB_ROOM.x + 25, y },
    };
  }
  function right(y, numeral) {
    return {
      numeral, hubSide: "right",
      floor: { x: HUB_ROOM.x + HUB_ROOM.w - OVERLAP, y: y - CORR_W / 2, w: BRANCH_DEPTH + OVERLAP, h: CORR_W },
      button: { x: HUB_ROOM.x + HUB_ROOM.w + BRANCH_DEPTH - BUTTON_INSET, y, r: 24 },
      roomMouth: { x: HUB_ROOM.x + HUB_ROOM.w - OVERLAP + BUTTON_INSET, y },
      numeralPos: { x: HUB_ROOM.x + HUB_ROOM.w - 25, y },
    };
  }

  // Numerals are pure flavor -- the puzzle only ever cares about hubSide,
  // never which specific numeral a room happens to carry. Arranged so I/X
  // sit on top and VI/VII sit on bottom, matching the brief's own example.
  return [
    top(320, "X"), top(580, "I"),
    right(155, "II"), right(255, "III"), right(355, "IV"),
    bottom(580, "VI"), bottom(320, "VII"),
    left(355, "IX"), left(255, "VIII"), left(155, "V"),
  ];
}

const HIDDEN_ROOMS = hiddenRoomsList();

const FLOORS = { room: HUB_ROOM, entryVert: ENTRY_VERT, northBranch: NORTH_BRANCH };
const HIDDEN_FLOOR_KEYS = [];
HIDDEN_ROOMS.forEach((r, i) => {
  const key = "hidden" + i;
  FLOORS[key] = r.floor;
  HIDDEN_FLOOR_KEYS.push(key);
});

// ---------------------------------------------------------------------------
// Destination-room geometry (independently recentered local frame,
// (450,325), same convention level27-32's own dead-end rooms use).
// ---------------------------------------------------------------------------

const OPPOSITE = { N: "S", S: "N", E: "W", W: "E" };
const HUB_SIDE_TO_COMPASS = { top: "N", bottom: "S", left: "W", right: "E" };
const COMPASS_TO_HUB_SIDE = { N: "top", S: "bottom", W: "left", E: "right" };
const OPPOSITE_HUB_SIDE = { top: "bottom", bottom: "top", left: "right", right: "left" };

function makeHub(size) {
  const half = size / 2;
  return { x: 450 - half, y: 325 - half, w: size, h: size };
}
function branchRect(side, length, hub) {
  const half = CORR_W / 2;
  if (side === "N") return { x: 450 - half, y: hub.y - length, w: CORR_W, h: length + 35 };
  if (side === "S") return { x: 450 - half, y: hub.y + hub.h - 35, w: CORR_W, h: length + 35 };
  if (side === "E") return { x: hub.x + hub.w - 35, y: 325 - half, w: length + 35, h: CORR_W };
  return { x: hub.x - length, y: 325 - half, w: length + 35, h: CORR_W }; // W
}
function triggerFor(side, hub, length) {
  if (side === "N") return hub.y - length + 40;
  if (side === "S") return hub.y + hub.h + length - 40;
  if (side === "E") return hub.x + hub.w + length - 40;
  return hub.x - length + 40; // W
}
function spawnFor(side, hub, length) {
  if (side === "N") return { x: 450, y: hub.y - length + 65 };
  if (side === "S") return { x: 450, y: hub.y + hub.h + length - 65 };
  if (side === "E") return { x: hub.x + hub.w + length - 65, y: 325 };
  return { x: hub.x - length + 65, y: 325 }; // W
}
function wallCenter(side, hub) {
  if (side === "N") return { x: 450, y: hub.y };
  if (side === "S") return { x: 450, y: hub.y + hub.h };
  if (side === "E") return { x: hub.x + hub.w, y: 325 };
  return { x: hub.x, y: 325 }; // W
}

const ROOM_ENTRANCE_DEPTH = 110;

// Rolls this room's trap (same trio/weighting every dead end in this
// project already uses) and its sconce pattern -- which of its 3
// non-entrance walls (far + the 2 perpendiculars) is unlit, or none.
function rollTrap(chance) {
  if (Math.random() > chance) return null;
  const roll = Math.random();
  if (roll < 1 / 3) return "tiger";
  if (roll < 2 / 3) return "floor";
  return "portal";
}

function buildDestinationRoom(door, index, minotaurIndex) {
  const entranceSide = OPPOSITE[HUB_SIDE_TO_COMPASS[door.hubSide]];
  const hub = makeHub(MAIN_HUB_SIZE);
  const entranceBranch = branchRect(entranceSide, ROOM_ENTRANCE_DEPTH, hub);
  const farCompass = OPPOSITE[entranceSide];
  const perpendiculars = (entranceSide === "N" || entranceSide === "S") ? ["E", "W"] : ["N", "S"];
  const sconceWalls = [farCompass, ...perpendiculars]; // the room's own 3 non-entrance walls

  const options = [farCompass, perpendiculars[0], perpendiculars[1], null];
  const missingWall = options[Math.floor(Math.random() * options.length)];

  return {
    id: "room" + index,
    numeral: door.numeral,
    hubSide: door.hubSide,
    entranceSide,
    hub,
    floors: { hub, entrance: entranceBranch },
    trigger: triggerFor(entranceSide, hub, ROOM_ENTRANCE_DEPTH),
    spawn: spawnFor(entranceSide, hub, ROOM_ENTRANCE_DEPTH),
    sconces: sconceWalls.map((side) => ({ side, pos: wallCenter(side, hub), lit: side !== missingWall })),
    missingWall,
    trapType: rollTrap(0.6),
    isMinotaurRoom: index === minotaurIndex,
    // Just past the far wall, in the dark -- no floor connects there, so
    // it's visible (once close enough to see through the fog) but never
    // reachable. Only meaningful for isMinotaurRoom.
    minotaurSpot: (() => {
      const c = wallCenter(farCompass, hub);
      const pushDist = 90;
      if (farCompass === "N") return { x: c.x, y: c.y - pushDist };
      if (farCompass === "S") return { x: c.x, y: c.y + pushDist };
      if (farCompass === "E") return { x: c.x + pushDist, y: c.y };
      return { x: c.x - pushDist, y: c.y }; // W
    })(),
  };
}

// Given a destination room and the side it was JUST entered from (its own
// hubSide), resolves which hub side the player should try next -- the one
// fixed rule the whole puzzle hangs on. See maze-data.js's own header
// comment / DESIGN.md for the derivation.
function resolveHint(room) {
  if (room.missingWall === null) return OPPOSITE_HUB_SIDE[room.hubSide];
  const farCompass = OPPOSITE[room.entranceSide];
  if (room.missingWall === farCompass) return room.hubSide;
  return COMPASS_TO_HUB_SIDE[room.missingWall];
}

// One fixed slot always hosts the Minotaur vignette -- picking a
// left/right-entered room (rather than top/bottom) just so its far wall
// sits at a natural distance from the hub's own vertical corridors instead
// of on the same axis as the hidden north path.
const MINOTAUR_ROOM_INDEX = 2; // right(155, "II")

const DESTINATION_ROOMS = HIDDEN_ROOMS.map((door, i) => buildDestinationRoom(door, i, MINOTAUR_ROOM_INDEX));

const MAZE = {
  start: { x: 450, y: 465 },
  playerR: 13,

  floors: FLOORS,
  hiddenFloorKeys: HIDDEN_FLOOR_KEYS,
  hiddenRooms: HIDDEN_ROOMS,
  destinationRooms: DESTINATION_ROOMS,
  northBranchKey: "northBranch",
  escapeOrb: ESCAPE_ORB,
  objectiveR: ESCAPE_ORB.r,
  orbHaloColor: "rgba(90, 220, 140, 0.9)",

  torches: [
    { x: 450, y: HUB_ROOM.y + 6 },
    { x: HUB_ROOM.x + 6, y: HUB_ROOM.y + HUB_ROOM.h / 2 },
    { x: HUB_ROOM.x + HUB_ROOM.w - 6, y: HUB_ROOM.y + HUB_ROOM.h / 2 },
  ],
};
