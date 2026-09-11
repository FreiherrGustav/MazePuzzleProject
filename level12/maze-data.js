// Level 12 — same design as level 6 (room-chain, 3-stage pitch-sequence
// puzzle, hidden west branch + button, hidden east branch/hiddenExit at
// the room's vertical center), but with the lock logic changed in two
// ways: the visible fork corridors are never blocked — the 3-stage pitch
// sequence is a genuine, functional way to progress again, exactly like
// level 5. And hiddenExit's gate is inverted from level 6: it's OPEN by
// default, and pressing the button LOCKS it shut — so the button flips
// from being the key (level 6) to being a trap (level 7).
"use strict";

const MAZE = {
  start: { x: 250, y: 325 },
  playerR: 13,

  floorsStart: {
    entry: { x: 150, y: 290, w: 200, h: 70 },
    hub: { x: 305, y: 290, w: 70, h: 70 },
    upVert: { x: 305, y: 175, w: 70, h: 185 },
    upHoriz: { x: 305, y: 140, w: 595, h: 85 },
    downVert: { x: 305, y: 290, w: 70, h: 185 },
    downHoriz: { x: 305, y: 425, w: 595, h: 85 },
    // Level 4/5's hidden branch — unchanged.
    hiddenDrop: { x: 570, y: 185, w: 64, h: 220 },
    hiddenBack: { x: 375, y: 230, w: 259, h: 64 },
    // New: forks off hiddenDrop's east wall, centered on y=325 (the
    // room's own vertical midpoint — same height as the hub/entry, "the
    // middle of the right-hand wall"). Starts at hiddenDrop's WEST edge
    // (570) for full-width overlap, same technique as hiddenBack, and
    // runs all the way to the canvas edge (900).
    hiddenExit: { x: 570, y: 293, w: 330, h: 64 },
  },

  floorsRoom: {
    entry: { x: 0, y: 290, w: 350, h: 70 },
    hub: { x: 305, y: 290, w: 70, h: 70 },
    upVert: { x: 305, y: 175, w: 70, h: 185 },
    upHoriz: { x: 305, y: 140, w: 595, h: 85 },
    downVert: { x: 305, y: 290, w: 70, h: 185 },
    downHoriz: { x: 305, y: 425, w: 595, h: 85 },
    hiddenDrop: { x: 570, y: 185, w: 64, h: 220 },
    hiddenBack: { x: 375, y: 230, w: 259, h: 64 },
    hiddenExit: { x: 570, y: 293, w: 330, h: 64 },
  },

  hiddenFloorKeys: ["hiddenDrop", "hiddenBack", "hiddenExit"],

  // The hidden button — same position as level 4/5, still silent (no
  // proximity tone), still gives a click + flash when pressed. Here it
  // actually does something again: opens hiddenExit.
  buttonPos: { x: 400, y: 262, r: 24 },

  // The single win objective. Its position is computed per-room in
  // game.js (objectivePos()) — always the exact point the player spawned
  // into the current room. Same rule as level 3/4/5.
  objectiveR: 26,
  orbHaloColor: "rgba(90, 220, 140, 0.9)",

  // Three pitches for the (now largely decorative) stage puzzle — same as
  // level 5.
  lowFreq: 220.0,
  mediumFreq: 440.0,
  highFreq: 880.0,

  // hiddenExit's own distinct pitch — a full octave above the puzzle's
  // "high," so it's unmistakably a different signal, not just another
  // guess in the high/medium/low sequence.
  hiddenExitFreq: 1760.0,
  hiddenExitAudibleRange: 260,
  // Reference point for the proximity fade — near the far (true-exit) end
  // of the corridor, so the tone is loudest right where it matters.
  hiddenExitTonePos: { x: 870, y: 325 },

  // Edge-wrap trigger thresholds and landing points — identical to level 3/4/5.
  edgeRightTriggerX: 860,
  edgeLeftTriggerX: 40,
  forwardLandingX: 80,
  backwardLandingXOffset: 60,
};
