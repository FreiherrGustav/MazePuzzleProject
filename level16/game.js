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

const ELECTRIFY_DURATION = 0.45; // brief comic stun, same duration level 1/12 use

// Dwell-time proximity tell -- identical detection shape and constants to
// the project's own original secret-wall crack reveal (root level's
// game.js): counts up only while both within TELL_RANGE of a room's own
// clue anchor (`room.button`, the same point convention the base family
// already places there) AND moving slower than TELL_STATIONARY_SPEED,
// resetting the instant either condition breaks. The one departure from
// that original version: once a room's dwell threshold is crossed here,
// the reveal is PERMANENT (`state.revealed[i]` never resets on its own)
// instead of only showing while still lingering -- "does not reset which
// carvings they've already found and read," per the request.
const TELL_RANGE = 55;
const TELL_DWELL_SEC = 0.6;
const TELL_STATIONARY_SPEED = 20;

// How long a hidden room's mist stays visible once triggered before it
// eases back out. Purely a visual window -- `state.revealed[i]` itself
// never un-sets, so the room can be re-approached to re-trigger the mist
// (a fresh look, not a fresh dwell-tell) any time after it fades.
const MIST_FADE_SECONDS = 5;

const FLOOR_LIST = Object.values(MAZE.floors);

// Pre-rendered stone tile art (see scripts/recolor_stones.py) -- one lit
// (vivid, glowing) and one dull (muted, same hue, dimmed) image per
// palette color, keyed by color name so drawTiles() can look each one up
// directly from `MAZE.colorPalette[t.colorIndex].name`.
const STONE_IMAGES = {};
MAZE.colorPalette.forEach((c) => {
  const lit = new Image();
  lit.src = "stones/stone_" + c.name + "_lit.png";
  const dull = new Image();
  dull.src = "stones/stone_" + c.name + "_dull.png";
  STONE_IMAGES[c.name] = { lit, dull };
});

// ============================================================================
// State
// ============================================================================

const state = {
  // playing -> stunned -> playing (electrify bounce off the still-locked wall)
  // playing -> won (full 10-step sequence completed, reached the escape orb)
  // No death state anywhere in this level -- wrong steps cost sequence
  // progress, never the player's life.
  phase: "playing",
  player: { x: MAZE.start.x, y: MAZE.start.y },

  wallPassable: false,
  stunTimer: 0,

  // How many correct steps in a row, starting from the top -- 0-10.
  // Untimed and interruptible: nothing here decays on its own, and
  // nothing resets it except stepping the wrong color next.
  sequenceProgress: 0,
  touchingTiles: new Array(MAZE.tiles.length).fill(false),

  // A tile is illuminated once it's been stepped correctly, and stays
  // that way only as long as the run that placed it is still unbroken --
  // a wrong step resets the whole row back to dull along with progress.
  illuminatedTiles: new Array(MAZE.tiles.length).fill(false),

  // Per hidden room: permanent once true (see TELL_DWELL_SEC comment
  // above), plus a live dwell timer that DOES reset on leaving/moving,
  // same as the mechanism it's borrowed from.
  revealed: new Array(MAZE.hiddenRooms.length).fill(false),
  tellDwell: new Array(MAZE.hiddenRooms.length).fill(0),

  // Counts down from MIST_FADE_SECONDS every time a room's mist is
  // (re-)triggered; the mist itself only draws while its own entry here
  // is above zero. Purely visual -- doesn't affect `revealed`.
  mistTimer: new Array(MAZE.hiddenRooms.length).fill(0),
};

// ============================================================================
// Input — via shared Engine.
// ============================================================================

const input = Engine.initInput();

function unlockAudio() { SFX.start(); Music.start(); Engine.initIdleVoice("../Sounds/"); }
window.addEventListener("pointerdown", unlockAudio, { once: true });
window.addEventListener("keydown", unlockAudio, { once: true });

Engine.wireWinButtons();

// ============================================================================
// Outcomes
// ============================================================================

function triggerWin() {
  state.phase = "won";
  SFX.winChime();
  Music.fadeOutAndStop();
  document.getElementById("winPanel").classList.remove("hidden");
}

