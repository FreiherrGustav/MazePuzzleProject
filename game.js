"use strict";

// ============================================================================
// Constants
// ============================================================================

const PLAYER_R = MAZE.playerR;
const MAX_SPEED = 230;

const FALL_DURATION = 4.5;
const FALL_START_R = 130, FALL_END_R = 6; // shrinks from "close" to "a receding dot"
const FALL_HALO_START = 220, FALL_HALO_END = 20; // the last bit of light, shrinking with the figure
const FALL_ROTATIONS = 2.2; // slow continuous tumble over the whole fall

const MIN_FOG = 40; // "a very small fog effect barely revealing the character" -- first-visit-only
const MAX_FOG = 130; // the project's own baseline FOG_RADIUS -- every mode's "normal" fog level
const STILL_SECONDS = 6;
// The puzzle itself (fog growth + the stillness timer toward the unlock)
// doesn't begin until this long after entering the room. The player can move
// freely meanwhile; it just doesn't count for or against anything. Doesn't
// lengthen STILL_SECONDS -- only delays when the clock may start.
const PUZZLE_START_DELAY = 2;

// Which chapter-end sent the player back here, if any -- read once at load.
// null on the very first visit (title -> fall -> room, unchanged); "2" or
// "3" on a return visit (see shared/engine-core.js's nextLevelHref(),
// which routes level12's and level18's own "Next Trial" here instead of
// straight to level13/level19). Each return mode skips Phase 1/2 entirely
// (no title, no fall -- the player is just here) and runs its own puzzle
// in Phase 3 instead of the original stillness-unlocks-the-passage one.
const RETURN_MODE = new URLSearchParams(location.search).get("return");

const MESSAGE_BY_MODE = { "2": "Listen closely...", "3": "Capture the light...", "4": "Retrace the past..." };
const MESSAGE_TEXT = MESSAGE_BY_MODE[RETURN_MODE] || "Remain calm...";
const MESSAGE_FADE_IN = 1, MESSAGE_HOLD = 2.2, MESSAGE_FADE_OUT = 1;
const MESSAGE_TOTAL = MESSAGE_FADE_IN + MESSAGE_HOLD + MESSAGE_FADE_OUT;

const NEXT_HREF_BY_MODE = { "2": "level13/index.html", "3": "level19/index.html", "4": "level26/index.html", "5": "level33/index.html" };

// ----------------------------------------------------------------------
// Chapter-2 return puzzle ("Listen closely...") tuning.
// ----------------------------------------------------------------------
const SPOT_DWELL_SEC = 1; // how long standing in the hidden 4th-pitch spot takes to unlock the up wall

// ----------------------------------------------------------------------
// Chapter-3 return puzzle ("Capture the light...") tuning.
// ----------------------------------------------------------------------
const FOCUS_MIN = 30; // how tight the fog gets at an end zone, once fully focused
const FOCUS_SHRINK_SEC = 1.1; // roughly how long a full shrink takes, standing still in a zone
const FOCUS_SHRINK_RATE = (MAX_FOG - FOCUS_MIN) / FOCUS_SHRINK_SEC;

// ----------------------------------------------------------------------
// Chapter-4 return puzzle ("Retrace the past...") tuning.
// ----------------------------------------------------------------------
const RECENTER_FLASH_SEC = 0.4; // how long the brief dark pulse takes to fade after being pulled back to center

// ============================================================================
// State
// ============================================================================

const state = {
  phase: "title", // "title" -> "falling" -> "room" (RETURN_MODE skips straight to "room")
  fallTimer: 0,
  player: { x: MAZE.start.x, y: MAZE.start.y },
  stillTimer: 0,
  roomTime: 0, // seconds since entering the room; gates PUZZLE_START_DELAY
  fogRadius: MIN_FOG,
  unlocked: false,
  exiting: false,
  messageTimer: 0,
};

