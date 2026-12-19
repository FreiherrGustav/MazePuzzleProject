"use strict";
// The opening room -- a single bare, exit-less room the player fades into
// after the fall, leading (once solved) into level1's own front door.
//
// This same room is also where the player RETURNS after each chapter's end
// (except chapter 1) -- see game.js's RETURN_MODE. Each return visit adds
// one more dead-end corridor off a previously-unopened wall (cosmetically
// permanent -- once open, a corridor stays open on every later visit) plus
// a fresh puzzle that unlocks the NEXT wall in turn. All of that shared
// geometry lives here so game.js's per-mode logic never duplicates a rect.
//
// Sized well above every other level's own room (the room+rocks family's
// own big room is 400x260) specifically so the chapter-2 "search the room
// by ear" puzzle has enough real distance between its tone anchors and its
// hidden spot to actually read as a search, not an instant glance -- see
// style.css's own canvas aspect-ratio comment, which has to track this.
const CANVAS_W = 1400, CANVAS_H = 900;

const ROOM = { x: 250, y: 150, w: 900, h: 600 }; // x:250-1150, y:150-750, center (700,450)
const CENTER_X = ROOM.x + ROOM.w / 2, CENTER_Y = ROOM.y + ROOM.h / 2; // (700, 450)

// Off the room's right wall -- entirely absent from the floor union (see
// game.js's currentFloors()) until the player proves they can hold still,
// same "invisible door" technique level15's own Invisible Door and
// level18's NORTH_DOOR already use: the rect is simply omitted from the
// floors object passed to Engine.resolveFloor/drawFloors until a
// condition flips, never a wall that "opens." This is the very first
// corridor opened (chapter 1's own puzzle) -- on every later return visit
// it's included unconditionally (see game.js), already open but leading
// nowhere new: there's no exit trigger tied to it once RETURN_MODE is set.
const PASSAGE = { x: ROOM.x + ROOM.w - 40, y: CENTER_Y - 35, w: 260, h: 70 }; // 40px overlap into the room, same convention every branch in this project uses
const PASSAGE_EXIT_X = PASSAGE.x + PASSAGE.w - 40; // near the passage's far end -- crossing this hands off to level1

// Opened by the chapter-2 return puzzle ("Listen closely...") -- off the
// room's top wall.
const PASSAGE_UP = { x: CENTER_X - 35, y: ROOM.y - 100, w: 70, h: 140 }; // 40px overlap + 100px of new floor above the room
const PASSAGE_UP_EXIT_Y = PASSAGE_UP.y + 40; // near the passage's far (top) end

// Opened by the chapter-3 return puzzle ("Capture the light...") -- off the
// room's left wall, mirroring PASSAGE (right) exactly.
const PASSAGE_LEFT = { x: ROOM.x - 220, y: CENTER_Y - 35, w: 260, h: 70 };
const PASSAGE_LEFT_EXIT_X = PASSAGE_LEFT.x + 40; // near the passage's far (left) end

// Opened by the chapter-4 return puzzle ("Retrace the past...") -- off the
// room's bottom wall, mirroring PASSAGE_UP exactly (same 140-total-length
// shape, just facing south).
const PASSAGE_DOWN = { x: CENTER_X - 35, y: ROOM.y + ROOM.h - 40, w: 70, h: 140 }; // 40px overlap + 100px of new floor below the room
const PASSAGE_DOWN_EXIT_Y = PASSAGE_DOWN.y + PASSAGE_DOWN.h - 40; // near the passage's far (bottom) end

// ----------------------------------------------------------------------
// Chapter-2 return puzzle ("Listen closely..."): three tone anchors, one
// per still-unopened wall at that point (up/left/down -- right is already
// open from the very first visit). Placed just inside the room near each
// wall's own midpoint so their proximity falloffs read as "coming from"
// that wall. Which literal tone (hi/mid/low) lands on which wall doesn't
// matter -- see audio.js -- only the spatial anchor position does.
// ----------------------------------------------------------------------
const TONE_ANCHOR_UP = { x: CENTER_X, y: ROOM.y + 35 };
const TONE_ANCHOR_LEFT = { x: ROOM.x + 35, y: CENTER_Y };
const TONE_ANCHOR_DOWN = { x: CENTER_X, y: ROOM.y + ROOM.h - 35 };
// Wide enough that no point in the room is ever fully silent on any of the
// three (max anchor-to-far-corner distance in this room is ~720px), but
// still tight enough relative to the room's own much bigger size that
// where you stand actually changes the mix a lot -- see game.js's
// proximityVolume(), a plain linear falloff to 0 at this radius. That's
// the "plenty of overlaps, sometimes two, sometimes all three" the spec
// asks for, purely from distance, no hard zone boundaries.
const TONE_RADIUS = 850;

