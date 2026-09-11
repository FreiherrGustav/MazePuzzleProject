"use strict";

// ============================================================================
// Constants
// ============================================================================

const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;
const FOG_RADIUS = 130;

// Pre-rendered stone tile art -- the same lit/dull recolored images level
// 15's Atmosphere Factory uses (copied into this level's own stones/
// folder, matching every other level's convention of keeping its own
// assets local rather than reaching across into another level's folder).
const STONE_IMAGES = {};
MAZE.colorPalette.forEach((c) => {
  const lit = new Image();
  lit.src = "stones/stone_" + c.name + "_lit.png";
  const dull = new Image();
  dull.src = "stones/stone_" + c.name + "_dull.png";
  STONE_IMAGES[c.name] = { lit, dull };
});

const EATEN_DURATION = 1.6;
const FALL_DURATION = 1.1;
const DEATH_DURATION = 0.6;
const SQUISH_DURATION = 0.6;
const ELECTRIFY_DURATION = 0.45;
const COLLAPSE_DURATION = 4.0;
const FLOOR_TRAP_TRIGGER_DIST = 26;
const TIGER_WAKE_DELAY = 2.0; // factory's own tiger-role hidden room dwell

const DWELL_SEC = 2.0; // Paths A/B's dead-end reveal timers
const MINOTAUR_NOTICE_DELAY = 3.0;

// ============================================================================
// Room graph plumbing — same state.roomId technique as levels 18-23.
// ============================================================================

function currentRoom() { return MAZE.rooms[state.roomId]; }
function currentFloors() { return currentRoom().floors; }
function floorList() { return Object.values(currentFloors()); }

function crossedTrigger(player, side, triggerValue) {
  if (side === "N") return player.y <= triggerValue;
  if (side === "S") return player.y >= triggerValue;
  if (side === "E") return player.x >= triggerValue;
  return player.x <= triggerValue; // W
}

// Gated exits (the factory's electrified door) never fire until the
// three-condition combination has unlocked them.
function checkExits() {
  const room = currentRoom();
  for (const exit of room.exits) {
    if (exit.gated && !state.doorUnlocked) continue;
    if (crossedTrigger(state.player, exit.side, exit.trigger)) {
      state.roomId = exit.toRoom;
      state.player.x = exit.toSpawn.x;
      state.player.y = exit.toSpawn.y;
      return exit;
    }
  }
  return null;
}

// ============================================================================
// State
// ============================================================================

const state = {
  phase: "playing", // playing -> stunned/dying/squishing/eaten/falling -> playing (respawn) | won
  player: { x: MAZE.start.x, y: MAZE.start.y },
  roomId: MAZE.startRoomId,

  // Path A / Path B dead-end reveals -- permanent once true, dwell resumes
  // (doesn't reset) if the player leaves before reaching DWELL_SEC.
  colorDwell: 0, colorRevealed: false,
  numeralDwell: 0, numeralRevealed: false,

  // The Atmosphere Factory door's three conditions.
  stoneActivated: false,
  hiddenRoomActivated: false,
  minotaurTriggered: false,
  doorUnlocked: false,
  doorWasUnlocked: false,

  // Factory hidden-room buttons + tile grid.
  touchingButtons: [],
  touchingTiles: [],
  activatedTileIndex: -1,
  collapsing: false,
  collapseTimer: 0,

  factoryTigerWakeTimer: 0,
  factoryTigerSpawned: false,

  minotaurC: null,   // Path C's room
  minotaurEsc: null, // Escape room
  escapeCuePlayed: false,

  stunTimer: 0, deathTimer: 0, squishTimer: 0, fallTimer: 0, eatenTimer: 0,
  chasingTiger: null,
};

// One dormant Tiger per wrong/plain-dead-end room whose trapType rolled
// "tiger" (Paths A/B/C's own wrong turns), plus one for the factory's
// tiger-role hidden branch -- built once (the maze itself is now fixed for
// the whole page life, not rerolled per death -- see resetAfterDeath), and
// just reset back to dormant each death the same way level 12's own
// tigers dict does for its fixed single-room maze.
let tigers = {};
let factoryTiger = null;
function spawnHazards() {
  tigers = {};
  for (const [id, room] of Object.entries(MAZE.rooms)) {
    if (room.trapType === "tiger") tigers[id] = Tiger.spawn({ x: 450, y: 325 });
  }
  const factory = MAZE.rooms.factoryRoom;
  const idx = factory.buttonRoles.indexOf("tiger");
  factoryTiger = Tiger.spawn(factory.hiddenRooms[idx].roomMouth);
}
spawnHazards();

