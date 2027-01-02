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

const END_DURATION = 1.4;  // the anvil gag
const IMPACT_AT = 0.75;    // seconds into it that the anvil lands
const DROP_TIME = 0.25;    // how long the anvil is visibly falling
const MIN_LIFE = 0.5;      // ignore E this early, so a double press can't replace an echo with a blank one
const BANNER_TIME = 3;
const GATE_PITCH = { g1: 0.8, g2: 1.1, g3: 1.5, gA: 0.6 }; // each gate has its own voice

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
  holdLeft: {},      // slow gate id -> seconds before it lands
  refused: 0,        // HUD shake after E where no anvil hangs
  landed: false,     // has the current anvil hit yet
  tick: 0,           // ratchet timer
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
  state.holdLeft = {};
  state.pressed = {};
  echo.beginLife(MAZE.start.x, MAZE.start.y);
}

function anvilHangs(p) {
  const a = room().anvilRoom;
  return !a || (p.x >= a.x && p.x <= a.x + a.w && p.y >= a.y && p.y <= a.y + a.h);
}

// Ending a life is a deliberate move, not a death: it is not reported to
// Music.noteDeath(), so it never reaches the death count or the ledger.
function endLife() {
  if (echo.sys.lifeTime < MIN_LIFE) return;
  if (!anvilHangs(state.player)) { state.refused = 0.5; SFX.refuse(); return; }
  echo.commitDeath(state.player.x, state.player.y);
  state.phase = "ending";
  state.endTimer = 0;
  state.landed = false;
  SFX.whistle(IMPACT_AT);
}

function forgetEchoes() {
  echo.clear();
  respawn();
  SFX.forget();
}

// ============================================================================
// Input / audio — via shared Engine.
// ============================================================================

if (Music.holdFastTrack) Music.holdFastTrack(); // fast music: plays out, then rests (shared/music.js)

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

function updatePlates(dt) {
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
    const weighted = g.plates.some(isHeld);
    let open = weighted;
    if (g.hold) {
      state.holdLeft[g.id] = weighted ? g.hold : Math.max(0, (state.holdLeft[g.id] || 0) - dt);
      open = state.holdLeft[g.id] > 0;
      if (open && !weighted) { // ratchet while it creeps down
        state.tick += dt;
        if (state.tick >= 0.25) { state.tick = 0; SFX.ratchet(); }
      }
    }
    if (open !== !!state.open[g.id]) { state.open[g.id] = open; SFX.doorMove(open, GATE_PITCH[g.id]); }
  }

  // An echo reaching its end is flattened again, on schedule.
  for (const e of echoStates) {
    if (e.settled && !e.echo.settledFired) { e.echo.settledFired = true; e.echo.landedAt = state.now; SFX.clang(0.5); }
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

  state.refused = Math.max(0, state.refused - dt);
  if (state.phase === "ending") {
    state.endTimer += dt;
    if (!state.landed && state.endTimer >= IMPACT_AT) { state.landed = true; SFX.clang(1); }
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

  updatePlates(dt);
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

// An anvil, seen side on, with its base resting at (x, y).
function drawAnvil(x, y, scale, color) {
  if (!color && Sprites.anvil(ctx, x, y, scale)) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.fillStyle = color || "#6f7482";
  ctx.beginPath();
  [[-24, -26], [16, -26], [16, -18], [7, -15], [6, -7], [13, -4], [13, 0], [-13, 0], [-13, -4], [-6, -7], [-7, -15], [-13, -18]]
    .forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.22)";
  ctx.fillRect(-22, -26, 38, 2);
  ctx.restore();
}

// Marks tie a plate to its gate: roman-numeral pips, or a small anvil for n 0.
function drawPips(x, y, n, color) {
  if (!n) { drawAnvil(x + 1, y + 6, 0.45, color); return; }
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
    Sprites.plate(ctx, 0, 0, pl.r, held, held && `rgba(${s.echo ? ECHO_RGB : HELD_BY_PLAYER},0.8)`);
    drawPips(0, 0, pl.n, "#a89c82");
    ctx.restore();
  }
}

function drawGates() {
  const r = room();
  for (const g of r.gates) {
    const x0 = g.x - CORRIDOR_W / 2;
    const pips = r.plates.find((pl) => pl.id === g.plates[0]).n;
    // how far the portcullis has come down, 0..1
    let down = state.open[g.id] ? 0 : 1;
    if (g.hold && state.open[g.id]) down = 1 - state.holdLeft[g.id] / g.hold;
    ctx.save();
    ctx.fillStyle = FLOOR_LIT;
    ctx.fillRect(x0, g.y, CORRIDOR_W, GATE_GAP);
    Sprites.gate(ctx, g.x, g.y + GATE_GAP, 1 - down);
    drawPips(x0 + CORRIDOR_W + 22, g.y + GATE_GAP / 2, pips, state.open[g.id] ? "#ffd9a0" : "#a89c82");
    ctx.restore();
  }
}

