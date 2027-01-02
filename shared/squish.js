// Squish -- what the red alarm ends in. Two walls close on the player, who
// objects, loses, and floats down afterwards like a pressed leaf. Opt in with
// "squish" in tools/levels.json. Call start() once when the walls arrive, then
// draw(ctx, x, y, t) with the seconds since, until t reaches DURATION.
"use strict";

const Squish = (() => {
  const DURATION = 2.8;
  const SLAM = 1.2, PART = 1.75;
  let ac = null;

  function note(at, dur, type, peak, from, to) {
    const osc = ac.createOscillator(), gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + dur);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(peak, at + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(at);
    osc.stop(at + dur + 0.02);
  }

  function start() {
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === "suspended") ac.resume();
      const t = ac.currentTime;
      note(t + 0.1, 0.9, "sawtooth", 0.08, 55, 75);          // grinding stone
      note(t + 0.55, 0.6, "sine", 0.08, 400, 1100);           // the air going out
      note(t + SLAM, 0.28, "sine", 0.4, 140, 35);             // slam
      note(t + SLAM + 0.02, 0.2, "square", 0.09, 900, 2100);  // squeaky toy
      note(t + SLAM + 0.2, 0.16, "square", 0.06, 1900, 800);
      for (let i = 0; i < 3; i++) note(t + 1.95 + i * 0.23, 0.12, "triangle", 0.07, 900 - i * 120, 1200 - i * 160);
      note(t + 2.65, 0.07, "sine", 0.2, 500, 120);            // pat
    } catch (e) { /* no audio: the picture carries it */ }
  }

  const clamp = (v) => Math.max(0, Math.min(1, v));

  // A block of wall whose inner face is at `edge`, reaching away to `side`.
  function wall(ctx, edge, y, side, alpha) {
    const W = 44, H = 104, x = side < 0 ? edge - W : edge;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = "#6a6256";
    ctx.fillRect(x, y - 66, W, H);
    ctx.strokeStyle = "#3a352e";
    ctx.lineWidth = 2;
    for (let row = 0; row < 5; row++) {
      const ry = y - 66 + row * (H / 5);
      ctx.strokeRect(x, ry, W, H / 5);
      const jx = x + (row % 2 ? W * 0.35 : W * 0.65);
      ctx.beginPath(); ctx.moveTo(jx, ry); ctx.lineTo(jx, ry + H / 5); ctx.stroke();
    }
    ctx.restore();
  }

  function eyes(ctx, x, y, r, look) {
    for (const side of [-1, 1]) {
      ctx.fillStyle = "#fff";
      ctx.beginPath(); ctx.arc(x + side * r, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#111";
      ctx.beginPath(); ctx.arc(x + side * r + look * r * 0.5, y, r * 0.45, 0, Math.PI * 2); ctx.fill();
    }
  }

  // The figure while there is still room: arms braced against both walls.
  function standing(ctx, x, y, t, gap) {
    const pinch = clamp((34 - gap) / 28);            // 0 free, 1 crushed thin
    const w = 1 - 0.72 * pinch, h = 1 + 0.55 * pinch;
    const run = t > 0.45 ? Math.sin(t * 34) * 7 : 0;  // legs going nowhere
    const headY = y - 17 * h;
    ctx.save();
    ctx.strokeStyle = ctx.fillStyle = "#eee";
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x, headY + 5); ctx.lineTo(x, y + 4);
    if (t > 0.45) { // pushing: elbows fold as the gap shrinks
      for (const side of [-1, 1]) {
        ctx.moveTo(x, y - 6 * h);
        ctx.lineTo(x + side * gap * 0.5, y - 6 * h + Math.max(0, 22 - gap * 0.5) * 0.7);
        ctx.lineTo(x + side * gap, y - 8 * h);
      }
    } else {
      ctx.moveTo(x, y - 7); ctx.lineTo(x - 8, y + 1);
      ctx.moveTo(x, y - 7); ctx.lineTo(x + 8, y + 1);
    }
    ctx.moveTo(x, y + 4); ctx.lineTo(x - (5 * w + run), y + 16);
    ctx.moveTo(x, y + 4); ctx.lineTo(x + (5 * w - run), y + 16);
    ctx.stroke();
    ctx.beginPath(); ctx.ellipse(x, headY, 6 * w + 1, 6 * h, 0, 0, Math.PI * 2); ctx.fill();
    const look = t < 0.2 ? -1 : t < 0.42 ? 1 : 0;
    eyes(ctx, x, headY - 1, 2.6 + 3 * pinch, look); // and bulging
    if (t < 0.45) {
      ctx.fillStyle = "#ffd23f";
      ctx.font = "bold 20px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("!", x, headY - 14);
    } else {
      ctx.fillStyle = "#8fd0ff";
      for (let i = 0; i < 4; i++) {
        const p = (t * 2.6 + i * 0.25) % 1, side = i % 2 ? 1 : -1;
        ctx.beginPath(); ctx.arc(x + side * (6 + p * 18), headY - 8 - Math.sin(p * Math.PI) * 14 + p * 10, 2, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  }

  // Afterwards: as thin as paper, swaying down to the floor.
  function pressed(ctx, x, y, t) {
    const f = clamp((t - PART - 0.15) / 0.8);
    const sway = Math.sin(f * Math.PI * 3) * 18 * (1 - f);
    const lie = f * f;                                   // upright -> flat
    ctx.save();
    ctx.translate(x + sway, y + 14 * f);
    ctx.rotate(lie * Math.PI / 2 + Math.sin(f * Math.PI * 3) * 0.5 * (1 - f));
    ctx.fillStyle = "#eee";
    ctx.beginPath(); ctx.ellipse(0, -2, 3.5, 22, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0, -27, 5, 8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    if (f >= 1) { // it blinks
      const blink = Math.floor((t - 2.45) * 9) % 3 === 1;
      if (!blink) eyes(ctx, x + 27, y + 12, 2.6, -1);
    }
  }

  function stars(ctx, x, y, t) {
    const a = t - SLAM;
    if (a < 0 || a > 0.55) return;
    ctx.save();
    ctx.fillStyle = "#ffd23f";
    ctx.globalAlpha = 1 - a / 0.55;
    ctx.font = "16px system-ui, sans-serif";
    ctx.textAlign = "center";
    for (let i = 0; i < 7; i++) {
      const ang = (i / 7) * Math.PI * 2 + a * 3, d = 14 + a * 95;
      ctx.fillText("\u2605", x + Math.cos(ang) * d, y - 12 + Math.sin(ang) * d * 0.7);
    }
    ctx.restore();
  }

  // `x`,`y` is where the player stood.
  function draw(ctx, x, y, t) {
    let gap;                                              // wall face to middle
    if (t < 0.45) gap = 90 - 40 * clamp(t / 0.45);
    else if (t < SLAM) gap = 50 - 48 * Math.pow(clamp((t - 0.45) / (SLAM - 0.45)), 2);
    else if (t < PART) gap = 2;
    else gap = 2 + 110 * clamp((t - PART) / 0.45);
    const shake = t >= SLAM && t < SLAM + 0.25 ? Math.sin(t * 90) * 4 : 0;
    const alpha = t < PART ? 1 : 1 - clamp((t - PART) / 0.5);

    if (t < SLAM) standing(ctx, x, y, t, gap);
    else if (t >= PART) pressed(ctx, x, y, t);
    if (alpha > 0) {
      wall(ctx, x - gap + shake, y, -1, alpha);
      wall(ctx, x + gap + shake, y, 1, alpha);
    }
    if (t >= SLAM && t < PART) { // one hand still sticks out, and waves
      ctx.save();
      ctx.strokeStyle = "#eee";
      ctx.lineWidth = 2.6;
      ctx.lineCap = "round";
      const wave = Math.sin((t - SLAM) * 22) * 7;
      ctx.beginPath();
      ctx.moveTo(x, y - 66); ctx.lineTo(x + wave, y - 80);
      for (const d of [-5, 0, 5]) { ctx.moveTo(x + wave, y - 80); ctx.lineTo(x + wave + d, y - 87); }
      ctx.stroke();
      ctx.restore();
    }
    stars(ctx, x, y, t);
  }

  return { DURATION, start, draw };
})();
