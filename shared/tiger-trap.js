"use strict";
// Tiger Trap — a reusable "predator waiting down a wrong path" hazard.
// Loaded like engine-core.js (a plain <script>, before a level's own
// maze-data.js/audio.js/game.js) and exposed as a global `Tiger`, matching
// how Engine/MAZE/SFX are already referenced. Nothing in here knows about
// any specific level's room/maze structure — a level opts in by:
//
//   1. Loading this script (after engine-core.js).
//   2. Calling Tiger.preload() once at boot (same moment a level unlocks
//      its own SFX — no user-gesture requirement for construction, but
//      grouping it there keeps every audio system's setup in one place).
//   3. For each hazard spot, calling Tiger.spawn(pos, opts) to create a
//      tiger object — the LEVEL decides whether a given spot gets one at
//      all (a coin flip, so not every candidate spot has a tiger) and
//      owns storing/keying the resulting objects however fits its own
//      room system.
//   4. Every frame, while the player is in a tiger's territory, calling
//      Tiger.update(tiger, dt, player, floors, playerR, playerMaxSpeed,
//      playerMoved) — this moves the tiger (once "awake" it beelines for
//      the player, faster than the player can run), fires the roar/meow
//      cue the instant it wakes, fires the player's own scream cue a flat
//      SCREAM_DELAY (0.5s) later regardless of when/whether the player
//      reacts (previously tied to the first `playerMoved` frame after
//      waking, which could land anywhere from simultaneous-with-the-growl
//      to never), and returns `{ caught: true }` the instant it reaches
//      the player (also firing the chomp/burp cue right then). The level
//      decides what "caught" means for its own state machine (death
//      phase, timer, respawn) — this module never touches a level's state
//      directly. `playerMoved` is still accepted for call-site
//      compatibility but no longer read.
//   5. Calling Tiger.draw(ctx, tiger, eatProgress) in the render pass for
//      whichever tiger belongs to the room currently being drawn — the
//      existing fog-of-war clip already handles "is this actually visible
//      right now," so no separate visibility system is needed here.
//      `eatProgress` (0..1, optional) draws the comic "gulp" bulge once a
//      catch has happened; omit/0 for the ordinary hunting pose.
//   6. Calling Tiger.drawEaten(ctx, player, progress) instead of the
//      level's normal player draw once caught, for the "getting eaten"
//      flail/shrink/fade — self-contained, not driven by any of
//      engine-core's shared pose-animation clock, so it's always safe to
//      call alongside a level's own drawPlayer without interfering with it.
//
// A LEVEL's own responsibility once `caught` comes back true: stop calling
// its own exit-transition logic for that room for the rest of the chase
// (this module blocks nothing on its own — see level 11's game.js for the
// house style of "block exits while any tiger in the current room hasn't
// been caught yet," which is what actually makes the catch a certainty
// instead of a race the player could occasionally win by a hair).

