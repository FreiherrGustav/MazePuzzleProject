// Small SFX library for level 32. winChime/reveal reuse level30's own real
// samples verbatim ("Exit Orb Warp.mp3" for the escape orb, "light crystal
// activated.mp3" for the chain-complete moment -- "just as in level30").
// fallWhistle/portalFallCue are the same plain synth/real-sample pair every
// room-chain level in this project already uses for its own wrong-turn
// traps. meltZap is the one genuinely new sound here -- the death-prism
// burst.
"use strict";

const SFX = (() => {
  let ctx = null;
  let masterGain = null;

  const SOUND_DIR = "../Sounds/";
  let exitOrbAudio = null;
  const CHAIN_COMPLETE_FILE = "light crystal activated.mp3";
  let chainCompleteAudio = null;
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
    if (!chainCompleteAudio) {
      chainCompleteAudio = new Audio(SOUND_DIR + encodeURIComponent(CHAIN_COMPLETE_FILE));
      chainCompleteAudio.preload = "auto";
    }
    if (!portalFallAudio) {
      portalFallAudio = new Audio(SOUND_DIR + encodeURIComponent(PORTAL_FALL_FILE));
      portalFallAudio.preload = "auto";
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

  // Fired once, the instant the live beam finally threads all six prisms
  // at once -- "just as in level30," the same real sample its own
  // crystalsJoined() cue uses, at the same reduced level (this can fire
  // more than once per attempt, if the chain breaks and later re-forms).
  function chainComplete() {
    if (!chainCompleteAudio) return;
    const node = chainCompleteAudio.cloneNode();
    node.volume = 0.4;
    node.play().catch(() => {});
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

  // The death-prism burst -- a harsh, short downward-sweeping tone layered
  // with a quick sizzling noise burst, distinct from the wall/Minotaur
  // "electrified" cue used elsewhere in this project (that one's a shock;
  // this is meant to read as something much worse).
  function meltZap() {
    if (!ctx) return;
    const now = ctx.currentTime;
    tone(1400, 0.4, "sawtooth", 0.3, now, { slideTo: 80 });
    tone(90, 0.5, "square", 0.22, now + 0.02, { slideTo: 40 });

    const bufferSize = ctx.sampleRate * 0.5;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.setValueAtTime(3000, now);
    filter.frequency.exponentialRampToValueAtTime(200, now + 0.45);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.3, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(masterGain);
    noise.start(now);
  }

  // A soft two-note twinkle -- reused verbatim from level30/28/24/15 -- the
  // vault actually blowing open.
  function reveal() {
    if (!ctx) return;
    const now = ctx.currentTime;
    tone(880, 0.12, "sine", 0.16, now);
    tone(1318.5, 0.18, "sine", 0.14, now + 0.09);
  }

  // Real sample -- "Exit Orb Warp.mp3" -- reaching the actual escape orb.
  function winChime() {
    if (!exitOrbAudio) return;
    const node = exitOrbAudio.cloneNode();
    node.volume = 0.7;
    node.play().catch(() => {});
  }

  return { start, chainComplete, fallWhistle, portalFallCue, meltZap, reveal, winChime };
})();
