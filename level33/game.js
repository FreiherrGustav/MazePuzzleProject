"use strict";

// ============================================================================
// Constants
// ============================================================================

const CANVAS_W = 900, CANVAS_H = 650;
const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;
const FOG_RADIUS = 130;

const FLOOR_LIT = "#2c3049";
const TORCH_COLOR = { r: 255, g: 140, b: 60 };

const FALL_DURATION = 1.1;
const PULSE_DURATION = 0.7; // room 3's lever->statue travel time, same as the original single-room version

// Vertical affirm/deny axis (rooms 1-2). Idle is a visible-but-relaxed
// tilt (not dead vertical) so it never gets confused with a firm "deny"
// once queried; affirm is a full flip to point straight up.
const ARM_IDLE_TILT = -0.35;
const ARM_DENY = 0;
const ARM_AFFIRM = Math.PI;

const statueImg = new Image();
statueImg.src = "statue.png";
const swordImg = new Image();
swordImg.src = "sword.png";
const STATUE_DRAW_W = 64;
const STATUE_BASE_Y = 36;
const SWORD_CROP_TOP_Y = 178;
const SWORD_SCALE_BOOST = 1.5;

// ============================================================================
// Room 1 — self, verified. One statue, one fixed nature rolled once: is
// this room's single door (the only path there is) actually reported
// truthfully? Ground truth is always "yes, this is correct" (it's the
// only door), so `answer` reduces to `room1Truthful` directly.
// ============================================================================
const room1Truthful = Math.random() < 0.5;

// ============================================================================
// Room 2 — self vs other, contrast. Two statues, opposite natures (one
// true, one false, which is which rolled once), and a real correct door.
//
// Self+Door on statue X reports X's own opinion, filtered by X's own
// nature: natureX ? (door===correct) : !(door===correct). Since natureA
// and natureB are always opposite, Self+SAME-door on both statues always
// produces opposite answers regardless of what the correct door actually
// is — provably contradictory, not solvable from Self alone no matter
// how many times or which door it's tried on.
//
// Other+Door on statue X reports what Y (the OTHER statue) would say,
// filtered through X's OWN nature — the classic riddle's indirection.
// Working through both cases (X truthful/Y lying, X lying/Y truthful)
// always lands on !(door===correct): Other is a guaranteed, invertible
// liar regardless of which statue answers or which door is asked about.
// ============================================================================
const room2NatureA = Math.random() < 0.5;
const room2NatureB = !room2NatureA;
const room2CorrectDoor = Math.random() < 0.5 ? "A" : "B";

function room2Opinion(nature, door) {
  const truth = door === room2CorrectDoor;
  return nature ? truth : !truth;
}
function room2Query(statueKey, who, door) {
  const nature = statueKey === "A" ? room2NatureA : room2NatureB;
  if (who === "self") return room2Opinion(nature, door);
  const otherNature = statueKey === "A" ? room2NatureB : room2NatureA;
  const otherOpinion = room2Opinion(otherNature, door);
  return nature ? otherOpinion : !otherOpinion;
}

// ============================================================================
// Room 3 — final chamber. The original single-room version's own wiring,
// untouched: whichever statue answers (always the OTHER one from
// whichever altar the query was deposited at), its arm always ends up
// pointing at trapDoor, regardless of which statue is which — see the
// original file's own comment block (preserved in spirit) for the full
// classic-riddle proof. Rolled once, same as room 1/2's facts above.
// ============================================================================
const correctDoor = Math.random() < 0.5 ? "A" : "B";
const trapDoor = correctDoor === "A" ? "B" : "A";

function otherOf(door) { return door === "A" ? "B" : "A"; }

const ESCAPE_ORB = { x: MAZE.doorX[correctDoor], y: MAZE.orbY };

function buildPulsePath(from, to) {
  const room = MAZE.rooms.room3;
  const leverFrom = room.altars[from];
  const leverTo = room.altars[to];
  const statueTo = room.statues[to];
  return [
    { x: leverFrom.x, y: leverFrom.y },
    { x: leverFrom.x, y: MAZE.pipeDepthY },
    { x: leverTo.x, y: MAZE.pipeDepthY },
    { x: statueTo.x, y: statueTo.y },
  ];
}

