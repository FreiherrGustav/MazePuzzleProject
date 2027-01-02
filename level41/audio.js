// Sounds for level 41 (The Summons): bells and a few synth cues.
"use strict";

const SFX = (() => {
  let ctx = null;
  let masterGain = null;
  const SOUND_DIR = "../Sounds/";
  const FILES = {
    win: "Exit Orb Warp.mp3",
    grind: "stone grinding.mp3",
    portal: "Ah portal fall.mp3",
    roar: "tiger_roar_#1-1784396563675.mp3",
    chomp: "cartoon_tiger_eating_#2-1784396891920.mp3",
    burp: "cartoon_tiger_burp_#3-1784396920341.mp3",
  };
  const clips = {};

  function start() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      masterGain = ctx.createGain();
      masterGain.gain.value = 0.5;
      masterGain.connect(ctx.destination);
      for (const [key, name] of Object.entries(FILES)) {
        clips[key] = new Audio(SOUND_DIR + encodeURIComponent(name));
        clips[key].preload = "auto";
      }
    }
    if (ctx.state === "suspended") ctx.resume();
  }

  function play(key, volume) {
    if (!clips[key]) return;
    const node = clips[key].cloneNode();
    node.volume = volume;
    node.play().catch(() => {});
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
    winChime: () => play("win", 0.7),
    grind: () => play("grind", 0.5),
    portal: () => play("portal", 0.9),
    roar: () => play("roar", 0.7),
    chomp: () => play("chomp", 0.8),
    burp: () => play("burp", 0.6),
    alarm: () => { for (let i = 0; i < 4; i++) setTimeout(() => tone(220, 0.24, "triangle", 0.25, 660), i * 300); },
    // a struck bell: its note, and two partials that die sooner
    bell: (f) => { tone(f, 2.2, "sine", 0.3); tone(f * 2.76, 0.9, "sine", 0.1); tone(f * 5.4, 0.35, "sine", 0.05); },
    plateDown: () => { tone(110, 0.09, "square", 0.2); tone(70, 0.14, "sine", 0.18); },
    plateUp: () => tone(80, 0.08, "square", 0.1),
    gateMove: (opening, k = 1) => tone((opening ? 60 : 160) * k, 0.55, "sawtooth", opening ? 0.2 : 0.26, (opening ? 120 : 45) * k),
    forget: () => tone(520, 0.6, "sine", 0.16, 130),
    whistle: (dur) => tone(1500, dur, "sine", 0.18, 320),
    clang: (k = 1) => { tone(70, 0.25, "sine", 0.5 * k, 40); tone(523, 0.9, "triangle", 0.2 * k); tone(1244, 0.6, "square", 0.05 * k); tone(1870, 0.4, "sine", 0.08 * k); },
    armSwing: (yes) => tone(yes ? 130 : 260, 0.4, "sawtooth", 0.14, yes ? 260 : 130),
    linked: () => { tone(392, 0.9, "sine", 0.12); tone(587, 1.1, "sine", 0.08); },
    doorsOpen: () => tone(60, 0.8, "sawtooth", 0.24, 150),
    // a heavy hoof; `k` is how near it is
    step: (k) => { tone(55, 0.16, "sine", 0.06 + 0.4 * k, 35); },
    refuse: () => tone(900, 0.12, "triangle", 0.07),
    fallWhistle: () => tone(1200, 0.7, "sine", 0.28, 90),
  };
})();
