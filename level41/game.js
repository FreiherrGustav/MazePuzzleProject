// Level 41 -- "The Summons". You wake among four plates. Drop an anvil on one
// and a passage opens somewhere else; three of the four passages kill you, and
// the sconces say which is the fourth. At its end a second anvil opens the way
// up, to the first bells.
//
// Each bell calls the Minotaur, who is the only thing heavy enough to hold the
// great plates that raise the gates. The living can ring the first. The others
// can only be rung from behind them, so an echo has to ring them, and at the
// right moments: early, and a gate never opens for you. He is never dangerous,
// only large and in the way.
"use strict";

const CANVAS_W = 900, CANVAS_H = 650;
const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;
const FOG_RADIUS = 130;
const FLOOR_LIT = "#2c3049";
const ECHO_RGB = "150,190,255";
const STEP = 1 / 60; // fixed steps, so replays meet the same world
const END_TIME = 1.4, IMPACT_AT = 0.75, DROP_TIME = 0.25;
const ALARM_TIME = 4.0, FALL_TIME = 2.2, EATEN_TIME = 1.6, TIGER_SPEED = 430;

const echo = Echo.create({ maxEchoes: MAZE.maxEchoes });

// He stands in the first gateway until something calls him.
const mino = Minotaur.spawn([MAZE.routes.home[1]], { r: 30 });
Minotaur.preload();
Tiger.preload();

const state = {
  // playing -> crushed (anvil) -> playing ; playing -> won
  // playing -> pounced -> eaten | falling | squishing -> playing, all afresh
  phase: "playing",
  correct: 1, trapOf: {}, lit: [], passage: {}, wayUp: false, tiger: null,
  alarm: null, // seconds since the alarm began; the player keeps running
  player: { x: MAZE.start.x, y: MAZE.start.y },
  open: {}, inBell: {}, struck: {},
  route: "home", s: 0, target: "home", stride: 0,
  met: false, timer: 0, accum: 0, now: 0,
  wantsAnvil: false,
};

const length = (route) => route.slice(1).reduce((t, p, i) => t + Math.hypot(p.x - route[i].x, p.y - route[i].y), 0);
function along(route, s) {
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1], b = route[i], d = Math.hypot(b.x - a.x, b.y - a.y);
    if (s <= d || i === route.length - 1) {
      const u = d ? Math.min(1, s / d) : 0;
      return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
    }
    s -= d;
  }
  return route[0];
}

