// Level 34 -- "The Chamber of Echoes". Two rooms, one continuous trial: the
// Porter leads into the Relay (see shared/echo.js for the echo system).
//
// The rules both rooms are built on:
//   * A gate is open only while something -- the player or an echo -- stands on
//     its plate. Plates never kill.
//   * E drops an anvil on the player. That life replays beside the next one,
//     is flattened again on schedule, and the anvil stays as a weight.
//   * Echoes replay positions only. A closed gate does not stop them.
//
// The Porter (1 echo, 2 gates): the echo must stand on I, then walk to II.
// The Relay  (2 echoes, 4 gates): E works only in the anvil room.
//
// A room is data only:
//   floors -- walkable rects. Neighbouring areas are separated by a GATE_GAP
//             strip which only the gate's own rect bridges.
//   plates -- { id, x, y, r, n }  (n = the roman-numeral pips drawn on it)
//   gates  -- { id, y, plates, x, hold }  (y = top of the gap)
//   anvilRoom -- if set, E only works inside this rect
//   exit   -- the orb. In the Porter it leads on to the Relay.
"use strict";

const DOOR_CX = 450;
const CORRIDOR_W = 70;
const GATE_GAP = 20;   // must stay above one frame of movement (11.5px)
const GATE_OVERLAP = 30; // must stay at least 2 * playerR, or the floors don't join
const PLATE_R = 30;

function column(y, h) { return { x: DOOR_CX - CORRIDOR_W / 2, y, w: CORRIDOR_W, h }; }
function gateFloor(gate) { return { x: gate.x - CORRIDOR_W / 2, y: gate.y - GATE_OVERLAP, w: CORRIDOR_W, h: GATE_GAP + GATE_OVERLAP * 2 }; }
function plate(id, x, y, n) { return { id, x, y, r: PLATE_R, n }; }
// A gate is open while ANY of its plates is held. `hold` is how many seconds a
// slow gate takes to fall after the last weight leaves.
function gate(id, y, plates, x, hold) { return { id, y, x: x || DOOR_CX, plates, hold: hold || 0 }; }
const ANVIL_X = 635;

const HALL = { x: 150, y: 430, w: 600, h: 160 };
const START = { x: 450, y: 550 };

const PORTER = {
  id: "porter",
  title: "The Porter",
  floors: [HALL, column(270, 140), column(60, 190)],
  plates: [plate("I", 200, 510, 1), plate("II", 700, 510, 2)],
  gates: [gate("g1", 410, ["I"]), gate("g2", 250, ["II"])],
  exit: { x: DOOR_CX, y: 100 },
  maxEchoes: 1,
};

// Relay: E only works in the anvil room, so every echo ends there and helps
// only through the path it walked. Gate A is slow to fall, which is how the
// first life gets in with nothing to hold it.
const ANVIL_ROOM = { x: 545, y: 180, w: 205, h: 170 };
const RELAY = {
  id: "relay",
  title: "The Relay",
  floors: [
    HALL,
    { x: 180, y: 270, w: 305, h: 140 }, // the hidden chamber behind gate I
    column(160, 90),
    column(40, 100),
    { x: ANVIL_X - CORRIDOR_W / 2, y: 370, w: CORRIDOR_W, h: 90 }, // stair to the anvil gate
    ANVIL_ROOM,
  ],
  anvilRoom: ANVIL_ROOM,
  plates: [
    plate("I", 190, 510, 1), plate("II", 225, 340, 2), plate("III", 710, 510, 3),
    plate("A", 320, 555, 0), // n 0: marked with an anvil, not numerals
  ],
  gates: [
    gate("g1", 410, ["I"]), gate("g2", 250, ["II"]), gate("g3", 140, ["III"]),
    gate("gA", 350, ["A"], ANVIL_X, 2.5),
  ],
  exit: { x: DOOR_CX, y: 75 },
  maxEchoes: 2, // the minimum: see tools/echo-solver.js
};

const MAZE = {
  start: START,
  playerR: 13,
  rooms: { porter: PORTER, relay: RELAY },
  roomOrder: ["porter", "relay"],
  objectiveR: 22,
  orbHaloColor: "rgba(90, 220, 140, 0.9)",
  torches: [
    { x: HALL.x + 6, y: HALL.y + 30 },
    { x: HALL.x + HALL.w - 6, y: HALL.y + 30 },
    { x: DOOR_CX - 46, y: HALL.y + 8 },
    { x: DOOR_CX + 46, y: HALL.y + 8 },
  ],
};
