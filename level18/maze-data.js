// Level 18 — "The Empty Rooms". Same one-large-room + 10-hidden-door
// geometry as level 13/15/17, but each door now leads to a real,
// independently-rendered small room (same shape as a level27-32 "4-way
// maze" dead-end room) instead of a button/trap in the shared frame. Each
// destination room has 3 sconces on its 3 non-entrance walls; which one
// (if any) is unlit tells the player which hub side to try next. Chain 4
// correct guesses to unlock a hidden path at the hub's own top-center into
// the escape room. A wrong guess risks whatever trap that specific room
// rolled (tiger/floor/portal), same trio every dead end in this project
// uses -- an empty roll is simply harmless, same as everywhere else.
//
// Two coordinate frames share this one file: the HUB (one shared frame,
// same convention as level13/15/17 -- multiHub geometry, `button` proximity
// circles rather than the generic connect()/exits side+threshold system,
// since that system can't tell apart two exits on the same cardinal side --
// confirmed this exact failure mode this session with the level32 detour
// bug) and each destination ROOM (independently recentered at local
// (450,325), exactly like level27-32's own dead-end rooms).
"use strict";

const CANVAS_W = 900, CANVAS_H = 650;
const CORR_W = 70;
const MAIN_HUB_SIZE = 130;

// ---------------------------------------------------------------------------
// Hub frame (shared, single coordinate space)
// ---------------------------------------------------------------------------

const HUB_ROOM = { x: 250, y: 125, w: 400, h: 260 }; // x:250-650, y:125-385, center (450,255)

const ENTRY_VERT = { x: 415, y: 350, w: 70, h: 295 }; // south spawn corridor, y:350-645

const BRANCH_DEPTH = 110;
const OVERLAP = 40;
const BUTTON_INSET = 24;

// Same shape every hidden door's own branch/button/roomMouth uses (see
// hiddenRoomsList() below) -- lifted to module scope so the hidden north
// path (not one of the 10 numbered doors, just built the identical way)
// can reuse it too.
function topDoor(x, numeral) {
  return {
    numeral, hubSide: "top",
    floor: { x: x - CORR_W / 2, y: HUB_ROOM.y - BRANCH_DEPTH, w: CORR_W, h: BRANCH_DEPTH + OVERLAP },
    button: { x, y: HUB_ROOM.y - BRANCH_DEPTH + BUTTON_INSET, r: 24 },
    roomMouth: { x, y: HUB_ROOM.y + OVERLAP - BUTTON_INSET },
    numeralPos: { x, y: HUB_ROOM.y + 25 },
  };
}

// The hidden path north -- built exactly like any other hidden door, but
// genuinely not part of the floor union (not just undecorated) until
// state.correctCount reaches 4, same convention level15's own Invisible
// Door uses. Nothing to walk on, nothing to see, until it's earned. Once
// touched (see game.js's checkNorthPath()), it leads into a real,
// separately-rendered escape room (ESCAPE_ROOM below), not just an area
// tacked onto this shared hub frame.
const NORTH_DOOR = topDoor(450, null);
const NORTH_BRANCH = NORTH_DOOR.floor;

function hiddenRoomsList() {
  function bottom(x, numeral) {
    return {
      numeral, hubSide: "bottom",
      floor: { x: x - CORR_W / 2, y: HUB_ROOM.y + HUB_ROOM.h - OVERLAP, w: CORR_W, h: BRANCH_DEPTH + OVERLAP },
      button: { x, y: HUB_ROOM.y + HUB_ROOM.h + BRANCH_DEPTH - BUTTON_INSET, r: 24 },
      roomMouth: { x, y: HUB_ROOM.y + HUB_ROOM.h - OVERLAP + BUTTON_INSET },
      numeralPos: { x, y: HUB_ROOM.y + HUB_ROOM.h - 25 },
    };
  }
  function left(y, numeral) {
    return {
      numeral, hubSide: "left",
      floor: { x: HUB_ROOM.x - BRANCH_DEPTH, y: y - CORR_W / 2, w: BRANCH_DEPTH + OVERLAP, h: CORR_W },
      button: { x: HUB_ROOM.x - BRANCH_DEPTH + BUTTON_INSET, y, r: 24 },
      roomMouth: { x: HUB_ROOM.x + OVERLAP - BUTTON_INSET, y },
      numeralPos: { x: HUB_ROOM.x + 25, y },
    };
  }
  function right(y, numeral) {
    return {
      numeral, hubSide: "right",
      floor: { x: HUB_ROOM.x + HUB_ROOM.w - OVERLAP, y: y - CORR_W / 2, w: BRANCH_DEPTH + OVERLAP, h: CORR_W },
      button: { x: HUB_ROOM.x + HUB_ROOM.w + BRANCH_DEPTH - BUTTON_INSET, y, r: 24 },
      roomMouth: { x: HUB_ROOM.x + HUB_ROOM.w - OVERLAP + BUTTON_INSET, y },
      numeralPos: { x: HUB_ROOM.x + HUB_ROOM.w - 25, y },
    };
  }

  // Numerals are pure flavor -- the puzzle only ever cares about hubSide,
  // never which specific numeral a room happens to carry. Arranged so I/X
  // sit on top and VI/VII sit on bottom, matching the brief's own example.
  return [
    topDoor(320, "X"), topDoor(580, "I"),
    right(155, "II"), right(255, "III"), right(355, "IV"),
    bottom(580, "VI"), bottom(320, "VII"),
    left(355, "IX"), left(255, "VIII"), left(155, "V"),
  ];
}

