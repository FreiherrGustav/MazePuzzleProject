// Small synth SFX library for level 18 -- level 17's win chime plus the
// descending "cartoon fall" whistle (reused for both the wrong-room
// floor-collapse trap and the void bridge's fall), plus one new persistent
// voice: a soft hum that gets louder and pans toward the bridge as the
// player nears it in corridor2 -- same "discover a hidden safe path by
// ear" pattern as level 10's hiddenExitVoice, since an invisible bridge
// with literally zero cue of any kind isn't findable by a real player, only
// provably crossable in the abstract. No wall/stun sound needed (no
// permanent wall) -- the tiger traps' own roar/scream/chomp/burp come from
// the shared Tiger module, not from here.
"use strict";

const SFX = (() => {
  let ctx = null;
  let masterGain = null;
  const SOUND_DIR = "../Sounds/";
  let exitOrbAudio = null; // "Exit Orb Warp.mp3", preloaded in start()
  let bridgeVoice = null;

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
    if (bridgeVoice) return;
    const bus = ctx.createGain();
    bus.gain.value = 0;
    const panner = ctx.createStereoPanner();
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = 220;
    // A quiet, slightly-detuned second voice gives the hum a felt "presence"
    // rather than reading as a flat, clinical test tone.
    const osc2 = ctx.createOscillator();
    osc2.type = "sine";
    osc2.frequency.value = 220 * 1.008;
    osc.connect(bus);
    osc2.connect(bus);
    bus.connect(panner);
    panner.connect(masterGain);
    osc.start();
    osc2.start();
    bridgeVoice = { bus, panner };
  }

  // `closeness` 0 (out of range) -> 1 (dead on the bridge's centerline).
  // `pan` -1 (bridge is to the left) -> 1 (bridge is to the right).
  function setBridgeCue(closeness, pan) {
    if (!ctx || !bridgeVoice) return;
    const v = Math.max(0, Math.min(1, closeness));
    bridgeVoice.bus.gain.setTargetAtTime(v * 0.16, ctx.currentTime, 0.1);
    bridgeVoice.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), ctx.currentTime, 0.1);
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

  // Classic cartoon "falling" slide-whistle -- a fast descending pitch
  // sweep, brief and a little silly on purpose.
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

  return { start, fallWhistle, winChime, setBridgeCue };
})();
