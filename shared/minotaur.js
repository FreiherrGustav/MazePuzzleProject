"use strict";
// Minotaur — a reusable "patrolling NPC" hazard, sibling to shared/tiger-trap.js
// but deliberately non-lethal in the chase sense: it never hunts the player
// down, it just paces a fixed patrol loop, "notices" the player after
// they've lingered in its room for a beat (triggering a one-shot hello
// line), and periodically speaks one of its flavor phrases while the player
// is still around -- any phrase, repeats allowed (just never the same one
// twice in a row), on a random 8-20s interval. Its BODY is solid, though:
// the player can't walk through it, and bumping into it more than once
// triggers a random "annoyed" line. Loaded like tiger-trap.js: a plain
// <script>, exposed as a global `Minotaur`. A level opts in by:
//   1. Loading this script (after engine-core.js).
//   2. Calling Minotaur.preload() once at boot, alongside its own SFX unlock.
//   3. Calling Minotaur.spawn(waypoints, opts) once per room that has one —
//      `waypoints` is the patrol loop (array of {x,y}, visited in order,
//      looping back to the first after the last).
//   4. Every frame the player is in that room, calling
//      Minotaur.update(m, dt, floors, opts) — opts.playerPresent (bool)
//      drives the "notices you" delay (opts.noticeDelay, default 3s); once
//      noticed, a random phrase plays every 8-20s (never the same one back
//      to back) for as long as the player stays present.
//   5. Every frame, calling Minotaur.resolveSolid(m, x, y, playerR) with
//      the player's own desired position (after Engine.resolveFloor) and
//      using its returned {x,y} instead -- pushes the player out if
//      they've walked into its body, same technique level 25's own
//      resolveStatueObstacles() uses for its statues. The first bump is
//      silent; the second and every one after plays a random "annoyed"
//      line (edge-triggered off actually-touching, not held down).
//   6. Calling Minotaur.draw(ctx, m) in the render pass.
// The real reference art (minotaur.png, project root) is drawn directly via
// drawImage rather than pixel-extracted like Tiger's sprite — it's already a
// finished illustration, not a blocky pixel-art source, so there's no
// silhouette to re-derive. "Animate the walking" here means a walk-cycle
// bob + a slight forward lean, the same shape every single-image sprite in
// this project uses when it needs to imply motion without frame-by-frame art.

