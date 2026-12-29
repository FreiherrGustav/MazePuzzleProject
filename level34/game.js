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

const END_DURATION = 0.7;  // the dissolve after ending a life
const MIN_LIFE = 0.5;      // ignore E this early, so a double press can't replace an echo with a blank one
const BANNER_TIME = 3;
const GATE_PITCH = { g1: 0.8, g2: 1.1, g3: 1.5 }; // each gate has its own voice

const ECHO_RGB = "150,190,255";
const HELD_BY_PLAYER = "255,190,110";

// ============================================================================
// State
// ============================================================================

const echo = Echo.create({ maxEchoes: 1 });

const state = {
  phase: "playing", // playing -> ending -> playing ; playing -> won
  roomId: "porter",
  player: { x: MAZE.start.x, y: MAZE.start.y },
  endTimer: 0,
  banner: 0,
  pressed: {},       // plate id -> { player:bool, echo:bool }
  open: {},          // gate id -> bool
  now: 0,            // wall clock for purely cosmetic animation
};

function room() { return MAZE.rooms[state.roomId]; }

// Entering a room is a checkpoint: its echoes start empty and every later
// life begins here.
function loadRoom(id) {
  state.roomId = id;
  state.banner = BANNER_TIME;
  echo.clear();
  echo.setMax(room().maxEchoes);
  respawn();
}

function respawn() {
  state.player.x = MAZE.start.x;
  state.player.y = MAZE.start.y;
  state.phase = "playing";
  state.endTimer = 0;
  state.open = {};
  state.pressed = {};
  echo.beginLife(MAZE.start.x, MAZE.start.y);
}

// Ending a life is a deliberate move, not a death: it is not reported to
// Music.noteDeath(), so it never reaches the death count or the ledger.
function endLife() {
  if (echo.sys.lifeTime < MIN_LIFE) return;
  echo.commitDeath(state.player.x, state.player.y);
  state.phase = "ending";
  state.endTimer = 0;
  SFX.lifeEnd();
}

function forgetEchoes() {
  echo.clear();
  respawn();
  SFX.lifeEnd();
}

// ============================================================================
// Input / audio — via shared Engine.
// ============================================================================

const input = Engine.initInput();
const interact = Engine.initInteract(); // E = end this life, Q = forget all echoes
interact.setInteractUIVisible(true);
if (document.querySelectorAll) {
  const btns = document.querySelectorAll(".interact-btn");
  if (btns.length === 2) { btns[0].textContent = "\u21BA"; btns[1].textContent = "\u2715"; }
}

function unlockAudio() { SFX.start(); Music.start(); Engine.initIdleVoice("../Sounds/"); }
window.addEventListener("pointerdown", unlockAudio, { once: true });
window.addEventListener("keydown", unlockAudio, { once: true });

Engine.wireWinButtons();

// ============================================================================
// Floors, plates and gates. A plate is held by ANY actor, the player or an
// echo; a gate's rect is part of the floor only while its plate is held.
// ============================================================================

function currentFloorList() {
  const r = room();
  return r.floors.concat(r.gates.filter((g) => state.open[g.id]).map(gateFloor));
}

function onPlate(actor, pl) { return Math.hypot(actor.x - pl.x, actor.y - pl.y) < pl.r; }

function isHeld(id) {
  const s = state.pressed[id];
  return !!(s && (s.player || s.echo));
}

function updatePlates() {
  const r = room();
  const echoStates = echo.states();

  for (const pl of r.plates) {
    const wasHeld = isHeld(pl.id);
    state.pressed[pl.id] = { player: onPlate(state.player, pl), echo: echoStates.some((e) => onPlate(e, pl)) };
    const held = isHeld(pl.id);
    if (held && !wasHeld) SFX.plateDown();
    else if (!held && wasHeld) SFX.plateUp();
  }

  for (const g of r.gates) {
    const open = isHeld(g.plate);
    if (open !== !!state.open[g.id]) { state.open[g.id] = open; SFX.doorMove(open, GATE_PITCH[g.id]); }
  }

  // Echoes settling: a soft bell the first time each one stops moving.
  for (const e of echoStates) {
    if (e.settled && !e.echo.settledFired) { e.echo.settledFired = true; SFX.echoSettle(); }
  }
}

function checkExit() {
  const r = room();
  if (Math.hypot(state.player.x - r.exit.x, state.player.y - r.exit.y) > MAZE.objectiveR) return;
  const i = MAZE.roomOrder.indexOf(state.roomId);
  if (i + 1 < MAZE.roomOrder.length) { SFX.winChime(); loadRoom(MAZE.roomOrder[i + 1]); }
  else triggerWin();
}

function triggerWin() {
  state.phase = "won";
  interact.setInteractUIVisible(false);
  SFX.winChime();
  Music.fadeOutAndStop();
  document.getElementById("winPanel").classList.remove("hidden");
}

// ============================================================================
// Update
// ============================================================================

function update(dt) {
  state.now += dt;
  const forget = interact.takeBackward();
  const end = interact.takeForward();
  if (state.phase === "won") return;
  state.banner = Math.max(0, state.banner - dt);

  if (state.phase === "ending") {
    state.endTimer += dt;
    if (state.endTimer >= END_DURATION) respawn();
    return;
  }
  if (forget) { forgetEchoes(); return; }

  const useVec = input.getMoveVec();
  const desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  const desiredY = state.player.y + useVec.y * MAX_SPEED * dt;
  const resolved = Engine.resolveFloor(desiredX, desiredY, currentFloorList(), PLAYER_R);
  state.player.x = resolved.x;
  state.player.y = resolved.y;

  // One shared life clock: record this frame's position, advance every echo.
  echo.record(dt, state.player.x, state.player.y);
  echo.advance(dt);

  updatePlates();
  if (end) { endLife(); return; }
  checkExit();
}

