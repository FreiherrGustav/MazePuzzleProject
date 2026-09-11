// Small synth SFX library. One real sample -- "Exit Orb Warp.mp3," played on winChime() -- everything else is a plain one-shot Web Audio tone.
"use strict";

const SFX = (() => {
  let ctx = null;
  let masterGain = null;
  const SOUND_DIR = "../Sounds/";
  let exitOrbAudio = null; // "Exit Orb Warp.mp3", preloaded in start()
  let started = false;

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
    started = true;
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

  // Faint draft/creak on lingering near the secret wall. Deliberately quiet
  // and short — a proximity+dwell tell, not an alarm.
  function draft() {
    if (!ctx) return;
    const now = ctx.currentTime;
    const bufferSize = ctx.sampleRate * 0.9;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02; // brown-ish noise, softer than white
      data[i] = last * 6;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.05, now + 0.25);
    gain.gain.linearRampToValueAtTime(0.0001, now + 0.9);
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 500;
    filter.Q.value = 0.6;
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(masterGain);
    noise.start(now);
  }

  // Bright little fanfare — the first beat of the fake-exit "victory."
  function fanfare() {
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 784.0, 1046.5].forEach((f, i) => tone(f, 0.22, "triangle", 0.28, now + i * 0.07));
  }

  // Comic descending "sad trombone" — the deflate beat.
  function sadTrombone() {
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [329.63, 311.13, 293.66, 261.63]; // E4, D#4, D4, C4 -- droopy chromatic slide
    notes.forEach((f, i) => {
      const t = now + i * 0.32;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 0.85, t + 0.3);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.22, t + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
      osc.connect(gain);
      gain.connect(masterGain);
      osc.start(t);
      osc.stop(t + 0.34);
    });
  }

  // Clean, resolved chime for the real exit.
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

  // Short mechanical click/thunk — the hidden button's only tell, since the
  // button itself is never rendered before or after.
  function buttonClick() {
    if (!ctx) return;
    const now = ctx.currentTime;
    tone(180, 0.05, "square", 0.3, now, { slideTo: 90 });
    const bufferSize = ctx.sampleRate * 0.03;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.25, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
    noise.connect(gain);
    gain.connect(masterGain);
    noise.start(now);
  }

  return { start, draft, fanfare, sadTrombone, winChime, buttonClick };
})();
