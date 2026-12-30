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
// Standing on a sacrificial plate this long drops the floor. The progress
// ring and rising drone are the fair warning: stepping off in time is safe.
const SACRIFICE_DWELL = 1.2;
const DWELL_DECAY = 3; // how much faster the dwell timer drains once you step off

const ECHO_RGB = "150,190,255";
const HELD_BY_PLAYER = "255,190,110";

// ============================================================================
// State
// ============================================================================

const echo = Echo.create({ maxEchoes: 1 });

const state = {
  phase: "playing", // playing -> falling -> playing ; playing -> won
  roomId: "room1",
  player: { x: MAZE.start.x, y: MAZE.start.y },
  fallTimer: 0,
  dwell: 0,          // seconds the player has stood on a lethal plate
  pressed: {},       // plate id -> { player:bool, echo:bool }
  doorOpen: false,
  now: 0,            // wall clock for purely cosmetic animation
};

function room() { return MAZE.rooms[state.roomId]; }

function loadRoom(id) {
  state.roomId = id;
  echo.clear();
  echo.setMax(room().maxEchoes);
  respawn();
}

function respawn() {
  state.player.x = MAZE.start.x;
  state.player.y = MAZE.start.y;
  state.phase = "playing";
  state.fallTimer = 0;
  state.dwell = 0;
  state.doorOpen = false;
  state.pressed = {};
  echo.beginLife(MAZE.start.x, MAZE.start.y);
  SFX.setCreak(0);
}

function resetAfterDeath() {
  Music.noteDeath();
  respawn();
}

// ============================================================================
// Input / audio — via shared Engine.
// ============================================================================

const input = Engine.initInput();

function unlockAudio() { SFX.start(); Music.start(); Engine.initIdleVoice("../Sounds/"); }
window.addEventListener("pointerdown", unlockAudio, { once: true });
window.addEventListener("keydown", unlockAudio, { once: true });

Engine.wireWinButtons();

// ============================================================================
// Floors — the door's branch is only part of the floor union while open
// (absent from the union = solid wall, same convention as level 15's
// Invisible Door and level 33's sealed portcullis).
// ============================================================================

function currentFloorList() {
  const r = room();
  const list = [];
  for (const key in r.floors) list.push(r.floors[key]);
  if (state.doorOpen) list.push(r.doorFloor);
  return list;
}

// ============================================================================
// Outcomes
// ============================================================================

function triggerFall() {
  state.phase = "falling";
  state.fallTimer = 0;
  SFX.setCreak(0);
  SFX.fallWhistle();
  Engine.playFallScream();
}

function triggerWin() {
  state.phase = "won";
  SFX.setCreak(0);
  SFX.winChime();
  Music.fadeOutAndStop();
  document.getElementById("winPanel").classList.remove("hidden");
}

// ============================================================================
// Plates — held by ANY actor: the player or any echo. This is the whole
// interface between the Echo module and the level: a plate just asks "is
// someone standing here", and an echo is someone.
// ============================================================================

function updatePlates(dt) {
  const r = room();
  const echoStates = echo.states();
  let dwelling = false;

  for (const pl of r.plates) {
    const byPlayer = Math.hypot(state.player.x - pl.x, state.player.y - pl.y) < pl.r;
    let byEcho = false;
    for (const e of echoStates) {
      if (Math.hypot(e.x - pl.x, e.y - pl.y) < pl.r) { byEcho = true; break; }
    }
    const was = state.pressed[pl.id];
    const wasHeld = !!(was && (was.player || was.echo));
    state.pressed[pl.id] = { player: byPlayer, echo: byEcho };
    const nowHeld = byPlayer || byEcho;
    if (nowHeld && !wasHeld) SFX.plateDown();
    else if (!nowHeld && wasHeld) SFX.plateUp();
    if (pl.lethal && byPlayer) dwelling = true;
  }

  // Echoes settling: a soft bell the first time each one stops moving.
  for (const e of echoStates) {
    if (e.settled && !e.echo.settledFired) { e.echo.settledFired = true; SFX.echoSettle(); }
  }

  const open = r.need.every((id) => state.pressed[id] && (state.pressed[id].player || state.pressed[id].echo));
  if (open !== state.doorOpen) { state.doorOpen = open; SFX.doorMove(open); }

  if (dwelling) state.dwell += dt;
  else state.dwell = Math.max(0, state.dwell - dt * DWELL_DECAY);
  SFX.setCreak(Math.min(1, state.dwell / SACRIFICE_DWELL));

  if (dwelling && state.dwell >= SACRIFICE_DWELL) {
    // The sacrifice: this life's recording becomes an echo, then the floor
    // gives way. The echo is committed at the exact death position.
    echo.commitDeath(state.player.x, state.player.y);
    triggerFall();
  }
}

