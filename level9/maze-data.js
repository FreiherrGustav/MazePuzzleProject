// Level 9 — same room-chain single-fork design as level 3 (each fork
// corridor runs to the canvas edge and wraps into a fresh room; the
// entrance corridor of every room after the first also reaches the left
// edge, so walking backward out of it wraps back into the previous room).
//
// New on top of that: every room — including the very first — has level
// 1's hidden branch-and-button trick grafted onto it, in the exact same
// relative shape and position level 1 used: a branch drops from the
// BOTTOM edge of the upper corridor at its horizontal midpoint
// (hiddenDrop, matching level 1's phantomDrop off aHoriz), then a second
// branch forks off that and heads back WEST toward the hub (hiddenBack,
// matching level 1's phantomBack), dead-ending — via the touch-not-
// overlap trick, see level 1's build notes — right at the hub's east
// wall without ever opening into it. The button sits just inside that
// western dead end. Neither hidden rect is ever drawn (see
// hiddenFloorKeys in game.js's drawFloors()) — pure black, no shape, no
// visual cue at all. The only way to find it is the proximity tone that
// grows louder near the button (see game.js).
//
// Pressing the button doesn't do anything to the room you're in — it
// arms the very next room the player enters (forward OR backward, an
// edge-wrap in either direction) to actually contain the real objective,
// at that room's own spawn point (same rule as level 3's objectivePos()).
"use strict";

const MAZE = {
  start: { x: 250, y: 325 },
  playerR: 13,

  floorsStart: {
    entry: { x: 150, y: 290, w: 200, h: 70 },
    hub: { x: 305, y: 290, w: 70, h: 70 },
    upVert: { x: 305, y: 175, w: 70, h: 185 },
    upHoriz: { x: 305, y: 140, w: 595, h: 85 },   // bottom edge at y=225
    downVert: { x: 305, y: 290, w: 70, h: 185 },
    downHoriz: { x: 305, y: 425, w: 595, h: 85 },

    // Drops from upHoriz's bottom edge (225) at the corridor's horizontal
    // midpoint (305 + 595/2 ≈ 602). Starts 40px above that edge (y=185)
    // for a generous overlap into upHoriz, same margin level 1 used.
    hiddenDrop: { x: 570, y: 185, w: 64, h: 220 },

    // Forks off hiddenDrop heading back toward the hub. Its east edge
    // reaches hiddenDrop's own east edge (634) — full-width overlap, not
    // just a corner touch — and its west edge lands exactly on the hub's
    // east wall (305 + 70 = 375): touches it but never overlaps past it,
    // so it reaches the wall without ever opening into the hub.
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

  // Rendered by nothing — collidable (part of the walkable union) but
  // skipped entirely by drawFloors(), same technique as level 1's
  // phantomDrop/phantomBack.
  hiddenFloorKeys: ["hiddenDrop", "hiddenBack"],

  // The hidden button, near the west dead end of hiddenBack — 25px in
  // from the hub's wall (375), same margin level 1 used for its button
  // relative to phantomBack's wall-stop edge.
  buttonPos: { x: 400, y: 262, r: 24 },
  buttonAudibleRange: 220,

  // The single win objective. Its position is computed per-room in
  // game.js (objectivePos()) — always the exact point the player spawned
  // into the current room, not a fixed maze coordinate. Same rule as
  // level 3.
  objectiveR: 26,
  orbHaloColor: "rgba(90, 220, 140, 0.9)",

  highFreq: 880.0, // A5
  lowFreq: 220.0,  // A3

  // Edge-wrap trigger thresholds and landing points — identical to level 3.
  edgeRightTriggerX: 860,
  edgeLeftTriggerX: 40,
  forwardLandingX: 80,
  backwardLandingXOffset: 60,
};