function pathLength(path) {
  let len = 0;
  for (let i = 1; i < path.length; i++) len += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
  return len;
}

function pointAlongPath(path, t) {
  const total = pathLength(path);
  let target = total * Math.max(0, Math.min(1, t));
  for (let i = 1; i < path.length; i++) {
    const segLen = Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
    if (target <= segLen || i === path.length - 1) {
      const segT = segLen > 0 ? Math.min(1, target / segLen) : 0;
      return { x: path[i - 1].x + (path[i].x - path[i - 1].x) * segT, y: path[i - 1].y + (path[i].y - path[i - 1].y) * segT };
    }
    target -= segLen;
  }
  return path[path.length - 1];
}

// ============================================================================
// State
// ============================================================================

const state = {
  // playing -> falling -> playing (room 3 only: wrong door or wrong commit, respawn IN room 3)
  // playing -> won (room 3's correct door)
  phase: "playing",
  roomId: "room1",
  player: { x: MAZE.start.x, y: MAZE.start.y },

  // What the player is currently carrying -- cleared on every room
  // transition and on resetToStart(), since a token only ever makes
  // sense within the room it was picked up in.
  carriedWho: null,   // null | "self" | "other"
  carriedDoor: null,  // null | "SOLO" | "A" | "B"
  touchingAltar: {},
  touchingCommit: {},

  fallTimer: 0,

  room1: {
    queried: false,
    answer: null,   // null | true (affirm) | false (deny)
    bounced: false, // the one-time harmless "no" bounce, already used this life?
  },

  // answerA/answerB persist across a retry (there's no failure state in
  // room 2 that would need them to reset) -- same "learned knowledge
  // sticks" convention as levels 12/13/15's button roles.
  room2: {
    sealedA: false, sealedB: false,
    answerA: null, answerB: null, // null | true | false
  },

  room3: {
    sealedA: false, sealedB: false,
    armA: null, armB: null, // null | "A" | "B" -- which door that statue's arm names, once queried
    pulses: [],
    committed: null,   // null | "A" | "B" -- transient, resets on a fall retry
    sealedDoor: null,  // null | "A" | "B" -- transient, resets on a fall retry
  },
};

function transitionTo(roomId) {
  state.roomId = roomId;
  state.player.x = MAZE.start.x;
  state.player.y = MAZE.start.y;
  state.carriedWho = null;
  state.carriedDoor = null;
  state.touchingAltar = {};
  state.touchingCommit = {};
}

function resetToStart() {
  Music.noteDeath();
  state.player.x = MAZE.start.x;
  state.player.y = MAZE.start.y;
  state.phase = "playing";
  state.fallTimer = 0;
  state.carriedWho = null;
  state.carriedDoor = null;
  state.touchingAltar = {};
  state.touchingCommit = {};
  // Room 3's commit/seal is the only transient failure state in the
  // level -- a fresh attempt should find both doors open again. Every
  // statue's own sealed/armed state (here and in rooms 1-2) is
  // session-persistent and deliberately NOT touched.
  state.room3.committed = null;
  state.room3.sealedDoor = null;
}

// ============================================================================
// Input — via shared Engine.
// ============================================================================

const input = Engine.initInput();

function unlockAudio() { SFX.start(); Music.start(); Engine.initIdleVoice("../Sounds/"); }
window.addEventListener("pointerdown", unlockAudio, { once: true });
window.addEventListener("keydown", unlockAudio, { once: true });

Engine.wireWinButtons();

// ============================================================================
// Floors — current room's rects, minus room 3's sealed door once committed.
// ============================================================================

function currentFloorList() {
  const room = MAZE.rooms[state.roomId];
  const sealedFloorKey = state.roomId === "room3" && state.room3.sealedDoor
    ? (state.room3.sealedDoor === "A" ? "doorA" : "doorB")
    : null;
  const list = [];
  for (const key in room.floors) {
    if (key === sealedFloorKey) continue;
    list.push(room.floors[key]);
  }
  return list;
}