// Deals the room: which plate is safe, what waits behind the others, and which
// sconces burn. Only a death in a passage (or a new visit) does this.
function deal() {
  const shuffled = (list) => {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  state.correct = 1 + Math.floor(Math.random() * MAZE.plates.length);
  const traps = shuffled(MAZE.traps);
  state.trapOf = {};
  for (const p of MAZE.plates) if (p.n !== state.correct) state.trapOf[p.n] = traps.pop();
  state.lit = shuffled(MAZE.sconces).slice(0, state.correct).map(([x, y]) => ({ x, y }));
}

function startAfresh() {
  echo.clear();
  deal();
  respawn();
}

function respawn() {
  Object.assign(state.player, MAZE.start);
  state.phase = "playing";
  state.open = {}; state.inBell = {}; state.struck = {};
  state.passage = {}; state.wayUp = false; state.tiger = null; state.alarm = null;
  state.route = state.target = "home";
  state.s = length(MAZE.routes.home);
  state.stride = 0;
  Object.assign(mino, MAZE.routes.home[1], { moving: false, touchingPlayer: false, facing: 0 });
  state.timer = 0; state.accum = 0; state.wantsAnvil = false;
  echo.beginLife(MAZE.start.x, MAZE.start.y);
  for (const e of echo.sys.echoes) e.landed = false;
}

// Q lets go of the newest echo only: earlier work survives a botched life.
function forgetNewest() {
  echo.sys.echoes.pop();
  respawn();
  SFX.forget();
}

if (Music.holdFastTrack) Music.holdFastTrack(); // fast music: plays out, then rests (shared/music.js)

const input = Engine.initInput();
const interact = Engine.initInteract(); // E = anvil, Q = forget the newest echo
interact.setInteractUIVisible(true);
const ANVIL_ICON = '<svg width="30" height="24" viewBox="-26 -28 44 30" fill="currentColor"><path d="M-24-26H16V-18L7-15 6-7 13-4V0H-13V-4L-6-7-7-15-13-18Z"/></svg>';
if (document.querySelectorAll) {
  const btns = document.querySelectorAll(".interact-btn");
  if (btns.length === 2) { btns[0].textContent = "\u21BA"; btns[1].innerHTML = ANVIL_ICON; }
}

function unlockAudio() { SFX.start(); Music.start(); Engine.initIdleVoice("../Sounds/"); }
window.addEventListener("pointerdown", unlockAudio, { once: true });
window.addEventListener("keydown", unlockAudio, { once: true });
Engine.wireWinButtons();

// ============================================================================
// The world
// ============================================================================

const near = (a, spot) => Math.hypot(a.x - spot.x, a.y - spot.y) < spot.r;
const newestEcho = () => echo.sys.echoes[echo.sys.echoes.length - 1];

function liveEchoes() { return echo.states().filter((e) => !e.settled); }
function anvils() { return echo.states().filter((e) => e.settled); }

function currentFloorList() {
  return MAZE.floors.concat(
    MAZE.gates.filter((g) => state.open[g.id]).map(gapFloor),
    MAZE.plates.filter((p) => state.passage[p.n]).map((p) => p.passage),
    state.wayUp ? [MAZE.wayUp] : []);
}

const midY = (p) => p.passage.y + p.passage.h / 2;
// where the second plate lies, and how far down a passage someone is
const deepSpot = () => { const p = MAZE.plates[state.correct - 1]; return { x: p.end, y: midY(p), r: 26 }; };
const depthIn = (p, b) => (p.end > p.mouth ? b.x - p.mouth : p.mouth - b.x);
const within = (r, b) => b.x >= r.x && b.x <= r.x + r.w && b.y >= r.y && b.y <= r.y + r.h;

// Only an anvil is heavy enough for these. What it opens, it opens elsewhere.
function updatePlates() {
  const weights = anvils();
  let moved = false;
  for (const p of MAZE.plates) {
    const held = weights.some((a) => near(a, p));
    if (held && !state.passage[p.n]) moved = true;
    state.passage[p.n] = held;
  }
  const up = weights.some((a) => near(a, deepSpot()));
  if (up && !state.wayUp) moved = true;
  state.wayUp = up;
  if (moved) SFX.grind();
}

function die(phase) {
  state.phase = phase;
  state.timer = 0;
  Music.noteDeath();
  Music.setIntense(true);
}

// Three of the passages have something in them.
function checkTraps() {
  const pl = state.player;
  if (state.alarm !== null) return; // already running
  for (const p of MAZE.plates) {
    const trap = state.trapOf[p.n];
    if (!trap || !state.passage[p.n] || !within(p.passage, pl) || depthIn(p, pl) < MAZE.trapDepth) continue;
    if (trap === "tiger") {
      state.phase = "pounced";
      state.tiger = { x: p.end, y: midY(p), r: 26, facing: p.end > p.mouth ? Math.PI : 0, runPhase: 0, chasing: true, caught: false };
      if (typeof Stats !== "undefined") Stats.recordTigerEncounter();
      SFX.roar();
      Music.setIntense(true);
    } else if (trap === "portal") {
      die("falling");
      SFX.portal();
    } else {
      state.alarm = 0;
      SFX.alarm();
      setTimeout(Engine.playUhOh, 1000);
      Music.setIntense(true);
    }
  }
}

// Nothing outruns it: the walls arrive wherever the runner has got to.
function updateAlarm(dt) {
  if (state.alarm === null) return;
  const was = state.alarm;
  state.alarm += dt;
  if (Math.floor(state.alarm / 1.2) > Math.floor(was / 1.2)) SFX.alarm();
  if (state.alarm >= ALARM_TIME) { die("squishing"); Squish.start(); }
}

// Everything between springing a trap and waking again.
function updateDeath(dt) {
  state.timer += dt;
  const t = state.tiger, pl = state.player;
  if (state.phase === "pounced") {
    const dx = pl.x - t.x, d = Math.abs(dx);
    t.x += Math.sign(dx) * Math.min(d, TIGER_SPEED * dt);
    t.runPhase += dt * 16;
    if (d < 20) { if (typeof Stats !== "undefined") Stats.recordTigerCatch(); die("eaten"); SFX.chomp(); }
    return;
  }
  const over = state.phase === "eaten" ? EATEN_TIME : state.phase === "falling" ? FALL_TIME : Squish.DURATION;
  if (state.phase === "eaten" && state.timer >= 0.8 && state.timer - dt < 0.8) SFX.burp();
  if (state.timer >= over) { Music.setIntense(false); startAfresh(); }
}

// He has settled on a bell's great plate, and not yet been called away.
const heldBy = (id) => state.route === id && state.target === id && state.s >= length(MAZE.routes[id]) - 0.5;

// A gate is up while its plate is held, and never comes down on anybody.
function updateGates() {
  for (const g of MAZE.gates) {
    const inGap = Math.abs(state.player.x - g.x) < CORRIDOR_W / 2 && state.player.y > g.y - PLAYER_R && state.player.y < g.y + GATE_GAP + PLAYER_R;
    const open = heldBy(g.bell) || (!!state.open[g.id] && inGap);
    if (open !== !!state.open[g.id]) SFX.gateMove(open, g.pitch);
    state.open[g.id] = open;
  }
}

// A bell sounds when a walker steps onto its stone, and he heads for the last one.
function updateBells() {
  const walkers = [["me", state.player]].concat(liveEchoes().map((e) => [e.index, e]));
  for (const b of MAZE.bells) {
    for (const [who, body] of walkers) {
      const key = b.id + ":" + who;
      const on = near(body, b);
      if (on && !state.inBell[key]) ring(b);
      state.inBell[key] = on;
    }
  }
}

function ring(bell) {
  SFX.bell(bell.freq);
  state.struck[bell.id] = state.now;
  state.target = bell.id;
}

// He walks the passages: back to the middle of the hall, then out to the bell.
function updateMinotaur(dt) {
  const before = { x: mino.x, y: mino.y };
  let go = MAZE.minoSpeed * dt;
  if (state.route !== state.target) {
    state.s -= go;
    if (state.s <= 0) { go = -state.s; state.route = state.target; state.s = 0; } else go = 0;
  }
  if (state.route === state.target) state.s = Math.min(length(MAZE.routes[state.route]), state.s + go);
  Object.assign(mino, along(MAZE.routes[state.route], state.s));
  const dx = mino.x - before.x, dy = mino.y - before.y;
  mino.moving = Math.hypot(dx, dy) > 0.1;
  if (!mino.moving) return;
  if (Math.abs(dx) > 0.1) mino.facing = Math.atan2(0, dx);
  mino.walkPhase += dt * 7;
  state.stride += Math.hypot(dx, dy);
  if (state.stride > 46) {
    state.stride = 0;
    SFX.step(Math.max(0, 1 - Math.hypot(mino.x - state.player.x, mino.y - state.player.y) / 600));
  }
  shove();
}

// Walking into you, he carries you along.
function shove() {
  const dx = state.player.x - mino.x, dy = state.player.y - mino.y, d = Math.hypot(dx, dy);
  if (d >= MAZE.minoBlock || d < 0.01) return;
  const k = MAZE.minoBlock / d;
  Object.assign(state.player, Engine.resolveFloor(mino.x + dx * k, mino.y + dy * k, currentFloorList(), PLAYER_R));
}

// He cannot be walked through, or slid past in a passage.
function movePlayer(dt) {
  const v = input.getMoveVec(), p = state.player;
  const next = Engine.resolveFloor(p.x + v.x * MAX_SPEED * dt, p.y + v.y * MAX_SPEED * dt, currentFloorList(), PLAYER_R);
  const was = Math.hypot(p.x - mino.x, p.y - mino.y), now = Math.hypot(next.x - mino.x, next.y - mino.y);
  Minotaur.resolveSolid(mino, next.x, next.y, MAZE.minoBlock - mino.r + 1); // for what he says when bumped
  if (now < MAZE.minoBlock && now < was) return;
  Object.assign(p, next);
}

function finishEchoes() {
  for (const e of echo.states()) {
    if (!e.settled || e.echo.landed) continue;
    e.echo.landed = true;
    e.echo.landedAt = state.now;
    SFX.clang(0.5);
  }
}

function dropAnvil() {
  echo.commitDeath(state.player.x, state.player.y);
  state.phase = "crushed";
  state.timer = 0;
  SFX.whistle(IMPACT_AT);
}

function checkExit() {
  if (Math.hypot(state.player.x - MAZE.exit.x, state.player.y - MAZE.exit.y) > MAZE.objectiveR) return;
  state.phase = "won";
  interact.setInteractUIVisible(false);
  SFX.winChime();
  Minotaur.playGoodbye();
  Music.fadeOutAndStop();
  document.getElementById("winPanel").classList.remove("hidden");
}

function worldStep(dt) {
  const wantsAnvil = state.wantsAnvil;
  state.wantsAnvil = false;
  if (state.phase === "crushed") {
    const was = state.timer;
    state.timer += dt;
    if (was < IMPACT_AT && state.timer >= IMPACT_AT) SFX.clang(1);
    if (state.timer >= END_TIME) respawn();
    return;
  }
  if (state.phase !== "playing") { updateDeath(dt); return; }
  movePlayer(dt);
  finishEchoes();
  echo.record(dt, state.player.x, state.player.y);
  echo.advance(dt);
  updatePlates();
  updateBells();
  updateMinotaur(dt);
  updateGates();
  if (!state.met && Math.hypot(mino.x - state.player.x, mino.y - state.player.y) < FOG_RADIUS) {
    state.met = true;
    Minotaur.playHello();
  }
  // no anvil gets anyone out of an alarm
  if (wantsAnvil && state.alarm === null && echo.sys.lifeTime > 0.5) { dropAnvil(); return; }
  checkTraps();
  updateAlarm(dt);
  if (state.phase === "playing") checkExit();
}

function update(dt) {
  state.now += dt;
  const forget = interact.takeBackward();
  if (interact.takeForward()) state.wantsAnvil = true;
  if (state.phase === "won") return;
  if (forget && state.phase === "playing" && state.alarm === null) { forgetNewest(); return; }
  state.accum += dt;
  while (state.accum >= STEP - 1e-9 && state.phase !== "won") {
    state.accum -= STEP;
    worldStep(STEP);
  }
}

// ============================================================================
// Render (world coordinates under a camera that follows the player)
// ============================================================================

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

function camera() {
  const clamp = (v, max) => Math.max(0, Math.min(v, max));
  return {
    x: clamp(state.player.x - CANVAS_W / 2, MAZE.world.w - CANVAS_W),
    y: clamp(state.player.y - CANVAS_H / 2, MAZE.world.h - CANVAS_H),
  };
}

function disc(x, y, r, fill) { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }

// A bell and its gate are paired by a count of pips.
function drawPips(x, y, n, color) {
  ctx.fillStyle = color;
  for (let i = 0; i < n; i++) ctx.fillRect(x + (i - (n - 1) / 2) * 7 - 1.5, y - 5, 3, 10);
}

function drawBell(x, y, k, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x - 9 * k, y + 5 * k);
  ctx.quadraticCurveTo(x - 6 * k, y + 3 * k, x - 6 * k, y - 2 * k);
  ctx.arc(x, y - 2 * k, 6 * k, Math.PI, 0);
  ctx.quadraticCurveTo(x + 6 * k, y + 3 * k, x + 9 * k, y + 5 * k);
  ctx.closePath(); ctx.fill();
  disc(x, y + 7 * k, 2 * k, color);
}

