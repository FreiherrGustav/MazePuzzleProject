// Level 2 — "Second Guessing". Two-corridor geometry reused verbatim from
// the earlier chime/drone design (same coordinates, still perfectly
// mirror-symmetric — see the ratio note below), but the content at each
// end is now this build's actual mechanic: a goal orb that plays a high
// or low pitch on approach. Which corridor carries which pitch is
// re-randomized every time the player is reset — see randomizeFork() in
// game.js.
//
// Path lengths (centerline, verified before — exact mirror symmetry):
//   Up corridor (start -> orbUp):     720px  (150 entry + 570 divergent)
//   Down corridor (start -> orbDown): 720px  (150 entry + 570 divergent)
//   Ratio: exactly 1.00.
"use strict";

const MAZE = {
  // Moved closer to the hub than a straight "150px in" placement would put
  // it: with FOG_RADIUS=130 and the hub center 150px away, the fork was
  // sitting just OUTSIDE the fog circle at boot — meaning the level looked
  // like a single corridor until the player had already walked most of the
  // way there. At x=250 the hub is 90px away, comfortably inside the fog
  // radius, so the split is visible from the very first frame.
  start: { x: 250, y: 325 },
  playerR: 13,

  // Every floor rect uses the identical width (70px) and the up/down
  // branches are exact mirror images of each other across the hub's
  // vertical center (y=325) — no length, width, or decoration tell.
  // Overlaps at every turn are >=35px (comfortably past playerR=13's
  // 26px minimum) to avoid the pinch-point issue documented in level 1's
  // build notes.
  floors: {
    entry: { x: 150, y: 290, w: 200, h: 70 },
    hub: { x: 305, y: 290, w: 70, h: 70 },
    upVert: { x: 305, y: 175, w: 70, h: 185 },     // reaches down through the hub's full height
    upHoriz: { x: 305, y: 140, w: 495, h: 85 },
    downVert: { x: 305, y: 290, w: 70, h: 185 },   // mirrors upVert exactly
    downHoriz: { x: 305, y: 425, w: 495, h: 85 },  // mirrors upHoriz exactly
  },

  // Diegetic progress markers (not a numeric HUD) — small sconces near the
  // start position that light up as cumulative low-pitch successes
  // accumulate. Placed where the player already stands after every reset.
  sconces: [
    { x: 150, y: 305 },
    { x: 190, y: 305 },
    { x: 230, y: 305 },
  ],

  // The two goal orbs. Deliberately named neutrally (up/down, not
  // "fake"/"real") — there is no fixed identity here, only whichever
  // pitch got randomly assigned to each on the current attempt.
  orbUp: { x: 760, y: 175, r: 26 },
  orbDown: { x: 760, y: 475, r: 26 },

  // Both orbs render with this exact color, always, unconditionally — see
  // drawGoalOrb() in game.js, called identically for both with no
  // parameter that could vary by which one is currently high/low.
  orbHaloColor: "rgba(90, 220, 140, 0.9)",

  // Two full octaves apart (880 / 220 = 4) — unambiguous on purpose.
  highFreq: 880.0, // A5
  lowFreq: 220.0,  // A3
};