// ============================================================================
// Outcomes
// ============================================================================

function triggerFall() {
  state.phase = "falling";
  state.fallTimer = 0;
  SFX.fallWhistle();
  Engine.playFallScream();
}

function triggerWin() {
  state.phase = "won";
  SFX.winChime();
  Music.fadeOutAndStop();
  document.getElementById("winPanel").classList.remove("hidden");
}

// ============================================================================
// Statues -- solid obstacles in every room.
// ============================================================================

function resolveStatueObstacles(x, y, room) {
  for (const key in room.statues) {
    const s = room.statues[key];
    const dx = x - s.x, dy = y - s.y;
    const dist = Math.hypot(dx, dy);
    const minDist = MAZE.statueCollideR + PLAYER_R;
    if (dist < minDist) {
      if (dist < 0.01) { x = s.x; y = s.y - minDist; }
      else { const push = minDist / dist; x = s.x + dx * push; y = s.y + dy * push; }
    }
  }
  return { x, y };
}

// ============================================================================
// Token pickups -- idempotent, no edge-triggering needed (just "you're now
// carrying this").
// ============================================================================

function checkTokenPickups() {
  const room = MAZE.rooms[state.roomId];
  for (const key in room.whoTokens) {
    const t = room.whoTokens[key];
    if (Math.hypot(state.player.x - t.x, state.player.y - t.y) < t.r && state.carriedWho !== key) {
      state.carriedWho = key;
      SFX.pickupChime();
    }
  }
  for (const key in room.doorTokens) {
    const t = room.doorTokens[key];
    if (Math.hypot(state.player.x - t.x, state.player.y - t.y) < t.r && state.carriedDoor !== key) {
      state.carriedDoor = key;
      SFX.pickupChime();
    }
  }
}

// ============================================================================
// Altars -- deposit both tokens to fire one query. Edge-triggered per
// altar per room so standing in the zone doesn't refire every frame.
// ============================================================================

function fireAltar(statueKey) {
  if (state.roomId === "room1") {
    if (state.room1.queried) { SFX.leverJammed(); return; }
    state.room1.queried = true;
    state.room1.answer = room1Truthful;
    SFX.armSwing(state.room1.answer);
  } else if (state.roomId === "room2") {
    const sealedKey = statueKey === "A" ? "sealedA" : "sealedB";
    const answerKey = statueKey === "A" ? "answerA" : "answerB";
    if (state.room2[sealedKey]) { SFX.leverJammed(); return; }
    state.room2[sealedKey] = true;
    const answer = room2Query(statueKey, state.carriedWho, state.carriedDoor);
    state.room2[answerKey] = answer;
    SFX.armSwing(answer);
  } else if (state.roomId === "room3") {
    if (state.carriedWho !== "other") { SFX.leverJammed(); return; } // must ask what the OTHER would say
    const sealedKey = statueKey === "A" ? "sealedA" : "sealedB";
    if (state.room3[sealedKey]) { SFX.leverJammed(); return; }
    state.room3[sealedKey] = true;
    SFX.leverPull();
    const other = otherOf(statueKey);
    state.room3.pulses.push({ to: other, path: buildPulsePath(statueKey, other), progress: 0 });
  }
}

function checkAltars() {
  const room = MAZE.rooms[state.roomId];
  for (const key in room.altars) {
    const a = room.altars[key];
    const touching = Math.hypot(state.player.x - a.x, state.player.y - a.y) < a.r;
    if (touching && !state.touchingAltar[key] && state.carriedWho && state.carriedDoor) {
      fireAltar(key);
    }
    state.touchingAltar[key] = touching;
  }
}

// ============================================================================
// Room 3 -- pulse travel + commit levers.
// ============================================================================

function updateRoom3Pulses(dt) {
  for (let i = state.room3.pulses.length - 1; i >= 0; i--) {
    const p = state.room3.pulses[i];
    p.progress += dt / PULSE_DURATION;
    if (p.progress >= 1) {
      if (p.to === "A") state.room3.armA = trapDoor; else state.room3.armB = trapDoor;
      SFX.armSwing();
      state.room3.pulses.splice(i, 1);
    }
  }
}

