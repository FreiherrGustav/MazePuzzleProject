// Small SFX library for level 22. fallWhistle/winChime are the same synth
// shapes every other level's ambient floor-collapse trap and win use;
// portalFallCue plays a real sample ("Ah portal fall.mp3") instead of the
// usual falling scream, for the level-progression (true) portals
// specifically -- a genuine death, tiger catch, floor collapse, or FALSE
// portal still gets the ordinary fallWhistle()/Engine.playFallScream()
// pairing, unchanged.
"use strict";

const SFX = (() => {
  let ctx = null;
  let masterGain = null;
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
    loadPortalFallBuffers();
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

  // Real sample, same load-once / cloneNode-to-overlap pattern as
  // shared/tiger-trap.js's own playOne -- kept as the fallback path for
  // portalFallCue() if the Web Audio buffer below isn't decoded yet.
  const SOUND_DIR = "../Sounds/";
  const PORTAL_FALL_FILES = ["Ah portal fall.mp3"];
  let samples = null;
  function preloadSamples() {
    if (samples) return;
    samples = { portalFall: PORTAL_FALL_FILES.map((n) => new Audio(SOUND_DIR + encodeURIComponent(n))) };
    samples.portalFall.forEach((a) => { a.preload = "auto"; });
  }
  preloadSamples();

  // Decoded AudioBuffer version of the same clip, fetched once audio is
  // unlocked (ctx exists) -- only this can be routed through the echo
  // chain below, since a plain <audio> element has no Web Audio graph to
  // tap into without a MediaElementSourceNode (which would also permanently
  // claim that element, complicating the pick-one-at-random/replay pattern
  // every other SFX in this project already relies on). Usually well ready
  // before the player actually reaches a portal; portalFallCue() falls
  // back to the plain sample if it's still mid-decode.
  let portalFallBuffers = null;
  function loadPortalFallBuffers() {
    if (portalFallBuffers || !ctx) return;
    portalFallBuffers = PORTAL_FALL_FILES.map(() => null);
    PORTAL_FALL_FILES.forEach((name, i) => {
      fetch(SOUND_DIR + encodeURIComponent(name))
        .then((r) => r.arrayBuffer())
        .then((data) => ctx.decodeAudioData(data))
        .then((decoded) => { portalFallBuffers[i] = decoded; })
        .catch(() => {});
    });
  }

  // A true portal's fall -- "Ah portal fall.mp3" instead of the falling
  // scream, since nothing actually went wrong, but run through a
  // feedback-delay echo that thins out and sags in pitch over its own
  // decay -- the "sound itself is falling away" match for the visual.
  function playPortalFallWithEcho(buffer) {
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    // A slow downward pitch sag, as if the source is receding -- distinct
    // from fallWhistle's own sweep (that one's the whistle ITSELF diving;
    // this is a fixed clip just sounding farther away over time). Spread
    // across the sample's own ~3s length rather than the old 1.4s (tuned
    // for the previous, much shorter clip).
    src.playbackRate.setValueAtTime(1, now);
    src.playbackRate.exponentialRampToValueAtTime(0.7, now + 3.0);

    // Boosted well past this level's usual SFX levels -- the echo itself
    // was too soft to actually notice at the normal volume, and this is
    // the one effect in the level meant to be heard clearly, not blended
    // in. Only this call site gets it; nothing else in the level (or any
    // other level, since masterGain itself is untouched) gets louder.
    const dry = ctx.createGain();
    dry.gain.value = 1.15;

    // delayTime has to clear the sample's own audible length (~2s for "Ah
    // portal fall.mp3," which is 3s long with a real tail) or the "echo"
    // just overlaps the tail of the original sound and reads as a
    // slightly longer decay, not a repeat -- confirmed by rendering this
    // exact graph through an OfflineAudioContext and inspecting the
    // output: shorter delays produced one smooth decay curve with no
    // second bump at all, while 2.0s produces three clearly separate
    // rise-then-fall repeats, each quieter than the last. createDelay's
    // own first argument is the node's maximum delay, NOT just an initial
    // value -- it silently clamps delayTime to whatever's passed here, so
    // this has to be raised alongside the value below or the request
    // (2.0s) gets truncated back down without any error.
    const delay = ctx.createDelay(3.0);
    delay.delayTime.value = 2.0;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.5; // each repeat is roughly half the volume of the last -- this alone is the decay
    const feedbackFilter = ctx.createBiquadFilter();
    feedbackFilter.type = "lowpass";
    feedbackFilter.frequency.value = 1600; // repeats get duller as well as quieter, like a real falling echo
    // A CONSTANT wet level, not its own fade -- an earlier version ramped
    // this down starting the instant the sound played, which (confirmed
    // the same offline-rendering way) had already decayed the wet signal
    // to near-silence by the time the first delayed copy actually arrived,
    // muting the echo before it could ever be heard. The feedback gain
    // above is what should carry the decay, not a second competing timer.
    const wet = ctx.createGain();
    wet.gain.value = 0.95;

    src.connect(dry).connect(masterGain);
    src.connect(delay);
    delay.connect(feedbackFilter);
    feedbackFilter.connect(feedback);
    feedback.connect(delay); // the actual feedback loop
    delay.connect(wet).connect(masterGain);

    src.start(now);
  }

  function portalFallCue() {
    if (ctx && portalFallBuffers) {
      const buf = portalFallBuffers[Math.floor(Math.random() * portalFallBuffers.length)];
      if (buf) { playPortalFallWithEcho(buf); return; }
    }
    // Fallback -- buffer not decoded yet (or Web Audio unavailable): the
    // plain sample, no echo, but still boosted (an <audio> element's
    // volume caps at 1.0, so this is as loud as the fallback path can get).
    if (!samples) return;
    const src = samples.portalFall[Math.floor(Math.random() * samples.portalFall.length)];
    const node = src.cloneNode();
    node.volume = 1.0;
    node.play().catch(() => {});
  }

  // Classic cartoon "falling" slide-whistle -- same shape as every other
  // level's ambient floor-collapse trap, used for every actual death here
  // too (tiger catch aside, which has its own chomp/burp cues).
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

  return { start, portalFallCue, fallWhistle, winChime };
})();
