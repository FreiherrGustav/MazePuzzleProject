// Sprites -- the art of the echo trials: anvil, iron gate, lock signs, plates,
// bells, floor damage, ladder and bones. Opt in with "sprites" in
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

  // Moves a value towards its target at `rate` units a second, so that gates
  // slide and swords swing instead of jumping.
  const eased = {};
  function ease(key, target, rate) {
    const now = performance.now() / 1000;
    const e = eased[key] || (eased[key] = { v: target, t: now });
    const step = Math.min(0.05, now - e.t) * rate;
    e.v += Math.max(-step, Math.min(step, target - e.v));
    e.t = now;
    return e.v;
  }

  // `x` is the middle of the gateway, `y` the ground the iron rests on, `rise`
  // runs from 0 (down) to 1 (raised) and `width` is the corridor's.
  function gate(ctx, x, y, rise, width = 70) {
    if (!ready(postImg) || !ready(barsImg)) return false;
    const w = width, h = BARS.h * S, left = x - w / 2, top = y - h;
    const at = ease("gate" + x + "," + y, rise, 2.4);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, w, h);
    ctx.clip();
    ctx.drawImage(barsImg, left, top - at * (BARS.h - PEEK) * S, w, h);
    ctx.restore();
    for (const px of [left - POST.w * S, left + w]) ctx.drawImage(postImg, px, y - POST.h * S + 2, POST.w * S, POST.h * S);
    ctx.restore();
    return true;
  }

  const art = Object.fromEntries(["plate", "plate-down", "crack", "hole", "ladder", "bone", "bell"].map((n) => [n, load(n)]));

  // Centred on (x,y), `w` by `h`, turned by `angle`.
  function stamp(ctx, name, x, y, w, h, angle) {
    const img = art[name];
    if (!ready(img)) return false;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(x, y);
    if (angle) ctx.rotate(angle);
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    ctx.restore();
    return true;
  }

  // A pressure plate of radius `r`; `ring` is the colour of whoever holds it.
  function plate(ctx, x, y, r, down, ring) {
    if (!stamp(ctx, down ? "plate-down" : "plate", x, y, 2 * r + 4, 2 * r + 4)) return false;
    if (ring) {
      ctx.save();
      ctx.strokeStyle = ring;
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(x, y, r + 1, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
    return true;
  }
  const crack = (ctx, x, y) => stamp(ctx, "crack", x, y, 80, 80);
  const hole = (ctx, x, y, r) => stamp(ctx, "hole", x, y, 2.4 * r, 2.4 * r);
  const ladder = (ctx, x, y) => stamp(ctx, "ladder", x, y - 8, 32, 72);
  const bone = (ctx, x, y, angle) => stamp(ctx, "bone", x, y, 26, 16, angle);
  const bell = (ctx, x, y, angle) => stamp(ctx, "bell", x, y, 36, 40, angle);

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

  return { anvil, gate, sign, ease, plate, crack, hole, ladder, bone, bell };
})();