function drawHorns(x, y, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x - 10, y - 8); ctx.quadraticCurveTo(x - 11, y + 2, x - 3, y + 2);
  ctx.lineTo(x + 3, y + 2); ctx.quadraticCurveTo(x + 11, y + 2, x + 10, y - 8);
  ctx.moveTo(x - 4, y + 2); ctx.lineTo(x, y + 10); ctx.lineTo(x + 4, y + 2);
  ctx.stroke();
}

function drawPlate(spot, held) {
  ctx.fillStyle = "#23263a";
  ctx.strokeStyle = held ? "rgba(255,190,110,0.8)" : "#4a4e63";
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(spot.x, spot.y, spot.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  Sprites.plate(ctx, spot.x, spot.y, spot.r, held, held && "rgba(255,190,110,0.8)");
}

function drawFeatures() {
  ctx.save();
  for (const b of MAZE.bells) {
    const since = state.now - (state.struck[b.id] ?? -9);
    const held = heldBy(b.id);
    drawPlate({ x: b.x, y: b.y, r: 32 }, held);
    ctx.save();
    ctx.translate(b.x, b.y - 6);
    if (since < 1.5) ctx.rotate(Math.sin(since * 14) * 0.35 * (1 - since / 1.5));
    if (!Sprites.bell(ctx, 0, 0, 0)) drawBell(0, 0, 1.6, "#a89c82");
    ctx.restore();
    drawPips(b.x, b.y + 22, b.n, held ? "#ffd9a0" : "#a89c82");
  }
  // carved where you wake: ring, and he comes
  // the four plates, numbered, and the one at the end of the safe passage
  for (const pl of MAZE.plates) {
    drawPlate(pl, !!state.passage[pl.n]);
    drawPips(pl.x, pl.y + pl.r + 12, pl.n, "#a89c82");
  }
  const deep = deepSpot();
  if (state.passage[state.correct]) drawPlate(deep, state.wayUp);
  for (const pl of MAZE.plates) { // the ring of light at a portal's throat
    if (!state.passage[pl.n] || state.trapOf[pl.n] !== "portal") continue;
    const x = pl.end + (pl.end > pl.mouth ? -35 : 35), r = 24 + Math.sin(state.now * 5) * 3;
    const g = ctx.createRadialGradient(x, midY(pl), 2, x, midY(pl), r);
    g.addColorStop(0, "#000");
    g.addColorStop(0.6, "rgba(120,60,200,0.85)");
    g.addColorStop(1, "rgba(120,60,200,0)");
    disc(x, midY(pl), r, g);
  }
  Engine.drawTorches(ctx, state.lit, { color: { r: 255, g: 140, b: 60 } });
  const c = MAZE.carving;
  drawBell(c.x - 24, c.y, 1, "#8d826c");
  ctx.strokeStyle = "#8d826c";
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(c.x - 8, c.y); ctx.lineTo(c.x + 7, c.y); ctx.lineTo(c.x + 3, c.y - 4); ctx.moveTo(c.x + 7, c.y); ctx.lineTo(c.x + 3, c.y + 4); ctx.stroke();
  drawHorns(c.x + 24, c.y, "#8d826c");
  ctx.restore();
}

// A gate stands behind you once you are below it, and in front while you are
// above it.
function drawGates(front) {
  for (const g of [...MAZE.gates].sort((a, b) => a.y - b.y)) {
    const base = g.y + GATE_GAP;
    if ((state.player.y < base) !== front) continue;
    const rise = state.open[g.id] ? 1 : 0;
    if (!Sprites.gate(ctx, g.x, base, rise) && !rise) {
      ctx.fillStyle = "#6a6256";
      ctx.fillRect(g.x - CORRIDOR_W / 2, g.y, CORRIDOR_W, GATE_GAP);
    }
    drawPips(g.x - 58, g.y + 8, MAZE.bells.find((b) => b.id === g.bell).n, rise ? "#ffd9a0" : "#a89c82");
  }
}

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
  ctx.restore();
}