// Return-mode-only fields, added here rather than cluttering the object
// literal above with fields that only ever matter on a return visit.
if (RETURN_MODE === "2") {
  state.spot = pickSpot();
  state.spotDwell = 0;
  state.upUnlocked = false;
} else if (RETURN_MODE === "3") {
  state.upUnlocked = true; // solved on the chapter-2 return visit, already open
  state.sconceRightLit = false;
  state.sconceUpLit = false;
  state.leftUnlocked = false;
  state.focusRadius = MAX_FOG;
} else if (RETURN_MODE === "4") {
  state.upUnlocked = true; // solved on the chapter-2 return visit, already open
  state.leftUnlocked = true; // solved on the chapter-3 return visit, already open
  state.downUnlocked = false;
  state.retraced = { right: false, up: false, left: false };
  state.recenterFlash = 0;
}

let canvas = null, ctx = null;
let input = null;
let introMusicAudio = null;

// Tried immediately at page load (below) so the music is already playing
// by the time the player sees the title -- guarded on the audio element's
// own .paused state (not a boolean flag) so the click-to-begin path
// (beginSequence) can safely call this again as a real fallback: most
// browsers silently block the load-time autoplay attempt for lacking a
// user gesture, leaving the element still paused, and a flag-only guard
// would wrongly treat that blocked attempt as "already started" and skip
// the retry that the click gesture makes possible. First-visit only --
// a return visit has no title/fall beat for this theme to score.
function startIntroMusic() {
  if (introMusicAudio && !introMusicAudio.paused) return;
  introMusicAudio = SFX.introMusic();
  fadeAudioTo(introMusicAudio, 0.55, 1.5);
}

// ============================================================================
// Phase 1 -- Title. Plain HTML/CSS, no canvas yet (see style.css's own
// comment on why: engine-core.js's polish pass auto-injects a title card
// the instant it finds a canvas#game, which would fight this page's own
// gesture-gated title beat -- not creating the canvas until Phase 2 sidesteps
// that entirely, no changes to the shared file needed).
// ============================================================================

const titleScreen = document.getElementById("titleScreen");

// A single shared guard, not just each listener's own {once:true} -- those
// only stop that ONE event type from re-firing this function, but the
// OTHER listener (pointerdown vs keydown) is still armed independently.
// A player who clicks to start, then presses an arrow key partway through
// the fall (very natural -- it looks like gameplay, they're reaching for
// movement) would otherwise re-trigger the whole sequence from scratch:
// a second pulse, a second startFalling()/createCanvas() call resetting
// state.phase mid-fall, a second intro-music instance overlapping the
// first -- exactly the "loading twice" symptom this guard prevents.
let sequenceStarted = false;
function beginSequence() {
  if (sequenceStarted) return;
  sequenceStarted = true;
  SFX.pulse();
  startIntroMusic();
  titleScreen.classList.add("title-hidden");
  setTimeout(startFalling, 1600);
}

// ============================================================================
// Phase 2 -- The fall.
// ============================================================================

function createCanvas() {
  canvas = document.createElement("canvas");
  canvas.id = "game";
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  document.getElementById("app").appendChild(canvas);
  ctx = canvas.getContext("2d");
  // Double rAF so the initial opacity:0 actually paints before the
  // transition target changes -- same technique ambient-fragments.js's
  // own mount() uses, for the same reason.
  requestAnimationFrame(() => {
    requestAnimationFrame(() => canvas.classList.add("canvas-visible"));
  });
}

function fadeAudioTo(audio, target, seconds) {
  const start = audio.volume, t0 = performance.now();
  (function step() {
    const t = Math.min(1, (performance.now() - t0) / (seconds * 1000));
    audio.volume = start + (target - start) * t;
    if (t < 1) requestAnimationFrame(step);
  })();
}

function startFalling() {
  state.phase = "falling";
  state.fallTimer = 0;
  createCanvas();
}

function updateFalling(dt) {
  state.fallTimer += dt;
  if (state.fallTimer >= FALL_DURATION) startRoom();
}

function drawFalling() {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  const t = Math.min(1, state.fallTimer / FALL_DURATION);
  const eased = t * t; // ease-in -- starts slow, accelerates, like an actual fall
  const r = FALL_START_R + (FALL_END_R - FALL_START_R) * eased;
  const haloR = FALL_HALO_START + (FALL_HALO_END - FALL_HALO_START) * eased;
  const cx = CANVAS_W / 2, cy = CANVAS_H / 2 - 20 + eased * 90; // slight downward drift alongside the shrink

  // A soft receding halo behind the figure -- the same radial-gradient
  // technique renderWithFog's own torch-carried fog already uses, so this
  // reads as "the last bit of light," not a new visual language the
  // player hasn't seen yet by the time they actually reach level1.
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, haloR);
  grad.addColorStop(0, "rgba(200,210,255,0.18)");
  grad.addColorStop(1, "rgba(200,210,255,0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, haloR, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(t * Math.PI * 2 * FALL_ROTATIONS);
  ctx.globalAlpha = Math.max(0, 1 - Math.max(0, t - 0.85) / 0.15); // fades out over the last 15% rather than cutting off mid-shrink
  Engine.drawPlayerFigure(ctx, { x: 0, y: 0 }, r, {});
  ctx.restore();
}

