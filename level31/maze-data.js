// Level 31 — "The Atmosphere Plant Lock" (Light-Frequency Relay), redesigned
// as a multi-room relay rather than one fully-visible room: the original
// single-room version made the whole beam path visible at once, which made
// the correct combination too easy to spot by eye. Now each beam-bending
// object lives in its OWN room, reachable only by walking the room graph,
// and the player has to hold the layout in memory rather than just reading
// it off the screen.
//
// Still a lookup-table simulation, not literal optics -- see game.js's own
// `prismExitSide`/`rotateCW` for the one fixed rule, applied identically
// wherever a prism appears: a prism's own state is a plain clockwise
// rotation, applied to WHATEVER direction the light currently hitting it
// happens to be traveling. This is "two lights hitting the same prism
// refract the same way" in its most literal sense -- blue and a lit
// crystal's own light both pass through the exact same formula with the
// exact same step count; they just naturally land on different exit sides
// if they arrive from different sides. It is deliberately NOT a
// physically-reversible mirror: a crystal's own light, retracing back
// through the prism that lit it, can and often does come out somewhere
// that does NOT lead back to the main chain (see game.js's
// `traceLiveCrystalBeam`) -- that's the intended behavior, not a bug to
// route around. A crystal's COUNTING toward the solution
// (`state.crystals`) latches permanently the instant it first lights and
// is never revisited -- but what its own light is currently shown doing,
// room by room, is fully LIVE, recomputed every frame off whatever its
// feeder prism(s) currently read, exactly like the main beam. Every beam-
// relevant object (`room.beamObject`) sits at its own room's hub center
// (450,325), the same shared-coordinate convention every room in this
// project already uses; the global relay (`simulateBeam()`/
// `traceLiveCrystalBeam()` in game.js -- both thin wrappers over the same
// `traceBeamFrom()` walk) hops from room to room via each room's own
// `exits` array -- the exact same graph the player walks -- redirecting at
// each object exactly like the single-room version's local raycast did,
// just one room-hop at a time instead of one straight-line step. Once
// prism A is aimed home AND both crystals' own live light is CURRENTLY
// reaching room2 too -- not just "have been lit at some point" (see
// game.js's `allThreeMerged()`, the actual `isSolved()` condition) -- the
// receiver's own three converging legs switch from their individual
// colors to a single wide white beam, "mixing" them as they strike the
// final crystal.
//
// This IS a real maze, not just a chain of set-piece rooms: every real
// junction room (every room past the single-corridor entrance, other than
// room4 and escapeRoom, which are destinations, not junctions) is a full
// 4-path room, with whichever of its 4 sides the puzzle doesn't actually
// need filled by a plain, undecorated `addDeadEnd()` room -- a real wrong
// turn, discoverable only by walking it, never telegraphed by anything
// about the junction room itself. This is deliberate: with every
// meaningful room wired to 4 real exits, which way is actually "forward"
// is never obvious just from standing in a junction. room1 itself is
// deliberately excluded from this: it stays a single-corridor entrance
// (one exit, north), exactly as originally specified, so the player is
// committed to the maze from the very first step with no way to wander
// off (and loop back around to where they started) before they've even
// reached the first real puzzle room.
//
// --- The room graph -------------------------------------------------------
//
//   room1 (Entrance, a single corridor north -- the one room in this maze
//     that is NOT a 4-path junction) -- the light generator lives here,
//     always firing north. There is nowhere else to go from here.
//
//   room2 (the first room up, a real 4-path hub: S back to room1, N/E/W all
//     real) -- PRISM A. Its current state decides which ONE of the other
//     three paths the beam actually reaches this moment: N continues the
//     main chain toward the final room, E reaches prism R's chain, W
//     reaches prism L's chain. State 0 (pass-through) sends it N; state 1
//     (90°) sends it E; state 3 (270°) sends it W; state 2 (reverse) just
//     sends it back out the way it came, a dead end. Unlike every other
//     junction in this maze, all 4 of room2's own sides are already real
//     puzzle content -- no wrong-turn filling needed here.
//
//   room3 (a real 4-path junction now, not just a pass-through) -- no
//     beamObject at all; the beam (and the player) pass straight through
//     on S<->N on the way to the final room, same as before. E/W are wrong
//     turns. This is deliberately the "2nd room up," so the final room
//     ends up exactly 3 rooms up from room1, matching the brief.
//
//   room4 (the final room, "3 rooms up") -- the RECEIVER, and (along with
//     escapeRoom) the one exception to "every room is 4-path": it's a
//     destination, not a junction. Starts with only an S exit; north stays
//     sealed until solved. Needs THREE simultaneous LIVE inputs to unlock,
//     all genuinely reaching this room at once -- the main beam from the S
//     side (only true while prism A points north), AND each crystal's own
//     re-emitted light also currently making it all the way here through
//     its own feeder prism(s) (see game.js's `allThreeMerged`). A crystal
//     that lit once and then had its feeder prism wandered elsewhere is
//     still permanently "unlockable" (`state.crystals` stays sticky, the
//     crystal keeps glowing) but no longer COUNTS toward opening the
//     vault -- triggering both crystals once and then just pointing prism
//     A home is deliberately NOT enough; all three lights have to actually
//     be focused on the center prism together. Once that's true,
//     `state.vaultOpen` latches permanently and room4's own N exit gets
//     connected for real (see game.js's `openVault()`, which reuses
//     `connectRooms` — the exact same `connect()` this file uses
//     everywhere else, just called later) to a proper Escape Room.
//
//   room2E (prism R's own room, a real 4-path junction, reached via room2's
//     E side -- "1 over" from room2) -- PRISM R. Blue always arrives here
//     traveling east; R's own correct state (1, a 90-degree clockwise
//     rotation -- see game.js's `rotateCW`) sends it south, down toward
//     the right crystal's chain. Once the crystal is lit, its own light
//     re-emerges here traveling NORTH instead (having come back up
//     through midRight) -- the SAME state, the SAME rotation, applied to
//     that different entry direction, sends it out EAST instead, into
//     this room's own dead end, not back toward room2. That's intentional
//     (see game.js's header comment on `rotateCW`): the crystal's light is
//     turned the identical clockwise amount blue's was, it doesn't retrace
//     blue's path backward. Any other state sends blue somewhere that
//     dead-ends at this room's own remaining wall (or one of its own
//     wrong-turn rooms). N/E are wrong turns.
//
//   midRight (the "1st room down" from room2E) -- a genuine plain single
//     corridor, S<->N only, no beamObject, no wrong turns of its own -- the
//     same exception room1 already is. It exists purely so the right
//     crystal sits a real 2 rooms down from room2E, not 1, matching the
//     brief's own "1 over and 2 down" layout.
//
//   crystalRight (the "2nd room down," a real 4-path junction) -- holds the
//     right CRYSTAL. Mirror layout for the left chain: room2W (PRISM L,
//     correct state 3 -- a 270-degree clockwise rotation, the mirror-image
//     amount from R's, since blue arrives here traveling WEST instead of
//     east; "1 over" west) -> midLeft (plain single corridor, "1 down") ->
//     crystalLeft ("2 down"). A crystal can only ever be lit by the live
//     beam actually reaching it (i.e. prism A AND the matching side prism
//     both correctly set at the same moment) -- once that happens even
//     once, `state.crystals.right`/`.left` latches true PERMANENTLY
//     (game.js never un-sets it), so the crystal itself stays lit and the
//     player is free to wander off and work on the other chain without
//     losing that progress. BUT that alone does NOT finish the puzzle --
//     see game.js's `allThreeMerged`/`isSolved`: winning needs each
//     crystal's own live re-emitted light (`traceLiveCrystalBeam`) to
//     CURRENTLY be reaching all the way back to room2 (the center prism)
//     at the same time prism A is aimed home, which is a DIFFERENT prism
//     state than the one that originally lit it (R's own lighting state is
//     1; the state that instead sends its light back to room2 is 3 -- L is
//     the mirror, lighting state 3, return state 1). So the real solve
//     sequence is: light both crystals (however you like, and in whichever
//     order), then deliberately RE-AIM both R and L to their own "focus on
//     room2" state before finally turning prism A home -- triggering both
//     crystals once and then just pointing prism A north is deliberately
//     NOT sufficient. N/E/W off crystalRight (N/W/E off crystalLeft) are
//     wrong turns.
//
//   escapeRoom -- built at boot (hub/orb both exist from the start) but
//     not connected to anything until `openVault()` actually wires it in.
//     The other exception to "every room is 4-path" -- it's the reward,
//     not a junction.
"use strict";

