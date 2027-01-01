// Sounds for level 42 (The Doubtful Witnesses): synth cues, as the echo levels use.
"use strict";

const SFX = (() => {
  let ctx = null;
  let masterGain = null;
  let win = null;

  function start() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      masterGain = ctx.createGain();
      masterGain.gain.value = 0.5;
      masterGain.connect(ctx.destination);
      win = new Audio("../Sounds/" + encodeURIComponent("Exit Orb Warp.mp3"));
      win.preload = "auto";
    }
    if (ctx.state === "suspended") ctx.resume();
  }

  function tone(freq, dur, type, peak, slideTo) {
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + dur);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  return {
    start,
    plateDown: () => { tone(110, 0.09, "square", 0.2); tone(70, 0.14, "sine", 0.18); },
    plateUp: () => tone(80, 0.08, "square", 0.1),
    // stone grinding as the sword moves; up for yes, down for no
    armSwing: (yes) => tone(yes ? 130 : 260, 0.4, "sawtooth", 0.14, yes ? 260 : 130),
    // two notes when a statue speaks for the other
    linked: () => { tone(392, 0.9, "sine", 0.12); tone(587, 1.1, "sine", 0.08); },
    doorsOpen: () => tone(60, 0.8, "sawtooth", 0.24, 150),
    whistle: (dur) => tone(1500, dur, "sine", 0.18, 320),
    clang: (k = 1) => { tone(70, 0.25, "sine", 0.5 * k, 40); tone(523, 0.9, "triangle", 0.2 * k); tone(1244, 0.6, "square", 0.05 * k); tone(1870, 0.4, "sine", 0.08 * k); },
    fallWhistle: () => tone(1200, 0.7, "sine", 0.28, 90),
    refuse: () => tone(900, 0.12, "triangle", 0.07),
    forget: () => tone(520, 0.6, "sine", 0.16, 130),
    winChime: () => { if (!win) return; const n = win.cloneNode(); n.volume = 0.7; n.play().catch(() => {}); },
  };
})();
