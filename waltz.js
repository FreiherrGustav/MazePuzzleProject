// The Waltz -- a fifth visit to the Waiting Room (index.html?return=5), where
// everything the earlier visits taught is the wrong thing to do. Holding still
// still opens the right wall, but that way only leads back here, and each
// return costs more: a longer wait, a smaller light. Searching the walls opens
// more ways that go nowhere. Fidgeting starts the music over.
//
// The way out is to stop trying: with a way open, touch nothing for a minute.
// The left wall opens.
//
// Uses game.js's own state, input, canvas and geometry; game.js only calls
// Waltz.update and Waltz.draw.
"use strict";

const Waltz = (() => {
  const IDLE_BRIGHTEN = 35, IDLE_SOLVE = 60; // seconds of touching nothing
  const BUMPS_UP = 6, BUMPS_DOWN = 12;       // knocks on the wall per false way
  const MASH_COUNT = 10, MASH_WINDOW = 8;    // this many fresh starts in this long
  const WIDE = 950;                          // fog radius that takes in the room
  const VOLUME = 0.6;

  const REMARKS = [
    "Remain calm...",
    "Remain calm...",
    "You seem very determined.",
    "There is no hurry.",
    "Your effort has been noted.",
    "Still trying.",
  ];

  const w = {
    failures: 0, open: { right: false, up: false, down: false, left: false },
    still: 0, idle: 0, clock: 0, starts: [], wasMoving: false,
    bumps: 0, wasBumping: false, flash: 0, text: "", textTime: 9, solved: false,
    fidgeted: false,
  };

  const music = new Audio("Music/" + encodeURIComponent("maze puzzle theme waltz.mp3"));
  music.loop = true;
  music.preload = "auto";
  music.volume = 0;

  function say(text) { w.text = text; w.textTime = 0; }
  say(REMARKS[0]);

  // Anything at all counts as trying.
  const touched = () => { if (!w.solved) w.idle = 0; };
  if (new URLSearchParams(location.search).get("return") === "5" || window.WALTZ_ONLY) {
    window.addEventListener("keydown", touched);
    window.addEventListener("pointerdown", touched);
  }

  function startMusic() {
    const shell = shellBridge();
    if (shell) shell.Music.fadeOutAndStop();
    if (music.paused) music.play().catch(() => {});
  }

  const stillNeeded = () => Math.min(18, STILL_SECONDS + 3 * w.failures);
  const maxFog = () => Math.max(62, MAX_FOG - 14 * w.failures);
  const anyFalseWay = () => w.open.right || w.open.up || w.open.down;

  function floors() {
    const list = { room: MAZE.room };
    if (w.open.right) list.right = MAZE.passage;
    if (w.open.up) list.up = MAZE.passageUp;
    if (w.open.down) list.down = MAZE.passageDown;
    if (w.open.left) list.left = MAZE.passageLeft;
    return list;
  }

  // Through a false way, and back where it began.
  function again() {
    w.failures++;
    Object.assign(state.player, MAZE.start);
    w.open.right = w.open.up = w.open.down = false;
    w.still = w.idle = w.bumps = 0;
    w.starts = [];
    w.flash = 1;
    state.fogRadius = MIN_FOG;
    say(REMARKS[Math.min(w.failures, REMARKS.length - 1)]);
    startMusic();
  }

  function openWay(side) {
    w.open[side] = true;
    SFX.doorUnlock();
  }

  function update(dt) {
    if (state.exiting) { music.volume = Math.max(0, music.volume - dt); return; }
    w.clock += dt;
    w.textTime += dt;
    w.flash = Math.max(0, w.flash - dt);
    if (!music.paused) music.volume = Math.min(VOLUME, music.volume + dt * 0.25);

    const v = input.getMoveVec();
    const moving = v.x !== 0 || v.y !== 0;
    const dx = v.x * MAX_SPEED * dt, dy = v.y * MAX_SPEED * dt;
    const p = state.player;
    const next = Engine.resolveFloor(p.x + dx, p.y + dy, Object.values(floors()), PLAYER_R);
    const bumping = moving && Math.hypot(next.x - p.x, next.y - p.y) < Math.hypot(dx, dy) * 0.5;
    p.x = next.x; p.y = next.y;

    if (!w.solved) {
      if (moving) { w.idle = 0; w.still = 0; } else { w.idle += dt; w.still += dt; }

      // knocking about for another way finds one, of a kind
      if (bumping && !w.wasBumping && w.failures > 0) {
        w.bumps++;
        if (w.bumps === BUMPS_UP && !w.open.up) openWay("up");
        if (w.bumps === BUMPS_DOWN && !w.open.down) openWay("down");
      }
      // and fidgeting starts the dance over
      if (moving && !w.wasMoving) {
        w.starts = w.starts.filter((t) => w.clock - t < MASH_WINDOW).concat(w.clock);
        if (w.starts.length >= MASH_COUNT) {
          w.starts = [];
          state.fogRadius = MIN_FOG;
          w.fidgeted = true;
          say("Sit, if you like.");
          if (!music.paused) { music.currentTime = 0; music.volume = 0; }
        }
      }
      if (!anyFalseWay() && w.still >= stillNeeded()) openWay("right");
      if (anyFalseWay() && w.idle >= IDLE_SOLVE) {
        w.solved = true;
        openWay("left");
        say("There you are.");
      }
    }
    w.wasMoving = moving;
    w.wasBumping = bumping;

    // the light
    const most = maxFog();
    if (w.solved) state.fogRadius += (WIDE - state.fogRadius) * Math.min(1, dt * 2);
    else if (anyFalseWay() && w.idle > IDLE_BRIGHTEN) {
      const f = (w.idle - IDLE_BRIGHTEN) / (IDLE_SOLVE - IDLE_BRIGHTEN);
      state.fogRadius = Math.max(state.fogRadius, most + (WIDE - most) * f * f);
    } else {
      const target = moving ? MIN_FOG : anyFalseWay() ? most : MIN_FOG + (most - MIN_FOG) * Math.min(1, w.still / stillNeeded());
      const rate = moving || target < state.fogRadius ? 6 : 3;
      state.fogRadius += (target - state.fogRadius) * Math.min(1, dt * rate);
    }

    if (w.open.right && p.x >= MAZE.passageExitX) again();
    else if (w.open.up && p.y <= MAZE.passageUpExitY) again();
    else if (w.open.down && p.y >= MAZE.passageDownExitY) again();
    else if (w.open.left && p.x <= MAZE.passageLeftExitX) triggerExit();
  }

  // Someone who has given up already: sitting, back to the open wall.
  function drawSitter() {
    const x = MAZE.start.x - 75, y = MAZE.start.y + 20;
    ctx.save();
    ctx.globalAlpha = 0.6;
    ctx.strokeStyle = ctx.fillStyle = "rgb(150,190,255)";
    ctx.shadowColor = "rgba(150,190,255,0.9)";
    ctx.shadowBlur = 10;
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.beginPath(); ctx.arc(x, y - 12, 5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x, y - 6); ctx.lineTo(x + 2, y + 7);         // back, turned to the right
    ctx.lineTo(x - 11, y - 1); ctx.lineTo(x - 13, y + 9);   // knees drawn up
    ctx.moveTo(x, y - 3); ctx.lineTo(x - 10, y);            // arms round them
    ctx.stroke();
    ctx.restore();
  }

  function draw() {
    Engine.renderWithFog(ctx, CANVAS_W, CANVAS_H, state.player, state.fogRadius, () => {
      Engine.drawFloors(ctx, floors(), { litColor: "#2c3049" });
      if (w.failures >= 3) drawSitter();
      ctx.save();
      ctx.translate(state.player.x, state.player.y);
      Engine.drawPlayerFigure(ctx, state.player, PLAYER_R, {});
      ctx.restore();
    });
    if (w.flash > 0) {
      ctx.save();
      ctx.globalAlpha = w.flash;
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      ctx.restore();
    }
    const a = w.textTime < 1 ? w.textTime : w.textTime < 3.2 ? 1 : 1 - (w.textTime - 3.2);
    if (a > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, a);
      ctx.font = "italic 22px Georgia, 'Times New Roman', serif";
      ctx.fillStyle = "rgba(255,255,255,0.65)";
      ctx.textAlign = "center";
      ctx.fillText(w.text, CANVAS_W / 2, CANVAS_H / 2 - 90);
      ctx.restore();
    }
  }

  return { update, draw, w, music };
})();
