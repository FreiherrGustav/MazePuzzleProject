// Small SFX library for level 27. Everything here is a plain synth tone --
// the "uh-oh" cue and the skull-trap's own red overlay are handled by
// Engine.playUhOh() (a shared recorded clip) and game.js's own
// drawSkullTrapOverlay() respectively, neither of which needs anything
// from this file.
"use strict";

const SFX = (() => {
  let ctx = null;
  let masterGain = null;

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

  // A soft two-note twinkle the instant both dials land on their hidden
  // targets -- level 15/24/28's own reveal chime, reused verbatim, so the
  // player gets a confirmation beat even before they've walked over to
  // actually see the orb appear.
  function reveal() {
    if (!ctx) return;
    const now = ctx.currentTime;
    tone(880, 0.12, "sine", 0.16, now);
    tone(1318.5, 0.18, "sine", 0.14, now + 0.09);
  }

  function winChime() {
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 784.0, 1046.5].forEach((f, i) => tone(f, 0.5, "sine", 0.25, now + i * 0.09));
  }

  return { start, reveal, winChime };
})();
