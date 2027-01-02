// Level 41 -- "The Summons". Three bells, three gates, one Minotaur.
"use strict";

const CORRIDOR_W = 70;
const GATE_GAP = 20;
const GATE_OVERLAP = 30;

// A gate across a corridor running down the screen (y is the top of the gap).
function gapFloor(g) {
  return { x: g.x - CORRIDOR_W / 2, y: g.y - GATE_OVERLAP, w: CORRIDOR_W, h: GATE_GAP + GATE_OVERLAP * 2 };
}

const HUB = { x: 600, y: 620 };

const MAZE = {
  world: { w: 1200, h: 900 },
  start: { x: 600, y: 785 },
  playerR: 13,
  floors: [
    // the hall, and its three wings
    { x: 450, y: 540, w: 300, h: 160 },
    { x: 180, y: 585, w: 300, h: 70 },
    { x: 720, y: 585, w: 300, h: 70 },
    { x: 565, y: 650, w: 70, h: 170 },
    { x: 565, y: 750, w: 290, h: 70 },
    // north: gate I, the gallery, gate II, the upper walk, gate III, out
    { x: 565, y: 490, w: 70, h: 90 },
    { x: 565, y: 360, w: 70, h: 110 },
    { x: 565, y: 320, w: 335, h: 70 },
    { x: 830, y: 280, w: 70, h: 80 },
    { x: 830, y: 190, w: 70, h: 70 },
    { x: 415, y: 190, w: 485, h: 70 },
    { x: 415, y: 140, w: 70, h: 90 },
    { x: 415, y: 40, w: 70, h: 80 },
  ],
  gates: [
    { id: "I", bell: "west", x: 600, y: 470, pitch: 0.6 },
    { id: "II", bell: "east", x: 865, y: 260, pitch: 0.9 },
    { id: "III", bell: "south", x: 450, y: 120, pitch: 1.2 },
  ],
  bells: [
    { id: "west", n: 1, x: 215, y: 620, r: 26, freq: 392 },
    { id: "east", n: 2, x: 985, y: 620, r: 26, freq: 523 },
    { id: "south", n: 3, x: 820, y: 785, r: 26, freq: 659 },
  ],
  // where he walks: each runs from the middle of the hall
  routes: {
    home: [HUB, { x: 600, y: 520 }],
    west: [HUB, { x: 215, y: 620 }],
    east: [HUB, { x: 985, y: 620 }],
    south: [HUB, { x: 600, y: 785 }, { x: 820, y: 785 }],
  },
  minoSpeed: 110,
  minoBlock: 45,
  carving: { x: 600, y: 735 },
  exit: { x: 450, y: 70 },

  maxEchoes: 3, // one life can do it
  objectiveR: 20,
  orbHaloColor: "rgba(90, 220, 140, 0.9)",
  torches: [
    { c: { r: 255, g: 140, b: 60 }, at: [[456, 546], [744, 546], [456, 694], [744, 694]] },
    { c: { r: 200, g: 60, b: 50 }, at: [[186, 591], [1014, 591]] },
    { c: { r: 90, g: 150, b: 255 }, at: [[571, 326], [894, 326]] },
    { c: { r: 80, g: 220, b: 140 }, at: [[421, 196], [894, 196]] },
  ],
};
