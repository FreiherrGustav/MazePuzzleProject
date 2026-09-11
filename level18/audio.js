// Small SFX library for level 18. fallWhistle/portalFallCue are the same
// plain synth/real-sample pair every room-chain level in this project
// already uses for its own wrong-turn traps. doorUnlock and winChime are
// the same real samples several other levels already use. minotaurBreathing
// is the one new voice -- three real breathing samples, one picked at
// random each time the player steps into the Minotaur's own hidden room.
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

  // Every level lives at single-fork-prototype/<level>/, so Sounds/ is
  // always "../Sounds/" -- same convention shared/tiger-trap.js and every
  // other level's own audio.js already use.
  const SOUND_DIR = "../Sounds/";
  const PORTAL_FALL_FILE = "Ah portal fall.mp3";
  const UNLOCK_FILE = "heavy-door-unlocking.mp3";
  const EXIT_ORB_FILE = "Exit Orb Warp.mp3";
  const BREATHING_FILES = [
    "minotaur breathing 1.mp3",
    "minotaur breathing 2.mp3",
    "Minotaur breathing 3.mp3",
  ];

  let portalFallAudio = null;
  let unlockAudio = null;
  let exitOrbAudio = null;
  let breathingSamples = null;

  function start() {
    ensureContext();
    if (ctx.state === "suspended") ctx.resume();
    if (!portalFallAudio) {
      portalFallAudio = new Audio(SOUND_DIR + encodeURIComponent(PORTAL_FALL_FILE));
      portalFallAudio.preload = "auto";
    }
    if (!unlockAudio) {
      unlockAudio = new Audio(SOUND_DIR + encodeURIComponent(UNLOCK_FILE));
      unlockAudio.preload = "auto";
    }
    if (!exitOrbAudio) {
      exitOrbAudio = new Audio(SOUND_DIR + encodeURIComponent(EXIT_ORB_FILE));
      exitOrbAudio.preload = "auto";
    }
    if (!breathingSamples) {
      breathingSamples = BREATHING_FILES.map((f) => {
        const a = new Audio(SOUND_DIR + encodeURIComponent(f));
        a.preload = "auto";
        return a;
      });
    }
  }

  // Classic cartoon "falling" slide-whistle -- same shape as every other
  // level's ambient floor-collapse trap.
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

  function portalFallCue() {
    if (!portalFallAudio) return;
    const node = portalFallAudio.cloneNode();
    node.volume = 1.0;
    node.play().catch(() => {});
  }

  // The hub's hidden north path springing open once the 4th correct room
  // is chained.
  function doorUnlock() {
    if (!unlockAudio) return;
    const node = unlockAudio.cloneNode();
    node.volume = 0.7;
    node.play().catch(() => {});
  }

  function winChime() {
    if (!exitOrbAudio) return;
    const node = exitOrbAudio.cloneNode();
    node.volume = 0.7;
    node.play().catch(() => {});
  }

  // One of the three breathing samples, picked fresh every time -- fired
  // the instant the player steps into the Minotaur's own room (see
  // game.js's checkRoomEntry).
  function minotaurBreathing() {
    if (!breathingSamples || !breathingSamples.length) return;
    const src = breathingSamples[Math.floor(Math.random() * breathingSamples.length)];
    const node = src.cloneNode();
    node.volume = 0.6;
    node.play().catch(() => {});
  }

  return { start, fallWhistle, portalFallCue, doorUnlock, winChime, minotaurBreathing };
})();