const __factory = MAZE.rooms.factoryRoom;
state.touchingButtons = new Array(__factory.hiddenRooms.length).fill(false);
state.touchingTiles = new Array(__factory.tiles.length).fill(false);

// Dying returns the player to the starting room, but the maze itself --
// topology, wrong-turn trap placement, which color/numeral/room are
// correct, the factory's button-role assignment -- was only ever random
// on first entering the level and stays fixed from then on, same as this
// project's "session-persistent state doesn't reset on death" convention
// (see DESIGN.md). Only transient per-life state resets here: position,
// phase, timers, the collapse race, and each hazard's own chase/dormant
// state. Everything the player has already discovered or unlocked
// (dwell reveals, the stone/hidden-room/Minotaur door conditions, which
// tile is lit) persists across a death exactly like it would if they'd
// simply walked back to try again.
function resetAfterDeath() {
  state.player.x = MAZE.start.x; state.player.y = MAZE.start.y;
  state.roomId = MAZE.startRoomId;
  state.phase = "playing";

  state.collapsing = false;
  state.collapseTimer = 0;
  state.factoryTigerWakeTimer = 0;
  state.factoryTigerSpawned = false;
  state.minotaurC = null;
  state.minotaurEsc = null;
  state.escapeCuePlayed = false;

  state.stunTimer = 0; state.deathTimer = 0; state.squishTimer = 0;
  state.fallTimer = 0; state.eatenTimer = 0;
  state.chasingTiger = null;

  state.touchingButtons.fill(false);
  state.touchingTiles.fill(false);
  Object.values(tigers).forEach(Tiger.reset);
  Tiger.reset(factoryTiger);
  Music.setIntense(false);
}

// ============================================================================
// Input — via shared Engine.
// ============================================================================

const input = Engine.initInput();

function unlockAudio() {
  SFX.start();
  Music.start();
  Tiger.preload();
  Minotaur.preload();
  Engine.initIdleVoice("../Sounds/");
}
window.addEventListener("pointerdown", unlockAudio, { once: true });
window.addEventListener("keydown", unlockAudio, { once: true });

Engine.wireWinButtons();

// ============================================================================
// Outcomes
// ============================================================================

function triggerWin() {
  state.phase = "won";
  SFX.winChime();
  Minotaur.playGoodbye();
  Music.fadeOutAndStop();
  document.getElementById("winPanel").classList.remove("hidden");
}
function triggerFall() { state.phase = "falling"; state.fallTimer = 0; SFX.fallWhistle(); Engine.playFallScream(); }
function triggerDeath() { state.phase = "dying"; state.deathTimer = 0; SFX.deathZap(); Engine.playFallScream(); Music.setIntense(true); }
function triggerSquish() { state.phase = "squishing"; state.squishTimer = 0; SFX.squishThud(); Music.setIntense(true); }

// ============================================================================
// Path A / Path B dead-end dwell reveals
// ============================================================================

function checkDwellReveals(dt) {
  const room = currentRoom();
  if (room.isColorRoom && !state.colorRevealed) {
    state.colorDwell += dt;
    if (state.colorDwell >= DWELL_SEC) { state.colorRevealed = true; SFX.reveal(); }
  }
  if (room.isNumeralRoom && !state.numeralRevealed) {
    state.numeralDwell += dt;
    if (state.numeralDwell >= DWELL_SEC) { state.numeralRevealed = true; SFX.reveal(); }
  }
}

// ============================================================================
// Path C / Escape Room — Minotaur
// ============================================================================