// ============================================================================
// Phase 3 -- The room. First-visit puzzle below; return-visit puzzles
// (chapter 2's "Listen closely...", chapter 3's "Capture the light...")
// follow in their own sections further down.
// ============================================================================

function startRoom() {
  state.phase = "room";
  input = Engine.initInput();
  // No canvas fade here -- the player's x/y are already correct from
  // state init and never touched during the fall, so there's nothing to
  // disguise a jump for. An earlier version faded the canvas out then
  // immediately back in (a 550ms hide inside a 900ms CSS transition,
  // reversed before it finished), which visibly dipped the whole screen
  // toward transparent and back right as this same moment starts the
  // "Remain calm..." message's own fade-in -- reading as an unwanted
  // dark blink. The room's own reveal is the tiny starting fog radius
  // growing over STILL_SECONDS; that's the only "arrival" effect needed.
}

// A return visit skips straight here: no title, no fall. The title screen
// is hidden with a hard display:none (not the "title-hidden" class, which
// only fades -- for a fraction of a second the un-faded title would
// otherwise flash on screen behind the canvas before that transition
// finished, since it starts at opacity:1 by default).
function startReturnRoom() {
  titleScreen.style.display = "none";
  createCanvas();
  state.phase = "room";
  input = Engine.initInput();
}

function currentFloors() {
  const list = { room: MAZE.room };
  if (state.unlocked) list.passage = MAZE.passage;
  return list;
}

function unlockPassage() {
  state.unlocked = true;
  state.fogRadius = MAX_FOG;
  SFX.doorUnlock();
}

// Grows in exact lockstep with the 5s stillness timer (predictable,
// reads as "slowly expands"); shrinks back with a quick exponential pull
// toward the minimum the instant the player moves (reads as "reduces back
// down promptly," not a slow fade) -- one function, two rates, rather
// than two separate mechanisms.
function updateFog(dt, isMoving) {
  if (state.unlocked) return;
  state.roomTime += dt;
  if (state.roomTime < PUZZLE_START_DELAY) {
    state.stillTimer = 0;
    state.fogRadius = MIN_FOG;
    return;
  }
  if (isMoving) {
    state.stillTimer = 0;
    state.fogRadius += (MIN_FOG - state.fogRadius) * Math.min(1, dt * 8);
  } else {
    state.stillTimer = Math.min(STILL_SECONDS, state.stillTimer + dt);
    state.fogRadius = MIN_FOG + (MAX_FOG - MIN_FOG) * (state.stillTimer / STILL_SECONDS);
    if (state.stillTimer >= STILL_SECONDS) unlockPassage();
  }
}

// Stashes the intro theme's own current position so level1's page can pick
// a fresh copy of it up from exactly here -- mirrors engine-core.js's own
// stashVictoryContinuation()/VICTORY_RESUME_KEY shape, just written
// directly (this page deliberately doesn't load shared/music.js -- see the
// file-level comment in audio.js) rather than through a shared helper.
// See shared/music.js's own INTRO_RESUME_KEY/beginIntroHandoff(), which
// reads this the instant level1 calls Music.start(). Never delays the
// navigation itself. A no-op on a return visit -- introMusicAudio is never
// started there, so the existing paused/ended guard already covers it.
const INTRO_RESUME_KEY = "sf_intro_resume_v1";
function stashIntroContinuation() {
  if (shellBridge()) return; // inside play.html the intro element itself continues -- nothing to stash
  if (!introMusicAudio || introMusicAudio.paused || introMusicAudio.ended) return;
  try {
    sessionStorage.setItem(INTRO_RESUME_KEY, JSON.stringify({ elapsed: introMusicAudio.currentTime }));
  } catch (e) {
    // sessionStorage unavailable -- level1 just starts its ambient score normally, no continuation
  }
}

