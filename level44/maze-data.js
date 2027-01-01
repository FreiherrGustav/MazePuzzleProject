// Level 44 -- "The Bell Cloister". A walk round a barred court, four bells in
// its four wings, and gates that only let each new life a little further.
"use strict";

const CORRIDOR_W = 70;
const GATE_GAP = 20;
const GATE_OVERLAP = 30;

// A gate across a corridor running down the screen (y is the top of the gap).
function gapFloor(g) {
  return { x: g.x - CORRIDOR_W / 2, y: g.y - GATE_OVERLAP, w: CORRIDOR_W, h: GATE_GAP + GATE_OVERLAP * 2 };
}

const SIGNS = ["circle", "triangle", "square", "cross"];
const ask = (x, y, a, b) => ({ x, y, r: 20, ask: a + b, pair: [a, b] });
const test = (x, y) => ({ x, y, r: 20, ask: "test" });

const MAZE = {
  world: { w: 1500, h: 1500 },
  start: { x: 750, y: 1285 },
  playerR: 13,
  floors: [
    // the walk: bottom, left (twice broken), top, right (dead end)
    { x: 265, y: 1165, w: 730, h: 70 },
    { x: 265, y: 1020, w: 70, h: 215 },
    { x: 265, y: 520, w: 70, h: 480 },
    { x: 265, y: 265, w: 70, h: 235 },
    { x: 265, y: 265, w: 970, h: 70 },
    { x: 1165, y: 265, w: 70, h: 235 },
    { x: 1165, y: 520, w: 70, h: 380 },
    // south: where you wake, the first bell and listening plate
    { x: 715, y: 1200, w: 70, h: 120 },
    { x: 865, y: 1200, w: 70, h: 140 },
    { x: 465, y: 1200, w: 70, h: 140 },
    // west
    { x: 160, y: 715, w: 140, h: 70 },
    { x: 300, y: 715, w: 140, h: 70 },
    { x: 160, y: 865, w: 140, h: 70 },
    // north
    { x: 715, y: 165, w: 70, h: 135 },
    { x: 715, y: 300, w: 70, h: 120 },
    { x: 965, y: 165, w: 70, h: 135 },
    // east
    { x: 1200, y: 715, w: 140, h: 70 },
    // into the court, the court, and the way out of it
    { x: 715, y: 1100, w: 70, h: 100 },
    { x: 715, y: 990, w: 70, h: 90 },
    { x: 520, y: 590, w: 460, h: 430 },
    { x: 715, y: 560, w: 70, h: 65 },
    { x: 715, y: 470, w: 70, h: 70 },
  ],
  gates: [
    { id: "I", x: 300, y: 1000, n: 1, pitch: 0.6 },
    { id: "II", x: 300, y: 500, n: 2, pitch: 0.8 },
    { id: "III", x: 1200, y: 500, n: 3, pitch: 1.0 },
    { id: "court", x: 750, y: 1080, pitch: 1.3 },
    { id: "lock", x: 750, y: 540, pitch: 1.6 },
  ],
  latches: [
    { gate: "I", x: 960, y: 1200, r: 24 },
    { gate: "II", x: 200, y: 900, r: 24 },
    { gate: "III", x: 1000, y: 205, r: 24 },
  ],
  bells: [
    { id: "south", n: 1, x: 900, y: 1300, r: 26, freq: 392 },
    { id: "west", n: 2, x: 200, y: 750, r: 26, freq: 494 },
    { id: "north", n: 3, x: 750, y: 205, r: 26, freq: 587 },
    { id: "east", n: 4, x: 1300, y: 750, r: 26, freq: 784 },
  ],
  peal: ["west", "south", "east", "north"],
  pealGap: 5, // seconds allowed between one bell and the next
  carving: { x: 750, y: 1130 },
  listen: [
    { id: "A", n: 1, x: 500, y: 1300, r: 26 },
    { id: "B", n: 2, x: 400, y: 750, r: 26 },
    { id: "C", n: 3, x: 750, y: 380, r: 26 },
  ],
  signs: SIGNS,
  statues: [
    { id: "A", n: 1, x: 595, y: 690, stones: [test(540, 765), ask(595, 765, "circle", "triangle"), ask(650, 765, "square", "cross")] },
    { id: "B", n: 2, x: 905, y: 690, stones: [test(850, 765), ask(905, 765, "circle", "square"), ask(960, 765, "triangle", "cross")] },
    { id: "C", n: 3, x: 750, y: 840, stones: [test(695, 920), ask(750, 920, "circle", "cross"), ask(805, 920, "triangle", "square")] },
  ],
  lock: SIGNS.map((sign, i) => ({ sign, x: i % 2 ? 945 : 555, y: i < 2 ? 625 : 985, r: 24 })),
  exit: { x: 750, y: 495 },

  maxEchoes: 4, // three lives can do it; room for one mistake
  objectiveR: 20,
  orbHaloColor: "rgba(90, 220, 140, 0.9)",
  torches: [
    { c: { r: 255, g: 140, b: 60 }, at: [[526, 596], [974, 596], [526, 1014], [974, 1014]] },
    { c: { r: 90, g: 150, b: 255 }, at: [[271, 1229], [989, 1171]] },
    { c: { r: 200, g: 60, b: 50 }, at: [[271, 526], [329, 994]] },
    { c: { r: 220, g: 210, b: 120 }, at: [[271, 271], [1229, 271]] },
    { c: { r: 80, g: 220, b: 140 }, at: [[1171, 526], [1229, 894]] },
  ],
};