function commitTo(door) {
  if (state.room3.committed) { SFX.leverJammed(); return; }
  state.room3.committed = door;
  state.room3.sealedDoor = otherOf(door);
  SFX.commitClunk();
  SFX.sealClang();
  if (door !== correctDoor) { triggerFall(); return; }
}

function checkCommitLevers() {
  const room = MAZE.rooms.room3;
  for (const key in room.commitLevers) {
    const c = room.commitLevers[key];
    const touching = Math.hypot(state.player.x - c.x, state.player.y - c.y) < c.r;
    if (touching && !state.touchingCommit[key]) commitTo(key);
    state.touchingCommit[key] = touching;
  }
}

// ============================================================================
// Room exits.
// ============================================================================

function checkRoomExit() {
  const p = state.player;

  if (state.roomId === "room1") {
    const doorX = MAZE.doorX.SOLO;
    if (Math.abs(p.x - doorX) < 35 && p.y <= MAZE.orbY) {
      if (state.room1.queried && state.room1.answer === false && !state.room1.bounced) {
        state.room1.bounced = true;
        SFX.bounceThud();
        p.y = MAZE.orbY + 40; // gentle knockback south, not a reset -- harmless, reversible
        return;
      }
      transitionTo("room2");
    }
    return;
  }

  if (state.roomId === "room2") {
    for (const key of ["A", "B"]) {
      const doorX = MAZE.doorX[key];
      if (Math.abs(p.x - doorX) < 35 && p.y <= MAZE.orbY) {
        if (key === room2CorrectDoor) { transitionTo("room3"); return; }
        SFX.bounceThud();
        p.x = MAZE.start.x; p.y = MAZE.start.y; // recoverable -- back to room 2's own spawn, no fail state
        return;
      }
    }
    return;
  }

  if (state.roomId === "room3") {
    // Fallback: wandering straight into trapDoor's branch without ever
    // committing still gives way, same trigger the original single-room
    // version used.
    const trapX = MAZE.doorX[trapDoor];
    if (state.room3.sealedDoor !== trapDoor && Math.abs(p.x - trapX) < 35 && p.y <= MAZE.trapTriggerY) {
      triggerFall();
      return;
    }
    const correctX = MAZE.doorX[correctDoor];
    if (Math.abs(p.x - correctX) < 35 && p.y <= MAZE.orbY) {
      triggerWin();
    }
  }
}

// ============================================================================
// Update
// ============================================================================

function update(dt) {
  if (state.phase === "won") return;

  if (state.phase === "falling") {
    state.fallTimer += dt;
    if (state.fallTimer >= FALL_DURATION) resetToStart();
    return;
  }

  const room = MAZE.rooms[state.roomId];
  const useVec = input.getMoveVec();
  const desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  const desiredY = state.player.y + useVec.y * MAX_SPEED * dt;
  const resolved = Engine.resolveFloor(desiredX, desiredY, currentFloorList(), PLAYER_R);
  const unstuck = resolveStatueObstacles(resolved.x, resolved.y, room);
  state.player.x = unstuck.x; state.player.y = unstuck.y;

  checkTokenPickups();
  checkAltars();
  if (state.roomId === "room3") {
    updateRoom3Pulses(dt);
    checkCommitLevers();
  }
  if (state.phase !== "playing") return; // a commit this frame may have already triggered a fall

  checkRoomExit();
}

// ============================================================================
// Render
// ============================================================================

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

function drawFloors() {
  const room = MAZE.rooms[state.roomId];
  Engine.drawFloors(ctx, room.floors, { hiddenKeys: [], litColor: FLOOR_LIT });
}

function drawTorches() {
  Engine.drawTorches(ctx, MAZE.torches, { color: TORCH_COLOR });
}

