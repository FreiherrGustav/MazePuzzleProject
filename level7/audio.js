// Small synth SFX library for the repeated-fork pitch-guess mechanic.
// Two persistent tone voices (up/down, matching the two corridors) whose
// FREQUENCY is set by game.js's random per-attempt assignment, and whose
// VOLUME is a pure proximity crossfade — game.js owns all of that logic,
// this file just knows how to make the sounds.
"use strict";

const SFX = (() => {
  let ctx = null;
  let masterGain = null;
  const SOUND_DIR = "../Sounds/";
  let exitOrbAudio = null; // "Exit Orb Warp.mp3", preloaded in start()
  let started = false;
  let upVoice = null, downVoice = null;

  function ensureContext() {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = ctx.createGain();
    masterGain.gain.value = 0.5;
    masterGain.connect(ctx.destination);
  }

  function makeToneVoice(initialFreq) {
    const bus = ctx.createGain();
    bus.gain.value = 0;
    bus.connect(masterGain);
    const osc = ctx.createOscillator();
    osc.type = "sine"; // clean sine — maximum pitch clarity, no timbral distraction
    osc.frequency.value = initialFreq;
    const osc2 = ctx.createOscillator(); // very quiet octave-up shimmer, just for a touch of body
    osc2.type = "sine";
    osc2.frequency.value = initialFreq * 2;
    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = 0.15;
    osc.connect(bus);
    osc2.connect(osc2Gain);
    osc2Gain.connect(bus);
    osc.start();
    osc2.start();
    return { bus, osc, osc2 };
  }

  function start() {
    ensureContext();
    if (ctx.state === "suspended") ctx.resume();
    if (!exitOrbAudio) {
      exitOrbAudio = new Audio(SOUND_DIR + encodeURIComponent("Exit Orb Warp.mp3"));
      exitOrbAudio.preload = "auto";
    }
    if (started) return;
    started = true;
    upVoice = makeToneVoice(MAZE.lowFreq);
    downVoice = makeToneVoice(MAZE.highFreq);
  }

  // Called once per attempt (on reset) — sets which pitch is currently on
  // which corridor. Frequency ramps quickly rather than jumping, just to
  // avoid a click; this happens while the player is at start, well
  // outside AUDIBLE_RANGE of either orb, so it's never itself a tell.
  function setUpFrequency(f) {
    if (!ctx || !started) return;
    upVoice.osc.frequency.setTargetAtTime(f, ctx.currentTime, 0.02);
    upVoice.osc2.frequency.setTargetAtTime(f * 2, ctx.currentTime, 0.02);
  }
  function setDownFrequency(f) {
    if (!ctx || !started) return;
    downVoice.osc.frequency.setTargetAtTime(f, ctx.currentTime, 0.02);
    downVoice.osc2.frequency.setTargetAtTime(f * 2, ctx.currentTime, 0.02);
  }
  function setUpVolume(v) {
    if (!ctx || !started) return;
    upVoice.bus.gain.setTargetAtTime(Math.max(0, Math.min(1, v)) * 0.28, ctx.currentTime, 0.12);
  }
  function setDownVolume(v) {
    if (!ctx || !started) return;
    downVoice.bus.gain.setTargetAtTime(Math.max(0, Math.min(1, v)) * 0.28, ctx.currentTime, 0.12);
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

  // Comic "yelp" — a quick rising-then-cut squeak for the wrong (high-pitch)
  // orb, thematically echoing "high" without being an unexplained death.
  function deathYelp() {
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(500, now);
    osc.frequency.exponentialRampToValueAtTime(1400, now + 0.12);
    osc.frequency.exponentialRampToValueAtTime(90, now + 0.4);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.3, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.44);
  }

  // Clean rising sci-fi sweep — the warp-back, visually distinct from death.
  function warpWhoosh() {
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(200, now);
    osc.frequency.exponentialRampToValueAtTime(1300, now + 0.4);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.25, now + 0.05);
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

  return { start, setUpFrequency, setDownFrequency, setUpVolume, setDownVolume, deathYelp, warpWhoosh, winChime };
})();
