// Level 5 — "Three Strikes". Same geometry and orb-swap mechanic as
// level 4, except the two hidden buttons do nothing at all -- they're
// still there to be found and stood on, but pressing them has no effect.
// The wall instead unlocks after the player has walked into it (and been
// shocked/knocked back) 3 separate times -- see level5/game.js's
// wallHitCount. Since nothing ever presses button1/button2, the orb
// swap they used to drive in level 4 never fires either: the lower orb
// (behind the wall) stays correct the whole way through, same as level
// 1/3's original assignment, just reached via a different unlock method.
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

  // Present but inert -- level5/game.js never wires proximity to these
  // into anything. Left in so the hidden path still looks/feels the same
  // to explore; only what happens when you reach the end of it changed.
  button1: { x: 410, y: 300, r: 24 },
  button2: { x: 630, y: 385, r: 24 },

  secretWall: { x: 556, y: 408, w: 8, h: 64 },

  torches: [
    { x: 500, y: 181 }, { x: 500, y: 259 },
    { x: 760, y: 181 }, { x: 760, y: 259 },
    { x: 430, y: 414 }, { x: 430, y: 466 },
  ],

  upperOrb: { x: 900, y: 300, r: 26 },
  lowerOrb: { x: 640, y: 440, r: 26 },

  correctTellColor: "#4fd8e8",
};
