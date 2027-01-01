// Sprites -- the anvil, the stone gate and the four lock signs. Opt in with "sprites" in
// tools/levels.json. Each draw returns false until its image has loaded, so a
// level keeps its line-drawn version as a fallback.
"use strict";

const Sprites = (() => {
  const load = (name) => { const img = new Image(); img.src = "../art/" + name + ".png"; return img; };
  const anvilImg = load("anvil"), postImg = load("gate-post"), barsImg = load("gate-bars");
  const ready = (img) => img.complete && img.naturalWidth > 0;

  // The slim gate, cut from the gatehouse art: 35x23 of open, spiked iron between two 6x22
  // posts, drawn at twice size to span a 70px corridor.
  const S = 2, BARS = { w: 35, h: 23 }, POST = { w: 6, h: 22 };
  const PEEK = 3; // rows of spikes still showing when the gate is up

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
    if (!ready(postImg) || !ready(barsImg)) return false;
    const w = BARS.w * S, h = BARS.h * S, left = x - w / 2, top = y - h;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, w, h);
    ctx.clip();
    ctx.drawImage(barsImg, left, top - rise * (BARS.h - PEEK) * S, w, h);
    ctx.restore();
    for (const px of [left - POST.w * S, left + w]) ctx.drawImage(postImg, px, y - POST.h * S + 2, POST.w * S, POST.h * S);
    ctx.restore();
    return true;
  }

  // The dial's sun, moon, water and mountain: white line art, tinted to suit.
  const SIGN_NAMES = ["sun", "moon", "water", "mountain"];
  const signImgs = Object.fromEntries(SIGN_NAMES.map((n) => [n, load("sign-" + n)]));
  const tinted = {};

  // Centred on (x,y), `size` wide.
  function sign(ctx, name, x, y, size, color) {
    const img = signImgs[name];
    if (!ready(img)) return false;
    const key = name + color;
    if (!tinted[key]) {
      const c = document.createElement("canvas");
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      const t = c.getContext("2d");
      t.drawImage(img, 0, 0);
      t.globalCompositeOperation = "source-in";
      t.fillStyle = color;
      t.fillRect(0, 0, c.width, c.height);
      tinted[key] = c;
    }
    ctx.drawImage(tinted[key], x - size / 2, y - size / 2, size, size);
    return true;
  }

  return { anvil, gate, sign };
})();