function drawPipe() {
  if (state.roomId !== "room3") return;
  const room = MAZE.rooms.room3;
  ctx.save();
  ctx.strokeStyle = "rgba(120,110,90,0.35)";
  ctx.lineWidth = 6;
  ctx.setLineDash([4, 6]);
  ctx.beginPath();
  ctx.moveTo(room.altars.A.x, room.altars.A.y);
  ctx.lineTo(room.altars.A.x, MAZE.pipeDepthY);
  ctx.lineTo(room.altars.B.x, MAZE.pipeDepthY);
  ctx.lineTo(room.altars.B.x, room.altars.B.y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

function drawPulses() {
  if (state.roomId !== "room3") return;
  for (const p of state.room3.pulses) {
    const pos = pointAlongPath(p.path, p.progress);
    ctx.save();
    ctx.fillStyle = "rgba(255,220,140,0.95)";
    ctx.shadowColor = "rgba(255,200,100,0.9)";
    ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.arc(pos.x, pos.y, 6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
}

function drawAltars() {
  const room = MAZE.rooms[state.roomId];
  ctx.save();
  ctx.strokeStyle = "rgba(200,180,120,0.55)";
  ctx.lineWidth = 3;
  for (const key in room.altars) {
    const a = room.altars[key];
    ctx.beginPath(); ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
}

function drawTokens() {
  const room = MAZE.rooms[state.roomId];
  ctx.save();
  for (const key in room.whoTokens) {
    const t = room.whoTokens[key];
    if (state.carriedWho === key) continue; // picked up -- not on the floor anymore
    ctx.fillStyle = key === "self" ? "#e8e6da" : "#e0b24a";
    ctx.strokeStyle = "rgba(0,0,0,0.4)";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(t.x, t.y, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  for (const key in room.doorTokens) {
    const t = room.doorTokens[key];
    if (state.carriedDoor === key) continue;
    ctx.fillStyle = "#5a7fa0";
    ctx.strokeStyle = "rgba(0,0,0,0.4)";
    ctx.lineWidth = 2;
    ctx.fillRect(t.x - 8, t.y - 8, 16, 16);
    ctx.strokeRect(t.x - 8, t.y - 8, 16, 16);
  }
  ctx.restore();
}

function drawCommitLevers() {
  if (state.roomId !== "room3") return;
  const room = MAZE.rooms.room3;
  for (const key in room.commitLevers) {
    const c = room.commitLevers[key];
    const pulled = state.room3.committed === key;
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.fillStyle = "#3a3d4d";
    ctx.strokeStyle = "#20222c";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = pulled ? "#7a5a44" : "#c9b98a";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(0, 0);
    if (pulled) ctx.lineTo(10, 8); else ctx.lineTo(0, -16);
    ctx.stroke();
    ctx.restore();
  }
}

// Carried-token indicator -- small icons hovering just above the player,
// same footprint as the shared idle-voice speech-bubble icon.
function drawCarriedIndicator() {
  if (!state.carriedWho && !state.carriedDoor) return;
  const p = state.player;
  let ix = p.x - 10;
  ctx.save();
  if (state.carriedWho) {
    ctx.fillStyle = state.carriedWho === "self" ? "#e8e6da" : "#e0b24a";
    ctx.strokeStyle = "rgba(0,0,0,0.5)";
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(ix, p.y - 28, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ix += 16;
  }
  if (state.carriedDoor) {
    ctx.fillStyle = "#5a7fa0";
    ctx.strokeStyle = "rgba(0,0,0,0.5)";
    ctx.lineWidth = 1.5;
    ctx.fillRect(ix - 5, p.y - 34, 10, 10);
    ctx.strokeRect(ix - 5, p.y - 34, 10, 10);
  }
  ctx.restore();
}

function drawStatue(statue, mode, value) {
  ctx.save();
  ctx.translate(statue.x, statue.y);

  let drawH = 0;
  if (statueImg.complete && statueImg.naturalWidth) {
    drawH = STATUE_DRAW_W * (statueImg.naturalHeight / statueImg.naturalWidth);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(statueImg, -STATUE_DRAW_W / 2, STATUE_BASE_Y - drawH, STATUE_DRAW_W, drawH);
  } else {
    ctx.fillStyle = "#5a5f70";
    ctx.fillRect(-16, -8, 32, 38);
  }

  // Two angle modes share the same sprite/pivot: "vertical" (rooms 1-2,
  // self-report — idle tilt / straight down for deny / straight up for
  // affirm) and "horizontal" (room 3, unchanged from the original
  // single-room version — door A always left, door B always right, keyed
  // off the door's own identity rather than relative position so there's
  // no degenerate case to default an arbitrary side for).
  let angle;
  if (mode === "vertical") {
    angle = value === null ? ARM_IDLE_TILT : value ? ARM_AFFIRM : ARM_DENY;
  } else {
    angle = 0;
    if (value === "A") angle = Math.PI / 2;
    else if (value === "B") angle = -Math.PI / 2;
  }

  if (statueImg.complete && statueImg.naturalWidth && swordImg.complete && swordImg.naturalWidth) {
    const scale = (STATUE_DRAW_W / statueImg.naturalWidth) * SWORD_SCALE_BOOST;
    const swordW = swordImg.naturalWidth * scale;
    const swordH = swordImg.naturalHeight * scale;
    const pivotY = STATUE_BASE_Y - drawH + SWORD_CROP_TOP_Y * (STATUE_DRAW_W / statueImg.naturalWidth);
    ctx.save();
    ctx.translate(0, pivotY);
    ctx.rotate(angle);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(swordImg, -swordW / 2, 0, swordW, swordH);
    ctx.restore();
  }
  ctx.restore();
}

function drawStatues() {
  const room = MAZE.rooms[state.roomId];
  if (state.roomId === "room1") {
    drawStatue(room.statues.SOLO, "vertical", state.room1.queried ? state.room1.answer : null);
  } else if (state.roomId === "room2") {
    drawStatue(room.statues.A, "vertical", state.room2.answerA);
    drawStatue(room.statues.B, "vertical", state.room2.answerB);
  } else if (state.roomId === "room3") {
    drawStatue(room.statues.A, "horizontal", state.room3.armA);
    drawStatue(room.statues.B, "horizontal", state.room3.armB);
  }
}

function drawEscapeOrb() {
  if (state.roomId !== "room3") return;
  Engine.drawOrb(ctx, ESCAPE_ORB, MAZE.objectiveR, { color: MAZE.orbHaloColor, glow: true });
}

function drawPlayer() {
  if (state.phase === "falling") return;
  ctx.save();
  ctx.translate(state.player.x, state.player.y);
  Engine.drawPlayerFigure(ctx, state.player, PLAYER_R, { color: "#eee", ringColor: "rgba(220,220,230,0.9)" });
  ctx.restore();
}

// Comic "floor gives way" sequence -- same shape as every other trap-door
// level, self-contained (not built on engine-core's shared pose clock).
function drawFallingSequence() {
  if (state.phase !== "falling") return;
  const progress = Math.min(1, state.fallTimer / FALL_DURATION);
  const p = state.player;
  const holeR = PLAYER_R * (1.5 + progress * 3);
  ctx.save();
  ctx.globalAlpha = Math.min(1, progress * 2.5);
  ctx.fillStyle = "#000";
  ctx.beginPath(); ctx.arc(p.x, p.y, holeR, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  const shrink = Math.max(0.02, 1 - progress);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(progress * 10);
  ctx.scale(shrink, shrink);
  ctx.globalAlpha = Math.max(0, 1 - progress * 1.2);
  Engine.drawPlayerFigure(ctx, { x: 0, y: 0 }, PLAYER_R, { color: "#eee", ringColor: "rgba(220,220,230,0.9)" });
  ctx.restore();
}

function render() {
  Engine.renderWithFog(ctx, CANVAS_W, CANVAS_H, state.player, FOG_RADIUS, () => {
    drawFloors();
    drawTorches();
    drawPipe();
    drawAltars();
    drawCommitLevers();
    drawTokens();
    drawStatues();
    drawPulses();
    drawEscapeOrb();
    drawPlayer();
    drawCarriedIndicator();
    drawFallingSequence();
  });
}

Engine.startLoop(update, render);