// The full 10-step sequence landing correctly, in one unbroken run --
// the family's own electrified-wall/sealed-wall-becomes-passable pattern,
// its simplest form: a straight toggle, no collapse-timer race (nothing
// in this level is meant to kill anyone).
function triggerUnlock() {
  state.wallPassable = true;
  SFX.unlockChime();
}

// ============================================================================
// Dwell-tell reveals — one independent timer per hidden room.
// ============================================================================

function checkReveals(dt, speed) {
  for (let i = 0; i < MAZE.hiddenRooms.length; i++) {
    if (state.mistTimer[i] > 0) state.mistTimer[i] = Math.max(0, state.mistTimer[i] - dt);

    const anchor = MAZE.hiddenRooms[i].button;
    const d = Math.hypot(state.player.x - anchor.x, state.player.y - anchor.y);
    const inRange = d < TELL_RANGE;

    if (state.revealed[i]) {
      // Already found -- standing near it again re-shows the mist as a
      // reminder (not a fresh dwell-tell), and it eases back out ~5s
      // after leaving range. The underlying `revealed` flag never resets.
      if (inRange) state.mistTimer[i] = MIST_FADE_SECONDS;
      state.tellDwell[i] = 0;
      continue;
    }

    if (inRange && speed < TELL_STATIONARY_SPEED) {
      state.tellDwell[i] += dt;
      if (state.tellDwell[i] >= TELL_DWELL_SEC) {
        state.revealed[i] = true;
        state.mistTimer[i] = MIST_FADE_SECONDS;
        SFX.reveal();
      }
    } else {
      state.tellDwell[i] = 0;
    }
  }
}

// ============================================================================
// Tile sequence — edge-triggered per tile (same "touching flag, fire only
// on the rising edge" shape as the base family's own button presses), so
// standing on a tile never fires more than once per visit.
// ============================================================================