function drawEcho(e) {
  const swing = e.moving ? Math.sin(state.now * 11) * 6 : 0;
  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = ctx.fillStyle = `rgb(${ECHO_RGB})`;
  ctx.shadowColor = `rgba(${ECHO_RGB},0.9)`;
  ctx.shadowBlur = 12;
  ctx.lineWidth = 2.5;
  ctx.lineCap = "round";
  ctx.beginPath(); ctx.arc(0, -17, 5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, -11); ctx.lineTo(0, 4);
  ctx.moveTo(0, -8); ctx.lineTo(-7 - swing * 0.5, 0);
  ctx.moveTo(0, -8); ctx.lineTo(7 + swing * 0.5, 0);
  ctx.moveTo(0, 4); ctx.lineTo(-5 + swing, 16);
  ctx.moveTo(0, 4); ctx.lineTo(5 - swing, 16);
  ctx.stroke();
  ctx.restore();
}

// A falling anvil: its shadow, then the anvil itself, then dust. `t` is
// seconds until impact (negative once landed), `lead` how long the shadow grows.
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
  if (t < 0 && t > -0.35) {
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

function drawEchoAnvils() {
  for (const e of echo.states()) {
    if (e.settled) drawDrop(e.x, e.y, DROP_TIME - (state.now - (e.echo.landedAt || 0)), DROP_TIME);
  }
}

// Bells carry, and so does he: ripples and eyes are seen through the dark.
function drawThroughFog(cam) {
  ctx.save();
  ctx.translate(-cam.x, -cam.y);
  drawTorchBleed();
  for (const e of liveEchoes()) {
    const g = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, 14);
    g.addColorStop(0, `rgba(${ECHO_RGB},0.4)`);
    g.addColorStop(1, `rgba(${ECHO_RGB},0)`);
    disc(e.x, e.y, 14, g);
  }
  for (const b of MAZE.bells) {
    const since = state.now - (state.struck[b.id] ?? -9);
    if (since > 1.5) continue;
    ctx.strokeStyle = `rgba(255,217,160,${0.5 * (1 - since / 1.5)})`;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(b.x, b.y, 20 + since * 120, 0, Math.PI * 2); ctx.stroke();
  }
  if (state.player.y < 900 && Math.hypot(mino.x - state.player.x, mino.y - state.player.y) > FOG_RADIUS * 0.85) {
    for (const side of [-6, 6]) disc(mino.x + side, mino.y - 38, 2.2, "rgba(255,90,60,0.75)");
  }
  const o = ctx.createRadialGradient(MAZE.exit.x, MAZE.exit.y, 0, MAZE.exit.x, MAZE.exit.y, 40);
  o.addColorStop(0, "rgba(90,220,140,0.35)");
  o.addColorStop(1, "rgba(90,220,140,0)");
  disc(MAZE.exit.x, MAZE.exit.y, 40, o);
  ctx.restore();
}

