// Small synth SFX library for level 5. Three persistent tone voices: two
// for the fork corridors (up/down — same proximity-crossfade pattern as
// level 3, just now capable of high/medium/low instead of only high/low),
// plus one for the hidden button (same as level 4, still audible, just
// functionally inert now).
"use strict";

const SFX = (() => {
  let ctx = null;
  let masterGain = null;
  const SOUND_DIR = "../Sounds/";
  let exitOrbAudio = null; // "Exit Orb Warp.mp3", preloaded in start()
  let started = false;
  let upVoice = null, downVoice = null, buttonVoice = null;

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
    osc.type = "sine";
    osc.frequency.value = initialFreq;
    const osc2 = ctx.createOscillator(); // quiet octave-up shimmer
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
    buttonVoice = makeToneVoice(MAZE.lowFreq);
  }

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
  function setButtonFrequency(f) {
    if (!ctx || !started) return;
    buttonVoice.osc.frequency.setTargetAtTime(f, ctx.currentTime, 0.02);
    buttonVoice.osc2.frequency.setTargetAtTime(f * 2, ctx.currentTime, 0.02);
  }
  function setUpVolume(v) {
    if (!ctx || !started) return;
    upVoice.bus.gain.setTargetAtTime(Math.max(0, Math.min(1, v)) * 0.28, ctx.currentTime, 0.12);
  }
  function setDownVolume(v) {
    if (!ctx || !started) return;
    downVoice.bus.gain.setTargetAtTime(Math.max(0, Math.min(1, v)) * 0.28, ctx.currentTime, 0.12);
  }
  function setButtonVolume(v) {
    if (!ctx || !started) return;
    buttonVoice.bus.gain.setTargetAtTime(Math.max(0, Math.min(1, v)) * 0.28, ctx.currentTime, 0.12);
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

  // Short, dry click-thunk — the button's "clue" feedback. Still fires,
  // still sounds like it means something. It doesn't.
  function buttonClick() {
    if (!ctx) return;
    const now = ctx.currentTime;
    tone(180, 0.09, "square", 0.22, now);
    tone(90, 0.14, "sine", 0.18, now + 0.05);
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
    start,
    setUpFrequency, setDownFrequency, setButtonFrequency,
    setUpVolume, setDownVolume, setButtonVolume,
    buttonClick, winChime,
  };
})();
