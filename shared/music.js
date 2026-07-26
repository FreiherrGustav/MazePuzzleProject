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
  const PART_TONE = [
    { pan: -0.35, gain: 0.85, cutoff: 3400 }, // violin 1
    { pan: -0.15, gain: 0.8, cutoff: 3100 },  // violin 2
    { pan: 0.15, gain: 0.85, cutoff: 2500 },  // viola
    { pan: 0.35, gain: 0.95, cutoff: 1800 },  // cello
    { pan: 0.0, gain: 0.9, cutoff: 1100 },    // contrabass
  ];

  let ctx = null;
  let masterGain = null;
  let started = false;
  let stopped = true;
  let playStartCtxTime = 0; // ctx.currentTime when the current track began playing
  let noteIdx = 0;
  let loopOffset = 0;       // multiples of duration added to notes[i][0] once looped
  let schedulerTimer = null;
  let currentTrack = null;  // MUSIC_DATA or MUSIC_DATA_2, picked fresh every start()

  function pickTrackIndex() {
    return Math.floor(Math.random() * TRACKS.length);
  }

  function noteFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function scheduleNote(n, t) {
    const durSec = n[1], midi = n[2], vel = n[3], partIdx = n[4];
    const part = PART_TONE[partIdx] || PART_TONE[0];
    const freq = noteFreq(midi);
    const peak = Math.max(0.0006, Math.min(1, vel / 127) * part.gain);
    const attack = Math.min(0.12, Math.max(0.01, durSec * 0.3));
    const release = Math.min(0.3, Math.max(0.05, durSec * 0.4));
    const sustainEnd = t + Math.max(durSec, attack + release + 0.05) - release;
    const stopAt = sustainEnd + release + 0.05;

    const voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(0.0001, t);
    voiceGain.gain.exponentialRampToValueAtTime(peak, t + attack);
    voiceGain.gain.setValueAtTime(peak, sustainEnd);
    voiceGain.gain.exponentialRampToValueAtTime(0.0001, sustainEnd + release);

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = part.cutoff;
    filter.Q.value = 0.3;

    const osc1 = ctx.createOscillator();
    osc1.type = "sawtooth";
    osc1.frequency.value = freq;
    osc1.detune.value = -6;
    const osc2 = ctx.createOscillator();
    osc2.type = "sawtooth";
    osc2.frequency.value = freq;
    osc2.detune.value = 6;
    osc1.connect(filter);
    osc2.connect(filter);

    // A light vibrato on notes held long enough for it to read as bowed
    // rather than a flat synth tone.
    let lfo = null;
    if (durSec > 0.45) {
      lfo = ctx.createOscillator();
      lfo.frequency.value = 5.4;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = freq * 0.006;
      lfo.connect(lfoGain);
      lfoGain.connect(osc1.frequency);
      lfoGain.connect(osc2.frequency);
      lfo.start(t);
      lfo.stop(stopAt);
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
    masterGain.connect(ctx.destination);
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

  return { start, fadeOutAndStop };
})();
