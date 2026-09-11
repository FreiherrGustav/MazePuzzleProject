"use strict";
// Dial Pedestal — a reusable "steppable N-position ring" prop, opt-in like
// shared/tiger-trap.js and shared/minotaur.js (a plain <script>, exposed
// as a global `DialPedestal`). The player's only prior way to affect the
// world was walking into things (stepping on a plate, crossing a
// threshold) -- this is the first genuinely decoupled "interact" action,
// for rooms where a precise, countable, deliberate press matters more
// than a walk-through trigger. A level opts in by:
//
//   1. Loading this script (after shared/engine-core.js).
//   2. Calling DialPedestal.preload() once at boot, alongside its own SFX
//      unlock (same convention Tiger/Minotaur already use) -- loads the
//      real reference art (stone dial.jpg.jpg, project root) this
//      module draws its dial-face from.
//   3. Calling Engine.initInteract() once at boot too -- this module owns
//      no raw input capture itself, it only consumes whatever that
//      returns.
//   4. Calling DialPedestal.spawn(pos, opts) once per pedestal --
//      opts.n (ring size, default 9), opts.step (ring positions advanced
//      per tick, default 1), opts.r (interact radius, default 80px).
//   5. Every frame the player is in a room holding pedestals, calling
//      DialPedestal.updateAll(pedestals, player, interact) ONCE with the
//      room's whole pedestal list (not once per pedestal) -- finds
//      whichever is both nearest AND within its own radius, marks ONLY
//      that one `.active`, shows/hides the interact touch buttons
//      accordingly, and applies at most one tick (from
//      interact.takeBackward()/takeForward()) to that single pedestal.
//      Placement requirement (not enforced here, the level's own
//      responsibility): pedestals sharing a room must be spaced far
//      enough apart that their radii never overlap, so the player can
//      never be in range of two at once and there's never ambiguity
//      about which one an input affects.
//   6. Calling DialPedestal.draw(ctx, pedestal) per pedestal in the render
//      pass -- or, for a translucent non-interactive preview elsewhere on
//      screen, DialPedestal.drawGhostSymbol(ctx, x, y, posIndex, opts)
//      (one isolated symbol sprite, alone) and/or
//      DialPedestal.drawGhostNeedle(ctx, x, y, angleFromUp, opts) (just
//      the needle blade, rotated by a caller-owned angle, no dial-face
//      around it). Level 28's own hidden-room clues pair both: the
//      symbol says WHAT the target is, the needle's own rotation says
//      WHICH WAY to turn — see DESIGN.md for the layout.
//   7. Reading pedestal.pos directly for its own puzzle logic. This is
//      never hidden, delayed, or separately "displayed" -- the dial-face
//      drawn in step 6 and the value read here are always the exact same
//      number, the instant a tick changes it.
//
// The dial-face art: a real stone-wheel illustration with 8 wedges, each
// carrying one symbol (sun, moon, water, mountain, skull, leaf, spiral,
// droplet, clockwise from the top) around a raised central hub with its
// own baked-in gold needle -- but that needle is fixed in the source
// image (always "pointing" at the sun wedge), so it's masked out here
// with a plain hub-colored disc and replaced with a real, independently
// rotated needle every frame, using the exact same angle formula the
// original tick-mark-only version of this widget already used. The ring
// of symbols itself never rotates -- only the needle moves, so the
// player is always reading "which symbol is the needle on" exactly the
// way the reference art intends. `SRC_*`/`NEEDLE_MASK_R` below were
// measured directly off the actual file via pixel sampling (see
// DESIGN.md), not eyeballed.
const DialPedestal = (() => {
  const DEFAULT_N = 9;
  const DEFAULT_RADIUS = 80;
  const FACE_R = 34;       // fallback (no-image) drawn dial-face radius
  const IMAGE_FACE_R = 58; // on-screen radius once the real art is loaded

  const IMAGE_PATH = "../stone dial.jpg.jpg"; // copied byte-for-byte, double extension and all
  const SRC_SIZE = 1024;
  const SRC_CX = 512, SRC_CY = 487, SRC_R = 368; // the circular dial's own bounds within the source file
  const NEEDLE_MASK_R = 175; // covers the source image's baked-in needle + hub, nothing past it
  const HUB_COLOR = "rgb(118,107,90)"; // sampled from the hub disc's own stone tone

  // The dial-face's own 8 wedge icons, isolated -- pre-extracted (see
  // scripts referenced in DESIGN.md) from the same source file into
  // individually cropped, background-removed, ghost-tinted PNGs, one per
  // ring position, clockwise from the top. Not a general "any dial can
  // supply its own symbol set" hook -- this module's whole art-rendering
  // half is already tied to this one specific dial image (same as
  // IMAGE_PATH/SRC_*/NEEDLE_MASK_R above), so hardcoding the matching
  // symbol sprites alongside them is consistent, not a new coupling.
  const SYMBOL_DIR = "../dial-symbols/";
  const SYMBOL_FILES = ["sun", "moon", "water", "mountain", "skull", "leaf", "spiral", "droplet"];
  const SYMBOL_DISPLAY_SIZE = 108;

  // The needle, isolated the same way -- just the tapered blade, cropped
  // right at its own base (the fussy decorative hub ring below it was
  // deliberately left out of the crop, not just faded by the vignette).
  // The sprite's own bottom edge IS the pivot: draw it translated to
  // whatever point should act as the hub, then rotated, with its bottom-
  // center sitting at that origin.
  const NEEDLE_FILE = "../dial-symbols/needle.png";
  const NEEDLE_DISPLAY_W = 34, NEEDLE_DISPLAY_H = 54;

  let image = null;
  let needleImage = null;
  function preload() {
    if (image) return;
    image = new Image();
    image.src = IMAGE_PATH;
    symbolImages = SYMBOL_FILES.map((name) => {
      const img = new Image();
      img.src = SYMBOL_DIR + name + ".png";
      return img;
    });
    needleImage = new Image();
    needleImage.src = NEEDLE_FILE;
  }
  function imageReady() { return !!(image && image.complete && image.naturalWidth > 0); }

  let symbolImages = [];
  function symbolImageReady(posIndex) {
    const img = symbolImages[posIndex];
    return !!(img && img.complete && img.naturalWidth > 0);
  }
  function needleImageReady() { return !!(needleImage && needleImage.complete && needleImage.naturalWidth > 0); }

  function spawn(pos, opts) {
    opts = opts || {};
    return {
      x: pos.x, y: pos.y,
      n: opts.n || DEFAULT_N,
      step: opts.step || 1,
      pos: 0,
      r: opts.r || DEFAULT_RADIUS,
      active: false,
    };
  }

  // Proximity gating, one pedestal at a time — among every pedestal
  // within its own radius, only the NEAREST is marked active; every
  // other pedestal (in or out of range) is guaranteed inactive this
  // frame. Only the active one ever consumes an interact tick.
  function updateAll(pedestals, player, interact) {
    let nearest = null, nearestDist = Infinity;
    for (const p of pedestals) {
      p.active = false;
      const d = Math.hypot(player.x - p.x, player.y - p.y);
      if (d <= p.r && d < nearestDist) { nearest = p; nearestDist = d; }
    }
    if (nearest) nearest.active = true;
    interact.setInteractUIVisible(!!nearest);
    if (!nearest) return;

    if (interact.takeBackward()) {
      nearest.pos = ((nearest.pos - nearest.step) % nearest.n + nearest.n) % nearest.n;
      Engine.triggerInteractPose();
    }
    if (interact.takeForward()) {
      nearest.pos = (nearest.pos + nearest.step) % nearest.n;
      Engine.triggerInteractPose();
    }
  }

  // Real reference art: the cropped circular dial-face (source symbols,
  // never rotated) plus a freshly-drawn needle at the correct angle.
  // Ctx is already translated to the pedestal's own (x,y) by the caller.
  function drawImageFace(ctx, n, pos, active) {
    const scale = IMAGE_FACE_R / SRC_R;
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, IMAGE_FACE_R, 0, Math.PI * 2);
    ctx.clip();
    const destSize = SRC_SIZE * scale;
    ctx.drawImage(image, -SRC_CX * scale, -SRC_CY * scale, destSize, destSize);
    ctx.restore();

    ctx.strokeStyle = active ? "rgba(255,210,120,0.9)" : "rgba(255,255,255,0.25)";
    ctx.lineWidth = active ? 3 : 1.5;
    ctx.beginPath(); ctx.arc(0, 0, IMAGE_FACE_R, 0, Math.PI * 2); ctx.stroke();

    // Mask the source art's own fixed needle, then draw a real one.
    const maskR = NEEDLE_MASK_R * scale;
    ctx.fillStyle = HUB_COLOR;
    ctx.beginPath(); ctx.arc(0, 0, maskR, 0, Math.PI * 2); ctx.fill();

    drawNeedle(ctx, n, pos, maskR * 0.85);
  }

  // No-image fallback -- plain tick marks + pointer, exactly the shape
  // this widget used before the real art existed. Used automatically
  // while the image is still loading, so there's never a blank pedestal.
  function drawTickFace(ctx, n, pos, active) {
    ctx.fillStyle = "#2c2c34";
    ctx.beginPath(); ctx.arc(0, 0, FACE_R + 10, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = active ? "rgba(255,210,120,0.9)" : "rgba(255,255,255,0.25)";
    ctx.lineWidth = active ? 3 : 1.5;
    ctx.stroke();

    ctx.strokeStyle = "rgba(255,255,255,0.5)";
    ctx.lineWidth = 2;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      const x1 = Math.cos(a) * (FACE_R - 8), y1 = Math.sin(a) * (FACE_R - 8);
      const x2 = Math.cos(a) * FACE_R, y2 = Math.sin(a) * FACE_R;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
    drawNeedle(ctx, n, pos, FACE_R - 4);
  }

  // Shared by both faces -- the ONE thing that actually moves. Angle 0
  // (pos=0) points straight up, matching both the fallback tick-face's
  // original convention and the real art's own symbol layout (sun at
  // top, then clockwise every 360/n degrees).
  function drawNeedle(ctx, n, pos, len) {
    const pa = (pos / n) * Math.PI * 2 - Math.PI / 2;
    ctx.strokeStyle = "#ffd166";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(pa) * len, Math.sin(pa) * len);
    ctx.stroke();
    ctx.fillStyle = "#ffd166";
    ctx.beginPath(); ctx.arc(0, 0, 4, 0, Math.PI * 2); ctx.fill();
  }

  // A small physical pedestal base plus a dial-face -- never a floor
  // tile, the player stands NEAR it, not on it. The needle angle is
  // derived straight from `pedestal.pos` every single call, so it's
  // mechanically impossible for the drawn reading to lag or drift from
  // the real internal state.
  function draw(ctx, pedestal) {
    const { x, y, n, pos, active } = pedestal;
    ctx.save();
    ctx.translate(x, y);

    if (active) {
      const glowR = imageReady() ? IMAGE_FACE_R : FACE_R;
      const grad = ctx.createRadialGradient(0, 0, glowR, 0, 0, glowR + 30);
      grad.addColorStop(0, "rgba(255,210,120,0.35)");
      grad.addColorStop(1, "rgba(255,210,120,0)");
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(0, 0, glowR + 30, 0, Math.PI * 2); ctx.fill();
    }

    if (imageReady()) drawImageFace(ctx, n, pos, active);
    else drawTickFace(ctx, n, pos, active);

    ctx.restore();
  }

  // The isolated hint: just ONE of the dial-face's own 8 symbols, alone,
  // ghost-tinted, no ring/needle/background around it at all -- level 28's
  // hidden-room clues use this as their primary "this is the target" cue.
  // `posIndex` must be an integer 0..n-1 (unlike `drawGhost`'s own
  // `targetPos`, this never animates/interpolates — it names one specific
  // symbol). `x`/`y` are NOT assumed stable frame-to-frame — a caller
  // animating a gentle float/bob just passes a slightly different point
  // each frame; this function stays a stateless, one-shot draw either way.
  // Draws nothing while that one sprite is still loading, rather than
  // falling back to some placeholder shape. `opts.tint` recolors the
  // sprite's OWN visible pixels (via `source-atop`, so only the icon's own
  // alpha silhouette is touched, never a visible rectangle) -- level 27's
  // own hot/cold feedback rooms ramp `tint` from near-black to white as the
  // live selection nears its hidden target, on top of the usual alpha
  // fade, for a much more obvious gradation than alpha alone.
  //
  // `opts.haze` (0..1, default 0.4) draws a soft misty glow behind the
  // icon -- several small, overlapping, irregularly-offset radial-gradient
  // puffs (the same technique level 15/24's own drifting mist effects use)
  // rather than a single ctx.shadowBlur halo. A plain shadowBlur reads as a
  // hard-edged, faintly rectangular glow once anything downstream (like
  // `opts.tint`'s own source-atop pass) touches it -- several soft round
  // puffs never do, and they read as genuinely misty instead of a lit box.
  // Each puff's own peak alpha is capped well below the icon's own (see
  // PUFF_ALPHA_SCALE), so `haze` can climb toward 1 as a level's own
  // proximity ramps up without the glow ever washing the icon's silhouette
  // out -- the icon's alpha/tint stays the dominant, legible signal; the
  // haze is only ever a soft accent behind it.
  const GLOW_RGB = "190,216,255";
  const PUFF_ALPHA_SCALE = 0.16;
  const PUFF_COUNT = 4;

  // Reused scratch buffer for the tint step below -- one small offscreen
  // canvas, resized on demand rather than allocated fresh every frame.
  let scratchCanvas = null, scratchCtx = null;
  function getScratch(size) {
    if (!scratchCanvas) {
      scratchCanvas = document.createElement("canvas");
      scratchCtx = scratchCanvas.getContext("2d");
    }
    if (scratchCanvas.width !== size || scratchCanvas.height !== size) {
      scratchCanvas.width = size;
      scratchCanvas.height = size;
    }
    return scratchCtx;
  }

  function drawGhostSymbol(ctx, x, y, posIndex, opts) {
    if (!symbolImageReady(posIndex)) return;
    opts = opts || {};
    const alpha = opts.alpha != null ? opts.alpha : 0.65;
    const size = opts.size || SYMBOL_DISPLAY_SIZE;
    const haze = opts.haze != null ? opts.haze : 0.4;
    const glowRGB = opts.glowRGB || GLOW_RGB;
    const img = symbolImages[posIndex];

    ctx.save();
    ctx.translate(x, y);

    if (haze > 0.001) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const baseR = size * 0.42;
      for (let i = 0; i < PUFF_COUNT; i++) {
        const seed = posIndex * 7.3 + i * 5.1;
        // Scattered further from center, and each puff squashed into an
        // ellipse at its own random angle -- overlapping circles of
        // similar size always read as one bigger circle; irregular,
        // off-axis ellipses at varied offsets break that up into
        // something closer to a drifting cloud/mist silhouette.
        const px = Math.cos(seed) * size * 0.32;
        const py = Math.sin(seed * 1.3) * size * 0.32;
        const r = baseR * (0.7 + 0.55 * Math.sin(seed * 2.1));
        const squash = 0.55 + 0.35 * Math.cos(seed * 1.7);
        const tilt = seed * 2.4;
        const puffAlpha = haze * PUFF_ALPHA_SCALE;
        const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
        grad.addColorStop(0, `rgba(${glowRGB},${puffAlpha})`);
        grad.addColorStop(0.6, `rgba(${glowRGB},${puffAlpha * 0.4})`);
        grad.addColorStop(1, `rgba(${glowRGB},0)`);
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(tilt);
        ctx.scale(1, squash);
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }

    if (opts.tint) {
      // `source-atop` only masks against whatever's ALREADY on the target
      // canvas -- compositing straight onto `ctx` would pick up the opaque
      // scene already drawn underneath (floor, etc.), so the destination
      // alpha it sees is 1 everywhere, not just at the icon's own visible
      // pixels, and the "tint" ends up filling a solid box instead of
      // recoloring just the silhouette. Render icon+tint on a transparent
      // offscreen buffer first, where source-atop truly only touches the
      // icon's own alpha mask, then drop that buffer onto the real scene
      // with a normal (source-over) draw.
      const sctx = getScratch(size);
      sctx.clearRect(0, 0, size, size);
      sctx.globalAlpha = 1;
      sctx.globalCompositeOperation = "source-over";
      sctx.drawImage(img, 0, 0, size, size);
      sctx.globalCompositeOperation = "source-atop";
      sctx.fillStyle = opts.tint;
      sctx.fillRect(0, 0, size, size);

      ctx.globalAlpha = alpha;
      ctx.drawImage(sctx.canvas, -size / 2, -size / 2, size, size);
    } else {
      ctx.globalAlpha = alpha;
      ctx.drawImage(img, -size / 2, -size / 2, size, size);
    }

    ctx.restore();
  }

  // The OTHER half of the two-part hint: just the isolated needle blade
  // (`dial-symbols/needle.png`, cropped right at its own base — no hub
  // ring, no dial-face, no background at all), rotated `angleFromUp`
  // radians clockwise from straight up and drawn with its own base at
  // (x,y). Unlike `draw()`'s own needle (which always points at a real,
  // meaningful ring position), this is a purely generic
  // "which way to turn" gesture — level 28 sweeps `angleFromUp` through a
  // fixed arc rather than solving for any real target angle, since once
  // the hint no longer prints a press-count, the exact degrees were never
  // the point, only the rotational direction is.
  function drawGhostNeedle(ctx, x, y, angleFromUp, opts) {
    if (!needleImageReady()) return;
    opts = opts || {};
    const alpha = opts.alpha != null ? opts.alpha : 0.7;
    const w = opts.w || NEEDLE_DISPLAY_W, h = opts.h || NEEDLE_DISPLAY_H;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angleFromUp);
    ctx.globalAlpha = alpha;
    ctx.shadowColor = "rgba(190,216,255,0.85)";
    ctx.shadowBlur = 16;
    ctx.drawImage(needleImage, -w / 2, -h, w, h);
    ctx.restore();
  }

  return { preload, spawn, updateAll, draw, drawGhostSymbol, drawGhostNeedle };
})();