function checkTiles() {
  if (state.wallPassable) return; // already solved -- tiles are inert from here on
  for (let i = 0; i < MAZE.tiles.length; i++) {
    const t = MAZE.tiles[i];
    const d = Math.hypot(state.player.x - t.x, state.player.y - t.y);
    const touching = d < t.r;
    if (touching && !state.touchingTiles[i] && !state.illuminatedTiles[i]) {
      // Re-crossing an already-lit stone (already the correct color for an
      // earlier step in this same run) is a no-op below -- only a step on
      // a still-dull stone can ever advance or break the sequence.
      const expected = MAZE.solutionOrder[state.sequenceProgress];
      if (t.colorIndex === expected) {
        state.illuminatedTiles[i] = true;
        state.sequenceProgress++;
        Engine.playStoneStep();
        if (state.sequenceProgress >= MAZE.tiles.length) triggerUnlock();
      } else {
        SFX.stepWrong();
        state.sequenceProgress = 0;
        state.illuminatedTiles.fill(false);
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

  if (state.phase === "stunned") {
    state.stunTimer += dt;
    if (state.stunTimer >= ELECTRIFY_DURATION) state.phase = "playing";
    return;
  }

  const useVec = input.getMoveVec();
  const speed = Math.hypot(useVec.x, useVec.y) * MAX_SPEED; // 0 or MAX_SPEED -- input is already normalized
  const desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  const desiredY = state.player.y + useVec.y * MAX_SPEED * dt;
  const resolved = Engine.resolveFloor(desiredX, desiredY, FLOOR_LIST, PLAYER_R);
  state.player.x = resolved.x; state.player.y = resolved.y;

  // The electrified wall -- never actually blocks (the floor union is
  // continuous straight through it), but stuns on every contact until the
  // full sequence has unlocked it. Same knockback-clear-of-the-zone
  // technique every other level+rocks level already uses, so standing
  // still through the stun can't cause an infinite re-zap loop.
  if (!state.wallPassable && Engine.isInsideRect(state.player.x, state.player.y, MAZE.wallContactZone, 0)) {
    const zone = MAZE.wallContactZone;
    const zoneCenterY = zone.y + zone.h / 2;
    const knockedY = state.player.y < zoneCenterY ? zone.y - 15 : zone.y + zone.h + 15;
    const resolvedKnock = Engine.resolveFloor(state.player.x, knockedY, FLOOR_LIST, PLAYER_R);
    state.player.x = resolvedKnock.x; state.player.y = resolvedKnock.y;
    state.phase = "stunned";
    state.stunTimer = 0;
    Engine.playElectrifyClip();
    return;
  }

  checkReveals(dt, speed);
  checkTiles();

  if (state.wallPassable) {
    const d = Math.hypot(state.player.x - MAZE.escapeOrb.x, state.player.y - MAZE.escapeOrb.y);
    if (d < MAZE.escapeOrb.r) { triggerWin(); return; }
  }
}

// ============================================================================
// Render
// ============================================================================

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

function drawFloors() {
  Engine.drawFloors(ctx, MAZE.floors, { hiddenKeys: MAZE.hiddenFloorKeys, litColor: FLOOR_LIT });
}

function drawWallBlock() {
  const w = MAZE.wallBlock;
  ctx.fillStyle = "#3a3d4d";
  ctx.strokeStyle = "#50556b";
  ctx.lineWidth = 2;
  ctx.fillRect(w.x, w.y, w.w, w.h);
  ctx.strokeRect(w.x, w.y, w.w, w.h);
}

function drawTorches() {
  Engine.drawTorches(ctx, MAZE.torches, { color: TORCH_COLOR });
}

// Each numeral always visible (same "passive environmental label" role
// the base family already gives them) -- left reads bottom-to-top, right
// top-to-bottom, top/bottom stay upright, same orientation-toward-the-
// door convention as levels 12-14/16.
function drawNumerals() {
  ctx.save();
  ctx.font = "bold 13px Papyrus, Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(0,0,0,0.32)";
  for (const room of MAZE.hiddenRooms) {
    ctx.save();
    ctx.translate(room.numeralPos.x, room.numeralPos.y);
    if (room.side === "left") ctx.rotate(-Math.PI / 2);
    else if (room.side === "right") ctx.rotate(Math.PI / 2);
    ctx.fillText(room.numeral, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

function alphaHex(a) {
  return Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, "0");
}

// drawMist()'s puffs use additive ("lighter") blending so overlaps glow
// instead of muddying -- but additive blending adds each puff's
// contribution to a channel in proportion to that channel's OWN value, so
// a color whose brightest channel already sits near 255 (magenta's R=233
// and B=198; red's R=229; yellow's R=242 and G=217; blue's B is already
// literally 255) only needs a couple of overlapping puffs before that
// channel clips at full saturation while the color's one low channel
// hasn't caught up yet -- the result reads as a washed-out pale pink/
// white blob, not the intended hue (reported for the magenta room,
// perceived as "red or pink" turning white; teal and yellow have the same
// two-already-high-channels shape and would eventually show it too).
// Scaling each color's puff alpha down by how close its brightest channel
// already is to 255 keeps every color's ADDITIVE ceiling roughly equal,
// instead of the naturally darker colors (brown, green) getting the
// intended vividness while the naturally bright ones blow straight to
// white.
//
// That alone wasn't the whole fix, though: it only bounds a SINGLE puff's
// own brightest channel, not what happens once multiple of the 5 puffs
// below overlap. Each puff's radius (0.42x the room's larger dimension)
// is bigger than half this room's own width, and the drift/wobble range
// is small relative to that radius, so in a room this narrow most or all
// 5 puffs overlap substantially near the center almost all the time --
// "lighter" blending adds each one's contribution on top of the last, so
// a channel that colorIntensityScale() bounded to a safe ceiling for ONE
// puff still gets multiplied by however many puffs happen to be stacked
// there, pushing it toward 255 anyway (confirmed live: magenta's mist
// still had a washed-out near-white core even with colorIntensityScale()
// in place, exactly the bug this comment used to only half-explain).
// PUFF_STACK_SAFETY divides the per-puff alpha down further so the
// worst case (all PUFFS puffs fully overlapping) reproduces roughly the
// SAME target ceiling a single puff already aimed for, instead of
// silently multiplying it by the overlap count.
const MIST_INTENSITY_TARGET = 0.62; // the "brightest channel after scaling" every color is normalized toward
const PUFF_STACK_SAFETY = 2.5; // a middle ground between "1 puff visible in isolation" and "all 5 fully overlapping" -- bounding for the true worst case (5) left the effect too faint to read as a color at all
function colorIntensityScale(hex) {
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
  const maxChannel = Math.max(r, g, b) / 255;
  return Math.min(1, MIST_INTENSITY_TARGET / maxChannel) / PUFF_STACK_SAFETY;
}

// A revealed room's own colored mist -- several soft, slowly-drifting
// smoke puffs (not one static gradient) tinted to `requiredColorIndex`'s
// color, layered with "lighter" so overlaps glow instead of muddying.
// Only draws while `mistTimer[i]` is above zero -- it eases in on
// (re-)trigger and fades back out over MIST_FADE_SECONDS once the timer
// starts counting down (see checkReveals). Undiscovered rooms, and
// discovered rooms whose mist has already fully faded, draw nothing here.
function drawMist() {
  MAZE.hiddenRooms.forEach((room, i) => {
    const timer = state.mistTimer[i];
    if (!timer || timer <= 0) return;
    const color = MAZE.colorPalette[room.requiredColorIndex].hex;
    const intensity = colorIntensityScale(color);
    const f = room.floor;
    const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
    const elapsed = MIST_FADE_SECONDS - timer;
    const fadeAlpha = Math.pow(timer / MIST_FADE_SECONDS, 1.4); // ease-out as it dissipates

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const PUFFS = 5;
    for (let p = 0; p < PUFFS; p++) {
      const seed = i * 13.7 + p * 5.3;
      const driftX = Math.sin(elapsed * 0.6 + seed) * f.w * 0.18;
      const driftY = Math.cos(elapsed * 0.5 + seed * 1.3) * f.h * 0.18;
      const wobble = 0.85 + 0.15 * Math.sin(elapsed * 0.8 + seed * 2.1);
      const radius = Math.max(f.w, f.h) * 0.42 * wobble;
      const px = cx + driftX + Math.cos(seed) * f.w * 0.12;
      const py = cy + driftY + Math.sin(seed) * f.h * 0.12;
      const grad = ctx.createRadialGradient(px, py, 0, px, py, radius);
      grad.addColorStop(0, color + alphaHex(0.5 * fadeAlpha * intensity));
      grad.addColorStop(0.6, color + alphaHex(0.22 * fadeAlpha * intensity));
      grad.addColorStop(1, color + "00");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  });
}

// The ten colored floor tiles -- always visible, always the same color at
// the same spot every session (only the required STEP ORDER changes).
// Each renders the shared stone image recolored to its own palette color
// (see scripts/recolor_stones.py): dull/unlit until stepped correctly,
// then swaps to the lit/glowing variant. A wrong step anywhere dulls the
// whole row back down along with sequence progress (see checkTiles).
function drawTiles() {
  ctx.save();
  MAZE.tiles.forEach((t, i) => {
    const name = MAZE.colorPalette[t.colorIndex].name;
    const img = state.illuminatedTiles[i] ? STONE_IMAGES[name].lit : STONE_IMAGES[name].dull;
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

function drawGoalOrb(pos, r) {
  Engine.drawOrb(ctx, pos, r, { color: MAZE.orbHaloColor, glow: true });
}

function drawEscapeOrb() {
  if (!state.wallPassable) return; // invisible and uncollectable until solved
  drawGoalOrb(MAZE.escapeOrb, MAZE.escapeOrb.r);
}

function drawPlayer() {
  let jitterX = 0, jitterY = 0;
  let fillColor = "#eee", ringColor = "rgba(220,220,230,0.9)";
  if (state.phase === "stunned") {
    jitterX = (Math.random() - 0.5) * 6;
    jitterY = (Math.random() - 0.5) * 6;
    fillColor = Math.random() > 0.5 ? "#fff7c2" : "#eee";
    ringColor = "rgba(255,240,140,0.95)";
  }
  ctx.save();
  ctx.translate(state.player.x + jitterX, state.player.y + jitterY);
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
    for (let s = 0; s < 4; s++) {
      x += (Math.random() - 0.5) * 22;
      y += (Math.random() - 0.5) * 22;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function render() {
  Engine.renderWithFog(ctx, CANVAS_W, CANVAS_H, state.player, FOG_RADIUS, () => {
    drawFloors();
    drawMist();
    drawWallBlock();
    drawTorches();
    drawNumerals();
    drawTiles();
    drawEscapeOrb();
    drawPlayer();
    drawElectrify();
  });
}

Engine.startLoop(update, render);
