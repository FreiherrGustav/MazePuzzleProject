// Level 3 — "Two Switches". Same geometry and wall-disarm mechanic as
// level 1, except it now takes TWO hidden buttons, not one: the original
// one at the end of phantomBack, plus a second one at the bottom of
// phantomDrop (the vertical stretch of the hidden path, below where
// phantomBack forks off it) -- both already-collidable space, no new
// floor rects needed. The wall stays live until BOTH have been pressed,
// in either order (see level3/game.js).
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

  // Button 1: same spot as level 1, at the end of phantomBack.
  button1: { x: 410, y: 300, r: 24 },
  // Button 2: the bottom of phantomDrop, below where phantomBack forks off
  // it (y334) -- already inside phantomDrop's collidable span (y225-408),
  // just further down than button1's branch.
  button2: { x: 630, y: 385, r: 24 },

  secretWall: { x: 556, y: 408, w: 8, h: 64 },

  torches: [
    { x: 500, y: 181 }, { x: 500, y: 259 },
    { x: 760, y: 181 }, { x: 760, y: 259 },
    { x: 430, y: 414 }, { x: 430, y: 466 },
  ],

  fakeExit: { x: 900, y: 300, r: 26 },
  realExit: { x: 640, y: 440, r: 26 },

  exitTellColor: "#4fd8e8",
};