function updateMinotaur(dt) {
  const room = currentRoom();
  if (room.isMinotaurRoom) {
    if (!state.minotaurC) state.minotaurC = Minotaur.spawn(room.minotaurWaypoints);
    Minotaur.update(state.minotaurC, dt, floorList(), { playerPresent: true, noticeDelay: MINOTAUR_NOTICE_DELAY });
    if (state.minotaurC.noticed) state.minotaurTriggered = true;
  }
  if (room.isEscapeRoom) {
    if (!state.minotaurEsc) state.minotaurEsc = Minotaur.spawn(room.minotaurWaypoints);
    Minotaur.update(state.minotaurEsc, dt, floorList(), { playerPresent: false });
    if (!state.escapeCuePlayed && state.player.y < room.deepTriggerY) {
      state.escapeCuePlayed = true;
      Minotaur.playEscapeCue();
    }
  }
}

// ============================================================================
// The Atmosphere Factory — hidden-room buttons (collapse-timer race, same
// as level 12) plus the single-tile stone activation.
// ============================================================================

function checkFactoryButtons() {
  const room = currentRoom();
  if (!room.isFactory || state.phase !== "playing" || state.collapsing) return;
  for (let i = 0; i < room.hiddenRooms.length; i++) {
    const b = room.hiddenRooms[i].button;
    const d = Math.hypot(state.player.x - b.x, state.player.y - b.y);
    const touching = d < b.r;
    if (touching && !state.touchingButtons[i]) {
      const role = room.buttonRoles[i];
      if (role === "correct") {
        // The one hidden room that matches Path B's revealed numeral --
        // activates cleanly, never starts the collapse timer.
        state.hiddenRoomActivated = true;
        SFX.safeConfirm();
      } else if (role === "falseCollapse") {
        SFX.buttonClick();
        state.collapsing = true; state.collapseTimer = 0;
        SFX.collapseAlarm();
        setTimeout(Engine.playUhOh, 1000);
      } else if (role === "tiger") {
        SFX.buttonClick(); // the ambush itself is dwell-driven, not button-driven -- see checkFactoryTigerRoom
      } else {
        SFX.buttonClick();
        triggerDeath();
      }
    }
    state.touchingButtons[i] = touching;
  }
}

function checkFactoryTigerRoom(dt, floors, playerMoved) {
  const room = currentRoom();
  if (!room.isFactory) return false;
  if (state.chasingTiger && !state.chasingTiger.caught) {
    const result = Tiger.update(state.chasingTiger, dt, state.player, floors, PLAYER_R, MAX_SPEED, playerMoved);
    if (result.caught) { state.phase = "eaten"; state.eatenTimer = 0; return true; }
    return false;
  }
  if (state.factoryTigerSpawned) return false;
  const idx = room.buttonRoles.indexOf("tiger");
  if (idx < 0) return false;
  const inside = Engine.isInsideRect(state.player.x, state.player.y, room.hiddenRooms[idx].floor, 0);
  if (inside) {
    state.factoryTigerWakeTimer += dt;
    if (state.factoryTigerWakeTimer >= TIGER_WAKE_DELAY) {
      state.factoryTigerSpawned = true;
      state.chasingTiger = factoryTiger;
    }
  } else {
    state.factoryTigerWakeTimer = 0;
  }
  return false;
}

function checkFactoryTiles() {
  const room = currentRoom();
  if (!room.isFactory || state.stoneActivated) return;
  for (let i = 0; i < room.tiles.length; i++) {
    const t = room.tiles[i];
    const d = Math.hypot(state.player.x - t.x, state.player.y - t.y);
    const touching = d < t.r;
    if (touching && !state.touchingTiles[i]) {
      if (t.colorIndex === room.colorHintIndex) {
        state.stoneActivated = true;
        state.activatedTileIndex = i;
        Engine.playStoneStep();
      }
    }
    state.touchingTiles[i] = touching;
  }
}

// ============================================================================
// Update
// ============================================================================

