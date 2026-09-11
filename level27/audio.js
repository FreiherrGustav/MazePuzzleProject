// Small synth SFX library for level 25. The one new voice here is a
// persistent "hum" -- a single high-pitched tone (880Hz, "A5," matching
// level 6's own highFreq/"two octaves apart" convention) whose volume
// crossfades in on proximity to whichever corridor currently carries it,
// same gain-bus + StereoPannerNode shape as level 20's own bridgeVoice/
// setBridgeCue -- just one voice instead of a dual up/down pair, since only
// the correct path (or, in the Minotaur room, the hidden wall once hinted)
// ever hums here; everything else stays silent. Tiger/win cues are the
// same plain synth shapes every other level already uses; portalFallCue is
// the real "Ah portal fall.mp3" sample level 23 already ships, reused here
// as a purely audible flavor difference from a floor-collapse trap -- both
// still end the same way (the ordinary falling-hole death sequence).
"use strict";

const SFX = (() => {
  let ctx = null;
  let masterGain = null;
  let exitOrbAudio = null; // "Exit Orb Warp.mp3", preloaded in start()
  let humVoice = null;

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
    if (humVoice) return;
    const bus = ctx.createGain();
    bus.gain.value = 0;
    const panner = ctx.createStereoPanner();
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = 880.0; // A5 -- "the high pitch"
    const osc2 = ctx.createOscillator(); // quiet detuned shimmer for presence
    osc2.type = "sine";
    osc2.frequency.value = 880.0 * 1.006;
    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = 0.35;
    osc.connect(bus);
    osc2.connect(osc2Gain);
    osc2Gain.connect(bus);
    bus.connect(panner);
    panner.connect(masterGain);
    osc.start();
    osc2.start();
    humVoice = { bus, panner };
  }

  // `closeness` 0 (out of range / no cue active) -> 1 (dead on the
  // corridor's centerline). `pan` -1 (left) -> 1 (right).
  function setHumCue(closeness, pan) {
    if (!ctx || !humVoice) return;
    const v = Math.max(0, Math.min(1, closeness));
    humVoice.bus.gain.setTargetAtTime(v * 0.18, ctx.currentTime, 0.1);
    humVoice.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), ctx.currentTime, 0.1);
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

  return { start, setHumCue, fallWhistle, portalFallCue, winChime };
})();
