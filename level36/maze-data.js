// Level 36 -- "The Feeding". An earlier self is bait (see shared/echo.js).
//
// The rules (learned by watching, never written on screen):
//   * The tiger wakes when someone steps on its ground, and after a moment
//     charges whoever got there first. It is faster than you.
//   * While eating, napping and walking home it ignores everyone.
//   * It naps where it ate, and it is heavy enough to hold a plate.
//
// The Meal (room 1): the tiger sleeps across the only way out. Get it to eat
// somewhere else.
// The Full Belly (room 2): the gate needs steady weight on a plate out on the
// tiger's ground. Get it to nap there.
"use strict";

const CORRIDOR_W = 70;
const GATE_GAP = 20;
const GATE_OVERLAP = 30;

const GROUND = { x: 150, y: 250, w: 600, h: 220 };
const DEN = { x: 330, y: 440, w: 240, h: 150 }; // the safe chamber you start in

// A barrier across a vertical corridor: `y` is the top of the gap.
function gapFloor(g) { return { x: g.x - CORRIDOR_W / 2, y: g.y - GATE_OVERLAP, w: CORRIDOR_W, h: GATE_GAP + GATE_OVERLAP * 2 }; }

const MEAL = {
  id: "meal",
  title: "The Meal",
  floors: [DEN, { x: 150, y: 260, w: 600, h: 210 }, { x: 415, y: 60, w: 70, h: 180 }],
  tigerHome: { x: 450, y: 285 },
  mouth: { x: 450, y: 240 }, // passable only while the tiger is somewhere else
  plate: null,
  gate: null,
  exit: { x: 450, y: 100 },
  maxEchoes: 1,
};

const BELLY = {
  id: "belly",
  title: "The Full Belly",
  floors: [
    DEN, GROUND,
    { x: 540, y: 500, w: 300, h: 70 },  // passage to the gate, off the tiger's ground
    { x: 770, y: 360, w: 70, h: 210 },
    { x: 770, y: 60, w: 70, h: 280 },
  ],
  tigerHome: { x: 470, y: 290 },
  mouth: null,
  plate: { x: 230, y: 310, r: 30 },
  gate: { x: 805, y: 340 },
  exit: { x: 805, y: 100 },
  maxEchoes: 1,
};

const MAZE = {
  start: { x: 450, y: 550 },
  playerR: 13,
  ground: GROUND,
  rooms: { meal: MEAL, belly: BELLY },
  roomOrder: ["meal", "belly"],
  objectiveR: 22,
  orbHaloColor: "rgba(90, 220, 140, 0.9)",
  torches: [
    { x: DEN.x + 6, y: DEN.y + 90 },
    { x: DEN.x + DEN.w - 6, y: DEN.y + 90 },
  ],
  bones: [[205, 430], [300, 285], [370, 405], [520, 345], [610, 440], [690, 300], [420, 330], [565, 275], [255, 370]],
};