// ============================================================================
// Room exit — only possible through the door's branch, which only exists
// while the door is open.
// ============================================================================

function checkExit() {
  const p = state.player;
  if (!state.doorOpen) return;
  if (Math.abs(p.x - MAZE.doorX) < 35 && p.y <= MAZE.exitY) {
    const i = MAZE.roomOrder.indexOf(state.roomId);
    if (i + 1 < MAZE.roomOrder.length) loadRoom(MAZE.roomOrder[i + 1]);
    else triggerWin();
  }
}

// ============================================================================
// Update
// ============================================================================

function update(dt) {
  state.now += dt;
  if (state.phase === "won") return;

  if (state.phase === "falling") {
    state.fallTimer += dt;
    if (state.fallTimer >= FALL_DURATION) resetAfterDeath();
    return;
  }

  const useVec = input.getMoveVec();
  const desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  const desiredY = state.player.y + useVec.y * MAX_SPEED * dt;
  const resolved = Engine.resolveFloor(desiredX, desiredY, currentFloorList(), PLAYER_R);
  state.player.x = resolved.x;
  state.player.y = resolved.y;

  // One shared life clock: record this frame's position, advance every echo.
  echo.record(dt, state.player.x, state.player.y);
  echo.advance(dt);

  updatePlates(dt);
  if (state.phase !== "playing") return; // the sacrifice may have just fired

  checkExit();
}

// ============================================================================
// Render
// ============================================================================

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

function drawFloors() {
  const r = room();
  const floors = {};
  for (const key in r.floors) floors[key] = r.floors[key];
  if (state.doorOpen) floors.door = r.doorFloor;
  Engine.drawFloors(ctx, floors, { hiddenKeys: [], litColor: FLOOR_LIT });
}

function drawTorches() {
  Engine.drawTorches(ctx, MAZE.torches.concat(MAZE.doorTorches), { color: TORCH_COLOR });
}

// Conduits: a dashed line from each plate to the door, lit while that plate
// is held (warm when the player holds it, cool blue when an echo does).
function drawConduits() {
  const r = room();
  const mouthX = MAZE.doorX, mouthY = r.floors.room.y + 6;
  ctx.save();
  ctx.lineWidth = 3;
  ctx.setLineDash([4, 7]);
  for (const pl of r.plates) {
    const s = state.pressed[pl.id] || { player: false, echo: false };
    const lit = s.player || s.echo;
    ctx.strokeStyle = lit ? `rgba(${s.echo ? ECHO_RGB : HELD_BY_PLAYER},0.75)` : "rgba(120,110,90,0.3)";
    ctx.beginPath();
    ctx.moveTo(pl.x, pl.y);
    ctx.lineTo(pl.x, mouthY + 28);
    ctx.lineTo(mouthX, mouthY + 28);
    ctx.lineTo(mouthX, mouthY);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.restore();
}

function drawPlates() {
  const r = room();
  for (const pl of r.plates) {
    const s = state.pressed[pl.id] || { player: false, echo: false };
    const held = s.player || s.echo;
    ctx.save();
    ctx.translate(pl.x, pl.y);
    // base
    ctx.fillStyle = "#23263a";
    ctx.strokeStyle = "#4a4e63";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, pl.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    // inset slab -- sinks (darker, smaller) when held
    ctx.fillStyle = held ? "#15172a" : "#34384f";
    ctx.beginPath(); ctx.arc(0, 0, pl.r - (held ? 9 : 6), 0, Math.PI * 2); ctx.fill();
    if (held) {
      ctx.strokeStyle = `rgba(${s.echo ? ECHO_RGB : HELD_BY_PLAYER},0.55)`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, pl.r - 4, 0, Math.PI * 2); ctx.stroke();
    }
    // sacrifice warning: a red ring that closes as the dwell timer climbs
    if (pl.lethal && s.player && state.dwell > 0) {
      const f = Math.min(1, state.dwell / SACRIFICE_DWELL);
      ctx.strokeStyle = `rgba(210,70,60,${0.35 + 0.6 * f})`;
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(0, 0, pl.r + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * f); ctx.stroke();
    }
    ctx.restore();
  }
}