const HIDDEN_ROOMS = hiddenRoomsList();

const FLOORS = { room: HUB_ROOM, entryVert: ENTRY_VERT, northBranch: NORTH_BRANCH };
const HIDDEN_FLOOR_KEYS = [];
HIDDEN_ROOMS.forEach((r, i) => {
  const key = "hidden" + i;
  FLOORS[key] = r.floor;
  HIDDEN_FLOOR_KEYS.push(key);
});

// ---------------------------------------------------------------------------
// Destination-room geometry (independently recentered local frame,
// (450,325), same convention level27-32's own dead-end rooms use).
// ---------------------------------------------------------------------------

const OPPOSITE = { N: "S", S: "N", E: "W", W: "E" };
const HUB_SIDE_TO_COMPASS = { top: "N", bottom: "S", left: "W", right: "E" };
const COMPASS_TO_HUB_SIDE = { N: "top", S: "bottom", W: "left", E: "right" };
const OPPOSITE_HUB_SIDE = { top: "bottom", bottom: "top", left: "right", right: "left" };

function makeHub(size) {
  const half = size / 2;
  return { x: 450 - half, y: 325 - half, w: size, h: size };
}
function branchRect(side, length, hub) {
  const half = CORR_W / 2;
  if (side === "N") return { x: 450 - half, y: hub.y - length, w: CORR_W, h: length + 35 };
  if (side === "S") return { x: 450 - half, y: hub.y + hub.h - 35, w: CORR_W, h: length + 35 };
  if (side === "E") return { x: hub.x + hub.w - 35, y: 325 - half, w: length + 35, h: CORR_W };
  return { x: hub.x - length, y: 325 - half, w: length + 35, h: CORR_W }; // W
}
function triggerFor(side, hub, length) {
  if (side === "N") return hub.y - length + 40;
  if (side === "S") return hub.y + hub.h + length - 40;
  if (side === "E") return hub.x + hub.w + length - 40;
  return hub.x - length + 40; // W
}
function spawnFor(side, hub, length) {
  if (side === "N") return { x: 450, y: hub.y - length + 65 };
  if (side === "S") return { x: 450, y: hub.y + hub.h + length - 65 };
  if (side === "E") return { x: hub.x + hub.w + length - 65, y: 325 };
  return { x: hub.x - length + 65, y: 325 }; // W
}
function wallCenter(side, hub) {
  if (side === "N") return { x: 450, y: hub.y };
  if (side === "S") return { x: 450, y: hub.y + hub.h };
  if (side === "E") return { x: hub.x + hub.w, y: 325 };
  return { x: hub.x, y: 325 }; // W
}

