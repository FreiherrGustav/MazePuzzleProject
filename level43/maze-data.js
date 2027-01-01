// Level 43 -- "The Deep Court" (rough prototype). Everything the echoes have
// taught, in one place: the tiger and its bait, the anvil and the cracked
// floor, the hidden path, the doubtful witnesses, the four paths and the lock,
// and a weight to hold the last gate.
//
// One rule makes it work: echoes only do what never changes (bait, smash,
// stand). What is re-rolled each life is left to the living.
"use strict";

const CORRIDOR_W = 70;
const GATE_GAP = 20;
const GATE_OVERLAP = 30;

// A gate across a corridor running down the screen (y is the top of the gap),
// or, if `across`, one running sideways (x is the left of the gap).
function gapFloor(g) {
  return g.across
    ? { x: g.x - GATE_OVERLAP, y: g.y - CORRIDOR_W / 2, w: GATE_GAP + GATE_OVERLAP * 2, h: CORRIDOR_W }
    : { x: g.x - CORRIDOR_W / 2, y: g.y - GATE_OVERLAP, w: CORRIDOR_W, h: GATE_GAP + GATE_OVERLAP * 2 };
}

const DOOR_XS = [1950, 2090, 2230, 2370];
const SIGNS = ["circle", "triangle", "square", "cross"];

const MAZE = {
  world: { w: 2500, h: 1600 },
  start: { x: 1100, y: 900 },
  playerR: 13,
  ground: { x: 300, y: 650, w: 520, h: 400 }, // the tiger's
  floors: [
    { x: 900, y: 700, w: 400, h: 300 },   // atrium
    { x: 790, y: 815, w: 140, h: 70 },    // way to the den
    { x: 300, y: 650, w: 520, h: 400 },   // bone den
    { x: 1270, y: 815, w: 630, h: 70 },   // long gallery
    { x: 1870, y: 700, w: 580, h: 260 },  // hall of doors
    { x: 1065, y: 600, w: 70, h: 130 },   // way to the loft, gated
    { x: 1065, y: 430, w: 70, h: 150 },
    { x: 950, y: 250, w: 300, h: 220 },   // loft
    { x: 1065, y: 970, w: 70, h: 270 },   // the weighing alcove
  ],
  // The tiger cannot follow here.
  niche: { x: 205, y: 690, w: 125, h: 46 },
  secret: { x: 950, y: 950, r: 24 },
  path: [
    { x: 310, y: 1020, w: 70, h: 200 },
    { x: 310, y: 1190, w: 150, h: 90 },
  ],
  undercroft: { x: 230, y: 1340, w: 560, h: 220 },
  plates: [
    { id: "B", x: 232, y: 713, r: 22, n: 2 },           // second witness's listening plate
    { id: "III", x: 1100, y: 1205, r: 30, n: 4 },       // weight for the last gate
    { id: "IV", x: 420, y: 1235, r: 26, mark: "anvil" }, // end of the hidden path
  ],
  gates: [
    { id: "g0", x: 1100, y: 580, plate: "IV", latch: true },
    { id: "lock", x: 1800, y: 135, across: true },
    { id: "porter", x: 1720, y: 135, across: true, plate: "III" },
  ],
  crack: { x: 1100, y: 330, r: 100, hole: 45 },
  landing: { x: 690, y: 1475, r: 30 }, // beneath the hole: the third witness's plate
  ladder: { x: 260, y: 1405, r: 28 },
  ladderTop: { x: 1100, y: 430 },
  tigerHome: { x: 390, y: 735 },

  // the witnesses: A speaks for B, B speaks for C
  statues: [
    {
      id: "A", next: "B", n: 1, x: 400, y: 1395,
      stones: [{ pair: "left", x: 360, y: 1530, r: 20 }, { pair: "test", x: 430, y: 1530, r: 20 }],
    },
    {
      id: "B", next: "C", n: 2, x: 545, y: 1395,
      stones: [{ pair: "alternate", x: 515, y: 1530, r: 20 }, { pair: "test", x: 585, y: 1530, r: 20 }],
    },
    { id: "C", n: 3, x: 690, y: 1395, stones: [] },
  ],
  statueCollideR: 24,
  testPlate: { x: 270, y: 1522, r: 24 },

  // four safe doors, a carving behind each, one lock
  doors: DOOR_XS.map((x) => ({
    x,
    mouth: { x: x - 30, y: 420, w: 60, h: 310 },
    rest: [
      { x: x - 55, y: 310, w: 110, h: 140 },
      { x: x - 30, y: 200, w: 60, h: 140 },
    ],
    carving: { x, y: 332 },
  })),
  pairs: { left: [0, 1], alternate: [0, 2] },
  commitLine: 670,
  barY: 694,
  hall: { x: 1890, y: 40, w: 540, h: 190 },
  exitFloors: [
    { x: 1820, y: 100, w: 100, h: 70 },
    { x: 1740, y: 100, w: 60, h: 70 },
    { x: 1580, y: 100, w: 140, h: 70 },
  ],
  exit: { x: 1620, y: 135 },
  signs: SIGNS,
  lock: SIGNS.map((sign, i) => ({ sign, x: i % 2 ? 2320 : 2000, y: i < 2 ? 90 : 180, r: 24 })),

  maxEchoes: 5, // four lives can do it; room for one mistake
  objectiveR: 22,
  orbHaloColor: "rgba(90, 220, 140, 0.9)",
  torches: [
    { c: { r: 255, g: 140, b: 60 }, at: [[906, 706], [1294, 706], [906, 994], [1294, 994]] },
    { c: { r: 200, g: 60, b: 50 }, at: [[306, 656], [814, 656], [306, 1044], [814, 1044]] },
    { c: { r: 90, g: 150, b: 255 }, at: [[1500, 820], [1700, 880], [1876, 954], [2444, 954]] },
    { c: { r: 220, g: 210, b: 120 }, at: [[956, 256], [1244, 256]] },
    { c: { r: 80, g: 220, b: 140 }, at: [[236, 1346], [784, 1346], [236, 1554], [784, 1554]] },
    { c: { r: 180, g: 120, b: 255 }, at: [[1896, 46], [2424, 46], ...DOOR_XS.map((x) => [x - 49, 316])] },
  ],
  bones: [[420, 780], [520, 900], [610, 690], [720, 960], [350, 860], [470, 1000], [760, 780], [650, 860], [400, 690], [560, 760]],
};
