// Small SFX library for level 28. The one unusual cue: "ancient mechanical
// gears" is a real ~13s sample, but the room only ever plays its own last
// ~2 seconds -- decoded once into a real AudioBuffer (fetch +
// decodeAudioData, the same technique level 23's own portalFallCue uses
// for real-sample playback) purely so playback can start from a live
// offset (`source.start(now, buffer.duration - 2)`), landing on whatever
// the tail actually is rather than a hardcoded guess at the file's exact
// length. Comic falling-hole death (a decoy path opening) reuses the same
// plain synth whistle every other trap in this project already uses.
"use strict";

const SFX = (() => {
  let ctx = null;
  let masterGain = null;

  const SOUND_DIR = "../Sounds/";
  const GEARS_FILE = "ancient mechanical gears.mp3.mp3"; // copied byte-for-byte, double extension and all
  const GEARS_TAIL_SEC = 2;
  let gearsBuffer = null;
  let gearsSample = null; // plain-<audio> fallback if the buffer isn't decoded yet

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

  // Plays only the sample's own final GEARS_TAIL_SEC seconds -- "the dial
  // stopped moving, and a beat later, gears click somewhere far off."
  function gearsSettleCue() {
    if (ctx && gearsBuffer) {
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = gearsBuffer;
      const gain = ctx.createGain();
      gain.gain.value = 0.6;
      src.connect(gain);
      gain.connect(masterGain);
      const offset = Math.max(0, gearsBuffer.duration - GEARS_TAIL_SEC);
      src.start(now, offset);
      return;
    }
    // Fallback -- buffer not decoded yet. No clean way to seek a plain
    // <audio> element's start point reliably across browsers before
    // playback begins, so this just plays the whole thing; rare in
    // practice since decoding finishes well before a player has found
    // both hidden clue rooms and dialed anything in.
    if (!gearsSample) return;
    const node = gearsSample.cloneNode();
    node.volume = 0.6;
    node.play().catch(() => {});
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

  function winChime() {
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 784.0, 1046.5].forEach((f, i) => tone(f, 0.5, "sine", 0.25, now + i * 0.09));
  }

  return { start, gearsSettleCue, fallWhistle, portalFallCue, reveal, winChime };
})();