function triggerExit() {
  if (state.exiting) return;
  state.exiting = true;
  canvas.classList.remove("canvas-visible");
  stashIntroContinuation();
  const href = RETURN_MODE ? NEXT_HREF_BY_MODE[RETURN_MODE] : "level1/index.html";
  setTimeout(() => { location.href = href; }, 550);
}

function updateRoom(dt) {
  if (state.exiting) return;

  if (state.messageTimer < MESSAGE_TOTAL) state.messageTimer += dt;

  const useVec = input.getMoveVec();
  const isMoving = useVec.x !== 0 || useVec.y !== 0;
  const desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  const desiredY = state.player.y + useVec.y * MAX_SPEED * dt;
  const resolved = Engine.resolveFloor(desiredX, desiredY, Object.values(currentFloors()), PLAYER_R);
  state.player.x = resolved.x; state.player.y = resolved.y;

  updateFog(dt, isMoving);

  if (state.unlocked && state.player.x >= MAZE.passageExitX) triggerExit();
}

function drawMessage() {
  if (state.messageTimer <= 0 || state.messageTimer >= MESSAGE_TOTAL) return;
  let alpha;
  if (state.messageTimer < MESSAGE_FADE_IN) alpha = state.messageTimer / MESSAGE_FADE_IN;
  else if (state.messageTimer < MESSAGE_FADE_IN + MESSAGE_HOLD) alpha = 1;
  else alpha = 1 - (state.messageTimer - MESSAGE_FADE_IN - MESSAGE_HOLD) / MESSAGE_FADE_OUT;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.font = "italic 22px Georgia, 'Times New Roman', serif";
  ctx.fillStyle = "rgba(255,255,255,0.65)";
  ctx.textAlign = "center";
  ctx.fillText(MESSAGE_TEXT, CANVAS_W / 2, CANVAS_H / 2 - 90);
  ctx.restore();
}

function drawRoom() {
  Engine.renderWithFog(ctx, CANVAS_W, CANVAS_H, state.player, state.fogRadius, () => {
    Engine.drawFloors(ctx, currentFloors(), { litColor: "#2c3049" });
    ctx.save();
    ctx.translate(state.player.x, state.player.y);
    Engine.drawPlayerFigure(ctx, state.player, PLAYER_R, {});
    ctx.restore();
  });
  // Drawn after (outside) the fog wrapper -- the message is meant to be
  // read, so it's never dimmed/hidden by the deliberately tiny starting
  // fog radius.
  drawMessage();
}

// ============================================================================
// Return visits -- shared geometry helper. The right corridor (chapter 1's
// own unlock) is included unconditionally: on any return visit it's already
// open, cosmetically permanent, but simply has no exit trigger tied to it
// any more (see updateRoom's original triggerExit call, absent from both
// return-mode update functions below) -- walking into it just runs out at
// its own far rect edge, exactly the "open but unpassable at its end" the
// spec asks for, for free, from Engine.resolveFloor's ordinary floor-rect
// collision.
// ============================================================================

function currentFloorsReturn() {
  const list = { room: MAZE.room, passageRight: MAZE.passage };
  if (state.upUnlocked) list.passageUp = MAZE.passageUp;
  if (state.leftUnlocked) list.passageLeft = MAZE.passageLeft;
  if (state.downUnlocked) list.passageDown = MAZE.passageDown;
  return list;
}

// ============================================================================
// Chapter-2 return puzzle -- "Listen closely...". Three ambient tones (one
// per still-unopened wall) mixed by proximity, plus a hidden 4th-pitch spot
// (a major 7th above the tones' shared root) at a random point each visit;
// standing in it for SPOT_DWELL_SEC unlocks the up wall.
// ============================================================================

// Rejection-samples within SPOT_AREA against MAZE.spotMinCenterDist (see
// maze-data.js's own comment) so the spot never lands near the room's
// center, where a player naturally lingers while getting their bearings.
// Comfortably succeeds within a handful of tries given the room's own
// proportions -- the hard cap is just insurance against an unlucky streak,
// never expected to actually bind.
function pickSpot() {
  const area = MAZE.spotArea;
  for (let i = 0; i < 30; i++) {
    const p = { x: area.x + Math.random() * area.w, y: area.y + Math.random() * area.h };
    if (Math.hypot(p.x - MAZE.start.x, p.y - MAZE.start.y) >= MAZE.spotMinCenterDist) return p;
  }
  return { x: area.x, y: area.y }; // exceedingly unlikely fallback -- a corner of the spawn area
}

