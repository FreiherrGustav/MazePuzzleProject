// Level 8 — "Second Guessing" extended into a chain of rooms. Same single
// fork / two-corridor template as level 2, but both fork corridors now run
// all the way to the right edge of the canvas instead of ending in an orb
// chamber. Crossing that edge teleports the player to a freshly-generated
// "next room" — same template, entered from its own entrance corridor.
//
// Room 0 (the room the player actually starts in) keeps its entrance
// corridor short, exactly as in level 2 — there's no "previous room" to
// wrap back into from the very start. Every room after that (room index
// >= 1) uses floorsRoom instead, whose entrance corridor is ALSO extended
// all the way to the left edge, so walking backward out of it wraps the
// player back into the room they just came from.
//
// The high/low pitch is now a property of the CORRIDOR, not an object —
// it plays as the player walks down either fork, growing louder with
// progress, and means nothing functionally. It's a deliberate false flag,
// echoing level 2's danger cue, in a level where no corridor is dangerous.
// The actual objective is a single orb that only exists once a room has
// been backed INTO, sitting at the exact spot the player originally
// spawned into that room — so reaching it means retracing your steps all
// the way back through the room instead of continuing down either fork.
"use strict";

const MAZE = {
  start: { x: 250, y: 325 },
  playerR: 13,

  floorsStart: {
    entry: { x: 150, y: 290, w: 200, h: 70 },
    hub: { x: 305, y: 290, w: 70, h: 70 },
    upVert: { x: 305, y: 175, w: 70, h: 185 },
    upHoriz: { x: 305, y: 140, w: 595, h: 85 },   // reaches x=900, the canvas edge
    downVert: { x: 305, y: 290, w: 70, h: 185 },
    downHoriz: { x: 305, y: 425, w: 595, h: 85 }, // mirrors upHoriz exactly
  },

  floorsRoom: {
    entry: { x: 0, y: 290, w: 350, h: 70 },       // reaches x=0, the canvas edge
    hub: { x: 305, y: 290, w: 70, h: 70 },
    upVert: { x: 305, y: 175, w: 70, h: 185 },
    upHoriz: { x: 305, y: 140, w: 595, h: 85 },
    downVert: { x: 305, y: 290, w: 70, h: 185 },
    downHoriz: { x: 305, y: 425, w: 595, h: 85 },
  },

  // The single win objective. Its position is computed per-room in
  // game.js (objectivePos()) — always the exact point the player spawned
  // into the current room, not a fixed maze coordinate.
  objectiveR: 26,
  orbHaloColor: "rgba(90, 220, 140, 0.9)",

  highFreq: 880.0, // A5
  lowFreq: 220.0,  // A3

  // Edge-wrap trigger thresholds and landing points — see game.js's
  // doForwardTransition/doBackwardTransition.
  edgeRightTriggerX: 860,
  edgeLeftTriggerX: 40,
  forwardLandingX: 80,        // must stay clear of edgeLeftTriggerX or landing re-triggers a backward wrap next frame
  backwardLandingXOffset: 60, // landing x = corridor's right edge minus this

  // Where the false-flag corridor pitch starts ramping in — just past the
  // hub, so it builds for the full length of either fork.
  corridorRampStartX: 375,
};
