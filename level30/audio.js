// Small SFX library for level 28. The one unusual cue: "ancient mechanical
// gears" is a real ~13s sample, decoded once into a real AudioBuffer (fetch
// + decodeAudioData, the same technique level 23's own portalFallCue uses
// for real-sample playback) so it can be looped and stopped under live
// control -- the cue starts the instant the player actually moves a dial,
// keeps sustaining (looped) for as long as they keep ticking, and only
// begins its fade-out once they've stopped AND at least GEARS_MIN_PLAY_SEC
// has actually played (see gearsBegin/gearsRequestStop below). Comic
// falling-hole death (a decoy path opening) reuses the same plain synth
// whistle every other trap in this project already uses.
"use strict";

const SFX = (() => {
  let ctx = null;
  let masterGain = null;
  let exitOrbAudio = null; // "Exit Orb Warp.mp3", preloaded in start()

  const SOUND_DIR = "../Sounds/";
  const GEARS_FILE = "ancient mechanical gears.mp3.mp3"; // copied byte-for-byte, double extension and all
  const GEARS_FADE_IN = 0.08;
  const GEARS_FADE_OUT = 1.8; // long, slow settle rather than a quick cutoff
  const GEARS_LEVEL = 0.6;
  const GEARS_MIN_PLAY_SEC = 3.0; // the cue never fades out before this much has actually played
  let gearsBuffer = null;
  let gearsSample = null; // plain-<audio> fallback if the buffer isn't decoded yet

  let gearsSrc = null;
  let gearsGainNode = null;
  let gearsStartedAt = 0;
  let gearsActive = false;
  let gearsPendingStopTimer = null;

  const PORTAL_FALL_FILE = "Ah portal fall.mp3";
  let portalFallAudio = null;

  function ensureContext() {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = ctx.createGain();
    masterGain.gain.value = 0.5;
    masterGain.connect(ctx.destination);
  }

  function loadGearsBuffer() {
    if (gearsBuffer || !ctx) return;
    fetch(SOUND_DIR + encodeURIComponent(GEARS_FILE))
      .then((r) => r.arrayBuffer())
      .then((data) => ctx.decodeAudioData(data))
      .then((decoded) => { gearsBuffer = decoded; })
      .catch(() => {});
  }

  function start() {
    ensureContext();
    if (ctx.state === "suspended") ctx.resume();
    if (!exitOrbAudio) {
      exitOrbAudio = new Audio(SOUND_DIR + encodeURIComponent("Exit Orb Warp.mp3"));
      exitOrbAudio.preload = "auto";
    }
    if (!gearsSample) {
      gearsSample = new Audio(SOUND_DIR + encodeURIComponent(GEARS_FILE));
      gearsSample.preload = "auto";
    }
    if (!portalFallAudio) {
      portalFallAudio = new Audio(SOUND_DIR + encodeURIComponent(PORTAL_FALL_FILE));
      portalFallAudio.preload = "auto";
    }
    loadGearsBuffer();
  }

  // Portal trap rooms -- same falling-hole death sequence as a floor trap,
  // just an audibly different cue (level 23's own real sample) so it reads
  // as "a portal," not a collapse.
  function portalFallCue() {
    if (!portalFallAudio) return;
    const node = portalFallAudio.cloneNode();
    node.volume = 1.0;
    node.play().catch(() => {});
  }

  // Starts the gears cue looping from the top of the sample, if it isn't
  // already sustaining -- called every tick while the player is actively
  // turning a dial. Idempotent while already active: a mid-turn call just
  // cancels any fade-out that was pending from a brief pause, it never
  // restarts the sample or stacks a second copy on top.
  function gearsBegin() {
    if (gearsActive) {
      if (gearsPendingStopTimer) { clearTimeout(gearsPendingStopTimer); gearsPendingStopTimer = null; }
      return;
    }
    if (!ctx || !gearsBuffer) {
      // Fallback -- buffer not decoded yet. No clean way to loop/fade a
      // plain <audio> element precisely, so this just plays the whole
      // sample once at a fixed level; rare in practice since decoding
      // finishes well before a player has found both hidden clue rooms
      // and dialed anything in.
      if (!gearsSample) return;
      const node = gearsSample.cloneNode();
      node.volume = GEARS_LEVEL;
      node.play().catch(() => {});
      return;
    }
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = gearsBuffer;
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(GEARS_LEVEL, now + GEARS_FADE_IN);
    src.connect(gain);
    gain.connect(masterGain);
    src.start(now);

    gearsSrc = src;
    gearsGainNode = gain;
    gearsStartedAt = now;
    gearsActive = true;
  }

  // Called once the dial has gone idle for a beat -- schedules the actual
  // fade-out, but never sooner than GEARS_MIN_PLAY_SEC after gearsBegin(),
  // so a brief tap-and-stop still gets a real "gears turning" moment rather
  // than an audible fade-in-then-immediately-fade-out blip. If the player
  // starts ticking again before this fires, gearsBegin() above cancels it.
  function gearsRequestStop() {
    if (!gearsActive || !gearsSrc || gearsPendingStopTimer) return;
    const elapsedMs = (ctx.currentTime - gearsStartedAt) * 1000;
    const waitMs = Math.max(0, GEARS_MIN_PLAY_SEC * 1000 - elapsedMs);
    gearsPendingStopTimer = setTimeout(() => {
      gearsPendingStopTimer = null;
      gearsFadeOutNow();
    }, waitMs);
  }

  function gearsFadeOutNow() {
    if (!gearsActive || !gearsSrc || !gearsGainNode) return;
    const now = ctx.currentTime;
    gearsGainNode.gain.cancelScheduledValues(now);
    gearsGainNode.gain.setValueAtTime(GEARS_LEVEL, now);
    gearsGainNode.gain.exponentialRampToValueAtTime(0.0001, now + GEARS_FADE_OUT);
    gearsSrc.stop(now + GEARS_FADE_OUT + 0.05);
    gearsActive = false;
    gearsSrc = null;
    gearsGainNode = null;
  }

  // Immediate, unconditional stop -- used on death/reset, where the room's
  // whole state (including the puzzle) is discarded anyway, so any pending
  // "wait for the minimum, then fade" timer needs to be dropped too rather
  // than left to fire later over a freshly-reset dial.
  function gearsHardStop() {
    if (gearsPendingStopTimer) { clearTimeout(gearsPendingStopTimer); gearsPendingStopTimer = null; }
    if (!gearsActive || !gearsSrc || !gearsGainNode) return;
    const now = ctx.currentTime;
    gearsGainNode.gain.cancelScheduledValues(now);
    gearsGainNode.gain.setValueAtTime(GEARS_LEVEL, now);
    gearsGainNode.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
    gearsSrc.stop(now + 0.2);
    gearsActive = false;
    gearsSrc = null;
    gearsGainNode = null;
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

  // Classic cartoon "falling" slide-whistle -- a decoy path opening underfoot.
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

  // A soft two-note twinkle for the hidden-room clue reveal -- level
  // 15/24's own dwell-tell reveal chime, reused verbatim.
  function reveal() {
    if (!ctx) return;
    const now = ctx.currentTime;
    tone(880, 0.12, "sine", 0.16, now);
    tone(1318.5, 0.18, "sine", 0.14, now + 0.09);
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

  return { start, gearsBegin, gearsRequestStop, gearsHardStop, fallWhistle, portalFallCue, reveal, winChime };
})();
