// Sprites -- the anvil and the stone gate. Opt in with "sprites" in
// tools/levels.json. Each draw returns false until its image has loaded, so a
// level keeps its line-drawn version as a fallback.
"use strict";

const Sprites = (() => {
  const load = (name) => { const img = new Image(); img.src = "../art/" + name + ".png"; return img; };
  const anvilImg = load("anvil"), frameImg = load("gate-frame"), barsImg = load("gate-bars");
  const ready = (img) => img.complete && img.naturalWidth > 0;

  // The gate art is 65x50. Its opening spans x 19..46, y 19..46.
  const S = 2, OPEN = { x: 19, y: 19, w: 27, h: 27 };

  // `x` is the middle of the anvil, `y` its foot.
  function anvil(ctx, x, y, scale) {
    if (!ready(anvilImg)) return false;
    const w = 52 * scale, h = w * 30 / 58;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(anvilImg, x - w / 2, y - h, w, h);
    ctx.restore();
    return true;
  }

  // `x` is the middle of the gateway, `y` the ground the iron rests on, and
  // `rise` runs from 0 (down) to 1 (raised).
  function gate(ctx, x, y, rise) {
    if (!ready(frameImg) || !ready(barsImg)) return false;
    const left = x - (OPEN.x + OPEN.w / 2) * S, top = y - (OPEN.y + OPEN.h) * S;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.save();
    ctx.beginPath();
    ctx.rect(left + OPEN.x * S, top + OPEN.y * S, OPEN.w * S, OPEN.h * S);
    ctx.clip();
    ctx.drawImage(barsImg, left, top - rise * OPEN.h * S, 65 * S, 50 * S);
    ctx.restore();
    ctx.drawImage(frameImg, left, top, 65 * S, 50 * S); // covers the arch's corners
    ctx.restore();
    return true;
  }

  return { anvil, gate };
})();
