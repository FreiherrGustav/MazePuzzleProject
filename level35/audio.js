// Small synth SFX set for level 35 (The Porter's Relay): plates, the gates'
// portcullises, and the anvil. winChime matches every other level.
"use strict";

const SFX = (() => {
  let ctx = null;
  let masterGain = null;
  const SOUND_DIR = "../Sounds/";
  let exitOrbAudio = null;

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

  // A plate sinking under weight -- short, dull stone click.
  function plateDown() {
    if (!ctx) return;
    const now = ctx.currentTime;
    tone(110, 0.09, "square", 0.2, now);
    tone(70, 0.14, "sine", 0.18, now + 0.03);
  }

  // The plate rising again.
  function plateUp() {
    if (!ctx) return;
    const now = ctx.currentTime;
    tone(80, 0.08, "square", 0.1, now);
  }

  // Portcullis rising (open) / dropping (closed): a heavy scrape. `pitch`
  // tells the gates apart by ear.
  function doorMove(opening, pitch) {
    if (!ctx) return;
    const now = ctx.currentTime;
    const k = pitch || 1;
    tone((opening ? 60 : 160) * k, 0.55, "sawtooth", opening ? 0.16 : 0.26, now, { slideTo: (opening ? 120 : 45) * k });
  }

  // The cartoon falling whistle, lasting until the anvil lands.
  function whistle(dur) {
    if (!ctx) return;
    tone(1500, dur, "sine", 0.18, ctx.currentTime, { slideTo: 320 });
  }

  // Anvil on stone: a thud under a few ringing, clashing partials.
  function clang(vol) {
    if (!ctx) return;
    const now = ctx.currentTime, k = vol || 1;
    tone(70, 0.25, "sine", 0.5 * k, now, { slideTo: 40 });
    tone(523, 0.9, "triangle", 0.2 * k, now);
    tone(1244, 0.6, "square", 0.05 * k, now);
    tone(1870, 0.4, "sine", 0.08 * k, now);
  }

  // E where no anvil hangs: a small, far-off clink.
  function refuse() {
    if (!ctx) return;
    tone(900, 0.12, "triangle", 0.07, ctx.currentTime);
  }

  // The slow gate creeping down.
  function ratchet() {
    if (!ctx) return;
    tone(240, 0.05, "square", 0.09, ctx.currentTime);
  }

  // Q: the echoes let go.
  function forget() {
    if (!ctx) return;
    tone(520, 0.6, "sine", 0.16, ctx.currentTime, { slideTo: 130 });
  }

  function winChime() {
    if (!exitOrbAudio) return;
    const node = exitOrbAudio.cloneNode();
    node.volume = 0.7;
    node.play().catch(() => {});
  }

  return { start, plateDown, plateUp, doorMove, whistle, clang, refuse, ratchet, forget, winChime };
})();
