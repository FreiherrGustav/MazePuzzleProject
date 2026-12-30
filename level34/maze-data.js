// Level 34 -- "The Chamber of Echoes" (prototype). A short sequence of rooms
// teaching the Echo mechanic (see shared/echo.js): the player's previous life
// replays beside them and then settles where that life ended.
//
// Every room reuses the room+rocks family's footprint (one ROOM, one
// ENTRY_VERT, one door branch) -- only one room is live at a time, so they
// can all share the same coordinates, same convention as level 33.
//
// A room is data only:
//   plates  -- stone plates. Any actor (the player OR any echo) standing on
//              one holds it down. `lethal` plates are sacrificial: stand on
//              one for SACRIFICE_DWELL seconds and the floor gives way (see
//              game.js); the echo of that life then keeps the plate held.
//   need    -- plate ids that must ALL be held for the door to stay open.
//   maxEchoes -- how many previous lives are kept (oldest dropped first).
"use strict";

const ROOM = { x: 250, y: 125, w: 400, h: 260 }; // x:250-650, y:125-385, center (450,255)
const ENTRY_VERT = { x: 415, y: 350, w: 70, h: 295 }; // y:350-645, overlaps room's bottom by 35px

const CORRIDOR_W = 70;
const BRANCH_DEPTH = 150;
const OVERLAP = 40;
const DOOR_CX = 450;

function doorFloor(x) {
  return { x: x - CORRIDOR_W / 2, y: ROOM.y - BRANCH_DEPTH, w: CORRIDOR_W, h: BRANCH_DEPTH + OVERLAP };
}

const PLATE_R = 30;
function plate(id, x, y, lethal) { return { id, x, y, r: PLATE_R, lethal: !!lethal }; }

// Room 1 -- one sacrificial plate. The whole lesson: the door opens while
// you stand on it, but you cannot stay.
const ROOM1 = {
  id: "room1",
  floors: { room: ROOM, entryVert: ENTRY_VERT },
  doorFloor: doorFloor(DOOR_CX),
  plates: [plate("A", 450, 235, true)],
  need: ["A"],
  maxEchoes: 1,
};

// Room 2 -- two sacrificial plates, both needed at once. Two lives, two
// echoes (the third life walks through).
const ROOM2 = {
  id: "room2",
  floors: { room: ROOM, entryVert: ENTRY_VERT },
  doorFloor: doorFloor(DOOR_CX),
  plates: [plate("A", 335, 250, true), plate("B", 565, 250, true)],
  need: ["A", "B"],
  maxEchoes: 2,
};

const MAZE = {
  start: { x: 450, y: 465 },
  playerR: 13,

  rooms: { room1: ROOM1, room2: ROOM2 },
  roomOrder: ["room1", "room2"],
  doorX: DOOR_CX,
  exitY: ROOM.y - 80,   // the exit orb sits here, inside the door's branch (y=45, on screen)
  objectiveR: 26,
  orbHaloColor: "rgba(90, 220, 140, 0.9)",

  doorTorches: [
    { x: DOOR_CX - 50, y: ROOM.y + 8 },
    { x: DOOR_CX + 50, y: ROOM.y + 8 },
  ],
  torches: [
    { x: ROOM.x + 6, y: ROOM.y + ROOM.h / 2 },
    { x: ROOM.x + ROOM.w - 6, y: ROOM.y + ROOM.h / 2 },
  ],
};