const Minotaur = (() => {
  const SOUND_DIR = "../Sounds/";
  const IMAGE_PATH = "../minotaur.png";

  // Filenames copied byte-for-byte from disk, typos and all (see shared/
  // engine-core.js's own convention for why: encodeURIComponent + an exact
  // copy is what actually loads, "fixing" the typo 404s).
  const HELLO_FILE = "Minotaur hello..mp3";
  const GOODBYE_FILE = "Minotaur goodbye.mp3";
  const ESCAPE_CUE_FILE = "Minotaur escape cue.mp3";
  const PHRASE_FILES = [
    "Minoatur phrase 1.mp3",
    "Minotaur phrase 2.mp3",
    "MInotuar phrase 3.mp3",
  ];
  const ANNOYED_FILES = [
    "Minotaur annoyed 1.mp3",
    "Minotaur annoyed 2.mp3",
    "Minotaur annoyed 3.mp3",
  ];

  const PHRASE_MIN_INTERVAL = 8;  // seconds -- periodic chatter while noticed
  const PHRASE_MAX_INTERVAL = 20;
  const VOLUME = 1.0; // plain <audio> elements cap at 1.0 -- already at the ceiling

  let image = null;
  let helloAudio = null, goodbyeAudio = null, escapeAudio = null;
  let phraseAudios = null, annoyedAudios = null;

  function preload() {
    if (image) return;
    image = new Image();
    image.src = IMAGE_PATH;
    helloAudio = new Audio(SOUND_DIR + encodeURIComponent(HELLO_FILE));
    goodbyeAudio = new Audio(SOUND_DIR + encodeURIComponent(GOODBYE_FILE));
    escapeAudio = new Audio(SOUND_DIR + encodeURIComponent(ESCAPE_CUE_FILE));
    phraseAudios = PHRASE_FILES.map((n) => new Audio(SOUND_DIR + encodeURIComponent(n)));
    annoyedAudios = ANNOYED_FILES.map((n) => new Audio(SOUND_DIR + encodeURIComponent(n)));
    [helloAudio, goodbyeAudio, escapeAudio, ...phraseAudios, ...annoyedAudios].forEach((a) => { a.preload = "auto"; });
  }

  function playClip(audio) {
    if (!audio) return;
    const node = audio.cloneNode();
    node.volume = VOLUME;
    node.play().catch(() => {});
  }
  function playHello() { playClip(helloAudio); }
  function playGoodbye() { playClip(goodbyeAudio); }
  function playEscapeCue() { playClip(escapeAudio); }
  function randomInterval() { return PHRASE_MIN_INTERVAL + Math.random() * (PHRASE_MAX_INTERVAL - PHRASE_MIN_INTERVAL); }

  // ==========================================================================
  // Patrol state + movement
  // ==========================================================================

  const DEFAULT_R = 30;
  const DEFAULT_SPEED = 55; // deliberately slower than the player -- this is ambiance, not a threat
  const WAYPOINT_ARRIVE_DIST = 6;
  const WALK_CYCLE_RATE = 5;

  function spawn(waypoints, opts) {
    opts = opts || {};
    return {
      waypoints,
      wpIndex: 0,
      x: waypoints[0].x, y: waypoints[0].y,
      r: opts.r || DEFAULT_R,
      speed: opts.speed || DEFAULT_SPEED,
      facing: 0,
      walkPhase: 0,
      moving: false,
      noticed: false,
      noticeTimer: 0,
      lastPhraseIdx: -1,
      phraseTimer: randomInterval(), // periodic while noticed -- see update()
      bumpCount: 0,
      touchingPlayer: false,
    };
  }

  // Resets a minotaur back to its patrol start and clears everything it's
  // said/bumped -- called on a level restart alongside every other hazard's
  // own reset, so a fresh life gets a fresh "first encounter."
  function reset(m) {
    m.x = m.waypoints[0].x; m.y = m.waypoints[0].y;
    m.wpIndex = 0;
    m.moving = false;
    m.noticed = false;
    m.noticeTimer = 0;
    m.lastPhraseIdx = -1;
    m.phraseTimer = randomInterval();
    m.bumpCount = 0;
    m.touchingPlayer = false;
  }

  // opts.playerPresent: is the player currently in this minotaur's own room.
  // opts.noticeDelay: seconds of presence before the one-shot hello fires.
  function update(m, dt, floors, opts) {
    opts = opts || {};

    // Patrol motion runs regardless of whether the player is present --
    // it's pacing the room on its own schedule either way.
    const wp = m.waypoints[m.wpIndex];
    const dx = wp.x - m.x, dy = wp.y - m.y;
    const dist = Math.hypot(dx, dy);
    if (dist < WAYPOINT_ARRIVE_DIST) {
      m.wpIndex = (m.wpIndex + 1) % m.waypoints.length;
      m.moving = false;
    } else {
      const vx = (dx / dist) * m.speed, vy = (dy / dist) * m.speed;
      m.facing = Math.atan2(dy, dx);
      m.walkPhase += dt * WALK_CYCLE_RATE;
      const resolved = Engine.resolveFloor(m.x + vx * dt, m.y + vy * dt, floors, m.r);
      m.x = resolved.x; m.y = resolved.y;
      m.moving = true;
    }

    if (opts.playerPresent) {
      if (!m.noticed) {
        m.noticeTimer += dt;
        if (m.noticeTimer >= (opts.noticeDelay || 3)) {
          m.noticed = true;
          playHello();
        }
      } else {
        m.phraseTimer -= dt;
        if (m.phraseTimer <= 0) {
          // Any phrase, repeats allowed across the whole visit -- just
          // never the exact same one twice in a row, so back-to-back
          // lines still feel varied.
          let idx = Math.floor(Math.random() * phraseAudios.length);
          if (phraseAudios.length > 1 && idx === m.lastPhraseIdx) {
            idx = (idx + 1) % phraseAudios.length;
          }
          m.lastPhraseIdx = idx;
          playClip(phraseAudios[idx]);
          m.phraseTimer = randomInterval();
        }
      }
    } else {
      m.noticeTimer = 0;
    }
  }

  // ==========================================================================
  // Solid body — pushes the player out on overlap (same technique as level
  // 25's own resolveStatueObstacles), and fires a random "annoyed" line on
  // every contact after the first (edge-triggered off actually touching,
  // not held down, so leaning against it doesn't spam the line every frame).
  // ==========================================================================

  function resolveSolid(m, x, y, playerR) {
    const dx = x - m.x, dy = y - m.y;
    const dist = Math.hypot(dx, dy);
    const minDist = m.r + playerR;
    let outX = x, outY = y;
    const touching = dist < minDist;
    if (touching) {
      if (dist < 0.01) { outX = m.x; outY = m.y - minDist; }
      else { const push = minDist / dist; outX = m.x + dx * push; outY = m.y + dy * push; }
    }
    if (touching && !m.touchingPlayer) {
      m.bumpCount += 1;
      if (m.bumpCount > 1) playClip(annoyedAudios[Math.floor(Math.random() * annoyedAudios.length)]);
    }
    m.touchingPlayer = touching;
    return { x: outX, y: outY };
  }

  // ==========================================================================
  // Draw — the real reference illustration (background flood-filled to
  // transparent, see scripts/make_minotaur_transparent.py), mirrored to
  // face its direction of travel, with a walk-cycle bob + slight forward
  // lean on the whole figure. The legs are isolated as two SEPARATE crops
  // (a horizontal cut alone just shears the whole leg band as one unit,
  // which doesn't read as walking) -- below LEG_ROW_FRACTION, where the
  // source splits cleanly into two disconnected leg columns, a second cut
  // at LEG_SPLIT_X_FRACTION (the gap between them) isolates a left-leg
  // crop and a right-leg crop, each lifted independently in antiphase for
  // an alternating stride, the same "one real reference image, no
  // swappable pose set" approach shared/tiger-trap.js's draw() uses for
  // its own leg band, just carried one step further here.
  // ==========================================================================

  // Both fractions found by scanning the (now-transparent) source: the row
  // where the silhouette splits from one connected blob (torso, with the
  // held axe overlapping it above) into two separate leg columns, and the
  // x position of the gap between those two columns once split (sampled
  // across several rows in that band -- the gap drifts slightly since the
  // pose isn't perfectly symmetric, this is the stable midpoint).
  const LEG_ROW_FRACTION = 0.842;
  const LEG_SPLIT_X_FRACTION = 0.647;
  const LEG_LIFT_FACTOR = 0.05;       // fraction of drawn size, vertical "step" height
  const LEG_SIDE_SHIFT_FACTOR = 0.02; // fraction of drawn size, small forward/back sway

  function draw(ctx, m) {
    const size = m.r * 3.6; // the source art has generous internal padding
    const bob = m.moving ? Math.sin(m.walkPhase) * m.r * 0.12 : 0;
    const lean = m.moving ? Math.sin(m.walkPhase) * 0.05 : 0;

    ctx.save();
    ctx.translate(m.x, m.y + bob);
    const facingLeft = Math.cos(m.facing || 0) < -0.001;
    if (facingLeft) ctx.scale(-1, 1);
    ctx.rotate(lean);

    if (image && image.complete && image.naturalWidth > 0) {
      const iw = image.naturalWidth, ih = image.naturalHeight;
      const legSrcY = ih * LEG_ROW_FRACTION;
      const splitSrcX = iw * LEG_SPLIT_X_FRACTION;
      const upperSrcH = legSrcY, lowerSrcH = ih - legSrcY;
      const leftLegSrcW = splitSrcX, rightLegSrcW = iw - splitSrcX;
      const drawX = -size / 2, drawY = -size * 0.62;
      const upperDrawH = size * (upperSrcH / ih), lowerDrawH = size * (lowerSrcH / ih);
      const leftLegDrawW = size * (leftLegSrcW / iw), rightLegDrawW = size * (rightLegSrcW / iw);
      const legBaseY = drawY + upperDrawH;

      // Torso/head/loincloth/held axe -- one static piece, unaffected by
      // the leg animation (this is also where the two legs still overlap
      // in the source, just above the clean split).
      ctx.drawImage(image, 0, 0, iw, upperSrcH, drawX, drawY, size, upperDrawH);

      let leftLift = 0, rightLift = 0, leftShift = 0, rightShift = 0;
      if (m.moving) {
        // Antiphase: one leg lifts/steps forward while the other plants.
        leftLift = Math.max(0, Math.sin(m.walkPhase)) * size * LEG_LIFT_FACTOR;
        rightLift = Math.max(0, Math.sin(m.walkPhase + Math.PI)) * size * LEG_LIFT_FACTOR;
        leftShift = Math.sin(m.walkPhase) * size * LEG_SIDE_SHIFT_FACTOR;
        rightShift = Math.sin(m.walkPhase + Math.PI) * size * LEG_SIDE_SHIFT_FACTOR;
      }

      ctx.drawImage(
        image, 0, legSrcY, leftLegSrcW, lowerSrcH,
        drawX + leftShift, legBaseY - leftLift, leftLegDrawW, lowerDrawH
      );
      ctx.drawImage(
        image, splitSrcX, legSrcY, rightLegSrcW, lowerSrcH,
        drawX + leftLegDrawW + rightShift, legBaseY - rightLift, rightLegDrawW, lowerDrawH
      );
    } else {
      // Fallback while the image is still loading -- a plain dark
      // silhouette circle, so there's never a blank gap.
      ctx.fillStyle = "#3a2a1a";
      ctx.beginPath();
      ctx.arc(0, -size * 0.15, m.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  return { preload, spawn, reset, update, resolveSolid, draw, playHello, playGoodbye, playEscapeCue };
})();