function update(dt) {
  if (state.phase === "won") return;

  if (state.phase === "dying") { state.deathTimer += dt; if (state.deathTimer >= DEATH_DURATION) resetAfterDeath(); return; }
  if (state.phase === "squishing") { state.squishTimer += dt; if (state.squishTimer >= SQUISH_DURATION) resetAfterDeath(); return; }
  if (state.phase === "eaten") { state.eatenTimer += dt; if (state.eatenTimer >= EATEN_DURATION) resetAfterDeath(); return; }
  if (state.phase === "falling") { state.fallTimer += dt; if (state.fallTimer >= FALL_DURATION) resetAfterDeath(); return; }

  if (state.collapsing) {
    state.collapseTimer += dt;
    if (state.collapseTimer >= COLLAPSE_DURATION) { triggerSquish(); return; }
  }

  if (state.phase === "stunned") {
    state.stunTimer += dt;
    if (state.stunTimer >= ELECTRIFY_DURATION) state.phase = "playing";
    return;
  }

  state.doorUnlocked = state.stoneActivated && state.hiddenRoomActivated && state.minotaurTriggered;
  if (state.doorUnlocked && !state.doorWasUnlocked) { state.doorWasUnlocked = true; SFX.doorUnlock(); }

  const floors = floorList();
  const useVec = input.getMoveVec();
  const playerMoved = useVec.x !== 0 || useVec.y !== 0;
  const desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  const desiredY = state.player.y + useVec.y * MAX_SPEED * dt;
  const resolved = Engine.resolveFloor(desiredX, desiredY, floors, PLAYER_R);
  state.player.x = resolved.x; state.player.y = resolved.y;

  const room = currentRoom();

  // The electrified door -- never actually blocks (continuous floor
  // union), stuns on contact until all three conditions are met.
  if (room.isFactory && !state.doorUnlocked &&
      Engine.isInsideRect(state.player.x, state.player.y, room.wallContactZone, 0)) {
    const zone = room.wallContactZone;
    const zoneCenterY = zone.y + zone.h / 2;
    const knockedY = state.player.y < zoneCenterY ? zone.y - 15 : zone.y + zone.h + 15;
    const resolvedKnock = Engine.resolveFloor(state.player.x, knockedY, floors, PLAYER_R);
    state.player.x = resolvedKnock.x; state.player.y = resolvedKnock.y;
    state.phase = "stunned"; state.stunTimer = 0;
    Engine.playElectrifyClip();
    return;
  }

  // Wrong-turn floor-collapse trap (Paths A/B/C).
  if (room.trapType === "floor") {
    const d = Math.hypot(state.player.x - 450, state.player.y - 325);
    if (d < FLOOR_TRAP_TRIGGER_DIST) { triggerFall(); return; }
  }

  checkDwellReveals(dt);
  checkFactoryButtons();
  checkFactoryTiles();
  updateMinotaur(dt);

  // The Minotaur's body is solid -- push the player back out on overlap
  // (same technique level 30's own resolveStatueObstacles uses), in
  // whichever of its two rooms is currently active.
  const minotaurHere = room.isMinotaurRoom ? state.minotaurC : (room.isEscapeRoom ? state.minotaurEsc : null);
  if (minotaurHere) {
    const pushed = Minotaur.resolveSolid(minotaurHere, state.player.x, state.player.y, PLAYER_R);
    state.player.x = pushed.x; state.player.y = pushed.y;
  }

  if (checkFactoryTigerRoom(dt, floors, playerMoved)) return;

  const exit = checkExits();
  if (exit) return;

  if (room.isEscapeRoom) {
    const orb = room.escapeOrb;
    const d = Math.hypot(state.player.x - orb.x, state.player.y - orb.y);
    if (d < orb.r) { triggerWin(); return; }
  }

  // Wrong-turn tiger trap (Paths A/B/C/D) -- wakes the instant the player
  // is in a room whose trapType rolled "tiger."
  if (!state.chasingTiger) {
    const dormant = tigers[state.roomId];
    if (dormant && !dormant.caught) state.chasingTiger = dormant;
  }
  if (state.chasingTiger && !state.chasingTiger.caught) {
    const result = Tiger.update(state.chasingTiger, dt, state.player, floors, PLAYER_R, MAX_SPEED, playerMoved);
    if (result.caught) { state.phase = "eaten"; state.eatenTimer = 0; }
  }
}

// ============================================================================
// Render
// ============================================================================

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

function drawFloors() {
  const room = currentRoom();
  const litColor = room.isWrong ? MAZE.floorLitWrong : MAZE.floorLitMain;
  Engine.drawFloors(ctx, currentFloors(), { hiddenKeys: room.hiddenKeys || [], litColor });
}

function drawTorches() {
  Engine.drawTorches(ctx, currentRoom().torches || [], { color: MAZE.torchColor });
}