// `power` shapes how the falloff reaches 0 at `radius`: the three wall
// tones use TONE_FALLOFF_POWER (>1, curved) so standing right at one
// wall's own anchor reads as "basically only that wall," with only a
// comparatively small halo around each anchor staying loud -- the wide
// overlap the room's center still gets comes from being within that halo
// of two or three anchors at once, not from a shallow falloff reaching
// everywhere equally. The spot tone (see updateRoomCh2 below) instead
// passes power 1 -- a plain, even, linear dissipation across its own much
// wider SPOT_AUDIO_RADIUS, deliberately NOT curved, so there's no sudden
// "blip" anywhere in its range to give its position away -- just a
// gradient that keeps changing however far you already are.
const TONE_FALLOFF_POWER = 3;
function proximityVolume(dist, radius, power) {
  return Math.pow(Math.max(0, 1 - dist / radius), power || 1);
}

function unlockUp() {
  state.upUnlocked = true;
  SFX.doorUnlock();
}

function updateRoomCh2(dt) {
  if (state.exiting) return;
  if (state.messageTimer < MESSAGE_TOTAL) state.messageTimer += dt;

  const useVec = input.getMoveVec();
  const desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  const desiredY = state.player.y + useVec.y * MAX_SPEED * dt;
  const resolved = Engine.resolveFloor(desiredX, desiredY, Object.values(currentFloorsReturn()), PLAYER_R);
  state.player.x = resolved.x; state.player.y = resolved.y;

  const p = state.player;
  SFX.setToneVolume("up", proximityVolume(Math.hypot(p.x - MAZE.toneAnchorUp.x, p.y - MAZE.toneAnchorUp.y), MAZE.toneRadius, TONE_FALLOFF_POWER));
  SFX.setToneVolume("left", proximityVolume(Math.hypot(p.x - MAZE.toneAnchorLeft.x, p.y - MAZE.toneAnchorLeft.y), MAZE.toneRadius, TONE_FALLOFF_POWER));
  SFX.setToneVolume("down", proximityVolume(Math.hypot(p.x - MAZE.toneAnchorDown.x, p.y - MAZE.toneAnchorDown.y), MAZE.toneRadius, TONE_FALLOFF_POWER));

  if (!state.upUnlocked) {
    // Audible range is the wide, even, linear one (SPOT_AUDIO_RADIUS,
    // power 1 -- no "blip," see proximityVolume's own comment); the
    // UNLOCK condition below still checks the small, hard-edged
    // SPOT_RADIUS hitbox -- finding the spot by ear only gets you close,
    // the last few steps and the 1s dwell are still a real find.
    const spotDist = Math.hypot(p.x - state.spot.x, p.y - state.spot.y);
    SFX.setToneVolume("spot", proximityVolume(spotDist, MAZE.spotAudioRadius));
    if (spotDist < MAZE.spotRadius) {
      state.spotDwell += dt;
      if (state.spotDwell >= SPOT_DWELL_SEC) unlockUp();
    } else {
      state.spotDwell = 0;
    }
  }

  if (state.upUnlocked && state.player.y <= MAZE.passageUpExitY) triggerExit();
}

function drawRoomCh2() {
  Engine.renderWithFog(ctx, CANVAS_W, CANVAS_H, state.player, MAX_FOG, () => {
    Engine.drawFloors(ctx, currentFloorsReturn(), { litColor: "#2c3049" });
    ctx.save();
    ctx.translate(state.player.x, state.player.y);
    Engine.drawPlayerFigure(ctx, state.player, PLAYER_R, {});
    ctx.restore();
  });
  drawMessage();
}

// ============================================================================
// Chapter-3 return puzzle -- "Capture the light...". Right and up corridors
// are both already open (dead ends); standing still at either one's far tip
// narrows the fog down to FOCUS_MIN, revealing a sconce that's otherwise
// completely undrawn (not just dim -- literally never rendered) anywhere
// else. Lighting both unlocks the left wall.
// ============================================================================