function drawFalling() {
  const p = state.player, f = Math.min(1, state.timer / 1.1);
  disc(p.x, p.y, PLAYER_R * (1.5 + f * 3), "#000");
  const shrink = Math.max(0.02, 1 - f);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(f * 10);
  ctx.scale(shrink, shrink);
  ctx.globalAlpha = Math.max(0, 1 - f * 1.2);
  Engine.drawPlayerFigure(ctx, { x: 0, y: 0 }, PLAYER_R, { color: "#eee", ringColor: "rgba(220,220,230,0.9)" });
  ctx.restore();
}

// The red pulse of the alarm, quickening.
function drawAlarm() {
  const running = state.alarm !== null && state.phase === "playing";
  if (!running && state.phase !== "squishing") return;
  const t = running ? state.alarm : ALARM_TIME;
  const pulse = 0.5 + 0.5 * Math.sin(t * (8 + t * 4));
  const fade = state.phase === "squishing" ? Math.max(0, 1 - state.timer / 1.6) : 1;
  const g = ctx.createRadialGradient(CANVAS_W / 2, CANVAS_H / 2, 90, CANVAS_W / 2, CANVAS_H / 2, 480);
  g.addColorStop(0, "rgba(200,30,20,0.05)");
  g.addColorStop(1, "rgba(200,30,20,0.9)");
  ctx.save();
  ctx.globalAlpha = fade * (0.25 + 0.55 * pulse);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.restore();
}

