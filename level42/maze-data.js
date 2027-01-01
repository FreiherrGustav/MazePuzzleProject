// Level 42 -- "The Doubtful Witnesses" (rough prototype). Three statues, each
// of which may or may not lie, and four doors. A statue speaks for the next one,
// so its word is false only when exactly one of the pair lies -- no longer
// something to assume. Each witness can first be tested on something in plain sight.
"use strict";

const ROOM = { x: 170, y: 190, w: 560, h: 300 };
const DOOR_XS = [240, 380, 520, 660];

const MAZE = {
  start: { x: 450, y: 545 },
  playerR: 13,
  floors: [ROOM, { x: 415, y: 460, w: 70, h: 140 }],
  doors: DOOR_XS.map((x) => ({ x, floor: { x: x - 30, y: 70, w: 60, h: 150 } })),
  // "left" and "alternate" name doors; "test" asks whether the test plate is held.
  pairs: { left: [0, 1], alternate: [0, 2] },
  doorLine: 115, // crossing this inside a doorway commits you
  barY: 184,
  testPlate: { x: 670, y: 430, r: 24 },
  statues: [
    {
      id: "A", next: "B", x: 260, y: 262,
      stones: [{ pair: "left", x: 200, y: 440, r: 20 }, { pair: "test", x: 290, y: 440, r: 20 }],
    },
    {
      id: "B", next: "C", x: 450, y: 300, listen: { x: 450, y: 383, r: 20 },
      stones: [{ pair: "alternate", x: 375, y: 440, r: 20 }, { pair: "test", x: 525, y: 440, r: 20 }],
    },
    { id: "C", x: 640, y: 262, listen: { x: 640, y: 345, r: 20 }, stones: [] },
  ],
  statueCollideR: 24,
  maxEchoes: 2,
  torches: [{ x: 176, y: 196 }, { x: 724, y: 196 }, { x: 176, y: 484 }, { x: 724, y: 484 }],
};
