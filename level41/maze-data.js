// Level 41 -- "The Four Paths" (rough prototype), a follow-up to level 39. The
// same two witnesses, but no door is deadly: each leads to a carved order of
// four signs, only one of them true, and all four paths end at the same lock.
"use strict";

const ROOM = { x: 170, y: 1090, w: 560, h: 300 };
const DOOR_XS = [240, 380, 520, 660];
const SIGNS = ["circle", "triangle", "square", "cross"];

const MAZE = {
  world: { w: 900, h: 1500 },
  start: { x: 450, y: 1445 },
  playerR: 13,
  floors: [ROOM, { x: 415, y: 1360, w: 70, h: 120 }],
  doors: DOOR_XS.map((x) => ({
    x,
    mouth: { x: x - 30, y: 800, w: 60, h: 320 },
    rest: [
      { x: x - 55, y: 690, w: 110, h: 140 }, // the chamber with the carving
      { x: x - 30, y: 480, w: 60, h: 240 },
    ],
    carving: { x, y: 712 },
  })),
  commitLine: 1060, // past this, the other three doors close
  barY: 1084,
  hall: { x: 170, y: 250, w: 560, h: 260 },
  exitFloor: { x: 415, y: 130, w: 70, h: 150 },
  exit: { x: 450, y: 160 },
  signs: SIGNS,
  lock: SIGNS.map((sign, i) => ({ sign, x: i % 2 ? 560 : 340, y: i < 2 ? 320 : 430, r: 24 })),
  pairs: { left: [0, 1], alternate: [0, 2] },
  statues: [
    {
      id: "A", x: 260, y: 1162, listen: { x: 260, y: 1245, r: 20 },
      stones: [{ pair: "left", x: 205, y: 1340, r: 20 }, { pair: "alternate", x: 325, y: 1340, r: 20 }],
    },
    {
      id: "B", x: 640, y: 1162, listen: { x: 640, y: 1245, r: 20 },
      stones: [{ pair: "left", x: 575, y: 1340, r: 20 }, { pair: "alternate", x: 695, y: 1340, r: 20 }],
    },
  ],
  statueCollideR: 24,
  maxEchoes: 2,
  objectiveR: 22,
  torches: [
    { x: 176, y: 1096 }, { x: 724, y: 1096 }, { x: 176, y: 1384 }, { x: 724, y: 1384 },
    ...DOOR_XS.map((x) => ({ x: x - 49, y: 696 })),
    { x: 176, y: 256 }, { x: 724, y: 256 },
  ],
};