// Path A's dead end -- once revealed, the chosen color's drifting mist
// (same technique as level 15's drawMist, one fixed puff-set here instead
// of per-hidden-room, since there's only ever one color to show).
function drawColorReveal() {
  const room = currentRoom();
  if (!room.isColorRoom || !state.colorRevealed) return;
  const factory = MAZE.rooms.factoryRoom;
  const color = MAZE.colorPalette[factory.colorHintIndex].hex;
  const hub = room.hub;
  const cx = hub.x + hub.w / 2, cy = hub.y + hub.h / 2;
  const t = performance.now() / 1000;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let p = 0; p < 5; p++) {
    const seed = p * 5.3;
    const px = cx + Math.sin(t * 0.6 + seed) * hub.w * 0.22;
    const py = cy + Math.cos(t * 0.5 + seed * 1.3) * hub.h * 0.22;
    const radius = Math.max(hub.w, hub.h) * 0.4 * (0.85 + 0.15 * Math.sin(t * 0.8 + seed * 2.1));
    const grad = ctx.createRadialGradient(px, py, 0, px, py, radius);
    grad.addColorStop(0, color + "88");
    grad.addColorStop(0.6, color + "38");
    grad.addColorStop(1, color + "00");
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(px, py, radius, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

// Path B's dead end -- once revealed, a large Roman numeral.
function drawNumeralReveal() {
  const room = currentRoom();
  if (!room.isNumeralRoom || !state.numeralRevealed) return;
  const factory = MAZE.rooms.factoryRoom;
  const numeral = factory.hiddenRooms[factory.numeralHintIndex].numeral;
  const hub = room.hub;
  ctx.save();
  ctx.font = "bold 46px Papyrus, Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(255,240,200,0.85)";
  ctx.shadowColor = "rgba(255,220,140,0.6)";
  ctx.shadowBlur = 18;
  ctx.fillText(numeral, hub.x + hub.w / 2, hub.y + hub.h / 2);
  ctx.restore();
}

function drawFactoryNumerals() {
  const room = currentRoom();
  if (!room.isFactory) return;
  ctx.save();
  ctx.font = "bold 13px Papyrus, Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(0,0,0,0.32)";
  for (const hr of room.hiddenRooms) {
    ctx.save();
    ctx.translate(hr.numeralPos.x, hr.numeralPos.y);
    if (hr.side === "left") ctx.rotate(-Math.PI / 2);
    else if (hr.side === "right") ctx.rotate(Math.PI / 2);
    ctx.fillText(hr.numeral, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

function drawFactoryTiles() {
  const room = currentRoom();
  if (!room.isFactory) return;
  ctx.save();
  room.tiles.forEach((t, i) => {
    const name = MAZE.colorPalette[t.colorIndex].name;
    const lit = i === state.activatedTileIndex;
    const img = lit ? STONE_IMAGES[name].lit : STONE_IMAGES[name].dull;
    const size = t.r * 2;
    if (img.complete && img.naturalWidth > 0) {
      ctx.drawImage(img, t.x - t.r, t.y - t.r, size, size);
    } else {
      // Fallback while the image is still loading -- a plain filled
      // circle in the tile's own color, so there's never a blank gap.
      ctx.fillStyle = MAZE.colorPalette[t.colorIndex].hex;
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  ctx.restore();
}

function drawFactoryDoor() {
  const room = currentRoom();
  if (!room.isFactory) return;
  const w = room.wallBlock;
  ctx.fillStyle = state.doorUnlocked ? "#2e4a33" : "#3a3d4d";
  ctx.strokeStyle = state.doorUnlocked ? "#4f8a5a" : "#50556b";
  ctx.lineWidth = 2;
  ctx.fillRect(w.x, w.y, w.w, w.h);
  ctx.strokeRect(w.x, w.y, w.w, w.h);
}

function drawEscapeOrb() {
  const room = currentRoom();
  if (!room.isEscapeRoom) return;
  Engine.drawOrb(ctx, room.escapeOrb, room.escapeOrb.r, { color: MAZE.orbHaloColor, glow: true });
}

function drawMinotaur() {
  const room = currentRoom();
  if (room.isMinotaurRoom && state.minotaurC) Minotaur.draw(ctx, state.minotaurC);
  if (room.isEscapeRoom && state.minotaurEsc) Minotaur.draw(ctx, state.minotaurEsc);
}

function activeTiger() { return state.chasingTiger; }

function drawTiger() {
  const t = activeTiger();
  if (!t || t.caught) return;
  Tiger.draw(ctx, t);
}

function drawEatenSequence() {
  const t = activeTiger();
  if (state.phase !== "eaten" || !t) return;
  const progress = Math.min(1, state.eatenTimer / EATEN_DURATION);
  Tiger.draw(ctx, t, progress);
  Tiger.drawEaten(ctx, state.player, progress, PLAYER_R);
}

function drawPlayer() {
  if (state.phase === "eaten" || state.phase === "falling") return;
  let sx = 1, sy = 1, alpha = 1, rot = 0, jitterX = 0, jitterY = 0;
  let fillColor = "#eee", ringColor = "rgba(220,220,230,0.9)";
  if (state.phase === "stunned") {
    jitterX = (Math.random() - 0.5) * 6; jitterY = (Math.random() - 0.5) * 6;
    fillColor = Math.random() > 0.5 ? "#fff7c2" : "#eee";
    ringColor = "rgba(255,240,140,0.95)";
  } else if (state.phase === "dying") {
    const p = Math.min(1, state.deathTimer / DEATH_DURATION);
    sx = sy = 1 - p * 0.9; rot = p * Math.PI * 6; alpha = 1 - p * 0.7;
  } else if (state.phase === "squishing") {
    const p = Math.min(1, state.squishTimer / SQUISH_DURATION);
    sx = 1 + p * 0.9; sy = 1 - p * 0.85;
  }
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(state.player.x + jitterX, state.player.y + jitterY);
  ctx.rotate(rot);
  ctx.scale(sx, sy);
  Engine.drawPlayerFigure(ctx, state.player, PLAYER_R, { color: fillColor, ringColor });
  ctx.restore();
}

function drawElectrify() {
  if (state.phase !== "stunned") return;
  ctx.save();
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = Math.random() > 0.5 ? "rgba(255,250,180,0.9)" : "rgba(190,225,255,0.85)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    let x = state.player.x, y = state.player.y;
    ctx.moveTo(x, y);
    for (let s = 0; s < 4; s++) { x += (Math.random() - 0.5) * 22; y += (Math.random() - 0.5) * 22; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  ctx.restore();
}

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

function drawCollapseOverlay() {
  if (!state.collapsing) return;
  const p = Math.min(1, state.collapseTimer / COLLAPSE_DURATION);
  const pulseHz = 1.3 + p * 3.4;
  const pulse = 0.5 + 0.5 * Math.sin(state.collapseTimer * pulseHz * Math.PI * 2);
  ctx.save();
  ctx.globalAlpha = Math.min(0.92, 0.1 + p * 0.22 + pulse * (0.08 + p * 0.28));
  const grad = ctx.createRadialGradient(
    canvas.width / 2, canvas.height / 2, Math.min(canvas.width, canvas.height) * 0.3,
    canvas.width / 2, canvas.height / 2, Math.max(canvas.width, canvas.height) * 0.6
  );
  grad.addColorStop(0, "rgba(200,30,20,0)");
  grad.addColorStop(1, "rgba(200,30,20,0.9)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
}

function drawScene() {
  drawFloors();
  drawTorches();
  drawColorReveal();
  drawNumeralReveal();
  drawFactoryNumerals();
  drawFactoryTiles();
  drawFactoryDoor();
  drawEscapeOrb();
  drawMinotaur();
  drawTiger();
  drawPlayer();
  drawEatenSequence();
  drawFallingSequence();
  drawElectrify();
}

// The Minotaur's room and the Escape Room both drop fog of war entirely --
// same "you should be able to see across it" reasoning as every other
// finale room in this project (level 20/22's finalRoom, etc.).
function render() {
  const room = currentRoom();
  if (room.noFog) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawScene();
    drawCollapseOverlay();
    return;
  }
  Engine.renderWithFog(ctx, canvas.width, canvas.height, state.player, FOG_RADIUS, drawScene);
  drawCollapseOverlay();
}

Engine.startLoop(update, render);
