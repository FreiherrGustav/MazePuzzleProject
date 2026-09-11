// Level 1 — "The Fork". EXACT same geometry, orb colors, and electrified
// secret wall as level2's own maze -- the only thing that's different is
// the solution. Level2's real trick is a hidden phantom corridor + button
// the player has to physically discover to disarm the wall; here there is
// no hidden path at all (see below) -- the wall disarms the instant the
// player actually falls for the fake exit, the same "YOU ESCAPED!" deflate
// moment level2 uses as a pure red herring is, on THIS level, the genuine
// solution's first step.
//
// Path lengths (centerline, identical to level2's):
//   Route A (start -> fake exit): 910px  (150 entry + 760 divergent)
//   Route B (start -> real exit): 550px  (150 entry + 400 divergent)
//   Ratio: 1.65x
"use strict";

const MAZE = {
  start: { x: 190, y: 340 },
  playerR: 13,

  // Floor rects define the ENTIRE walkable area, same union-of-rects model
  // level2 uses. No phantom branch here at all -- see game.js's own header
  // comment for why that's the deliberate point of this level.
  floors: {
    entry: { x: 150, y: 308, w: 190, h: 64 },
    hub: { x: 295, y: 295, w: 90, h: 90 },
    aVert: { x: 295, y: 220, w: 90, h: 120 },
    aHoriz: { x: 295, y: 175, w: 650, h: 90 },
    aVert2: { x: 855, y: 175, w: 90, h: 125 },
    bVert: { x: 308, y: 340, w: 64, h: 100 },
    bHoriz: { x: 308, y: 408, w: 252, h: 64 },
    bHoriz2: { x: 510, y: 408, w: 130, h: 64 },
  },

  // Nothing hidden -- kept as an explicit empty list (not omitted) so it
  // reads as a deliberate choice, same convention used elsewhere in this
  // project when a level pointedly has no hidden floors.
  hiddenFloorKeys: [],

  // Rendered as a solid wall cap on Route B -- but, exactly like level2's,
  // deliberately NOT in the floors collision list above (bHoriz and
  // bHoriz2 already form one continuous floor union straight through it).
  // game.js blocks it manually via a separate push-out check, gated on
  // state.wallDisarmed instead of level2's state.buttonPressed -- same
  // mechanism, different (and this time, non-hidden) trigger.
  secretWall: { x: 556, y: 408, w: 8, h: 64 },

  // Torches -- identical placement to level2's.
  torches: [
    { x: 500, y: 181 }, { x: 500, y: 259 },
    { x: 760, y: 181 }, { x: 760, y: 259 },
    { x: 430, y: 414 }, { x: 430, y: 466 },
  ],

  // Same coordinates, same names, same meaning as level2's: falling into
  // fakeExit is still the "YOU ESCAPED!" deflate-and-reset beat (see
  // game.js's triggerFakeVictory) -- it just ALSO permanently disarms the
  // wall this time, instead of being a pure dead end.
  fakeExit: { x: 900, y: 300, r: 26 },
  realExit: { x: 640, y: 440, r: 26 },

  // Identical to level2's -- the real exit's ring uses this color, nothing
  // else does; the fake exit stays a plain white/gray ring.
  exitTellColor: "#4fd8e8",
};
