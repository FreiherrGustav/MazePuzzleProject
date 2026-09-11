// Level 10 — same room-chain single-fork design as level 3, plus level 4's
// hidden branch-and-button (identical geometry, same exact position off
// the upper corridor's midpoint) — but here the button is a pure red
// herring: pressing it still gives the click/flash "clue" feedback, but
// arms nothing. Anyone who played level 4 will go looking for it and get
// nowhere, which is the point.
//
// The real puzzle is a 3-stage pitch sequence spanning consecutive rooms.
// Each room's two fork corridors carry a pitch (high/medium/low) — see
// game.js's assignRoomPitches() for exactly which pitches appear at each
// stage. Walking the correct sequence (high-medium-low, or low-medium-
// high) across three rooms arms the room entered immediately after
// completing it; any wrong pick along the way resets back to stage 1.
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
    // Level 4's hidden branch, unchanged — red herring here, see above.
    hiddenDrop: { x: 570, y: 185, w: 64, h: 220 },
    hiddenBack: { x: 375, y: 230, w: 259, h: 64 },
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
  },

  hiddenFloorKeys: ["hiddenDrop", "hiddenBack"],

  // The hidden button — same position as level 4, functionally inert here.
  buttonPos: { x: 400, y: 262, r: 24 },
  buttonAudibleRange: 220,

  // The single win objective. Its position is computed per-room in
  // game.js (objectivePos()) — always the exact point the player spawned
  // into the current room. Same rule as level 3/4.
  objectiveR: 26,
  orbHaloColor: "rgba(90, 220, 140, 0.9)",

  // Three pitches, evenly spaced by ear: 220/440/880 are exactly A3/A4/A5
  // — each a full octave apart, so "medium" reads as unambiguously between
  // the other two rather than closer to one side.
  lowFreq: 220.0,
  mediumFreq: 440.0,
  highFreq: 880.0,

  // Edge-wrap trigger thresholds and landing points — identical to level 3/4.
  edgeRightTriggerX: 860,
  edgeLeftTriggerX: 40,
  forwardLandingX: 80,
  backwardLandingXOffset: 60,
};
