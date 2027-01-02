// Level 36 -- "The Errand". Level 34's choreography and level 35's tiger at
// once (see shared/echo.js). One earlier self runs an errand for you; another
// keeps the tiger busy while it does.
//
//   * Gate I, then gate II, stand between you and the exit. Each opens only
//     under steady weight on the plate with its mark.
//   * Plate I is in a niche across the tiger's ground, too narrow for it.
//   * Plate II is in a safe alcove.
//   * The tiger takes whoever steps on its ground first, and eats anyone it
//     catches, echoes included.
"use strict";

const CORRIDOR_W = 70;
const GATE_GAP = 20;
const GATE_OVERLAP = 30;

const GROUND = { x: 150, y: 190, w: 520, h: 290 };

function gapFloor(g) { return { x: g.x - CORRIDOR_W / 2, y: g.y - GATE_OVERLAP, w: CORRIDOR_W, h: GATE_GAP + GATE_OVERLAP * 2 }; }

const MAZE = {
  start: { x: 500, y: 550 },
  playerR: 13,
  ground: GROUND,
  // Floors the tiger can follow you onto.
  floors: [
    GROUND,
    { x: 430, y: 450, w: 150, h: 140 }, // the den you start in
    { x: 150, y: 515, w: 310, h: 70 },  // alcove with plate II
    { x: 550, y: 500, w: 250, h: 70 },  // passage to the gates
    { x: 760, y: 420, w: 70, h: 150 },
    { x: 760, y: 260, w: 70, h: 140 },
    { x: 760, y: 50, w: 70, h: 190 },
  ],
  // Too narrow for the tiger.
  niche: { x: 55, y: 195, w: 125, h: 46 },
  plates: [
    { id: "I", x: 84, y: 218, r: 22, n: 1 },
    { id: "II", x: 190, y: 550, r: 28, n: 2 },
  ],
  gates: [
    { id: "g1", x: 795, y: 400, plate: "I" },
    { id: "g2", x: 795, y: 240, plate: "II" },
  ],
  exit: { x: 795, y: 90 },
  tigerHome: { x: 240, y: 240 }, // asleep outside the niche: a lone dash cannot beat it
  maxEchoes: 2,
  objectiveR: 22,
  orbHaloColor: "rgba(90, 220, 140, 0.9)",
  torches: [
    { x: 436, y: 540 },
    { x: 574, y: 470 },
  ],
  bones: [[205, 430], [300, 215], [390, 405], [520, 260], [610, 440], [640, 215], [250, 330], [565, 355], [190, 250], [430, 330]],
};
