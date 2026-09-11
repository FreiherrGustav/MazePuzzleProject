// Small synth SFX library for level 4. Only one persistent tone voice now
// — the corridor pitch cue from level 3 is gone; the button is the only
// thing with a pitch, and there's only one of it per room.
"use strict";

const SFX = (() => {
  let ctx = null;
  let masterGain = null;
  const SOUND_DIR = "../Sounds/";
  let exitOrbAudio = null; // "Exit Orb Warp.mp3", preloaded in start()
  let started = false;
  let voice = null;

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
    voice = makeToneVoice(MAZE.lowFreq);
  }

  function setFrequency(f) {
    if (!ctx || !started) return;
    voice.osc.frequency.setTargetAtTime(f, ctx.currentTime, 0.02);
    voice.osc2.frequency.setTargetAtTime(f * 2, ctx.currentTime, 0.02);
  }
  function setVolume(v) {
    if (!ctx || !started) return;
    voice.bus.gain.setTargetAtTime(Math.max(0, Math.min(1, v)) * 0.28, ctx.currentTime, 0.12);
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

  // Short, dry click-thunk — the "clue" that the hidden button was found
  // and pressed. Deliberately unglamorous: a mechanical confirmation, not
  // a reward fanfare (that's winChime's job).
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

  return { start, setFrequency, setVolume, buttonClick, winChime };
})();
