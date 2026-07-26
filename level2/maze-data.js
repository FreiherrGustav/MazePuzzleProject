// Level 2 — "The Back Door". Same base geometry as level 1 (root), with one
// mechanic swapped: the hidden button no longer disarms the electrified
// wall — Route B's wall is now permanently live, a dead end forever.
// Instead, pressing the button opens `shortcutFloor`, a new connector
// dropping from the bottom of the hidden path (phantomBack) straight down
// into bHoriz2 on the FAR side of the wall — close enough to the real exit
// that the wall's blocked seam (which sits to the shortcut's west) never
// has to be crossed at all. See level2/game.js for the collision wiring.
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

  button: { x: 410, y: 300, r: 24 },

  // Purely decorative now — always drawn as solid, since it's never
  // actually disarmed. The button no longer has anything to do with it.
  secretWall: { x: 556, y: 408, w: 8, h: 64 },

  // The new path the button actually opens: a vertical connector from the
  // bottom of phantomBack (ends y=334) down into bHoriz2 (starts y=408),
  // landing at x580-660 — well east of the wall's block rect (x546-574),
  // so arriving via this route never crosses the wall's position at all.
  // Not part of `floors` (so it's collision-invisible and undrawn until
  // opened) — level2/game.js adds it to the live floor list, and draws it,
  // only once the button has been pressed.
  shortcutFloor: { x: 580, y: 304, w: 80, h: 134 },

  torches: [
    { x: 500, y: 181 }, { x: 500, y: 259 },
    { x: 760, y: 181 }, { x: 760, y: 259 },
    { x: 430, y: 414 }, { x: 430, y: 466 },
  ],

  fakeExit: { x: 900, y: 300, r: 26 },
  realExit: { x: 640, y: 440, r: 26 },

  exitTellColor: "#4fd8e8",
};