function pointInRect(px, py, r) {
  return px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
}

function currentEndZone() {
  if (pointInRect(state.player.x, state.player.y, MAZE.endZoneRight)) return "right";
  if (pointInRect(state.player.x, state.player.y, MAZE.endZoneUp)) return "up";
  return null;
}

function lightSconce(key) {
  if (key === "right" && !state.sconceRightLit) { state.sconceRightLit = true; SFX.sconceChime(); }
  else if (key === "up" && !state.sconceUpLit) { state.sconceUpLit = true; SFX.sconceChime(); }
  if (state.sconceRightLit && state.sconceUpLit && !state.leftUnlocked) {
    state.leftUnlocked = true;
    SFX.doorUnlock();
  }
}

// Shrinks toward FOCUS_MIN, steadily, while stationary inside an end zone;
// springs back toward the MAX_FOG baseline (same quick exponential pull
// updateFog's own shrink-back above uses) the instant either condition
// stops holding. Firing lightSconce() off the radius itself reaching
// FOCUS_MIN (rather than a separate dwell timer) keeps "how close are you"
// and "have you stood still long enough" the same single number.
function updateFocus(dt, isMoving) {
  const zone = currentEndZone();
  if (!isMoving && zone) {
    state.focusRadius = Math.max(FOCUS_MIN, state.focusRadius - dt * FOCUS_SHRINK_RATE);
    if (state.focusRadius <= FOCUS_MIN + 0.5) lightSconce(zone);
  } else {
    state.focusRadius += (MAX_FOG - state.focusRadius) * Math.min(1, dt * 8);
  }
}

function updateRoomCh3(dt) {
  if (state.exiting) return;
  if (state.messageTimer < MESSAGE_TOTAL) state.messageTimer += dt;

  const useVec = input.getMoveVec();
  const isMoving = useVec.x !== 0 || useVec.y !== 0;
  const desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  const desiredY = state.player.y + useVec.y * MAX_SPEED * dt;
  const resolved = Engine.resolveFloor(desiredX, desiredY, Object.values(currentFloorsReturn()), PLAYER_R);
  state.player.x = resolved.x; state.player.y = resolved.y;

  updateFocus(dt, isMoving);

  if (state.leftUnlocked && state.player.x <= MAZE.passageLeftExitX) triggerExit();
}

