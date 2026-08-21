// Small synth SFX library for level 29. Three persistent tone voices --
// "S" (the live main-chain beam currently reaching the final receiver from
// the south), "R" and "L" (the right/left crystals, latched on permanently
// the moment each is first activated) -- each independently crossfaded
// on/off by `setToneCue`, same gain-bus + StereoPannerNode shape level
// 25/26's own guiding-hum/tone-cue voices already use. "S" is a genuinely
// live 0/1 value, recomputed every frame off the current beam relay; "R"/
// "L" are effectively one-way switches once they first turn on, matching
// their own crystals' "once activated they stay working" behavior.
"use strict";

const SFX = (() => {
  let ctx = null;
  let masterGain = null;
  let toneVoices = null; // { S: {bus,panner}, R: {...}, L: {...} }

  const TONE_FREQ = { S: 523.25, R: 659.25, L: 783.99 }; // C5, E5, G5

  function ensureContext() {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = ctx.createGain();
    masterGain.gain.value = 0.5;
    masterGain.connect(ctx.destination);
  }

  function makeToneVoice(freq) {
    const bus = ctx.createGain();
    bus.gain.value = 0;
    const panner = ctx.createStereoPanner();
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = freq;
    const osc2 = ctx.createOscillator(); // quiet detuned shimmer for presence
    osc2.type = "sine";
    osc2.frequency.value = freq * 1.006;
    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = 0.35;
    osc.connect(bus);
    osc2.connect(osc2Gain);
    osc2Gain.connect(bus);
    bus.connect(panner);
    panner.connect(masterGain);
    osc.start();
    osc2.start();
    return { bus, panner };
  }

  function start() {
    ensureContext();
    if (ctx.state === "suspended") ctx.resume();
    if (toneVoices) return;
    toneVoices = {};
    Object.entries(TONE_FREQ).forEach(([id, freq]) => { toneVoices[id] = makeToneVoice(freq); });
  }

  // `closeness` is always 0 or 1 here (on/off, not distance-based), `pan`
  // -1 (left) -> 1 (right). Independent per tone, so however many of the
  // three final inputs are currently satisfied, exactly that many tones
  // sound at once -- all three together is the completed arpeggio.
  function setToneCue(toneName, closeness, pan) {
    if (!ctx || !toneVoices) return;
    const voice = toneVoices[toneName];
    if (!voice) return;
    const v = Math.max(0, Math.min(1, closeness));
    voice.bus.gain.setTargetAtTime(v * 0.2, ctx.currentTime, 0.08);
    voice.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), ctx.currentTime, 0.08);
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

  // A soft two-note twinkle -- level 15/24/28's own reveal chime, reused
  // verbatim -- played once when the vault actually blows open (all three
  // inputs simultaneously true for the first time).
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

  return { start, setToneCue, reveal, winChime };
})();
