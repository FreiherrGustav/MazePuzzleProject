// Small SFX library for level 21. fallWhistle/winChime are the same synth
// shapes every other level's ambient floor-collapse trap and win use; the
// sleeping tiger's purr and the locked door springing open both play real
// samples from Sounds/ (the "heavy-door-unlocking.mp3" clip requested for
// the lock, and the existing "sleeping tiger purr.mp3" -- the wake/catch
// roar/meow/scream/chomp/burp cues all still come from the shared Tiger
// module, not from here).
"use strict";

const SFX = (() => {
  let ctx = null;
  let masterGain = null;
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

  function tone(freq, dur, type, peak, now) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + Math.min(0.02, dur * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  // Real samples, same load-once / cloneNode-to-overlap pattern as
  // shared/tiger-trap.js's own playOne -- every level lives at
  // single-fork-prototype/<level>/, so Sounds/ is always "../Sounds/".
  const SOUND_DIR = "../Sounds/";
  let samples = null;
  function preloadSamples() {
    if (samples) return;
    samples = {
      unlock: new Audio(SOUND_DIR + encodeURIComponent("heavy-door-unlocking.mp3")),
      purrSample: new Audio(SOUND_DIR + encodeURIComponent("sleeping tiger purr.mp3")),
    };
    samples.unlock.preload = "auto";
    samples.purrSample.preload = "auto";
  }
  preloadSamples();

  function playSample(key, volume) {
    if (!samples || !samples[key]) return;
    const node = samples[key].cloneNode();
    node.volume = volume;
    node.play().catch(() => {});
  }

  // The locked exit(s) in the current room springing open after
  // UNLOCK_HOLD_TIME seconds motionless.
  function doorUnlock() {
    playSample("unlock", 0.7);
  }

  // Fires once the instant the player first steps into the race tiger's
  // room, while it's still dormant.
  function purr() {
    playSample("purrSample", 0.55);
  }

  // Classic cartoon "falling" slide-whistle -- same shape as every other
  // level's ambient floor-collapse trap.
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

  return { start, doorUnlock, purr, fallWhistle, winChime };
})();