// The player, and what happens to them.
function drawPlayer() {
  const p = state.player;
  if (state.phase === "squishing") { Squish.draw(ctx, p.x, p.y, state.timer); return; }
  if (state.phase === "falling") { drawFalling(); return; }
  if (state.phase === "eaten") { Tiger.drawEaten(ctx, p, Math.min(1, state.timer / 0.8), PLAYER_R); return; }
  const crushed = state.phase === "crushed";
  const left = IMPACT_AT - state.timer;
  if (!crushed || left > 0) {
    ctx.save();
    ctx.translate(p.x, p.y);
    Engine.drawPlayerFigure(ctx, p, PLAYER_R, { color: "#eee", ringColor: "rgba(220,220,230,0.9)" });
    ctx.restore();
    if (crushed && state.timer > 0.2) { // noticing
      ctx.save();
      ctx.fillStyle = "#ffd23f";
      ctx.font = "bold 18px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("!", p.x, p.y - 28);
      ctx.restore();
    }
  }
  if (!crushed) return;
  drawDrop(p.x, p.y, left, IMPACT_AT);
  if (left <= 0) { // two feet, twitching
    const kick = Math.sin(state.timer * 28) * 3 * Math.max(0, 1 + left * 2);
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

// A faint glow from torches just past the light, in their area's own colour.
function drawTorchBleed() {
  const edge = FOG_RADIUS * 1.15, range = 90;
  for (const group of MAZE.torches) {
    const { r, g, b } = group.c;
    for (const [x, y] of group.at) {
      const d = Math.hypot(x - state.player.x, y - state.player.y);
      if (d <= edge || d > edge + range) continue;
      const a = 0.35 * Math.pow(1 - (d - edge) / range, 2);
      const grad = ctx.createRadialGradient(x, y, 0, x, y, 30);
      grad.addColorStop(0, `rgba(${r},${g},${b},${a})`);
      grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
      disc(x, y, 30, grad);
    }
  }
}

function drawHud() {
  const y = CANVAS_H - 22, cx = CANVAS_W / 2;
  const shake = 0;
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = "13px system-ui, sans-serif";
  ctx.lineWidth = 1.5;
  ctx.globalAlpha = 0.75;
  ctx.strokeStyle = ctx.fillStyle = "#cfd2dd";
  ctx.strokeRect(cx - 71 + shake, y - 11, 22, 22);
  ctx.fillText("E", cx - 60 + shake, y + 5);
  drawAnvil(cx - 24 + shake, y + 9, 0.7, "#cfd2dd");
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = "#cfd2dd";
  ctx.strokeRect(cx + 19, y - 11, 22, 22);
  ctx.fillText("Q", cx + 30, y + 5);
  ctx.beginPath(); ctx.arc(cx + 64, y - 4, 4, 0, Math.PI * 2); ctx.fill();
  ctx.fillRect(cx + 62, y, 4, 9);
  ctx.beginPath(); ctx.moveTo(cx + 54, y + 9); ctx.lineTo(cx + 74, y - 9); ctx.stroke();
  // one mote per echo held
  echo.sys.echoes.forEach((_, i) => disc(cx + 90 + i * 12, y, 4, `rgb(${ECHO_RGB})`));
  ctx.restore();
}

function render() {
  const cam = camera();
  Engine.renderWithFog(ctx, CANVAS_W, CANVAS_H, { x: state.player.x - cam.x, y: state.player.y - cam.y }, FOG_RADIUS, () => {
    ctx.save();
    ctx.translate(-cam.x, -cam.y);
    // the floor runs on under a shut gate, so it shows between the bars
    Engine.drawFloors(ctx, currentFloorList().concat(MAZE.gates.map(gapFloor)), { litColor: FLOOR_LIT });
    for (const g of MAZE.torches) Engine.drawTorches(ctx, g.at.map(([x, y]) => ({ x, y })), { color: g.c });
    drawFeatures();
    drawGates(false);
    Engine.drawOrb(ctx, MAZE.exit, MAZE.objectiveR, { color: MAZE.orbHaloColor, glow: true });
    drawEchoAnvils();
    for (const e of liveEchoes()) drawEcho(e);
    // whoever stands lower on the screen is drawn in front
    if (state.tiger && (state.phase === "pounced" || state.phase === "eaten")) Tiger.draw(ctx, state.tiger, Math.min(1, state.timer / EATEN_TIME));
    if (mino.y < state.player.y) { Minotaur.draw(ctx, mino); drawPlayer(); }
    else { drawPlayer(); Minotaur.draw(ctx, mino); }
    drawGates(true);
    ctx.restore();
  });
  drawThroughFog(cam);
  drawAlarm();
  drawHud();
}

startAfresh();

// `?dev` -- inspection hooks only; nothing here is part of the game.
if (/[?&]dev\b/.test(location.search)) window.__echoDebug = { state, echo, mino };

Engine.startLoop(update, render);