// The hidden 4th-pitch spot is randomized fresh per page load (see
// game.js's pickSpot()) -- only its allowed spawn AREA (well clear of
// every wall, so it never reads as "belonging" to one of the three tone
// anchors) lives here as static data. Radius deliberately NOT scaled up
// with the room -- a small, fixed-size target lost somewhere in a much
// bigger search area is exactly what makes this a search now.
const SPOT_MARGIN = 120;
const SPOT_AREA = { x: ROOM.x + SPOT_MARGIN, y: ROOM.y + SPOT_MARGIN, w: ROOM.w - SPOT_MARGIN * 2, h: ROOM.h - SPOT_MARGIN * 2 };
// SPOT_RADIUS is the UNLOCK hitbox only -- small and hard-edged, exactly
// where the 1s dwell timer actually counts (see game.js's updateRoomCh2).
// It is NOT how far the spot's own tone can be heard any more: a small
// hard-edged AUDIBLE radius made the tone read as an obvious on/off
// "blip" the instant you crossed its boundary, giving the spot away by
// itself. SPOT_AUDIO_RADIUS instead reaches almost the room's own full
// diagonal (~1082px), with a plain linear falloff (see game.js's
// proximityVolume(), called with power 1 for this one) -- an even,
// gradual dissipation across nearly the whole room, rather than a
// concentrated pocket, so finding the spot is genuinely "which direction
// is this getting louder," not "did I just cross a line."
const SPOT_RADIUS = 48; // 40 * 1.2 -- widened 20% (the puzzle read as effective but too fussy to actually pin down at the original size)
const SPOT_AUDIO_RADIUS = 1100;
// Also kept clear of the room's own center (see game.js's pickSpot(),
// which rejection-samples within SPOT_AREA against this) -- center is
// where a player naturally lingers while getting their bearings, so a
// spot that could land there read as too easy to stumble onto by accident
// rather than something that had to be actually searched for.
const SPOT_MIN_CENTER_DIST = 220;

// ----------------------------------------------------------------------
// Chapter-3 return puzzle ("Capture the light..."): an "end zone" at the
// far tip of each already-open dead-end corridor (right, up), where
// standing still narrows the fog enough to reveal that corridor's own
// sconce -- see game.js's updateFocus()/drawSconce().
// ----------------------------------------------------------------------
const END_ZONE_RIGHT = { x: PASSAGE.x + PASSAGE.w - 70, y: PASSAGE.y, w: 70, h: PASSAGE.h };
const SCONCE_RIGHT = { x: PASSAGE.x + PASSAGE.w - 30, y: CENTER_Y };
const END_ZONE_UP = { x: PASSAGE_UP.x, y: PASSAGE_UP.y, w: PASSAGE_UP.w, h: 60 };
const SCONCE_UP = { x: CENTER_X, y: PASSAGE_UP.y + 20 };

const MAZE = {
  start: { x: CENTER_X, y: CENTER_Y }, // room center -- the player fades in here, no entrance corridor needed
  // Every other level's canvas is 1000px wide at the same 96vmin CSS
  // display width (see style.css) -- this one is 1400px wide at that same
  // 96vmin, so a figure drawn at the usual playerR=13 renders visibly
  // smaller on screen here (13 * 1000/1400 of its usual size) purely from
  // the extra canvas resolution, not because the character itself is
  // actually smaller. Scaled up by that same 1400/1000 ratio so it reads
  // as the same on-screen size as everywhere else in the game.
  playerR: 13 * (CANVAS_W / 1000),
  room: ROOM,
  passage: PASSAGE,
  passageExitX: PASSAGE_EXIT_X,
  passageUp: PASSAGE_UP,
  passageUpExitY: PASSAGE_UP_EXIT_Y,
  passageLeft: PASSAGE_LEFT,
  passageLeftExitX: PASSAGE_LEFT_EXIT_X,
  passageDown: PASSAGE_DOWN,
  passageDownExitY: PASSAGE_DOWN_EXIT_Y,
  toneAnchorUp: TONE_ANCHOR_UP,
  toneAnchorLeft: TONE_ANCHOR_LEFT,
  toneAnchorDown: TONE_ANCHOR_DOWN,
  toneRadius: TONE_RADIUS,
  spotArea: SPOT_AREA,
  spotRadius: SPOT_RADIUS,
  spotAudioRadius: SPOT_AUDIO_RADIUS,
  spotMinCenterDist: SPOT_MIN_CENTER_DIST,
  endZoneRight: END_ZONE_RIGHT,
  sconceRight: SCONCE_RIGHT,
  endZoneUp: END_ZONE_UP,
  sconceUp: SCONCE_UP,
};
