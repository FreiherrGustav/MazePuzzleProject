// Small synth SFX library for level 14 — level 12/13's core set (click,
// zap, collapse alarm, squish, win), minus lightReveal (no reveal-button
// role here: every wrong door is a real trap).
"use strict";

const SFX = (() => {
  let ctx = null;
  let masterGain = null;
  const SOUND_DIR = "../Sounds/";
  let exitOrbAudio = null; // "Exit Orb Warp.mp3", preloaded in start()

  function ensureContext() {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = ctx.createGain();
    masterGain.gain.value = 0.5;
    masterGain.connect(ctx.destination);
  }

  function start() {
    ensureContext();
    if (ctx.state === "suspended") ctx.resume();
    if (!exitOrbAudio) {
      exitOrbAudio = new Audio(SOUND_DIR + encodeURIComponent("Exit Orb Warp.mp3"));
      exitOrbAudio.preload = "auto";
    }
  }

  function tone(freq, dur, type, peak, now, opts) {
    opts = opts || {};
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, now);
    if (opts.slideTo) osc.frequency.exponentialRampToValueAtTime(opts.slideTo, now + dur);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + Math.min(0.02, dur * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  function buttonClick() {
    if (!ctx) return;
    const now = ctx.currentTime;
    tone(180, 0.09, "square", 0.22, now);
    tone(90, 0.14, "sine", 0.18, now + 0.05);
  }

  function deathZap() {
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(500, now);
    osc.frequency.exponentialRampToValueAtTime(1400, now + 0.1);
    osc.frequency.exponentialRampToValueAtTime(60, now + 0.5);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.32, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.52);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.54);
  }

  function collapseAlarm() {
    if (!ctx) return;
    const now = ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.3;
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(220, t);
      osc.frequency.exponentialRampToValueAtTime(660, t + 0.2);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.25, t + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
      osc.connect(gain);
      gain.connect(masterGain);
      osc.start(t);
      osc.stop(t + 0.26);
    }
  }

  function squishThud() {
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.exponentialRampToValueAtTime(40, now + 0.4);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.35, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.47);
  }

  // Real sample -- "Exit Orb Warp.mp3" -- in place of the old synthesized
  // four-note chime. Plays whenever the player actually reaches the exit
  // orb; the separate Music-module victory theme (Music.fadeOutAndStop()
  // elsewhere, a new track picked up on the next level) is untouched.
  function winChime() {
    if (!exitOrbAudio) return;
    const node = exitOrbAudio.cloneNode();
    node.volume = 0.7;
    node.play().catch(() => {});
  }

  return { start, buttonClick, deathZap, collapseAlarm, squishThud, winChime };
})();
