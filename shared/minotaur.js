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
//      they've walked into its body, same technique level 30's own
//      resolveStatueObstacles() uses for its statues. The first bump is
//      silent; the second and every one after plays a random "annoyed"
//      line (edge-triggered off actually-touching, not held down).
//   6. Calling Minotaur.draw(ctx, m) in the render pass.
// Opt-in charge mechanic (level 25): pass opts.chargeEnabled/opts.hub/
// opts.entrySide/opts.onCrash to update()/resolveSolid() and a 3rd bump
// (instead of just another annoyed line) sends it through pause -> charging
// -> falling -> gettingUp -> back to patrol, crashing in a straight line
// from wherever the player was standing at that 3rd bump, through the
// room's own boundary. `opts.onCrash(side)` fires once, on impact, with
// whichever compass side of opts.hub it hit (never opts.entrySide, which is
// excluded from being a valid target) -- the level decides what that side
// means (e.g. "was it the one hiding a path"). Omit these opts (level 24's
// own usage) and `mode` never leaves "patrol" -- behavior is unchanged.
// opts.allowEntryCharge/opts.onEntryCharge (level 26): opts.entrySide
// becomes chargeable too instead of excluded, and a charge landing there
// runs clean through (no crash/fall) into a new "leading"/"idle" mode this
// module treats as a no-op in update() -- the level takes over driving the
// Minotaur's position directly from that point on (steering it through its
// own multi-room escape route), only still using this module's draw().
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
  // Levels 25/26 (opts.returningEncounter): the player has already met this
  // same Minotaur in level 24, so its first line on noticing them again is
  // this instead of HELLO_FILE -- see update()'s notice branch.
  const RETURNING_HELLO_FILE = "Minotaur - Its you again.mp3";
  const GOODBYE_FILE = "Minotaur goodbye.mp3";
  const ESCAPE_CUE_FILE = "Minotaur escape cue.mp3";
  const PHRASE_FILES = [
    "Minoatur phrase 1.mp3",
    "Minotaur phrase 2.mp3",
    "MInotuar phrase 3.mp3",
  ];
  // Levels 25/26's own periodic chatter pool, in place of PHRASE_FILES --
  // matches the "it's you again" greeting's harsher, more familiar tone.
  const INSULT_FILES = [
    "Minotaur - Insult 1.mp3",
    "Minotaur - Insult 2.mp3",
    "Minotaur - Insult 3.mp3",
  ];
  // Levels 25/26 only, and only once opts.playerStuck is true (the level's
  // own call -- this module has no notion of "progress" on its own) --
  // substituted in place of an INSULT_FILES pick at that same periodic
  // cadence, not on any separate timer of its own.
  const PROGRESS_FILES = [
    "Minotaur - Player not making progress 1.mp3",
    "Minotaur - Player not making progress 2.mp3",
    "MInotaur - Player not making progress 3.mp3",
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
  let helloAudio = null, returningHelloAudio = null, goodbyeAudio = null, escapeAudio = null;
  let phraseAudios = null, insultAudios = null, progressAudios = null, annoyedAudios = null;

  function preload() {
    if (image) return;
    image = new Image();
    image.src = IMAGE_PATH;
    helloAudio = new Audio(SOUND_DIR + encodeURIComponent(HELLO_FILE));
    returningHelloAudio = new Audio(SOUND_DIR + encodeURIComponent(RETURNING_HELLO_FILE));
    goodbyeAudio = new Audio(SOUND_DIR + encodeURIComponent(GOODBYE_FILE));
    escapeAudio = new Audio(SOUND_DIR + encodeURIComponent(ESCAPE_CUE_FILE));
    phraseAudios = PHRASE_FILES.map((n) => new Audio(SOUND_DIR + encodeURIComponent(n)));
    insultAudios = INSULT_FILES.map((n) => new Audio(SOUND_DIR + encodeURIComponent(n)));
    progressAudios = PROGRESS_FILES.map((n) => new Audio(SOUND_DIR + encodeURIComponent(n)));
    annoyedAudios = ANNOYED_FILES.map((n) => new Audio(SOUND_DIR + encodeURIComponent(n)));
    [helloAudio, returningHelloAudio, goodbyeAudio, escapeAudio, ...phraseAudios, ...insultAudios, ...progressAudios, ...annoyedAudios]
      .forEach((a) => { a.preload = "auto"; });
  }

  // ==========================================================================
  // Voice playback -- at most one line audible at a time PER Minotaur
  // instance (tracked via m.activeVoice), so bumping it mid-sentence can't
  // stack two lines on top of each other. Ordinary lines (greeting/chatter)
  // simply don't fire while busy -- the next scheduled opportunity picks it
  // back up once the current one has finished, same as waiting your turn.
  // The "annoyed" bump reaction is the one exception: speakInterrupt() cuts
  // the current line off immediately so the reaction always lands the
  // instant it's provoked, rather than getting silently dropped by the
  // "don't overlap" rule the way a wrong-place-wrong-time chatter line would.
  // ==========================================================================

  function isBusy(m) {
    return !!(m.activeVoice && !m.activeVoice.paused && !m.activeVoice.ended);
  }
  function speak(m, audio) {
    if (!audio || isBusy(m)) return false;
    const node = audio.cloneNode();
    node.volume = VOLUME;
    node.play().catch(() => {});
    m.activeVoice = node;
    m.lastSpokenLine = audio;
    return true;
  }
  function speakInterrupt(m, audio) {
    if (!audio) return false;
    if (m.activeVoice && !m.activeVoice.paused && !m.activeVoice.ended) m.activeVoice.pause();
    const node = audio.cloneNode();
    node.volume = VOLUME;
    node.play().catch(() => {});
    m.activeVoice = node;
    m.lastSpokenLine = audio;
    return true;
  }
  // Picks a random clip from `pool`, avoiding an immediate repeat of
  // `lastLine` regardless of which pool that came from (an insult followed
  // by a progress line, or vice versa, is never treated as "the same line
  // twice" -- only literally repeating the exact same clip back to back is).
  function pickDifferent(pool, lastLine) {
    if (pool.length <= 1) return pool[0];
    let choice;
    do { choice = pool[Math.floor(Math.random() * pool.length)]; } while (choice === lastLine);
    return choice;
  }

  // These three remain module-level one-shots (no per-instance busy-check)
  // -- goodbye/escape-cue are rare, single narrative beats a level fires
  // directly, not part of the patrol/chatter loop that actually caused the
  // overlap this was fixed for.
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

  // Placeholder synth cues for the charge mechanic -- a rising growl at the
  // pause-to-charge launch and a noise-burst/thud on wall impact. A real
  // recorded clip is expected to replace these later the same way
  // HELLO_FILE/ANNOYED_FILES already are; kept in a small lazily-created
  // AudioContext of this module's own (rather than reusing a level's own
  // SFX context, which this shared file has no handle on) so the charge is
  // audible the moment it's wired in, with no per-level plumbing required.
  let placeholderCtx = null;
  function ensurePlaceholderCtx() {
    if (!placeholderCtx) placeholderCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (placeholderCtx.state === "suspended") placeholderCtx.resume();
    return placeholderCtx;
  }
  function playChargeRoar() {
    const ctx = ensurePlaceholderCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(90, now);
    osc.frequency.exponentialRampToValueAtTime(170, now + 0.5);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.3, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(now); osc.stop(now + 0.58);
  }
  function playWallCrash() {
    const ctx = ensurePlaceholderCtx();
    const now = ctx.currentTime;
    const bufferSize = Math.floor(ctx.sampleRate * 0.4);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 700;
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.5, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
    noise.connect(filter); filter.connect(noiseGain); noiseGain.connect(ctx.destination);
    noise.start(now);
    const thud = ctx.createOscillator();
    thud.type = "sine";
    thud.frequency.setValueAtTime(120, now);
    thud.frequency.exponentialRampToValueAtTime(40, now + 0.3);
    const thudGain = ctx.createGain();
    thudGain.gain.setValueAtTime(0.4, now);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
    thud.connect(thudGain); thudGain.connect(ctx.destination);
    thud.start(now); thud.stop(now + 0.4);
  }

  // ==========================================================================
  // Patrol state + movement
  // ==========================================================================

  const DEFAULT_R = 30;
  const DEFAULT_SPEED = 55; // deliberately slower than the player -- this is ambiance, not a threat
  const WAYPOINT_ARRIVE_DIST = 6;
  const WALK_CYCLE_RATE = 5;

  // ==========================================================================
  // Opt-in charge mechanic (level 25's own "bump it 3 times and it charges a
  // wall" puzzle). Everything below only ever fires when a caller passes
  // opts.chargeEnabled -- absent that (level 24's own usage), `mode` just sits
  // at "patrol" forever and every function here behaves exactly as before.
  // ==========================================================================

  const BUMP_THRESHOLD_FOR_CHARGE = 3;
  const PAUSE_DURATION = 0.6;   // telegraph beat before the charge launches
  const CHARGE_SPEED = 340;     // well above DEFAULT_SPEED -- this IS a threat
  const FALL_DURATION = 0.7;
  const GETUP_DURATION = 0.8;
  const CHARGE_WALK_CYCLE_RATE = WALK_CYCLE_RATE * 2.3;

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
      lastSpokenLine: null,   // last clip object actually played -- see pickDifferent()
      activeVoice: null,      // the currently-playing clone, if any -- see isBusy()
      phraseTimer: randomInterval(), // periodic while noticed -- see update()
      bumpCount: 0,
      touchingPlayer: false,
      // Charge state machine -- see the block above. `mode` never leaves
      // "patrol" unless a caller opts into chargeEnabled.
      mode: "patrol", // "patrol" | "pause" | "charging" | "falling" | "gettingUp"
      modeTimer: 0,
      chargeDir: null,
      chargeTarget: null,
      chargeImpactSide: null,
      chargeCount: 0,
    };
  }

  // Resets a minotaur back to its patrol start and clears everything it's
  // said/bumped -- called on a level restart alongside every other hazard's
  // own reset, so a fresh life gets a fresh "first encounter." Charge
  // progress (bump count, in-progress charge, chargeCount) is transient
  // per-life state too, same as Tiger's own chase state -- whatever the
  // charge already PERMANENTLY unlocked (a broken wall) lives in the level's
  // own state, not here, so it's untouched by this reset.
  function reset(m) {
    m.x = m.waypoints[0].x; m.y = m.waypoints[0].y;
    m.wpIndex = 0;
    m.moving = false;
    m.noticed = false;
    m.noticeTimer = 0;
    m.lastSpokenLine = null;
    if (m.activeVoice) { m.activeVoice.pause(); }
    m.activeVoice = null;
    m.phraseTimer = randomInterval();
    m.bumpCount = 0;
    m.touchingPlayer = false;
    m.mode = "patrol";
    m.modeTimer = 0;
    m.chargeDir = null;
    m.chargeTarget = null;
    m.chargeImpactSide = null;
    m.chargeCount = 0;
  }

  // Ray-vs-rectangle intersection, restricted to whichever of the room's
  // walls opts.entrySide does NOT name (a bump-line that happens to point
  // back out through the already-open entry corridor has nothing solid to
  // hit, so it's excluded -- see the caller in "pause" below). Returns the
  // nearest valid hit as { x, y, side } or null if the direction only ever
  // crosses the excluded side (a harmless "whiff").
  function intersectHubWalls(mx, my, dir, hub, excludeSide) {
    const hits = [];
    if (excludeSide !== "N" && dir.y < -1e-6) {
      const t = (hub.y - my) / dir.y;
      const x = mx + dir.x * t;
      if (t > 0 && x >= hub.x && x <= hub.x + hub.w) hits.push({ t, x, y: hub.y, side: "N" });
    }
    if (excludeSide !== "S" && dir.y > 1e-6) {
      const t = (hub.y + hub.h - my) / dir.y;
      const x = mx + dir.x * t;
      if (t > 0 && x >= hub.x && x <= hub.x + hub.w) hits.push({ t, x, y: hub.y + hub.h, side: "S" });
    }
    if (excludeSide !== "W" && dir.x < -1e-6) {
      const t = (hub.x - mx) / dir.x;
      const y = my + dir.y * t;
      if (t > 0 && y >= hub.y && y <= hub.y + hub.h) hits.push({ t, y, x: hub.x, side: "W" });
    }
    if (excludeSide !== "E" && dir.x > 1e-6) {
      const t = (hub.x + hub.w - mx) / dir.x;
      const y = my + dir.y * t;
      if (t > 0 && y >= hub.y && y <= hub.y + hub.h) hits.push({ t, y, x: hub.x + hub.w, side: "E" });
    }
    if (!hits.length) return null;
    hits.sort((a, b) => a.t - b.t);
    return hits[0];
  }

  // opts.playerPresent: is the player currently in this minotaur's own room.
  // opts.noticeDelay: seconds of presence before the one-shot hello fires.
  // opts.chargeEnabled/opts.hub/opts.entrySide/opts.onCrash: see the charge
  // block up top -- all four only matter once resolveSolid's own 3rd-bump
  // check has already flipped `m.mode` away from "patrol".
  // opts.allowEntryCharge/opts.onEntryCharge (level 26): opts.entrySide
  // becomes a normal 4th chargeable wall instead of an excluded one, and
  // landing a charge there hands off to "leading" mode (see below) instead
  // of falling/getting up -- the level owns everything from that point on.
  function update(m, dt, floors, opts) {
    opts = opts || {};

    // "leading"/"idle" (level 26): the level itself drives m.x/y/facing/
    // walkPhase/moving directly (steering it room-by-room through its own
    // independent route), so this module has nothing left to do for either
    // mode -- draw() already renders any non-falling mode with the normal
    // walk-cycle pose driven purely off whatever moving/walkPhase the
    // caller set, so no draw changes are needed either.
    if (m.mode === "leading" || m.mode === "idle") return;

    if (m.mode === "pause") {
      m.modeTimer += dt;
      m.moving = false;
      if (m.modeTimer >= PAUSE_DURATION) {
        const excludeSide = opts.allowEntryCharge ? null : opts.entrySide;
        const hit = opts.hub ? intersectHubWalls(m.x, m.y, m.chargeDir, opts.hub, excludeSide) : null;
        if (hit) {
          const isEntryHit = opts.allowEntryCharge && hit.side === opts.entrySide;
          // A wall stops just short of the impact so the sprite doesn't
          // visually poke through it; the entry is already an open
          // doorway, so instead push 40px PAST it, into the corridor, to
          // visibly carry the charge through and out rather than stopping
          // dead in the doorway.
          const offset = isEntryHit ? 40 : -m.r;
          m.chargeTarget = { x: hit.x + m.chargeDir.x * offset, y: hit.y + m.chargeDir.y * offset };
          m.chargeImpactSide = hit.side;
          m.mode = "charging";
          m.modeTimer = 0;
          m.moving = true;
          playChargeRoar();
        } else {
          // The bump-line only ever pointed back out through the entry --
          // nothing to crash into. A harmless whiff, straight back to patrol.
          m.mode = "patrol";
          m.modeTimer = 0;
        }
      }
      return;
    }

    if (m.mode === "charging") {
      const dx = m.chargeTarget.x - m.x, dy = m.chargeTarget.y - m.y;
      const dist = Math.hypot(dx, dy);
      m.facing = Math.atan2(dy, dx);
      m.walkPhase += dt * CHARGE_WALK_CYCLE_RATE;
      // Arrival check must account for the per-frame step distance, not
      // just a fixed epsilon -- otherwise a large dt/speed combination can
      // step clean past a close target and start overshooting back and
      // forth forever, never landing inside a fixed 6px radius.
      const step = CHARGE_SPEED * dt;
      if (dist <= Math.max(6, step)) {
        m.x = m.chargeTarget.x; m.y = m.chargeTarget.y;
        m.chargeCount += 1;
        const isEntryHit = opts.allowEntryCharge && m.chargeImpactSide === opts.entrySide;
        if (isEntryHit && opts.onEntryCharge) {
          // Ran clean through the doorway -- no crash, no fall, it's off
          // and running. Everything from here (steering it room-to-room
          // toward the level's own escape route) is the level's job.
          m.mode = "leading";
          m.modeTimer = 0;
          opts.onEntryCharge(m.chargeImpactSide);
        } else {
          m.mode = "falling";
          m.modeTimer = 0;
          m.moving = false;
          playWallCrash();
          // A handful of expanding, fading dust puffs right at the impact
          // point -- only for a genuine wall crash, never the entry-side
          // pass-through above (nothing physically breaks there).
          if (window.Engine && Engine.spawnDust) Engine.spawnDust(m.x, m.y);
          if (opts.onCrash) opts.onCrash(m.chargeImpactSide);
        }
      } else {
        m.x += (dx / dist) * step;
        m.y += (dy / dist) * step;
      }
      return;
    }

    if (m.mode === "falling") {
      m.modeTimer += dt;
      if (m.modeTimer >= FALL_DURATION) { m.mode = "gettingUp"; m.modeTimer = 0; }
      return;
    }

    if (m.mode === "gettingUp") {
      m.modeTimer += dt;
      if (m.modeTimer >= GETUP_DURATION) { m.mode = "patrol"; m.modeTimer = 0; }
      return;
    }

    // "patrol" -- unchanged from before the charge mechanic existed. Motion
    // runs regardless of whether the player is present -- it's pacing the
    // room on its own schedule either way.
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

    // opts.returningEncounter (levels 25/26): "It's you again" instead of
    // the level-24 hello, and INSULT_FILES/PROGRESS_FILES instead of
    // PHRASE_FILES for the periodic chatter -- see the constants' own
    // comments. opts.playerStuck (levels 25/26 only, computed by the level
    // itself -- this module has no notion of "progress" on its own) swaps
    // that periodic line for a "not making progress" one instead of an
    // insult, at that same cadence rather than any timer of its own.
    if (opts.playerPresent) {
      if (!m.noticed) {
        m.noticeTimer += dt;
        if (m.noticeTimer >= (opts.noticeDelay || 3)) {
          m.noticed = true;
          speak(m, opts.returningEncounter ? returningHelloAudio : helloAudio);
          // One shared "an encounter began" point across every level that
          // uses this module -- the natural hook for shared/stats.js's
          // own encounter counter.
          if (typeof Stats !== "undefined") Stats.recordMinotaurEncounter();
        }
      } else {
        m.phraseTimer -= dt;
        if (m.phraseTimer <= 0) {
          const pool = opts.returningEncounter
            ? (opts.playerStuck ? progressAudios : insultAudios)
            : phraseAudios;
          const line = pickDifferent(pool, m.lastSpokenLine);
          // A busy voice just skips this cycle rather than queuing -- the
          // timer still rerolls, so the next opportunity comes at the same
          // natural cadence instead of retrying every frame.
          speak(m, line);
          m.phraseTimer = randomInterval();
        }
      }
    } else {
      m.noticeTimer = 0;
    }
  }

  // ==========================================================================
  // Solid body — pushes the player out on overlap (same technique as level
  // 28's own resolveStatueObstacles), and fires a random "annoyed" line on
  // every contact after the first (edge-triggered off actually touching,
  // not held down, so leaning against it doesn't spam the line every frame).
  // ==========================================================================

  // opts.chargeEnabled: opt into the "3rd bump triggers a charge" mechanic
  // (level 25). Physically pushing the player off the body always happens,
  // in every mode, including mid-charge (the charge is deliberately
  // non-lethal -- getting run into just shoves you aside) -- only the
  // bump-counting/annoyed-line/charge-trigger side effects are restricted
  // to "patrol" mode, so a shove mid-charge doesn't also start a second one.
  function resolveSolid(m, x, y, playerR, opts) {
    opts = opts || {};
    const dx = x - m.x, dy = y - m.y;
    const dist = Math.hypot(dx, dy);
    const minDist = m.r + playerR;
    let outX = x, outY = y;
    const touching = dist < minDist;
    if (touching) {
      if (dist < 0.01) { outX = m.x; outY = m.y - minDist; }
      else { const push = minDist / dist; outX = m.x + dx * push; outY = m.y + dy * push; }
    }
    if (touching && !m.touchingPlayer && m.mode === "patrol") {
      m.bumpCount += 1;
      if (opts.chargeEnabled && m.bumpCount >= BUMP_THRESHOLD_FOR_CHARGE) {
        m.bumpCount = 0;
        const bx = x - m.x, by = y - m.y;
        const bdist = Math.hypot(bx, by) || 1;
        m.chargeDir = { x: bx / bdist, y: by / bdist };
        m.mode = "pause";
        m.modeTimer = 0;
      } else if (m.bumpCount > 1) {
        // Interrupts whatever line is currently playing (a greeting, an
        // insult, a "not making progress" line) rather than skipping the
        // reaction or letting it stack on top -- the annoyed line always
        // lands the instant it's provoked.
        speakInterrupt(m, annoyedAudios[Math.floor(Math.random() * annoyedAudios.length)]);
      }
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

  // The falling/getting-up pose -- a straight rotate-and-drop of the whole
  // sprite (no leg-split needed, it's on the ground) shared by both ends of
  // the crash: "falling" eases 0 -> down, "gettingUp" eases the same curve
  // back down -> 0, same shape reversed rather than two separate poses.
  function drawFallen(ctx, m) {
    const size = m.r * 3.6;
    const duration = m.mode === "falling" ? FALL_DURATION : GETUP_DURATION;
    const raw = Math.max(0, Math.min(1, m.modeTimer / duration));
    const p = m.mode === "falling" ? raw : 1 - raw;
    const facingLeft = Math.cos(m.facing || 0) < -0.001;
    const angle = p * Math.PI * 0.42 * (facingLeft ? -1 : 1);
    const drop = p * m.r * 0.5;

    ctx.save();
    ctx.translate(m.x, m.y + drop);
    if (facingLeft) ctx.scale(-1, 1);
    ctx.rotate(Math.abs(angle));
    if (image && image.complete && image.naturalWidth > 0) {
      const iw = image.naturalWidth, ih = image.naturalHeight;
      const size2 = size;
      ctx.drawImage(image, 0, 0, iw, ih, -size2 / 2, -size2 * 0.62, size2, size2 * (ih / iw));
    } else {
      ctx.fillStyle = "#3a2a1a";
      ctx.beginPath();
      ctx.arc(0, -size * 0.15, m.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // A soft, flattened ellipse at the Minotaur's true ground point --
  // deliberately anchored at m.y, NOT m.y + bob, so the shadow stays
  // planted on the floor while the body bounces above it rather than
  // floating up and down in lockstep with it. Drawn before the walk-cycle
  // translate/rotate below, in plain world space, so it's unaffected by
  // the body's own lean/facing.
  //
  // FEET_DROP is where the sprite's own feet actually land relative to the
  // draw() translate origin (m.x, m.y+bob) -- derived from the same
  // constants draw()'s leg-split uses: the art is drawn from
  // drawY=-size*0.62 down through legBaseY=drawY+size*LEG_ROW_FRACTION to
  // the bottom of the legs at legBaseY+size*(1-LEG_ROW_FRACTION), which
  // simplifies to size*0.38 below the translate origin, and size is
  // m.r*3.6 -- so 0.38*3.6 =~ 1.37*m.r below (m.x, m.y). Anchoring the
  // shadow at m.y itself (no offset) would sit up around waist height,
  // visibly detached from the feet it's supposed to ground.
  const FEET_DROP = 1.37;
  function drawShadow(ctx, m) {
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.beginPath();
    ctx.ellipse(m.x, m.y + m.r * FEET_DROP, m.r * 0.85, m.r * 0.32, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function draw(ctx, m) {
    if (m.mode === "falling" || m.mode === "gettingUp") { drawFallen(ctx, m); return; }

    drawShadow(ctx, m);

    const size = m.r * 3.6; // the source art has generous internal padding
    const chargeLean = m.mode === "charging" ? 0.16 : 0.05; // charging leans in harder
    const bob = m.moving ? Math.sin(m.walkPhase) * m.r * 0.12 : 0;
    const lean = m.moving ? Math.sin(m.walkPhase) * chargeLean : 0;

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
