"use strict";

// ============================================================================
// Polish pass toggle — set to false to fully disable every visual/audio
// addition the polish-pass block at the bottom of this file makes (the
// per-level title card, the canvas frame/vignette, and the win-state
// squash-bounce + screen flash + victory clip), restoring the pre-polish
// appearance and behavior exactly, with no other code changes needed
// anywhere. Everything the polish pass does checks this flag first --
// when false, no DOM is injected, no listeners are attached, no polish
// audio is loaded, and nothing in any level's own index.html/style.css/
// game.js needs to change either way (the whole pass lives in this one
// file, added on top, never rewritten in place).
// ============================================================================
const POLISH_ENABLED = true;

// Shared engine, step 1: input, collision, the core loop, and fog-of-war
// rendering — the pieces that were byte-identical (or near enough) across
// every level's own game.js, hand-copied 8 times. Loaded as a plain
// <script> before a level's own maze-data.js/audio.js/game.js, same
// global-script convention already used for MAZE and SFX — no build step,
// no bundler, nothing changes about how these projects are served.
//
// Nothing in here knows about any specific level's puzzle logic. It only
// owns:
//   - movement/collision ("physics")
//   - input (virtual stick + keyboard)
//   - the requestAnimationFrame loop
//   - the fog-of-war render wrapper
//   - the default player visual (deliberately a swappable hook — see
//     Engine.drawPlayer below — so future work like the planned stick-
//     figure animation is a change to ONE file, not eight)
//   - the streak-dampened coin flip used by several levels' fork/decoy
//     randomization
//
// CONTRACT a level's game.js needs to satisfy to use these helpers:
//   - a `floorList()` function returning the CURRENT array of floor rects
//     to collide against (flat levels: Object.values(MAZE.floors);
//     room-chain levels: Object.values(currentFloors()))
//   - MAZE.playerR for the collision radius
//   - #stickBase / #stickKnob elements in the page (every level's HTML
//     already has these)
//
// Everything is exposed on one global `Engine` object, matching how MAZE
// and SFX are already referenced.

// play.html (the seamless-audio shell) exposes window.__shell to the game
// pages it hosts in its iframe; null on a standalone page. Audio elements
// built through the shell's own Audio constructor belong to the shell's
// document, so they keep playing when this page navigates away -- see
// shared/music.js's "Shell mode" section for the consuming side.
function shellBridge() {
  try { return window.parent !== window && window.parent.__shell ? window.parent.__shell : null; }
  catch (e) { return null; }
}

