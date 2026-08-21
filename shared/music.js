"use strict";
// Background score — plays the string parts of one of two themes
// (maze-puzzle-theme-2.mid or maze-puzzle-theme-4.mid), resynthesized
// live with plain Web Audio oscillators (same zero-sample, zero-
// dependency approach SFX in every level's audio.js already uses).
// MUSIC_DATA / MUSIC_DATA_2 (shared/music-data.js and music-data-2.js,
// both loaded just before this file) each hold a note list pre-extracted
// offline from their own .mid -- see scripts/transcribe_theme4.py for
// exactly how the second one was done (same approach the original theme-2
// transcription used: only the string section -- Violins 1/2, Viola,
// Cello, Contrabass -- with each part's single keyswitch artifact at
// note 0 dropped).
//
// Track selection: re-rolled fresh (50/50) on every level's own load, each
// starting its picked track from the top. An earlier version of this
// persisted one track (and the playback position) across the whole
// browsing tab via sessionStorage for a single continuous score -- but
// that meant whichever track got picked the FIRST time a tab loaded any
// level was the only one that tab would ever hear, since normal play
// (reloading, clicking Next Level) reuses the same tab. That read as "the
// second track never plays" even though the random pick itself was
// working correctly. Re-rolling per level trades away that seamless
// cross-level continuity for actually hearing both themes in a normal
// playthrough, which is the tradeoff that was asked for here.
const Music = (() => {
  const TRACKS = [
    (typeof MUSIC_DATA !== "undefined") ? MUSIC_DATA : null,
    (typeof MUSIC_DATA_2 !== "undefined") ? MUSIC_DATA_2 : null,
  ].filter(Boolean);
  const MASTER_VOLUME = 0.16; // sits well under SFX -- ambient bed, not a lead voice
  const FADE_IN_DUR = 1.4;
  const FADE_OUT_DUR = 2.2;
  const LOOKAHEAD = 0.2;     // seconds of notes queued ahead of ctx time, each tick
  const TICK_MS = 120;

  // Per-part timbre: a little brighter/forward as you go up the string
  // section, panned across the stereo field the way a real section sits.
  // Index 5 (harp -- theme 4 only) is `pluck: true`: a plucked note
  // decays on its own the instant it's played rather than being held and
  // bowed, so scheduleNote gives it a fast-attack, decay-only envelope
  // with no sustain plateau and no vibrato, instead of reusing the
  // bowed-strings shape. Index 6 (keyboards/piano) is `piano: true` and
  // gets its own dedicated synthesis in schedulePianoNote -- a struck
  // note needs more than the harp's shape to actually read as a piano
  // rather than a second harp (see that function for why).
  const PART_TONE = [
    { pan: -0.35, gain: 0.85, cutoff: 3400 }, // violin 1
    { pan: -0.15, gain: 0.8, cutoff: 3100 },  // violin 2
    { pan: 0.15, gain: 0.85, cutoff: 2500 },  // viola
    { pan: 0.35, gain: 0.95, cutoff: 1800 },  // cello
    { pan: 0.0, gain: 0.9, cutoff: 1100 },    // contrabass
    { pan: -0.5, gain: 0.6, cutoff: 5000, pluck: true },  // harp
    { pan: 0.5, gain: 0.7, cutoff: 4600, piano: true },   // keyboards / piano
  ];

  // Adaptive lowpass filter -- levels with their own proximity audio cues
  // (a guiding hum, the Minotaur noticing you, etc.) can call
  // setFilterOpenness(0..1) every frame with that same closeness value to
  // duck the score into the background (muffled, low cutoff) everywhere
  // else and let it open up (bright, high cutoff) right at the moment
  // that matters -- the same "make room for the cue" idea a mix engineer
  // ducking music under dialogue would use. Always inserted into the
  // signal path (see ensureContext) but defaults to FILTER_OPEN_CUTOFF, a
  // cutoff high enough to be inaudibly different from no filter at all --
  // a level that never calls setFilterOpenness sounds exactly as it did
  // before this existed.
  const FILTER_MUFFLED_CUTOFF = 800;
  const FILTER_OPEN_CUTOFF = 16000;
  let filterNode = null;

  let ctx = null;
  let masterGain = null;
  let started = false;
  let stopped = true;
  let playStartCtxTime = 0; // ctx.currentTime when the current track began playing
  let noteIdx = 0;
  let loopOffset = 0;       // multiples of duration added to notes[i][0] once looped
  let schedulerTimer = null;
  let currentTrack = null;  // MUSIC_DATA or MUSIC_DATA_2, picked fresh every start()
  let noiseBuffer = null;   // short white-noise burst, built once in ensureContext(), reused by every piano note's hammer transient

  function pickTrackIndex() {
    return Math.floor(Math.random() * TRACKS.length);
  }

  function noteFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  // Piano: a struck string needs more than the harp's single decaying
  // pluck to actually read as a piano rather than a second harp. Three
  // things a plain oscillator-pair can't give it on their own:
  //   - a fundamental with a fast attack THEN a two-stage decay (a quick
  //     initial dip before settling into a longer tail), rather than one
  //     smooth exponential fade;
  //   - an octave-up partial that decays much faster than the
  //     fundamental, so the attack is brighter than the tail -- real
  //     struck strings lose their upper harmonics first;
  //   - a brief filtered noise burst right at the attack (the
  //     "hammer-strike" transient), which is what actually makes an
  //     onset read as percussive/struck instead of bowed or plucked.
  // Kept as its own function rather than another branch in scheduleNote
  // because of that extra sub-voice (the octave partial) and the noise
  // burst, both routed independently rather than through the shared
  // filter/voiceGain path scheduleNote's other two shapes use.
  function schedulePianoNote(n, t) {
    const durSec = n[1], midi = n[2], vel = n[3], partIdx = n[4];
    const part = PART_TONE[partIdx] || PART_TONE[0];
    const freq = noteFreq(midi);
    const peak = Math.max(0.0006, Math.min(1, vel / 127) * part.gain);
    const decay = Math.max(0.6, Math.min(2.6, durSec * 2.2));
    const stopAt = t + decay + 0.05;

    const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : masterGain;
    if (panner !== masterGain) {
      panner.pan.value = part.pan;
      panner.connect(masterGain);
    }

    // Fundamental.
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 0.4;
    filter.frequency.setValueAtTime(part.cutoff, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(400, part.cutoff * 0.25), t + decay);

    const voiceGain = ctx.createGain();
    const earlyDecayEnd = t + Math.min(0.25, decay * 0.3);
    voiceGain.gain.setValueAtTime(0.0001, t);
    voiceGain.gain.exponentialRampToValueAtTime(peak, t + 0.004);
    voiceGain.gain.exponentialRampToValueAtTime(peak * 0.35, earlyDecayEnd);
    voiceGain.gain.exponentialRampToValueAtTime(0.0001, t + decay);

    const osc1 = ctx.createOscillator();
    osc1.type = "triangle";
    osc1.frequency.value = freq;
    osc1.detune.value = -3;
    const osc2 = ctx.createOscillator();
    osc2.type = "triangle";
    osc2.frequency.value = freq;
    osc2.detune.value = 3;
    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(voiceGain);
    voiceGain.connect(panner);

    // Octave-up partial -- fades out well before the fundamental does.
    const partialDecay = Math.min(0.5, decay * 0.4);
    const partialGain = ctx.createGain();
    partialGain.gain.setValueAtTime(0.0001, t);
    partialGain.gain.exponentialRampToValueAtTime(peak * 0.45, t + 0.004);
    partialGain.gain.exponentialRampToValueAtTime(0.0001, t + partialDecay);
    const osc3 = ctx.createOscillator();
    osc3.type = "sine";
    osc3.frequency.value = freq * 2;
    osc3.connect(partialGain);
    partialGain.connect(panner);

    // Hammer-strike transient.
    const hammer = ctx.createBufferSource();
    hammer.buffer = noiseBuffer;
    const hammerFilter = ctx.createBiquadFilter();
    hammerFilter.type = "bandpass";
    hammerFilter.frequency.value = Math.min(6000, freq * 4);
    hammerFilter.Q.value = 0.7;
    const hammerGain = ctx.createGain();
    hammerGain.gain.setValueAtTime(peak * 0.35, t);
    hammerGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.035);
    hammer.connect(hammerFilter);
    hammerFilter.connect(hammerGain);
    hammerGain.connect(panner);
    hammer.start(t);
    hammer.stop(t + 0.04);

    osc1.start(t); osc2.start(t); osc3.start(t);
    osc1.stop(stopAt); osc2.stop(stopAt); osc3.stop(t + partialDecay + 0.05);
  }

  function scheduleNote(n, t) {
    const durSec = n[1], midi = n[2], vel = n[3], partIdx = n[4];
    const part = PART_TONE[partIdx] || PART_TONE[0];
    if (part.piano) { schedulePianoNote(n, t); return; }
    const freq = noteFreq(midi);
    const peak = Math.max(0.0006, Math.min(1, vel / 127) * part.gain);

    const voiceGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 0.3;

    const osc1 = ctx.createOscillator();
    osc1.frequency.value = freq;
    const osc2 = ctx.createOscillator();
    osc2.frequency.value = freq;
    osc1.connect(filter);
    osc2.connect(filter);

    let stopAt;
    if (part.pluck) {
      // Struck/plucked (harp, keyboards): fast attack, exponential decay
      // straight to silence -- no sustain plateau, no vibrato, since a
      // plucked note starts dying the instant it's played rather than
      // being held and bowed. The filter cutoff decays alongside the
      // gain too, so the bright attack softens into a rounder tail, the
      // way a real harp/piano note's upper harmonics fade faster than
      // its fundamental.
      osc1.type = "triangle";
      osc2.type = "triangle";
      osc1.detune.value = -4;
      osc2.detune.value = 4;
      const decay = Math.max(0.35, Math.min(2.2, durSec * 1.8));
      stopAt = t + decay + 0.05;
      voiceGain.gain.setValueAtTime(0.0001, t);
      voiceGain.gain.exponentialRampToValueAtTime(peak, t + 0.006);
      voiceGain.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      filter.frequency.setValueAtTime(part.cutoff, t);
      filter.frequency.exponentialRampToValueAtTime(Math.max(300, part.cutoff * 0.15), t + decay);
    } else {
      // Bowed strings: attack into a held sustain, then release -- same
      // shape this module always used.
      osc1.type = "sawtooth";
      osc2.type = "sawtooth";
      osc1.detune.value = -6;
      osc2.detune.value = 6;
      const attack = Math.min(0.12, Math.max(0.01, durSec * 0.3));
      const release = Math.min(0.3, Math.max(0.05, durSec * 0.4));
      const sustainEnd = t + Math.max(durSec, attack + release + 0.05) - release;
      stopAt = sustainEnd + release + 0.05;
      voiceGain.gain.setValueAtTime(0.0001, t);
      voiceGain.gain.exponentialRampToValueAtTime(peak, t + attack);
      voiceGain.gain.setValueAtTime(peak, sustainEnd);
      voiceGain.gain.exponentialRampToValueAtTime(0.0001, sustainEnd + release);
      filter.frequency.value = part.cutoff;

      // A light vibrato on notes held long enough for it to read as bowed
      // rather than a flat synth tone.
      if (durSec > 0.45) {
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 5.4;
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = freq * 0.006;
        lfo.connect(lfoGain);
        lfoGain.connect(osc1.frequency);
        lfoGain.connect(osc2.frequency);
        lfo.start(t);
        lfo.stop(stopAt);
      }
    }

    let out = filter;
    if (ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = part.pan;
      filter.connect(voiceGain);
      voiceGain.connect(panner);
      panner.connect(masterGain);
      out = null;
    }
    if (out) { filter.connect(voiceGain); voiceGain.connect(masterGain); }

    osc1.start(t);
    osc2.start(t);
    osc1.stop(stopAt);
    osc2.stop(stopAt);
  }

  function schedulerTick() {
    if (stopped) return;
    const notes = currentTrack.notes;
    const nowElapsed = ctx.currentTime - playStartCtxTime;
    let guard = 0;
    while (guard++ < 500) {
      const n = notes[noteIdx];
      const absStart = n[0] + loopOffset;
      if (absStart > nowElapsed + LOOKAHEAD) break;
      const t = playStartCtxTime + absStart;
      if (t >= ctx.currentTime - 0.02) scheduleNote(n, Math.max(t, ctx.currentTime));
      noteIdx++;
      if (noteIdx >= notes.length) {
        noteIdx = 0;
        loopOffset += currentTrack.duration;
      }
    }
  }

  function ensureContext() {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = ctx.createGain();
    masterGain.gain.value = 0.0001;
    // A gentle limiter on the summed output -- with harp/keyboards added
    // (theme 4 can have up to ~7 simultaneous voices vs. the original 5),
    // additive synthesis can push transient peaks into clipping, which
    // reads as distortion. This catches that without needing to retune
    // every individual part's gain by hand.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.knee.value = 12;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.25;

    filterNode = ctx.createBiquadFilter();
    filterNode.type = "lowpass";
    filterNode.Q.value = 0.5;
    filterNode.frequency.value = FILTER_OPEN_CUTOFF;

    masterGain.connect(filterNode);
    filterNode.connect(limiter);
    limiter.connect(ctx.destination);

    // A short white-noise burst, reused for every piano note's
    // hammer-strike transient (see schedulePianoNote) -- built once here
    // rather than regenerated per note (keyboards alone is ~190 notes).
    const noiseLen = Math.ceil(ctx.sampleRate * 0.03);
    noiseBuffer = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const noiseData = noiseBuffer.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) noiseData[i] = Math.random() * 2 - 1;
  }

  // A level calls this once, from the same user-gesture unlock that calls
  // SFX.start() -- picks a track fresh and starts it from the top.
  function start() {
    if (started) return;
    if (TRACKS.length === 0) return; // neither music-data.js nor music-data-2.js loaded -- nothing to play
    started = true;
    ensureContext();
    if (ctx.state === "suspended") ctx.resume();

    currentTrack = TRACKS[pickTrackIndex()];

    playStartCtxTime = ctx.currentTime;
    noteIdx = 0;
    loopOffset = 0;
    stopped = false;

    masterGain.gain.cancelScheduledValues(ctx.currentTime);
    masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    masterGain.gain.exponentialRampToValueAtTime(MASTER_VOLUME, ctx.currentTime + FADE_IN_DUR);

    schedulerTick();
    schedulerTimer = setInterval(schedulerTick, TICK_MS);
  }

  // Called the instant a level is won -- fades the score to silence over
  // FADE_OUT_DUR rather than cutting it off. The next level's own start()
  // will pick a fresh track and begin it from the top.
  function fadeOutAndStop() {
    if (stopped || !ctx) return;
    stopped = true;
    if (schedulerTimer) { clearInterval(schedulerTimer); schedulerTimer = null; }
    const now = ctx.currentTime;
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setValueAtTime(masterGain.gain.value, now);
    masterGain.gain.exponentialRampToValueAtTime(0.0001, now + FADE_OUT_DUR);
  }

  // `closeness` 0 (far from anything relevant -- muffled) -> 1 (right on
  // top of it -- fully open/bright). Glided rather than snapped (0.3s
  // time constant) so it reads as the music opening up, not a jump cut.
  function setFilterOpenness(closeness) {
    if (!filterNode) return;
    const v = Math.max(0, Math.min(1, closeness));
    const freq = FILTER_MUFFLED_CUTOFF + (FILTER_OPEN_CUTOFF - FILTER_MUFFLED_CUTOFF) * v;
    filterNode.frequency.setTargetAtTime(freq, ctx.currentTime, 0.3);
  }

  return { start, fadeOutAndStop, setFilterOpenness };
})();