const Tiger = (() => {
  // Every level lives at single-fork-prototype/<level>/ — Sounds/ is a
  // sibling of every level folder, so this relative path is correct no
  // matter which level loads this script.
  const SOUND_DIR = "../Sounds/";
  const FILES = {
    roar: [
      "tiger_roar_#1-1784396563675.mp3",
      "tiger_roar_#4-1784396569816.mp3",
      "A_tiger_roar_with_a__#1-1784396608134.mp3",
    ],
    meow: [
      "Cartoon_tiger_meow,__#1-1784396625954.mp3",
      "Cartoon_tiger_meow,__#4-1784396625956.mp3",
    ],
    scream: [
      "Goat Scream - Sound Effect (HD).mp3",
      "hilarious_high_pitch_#1-1784395976298.mp3",
    ],
    chomp: ["cartoon_tiger_eating_#2-1784396891920.mp3"],
    burp: ["cartoon_tiger_burp_#3-1784396920341.mp3"],
  };

  const MEOW_INSTEAD_OF_ROAR_CHANCE = 0.2;
  const BURP_CHANCE = 0.45; // "less than half the time"
  const BURP_DELAY = 0.28; // comic beat after the chomp

  let samples = null; // key -> HTMLAudioElement[]

  function preload() {
    if (samples) return;
    samples = {};
    for (const [key, names] of Object.entries(FILES)) {
      samples[key] = names.map((n) => {
        const a = new Audio(SOUND_DIR + encodeURIComponent(n));
        a.preload = "auto";
        return a;
      });
    }
  }

  const VOLUME = 0.6; // 60% of a plain <audio> element's default

  function playOne(key) {
    if (!samples) return;
    const list = samples[key];
    if (!list || !list.length) return;
    const src = list[Math.floor(Math.random() * list.length)];
    const node = src.cloneNode(); // lets overlapping plays coexist
    node.volume = VOLUME;
    node.play().catch(() => {});
  }

  const SCREAM_DELAY = 0.5; // stick-figure "scream" cue, staggered after the growl

  // Roar/meow plays immediately on wake; the player's own scream cue used
  // to piggyback on the first `playerMoved` frame after that, which could
  // land anywhere from 0s (already holding a direction) to never (caught
  // before reacting) after the growl -- often reading as simultaneous or
  // missing entirely. Fixed to a flat SCREAM_DELAY instead, so the two
  // cues always land as two distinct beats in the same order.
  function playWakeCue() {
    playOne(Math.random() < MEOW_INSTEAD_OF_ROAR_CHANCE ? "meow" : "roar");
    setTimeout(() => playOne("scream"), SCREAM_DELAY * 1000);
  }

  function playDeathCues() {
    playOne("chomp");
    if (Math.random() < BURP_CHANCE) {
      setTimeout(() => playOne("burp"), BURP_DELAY * 1000);
    }
  }

  // ==========================================================================
  // Tiger state + movement
  // ==========================================================================

  const DEFAULT_R = 22;
  const DEFAULT_SPEED_MULT = 1.4; // strictly faster than the player -- guarantees a catch
  const CATCH_DIST_FACTOR = 0.8;
  const RUN_CYCLE_RATE = 14; // radians/sec -- a full sprinting gait, faster than the player's own run cycle

  function spawn(pos, opts) {
    opts = opts || {};
    return {
      x: pos.x, y: pos.y,
      homeX: pos.x, homeY: pos.y,
      r: opts.r || DEFAULT_R,
      speedMult: opts.speedMult || DEFAULT_SPEED_MULT,
      facing: 0, // radians -- the shape's own art is drawn "facing +x" at facing=0
      runPhase: 0,
      chasing: false,
      caught: false,
    };
  }

  // Resets a tiger back to dormant at its home position -- call this
  // whenever a level respawns the player after a catch, so a tiger already
  // used once can ambush again on a later visit (placement itself only
  // re-rolls on a true level restart, per the level's own maze-data.js).
  // Also drops the score back out of its "intense" cue (see update()'s own
  // wake-on-catch call) -- harmless no-op if the score was never swapped in
  // the first place, e.g. a level that resets other state alongside a tiger
  // that was never actually chasing.
  function reset(tiger) {
    tiger.x = tiger.homeX; tiger.y = tiger.homeY;
    tiger.chasing = false;
    tiger.caught = false;
    if (typeof Music !== "undefined") Music.setIntense(false);
  }

  function update(tiger, dt, player, floors, playerR, playerMaxSpeed, playerMoved) {
    if (tiger.caught) return { caught: false };

    if (!tiger.chasing) {
      tiger.chasing = true;
      playWakeCue();
      // One shared wake point for every level that uses this module, so
      // it's the natural hook for shared/stats.js's "the beast has
      // crossed your path N times" counter -- fires on every wake, not
      // just a catch, same as Music.setIntense(true) below only fires on
      // an actual catch.
      if (typeof Stats !== "undefined") Stats.recordTigerEncounter();
    }

    const dx = player.x - tiger.x, dy = player.y - tiger.y;
    const dist = Math.hypot(dx, dy);
    const speed = playerMaxSpeed * tiger.speedMult;
    if (dist > 0.01) {
      const vx = (dx / dist) * speed, vy = (dy / dist) * speed;
      tiger.facing = Math.atan2(dy, dx); // always oriented toward the player it's hunting
      tiger.runPhase += dt * RUN_CYCLE_RATE;
      const resolved = Engine.resolveFloor(tiger.x + vx * dt, tiger.y + vy * dt, floors, tiger.r);
      tiger.x = resolved.x; tiger.y = resolved.y;
    }

    const catchDist = (tiger.r + playerR) * CATCH_DIST_FACTOR;
    if (dist < catchDist) {
      tiger.caught = true;
      // Lets shared/stats.js attribute the death that follows to a tiger.
      if (typeof Stats !== "undefined" && Stats.recordTigerCatch) Stats.recordTigerCatch();
      playDeathCues();
      // Every level's tiger death routes through here, so this is the one
      // place that needs to know about the score at all -- swaps to the
      // "fast" track (shared/music.js) the instant any tiger catches the
      // player, in every level that uses this module. Dropped back to
      // ambient in reset() above, once the level respawns the player.
      if (typeof Music !== "undefined") Music.setIntense(true);
      return { caught: true };
    }
    return { caught: false };
  }

  // ==========================================================================
  // Draw — a chibi pixel-art tiger (blocky orange/white/black sprite,
  // thick outline), in the style of a retro sprite-sheet critter rather
  // than the smooth vector shapes elsewhere in the project. The silhouette
  // is computed cell-by-cell from simple geometric tests (an ellipse for
  // the body, a circle for the head, small fixed blocks for ears/tail/legs)
  // instead of a hand-typed bitmap -- generating it guarantees every row is
  // consistent and lets the outline be derived automatically (any empty
  // cell touching a filled one becomes a border cell), rather than risking
  // a hand-placed outline that doesn't quite trace the shape.
  //
  // Pixel art should never be arbitrarily rotated -- blocky cells rotated
  // off-axis just look broken. So unlike a smooth shape, this only ever
  // mirrors left/right (based on which way tiger.facing points horizontally,
  // defaulting to facing right for a straight-up/down chase) and stays
  // otherwise upright, same as a classic side-view sprite.
  // ==========================================================================

  // Real pixel-art data, not a procedurally-generated shape. Extracted
  // pixel-exact from a reference PNG the user supplied (a genuine
  // hand-authored sprite -- sharp discrete color blocks, no anti-aliasing
  // or photo-dithering, unlike the earlier bead-pattern PDF, which was a
  // photo-converted pattern with hundreds of subtle shade variations that
  // never should have been used as literal per-pixel data in the first
  // place). Extraction: PIL reads the PNG's exact RGBA per pixel, cropped
  // to the sprite's own bounding box (trimming transparent margin). Used
  // as-is, NOT column-flipped -- an earlier pass here flipped it on the
  // (wrong) assumption the source faced left; the actual tell is the eye,
  // which sits right-of-center in the unflipped art (the separate blob
  // near the far edge is the tail curling out from the back, not a paw --
  // caught only once actual gameplay showed the tiger facing backwards,
  // not from the isolated single-orientation renders used to verify it
  // the first time). The source already faces right, matching this
  // codebase's convention (facing=0 draws the art facing +x). The outline
  // is part of the source pixel data already (its own black pixels trace
  // the shape), so unlike the earlier procedural versions there's no
  // separate outline layer to derive.
  const SPRITE_PALETTE = {
    A: "#000000", B: "#111111", C: "#222222", D: "#333333", E: "#444444",
    F: "#864b2d", G: "#866a2d", H: "#bf9540", I: "#d29d79", J: "#d2c179",
    K: "#eeeeee", L: "#ffa64d",
  };
  const SPRITE_ROWS = [
    "...................EDDDDDDDDDD................ECDDCCD.",
    "...................BAAAAAAAAAAD..............EAAAAAAAE",
    "...................BAAAAAAAAAAD..............EAAAAAAAD",
    "...................BAAABAAABAAD..............EAAAAAAAE",
    "...................AAABEHGGHHHDBCCCCBCCCCCCCCDGGHDAAAE",
    "...................AAACJJLLLLJFAAAAAAAAAAAABACJJJGAAAE",
    "...................BAABILHLLLLFBABAAAAAAAAAAACHHJGAAAE",
    "...................BAACIILLLLLGABBAABBAAAAAABFIIJGAAAE",
    "...................AAACKKJLLLLHHHHHHHIBAABIIHIKKKGAAAE",
    "...................BAACKKKJHLLLLLLLLLICAABHLHJKKKGAAAE",
    "...................AAACKKKJHLHLLLLLLLJCAABJLHJKKKGAAAE",
    "..................EDCBDKKJJLLHLLLLHHHIBAABIIHIKJKGAAAE",
    "...............CBABKKKKILLLHHLHLLLFBBBAAAAAAAFIHJGAAAE",
    "...............BAABKKKKIHLLLLLHLLLFAAAAAAAAAAFLHLGAAAE",
    "...............CAAAKKKKJLLLLLHHHLLFBAAAAAAAAACLLLFAAAE",
    "....EEEE..E....BAAAIIIIGGGHLLLLLHLFFFDBAAADFFFLLLFAAAE",
    "....AAAAAAAD...CAAAAAAAAAAFLLLLLLLLLIJBAABILLLLHLGAAAE",
    "....AAAAAAAD...CAAAABAAAAAFLLLLHLLLLLHCABBHHLHLLLGAAAE",
    "....AAAAAAAD...CABAAAAAABAFLLLLLLLLLLHCAACJLLLLHLGAAAE",
    "DDDDDFFFAAAD...CAAAEIGGFGGFLLLHFFFHLLLFGFFFFFFLLLGAAAE",
    "AAACJJJGAAAD...CAABKKKKJLLLLLLFABAGLHLLLLHBAACLLLGAAAE",
    "AAACIHJGAAAD...CAABKKKKIHLLLLLFAABHLLLLLLHBAAFLLLGAAAE",
    "BAACJJJGAAAD...CAABKKKKJJLLLHLFAABGIHLHHHHBAADLLLFAAAE",
    "AAABDDDBAAAD...CAAAEEEEDDFGLLLFAAAIKJKJKKJBAADLLLFAAAE",
    "BAAAAAAAAAAD...CAAAAAAAAAAFLHLFAAAIKKKKKKKAAAFLLLFAAAE",
    "BAAAAAAAAAAD...CAAABAAAAAAFLHLFAAAIKKKKKKKAAAFLLLGAAAE",
    "AAAAABAAAAAD...CABAABABAABFLLLFAAAIKKKKKKKBAAFHLLFAAAE",
    "AAABHHHFAABBBBBAAABJKJJHHHHLLLJJJKKKKKECCDKJJJHLLFAAAD",
    "AAACIIJGAAAAAAAAAABKKKKJLLLLLHJKKKKKKKDAACKKKKHLLFAAAE",
    "BAACJILGAAAAAAAAAAAKKKKHLLHLLHJKKKKKKKCAACKKKJILJFABAD",
    "BAACIHIGBBBBAAABBBBJKKJHLLHLLHJKKKKKKKDBCDKKKJHHIFBABE",
    "....BBBDJHJDAAAGIIICAACLLLHLLLJKKKKKKKKKKKKKKJBBAD....",
    "....AAADJHJDAABHJLICAACILLLLHHJKKKKKKKKKKKKKKIAAAD....",
    "....AAADLLLFAAAHLLICAACIILLLLLJKKKKKKKKKKKKKKJAAAD....",
    "....AAADLLLGAAAHLHHCAABGHHGGGHIIIIIIIIJJJIJIJICCBD....",
    "....AAADLLLGAAAHLLICAAAAAAAAAAAAAAAAAAAAAAAAAC........",
    "....AAAFLLLGAAAHLHICAAAAAAAAAAAAAAAAAAAAAABAAB........",
    "....AAADLLLFAAAHLLIBAAAAAAAAAAAAAAAAAAAAAAAAAC........",
    "....AAADLLLFAAAHLLIBAABFFFFFFFDDFFGDDFFFDDABAB........",
    "....AAADLLLGAAAHLLIBAACIILLLLLLLLLLLLLLLJIAAAB........",
    "....AAADLLLGAAAHLLHCAACILLLLLLHLLLLLLLLLLHBAAC........",
    "....AAADLLLGBBBHLLHCBACLLLHLHHHHLHHLHLLLJIAAAC........",
    "....AAADLLLGGGGHLLLFGGHLLLLJJJJJJJJJJJFFDDAAAB........",
    "....AAADLLLLLLLLLLLLLLLLLLJKKKKKKKKKKKBAAAAAAC........",
    "....AAADLLLLLHLLLLLLLLLLLHJKKKKKKKKKKKDAAABAAC........",
    "....AAADLLLLLLLHILLLLLLLLIJKKKKKKKKKKKBBABAAAC........",
    "....AAADLLLFCCCCCCFHLLHCCCCDCCCCCDDCDCHHHGAAAC........",
    "....AAADLLLFAAAAAABHLLHABAAAAAAAAAAAAAIIJHAAAC........",
    "....AAADJHJFAAAAAABIIJHBAAAAAAAAAAAAABHIIHAAAC........",
    "....AAADIIIDABAAAAAIIIGBAABBBABBABBBABHIIHBABC........",
    "....AAAABBBDEEECABAABBBEEEEEEEEEEEEEEEBBBBAAAC........",
    "....AAAAAAADEEECAAAAAAAEEEEEEEEEEEEEEEBAAAAAAC........",
    "....AAAAAAADEEECAAAAAABEEEEEEEEEEEEEEEBAAAAAAB........",
    "....CCCCCDCE.EEDBCCCCCDEE.............BCDDCCCD........",
  ];
  const SPRITE_W = SPRITE_ROWS[0].length, SPRITE_H = SPRITE_ROWS.length;
  // Decoded once at load, not per-frame: a plain 2D array of hex colors
  // (or null for transparent), avoiding a palette lookup on every cell of
  // every frame.
  const SPRITE_GRID = SPRITE_ROWS.map((row) =>
    Array.from(row, (ch) => (ch === "." ? null : SPRITE_PALETTE[ch]))
  );
  // How much bigger than the physics radius (tiger.r, used for collision
  // and catch distance) the sprite renders -- this pixel-exact art needs
  // real screen space to read clearly; cramming 54 columns into a tiny
  // area just turns back into mud. Deliberately smaller than an earlier
  // pass (3.6) that read as oversized in actual gameplay.
  const SPRITE_VISUAL_SCALE = 2.8;

  // Row 37 is where the legs visibly begin in the source art (identified
  // by rendering the grid with row-index gridlines and looking at it --
  // rows 0-33 are head/body, 33-37 is a gap, legs run 37-50). Everything
  // from here down gets shifted independently of the head/body for the
  // running animation, instead of moving the whole sprite as one block.
  const LEG_ROW_START = 37;
  // Larger than an earlier pass (1.4): at this sprite's smaller on-screen
  // size (SPRITE_VISUAL_SCALE 2.8), the smaller shift was reportedly too
  // subtle to read as animation at a glance.
  const MAX_LEG_SHIFT_CELLS = 3.5;

  // Undoable per the request that added it: flip this one constant back
  // to false to fully restore the crisp per-cell blocky look with zero
  // other changes. `true` pre-renders the sprite once to a small offscreen
  // canvas at native 54x54 resolution, then scales it up via drawImage
  // (browser-default bilinear filtering) instead of drawing one fillRect
  // per cell -- an actual smoothing/interpolation pass across neighboring
  // colors, not just antialiasing at cell seams.
  const SPRITE_SMOOTH_EDGES = true;

  let spriteCanvas = null;
  function getSpriteCanvas() {
    if (spriteCanvas) return spriteCanvas;
    spriteCanvas = document.createElement("canvas");
    spriteCanvas.width = SPRITE_W;
    spriteCanvas.height = SPRITE_H;
    const sctx = spriteCanvas.getContext("2d");
    for (let row = 0; row < SPRITE_H; row++) {
      for (let col = 0; col < SPRITE_W; col++) {
        const color = SPRITE_GRID[row][col];
        if (!color) continue;
        sctx.fillStyle = color;
        sctx.fillRect(col, row, 1, 1);
      }
    }
    return spriteCanvas;
  }

  function draw(ctx, tiger, eatProgress) {
    const p = eatProgress || 0;
    const bulge = p > 0 ? 1 + 0.35 * Math.sin(Math.min(1, p) * Math.PI) : 1;

    const cell = (tiger.r * SPRITE_VISUAL_SCALE * bulge) / SPRITE_W;
    const originX = -SPRITE_W * cell / 2;
    const originY = -SPRITE_H * cell * 0.65;
    const running = tiger.chasing && !tiger.caught;
    const bob = running ? Math.sin(tiger.runPhase) * cell * 1.5 : 0;
    // No second hand-authored pose exists for this art (it's a single real
    // reference image, not a procedural shape with swappable cell-lists),
    // so "running" is a leg-band shear (legs swing opposite the body's
    // slight counter-lean) plus a small whole-sprite bob, rather than a
    // true alternating-frame walk cycle.
    const legShift = running ? Math.sin(tiger.runPhase) * MAX_LEG_SHIFT_CELLS * cell : 0;

    ctx.save();
    ctx.translate(tiger.x, tiger.y + bob);

    // Orientation: always mirror left/right so the sprite faces whichever
    // side the player is actually on, then add a bounded vertical tilt
    // (not a full rotation) when the player is above or below -- rotating
    // this sprite all the way to point straight up/down would flip a
    // ground-standing creature upside down, since rotation reverses both
    // axes together where a real quadruped's legs need to stay "down"
    // regardless of which way it's facing.
    const dirX = Math.cos(tiger.facing || 0), dirY = Math.sin(tiger.facing || 0);
    const facingLeft = dirX < -0.001;
    if (facingLeft) ctx.scale(-1, 1);
    const MAX_TILT = 0.35; // radians, ~20 degrees
    let tilt = Math.max(-1, Math.min(1, dirY)) * MAX_TILT;
    if (facingLeft) tilt = -tilt; // keep the tilt direction visually consistent after the mirror
    ctx.rotate(tilt);

    const upperH = LEG_ROW_START, lowerH = SPRITE_H - LEG_ROW_START;

    if (SPRITE_SMOOTH_EDGES) {
      const canvas = getSpriteCanvas();
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(canvas, 0, 0, SPRITE_W, upperH, originX, originY, SPRITE_W * cell, upperH * cell);
      ctx.drawImage(
        canvas, 0, upperH, SPRITE_W, lowerH,
        originX + legShift, originY + upperH * cell, SPRITE_W * cell, lowerH * cell
      );
    } else {
      // Snap every cell's edges to whole device pixels: fillRect
      // antialiases fractional coordinates same as any other shape, and at
      // this sprite's sub-2px cell size that would soften every single
      // cell boundary -- rounding each edge (not just offsetting the
      // size) keeps neighboring cells seamless AND crisp, the actual
      // "pixel art" look rather than a blurred wash of the same colors.
      for (let row = 0; row < SPRITE_H; row++) {
        const rowShift = row >= LEG_ROW_START ? legShift : 0;
        const y0 = Math.round(originY + row * cell), y1 = Math.round(originY + (row + 1) * cell);
        for (let col = 0; col < SPRITE_W; col++) {
          const color = SPRITE_GRID[row][col];
          if (!color) continue;
          const x0 = Math.round(originX + rowShift + col * cell), x1 = Math.round(originX + rowShift + (col + 1) * cell);
          ctx.fillStyle = color;
          ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
        }
      }
    }
    ctx.restore();
  }

  // Sleeping pose -- curled up, eyes closed, legs tucked under (via a
  // uniform vertical squash rather than touching the pixel grid itself,
  // which pulls the leg rows up beneath the body without needing a second
  // hand-authored sprite), with a few small drifting "z"s. Level 19's
  // sneak-past-the-tiger mechanic draws this instead of draw() while its
  // own tiger is still dormant; `t` is seconds since the tiger fell
  // asleep, driving the z's rise-and-fade loop.
  const SLEEP_CURL = 0.62; // vertical squash -- pulls the legs up under the body
  const SLEEP_Z_COUNT = 3;
  const SLEEP_Z_CYCLE = 2.2; // seconds per z's full rise-and-fade loop
  function drawSleeping(ctx, tiger, t) {
    const cell = (tiger.r * SPRITE_VISUAL_SCALE) / SPRITE_W;
    const originX = -SPRITE_W * cell / 2;
    const originY = -SPRITE_H * cell * 0.65;
    const settleY = tiger.r * 0.5; // sits a little lower than the standing pose, like a curled body resting on the ground

    ctx.save();
    ctx.translate(tiger.x, tiger.y + settleY);
    ctx.scale(1, SLEEP_CURL);
    const canvas = getSpriteCanvas();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(canvas, 0, 0, SPRITE_W, SPRITE_H, originX, originY, SPRITE_W * cell, SPRITE_H * cell);
    ctx.restore();

    // Closed eye -- a short dark arc drawn directly over the curled
    // sprite's own eye position, rather than hand-editing the source pixel
    // grid for a pose this game only ever shows in one level.
    ctx.save();
    ctx.translate(tiger.x + cell * 4, tiger.y + settleY + originY * SLEEP_CURL * 0.55);
    ctx.strokeStyle = "#1a0f08";
    ctx.lineWidth = Math.max(1.5, cell * 1.3);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(0, 0, cell * 3, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
    ctx.restore();

    // Three "z"s, each a third of a cycle behind the last, rising and
    // fading -- always at least one visible.
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let i = 0; i < SLEEP_Z_COUNT; i++) {
      const phase = ((t / SLEEP_Z_CYCLE) + i / SLEEP_Z_COUNT) % 1;
      const x = tiger.x + cell * 6 + phase * cell * 10;
      const y = tiger.y + originY * SLEEP_CURL - cell * 4 - phase * cell * 20;
      const alpha = Math.sin(phase * Math.PI); // fades in, peaks, fades out
      ctx.globalAlpha = Math.max(0, alpha) * 0.85;
      ctx.fillStyle = "#cfe0ff";
      ctx.font = `bold ${Math.max(9, Math.round(cell * (5 + phase * 3)))}px system-ui, sans-serif`;
      ctx.fillText("z", x, y);
    }
    ctx.restore();
  }

  // Comic "being eaten" sequence -- flails, shrinks, fades. Deliberately
  // NOT built on engine-core's drawPlayerFigure/drawStickFigure: that pose
  // system keeps a single module-level animation clock meant for exactly
  // one call per frame, and a level calling both its own drawPlayer AND
  // this in the same frame (or drawing an eaten figure at a different
  // position than the live player) would corrupt that shared clock. This
  // draws its own simple wiggling figure instead, so it's always safe to
  // call alongside whatever a level already does for its own player.
  function drawEaten(ctx, player, progress, playerR) {
    const r = playerR || 13;
    const shrink = Math.max(0.05, 1 - progress);
    ctx.save();
    ctx.translate(player.x, player.y);
    ctx.globalAlpha = Math.max(0, 1 - progress * 1.3);
    ctx.strokeStyle = "#eee";
    ctx.lineWidth = Math.max(1.5, r * 0.16);
    ctx.lineCap = "round";
    const wob = Math.sin(progress * 50) * r * 0.5 * (1 - progress);

    ctx.beginPath();
    ctx.moveTo(0, -r * 0.6 * shrink); ctx.lineTo(0, r * 0.9 * shrink);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, -r * 0.5 * shrink); ctx.lineTo(wob, -r * 1.1 * shrink);
    ctx.moveTo(0, -r * 0.5 * shrink); ctx.lineTo(-wob, -r * 1.1 * shrink);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, r * 0.9 * shrink); ctx.lineTo(wob * 0.6, r * 1.4 * shrink);
    ctx.moveTo(0, r * 0.9 * shrink); ctx.lineTo(-wob * 0.6, r * 1.4 * shrink);
    ctx.stroke();

    ctx.fillStyle = "#eee";
    ctx.beginPath(); ctx.arc(0, -r * 0.9 * shrink, r * 0.42 * shrink, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  return { preload, spawn, reset, update, draw, drawSleeping, drawEaten };
})();
