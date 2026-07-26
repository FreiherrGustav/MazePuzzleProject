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
// Track selection: decided once per browsing session (same "decided once,
// stays fixed for the session" convention this project already uses
// elsewhere, e.g. level15's color-sequence solution), not per level --
// picking a fresh random track on every level would mean the score
// restarting and possibly changing theme entirely at every win/next,
// which would read as broken continuity rather than music. The choice is
// stored in sessionStorage alongside the playback position, so every
// level in the same tab keeps playing the SAME theme, picking back up
// from the same position, exactly like the single-theme version did.
//
// Continuity across levels: each level is a full page load, not an SPA, so
// there's no in-memory way to "keep playing" across a navigation. Instead,
// the current song position is written to sessionStorage the moment a level
// is won (before the player even clicks Restart/Next), and every level
// reads it back on its own unlock gesture — sessionStorage survives page
// loads in the same tab but clears with the tab, so a fresh browsing
// session naturally starts the score over from the top (and re-rolls
// which theme plays).
const Music = (() => {
  const STORAGE_KEY = "mazeMusicPositionSec";
  const TRACK_KEY = "mazeMusicTrackIndex";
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
  let playStartCtxTime = 0; // ctx.currentTime when the current offset began playing
  let playStartOffset = 0;  // song-seconds (mod duration) at that moment
  let noteIdx = 0;
  let loopOffset = 0;       // multiples of duration added to notes[i][0] once looped
  let schedulerTimer = null;
  let currentTrack = null;  // MUSIC_DATA or MUSIC_DATA_2, picked once in start()

  // Which track this session uses -- persisted so every level in the same
  // tab agrees, picked fresh (and re-persisted) only when nothing's stored
  // yet for this session.
  function pickTrackIndex() {
    if (TRACKS.length <= 1) return 0;
    try {
      const raw = sessionStorage.getItem(TRACK_KEY);
      if (raw !== null) {
        const idx = parseInt(raw, 10);
        if (idx >= 0 && idx < TRACKS.length) return idx;
      }
    } catch (e) { /* sessionStorage unavailable -- fall through to a fresh pick */ }
    const idx = Math.floor(Math.random() * TRACKS.length);
    try { sessionStorage.setItem(TRACK_KEY, String(idx)); } catch (e) { /* ignore */ }
    return idx;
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

  function findStartIndex(offset) {
    const notes = currentTrack.notes;
    let lo = 0, hi = notes.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (notes[mid][0] < offset) lo = mid + 1; else hi = mid;
    }
    return lo % notes.length;
  }

  function schedulerTick() {
    if (stopped) return;
    const notes = currentTrack.notes;
    const nowElapsed = playStartOffset + (ctx.currentTime - playStartCtxTime);
    let guard = 0;
    while (guard++ < 500) {
      const n = notes[noteIdx];
      const absStart = n[0] + loopOffset;
      if (absStart > nowElapsed + LOOKAHEAD) break;
      const t = playStartCtxTime + (absStart - playStartOffset);
      if (t >= ctx.currentTime - 0.02) scheduleNote(n, Math.max(t, ctx.currentTime));
      noteIdx++;
      if (noteIdx >= notes.length) {
        noteIdx = 0;
        loopOffset += currentTrack.duration;
      }
    }
  }

  function currentSongPosition() {
    const elapsed = playStartOffset + (ctx.currentTime - playStartCtxTime);
    return elapsed % currentTrack.duration;
  }

  function ensureContext() {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = ctx.createGain();
    masterGain.gain.value = 0.0001;
    masterGain.connect(ctx.destination);
  }

  // A level calls this once, from the same user-gesture unlock that calls
  // SFX.start() -- picks up wherever the previous level's win left off
  // (sessionStorage), or the top of the piece on a fresh session.
  function start() {
    if (started) return;
    if (TRACKS.length === 0) return; // neither music-data.js nor music-data-2.js loaded -- nothing to play
    started = true;
    ensureContext();
    if (ctx.state === "suspended") ctx.resume();

    currentTrack = TRACKS[pickTrackIndex()];

    let offset = 0;
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (raw !== null) offset = Math.max(0, Math.min(currentTrack.duration, parseFloat(raw) || 0));
    } catch (e) { /* sessionStorage unavailable (e.g. private mode) -- just start from the top */ }

    playStartOffset = offset;
    playStartCtxTime = ctx.currentTime;
    noteIdx = findStartIndex(offset);
    loopOffset = 0;
    stopped = false;

    masterGain.gain.cancelScheduledValues(ctx.currentTime);
    masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    masterGain.gain.exponentialRampToValueAtTime(MASTER_VOLUME, ctx.currentTime + FADE_IN_DUR);

    schedulerTick();
    schedulerTimer = setInterval(schedulerTick, TICK_MS);
  }

  // Called the instant a level is won -- saves the current position (before
  // the player even clicks Restart/Next) and fades the score to silence
  // over FADE_OUT_DUR rather than cutting it off.
  function fadeOutAndStop() {
    if (stopped || !ctx) return;
    const pos = currentSongPosition();
    try { sessionStorage.setItem(STORAGE_KEY, String(pos)); } catch (e) { /* ignore */ }

    stopped = true;
    if (schedulerTimer) { clearInterval(schedulerTimer); schedulerTimer = null; }
    const now = ctx.currentTime;
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setValueAtTime(masterGain.gain.value, now);
    masterGain.gain.exponentialRampToValueAtTime(0.0001, now + FADE_OUT_DUR);
  }

  return { start, fadeOutAndStop };
})();
