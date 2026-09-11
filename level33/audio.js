// Small synth SFX library for level 21 — a mechanical lever/altar/statue
// set plus the shared fallWhistle/winChime shapes every trap-door level
// uses. Extended for the three-room rebuild: pickupChime (WHO/DOOR token
// collection), bounceThud (room 1/2's harmless recoverable failures),
// commitClunk + sealClang (room 3's commit lever and the portcullis it
// drops), and a pitch-shifted armSwing for rooms 1/2's affirm/deny axis.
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

  // A single mechanical clunk -- the lever committing to its one pull.
  function leverPull() {
    if (!ctx) return;
    const now = ctx.currentTime;
    tone(150, 0.1, "square", 0.28, now);
    tone(80, 0.16, "sine", 0.2, now + 0.04);
  }

  // Touching an already-used lever -- a duller, shorter thud, reading as
  // "this doesn't do anything anymore" rather than a real event.
  function leverJammed() {
    if (!ctx) return;
    const now = ctx.currentTime;
    tone(90, 0.08, "square", 0.12, now);
  }

  // A low stone-grinding creak as the queried statue's arm swings into
  // position -- distinct from the lever's own sharper click. `positive`
  // (rooms 1/2's affirm/deny axis only; omitted for room 3's left/right
  // swing) nudges the pitch up for an affirm, down for a deny, so the two
  // read as different events even with the fog hiding the arm itself.
  function armSwing(positive) {
    if (!ctx) return;
    const now = ctx.currentTime;
    const base = positive === true ? 85 : positive === false ? 58 : 70;
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.linearRampToValueAtTime(base - 20, now + 0.4);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.16, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.47);
  }

  // A bright, light click -- picking up a WHO or DOOR token. Distinct
  // from every other cue in the set (all lower and either sharper or
  // more mechanical), so "you're now carrying something" reads instantly.
  function pickupChime() {
    if (!ctx) return;
    const now = ctx.currentTime;
    tone(880, 0.07, "sine", 0.18, now);
  }

  // Room 1/2's harmless recoverable failure -- a soft, springy "boing,"
  // not a zap or a thud, since nothing bad actually happened.
  function bounceThud() {
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.09);
    osc.frequency.exponentialRampToValueAtTime(180, now + 0.22);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.22, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  // Room 3's commit lever -- a heavier, more deliberate clunk than the
  // altar's own lighter mechanism, reading as "this is final."
  function commitClunk() {
    if (!ctx) return;
    const now = ctx.currentTime;
    tone(120, 0.14, "square", 0.3, now);
    tone(60, 0.22, "sine", 0.24, now + 0.05);
  }

  // The portcullis dropping the instant a commit locks in -- a short,
  // heavy scrape-and-slam.
  function sealClang() {
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(300, now);
    osc.frequency.exponentialRampToValueAtTime(40, now + 0.3);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.3, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.34);
  }

  // Classic cartoon "falling" slide-whistle -- same shape as every other
  // level's floor-collapse trap.
  function fallWhistle() {
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(1200, now);
    osc.frequency.exponentialRampToValueAtTime(90, now + 0.7);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.75);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.78);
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

  return {
    start, leverPull, leverJammed, armSwing, fallWhistle, winChime,
    pickupChime, bounceThud, commitClunk, sealClang,
  };
})();