const ROOM_ENTRANCE_DEPTH = 110;
// The unreachable Minotaur room, glimpsed across a real gap -- deep enough
// that its FAR wall sits well past the canvas edge in the direction it
// recedes (so there's genuine off-screen space for him to patrol into),
// but its two SIDE walls are sized to land back on-canvas, near the near
// wall -- so the chamber reads as an actual bounded room (near wall +
// both side walls visible, framing it) rather than an edge-to-edge
// colored plane with no visible boundary anywhere.
const MINOTAUR_GAP = CORR_W; // "the size of a normal corridor" between the two rooms -- an honest void, not a bent/hidden connector
const MINOTAUR_ROOM_DEPTH = 420; // deep enough that its far edge sits well past the canvas edge in the direction it recedes
// Each side wall sits exactly as far from the screen edge as it is from
// the player's own chamber wall on that same axis -- i.e. centered
// between the two -- rather than an arbitrary fixed width. Solving
// (screenHalf - f) = (f - hubHalf) gives f = (screenHalf + hubHalf) / 2,
// so the full span (2f) is just screenHalf + hubHalf. The two orientations
// use different screen axes (N/S doors span horizontally, against
// CANVAS_W; E/W doors span vertically, against CANVAS_H), so they get
// their own span values.
const MINOTAUR_ROOM_SPAN_NS = CANVAS_W / 2 + MAIN_HUB_SIZE / 2;
const MINOTAUR_ROOM_SPAN_EW = CANVAS_H / 2 + MAIN_HUB_SIZE / 2;

// Rolls this room's trap (same trio/weighting every dead end in this
// project already uses) and its sconce pattern -- which of its 3
// non-entrance walls (far + the 2 perpendiculars) is unlit, or none.
function rollTrap(chance) {
  if (Math.random() > chance) return null;
  const roll = Math.random();
  if (roll < 1 / 3) return "tiger";
  if (roll < 2 / 3) return "floor";
  return "portal";
}

function buildDestinationRoom(door, index) {
  const entranceSide = OPPOSITE[HUB_SIDE_TO_COMPASS[door.hubSide]];
  const hub = makeHub(MAIN_HUB_SIZE);
  const entranceBranch = branchRect(entranceSide, ROOM_ENTRANCE_DEPTH, hub);
  const farCompass = OPPOSITE[entranceSide];
  const perpendiculars = (entranceSide === "N" || entranceSide === "S") ? ["E", "W"] : ["N", "S"];
  const sconceWalls = [farCompass, ...perpendiculars]; // the room's own 3 non-entrance walls

  const options = [farCompass, perpendiculars[0], perpendiculars[1], null];
  const missingWall = options[Math.floor(Math.random() * options.length)];

  return {
    id: "room" + index,
    numeral: door.numeral,
    hubSide: door.hubSide,
    entranceSide,
    hub,
    floors: { hub, entrance: entranceBranch },
    trigger: triggerFor(entranceSide, hub, ROOM_ENTRANCE_DEPTH),
    spawn: spawnFor(entranceSide, hub, ROOM_ENTRANCE_DEPTH),
    sconces: sconceWalls.map((side) => ({ side, pos: wallCenter(side, hub), lit: side !== missingWall })),
    missingWall,
    trapType: rollTrap(0.6),
    // A genuinely large room glimpsed across a real gap (MINOTAUR_GAP, one
    // corridor-width of nothing -- not a bent/hidden connector) past the
    // far wall -- floored the same FLOOR_LIT color as every other room in
    // this level (see game.js's drawMinotaurRoomFloor()), with a wall
    // stroke around its whole perimeter so it reads as "the side of an
    // actual room," not a lit patch of void. Deep enough in the direction
    // it recedes that its far wall stays off-canvas (genuine off-screen
    // roaming space for Minotaur.update()'s own default "patrol" mode,
    // exactly like levels 26-28's own Minotaur), but sized in the
    // direction it spans so its two SIDE walls land back on-canvas near
    // the near wall -- the near wall plus both side walls are visible,
    // framing an actual bounded chamber, while the far wall and whatever
    // lies beyond it stays hidden in the dark. No floor bridges the gap,
    // so it's never reachable -- a teaser, not a real destination. Every
    // room gets one computed (cheap), but only the room game.js
    // designates state.minotaurRoomIdx for (see enterRoom() -- always the
    // 3rd room entered each attempt, regardless of which one that turns
    // out to be) actually spawns/draws him there, and only that room's
    // own timed reveal (see game.js's updateMinotaurReveal()/
    // minotaurRevealProgress()) fades the rest of the scene into view as
    // the player nears its center.
    minotaurPatrol: (() => {
      const c = wallCenter(farCompass, hub);
      const span = (farCompass === "N" || farCompass === "S") ? MINOTAUR_ROOM_SPAN_NS : MINOTAUR_ROOM_SPAN_EW;
      let floor;
      if (farCompass === "N") floor = { x: c.x - span / 2, y: c.y - MINOTAUR_GAP - MINOTAUR_ROOM_DEPTH, w: span, h: MINOTAUR_ROOM_DEPTH };
      else if (farCompass === "S") floor = { x: c.x - span / 2, y: c.y + MINOTAUR_GAP, w: span, h: MINOTAUR_ROOM_DEPTH };
      else if (farCompass === "E") floor = { x: c.x + MINOTAUR_GAP, y: c.y - span / 2, w: MINOTAUR_ROOM_DEPTH, h: span };
      else floor = { x: c.x - MINOTAUR_GAP - MINOTAUR_ROOM_DEPTH, y: c.y - span / 2, w: MINOTAUR_ROOM_DEPTH, h: span }; // W

      // 4 waypoints spread across the whole floor -- rolled fresh per
      // attempt like everything else here, so the patrol route (and
      // whether he happens to wander somewhere visible near the gap, or
      // off into the off-canvas portion) varies each time. Inset well
      // past his own 30px collision radius from every wall, same reason
      // the original 2-waypoint version needed the same margin: a
      // waypoint placed any closer is a target Engine.resolveFloor never
      // actually lets him reach, and he sticks a few px short forever.
      const inset = 60;
      const waypoints = [];
      for (let i = 0; i < 4; i++) {
        waypoints.push({
          x: floor.x + inset + Math.random() * Math.max(0, floor.w - inset * 2),
          y: floor.y + inset + Math.random() * Math.max(0, floor.h - inset * 2),
        });
      }
      return { floor, waypoints };
    })(),
  };
}

