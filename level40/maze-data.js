// Level 40 -- "The Ring" (rough prototype). Three statues, each a truth-teller
// or a liar, and two doors. Each speaks for the next one round the ring, to the
// same question: "is it the left door?" Each lie is then counted twice, so all
// three answers together give the truth and no two of them say anything.
"use strict";

const ROOM = { x: 170, y: 190, w: 560, h: 300 };
const DOOR_XS = [330, 570];

const MAZE = {
  start: { x: 450, y: 545 },
  playerR: 13,
  floors: [ROOM, { x: 415, y: 460, w: 70, h: 140 }],
  doors: DOOR_XS.map((x) => ({ x, floor: { x: x - 30, y: 70, w: 60, h: 150 } })),
  doorLine: 115, // crossing this inside a doorway commits you
  barY: 184,
  statues: [
    { id: "A", next: "B", x: 260, y: 262, listen: { x: 260, y: 345, r: 20 }, stone: { x: 225, y: 440, r: 20 } },
    { id: "B", next: "C", x: 640, y: 262, listen: { x: 640, y: 345, r: 20 }, stone: { x: 675, y: 440, r: 20 } },
    { id: "C", next: "A", x: 450, y: 300, listen: { x: 450, y: 383, r: 20 }, stone: { x: 555, y: 430, r: 20 } },
  ],
  statueCollideR: 24,
  maxEchoes: 3, // one to leave before each statue
  torches: [{ x: 176, y: 196 }, { x: 724, y: 196 }, { x: 176, y: 484 }, { x: 724, y: 484 }],
};