const Engine = (() => {
  // ==========================================================================
  // Collision — identical floor-rect-union approach every level already used.
  // ==========================================================================

  function nearestPointInRect(px, py, rect, margin) {
    const x0 = rect.x + margin, y0 = rect.y + margin, x1 = rect.x + rect.w - margin, y1 = rect.y + rect.h - margin;
    return { x: Math.max(x0, Math.min(px, x1)), y: Math.max(y0, Math.min(py, y1)) };
  }
  function isInsideAnyFloor(px, py, margin, floors) {
    for (const r of floors) {
      if (px >= r.x + margin && px <= r.x + r.w - margin && py >= r.y + margin && py <= r.y + r.h - margin) return true;
    }
    return false;
  }
  function isInsideRect(px, py, rect, margin) {
    return px >= rect.x + margin && px <= rect.x + rect.w - margin && py >= rect.y + margin && py <= rect.y + rect.h - margin;
  }
  function resolveFloor(px, py, floors, playerR) {
    if (isInsideAnyFloor(px, py, playerR, floors)) return { x: px, y: py };
    let best = null, bestDist = Infinity;
    for (const r of floors) {
      const p = nearestPointInRect(px, py, r, playerR);
      const d = Math.hypot(px - p.x, py - p.y);
      if (d < bestDist) { bestDist = d; best = p; }
    }
    return best;
  }

  // ==========================================================================
  // Input — virtual stick (pointer-based) + keyboard, keyboard taking
  // priority when both are active. Same behavior every level already had.
  // ==========================================================================

  function initInput() {
    const stickBase = document.getElementById("stickBase");
    const stickKnob = document.getElementById("stickKnob");
    const STICK_MAX = 45;
    let stickPointerId = null, stickCenter = { x: 0, y: 0 }, stickVec = { x: 0, y: 0 };

    function stickStart(e) {
      const rect = stickBase.getBoundingClientRect();
      stickCenter = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      stickPointerId = e.pointerId;
      stickBase.classList.add("active");
      stickBase.setPointerCapture(e.pointerId);
      stickMove(e);
    }
    function stickMove(e) {
      if (e.pointerId !== stickPointerId) return;
      const dx = e.clientX - stickCenter.x, dy = e.clientY - stickCenter.y;
      const mag = Math.hypot(dx, dy), clamped = Math.min(mag, STICK_MAX);
      const nx = mag > 0 ? dx / mag : 0, ny = mag > 0 ? dy / mag : 0;
      stickKnob.style.transform = `translate(${nx * clamped}px, ${ny * clamped}px)`;
      stickVec = { x: (nx * clamped) / STICK_MAX, y: (ny * clamped) / STICK_MAX };
    }
    function stickEnd(e) {
      if (e.pointerId !== stickPointerId) return;
      stickPointerId = null;
      stickVec = { x: 0, y: 0 };
      stickKnob.style.transform = "translate(0,0)";
      stickBase.classList.remove("active");
    }
    stickBase.addEventListener("pointerdown", stickStart);
    stickBase.addEventListener("pointermove", stickMove);
    stickBase.addEventListener("pointerup", stickEnd);
    stickBase.addEventListener("pointercancel", stickEnd);

    const KEY_MAP = { ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] };
    const heldKeys = new Set();
    window.addEventListener("keydown", (e) => { if (KEY_MAP[e.code]) heldKeys.add(e.code); });
    window.addEventListener("keyup", (e) => { heldKeys.delete(e.code); });
    function computeKeyVec() {
      let x = 0, y = 0;
      for (const code of heldKeys) { x += KEY_MAP[code][0]; y += KEY_MAP[code][1]; }
      const mag = Math.hypot(x, y);
      return mag > 0 ? { x: x / mag, y: y / mag } : { x: 0, y: 0 };
    }

    // Keyboard wins over the stick when both are active — same rule every
    // level already followed, now centralized instead of re-derived per file.
    function getMoveVec() {
      const kv = computeKeyVec();
      const vec = (kv.x !== 0 || kv.y !== 0) ? kv : stickVec;
      // Every level already calls this once per frame to drive its own
      // player movement, so it's a free, universal hook for Music's own
      // death-streak escalation (see shared/music.js's noteDeath()/
      // notePlayerMoved()) -- no level needs to call this itself.
      const isMoving = vec.x !== 0 || vec.y !== 0;
      if (typeof Music !== "undefined" && Music.notePlayerMoved) {
        Music.notePlayerMoved(isMoving);
      }
      // Same free per-frame hook, for shared/stats.js's own approximate
      // "paces walked" flavor counter.
      if (typeof Stats !== "undefined" && Stats.recordStepTick) {
        Stats.recordStepTick(isMoving);
      }
      return vec;
    }

    return { getMoveVec };
  }

  // ==========================================================================
  // Interact input — a second, decoupled action alongside movement, for
  // rooms with a physical prop the player deliberately ticks forward/
  // backward (starting with shared/dial-pedestal.js's own dial pedestals).
  // Raw input capture only: this function has no idea what a "pedestal" is
  // or where one is standing -- it just exposes two one-shot flags,
  // consumed by whatever opt-in prop module owns proximity-gating them.
  //
  //   - Keyboard: Q = one "backward" tick, E = one "forward" tick.
  //     `event.repeat` (the standard KeyboardEvent flag set true on every
  //     OS-level auto-repeated keydown while a key stays held) is filtered
  //     out here -- this alone is what makes "hold the key, get exactly
  //     one tick" true, with no extra debounce timer needed.
  //   - Touch: two small circular buttons, injected once (same "scoped
  //     <style> + DOM, no per-level HTML" approach the polish pass below
  //     already uses for its own title card), hidden until a level's prop
  //     logic calls setInteractUIVisible(true). A plain `pointerdown` per
  //     button already fires exactly once per physical tap -- native touch
  //     has no OS auto-repeat the way a held key does, so no extra
  //     filtering is needed on that side.
  //   - takeBackward()/takeForward(): call-and-clear. Whatever calls these
  //     each frame is the only thing that can ever consume a given tick.
  // ==========================================================================

  function initInteract() {
    let pendingBackward = false, pendingForward = false;

    window.addEventListener("keydown", (e) => {
      if (e.repeat) return;
      if (e.code === "KeyQ") pendingBackward = true;
      else if (e.code === "KeyE") pendingForward = true;
    });

    const style = document.createElement("style");
    style.textContent = `
      .interact-zone {
        position: absolute; right: 30px; bottom: 50px; z-index: 4;
        display: none; gap: 14px;
      }
      .interact-zone.interact-visible { display: flex; }
      .interact-btn {
        width: 56px; height: 56px; border-radius: 50%;
        background: rgba(255,255,255,0.08);
        border: 1px solid rgba(255,255,255,0.25);
        color: rgba(255,255,255,0.8);
        font-size: 22px; line-height: 1;
        display: flex; align-items: center; justify-content: center;
        touch-action: none; user-select: none;
      }
      .interact-btn:active { background: rgba(255,255,255,0.25); }
    `;
    document.head.appendChild(style);

    const zone = document.createElement("div");
    zone.className = "interact-zone";
    const backBtn = document.createElement("div");
    backBtn.className = "interact-btn";
    backBtn.textContent = "◀"; // ◀
    const fwdBtn = document.createElement("div");
    fwdBtn.className = "interact-btn";
    fwdBtn.textContent = "▶"; // ▶
    zone.appendChild(backBtn);
    zone.appendChild(fwdBtn);
    const appEl = document.getElementById("app");
    if (appEl) appEl.appendChild(zone);

    backBtn.addEventListener("pointerdown", (e) => { e.preventDefault(); pendingBackward = true; });
    fwdBtn.addEventListener("pointerdown", (e) => { e.preventDefault(); pendingForward = true; });

    function takeBackward() {
      if (!pendingBackward) return false;
      pendingBackward = false;
      return true;
    }
    function takeForward() {
      if (!pendingForward) return false;
      pendingForward = false;
      return true;
    }
    function setInteractUIVisible(visible) {
      zone.classList.toggle("interact-visible", !!visible);
    }

    return { takeBackward, takeForward, setInteractUIVisible };
  }

  // ==========================================================================
  // Core loop — owns requestAnimationFrame and dt clamping (the 0.05s cap
  // every level already used, to keep a slow/backgrounded tab from taking
  // one huge simulation step on return). Calls the level's own update(dt)
  // and render() every frame.
  // ==========================================================================

  function startLoop(update, render) {
    let lastTime = null;
    function step(now) {
      if (lastTime === null) lastTime = now;
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      update(dt);
      render();
      requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  // ==========================================================================
  // Fog-of-war render wrapper — the clear+black-fill+circle-clip+ring-stroke
  // boilerplate every level's render() repeated, with drawScene() as the
  // level-specific contents (floors, decor, orbs, player, ...) drawn inside
  // the clip.
  // ==========================================================================

  // Every ordinary corridor-scale level just hardcodes FOG_RADIUS=130 in
  // its own game.js. The room+rocks family (levels 13-18) shares one much
  // bigger room (400x260) that 130 doesn't come close to covering from its
  // own center, so those levels compute their own FOG_RADIUS from that
  // room's rect instead -- see this function. Any future level built
  // around a similarly (or differently) large room just needs to call
  // this with ITS OWN room rect in its own maze-data.js to get a fog halo
  // sized to match automatically, rather than a developer having to
  // notice the mismatch and hand-tune a bigger magic number themselves.
  // Half the room's own diagonal (so the fog reaches every corner from
  // center) plus a margin (so a sliver of whatever's just past the walls
  // -- a corridor mouth, a torch -- still peeks in too), floored at the
  // project's own baseline 130 so this only ever GROWS the halo for a
  // bigger room, never shrinks it for a smaller one.
  const BASELINE_FOG_RADIUS = 130;
  function fogRadiusForRoom(rect, opts) {
    opts = opts || {};
    const margin = opts.margin != null ? opts.margin : 30;
    const min = opts.min != null ? opts.min : BASELINE_FOG_RADIUS;
    const halfDiagonal = Math.hypot(rect.w, rect.h) / 2;
    return Math.max(min, halfDiagonal + margin);
  }

  // How far beyond fogRadius a torch's own glow can still faintly bleed
  // through -- see the distant-torch-glow block below.
  const TORCH_BLEED_RANGE = 90;

  // `opts.torches` (optional): the current room's own torch list (same
  // array a level already passes to Engine.drawTorches) -- when given,
  // any torch beyond the fog's hard edge but still within
  // TORCH_BLEED_RANGE gets a faint, distance-falloff glow bled through
  // the darkness, a soft "something's out there" anchor toward corridors
  // and rooms not yet close enough to fully reveal. Omit it (every
  // existing call site, unchanged) and this is a no-op -- the fog renders
  // exactly as it always has.
  // "Slightly bigger, same proportions" halo -- every caller keeps passing
  // its own unchanged FOG_RADIUS constant; the enlargement (and the
  // torch-bleed threshold that has to track it) lives in this one place.
  const FOG_HALO_SCALE = 1.15;

  function renderWithFog(ctx, canvasW, canvasH, player, fogRadius, drawScene, opts) {
    opts = opts || {};
    const radius = fogRadius * FOG_HALO_SCALE;
    ctx.clearRect(0, 0, canvasW, canvasH);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, canvasW, canvasH);

    // Drawn unclipped, then dimmed by the torch-light gradient below --
    // same end result as the old hard circular clip (nothing beyond
    // radius ever shows, since the gradient's last stop is opaque
    // black and a canvas radial gradient holds that color past its own
    // outer radius too), but with a gradual falloff approaching the edge
    // instead of a crisp cutoff.
    drawScene();

    // Torch-carried falloff: full brightness at the player's own position,
    // a slight dim beginning almost immediately, then a steady fade the
    // rest of the way out to fully opaque black at the halo's edge --
    // reads as a torch the player is holding, not a flashlight cutting a
    // clean circle. Purely a paint-order change: fogRadius itself, and
    // every distance/trigger check built on it elsewhere, is untouched.
    const grad = ctx.createRadialGradient(player.x, player.y, 0, player.x, player.y, radius);
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(0.25, "rgba(0,0,0,0.15)");
    grad.addColorStop(1, "rgba(0,0,0,1)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvasW, canvasH);

    if (opts.torches && opts.torches.length) {
      const c = opts.torchColor || DEFAULT_TORCH_COLOR;
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (const t of opts.torches) {
        const d = Math.hypot(t.x - player.x, t.y - player.y);
        if (d <= radius || d > radius + TORCH_BLEED_RANGE) continue;
        const falloff = 1 - (d - radius) / TORCH_BLEED_RANGE;
        const alpha = 0.35 * falloff * falloff; // faint, and fades fast near the outer edge
        const r = 30;
        const grad = ctx.createRadialGradient(t.x, t.y, 0, t.x, t.y, r);
        grad.addColorStop(0, `rgba(${c.r},${c.g},${c.b},${alpha})`);
        grad.addColorStop(1, `rgba(${c.r},${c.g},${c.b},0)`);
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(t.x, t.y, r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    // No hard-edge ring drawn anymore -- a crisp boundary line would fight
    // the soft torch-light falloff above; the gradient's own fade is the
    // only edge cue now.

    // Polish pass: the animated grayscale pixel-noise vignette border (see
    // drawPolishVignette below). Drawn last, after the fog gradient above,
    // so it's a stable frame around the whole canvas rather than something
    // the fog or the player's position affects.
    // The one guarded call in this whole function that isn't original --
    // everything else above is untouched.
    if (POLISH_ENABLED) drawPolishVignette(ctx, canvasW, canvasH);
  }

  // A handful of rooms across the project (escape-room finales, mostly)
  // are deliberately "noFog" -- fully lit, no player-carried torch, so the
  // whole space reads at once instead of through a moving circle. Left
  // completely flat, though, that read as an undecorated rectangle rather
  // than a genuinely LIT room. This gives it the same torch-light falloff
  // renderWithFog's own gradient uses (identical stop values), just
  // centered on the canvas itself and reaching all the way out to the
  // farthest corner -- so the fade stays concentrated at the very edges/
  // corners of the screen (a straight edge's midpoint only dims partway,
  // a true corner goes fully dark) rather than eating into the room's own
  // interior, since these rooms are built to fit inside the canvas with
  // margin to spare.
  function renderNoFog(ctx, canvasW, canvasH, drawScene) {
    ctx.clearRect(0, 0, canvasW, canvasH);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, canvasW, canvasH);

    drawScene();

    const cx = canvasW / 2, cy = canvasH / 2;
    const radius = Math.hypot(cx, cy);
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(0.25, "rgba(0,0,0,0.15)");
    grad.addColorStop(1, "rgba(0,0,0,1)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvasW, canvasH);

    if (POLISH_ENABLED) drawPolishVignette(ctx, canvasW, canvasH);
  }

  // ==========================================================================
  // Screen shake — a tiny, brief random canvas jitter for hard impacts
  // (the Minotaur's charge landing on a wall, a floor trap giving way). A
  // level calls Engine.triggerScreenShake(...) at the moment of impact and
  // Engine.applyScreenShake(ctx) at the very top of its own render()
  // (wrapped in its own save/restore, before any drawing) every frame --
  // a no-op once the shake's short duration has elapsed.
  // ==========================================================================

  let shakeMagnitude = 0;
  let shakeUntil = 0;

  function triggerScreenShake(magnitude, durationSec) {
    shakeMagnitude = magnitude;
    shakeUntil = performance.now() + durationSec * 1000;
  }
  function applyScreenShake(ctx) {
    if (performance.now() >= shakeUntil) return;
    const dx = (Math.random() - 0.5) * 2 * shakeMagnitude;
    const dy = (Math.random() - 0.5) * 2 * shakeMagnitude;
    ctx.translate(dx, dy);
  }

  // ==========================================================================
  // Dust puffs — a handful of small expanding, fading grey circles for a
  // physical impact (the Minotaur crashing into a wall). One shared
  // particle list (this file is a singleton per page, same as everything
  // else here) -- a level calls Engine.spawnDust(x, y) once per impact,
  // Engine.updateDust(dt) once per frame, and Engine.drawDust(ctx) in its
  // own render pass wherever it wants the puffs layered.
  // ==========================================================================

  let dustParticles = [];

  function spawnDust(x, y, opts) {
    opts = opts || {};
    const count = opts.count || (6 + Math.floor(Math.random() * 3)); // 6-8
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 40 + Math.random() * 70;
      dustParticles.push({
        x, y,
        vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        r: 4 + Math.random() * 4,
        age: 0, life: 0.5,
      });
    }
  }
  function updateDust(dt) {
    for (let i = dustParticles.length - 1; i >= 0; i--) {
      const p = dustParticles[i];
      p.age += dt;
      if (p.age >= p.life) { dustParticles.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= 0.9; p.vy *= 0.9; // drag -- the puff slows as it expands
    }
  }
  function drawDust(ctx) {
    for (const p of dustParticles) {
      const t = p.age / p.life;
      const alpha = 0.5 * (1 - t);
      const r = p.r * (1 + t * 1.8); // expanding
      ctx.fillStyle = `rgba(160,160,160,${alpha})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
    }
  }

  // ==========================================================================
  // Polish pass: animated grayscale pixel-noise vignette border, replacing
  // the flat CSS box-shadow frame an earlier polish pass used. Built from
  // three pre-recolored variants of the user-supplied reference art
  // ("map border.png", desaturated to grayscale and re-derived to a real
  // per-pixel alpha channel by scripts/make_vignette.py -- see that file
  // for exactly how) rather than anything generated here. Cross-fading
  // slowly between the three at runtime is what makes it "very subtly
  // animated" without redoing any per-pixel work in JS every frame.
  //
  // Gated by POLISH_ENABLED at the single call site above -- this function
  // and the images it loads are otherwise inert.
  // ==========================================================================

  // 20s full loop -- the three variants now differ from each other much
  // more (see scripts/make_vignette.py's v2, blended-mist rewrite), so
  // the cycle was lengthened alongside that to keep the drift reading as
  // slow, ambient mist rather than an "active"-looking flicker.
  const VIGNETTE_CYCLE_SEC = 20;
  const VIGNETTE_BASE_PATH = "vignette-"; // + N + ".png", resolved below per level depth

  let vignetteImages = null; // Image[3] once loading has started

  function ensureVignetteImages() {
    if (vignetteImages) return vignetteImages;
    if (typeof document === "undefined" || typeof Image === "undefined") return null;
    const inSubfolder = typeof location !== "undefined" && /\/level\d+\//.test(location.pathname);
    const dir = inSubfolder ? "../shared/" : "shared/";
    vignetteImages = [1, 2, 3].map((n) => {
      const img = new Image();
      img.src = dir + VIGNETTE_BASE_PATH + n + ".png";
      return img;
    });
    return vignetteImages;
  }

  // Manual "background-size: cover" scale+crop -- fills the full
  // canvasW x canvasH rect with no distortion, cropping whichever axis of
  // the (square) source has room to spare rather than stretching it.
  function drawImageCover(ctx, img, canvasW, canvasH) {
    const scale = Math.max(canvasW / img.naturalWidth, canvasH / img.naturalHeight);
    const visW = canvasW / scale, visH = canvasH / scale;
    const srcX = (img.naturalWidth - visW) / 2, srcY = (img.naturalHeight - visH) / 2;
    ctx.drawImage(img, srcX, srcY, visW, visH, 0, 0, canvasW, canvasH);
  }

  function drawPolishVignette(ctx, canvasW, canvasH) {
    const images = ensureVignetteImages();
    if (!images) return;
    const [a, b, c] = images;
    if (!a.complete || !b.complete || !c.complete || !a.naturalWidth) return; // still loading -- skip this frame rather than draw nothing forever

    const now = (typeof performance !== "undefined" && performance.now) ? performance.now() / 1000 : Date.now() / 1000;
    const segment = VIGNETTE_CYCLE_SEC / 3;
    const phase = (now % VIGNETTE_CYCLE_SEC) / segment;
    const index = Math.floor(phase);
    const frac = phase - index;
    const current = images[index % 3];
    const next = images[(index + 1) % 3];

    ctx.save();
    ctx.globalAlpha = 1 - frac;
    drawImageCover(ctx, current, canvasW, canvasH);
    ctx.globalAlpha = frac;
    drawImageCover(ctx, next, canvasW, canvasH);
    ctx.restore();
  }

  // ==========================================================================
  // Player render — a stick figure with three poses: running (legs/arms
  // swing) while actually moving, idle-standing right after stopping, and
  // — once motionless for IDLE_THINK_DELAY seconds — a head-scratching
  // "thinking" pose. Non-directional by design (no facing/rotation), same
  // visual footprint as the plain-circle-plus-ring it replaces, so no
  // level's geometry or collision margins needed to change.
  //
  // The pose is driven by the figure's own clock and by comparing the
  // player's position frame-to-frame — not by anything a level passes in —
  // so both entry points below (drawPlayer, the self-contained default; and
  // drawPlayerFigure, for levels layering their own transform/color effects
  // around the shape) keep exactly the signature they always had. Only one
  // of the two is ever called per rendered frame per level, so the shared
  // clock below advances exactly once per frame regardless of which path
  // a given level uses.
  // ==========================================================================

  const IDLE_THINK_DELAY = 2.0;      // seconds motionless before scratching starts
  const MOVING_SPEED_THRESHOLD = 12; // px/s below this counts as "stopped"
  const RUN_CYCLE_RATE = 9;          // radians/sec while moving — a fixed cadence, not tied to actual speed, so it reads as a natural walk regardless of a level's MAX_SPEED tuning

  let animLastTime = null;
  let animLastPos = null;
  let animIdleTimer = 0;
  let animRunPhase = 0;

  // Fourth pose — "interacting," a brief arm-extend for each discrete tick
  // at a dial pedestal (or any future interact-driven prop). Purely an
  // external trigger (shared/dial-pedestal.js calls triggerInteractPose()
  // the instant a tick is actually applied) rather than anything derived
  // from position/movement the way the other three poses are -- updatePose
  // just checks whether that trigger's own short window is still open.
  const INTERACT_POSE_DURATION = 0.35; // seconds
  let interactPoseUntil = 0;
  function triggerInteractPose() {
    const now = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
    interactPoseUntil = now + INTERACT_POSE_DURATION * 1000;
  }

  // ==========================================================================
  // Idle voice — the player character audibly "waiting" for the person to
  // move: a soft mmm/hmm murmur after a short pause, an "Ah, I get it" once
  // the pause runs long, each paired with a speech-bubble-style icon over
  // the head. Both cues fire at most once per idle stretch (reset the
  // instant the player moves again), driven off the same idle clock
  // IDLE_THINK_DELAY already tracks — this is a second, independent
  // threshold pair layered on top of it, not a replacement.
  // ==========================================================================

  const IDLE_MURMUR_DELAY = 1.0; // seconds motionless before the first mmm/hmm
  const IDLE_AH_DELAY = 4.0;     // seconds motionless before the "Ah" qualifies (still doesn't fire until the player actually moves)
  const IDLE_AH_ICON_HOLD = 1.0; // seconds the "!" stays up after the Ah fires, so it's visible while already moving again
  const IDLE_VOICE_VOLUME = 0.55;
  const FALL_SCREAM_VOLUME = IDLE_VOICE_VOLUME * 0.75; // the base 0.55 everything else uses, further cut by an additional 75% -- these were too loud even at 0.55 alone

  let idleSamples = null; // key -> HTMLAudioElement[], set by initIdleVoice()
  let idleMurmurFired = false;
  let idleAhArmed = false;  // idle stretch reached IDLE_AH_DELAY -- fires the instant movement resumes, not before
  let idleIcon = null;      // "question" | "exclaim" | null
  let idleIconTimer = 0;
  let idleAhHoldTimer = 0;  // counts down while moving, keeping "!" visible briefly post-trigger

  // A level calls this once at boot (same moment it unlocks its own SFX —
  // no user-gesture requirement for construction, matching Tiger.preload's
  // convention). basePath must resolve to the shared Sounds/ folder from
  // that level's own location: "Sounds/" for the root level, "../Sounds/"
  // for every level1-style subfolder.
  function initIdleVoice(basePath) {
    if (idleSamples) return;
    const dir = basePath || "";
    const FILES = {
      murmur: ["hmm long.mp3", "hmm short.mp3", "mmm down.mp3", "mmm up.mp3"],
      ah: ["Ah (I get it).mp3"],
      fall: ["falling scream 1.mp3", "falling scream 2.mp3", "falling scream 3.mp3"],
      uhoh: ["uh-oh 2.mp3", "Uh-oh 1.mp3"],
      zap: ["electrified 1.mp3", "electrified 2.mp3"],
      stone: ["stone 1.mp3", "stone 2.mp3"],
    };
    idleSamples = {};
    for (const [key, names] of Object.entries(FILES)) {
      idleSamples[key] = names.map((n) => {
        const a = new Audio(dir + encodeURIComponent(n));
        a.preload = "auto";
        return a;
      });
    }
  }

  function playIdleSample(key, volume) {
    if (!idleSamples) return;
    const list = idleSamples[key];
    if (!list || !list.length) return;
    const src = list[Math.floor(Math.random() * list.length)];
    const node = src.cloneNode(); // lets overlapping plays coexist
    node.volume = volume;
    node.play().catch(() => {});
  }

  // For a level's own death/fall outcome — "falls to their death" or
  // "dies to the wrong escape orb" — to call directly, independent of the
  // idle-murmur clock above.
  function playFallScream() {
    playIdleSample("fall", FALL_SCREAM_VOLUME);
  }

  // A collapse/alarm sequence starting (real or false) — a comic "uh oh"
  // reaction layered alongside whatever alarm SFX the level itself plays.
  function playUhOh() {
    playIdleSample("uhoh", IDLE_VOICE_VOLUME);
  }

  // Every level's electrified-wall stun, replacing the old per-level synth
  // buzz — one of two recorded zap clips, picked at random each contact.
  function playElectrifyClip() {
    playIdleSample("zap", IDLE_VOICE_VOLUME);
  }

  // A correct tile/stone step -- one of two recorded clips, picked at
  // random each step, same "recorded clip replacing a per-level synth
  // cue" shape as playElectrifyClip.
  function playStoneStep() {
    playIdleSample("stone", IDLE_VOICE_VOLUME);
  }

  function updatePose(player) {
    const now = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
    const dt = animLastTime === null ? 0 : Math.min((now - animLastTime) / 1000, 0.1);
    animLastTime = now;

    let speed = 0;
    if (animLastPos && dt > 0) {
      const dist = Math.hypot(player.x - animLastPos.x, player.y - animLastPos.y);
      speed = dist / dt;
    }
    animLastPos = { x: player.x, y: player.y };

    const moving = speed > MOVING_SPEED_THRESHOLD;
    if (moving) {
      animIdleTimer = 0;
      animRunPhase += dt * RUN_CYCLE_RATE;
      idleMurmurFired = false;
      if (idleAhArmed) {
        // The idle stretch that just ended ran past IDLE_AH_DELAY -- the Ah
        // and "!" fire right now, on the resumed movement, not while they
        // were still standing still.
        idleAhArmed = false;
        playIdleSample("ah", IDLE_VOICE_VOLUME);
        idleIcon = "exclaim";
        idleIconTimer = 0;
        idleAhHoldTimer = IDLE_AH_ICON_HOLD;
      } else if (idleAhHoldTimer > 0) {
        idleAhHoldTimer = Math.max(0, idleAhHoldTimer - dt);
        idleIconTimer += dt;
        if (idleAhHoldTimer === 0) { idleIcon = null; idleIconTimer = 0; }
      } else {
        idleIcon = null;
        idleIconTimer = 0;
      }
    } else {
      animIdleTimer += dt;
      animRunPhase = 0;
      if (!idleMurmurFired && animIdleTimer >= IDLE_MURMUR_DELAY) {
        idleMurmurFired = true;
        playIdleSample("murmur", IDLE_VOICE_VOLUME);
        idleIcon = "question";
        idleIconTimer = 0;
      }
      if (animIdleTimer >= IDLE_AH_DELAY) idleAhArmed = true;
      if (idleIcon) idleIconTimer += dt;
    }

    const thinking = !moving && animIdleTimer >= IDLE_THINK_DELAY;
    const interacting = now < interactPoseUntil;
    return {
      moving, thinking, interacting, runPhase: animRunPhase, thinkTime: thinking ? animIdleTimer - IDLE_THINK_DELAY : 0,
      icon: idleIcon, iconTime: idleIconTimer,
    };
  }

  // Draws the figure at the CURRENT canvas origin/transform — the caller is
  // responsible for any translate/scale/rotate/alpha (this is what lets
  // level 1/2/8 layer their own jitter/spin/squish effects around it,
  // exactly as they did around the old plain circle).
  function drawStickFigure(ctx, r, pose, opts) {
    opts = opts || {};
    const color = opts.color || "#eee";
    const ringColor = opts.ringColor || color;
    ctx.lineCap = "round";

    const headR = r * 0.42;
    const headY = -r * 1.15;
    const shoulderY = -r * 0.55;
    const hipY = 0;
    const footY = r * 0.9;
    let headX = 0;

    // Legs.
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = Math.max(1.5, r * 0.16);
    ctx.beginPath();
    if (pose.moving) {
      const swing = Math.sin(pose.runPhase) * r * 0.55;
      ctx.moveTo(0, hipY); ctx.lineTo(swing, footY);
      ctx.moveTo(0, hipY); ctx.lineTo(-swing, footY);
    } else {
      ctx.moveTo(0, hipY); ctx.lineTo(-r * 0.28, footY);
      ctx.moveTo(0, hipY); ctx.lineTo(r * 0.28, footY);
    }
    ctx.stroke();

    // Torso.
    ctx.beginPath();
    ctx.moveTo(0, hipY); ctx.lineTo(0, shoulderY);
    ctx.stroke();

    // Arms.
    ctx.beginPath();
    if (pose.interacting) {
      // A brief, deliberate reach for each discrete tick at a pedestal --
      // one arm hangs normally, the other extends straight out at roughly
      // shoulder height, distinct from both the idle "hands at sides" and
      // the thinking pose's bent-up-to-scratch arm. Checked ahead of
      // moving/thinking (though the two are unlikely to overlap in
      // practice -- interacting only fires while standing still at a
      // pedestal) so a tick always visibly reads as a real gesture.
      ctx.moveTo(0, shoulderY); ctx.lineTo(-r * 0.35, shoulderY + r * 0.75);
      ctx.moveTo(0, shoulderY); ctx.lineTo(r * 0.85, shoulderY + r * 0.1);
    } else if (pose.moving) {
      const armSwing = Math.sin(pose.runPhase + Math.PI) * r * 0.5;
      ctx.moveTo(0, shoulderY); ctx.lineTo(armSwing, shoulderY + r * 0.7);
      ctx.moveTo(0, shoulderY); ctx.lineTo(-armSwing, shoulderY + r * 0.7);
    } else if (pose.thinking) {
      // Left arm hangs normally; right arm bends up to scratch the head,
      // with a slow wobble so the scratch reads as motion, not a freeze.
      ctx.moveTo(0, shoulderY); ctx.lineTo(-r * 0.35, shoulderY + r * 0.75);
      const wobble = Math.sin(pose.thinkTime * 3) * r * 0.08;
      const elbowX = r * 0.42, elbowY = shoulderY + r * 0.15;
      ctx.moveTo(0, shoulderY);
      ctx.lineTo(elbowX, elbowY);
      ctx.lineTo(r * 0.3 + wobble, headY + r * 0.15);
    } else {
      ctx.moveTo(0, shoulderY); ctx.lineTo(-r * 0.35, shoulderY + r * 0.75);
      ctx.moveTo(0, shoulderY); ctx.lineTo(r * 0.35, shoulderY + r * 0.75);
    }
    ctx.stroke();

    // Head — tilts gently side to side while thinking.
    if (pose.thinking) headX = Math.sin(pose.thinkTime * 1.5) * r * 0.08;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(headX, headY, headR, 0, Math.PI * 2);
    ctx.fill();

    // Idle-voice icon — a speech-bubble "?" while the mmm/hmm murmur is
    // playing, swapping to "!" once the "Ah" fires. Self-contained
    // save/restore so it's safe regardless of whether the caller wraps
    // this whole call in its own save/restore block.
    if (pose.icon) {
      const bob = Math.sin((pose.iconTime || 0) * 4) * r * 0.06;
      ctx.save();
      ctx.fillStyle = pose.icon === "exclaim" ? "#ffd166" : "#cfe0ff";
      ctx.font = `bold ${Math.max(10, Math.round(r * 1.1))}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(pose.icon === "exclaim" ? "!" : "?", headX, headY - headR - r * 0.55 + bob);
      ctx.restore();
    }
  }

  // The self-contained default: translates to the player's position and
  // draws the figure there, no extra transform or color override. This is
  // what every level that doesn't have its own custom player visual
  // (levels 3-7) calls directly via Engine.drawPlayer(ctx, state.player,
  // PLAYER_R) — they get the animation with zero changes on their end.
  function defaultDrawPlayer(ctx, player, playerR) {
    const pose = updatePose(player);
    ctx.save();
    ctx.translate(player.x, player.y);
    drawStickFigure(ctx, playerR, pose, {});
    ctx.restore();
  }

  // For levels with their own player visual effects (electrify jitter,
  // death spin, warp shrink, stun/squish) — they keep their own
  // save/translate/rotate/scale/alpha block and call this in place of what
  // used to be their inline fillStyle-circle-plus-strokeStyle-ring, passing
  // color overrides the same way they already computed them.
  function drawPlayerFigure(ctx, player, playerR, opts) {
    const pose = updatePose(player);
    drawStickFigure(ctx, playerR, pose, opts);
  }

  // ==========================================================================
  // Shared randomness — the streak-dampened coin flip used everywhere a
  // fork/decoy assignment needs to avoid long same-result runs (the level
  // 3/5/6/7 anti-streak fix). streakState is a small per-call-site object
  // the caller owns ({} to start); dampenedFlip mutates it in place.
  // ==========================================================================

  const STREAK_SWITCH_BASE = 0.5;
  const STREAK_SWITCH_STEP = 0.14;
  const STREAK_SWITCH_CAP = 0.92;
  function dampenedFlip(streakState) {
    if (!streakState.initialized) {
      streakState.initialized = true;
      streakState.streak = 0;
      streakState.value = Math.random() < 0.5;
      return streakState.value;
    }
    const switchProb = Math.min(STREAK_SWITCH_CAP, STREAK_SWITCH_BASE + STREAK_SWITCH_STEP * streakState.streak);
    const switched = Math.random() < switchProb;
    streakState.streak = switched ? 0 : streakState.streak + 1;
    if (switched) streakState.value = !streakState.value;
    return streakState.value;
  }

  // ==========================================================================
  // Shared draw primitives — step 2. The goal-orb (filled disc + ring +
  // optional glow halo), the two-tone-or-flat floor renderer, and the
  // scuffs/torches decoration layer were all hand-copied verbatim (or with
  // trivial parameter differences) across every level. Extracted here as
  // plain functions parameterized by whatever a level already varies
  // (color, which keys count as "lit", whether the ring glows).
  // ==========================================================================

  const DEFAULT_TORCH_COLOR = { r: 255, g: 140, b: 60 };

  // The single visual shape used for every discoverable "goal" circle in
  // every level: exits, forked orbs, room objectives, the level-8 escape
  // orb. `glow: true` adds the soft outer ring every level used to signal
  // "this one's real" (or, in level 8/2-7, "this is always the one").
  // `color` is required by the caller — every level had its own
  // MAZE.orbHaloColor / MAZE.exitTellColor, on purpose.
  function drawOrb(ctx, pos, r, opts) {
    opts = opts || {};
    const color = opts.color || "rgba(255,255,255,0.35)";
    const glow = !!opts.glow;
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.beginPath(); ctx.arc(pos.x, pos.y, r * 0.55, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = glow ? 4 : 3;
    ctx.beginPath(); ctx.arc(pos.x, pos.y, r * 0.85, 0, Math.PI * 2); ctx.stroke();
    if (glow) {
      ctx.save();
      ctx.globalAlpha = 0.25;
      ctx.strokeStyle = color;
      ctx.lineWidth = 8;
      ctx.beginPath(); ctx.arc(pos.x, pos.y, r * 0.85, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
  }

  // Floor rects, filled by key. Pass `litKeys` for the two-tone
  // lit-corridor/neutral-junction scheme most levels use; omit it (level 8)
  // to fill every non-hidden rect with `litColor`. `hiddenKeys` are skipped
  // entirely — they stay pure black, no shape, no visual cue.
  function drawFloors(ctx, floors, opts) {
    opts = opts || {};
    const hiddenKeys = opts.hiddenKeys || [];
    const litKeys = opts.litKeys || null;
    const litColor = opts.litColor || "#2c3049";
    const neutralColor = opts.neutralColor || litColor;
    for (const [key, r] of Object.entries(floors)) {
      if (hiddenKeys.includes(key)) continue;
      ctx.fillStyle = litKeys ? (litKeys.includes(key) ? litColor : neutralColor) : litColor;
      ctx.fillRect(r.x, r.y, r.w, r.h);
    }
  }

  // Floor scuffs — small dark ellipses scattered by randomScuffsForRect
  // below. Also reused as-is for level 8's rocks (visually identical).
  function drawScuffs(ctx, scuffs) {
    for (const s of scuffs) {
      ctx.fillStyle = "rgba(0,0,0,0.18)";
      ctx.beginPath(); ctx.ellipse(s.x, s.y, s.r, s.r * 0.55, 0.3, 0, Math.PI * 2); ctx.fill();
    }
  }

  // Torches — soft radial glow + a bright core dot, at whatever positions
  // torchesForHorizCorridor (or a level's own placement) generated. The
  // glow radius gets a subtle flame-flicker modulation -- three sine waves
  // at slow, unrelated, non-integer-ratio frequencies summed together
  // (rather than one clean sine) so it never reads as a single uniform
  // "breathing" pulse the way one wave at one rate does; each wave's own
  // weight keeps the combined swing small (~1px total). Each torch's own
  // position seeds every wave's phase (a cheap 2D hash, not Math.random --
  // has to stay a pure function of (x,y) so it doesn't reroll every call)
  // so a room's torches flicker independently rather than in unison.
  function drawTorches(ctx, torches, opts) {
    const c = (opts && opts.color) || DEFAULT_TORCH_COLOR;
    const now = performance.now() / 1000;
    for (const t of torches) {
      const seed = ((t.x * 12.9898 + t.y * 78.233) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
      // Frequencies scaled up 2.5x from the original (0.7/1.6/0.35) --
      // same three-wave shape and ~1px total swing, just fast enough to
      // actually read as a flicker instead of a barely-perceptible drift.
      const flicker = Math.sin(now * 1.75 + seed) * 0.55
                     + Math.sin(now * 4.0 + seed * 1.7) * 0.3
                     + Math.sin(now * 0.875 + seed * 0.4) * 0.2;
      const r = 22 + flicker;
      const grad = ctx.createRadialGradient(t.x, t.y, 0, t.x, t.y, r);
      grad.addColorStop(0, `rgba(${c.r},${c.g},${c.b},0.55)`);
      grad.addColorStop(1, `rgba(${c.r},${c.g},${c.b},0)`);
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(t.x, t.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = `rgb(${c.r},${c.g},${c.b})`;
      ctx.beginPath(); ctx.arc(t.x, t.y, 4, 0, Math.PI * 2); ctx.fill();
    }
  }

  // Convenience wrapper for the common case (scuffs + torches together);
  // level 8 calls drawScuffs/drawTorches separately instead since its
  // render() draws rocks and torches at different points in the layer order.
  function drawDecor(ctx, scuffs, torches, opts) {
    drawScuffs(ctx, scuffs);
    drawTorches(ctx, torches, opts);
  }

  // Torch placement along a horizontal corridor: 2 evenly-spaced pairs for
  // a wide corridor, 1 centered pair for a short one — top and bottom edge
  // of the rect either way. Never used on vertical connector segments.
  function torchesForHorizCorridor(rect) {
    const fracs = rect.w >= 450 ? [0.35, 0.65] : [0.5];
    const torches = [];
    for (const f of fracs) {
      const x = rect.x + rect.w * f;
      torches.push({ x, y: rect.y + 6 });
      torches.push({ x, y: rect.y + rect.h - 6 });
    }
    return torches;
  }

  // A handful of randomly-placed scuffs within a floor rect, regenerated
  // fresh each time a level (re)rolls its decoration — every level used
  // this exact count range and margin.
  function randomScuffsForRect(rect) {
    const marginX = 20, marginY = Math.min(18, rect.h / 2 - 5);
    const count = 2 + Math.floor(Math.random() * 4);
    const scuffs = [];
    for (let i = 0; i < count; i++) {
      scuffs.push({
        x: rect.x + marginX + Math.random() * Math.max(0, rect.w - marginX * 2),
        y: rect.y + marginY + Math.random() * Math.max(0, rect.h - marginY * 2),
        r: 7 + Math.random() * 5,
      });
    }
    return scuffs;
  }

  // ==========================================================================
  // Win-panel buttons — "Play again" (reload) and "Next Level," wired
  // identically everywhere so no individual game.js needs to hardcode a
  // path to whichever level comes after it. The next-level href is derived
  // purely from the CURRENT page's own URL: root (no /levelN/ segment) ->
  // "level2/index.html"; /levelN/ -> "../level(N+1)/index.html"; the last
  // level -> "../levels.html" (loops back to the hub instead of a dead
  // link). LAST_LEVEL is the one number that has to be bumped by hand
  // whenever a new level is appended at the end of the sequence.
  //
  // level33 exists on disk (a work-in-progress level, directly playable via
  // its own URL) but is deliberately NOT part of this chain and not listed
  // in levels.html -- LAST_LEVEL stays 32 so level32's own Next Level
  // button loops back to the hub instead of surfacing the hidden level.
  // ==========================================================================

  const LAST_LEVEL = 32;

  // At the end of every chapter except the first, "Next Trial" returns to
  // the opening sequence's own room (root index.html) instead of going
  // straight to the next level -- see that page's own RETURN_MODE, which
  // reads this same query param and runs a chapter-specific puzzle there
  // before letting the player continue on to the level named on the right.
  // Only chapters 2, 3, and 4 have a built return-room puzzle so far (see
  // root game.js) -- 28/32 are deliberately left on the normal
  // straight-to-next-level path until those get built too.
  const RETURN_ROOM_AFTER_LEVEL = { 12: "return=2", 18: "return=3", 25: "return=4" };

  function nextLevelHref() {
    const m = location.pathname.match(/\/level(\d+)\//);
    if (!m) return "level2/index.html"; // currently on the root level (level 1)
    const n = parseInt(m[1], 10);
    if (RETURN_ROOM_AFTER_LEVEL[n]) return `../index.html?${RETURN_ROOM_AFTER_LEVEL[n]}`;
    return n >= LAST_LEVEL ? "../levels.html" : `../level${n + 1}/index.html`;
  }

  // Stashes the victory clip's (see the polish pass's fireWinBeat(), which
  // stashes it on Engine._victoryAudio) current position so the page
  // that's about to load can pick a fresh copy of it up from exactly here
  // -- see Music.js's own VICTORY_RESUME_KEY/beginVictoryHandoff(), which
  // reads this the instant the next page calls Music.start(). Never
  // delays the click itself: the button's own action (reload, or
  // navigating to the next level) always runs immediately afterward, on
  // the same tick.
  const VICTORY_RESUME_KEY = "sf_victory_resume_v1";
  function stashVictoryContinuation() {
    if (shellBridge()) return; // inside play.html the clip itself outlives this page -- nothing to stash (see shellBridge())
    const clip = Engine._victoryAudio;
    if (!clip || clip.paused || clip.ended) return;
    try {
      sessionStorage.setItem(VICTORY_RESUME_KEY, JSON.stringify({ elapsed: clip.currentTime }));
    } catch (e) {
      // sessionStorage unavailable -- the next page just starts its ambient score normally, no continuation
    }
  }

  function wireWinButtons() {
    const restartBtn = document.getElementById("restartBtn");
    if (restartBtn) restartBtn.addEventListener("click", () => {
      if (restartBtn.disabled) return;
      restartBtn.disabled = true;
      stashVictoryContinuation();
      location.reload();
    });
    const nextBtn = document.getElementById("nextLevelBtn");
    if (nextBtn) nextBtn.addEventListener("click", () => {
      if (nextBtn.disabled) return;
      nextBtn.disabled = true;
      stashVictoryContinuation();
      location.href = nextLevelHref();
    });
  }

  return {
    nearestPointInRect, isInsideAnyFloor, isInsideRect, resolveFloor,
    initInput,
    initInteract,
    startLoop,
    renderWithFog, renderNoFog, fogRadiusForRoom,
    triggerScreenShake, applyScreenShake,
    spawnDust, updateDust, drawDust,
    drawPlayer: defaultDrawPlayer,
    drawPlayerFigure,
    triggerInteractPose,
    initIdleVoice, playFallScream, playUhOh, playElectrifyClip, playStoneStep,
    wireWinButtons,
    dampenedFlip,
    drawOrb, drawFloors, drawScuffs, drawTorches, drawDecor,
    torchesForHorizCorridor, randomScuffsForRect,
  };
})();

// ============================================================================
// Victory-clip continuity: best-effort autoplay immediately on page load,
// no click required, when this load followed a "Next Trial"/"Play again"
// click (see wireWinButtons()'s stash above, and Music.js's own
// beginVictoryHandoff() which actually consumes it). That click is itself
// a user gesture, and some browsers (Chrome especially) still honor it as
// "transient activation" for the very next page's own first autoplay
// attempt, immediately after a same-tab, gesture-driven navigation --
// letting the continuing clip pick up with essentially no silent gap,
// rather than waiting for the player to click again on the new page.
// Waits for DOMContentLoaded, not a setTimeout(...,0) -- a script tag's
// FETCH is async even though execution order is preserved, so a timer
// queued this early can fire in the gap while a LATER script (game.js,
// which declares the global `function unlockAudio() {}` this needs) is
// still being fetched; DOMContentLoaded is the actual guarantee that
// every synchronous script in the document has finished executing.
// Where the browser doesn't allow an autoplay attempt with no fresh
// gesture yet (stricter policies, a cold visit with no continuation
// pending, whatever), this is a silent no-op -- unlockAudio()'s own
// pointerdown/keydown listeners remain the fallback, completely
// unaffected by whether this attempt succeeded.
try {
  // "sf_intro_resume_v1" is the opening sequence's own equivalent stash
  // (see root index.html/game.js's stashIntroContinuation(), and Music.js's
  // beginIntroHandoff() which consumes it) -- same "was this page reached
  // by a same-tab, gesture-driven navigation that left something playing"
  // shape as the victory-clip case above, so it rides the same best-effort
  // autoplay attempt.
  // Inside the shell there's no stash to look for, but every page it hosts
  // should (re)start the score on load -- the shell's engine decides what
  // that actually means (see Music's reenter()).
  if (shellBridge() || sessionStorage.getItem("sf_victory_resume_v1") || sessionStorage.getItem("sf_intro_resume_v1")) {
    window.addEventListener("DOMContentLoaded", () => {
      if (typeof window.unlockAudio === "function") window.unlockAudio();
    }, { once: true });
  }
} catch (e) {
  // sessionStorage unavailable -- falls back to the normal click-to-start flow
}

// ============================================================================
// Win-triggered stats + lore passage -- deliberately its OWN observer,
// separate from the polish pass below, so shared/stats.js's lifetime
// counters and shared/lore-passages.js's end-of-chapter interruption keep
// working even if POLISH_ENABLED is ever switched off (that flag is for
// cosmetic flourish -- title cards, screen flash -- not for this). Same
// "watch #winPanel lose its hidden class" contract the polish pass's own
// win-beat relies on (see that block's own comment below for why this is
// safe to hook uniformly across every level with zero per-level changes).
//
// The `typeof Stats` check deliberately lives INSIDE the observer
// callback, not at setup time: this whole file is the FIRST of several
// <script> tags (stats.js loads right after it), so at the moment this
// IIFE itself runs, Stats genuinely doesn't exist yet even though it will
// by the time a real win happens -- gating setup on its presence here
// would silently skip creating the observer at all (the exact bug this
// comment is here to prevent regressing back into).
// ============================================================================
(function initWinStats() {
  try {
    const winPanel = document.getElementById("winPanel");
    if (!winPanel) return;
    let fired = false;
    const observer = new MutationObserver(() => {
      if (fired || winPanel.classList.contains("hidden")) return;
      if (typeof Stats === "undefined") return; // shouldn't happen by real win-time, but never throw if it did
      fired = true;
      const levelNum = Stats.currentLevelNumber();
      const flawless = Stats.recordLevelWin(levelNum);
      if (typeof LorePassages !== "undefined" && LorePassages.isChapterEnd(levelNum)) { // chapter ends + the level-33 verdict
        LorePassages.show(levelNum, Stats.getSnapshot(), flawless);
      }
    });
    observer.observe(winPanel, { attributes: true, attributeFilter: ["class"] });
  } catch (e) {
    // Never let this break a level's own win flow.
  }
})();

// ============================================================================
// Polish pass — per-level title card, canvas frame/vignette, and win-state
// squash-bounce + screen flash + victory clip. Entirely self-contained and
// additive: nothing in the Engine object above is modified, and no level's
// own index.html/style.css/game.js is touched either. Every level already
// loads this one shared script, so hooking in here reaches all of them
// uniformly from a single source of truth -- far less risk of "the title
// card looks slightly different on level 9" than adding a call site to 24
// separate game.js files would carry, and it means the diff for this whole
// pass lives in exactly one file.
//
// The win-state hook in particular relies on a pattern every level's own
// win function already follows verbatim: `document.getElementById(
// "winPanel").classList.remove("hidden")` (see wireWinButtons' contract
// above, and confirmed by inspection: it's the one and only place any
// level's game.js ever touches winPanel's class list). Watching for that
// class change with a MutationObserver means the win beat fires off the
// exact same moment every level's own win-panel reveal already happens,
// without needing a single new call in any of them.
//
// Gated entirely by POLISH_ENABLED (top of this file). When false, this
// whole block still runs (so the flag can't accidentally regress into a
// non-additive rewrite) but returns immediately, before touching the DOM,
// attaching a listener, or loading any audio.
// ============================================================================
(function initPolish() {
  if (!POLISH_ENABLED) return;

  // Polish is cosmetic-only -- a DOM/API quirk in some environment this
  // file also happens to load into (the Node `vm`-based test harnesses
  // used to verify puzzle logic, which stub out `document` but don't
  // implement MutationObserver or a real classList) must never be able to
  // break the level itself. Everything below is wrapped in one try/catch
  // for exactly that reason, on top of the explicit feature checks.
  try {
    if (typeof document === "undefined" || typeof MutationObserver === "undefined") return;

    const app = document.getElementById("app");
    const canvas = document.getElementById("game");
    if (!app || !canvas || !canvas.classList || !document.head) return;

    // Same "root level vs. /levelN/ subfolder" path convention every other
    // shared asset lookup in this file already uses (see initIdleVoice,
    // nextLevelHref). The victory clip now lives in Music/ (moved there
    // alongside the game's other produced tracks -- see shared/music.js),
    // a sibling of Sounds/, not inside it.
    const inSubfolder = /\/level\d+\//.test(location.pathname);
    const soundsPath = inSubfolder ? "../Sounds/" : "Sounds/";
    const musicPath = (inSubfolder ? "../" : "") + "Music/";
    const victoryClipPath = musicPath + encodeURIComponent("maze puzzle victory 1 .mp3");

    // --------------------------------------------------------------------
    // Shared styles — one injected <style>, only when enabled. Everything
    // in it is scoped to classes this block adds itself (`.polish-*`, plus
    // `canvas#game.polish-winbeat`, which also requires a class this same
    // code attaches), so it can never affect a page whose script didn't
    // also run this init. The canvas frame/vignette itself is NOT a CSS
    // rule here anymore -- an earlier version of this pass used a
    // box-shadow-based frame, but it's been replaced by the canvas-drawn,
    // animated grayscale pixel-noise vignette (see drawPolishVignette,
    // defined inside the Engine IIFE above and called from
    // renderWithFog), which can actually replicate the reference art's
    // blocky noise texture and be subtly animated -- neither of which a
    // flat CSS shadow could do.
    // --------------------------------------------------------------------
    const style = document.createElement("style");
    style.textContent = `
      .polish-title-card {
        position: absolute; inset: 0; z-index: 60;
        display: flex; flex-direction: column; align-items: center; justify-content: center;
        gap: 6px;
        background: rgba(5,5,8,0.92);
        opacity: 1;
        transition: opacity 0.6s ease;
        pointer-events: none;
      }
      .polish-title-card.polish-fade { opacity: 0; }
      .polish-title-card .polish-title-num {
        font: 15px Papyrus, Georgia, serif;
        letter-spacing: 4px;
        text-transform: uppercase;
        color: rgba(255,255,255,0.55);
      }
      .polish-title-card .polish-title-name {
        font: 28px Papyrus, Georgia, serif;
        color: rgba(255,255,255,0.92);
        text-align: center;
        padding: 0 24px;
      }
      .polish-flash {
        position: absolute; inset: 0; z-index: 55;
        background: rgba(255,255,255,0.85);
        opacity: 0;
        pointer-events: none;
      }
      .polish-flash.polish-flash-active { opacity: 0.85; transition: opacity 0.05s ease-out; }
      .polish-flash.polish-flash-fade { opacity: 0; transition: opacity 0.45s ease-out; }
      canvas#game.polish-winbeat { animation: polish-squash 0.55s ease-out 1; }
      @keyframes polish-squash {
        0%   { transform: scale(1, 1); }
        25%  { transform: scale(1.06, 0.9); }
        50%  { transform: scale(0.94, 1.08); }
        75%  { transform: scale(1.02, 0.98); }
        100% { transform: scale(1, 1); }
      }
    `;
    document.head.appendChild(style);

    // --------------------------------------------------------------------
    // Title card — derives its text from document.title (every level page
    // already has a unique, human-written one: "Level N — Name"), so no
    // level needs to pass anything in. Splits on the em dash into two
    // lines; the root level's title ("Single Fork prototype") has no em
    // dash and just renders as one line. Shows briefly at full opacity,
    // fades over 0.6s, then is removed from the DOM entirely once the fade
    // finishes (pointer-events: none the whole time either way, so it
    // never blocks input even before removal).
    // --------------------------------------------------------------------
    const TITLE_CARD_HOLD_SEC = 1.3;
    const TITLE_CARD_FADE_SEC = 0.6;

    const rawTitle = document.title || "";
    const dashIdx = rawTitle.indexOf("—"); // em dash
    const card = document.createElement("div");
    card.className = "polish-title-card";
    if (dashIdx >= 0) {
      const numLine = document.createElement("div");
      numLine.className = "polish-title-num";
      numLine.textContent = rawTitle.slice(0, dashIdx).trim();
      const nameLine = document.createElement("div");
      nameLine.className = "polish-title-name";
      nameLine.textContent = rawTitle.slice(dashIdx + 1).trim();
      card.appendChild(numLine);
      card.appendChild(nameLine);
    } else {
      const nameLine = document.createElement("div");
      nameLine.className = "polish-title-name";
      nameLine.textContent = rawTitle.trim();
      card.appendChild(nameLine);
    }
    app.appendChild(card);
    setTimeout(() => {
      card.classList.add("polish-fade");
      setTimeout(() => card.remove(), TITLE_CARD_FADE_SEC * 1000 + 50);
    }, TITLE_CARD_HOLD_SEC * 1000);

    // --------------------------------------------------------------------
    // Win-state feedback — fires once, the instant a level's own win
    // function removes winPanel's "hidden" class (see the block comment
    // above this IIFE). A brief screen flash, a canvas squash-bounce, and
    // the victory clip -- none of it needed a single line changed in any
    // level's own game.js.
    // --------------------------------------------------------------------
    const winPanel = document.getElementById("winPanel");
    if (winPanel) {
      let fired = false;
      function fireWinBeat() {
        if (fired) return;
        fired = true;

        const flash = document.createElement("div");
        flash.className = "polish-flash";
        app.appendChild(flash);
        requestAnimationFrame(() => {
          flash.classList.add("polish-flash-active");
          setTimeout(() => {
            flash.classList.remove("polish-flash-active");
            flash.classList.add("polish-flash-fade");
            setTimeout(() => flash.remove(), 500);
          }, 90);
        });

        canvas.classList.add("polish-winbeat");
        setTimeout(() => canvas.classList.remove("polish-winbeat"), 600);

        // Fades in rather than popping straight to 0.6 -- a light dovetail
        // against the level score's own fade-out (Music.fadeOutAndStop(),
        // called by the level's own triggerWin() around the same moment),
        // so the handoff reads as one gentle crossfade instead of one side
        // holding steady while only the other moves. Exposed on Engine so
        // wireWinButtons()'s "Next Level" handler (below) can let this
        // clip fade out on its own terms too, instead of the page
        // navigating out from under it mid-note.
        const VICTORY_FADE_IN_MS = 400;
        const VICTORY_VOLUME = 0.6;
        const shell = shellBridge();
        const victory = shell ? new window.parent.Audio(new URL(victoryClipPath, document.baseURI).href) /* absolute: the shell's document would resolve a relative path against play.html, not this page */ : new Audio(victoryClipPath);
        if (shell) shell.clip = { kind: "victory", audio: victory };
        victory.volume = 0;
        victory.play().catch(() => {});
        const fadeInStart = performance.now();
        (function rampIn() {
          const t = Math.min(1, (performance.now() - fadeInStart) / VICTORY_FADE_IN_MS);
          victory.volume = VICTORY_VOLUME * t;
          if (t < 1) requestAnimationFrame(rampIn);
        })();
        Engine._victoryAudio = victory;
      }
      const observer = new MutationObserver(() => {
        if (!winPanel.classList.contains("hidden")) fireWinBeat();
      });
      observer.observe(winPanel, { attributes: true, attributeFilter: ["class"] });
    }
  } catch (e) {
    // Never let polish break a level -- see the comment at the top of
    // this try block.
  }
})();