const CANVAS_W = 900, CANVAS_H = 650;
const CORR_W = 70;
const OVERLAP = 35;
const EDGE_MARGIN = 30;

const MAIN_HUB_SIZE = 130; // wide enough to comfortably route around a room's own centered prism
const FLOOR_LIT_MAIN = "#2c3049";

const SIDES = ["N", "E", "S", "W"];
const OPPOSITE = { N: "S", S: "N", E: "W", W: "E" };

function makeHub(size) {
  const half = size / 2;
  return { x: 450 - half, y: 325 - half, w: size, h: size };
}
function makeBigHub(w, h) {
  return { x: 450 - w / 2, y: 325 - h / 2, w, h };
}

function branchRect(side, length, hub) {
  const half = CORR_W / 2;
  if (side === "N") return { x: 450 - half, y: hub.y - length, w: CORR_W, h: length + OVERLAP };
  if (side === "S") return { x: 450 - half, y: hub.y + hub.h - OVERLAP, w: CORR_W, h: length + OVERLAP };
  if (side === "E") return { x: hub.x + hub.w - OVERLAP, y: 325 - half, w: length + OVERLAP, h: CORR_W };
  return { x: hub.x - length, y: 325 - half, w: length + OVERLAP, h: CORR_W }; // W
}
function branchLength(side, hub) {
  if (side === "N") return hub.y - EDGE_MARGIN;
  if (side === "S") return (CANVAS_H - EDGE_MARGIN) - (hub.y + hub.h);
  if (side === "E") return (CANVAS_W - EDGE_MARGIN) - (hub.x + hub.w);
  return hub.x - EDGE_MARGIN; // W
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
// The hub's own near boundary on a given side -- where the room's floor
// stops and the corridor floor begins.
function hubEdgePoint(side, hub) {
  if (side === "N") return { x: 450, y: hub.y };
  if (side === "S") return { x: 450, y: hub.y + hub.h };
  if (side === "E") return { x: hub.x + hub.w, y: 325 };
  return { x: hub.x, y: 325 }; // W
}
// The FAR end of that same corridor -- where it either meets the next
// room's own hub or, for a dead end, simply stops. game.js's beam
// rendering uses this (not `hubEdgePoint`) so the light visibly travels
// the corridor's own full length rather than stopping right at the hub's
// own wall.
function corridorFarPoint(side, hub) {
  const length = branchLength(side, hub);
  if (side === "N") return { x: 450, y: hub.y - length };
  if (side === "S") return { x: 450, y: hub.y + hub.h + length };
  if (side === "E") return { x: hub.x + hub.w + length, y: 325 };
  return { x: hub.x - length, y: 325 }; // W
}

function diagonalTorches(hub) {
  const inset = 6;
  return [
    { x: hub.x + inset, y: hub.y + inset },
    { x: hub.x + hub.w - inset, y: hub.y + hub.h - inset },
  ];
}

function buildMaze() {
  const rooms = {};

  function makeRoom(id, hub) {
    const r = { id, hub, floors: { hub }, hiddenKeys: [], exits: [], torches: diagonalTorches(hub) };
    rooms[id] = r;
    return r;
  }
  function connect(idA, sideA, idB, sideB) {
    const A = rooms[idA], B = rooms[idB];
    const lenA = branchLength(sideA, A.hub);
    const lenB = branchLength(sideB, B.hub);
    A.floors["b_" + sideA] = branchRect(sideA, lenA, A.hub);
    B.floors["b_" + sideB] = branchRect(sideB, lenB, B.hub);
    const spawnA = spawnFor(sideA, A.hub, lenA);
    const spawnB = spawnFor(sideB, B.hub, lenB);
    const exitA = { side: sideA, trigger: triggerFor(sideA, A.hub, lenA), toRoom: idB, toSpawn: spawnB, toSide: sideB };
    const exitB = { side: sideB, trigger: triggerFor(sideB, B.hub, lenB), toRoom: idA, toSpawn: spawnA, toSide: sideA };
    A.exits.push(exitA);
    B.exits.push(exitB);
    return { exitA, exitB };
  }

  // A plain, undecorated wrong turn -- same hub shape as every real room,
  // one single exit back the way it came, no beamObject, no tell of any
  // kind distinguishing it from a real junction until you've actually
  // walked it and found nothing there.
  let deadEndCount = 0;
  function addDeadEnd(fromRoomId, side) {
    const id = "dead" + (deadEndCount++);
    makeRoom(id, makeHub(MAIN_HUB_SIZE));
    connect(fromRoomId, side, id, OPPOSITE[side]);
    return id;
  }
  // Fills every side of `roomId` NOT already wired with a plain dead end,
  // so every real junction in this maze ends up a genuine 4-path room.
  function fillRemainingWithDeadEnds(roomId) {
    const room = rooms[roomId];
    const used = new Set(room.exits.map((e) => e.side));
    SIDES.forEach((side) => { if (!used.has(side)) addDeadEnd(roomId, side); });
  }

  // --- room1: Entrance -- the light generator ------------------------------
  makeRoom("room1", makeHub(MAIN_HUB_SIZE));
  rooms.room1.spawnPoint = { x: 450, y: 325 };
  rooms.room1.beamObject = { type: "emitter", dir: "N" };

  // --- room2: first 4-path room -- prism A ---------------------------------
  makeRoom("room2", makeHub(MAIN_HUB_SIZE));
  connect("room1", "N", "room2", "S");
  rooms.room2.beamObject = { type: "prism", id: "A" };

  // --- room3: plain connector, no object -----------------------------------
  makeRoom("room3", makeHub(MAIN_HUB_SIZE));
  connect("room2", "N", "room3", "S");

  // --- room4: the final room, receiver, north sealed until solved ---------
  makeRoom("room4", makeHub(MAIN_HUB_SIZE));
  connect("room3", "N", "room4", "S");
  rooms.room4.beamObject = { type: "receiver" };

  // --- room2E / midRight / crystalRight: prism R's chain -------------------
  // "1 over, 2 down" from room2 -- room2E is the "1 over" (still Prism R,
  // still a real 4-path junction); the crystal sits 2 rooms further, not 1,
  // with a genuine single-corridor room (midRight, no dead ends, not a
  // junction at all -- the same exception room1 already is) as the first
  // of those two, so a player can't mistake it for a real decision point.
  makeRoom("room2E", makeHub(MAIN_HUB_SIZE));
  connect("room2", "E", "room2E", "W");
  rooms.room2E.beamObject = { type: "prism", id: "R" };

  makeRoom("midRight", makeHub(MAIN_HUB_SIZE));
  connect("room2E", "S", "midRight", "N");

  makeRoom("crystalRight", makeHub(MAIN_HUB_SIZE));
  connect("midRight", "S", "crystalRight", "N");
  rooms.crystalRight.beamObject = { type: "crystal", id: "right" };

  // --- room2W / midLeft / crystalLeft: prism L's chain (mirror) ------------
  makeRoom("room2W", makeHub(MAIN_HUB_SIZE));
  connect("room2", "W", "room2W", "E");
  rooms.room2W.beamObject = { type: "prism", id: "L" };

  makeRoom("midLeft", makeHub(MAIN_HUB_SIZE));
  connect("room2W", "S", "midLeft", "N");

  makeRoom("crystalLeft", makeHub(MAIN_HUB_SIZE));
  connect("midLeft", "S", "crystalLeft", "N");
  rooms.crystalLeft.beamObject = { type: "crystal", id: "left" };

  // --- wrong turns: every real junction becomes a genuine 4-path room -----
  // room1 is deliberately excluded -- it stays a single-corridor entrance,
  // not a junction. room2 is deliberately excluded too -- all 4 of its own
  // sides are already real puzzle content. room4/escapeRoom are
  // destinations, not junctions. midRight/midLeft are deliberately excluded
  // too -- they're genuine single corridors, the "1st room down," not
  // junctions with wrong turns of their own.
  fillRemainingWithDeadEnds("room3");
  fillRemainingWithDeadEnds("room2E");
  fillRemainingWithDeadEnds("room2W");
  fillRemainingWithDeadEnds("crystalRight");
  fillRemainingWithDeadEnds("crystalLeft");

  // --- escapeRoom: exists from boot, only reachable once openVault() wires
  // it in (see game.js) -- same hub/orb every other escape room in this
  // project uses, just not connected to anything yet.
  const hubEscape = makeBigHub(640, 460);
  makeRoom("escapeRoom", hubEscape);
  rooms.escapeRoom.isEscapeRoom = true;
  rooms.escapeRoom.noFog = true;
  rooms.escapeRoom.escapeOrb = { x: hubEscape.x + hubEscape.w / 2, y: hubEscape.y + hubEscape.h / 2, r: 26 };

  return {
    start: rooms.room1.spawnPoint,
    playerR: 13,
    startRoomId: "room1",
    rooms,
    floorLitMain: FLOOR_LIT_MAIN,
    orbHaloColor: "rgba(120, 210, 255, 0.9)",
    torchColor: { r: 255, g: 140, b: 60 },
    hubEdgePoint, // exposed -- game.js's local beam rendering needs this per room
    corridorFarPoint, // exposed -- beam segments run the corridor's full length, not just to the hub wall
    connectRooms: connect, // exposed so openVault() can wire escapeRoom in exactly like every other connection here
  };
}

let MAZE = buildMaze();