// A gate is in front of anyone standing above it.
function drawGateFronts() {
  for (const g of room().gates) {
    if (state.player.y >= g.y + GATE_GAP) continue;
    let down = state.open[g.id] ? 0 : 1;
    if (g.hold && state.open[g.id]) down = 1 - state.holdLeft[g.id] / g.hold;
    Sprites.gate(ctx, g.x, g.y + GATE_GAP, 1 - down);
  }
}

// The anvil waiting overhead in the anvil room, on its rope.
function drawHangingAnvil() {
  const a = room().anvilRoom;
  if (!a) return;
  const x = a.x + a.w / 2 + Math.sin(state.now * 1.3) * 3, y = a.y + 52;
  ctx.save();
  ctx.strokeStyle = "#8a7a55";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(a.x + a.w / 2, a.y); ctx.lineTo(x, y - 24); ctx.stroke();
  ctx.restore();
  drawAnvil(x, y, 0.9);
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

// A falling anvil: its shadow, then the anvil itself. `t` is seconds until
// impact (negative once landed), `lead` how long the shadow grows.
function drawDrop(x, y, t, lead) {
  const f = Math.max(0, Math.min(1, 1 - t / lead));
  ctx.save();
  ctx.fillStyle = `rgba(0,0,0,${0.25 + 0.4 * f})`;
  ctx.beginPath(); ctx.ellipse(x, y + 16, 6 + 22 * f, 3 + 6 * f, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  if (t < DROP_TIME) {
    const fall = Math.max(0, t / DROP_TIME);
    drawAnvil(x, y + 18 - 170 * fall * fall, 1.1);
  }
  if (t < 0 && t > -0.35) { // dust
    ctx.save();
    ctx.fillStyle = `rgba(190,180,160,${0.6 * (1 + t / 0.35)})`;
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        ctx.beginPath(); ctx.arc(x + side * (20 - t * 90 + i * 8), y + 16 - i * 4, 4 - i, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  }
}

function drawEchoes() {
  for (const e of echo.states()) {
    if (!e.settled) { drawEcho(e); continue; }
    const since = state.now - (e.echo.landedAt || 0);
    drawDrop(e.x, e.y, DROP_TIME - since, DROP_TIME);
  }
}

// The player, and what happens to them.
function drawPlayer() {
  const p = state.player;
  const ending = state.phase === "ending";
  const left = IMPACT_AT - state.endTimer;
  if (!ending || left > 0) {
    ctx.save();
    ctx.translate(p.x, p.y);
    Engine.drawPlayerFigure(ctx, p, PLAYER_R, { color: "#eee", ringColor: "rgba(220,220,230,0.9)" });
    ctx.restore();
    if (ending && state.endTimer > 0.2) { // noticing
      ctx.save();
      ctx.fillStyle = "#ffd23f";
      ctx.font = "bold 18px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("!", p.x, p.y - 28);
      ctx.restore();
    }
  }
  if (!ending) return;
  drawDrop(p.x, p.y, left, IMPACT_AT);
  if (left <= 0) { // two feet, twitching
    const kick = Math.sin(state.endTimer * 28) * 3 * Math.max(0, 1 + left * 2);
    ctx.save();
    ctx.strokeStyle = "#eee";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(p.x - 12, p.y + 16); ctx.lineTo(p.x - 24, p.y + 19 + kick);
    ctx.moveTo(p.x + 12, p.y + 16); ctx.lineTo(p.x + 24, p.y + 19 - kick);
    ctx.stroke();
    ctx.restore();
  }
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

function drawKey(x, y, letter) {
  ctx.strokeRect(x - 11, y - 11, 22, 22);
  ctx.fillText(letter, x, y + 5);
}

// Wordless controls: E with an anvil (dim where none hangs), Q with a
// struck-out echo.
function drawHud() {
  const y = CANVAS_H - 22, cx = CANVAS_W / 2;
  const shake = state.refused > 0 ? Math.sin(state.refused * 60) * 4 : 0;
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = "13px system-ui, sans-serif";
  ctx.lineWidth = 1.5;
  ctx.globalAlpha = anvilHangs(state.player) ? 0.75 : 0.28;
  ctx.strokeStyle = ctx.fillStyle = "#cfd2dd";
  drawKey(cx - 60 + shake, y, "E");
  drawAnvil(cx - 24 + shake, y + 9, 0.7, "#cfd2dd");
  ctx.globalAlpha = 0.45;
  ctx.strokeStyle = ctx.fillStyle = "#cfd2dd";
  drawKey(cx + 30, y, "Q");
  ctx.beginPath(); ctx.arc(cx + 64, y - 4, 4, 0, Math.PI * 2); ctx.fill();
  ctx.fillRect(cx + 62, y, 4, 9);
  ctx.beginPath(); ctx.moveTo(cx + 54, y + 9); ctx.lineTo(cx + 74, y - 9); ctx.stroke();
  if (state.banner > 0) {
    ctx.globalAlpha = 1;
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
    drawHangingAnvil();
    drawEchoes();
    drawPlayer();
    drawGateFronts();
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