// ============================================================================
// Render
// ============================================================================

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

function drawFloors() {
  Engine.drawFloors(ctx, currentFloorList(), { litColor: FLOOR_LIT });
}

function drawTorches() {
  Engine.drawTorches(ctx, MAZE.torches, { color: TORCH_COLOR });
}

// Roman-numeral pips: the only thing tying a plate to its gate.
function drawPips(x, y, n, color) {
  ctx.fillStyle = color;
  for (let i = 0; i < n; i++) ctx.fillRect(x + (i - (n - 1) / 2) * 7 - 1.5, y - 6, 3, 12);
}

function drawPlates() {
  for (const pl of room().plates) {
    const s = state.pressed[pl.id] || { player: false, echo: false };
    const held = s.player || s.echo;
    ctx.save();
    ctx.translate(pl.x, pl.y);
    ctx.fillStyle = "#23263a";
    ctx.strokeStyle = held ? `rgba(${s.echo ? ECHO_RGB : HELD_BY_PLAYER},0.8)` : "#4a4e63";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, pl.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = held ? "#15172a" : "#34384f";
    ctx.beginPath(); ctx.arc(0, 0, pl.r - (held ? 9 : 6), 0, Math.PI * 2); ctx.fill();
    drawPips(0, 0, pl.n, "#a89c82");
    ctx.restore();
  }
}

function drawGates() {
  const r = room();
  const x0 = DOOR_CX - CORRIDOR_W / 2;
  for (const g of r.gates) {
    const pips = r.plates.find((pl) => pl.id === g.plate).n;
    ctx.save();
    if (state.open[g.id]) {
      ctx.fillStyle = "#4a443a";
      ctx.fillRect(x0 - 6, g.y, 6, GATE_GAP);
      ctx.fillRect(x0 + CORRIDOR_W, g.y, 6, GATE_GAP);
    } else {
      ctx.fillStyle = "#17171d";
      ctx.fillRect(x0, g.y, CORRIDOR_W, GATE_GAP);
      ctx.strokeStyle = "#6a6256";
      ctx.lineWidth = 3;
      for (let bx = x0 + 6; bx <= x0 + CORRIDOR_W - 6; bx += 12) {
        ctx.beginPath(); ctx.moveTo(bx, g.y); ctx.lineTo(bx, g.y + GATE_GAP); ctx.stroke();
      }
    }
    // the gate's numeral, on the wall beside it
    drawPips(x0 + CORRIDOR_W + 22, g.y + GATE_GAP / 2, pips, state.open[g.id] ? "#ffd9a0" : "#a89c82");
    ctx.restore();
  }
}

// An echo is drawn by hand, NOT with Engine.drawPlayerFigure: that function
// keeps one shared pose clock that assumes exactly one call per frame (the
// player's), so calling it for echoes would corrupt the player's animation.
function drawEcho(e) {
  const a = e.settled ? 0.8 : 0.9;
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
  Engine.drawOrb(ctx, room().exit, MAZE.objectiveR, { color: MAZE.orbHaloColor, glow: true });
}

function drawEchoes() {
  for (const e of echo.states()) drawEcho(e);
}

// The player, dissolving while a life ends.
function drawPlayer() {
  ctx.save();
  if (state.phase === "ending") ctx.globalAlpha = Math.max(0, 1 - state.endTimer / END_DURATION);
  ctx.translate(state.player.x, state.player.y);
  Engine.drawPlayerFigure(ctx, state.player, PLAYER_R, { color: "#eee", ringColor: "rgba(220,220,230,0.9)" });
  ctx.restore();
}

// A faint mote over each echo, drawn above the fog so its schedule can be
// followed from across the room.
function drawEchoMotes() {
  ctx.save();
  for (const e of echo.states()) {
    const g = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, 14);
    g.addColorStop(0, `rgba(${ECHO_RGB},0.4)`);
    g.addColorStop(1, `rgba(${ECHO_RGB},0)`);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(e.x, e.y, 14, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawHud() {
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = "13px system-ui, sans-serif";
  ctx.fillStyle = "rgba(255,255,255,0.4)";
  ctx.fillText("E  end this life      Q  forget all echoes", CANVAS_W / 2, CANVAS_H - 18);
  if (state.banner > 0) {
    ctx.font = "italic 20px Georgia, serif";
    ctx.fillStyle = `rgba(230,220,200,${Math.min(0.8, state.banner)})`;
    ctx.fillText(room().title, 140, 70);
  }
  ctx.restore();
}

function render() {
  Engine.renderWithFog(ctx, CANVAS_W, CANVAS_H, state.player, FOG_RADIUS, () => {
    drawFloors();
    drawTorches();
    drawPlates();
    drawGates();
    drawExitOrb();
    drawEchoes();
    drawPlayer();
  }, { torches: MAZE.torches });
  drawEchoMotes();
  drawHud();
}

// ============================================================================
// Boot
// ============================================================================

loadRoom(state.roomId);

// `?dev` -- inspection hooks only; nothing here is part of the game.
if (/[?&]dev\b/.test(location.search)) {
  window.__echoDebug = { state, echo, loadRoom };
}

Engine.startLoop(update, render);