function drawSconce(pos, lit, revealAmount) {
  const alpha = lit ? 0.9 : 0.9 * revealAmount;
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  const grad = ctx.createRadialGradient(pos.x, pos.y, 0, pos.x, pos.y, 22);
  grad.addColorStop(0, "rgba(255,200,120,0.9)");
  grad.addColorStop(1, "rgba(255,200,120,0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(pos.x, pos.y, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(255,220,160,0.95)";
  ctx.beginPath();
  ctx.arc(pos.x, pos.y, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawRoomCh3() {
  const zone = currentEndZone();
  const revealAmount = Math.max(0, Math.min(1, (MAX_FOG - state.focusRadius) / (MAX_FOG - FOCUS_MIN)));
  Engine.renderWithFog(ctx, CANVAS_W, CANVAS_H, state.player, state.focusRadius, () => {
    Engine.drawFloors(ctx, currentFloorsReturn(), { litColor: "#2c3049" });
    // Undrawn entirely unless lit already or the player is standing in
    // that exact corridor right now -- "completely invisible unless you
    // enter that corridor," not just dim.
    if (state.sconceRightLit || zone === "right") drawSconce(MAZE.sconceRight, state.sconceRightLit, revealAmount);
    if (state.sconceUpLit || zone === "up") drawSconce(MAZE.sconceUp, state.sconceUpLit, revealAmount);
    ctx.save();
    ctx.translate(state.player.x, state.player.y);
    Engine.drawPlayerFigure(ctx, state.player, PLAYER_R, {});
    ctx.restore();
  });
  drawMessage();
}

// ============================================================================
// Chapter-4 return puzzle -- "Retrace the past...". All three earlier
// corridors (right, up, left) are already open, but none of them lead
// anywhere any more: walking far enough into any one of them just pulls
// the player back to the room's center, the same brief dark pulse every
// time. The bottom wall unlocks once all three have been retraced at
// least once this visit -- a genuine wrong turn afterward (walking an
// already-retraced corridor again) is harmless, just another pulse back.
// ============================================================================

function allRetraced() {
  return state.retraced.right && state.retraced.up && state.retraced.left;
}

function recenterFrom(key) {
  if (!state.retraced[key]) {
    state.retraced[key] = true;
    if (allRetraced() && !state.downUnlocked) {
      state.downUnlocked = true;
      SFX.doorUnlock();
    }
  }
  state.player.x = MAZE.start.x;
  state.player.y = MAZE.start.y;
  state.recenterFlash = 1;
  SFX.pulse();
}

function updateRoomCh4(dt) {
  if (state.exiting) return;
  if (state.messageTimer < MESSAGE_TOTAL) state.messageTimer += dt;

  const useVec = input.getMoveVec();
  const desiredX = state.player.x + useVec.x * MAX_SPEED * dt;
  const desiredY = state.player.y + useVec.y * MAX_SPEED * dt;
  const resolved = Engine.resolveFloor(desiredX, desiredY, Object.values(currentFloorsReturn()), PLAYER_R);
  state.player.x = resolved.x; state.player.y = resolved.y;

  if (state.recenterFlash > 0) state.recenterFlash = Math.max(0, state.recenterFlash - dt / RECENTER_FLASH_SEC);

  // Reuses the exact same exit-trigger thresholds the earlier chapters'
  // own real exits used -- crossing any of them here just recenters
  // instead of navigating away, since no triggerExit() call is tied to
  // them once RETURN_MODE is "4".
  if (state.player.x >= MAZE.passageExitX) recenterFrom("right");
  else if (state.player.y <= MAZE.passageUpExitY) recenterFrom("up");
  else if (state.player.x <= MAZE.passageLeftExitX) recenterFrom("left");

  if (state.downUnlocked && state.player.y >= MAZE.passageDownExitY) triggerExit();
}

function drawRoomCh4() {
  Engine.renderWithFog(ctx, CANVAS_W, CANVAS_H, state.player, MAX_FOG, () => {
    Engine.drawFloors(ctx, currentFloorsReturn(), { litColor: "#2c3049" });
    ctx.save();
    ctx.translate(state.player.x, state.player.y);
    Engine.drawPlayerFigure(ctx, state.player, PLAYER_R, {});
    ctx.restore();
  });
  // A brief dark pulse layered over the whole scene, outside the fog
  // wrapper -- reads as "you were just pulled back," not a lighting
  // change within the room itself.
  if (state.recenterFlash > 0) {
    ctx.save();
    ctx.globalAlpha = state.recenterFlash * 0.8;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.restore();
  }
  drawMessage();
}

// ============================================================================
// Boot -- first visit runs the original title/fall/room sequence; a return
// visit (RETURN_MODE set) skips straight into its own room puzzle.
// ============================================================================

function unlockToneAudio() { SFX.startTones(); }

if (RETURN_MODE) {
  window.addEventListener("pointerdown", unlockToneAudio, { once: true });
  window.addEventListener("keydown", unlockToneAudio, { once: true });
  startReturnRoom();
} else {
  window.addEventListener("pointerdown", beginSequence, { once: true });
  window.addEventListener("keydown", beginSequence, { once: true });
  startIntroMusic();
}

// ============================================================================
// Loop
// ============================================================================

function update(dt) {
  if (state.phase === "falling") { updateFalling(dt); return; }
  if (state.phase !== "room") return;
  if (RETURN_MODE === "2") updateRoomCh2(dt);
  else if (RETURN_MODE === "3") updateRoomCh3(dt);
  else if (RETURN_MODE === "4") updateRoomCh4(dt);
  else if (RETURN_MODE === "5") Waltz.update(dt); // see waltz.js
  else updateRoom(dt);
}

function render() {
  if (state.phase === "falling") { drawFalling(); return; }
  if (state.phase !== "room") return;
  if (RETURN_MODE === "2") drawRoomCh2();
  else if (RETURN_MODE === "3") drawRoomCh3();
  else if (RETURN_MODE === "4") drawRoomCh4();
  else if (RETURN_MODE === "5") Waltz.draw();
  else drawRoom();
}

Engine.startLoop(update, render);
