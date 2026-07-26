// Single-fork maze geometry. Deliberately tiny: one entry corridor, one
// junction, two routes. Coordinates are world/canvas pixels (no camera
// scroll — the whole layout fits on one fixed canvas; fog-of-war is what
// keeps the player from seeing it all at once).
//
// Path lengths (centerline, computed and verified in the build notes):
//   Route A (start -> fake exit): 910px  (150 entry + 760 divergent)
//   Route B (start -> real exit): 550px  (150 entry + 400 divergent)
//   Ratio: 1.65x
"use strict";

const MAZE = {
  start: { x: 190, y: 340 },
  playerR: 13,

  // Floor rects define the ENTIRE walkable area. Collision is "must stay
  // within the union of these rects" — no separate wall-rect bookkeeping
  // needed for this small a layout. Adjacent/overlapping rects at
  // junctions and turns give continuous walkable coverage; there is no
  // rect that connects Route A's floors to Route B's floors except
  // through entry+hub, which is the single intended fork.
  // NOTE on the turn/seam rects below (aHoriz, aVert2, bHoriz, bHoriz2):
  // each one extends PAST its theoretical corner by a comfortable overlap
  // (well beyond playerR=13) rather than just touching the adjacent rect
  // edge-to-edge. Two rects that merely touch, once each is independently
  // shrunk by playerR for the margin check, leave a gap at the exact seam
  // that nothing covers — a "pinch point" the player gets stuck in. Found
  // this by actually walking the corridors in-game, not by inspection.
  floors: {
    entry: { x: 150, y: 308, w: 190, h: 64 },
    hub: { x: 295, y: 295, w: 90, h: 90 },
    aVert: { x: 295, y: 220, w: 90, h: 120 },
    aHoriz: { x: 295, y: 175, w: 650, h: 90 },      // left edge pulled back to aVert's, not just touching it
    aVert2: { x: 855, y: 175, w: 90, h: 125 },       // top edge pulled up to aHoriz's, not just touching it
    bVert: { x: 308, y: 340, w: 64, h: 100 },
    bHoriz: { x: 308, y: 408, w: 252, h: 64 },       // left edge pulled back to bVert's; ends at the secret wall
    bHoriz2: { x: 510, y: 408, w: 130, h: 64 },      // extends well back under the secret wall, not just touching bHoriz

    // Phantom branch: forks off the BOTTOM edge of aHoriz at x=598-662
    // (centered x=630, the exact midpoint between the two torch pairs at
    // x=500/x=760) and descends south, trending toward the real exit's
    // x-position (640) — the true final objective, not the fake one. Its
    // floor now runs all the way down to y=408 — bHoriz2's top edge exactly
    // (the real exit's own corridor floor) — rather than stopping short.
    // It still can't actually pass into that room: two floor rects that
    // only TOUCH at a shared edge (rather than overlap by more than
    // playerR on both sides) leave a gap once each is independently
    // shrunk by playerR for the margin check — see the note at the top of
    // this file. That's normally a bug to avoid; here it's exactly the
    // point, deliberately reused to let the corridor reach the wall
    // without ever opening into the goal room.
    phantomDrop: { x: 598, y: 225, w: 64, h: 183 },

    // Second branch off phantomDrop, heading back west — "towards the
    // beginning" — at y270-334 (well inside phantomDrop's span, for a
    // generous overlap). Its west edge (x=385) exactly meets aVert's and
    // hub's east edge (both x=295+90=385) — the same touch-not-overlap
    // technique as above, so it runs right up to that existing wall
    // barrier without ever opening back into the entry/hub area.
    phantomBack: { x: 385, y: 270, w: 277, h: 64 },
  },

  // Floor keys listed here are collidable (part of the walkable union) but
  // skipped entirely by drawFloors() — see the phantom branch comment above.
  hiddenFloorKeys: ["phantomDrop", "phantomBack"],

  // Hidden button at the dead end of phantomBack (near x=385, but placed a
  // little further in at x=410 so it sits inside the actually-reachable
  // interior, not right at the margin-blocked wall itself). Walking into
  // it is the only way to make the secret wall passable — see game.js.
  button: { x: 410, y: 300, r: 24 },

  // Rendered as a solid wall cap on Route B — but is NOT in the collision
  // list above (bHoriz and bHoriz2 already form one continuous floor
  // union), so it never actually blocks movement. This is the trick.
  secretWall: { x: 556, y: 408, w: 8, h: 64 },

  // Torches (small warm accent glows) — orange family only, never used
  // anywhere else in the maze, so it can never be confused with the exit
  // tell color. Route A keeps its original two pairs. Route B gets exactly
  // one pair (not two) — it's a much shorter corridor (bHoriz's usable
  // span before the secret wall is under half of aHoriz's), so a second
  // pair would be cramped. Placed mid-span, clear of the secret wall
  // (x=556) and the bVert turn (ends ~x372).
  torches: [
    { x: 500, y: 181 }, { x: 500, y: 259 },
    { x: 760, y: 181 }, { x: 760, y: 259 },
    { x: 430, y: 414 }, { x: 430, y: 466 },
  ],
  // Scuffs are generated at random in game.js now (see randomScuffsForRect)
  // — covering every visible corridor segment on both routes, not just a
  // fixed set on Route A.

  fakeExit: { x: 900, y: 300, r: 26 },
  realExit: { x: 640, y: 440, r: 26 },

  // The real exit's ring uses this color; nothing else in the maze does.
  // The fake exit deliberately omits it (plain white/gray ring instead).
  exitTellColor: "#4fd8e8",
};