// Given a destination room and the side it was JUST entered from (its own
// hubSide), resolves which hub side the player should try next -- the one
// fixed rule the whole puzzle hangs on. See maze-data.js's own header
// comment / DESIGN.md for the derivation.
function resolveHint(room) {
  if (room.missingWall === null) return OPPOSITE_HUB_SIDE[room.hubSide];
  const farCompass = OPPOSITE[room.entranceSide];
  if (room.missingWall === farCompass) return room.hubSide;
  return COMPASS_TO_HUB_SIDE[room.missingWall];
}

const DESTINATION_ROOMS = HIDDEN_ROOMS.map((door, i) => buildDestinationRoom(door, i));

// ---------------------------------------------------------------------------
// Escape room -- a real, separately-rendered destination (big hub, noFog,
// same "isEscapeRoom" shape level24-32's own finale rooms already use),
// not just an area tacked onto the hub's shared frame. Reached only via
// NORTH_DOOR once state.unlocked (see game.js's checkNorthPath()).
// ---------------------------------------------------------------------------

function makeBigHub(w, h) {
  return { x: 450 - w / 2, y: 325 - h / 2, w, h };
}

const ESCAPE_HUB = makeBigHub(640, 460);
const ESCAPE_ENTRANCE = branchRect("S", ROOM_ENTRANCE_DEPTH, ESCAPE_HUB);
const ESCAPE_ROOM = {
  id: "escapeRoom",
  isEscapeRoom: true,
  noFog: true,
  hub: ESCAPE_HUB,
  floors: { hub: ESCAPE_HUB, entrance: ESCAPE_ENTRANCE },
  entranceSide: "S",
  trigger: triggerFor("S", ESCAPE_HUB, ROOM_ENTRANCE_DEPTH),
  spawn: spawnFor("S", ESCAPE_HUB, ROOM_ENTRANCE_DEPTH),
  escapeOrb: { x: 450, y: 325, r: 26 },
};

const MAZE = {
  start: { x: 450, y: 465 },
  playerR: 13,

  floors: FLOORS,
  hiddenFloorKeys: HIDDEN_FLOOR_KEYS,
  hiddenRooms: HIDDEN_ROOMS,
  destinationRooms: DESTINATION_ROOMS,
  northBranchKey: "northBranch",
  northDoor: NORTH_DOOR,
  escapeRoom: ESCAPE_ROOM,
  orbHaloColor: "rgba(90, 220, 140, 0.9)",

  torches: [
    { x: 450, y: HUB_ROOM.y + 6 },
    { x: HUB_ROOM.x + 6, y: HUB_ROOM.y + HUB_ROOM.h / 2 },
    { x: HUB_ROOM.x + HUB_ROOM.w - 6, y: HUB_ROOM.y + HUB_ROOM.h / 2 },
  ],
};
