// Level 4 — "Switching Sides". Same geometry as level 3 (two hidden
// buttons, wall stays live until both are pressed), plus one more twist:
// each button press also swaps which of the two orbs is currently the
// real escape. Starting state (0 presses) matches level 1/3's original
// assignment: the lower orb (behind the wall) is correct, the upper orb
// (always freely reachable via Route A) is not. Pressing either button
// swaps that; pressing both swaps it AGAIN (back to the original lower-
// correct assignment) and disarms the wall in the same instant -- see
// level4/game.js for the parity logic.
"use strict";

const MAZE = {
  start: { x: 190, y: 340 },
  playerR: 13,

  floors: {
    entry: { x: 150, y: 308, w: 190, h: 64 },
    hub: { x: 295, y: 295, w: 90, h: 90 },
    aVert: { x: 295, y: 220, w: 90, h: 120 },
    aHoriz: { x: 295, y: 175, w: 650, h: 90 },
    aVert2: { x: 855, y: 175, w: 90, h: 125 },
    bVert: { x: 308, y: 340, w: 64, h: 100 },
    bHoriz: { x: 308, y: 408, w: 252, h: 64 },
    bHoriz2: { x: 510, y: 408, w: 130, h: 64 },
    phantomDrop: { x: 598, y: 225, w: 64, h: 183 },
    phantomBack: { x: 385, y: 270, w: 277, h: 64 },
  },

  hiddenFloorKeys: ["phantomDrop", "phantomBack"],

  button1: { x: 410, y: 300, r: 24 },
  button2: { x: 630, y: 385, r: 24 },

  secretWall: { x: 556, y: 408, w: 8, h: 64 },

  torches: [
    { x: 500, y: 181 }, { x: 500, y: 259 },
    { x: 760, y: 181 }, { x: 760, y: 259 },
    { x: 430, y: 414 }, { x: 430, y: 466 },
  ],

  // Neither orb is intrinsically "fake" or "real" here -- correctness is
  // state-driven (see level4/game.js). upperOrb sits where level 1's
  // fakeExit did (Route A, always reachable); lowerOrb sits where its
  // realExit did (Route B, gated by the wall).
  upperOrb: { x: 900, y: 300, r: 26 },
  lowerOrb: { x: 640, y: 440, r: 26 },

  correctTellColor: "#4fd8e8",
};
