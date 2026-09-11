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
  let exitOrbAudio = null; // "Exit Orb Warp.mp3", preloaded in start()
  let toneVoices = null; // { high: {bus,panner}, mid: {...}, low: {...} }

  const SOUND_DIR = "../Sounds/";
  const PORTAL_FALL_FILE = "Ah portal fall.mp3";
  let portalFallAudio = null;

  // Two real samples, played once each during stage 1's leading walk -- see
  // game.js's own trigger points (entering x2, and the player reaching
  // orbRoom). Distinct files rather than one repeated, since they land at
  // two very different moments.
  const STOP_FOLLOWING_1_FILE = "Minotaur - Stop following 1.mp3";
  const STOP_FOLLOWING_2_FILE = "MInotaur - Stop following 2.mp3"; // capitalization typo preserved -- exact on-disk filename
  let stopFollowing1Audio = null;
  let stopFollowing2Audio = null;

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
    if (!exitOrbAudio) {
      exitOrbAudio = new Audio(SOUND_DIR + encodeURIComponent("Exit Orb Warp.mp3"));
      exitOrbAudio.preload = "auto";
    }
    if (!portalFallAudio) {
      portalFallAudio = new Audio(SOUND_DIR + encodeURIComponent(PORTAL_FALL_FILE));
      portalFallAudio.preload = "auto";
    }
    if (!stopFollowing1Audio) {
      stopFollowing1Audio = new Audio(SOUND_DIR + encodeURIComponent(STOP_FOLLOWING_1_FILE));
      stopFollowing1Audio.preload = "auto";
    }
    if (!stopFollowing2Audio) {
      stopFollowing2Audio = new Audio(SOUND_DIR + encodeURIComponent(STOP_FOLLOWING_2_FILE));
      stopFollowing2Audio.preload = "auto";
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

  // Fired once, the moment the Minotaur (now leading the way out) enters
  // the second room of its blind walk -- a beat telling the player it's
  // going to keep walking ahead of them, not that they should stop.
  function minotaurStopFollowing1() {
    if (!stopFollowing1Audio) return;
    const node = stopFollowing1Audio.cloneNode();
    node.volume = 1.0;
    node.play().catch(() => {});
  }

  // Fired once, the moment the PLAYER (not necessarily the Minotaur, which
  // may already be waiting there) actually reaches the orb room -- the
  // "you can stop following him now" beat.
  function minotaurStopFollowing2() {
    if (!stopFollowing2Audio) return;
    const node = stopFollowing2Audio.cloneNode();
    node.volume = 1.0;
    node.play().catch(() => {});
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

  return { start, setToneCue, fallWhistle, portalFallCue, minotaurStopFollowing1, minotaurStopFollowing2, winChime };
})();
