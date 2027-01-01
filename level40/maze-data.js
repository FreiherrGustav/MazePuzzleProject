// Level 40 -- "The Ring" (rough prototype). Three statues, each a truth-teller
// or a liar, and four doors. Each speaks for the next one round the ring, to two
// questions: "is it one of these two doors?" Each lie is counted twice, so all
// three answers to a question give its truth and no two of them say anything.
"use strict";

const ROOM = { x: 170, y: 190, w: 560, h: 300 };
const DOOR_XS = [240, 380, 520, 660];

const MAZE = {
  start: { x: 450, y: 545 },
  playerR: 13,
  floors: [ROOM, { x: 415, y: 460, w: 70, h: 140 }],
  doors: DOOR_XS.map((x) => ({ x, floor: { x: x - 30, y: 70, w: 60, h: 150 } })),
  // The two questions: "is it one of these?" Together they name one door.
  pairs: { left: [0, 1], alternate: [0, 2] },
  doorLine: 115, // crossing this inside a doorway commits you
  barY: 184,
  statues: [
    {
      id: "A", next: "B", x: 260, y: 262, listen: { x: 260, y: 345, r: 20 },
      stones: [{ pair: "left", x: 200, y: 440, r: 20 }, { pair: "alternate", x: 290, y: 440, r: 20 }],
    },
    {
      id: "B", next: "C", x: 640, y: 262, listen: { x: 640, y: 345, r: 20 },
      stones: [{ pair: "left", x: 610, y: 440, r: 20 }, { pair: "alternate", x: 700, y: 440, r: 20 }],
    },
    {
      id: "C", next: "A", x: 450, y: 300, listen: { x: 450, y: 383, r: 20 },
      stones: [{ pair: "left", x: 375, y: 440, r: 20 }, { pair: "alternate", x: 525, y: 440, r: 20 }],
    },
  ],
  statueCollideR: 24,
  maxEchoes: 3, // one to leave before each statue
  torches: [{ x: 176, y: 196 }, { x: 724, y: 196 }, { x: 176, y: 484 }, { x: 724, y: 484 }],
};
