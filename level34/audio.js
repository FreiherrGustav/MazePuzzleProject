// Small synth SFX set for level 34 (Chamber of Echoes): plates, the door's
// portcullis, the sacrificial plate's warning creak, and the soft bell an
// echo gives when it settles. fallWhistle/winChime match every other
// trap-door level.
"use strict";

const SFX = (() => {
  let ctx = null;
  let masterGain = null;
  const SOUND_DIR = "../Sounds/";
  let exitOrbAudio = null;
  let creakOsc = null, creakGain = null;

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

  // A plate sinking under weight -- short, dull stone click.
  function plateDown() {
    if (!ctx) return;
    const now = ctx.currentTime;
    tone(110, 0.09, "square", 0.2, now);
    tone(70, 0.14, "sine", 0.18, now + 0.03);
  }

  // The plate rising again.
  function plateUp() {
    if (!ctx) return;
    const now = ctx.currentTime;
    tone(80, 0.08, "square", 0.1, now);
  }

  // Portcullis rising (open) / dropping (closed): a heavy scrape.
  function doorMove(opening) {
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(opening ? 60 : 160, now);
    osc.frequency.exponentialRampToValueAtTime(opening ? 120 : 45, now + 0.5);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(opening ? 0.16 : 0.26, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.57);
  }

  // The warning on a sacrificial plate: a low drone whose pitch climbs with
  // `progress` (0..1), silent at 0. Call every frame; it owns one voice.
  function setCreak(progress) {
    if (!ctx) return;
    if (progress <= 0) {
      if (creakGain) creakGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
      return;
    }
    if (!creakOsc) {
      creakOsc = ctx.createOscillator();
      creakOsc.type = "sawtooth";
      creakGain = ctx.createGain();
      creakGain.gain.value = 0;
      creakOsc.connect(creakGain);
      creakGain.connect(masterGain);
      creakOsc.start();
    }
    const t = ctx.currentTime;
    creakOsc.frequency.setTargetAtTime(48 + progress * 40, t, 0.05);
    creakGain.gain.setTargetAtTime(0.05 + progress * 0.1, t, 0.05);
  }

  // An echo settling on its final spot -- a soft two-note bell, quiet enough
  // to read as a hush, not a reward.
  function echoSettle() {
    if (!ctx) return;
    const now = ctx.currentTime;
    tone(392, 0.9, "sine", 0.1, now);
    tone(294, 1.2, "sine", 0.08, now + 0.12);
  }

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

  function winChime() {
    if (!exitOrbAudio) return;
    const node = exitOrbAudio.cloneNode();
    node.volume = 0.7;
    node.play().catch(() => {});
  }

  return { start, plateDown, plateUp, doorMove, setCreak, echoSettle, fallWhistle, winChime };
})();
