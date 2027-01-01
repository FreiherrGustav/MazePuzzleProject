// Level 39 -- "The Two Witnesses" (rough prototype of the reworked statue
// riddle). One statue lies, one does not, and four doors lie beyond them. A
// statue asked while someone attends the OTHER statue answers what the other
// would say -- always false. Which door and which liar are re-rolled every life.
"use strict";

const ROOM = { x: 170, y: 190, w: 560, h: 300 };
const DOOR_XS = [240, 380, 520, 660];

const MAZE = {
  start: { x: 450, y: 545 },
  playerR: 13,
  floors: [ROOM, { x: 415, y: 460, w: 70, h: 140 }],
  doors: DOOR_XS.map((x) => ({ x, floor: { x: x - 30, y: 70, w: 60, h: 150 } })),
  doorLine: 115, // crossing this inside a doorway commits you
  barY: 184,
  // The two questions: "is it one of these?"
  pairs: { left: [0, 1], alternate: [0, 2] },
  statues: [
    {
      id: "A", x: 260, y: 262,
      listen: { x: 260, y: 345, r: 20 },
      stones: [{ pair: "left", x: 205, y: 440, r: 20 }, { pair: "alternate", x: 325, y: 440, r: 20 }],
    },
    {
      id: "B", x: 640, y: 262,
      listen: { x: 640, y: 345, r: 20 },
      stones: [{ pair: "left", x: 575, y: 440, r: 20 }, { pair: "alternate", x: 695, y: 440, r: 20 }],
    },
  ],
  statueCollideR: 24,
  maxEchoes: 2, // one to leave before each witness
  torches: [{ x: 176, y: 196 }, { x: 724, y: 196 }, { x: 176, y: 484 }, { x: 724, y: 484 }],
};