function drawDoor() {
  const r = room();
  const x0 = MAZE.doorX - 35, w = 70;
  const y = r.floors.room.y - 2;
  ctx.save();
  if (state.doorOpen) {
    // light spilling out of the opened branch
    const g = ctx.createLinearGradient(0, y, 0, y - 90);
    g.addColorStop(0, "rgba(160,190,255,0.22)");
    g.addColorStop(1, "rgba(160,190,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x0, y - 90, w, 90);
    ctx.fillStyle = "#4a443a";
    ctx.fillRect(x0, y - 2, w, 4); // raised portcullis lintel
  } else {
    ctx.fillStyle = "#17171d";
    ctx.fillRect(x0, y - 2, w, 20);
    ctx.strokeStyle = "#6a6256";
    ctx.lineWidth = 3;
    for (let bx = x0 + 6; bx <= x0 + w - 6; bx += 12) {
      ctx.beginPath(); ctx.moveTo(bx, y - 2); ctx.lineTo(bx, y + 18); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(x0, y + 8); ctx.lineTo(x0 + w, y + 8); ctx.stroke();
  }
  ctx.restore();
}

// An echo is drawn by hand, NOT with Engine.drawPlayerFigure: that function
// keeps one shared pose clock that assumes exactly one call per frame (the
// player's), so calling it for echoes would corrupt the player's animation.
function drawEcho(e) {
  const a = e.settled ? 0.55 : 0.75;
  const phase = state.now * 11 + e.index * 1.7;
  const swing = e.moving ? Math.sin(phase) * 6 : 0;
  const bow = e.settled ? 3 : 0; // a settled echo hangs its head
  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.globalAlpha = a + (e.settled ? 0.05 * Math.sin(state.now * 2 + e.index) : 0);
  ctx.strokeStyle = `rgb(${ECHO_RGB})`;
  ctx.fillStyle = `rgb(${ECHO_RGB})`;
  ctx.shadowColor = `rgba(${ECHO_RGB},0.9)`;
  ctx.shadowBlur = 12;
  ctx.lineWidth = 2.5;
  ctx.lineCap = "round";
  // head
  ctx.beginPath(); ctx.arc(bow * 0.6, -17 + bow, 5, 0, Math.PI * 2); ctx.fill();
  // body
  ctx.beginPath(); ctx.moveTo(0, -11 + bow); ctx.lineTo(0, 4); ctx.stroke();
  // arms
  ctx.beginPath(); ctx.moveTo(0, -8 + bow); ctx.lineTo(-7 - swing * 0.5, 0); ctx.moveTo(0, -8 + bow); ctx.lineTo(7 + swing * 0.5, 0); ctx.stroke();
  // legs
  ctx.beginPath(); ctx.moveTo(0, 4); ctx.lineTo(-5 + swing, 16); ctx.moveTo(0, 4); ctx.lineTo(5 - swing, 16); ctx.stroke();
  ctx.restore();
}

function drawExitOrb() {
  if (!state.doorOpen) return;
  Engine.drawOrb(ctx, { x: MAZE.doorX, y: MAZE.exitY }, MAZE.objectiveR, { color: MAZE.orbHaloColor, glow: true });
}

function drawEchoes() {
  for (const e of echo.states()) drawEcho(e);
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
    drawConduits();
    drawPlates();
    drawDoor();
    drawExitOrb();
    drawEchoes();
    drawPlayer();
    drawFallingSequence();
  }, { torches: MAZE.torches.concat(MAZE.doorTorches) });
}

// ============================================================================
// Boot
// ============================================================================

echo.setMax(room().maxEchoes);
echo.beginLife(MAZE.start.x, MAZE.start.y);

// `?dev` -- inspection hooks only; nothing here is part of the game.
if (/[?&]dev\b/.test(location.search)) {
  window.__echoDebug = { state, echo, loadRoom };
  window.addEventListener("keydown", (e) => { if (e.key === "r" || e.key === "R") loadRoom(state.roomId); });
}

Engine.startLoop(update, render);
