// Small synth SFX library for level 26. Three persistent tone voices --
// high/mid/low (frequencies from maze-data.js's own TONE_FREQ, kept in
// sync there since that's also where the puzzle logic lives) -- each
// independently crossfading in on proximity to whichever corridor
// currently carries THAT tone, same gain-bus + StereoPannerNode shape as
// level 20/25's own single guiding hum, just three of them running at
// once (room0 can have all 3 audible simultaneously, since no tone is
// locked in yet). Tiger/win cues are the same plain synth shapes every
// other level already uses; portalFallCue is the real "Ah portal fall.mp3"
// sample level 23 already ships, reused here as a purely audible flavor
// difference from a floor-collapse trap -- both still end the same way
// (the ordinary falling-hole death sequence).
"use strict";

const SFX = (() => {
  let ctx = null;
  let masterGain = null;
  let toneVoices = null; // { high: {bus,panner}, mid: {...}, low: {...} }

  const SOUND_DIR = "../Sounds/";
  const PORTAL_FALL_FILE = "Ah portal fall.mp3";
  let portalFallAudio = null;

  function ensureContext() {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = ctx.createGain();
    masterGain.gain.value = 0.5;
    masterGain.connect(ctx.destination);
  }

  function makeToneVoice(freq) {
    const bus = ctx.createGain();
    bus.gain.value = 0;
    const panner = ctx.createStereoPanner();
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = freq;
    const osc2 = ctx.createOscillator(); // quiet detuned shimmer for presence
    osc2.type = "sine";
    osc2.frequency.value = freq * 1.006;
    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = 0.35;
    osc.connect(bus);
    osc2.connect(osc2Gain);
    osc2Gain.connect(bus);
    bus.connect(panner);
    panner.connect(masterGain);
    osc.start();
    osc2.start();
    return { bus, panner };
  }

  function start() {
    ensureContext();
    if (ctx.state === "suspended") ctx.resume();
    if (!portalFallAudio) {
      portalFallAudio = new Audio(SOUND_DIR + encodeURIComponent(PORTAL_FALL_FILE));
      portalFallAudio.preload = "auto";
    }
    if (toneVoices) return;
    toneVoices = {};
    Object.entries(TONE_FREQ).forEach(([tone, freq]) => { toneVoices[tone] = makeToneVoice(freq); });
  }

  // `closeness` 0 (out of range / no cue active) -> 1 (dead on the
  // corridor's centerline). `pan` -1 (left) -> 1 (right). Independent per
  // tone -- multiple can be simultaneously audible (room0's own 3-way
  // fork, before any tone is locked in).
  function setToneCue(toneName, closeness, pan) {
    if (!ctx || !toneVoices) return;
    const voice = toneVoices[toneName];
    if (!voice) return;
    const v = Math.max(0, Math.min(1, closeness));
    voice.bus.gain.setTargetAtTime(v * 0.18, ctx.currentTime, 0.1);
    voice.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), ctx.currentTime, 0.1);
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

  // Classic cartoon "falling" slide-whistle -- floor-collapse wrong turns.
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

  // Portal wrong turns -- same falling-hole death sequence as a floor trap,
  // just an audibly different cue so it reads as "a portal," not a collapse.
  function portalFallCue() {
    if (!portalFallAudio) return;
    const node = portalFallAudio.cloneNode();
    node.volume = 1.0;
    node.play().catch(() => {});
  }

  function winChime() {
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 784.0, 1046.5].forEach((f, i) => tone(f, 0.5, "sine", 0.25, now + i * 0.09));
  }

  return { start, setToneCue, fallWhistle, portalFallCue, winChime };
})();
