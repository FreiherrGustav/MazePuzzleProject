// Small synth SFX library for level 15. No death/collapse/tiger cues at
// all -- this level never kills the player, so there's nothing here like
// level 12's deathZap/squishThud/collapseAlarm. Instead: a reveal chime
// (a hidden room's dwell-tell crossing threshold), a flat wrong-step buzz,
// and the unlock tone once the full sequence lands. A correct tile step
// itself plays one of the shared "stone 1"/"stone 2" recorded clips via
// Engine.playStoneStep() instead of a synth tone here.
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

  // A hidden room's dwell-tell crossing threshold -- a soft two-note
  // twinkle, distinct from every other cue here (all lower/harsher), so
  // "you just found a clue" reads instantly even with fog hiding the
  // mist itself until the very next glance.
  function reveal() {
    if (!ctx) return;
    const now = ctx.currentTime;
    tone(880, 0.12, "sine", 0.16, now);
    tone(1318.5, 0.18, "sine", 0.14, now + 0.09);
  }

  // A wrong tile step -- flat, short, and unmistakably "no," not a
  // death-level punishment (nothing here actually kills the player).
  function stepWrong() {
    if (!ctx) return;
    const now = ctx.currentTime;
    tone(160, 0.16, "square", 0.2, now);
  }

  // The full sequence landing -- the wall's own unlock tone, a clean
  // rising two-note resolve, distinct from winChime's own fuller fanfare
  // (that one plays only once the orb is actually reached).
  function unlockChime() {
    if (!ctx) return;
    const now = ctx.currentTime;
    tone(523.25, 0.22, "sine", 0.24, now);
    tone(783.99, 0.32, "sine", 0.22, now + 0.14);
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

  return { start, reveal, stepWrong, unlockChime, winChime };
})();
