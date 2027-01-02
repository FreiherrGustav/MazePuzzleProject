// Level 37 -- "The Deep" (rough layout). One scrolling space; the camera
// follows the player. Gates I, II, III bar the way out, each needing weight on
// its plate: I is in a niche past the tiger, II far down the gallery, III in an
// undercroft reached only through a floor the anvil has to smash.
"use strict";

const CORRIDOR_W = 70;
const GATE_GAP = 20;
const GATE_OVERLAP = 30;

function gapFloor(g) { return { x: g.x - CORRIDOR_W / 2, y: g.y - GATE_OVERLAP, w: CORRIDOR_W, h: GATE_GAP + GATE_OVERLAP * 2 }; }

const MAZE = {
  world: { w: 2200, h: 1600 },
  start: { x: 1100, y: 900 },
  playerR: 13,
  ground: { x: 300, y: 650, w: 520, h: 400 }, // the tiger's
  floors: [
    { x: 900, y: 700, w: 400, h: 300 },   // atrium
    { x: 790, y: 815, w: 140, h: 70 },    // way to the den
    { x: 300, y: 650, w: 520, h: 400 },   // bone den
    { x: 1270, y: 815, w: 630, h: 70 },   // long gallery
    { x: 1870, y: 760, w: 230, h: 180 },
    { x: 1065, y: 600, w: 70, h: 130 },   // way to the loft, gated
    { x: 1065, y: 430, w: 70, h: 150 },
    { x: 950, y: 250, w: 300, h: 220 },   // loft
    { x: 1065, y: 970, w: 70, h: 90 },    // the barred passage, gate by gate
    { x: 1065, y: 1080, w: 70, h: 70 },
    { x: 1065, y: 1170, w: 70, h: 70 },
    { x: 1065, y: 1260, w: 70, h: 140 },
  ],
  // The tiger cannot follow here.
  niche: { x: 205, y: 690, w: 125, h: 46 },
  // Stepping on this unmarked stone opens the path below the den, for that life.
  secret: { x: 950, y: 950, r: 24 },
  path: [
    { x: 310, y: 1020, w: 70, h: 200 },
    { x: 310, y: 1190, w: 150, h: 90 },
  ],
  undercroft: { x: 230, y: 1360, w: 520, h: 170 },
  plates: [
    { id: "I", x: 232, y: 713, r: 22, n: 1 },
    { id: "II", x: 2040, y: 850, r: 30, n: 2 },
    { id: "III", x: 320, y: 1440, r: 30, n: 3 },
    { id: "IV", x: 420, y: 1235, r: 26, mark: "anvil" }, // end of the hidden path
  ],
  gates: [
    { id: "g0", x: 1100, y: 580, plate: "IV", latch: true }, // stays open once opened, until the next life
    { id: "g1", x: 1100, y: 1060, plate: "I" },
    { id: "g2", x: 1100, y: 1150, plate: "II" },
    { id: "g3", x: 1100, y: 1240, plate: "III" },
  ],
  exit: { x: 1100, y: 1350 },
  crack: { x: 1100, y: 330, r: 100, hole: 45 }, // the anvil hangs here
  landing: { x: 320, y: 1440, r: 60 },  // directly beneath the hole
  ladder: { x: 690, y: 1445, r: 28 },
  ladderTop: { x: 1100, y: 430 },
  tigerHome: { x: 390, y: 735 },
  maxEchoes: 5, // three lives can do it; room for a fourth and a mistake
  objectiveR: 22,
  orbHaloColor: "rgba(90, 220, 140, 0.9)",
  // one torch colour per area, in place of a map
  torches: [
    { c: { r: 255, g: 140, b: 60 }, at: [[906, 706], [1294, 706], [906, 994], [1294, 994]] },
    { c: { r: 200, g: 60, b: 50 }, at: [[306, 656], [814, 656], [306, 1044], [814, 1044]] },
    { c: { r: 90, g: 150, b: 255 }, at: [[1500, 820], [1700, 880], [2094, 766], [2094, 934]] },
    { c: { r: 220, g: 210, b: 120 }, at: [[956, 256], [1244, 256]] },
    { c: { r: 80, g: 220, b: 140 }, at: [[236, 1366], [744, 1366]] },
  ],
  bones: [[420, 780], [520, 900], [610, 690], [720, 960], [350, 860], [470, 1000], [760, 780], [650, 860], [400, 690], [560, 760]],
};
