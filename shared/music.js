"use strict";
// Background score — real produced tracks (shared/Music/, project root), not
// the live MIDI resynthesis this file used to do. See the big commented-out
// block at the bottom for that old engine, kept intact (not deleted) so it
// can be swapped back in later -- see "TO REVERT" at the top of that block.
//
// Five tracks: four "ambient" ones that make up the level-to-level
// background rotation, plus one "intense" one reserved for a level to
// switch to on demand (never part of the ambient rotation itself):
//   - main theme      -- the primary theme, ambient rotation
//   - solo violin      -- a quieter reprise of the main theme, ambient rotation
//   - 3rd theme        -- its own separate theme, ambient rotation
//   - 2nd theme        -- its own separate theme, ambient rotation (this is
//                          the file literally named "theme 4," reused from
//                          the old two-MIDI-track era -- kept its filename,
//                          just no longer numbered 2nd/3rd/4th in-game)
//   - fast             -- a faster variant of the main theme; ONLY meant to
//                          be triggered by a level itself (Music.setIntense),
//                          e.g. for a chase or danger beat -- never picked by
//                          the ambient rotation on its own.
// All five were composed to flow into one another, so the ambient rotation
// just advances through them in order (looping back to the first) with a
// short crossfade at each boundary, rather than picking one and looping it
// for the whole level the way the old MIDI engine did.
//
// Adding a 6th ambient track later is one line: add {file: "..."} to
// AMBIENT_TRACKS below. Adding a second on-demand track is the same shape,
// just needs its own setXxx(active) function alongside setIntense (or that
// function generalized to take a track id, if there end up being several).
const Music = (() => {
  // Every level lives at single-fork-prototype/<level>/ -- Music/ is a
  // sibling of every level folder, same convention shared/tiger-trap.js's
  // SOUND_DIR and engine-core.js's victory-clip path already use.
  const MUSIC_DIR = (() => {
    if (typeof location === "undefined") return "Music/";
    const inSubfolder = /\/level\d+\//.test(location.pathname);
    return (inSubfolder ? "../" : "") + "Music/";
  })();

  const AMBIENT_TRACKS = [
    { file: "maze puzzle theme 2-1 - main theme.mp3" },
    { file: "maze puzzle theme 2-3 - solo violin.mp3" },
    { file: "maze puzzle theme 3 - 3rd theme.mp3" },
    { file: "maze puzzle theme 4 - second theme.mp3" },
  ];
  const INTENSE_TRACK = { file: "maze puzzle theme 2-2 - fast.mp3" };

  const MASTER_VOLUME = 0.32; // real mixed/mastered tracks read far louder per unit gain than the old bare oscillators did -- tune here if it still sits wrong against a level's own SFX
  const FADE_IN_DUR = 1.4;
  const FADE_OUT_DUR = 2.2;
  const CROSSFADE_DUR = 2.5;  // the ambient-rotation handoff only
  // The ambient<->intense switch used to share CROSSFADE_DUR (2.5s), but
  // every level's own death-catch sequence (EATEN_DURATION, same everywhere)
  // is only 1.6s -- a caught-by-tiger death called setIntense(true) then
  // setIntense(false) again (once the level respawned the player) before
  // the 2.5s fade-in to the intense track had even finished, so the score
  // never audibly got there before crossfading right back to ambient. Kept
  // snappy enough to land clearly inside that 1.6s window with room to
  // spare, while still reading as a deliberate swap rather than a jump cut.
  const INTENSE_CROSSFADE_DUR = 0.4;
  const POLL_MS = 500;        // how often we check the active deck's remaining time -- <audio> has no lookahead callback, so this is a coarse poll, not a scheduler

  // Win -> next-level continuity: if the ambient track playing at the
  // moment of victory was still less than halfway through, the NEXT level
  // shouldn't re-roll a fresh random track -- it should pick up that same
  // track from where it left off, crossfading back in, so a level win
  // reads as a brief interruption rather than the score restarting.
  // sessionStorage (not localStorage -- this should never outlive the
  // current play session/tab) carries the {trackIndex, position} across
  // the full page navigation a "next level" actually is; one-shot, always
  // cleared the instant it's read, so a later normal restart/reload never
  // picks up stale data from an unrelated earlier win.
  const RESUME_KEY = "sf_music_resume_v1";
  const RESUME_ELIGIBLE_RATIO = 0.5;
  const RESUME_CROSSFADE_DUR = 1.4; // matches FADE_IN_DUR's own "arriving at a level" weight, just picking back up mid-track instead of from the top

  // Ducking -- unchanged from before: levels with their own proximity audio
  // cues (a guiding hum, three tone voices, etc.) call duckForCue(0..1)
  // every frame to pull the score back, both quieter (down to
  // DUCK_GAIN_FLOOR) and muffled (low lowpass cutoff), the closer the
  // player is to whatever cue matters right now. Sits downstream of both
  // decks (see ensureContext), so it works identically regardless of which
  // deck or track is actually playing underneath it.
  const FILTER_MUFFLED_CUTOFF = 800;
  const FILTER_OPEN_CUTOFF = 16000;
  const DUCK_GAIN_FLOOR = 0.35;
  let filterNode = null;
  let duckGain = null;

  let ctx = null;
  let masterGain = null;
  let started = false;
  let stopped = true;

  // Two decks (A/B), each a persistent <audio> element wrapped once via
  // createMediaElementSource (that call only works once per element, so
  // the elements themselves are reused for the whole page life -- ONLY
  // their .src changes) plus its own GainNode for crossfade weighting.
  // Both feed into masterGain, which handles the overall start()/
  // fadeOutAndStop() envelope on top of whatever the two decks are doing.
  const decks = {}; // { A: {audio, source, gain}, B: {...} }
  let activeDeckId = null;
  let rotationIdx = 0;
  let mode = "ambient"; // "ambient" | "intense"
  let pollTimer = null;
  let crossfadeInProgress = false;

  function ensureContext() {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = ctx.createGain();
    masterGain.gain.value = 0.0001;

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

    duckGain = ctx.createGain();
    duckGain.gain.value = 1;

    masterGain.connect(duckGain);
    duckGain.connect(filterNode);
    filterNode.connect(limiter);
    limiter.connect(ctx.destination);

    ["A", "B"].forEach((id) => {
      const audio = new Audio();
      audio.preload = "auto";
      const source = ctx.createMediaElementSource(audio);
      const gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(gain);
      gain.connect(masterGain);
      decks[id] = { audio, source, gain };
    });
  }

  function otherDeck(id) { return id === "A" ? "B" : "A"; }

  // Loads a fresh track into a deck -- resets to the top by default (every
  // ambient-rotation advance, every fresh setIntense(true)), or seeks to
  // `opts.startAt` instead for the one case that isn't "the top": resuming
  // a track a previous page's fadeOutAndStop() paused partway through (see
  // RESUME_KEY). Setting currentTime immediately after a fresh `src`
  // assignment doesn't reliably stick in every browser before metadata has
  // loaded, so it's applied both immediately (works in most) and again on
  // 'loadedmetadata' (the fallback, essentially free since it's a no-op if
  // the first assignment already took).
  function loadTrack(deckId, track, opts) {
    opts = opts || {};
    const deck = decks[deckId];
    deck.audio.src = MUSIC_DIR + encodeURIComponent(track.file);
    deck.audio.loop = !!opts.loop;
    const startAt = opts.startAt || 0;
    deck.audio.currentTime = startAt;
    if (startAt > 0) {
      deck.audio.addEventListener("loadedmetadata", () => { deck.audio.currentTime = startAt; }, { once: true });
    }
    deck.audio.play().catch(() => {});
  }

  // Reads back whatever fadeOutAndStop() last saved (see there), consuming
  // it immediately (removed from storage whether or not it turns out to be
  // usable) so it can only ever apply to the very next start().
  function consumeResumeInfo() {
    try {
      const raw = sessionStorage.getItem(RESUME_KEY);
      sessionStorage.removeItem(RESUME_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!Number.isInteger(parsed.trackIndex) || parsed.trackIndex < 0 || parsed.trackIndex >= AMBIENT_TRACKS.length) return null;
      if (typeof parsed.position !== "number" || !(parsed.position >= 0)) return null;
      return parsed;
    } catch (e) {
      return null; // sessionStorage unavailable/corrupted -- start() just falls back to a normal random start
    }
  }

  // Crossfades to whichever deck is passed in (already playing or just
  // loaded) over `dur` seconds, then pauses every other deck once silent --
  // pausing (never resetting currentTime here) is what lets a paused
  // ambient track resume from exactly where it left off after an intense
  // interlude, since only loadTrack() ever rewinds a deck.
  function crossfadeTo(deckId, dur) {
    const now = ctx.currentTime;
    Object.keys(decks).forEach((id) => {
      const g = decks[id].gain.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(id === deckId ? 1 : 0, now + dur);
    });
    activeDeckId = deckId;
    Object.keys(decks).forEach((id) => {
      if (id === deckId) return;
      const audioEl = decks[id].audio;
      setTimeout(() => { if (activeDeckId !== id) audioEl.pause(); }, dur * 1000 + 50);
    });
  }

  function advanceAmbient() {
    rotationIdx = (rotationIdx + 1) % AMBIENT_TRACKS.length;
    const nextDeckId = otherDeck(activeDeckId);
    loadTrack(nextDeckId, AMBIENT_TRACKS[rotationIdx]);
    crossfadeTo(nextDeckId, CROSSFADE_DUR);
  }

  function pollTick() {
    if (mode !== "ambient" || !activeDeckId || crossfadeInProgress) return;
    const audio = decks[activeDeckId].audio;
    if (!audio.duration || isNaN(audio.duration)) return;
    const remaining = audio.duration - audio.currentTime;
    if (remaining <= CROSSFADE_DUR) {
      crossfadeInProgress = true;
      advanceAmbient();
      setTimeout(() => { crossfadeInProgress = false; }, CROSSFADE_DUR * 1000 + 100);
    }
  }

  // A level calls this once, from the same user-gesture unlock that calls
  // SFX.start(). Normally picks a random point in the ambient rotation (so
  // a fresh page load doesn't always open on the same track) and starts
  // playing through it from there. But if the PREVIOUS level's own
  // fadeOutAndStop() left a resume record (won while under
  // RESUME_ELIGIBLE_RATIO through its track), that same track picks back
  // up from that position instead, crossfading in over RESUME_CROSSFADE_DUR
  // rather than starting at full volume -- see RESUME_KEY above.
  function start() {
    if (started) return;
    if (AMBIENT_TRACKS.length === 0) return;
    started = true;
    ensureContext();
    if (ctx.state === "suspended") ctx.resume();

    const resume = consumeResumeInfo();
    mode = "ambient";
    activeDeckId = "A";
    if (resume) {
      rotationIdx = resume.trackIndex;
      decks.A.gain.gain.value = 0;
      decks.B.gain.gain.value = 0;
      loadTrack("A", AMBIENT_TRACKS[rotationIdx], { startAt: resume.position });
      crossfadeTo("A", RESUME_CROSSFADE_DUR);
    } else {
      rotationIdx = Math.floor(Math.random() * AMBIENT_TRACKS.length);
      decks.A.gain.gain.value = 1;
      decks.B.gain.gain.value = 0;
      loadTrack("A", AMBIENT_TRACKS[rotationIdx]);
    }

    stopped = false;
    masterGain.gain.cancelScheduledValues(ctx.currentTime);
    masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    masterGain.gain.exponentialRampToValueAtTime(MASTER_VOLUME, ctx.currentTime + FADE_IN_DUR);

    pollTimer = setInterval(pollTick, POLL_MS);
  }

  // Called the instant a level is won -- fades the score to silence over
  // FADE_OUT_DUR rather than cutting it off, then pauses both decks
  // (preserving position, same as the intense-track handoff already
  // relies on). Before fading, if the ambient track was still under
  // RESUME_ELIGIBLE_RATIO through, records where it was so the next
  // level's own start() can pick it back up instead of re-rolling; a track
  // already past the midpoint just lets the next level start fresh, same
  // as before this existed.
  function fadeOutAndStop() {
    if (stopped || !ctx) return;
    stopped = true;
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }

    try {
      const audio = mode === "ambient" && activeDeckId ? decks[activeDeckId].audio : null;
      const ratio = audio && audio.duration ? audio.currentTime / audio.duration : NaN;
      if (audio && !isNaN(ratio) && ratio < RESUME_ELIGIBLE_RATIO) {
        sessionStorage.setItem(RESUME_KEY, JSON.stringify({ trackIndex: rotationIdx, position: audio.currentTime }));
      } else {
        sessionStorage.removeItem(RESUME_KEY);
      }
    } catch (e) { /* sessionStorage unavailable -- next level just starts fresh, same as before this existed */ }

    const now = ctx.currentTime;
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setValueAtTime(masterGain.gain.value, now);
    masterGain.gain.exponentialRampToValueAtTime(0.0001, now + FADE_OUT_DUR);
    setTimeout(() => { Object.values(decks).forEach((d) => d.audio.pause()); }, FADE_OUT_DUR * 1000 + 100);
  }

  // `closeness` 0 (no guiding cue nearby -- full, normal presence) -> 1
  // (right on top of an active cue -- ducked, so the cue reads clearly
  // over the score instead of fighting it). Glided rather than snapped
  // (0.3s time constant) so it reads as an intentional duck, not a jump cut.
  function duckForCue(closeness) {
    if (!filterNode || !duckGain) return;
    const v = Math.max(0, Math.min(1, closeness));
    const freq = FILTER_OPEN_CUTOFF - (FILTER_OPEN_CUTOFF - FILTER_MUFFLED_CUTOFF) * v;
    filterNode.frequency.setTargetAtTime(freq, ctx.currentTime, 0.3);
    const gainMult = 1 - v * (1 - DUCK_GAIN_FLOOR);
    duckGain.gain.setTargetAtTime(gainMult, ctx.currentTime, 0.3);
  }

  // Swaps to/from the "fast" secondary track -- a level's own call, for
  // whatever in-level moment (a chase, a countdown) it decides warrants a
  // more intense cue. active=true crossfades onto a freshly-restarted
  // INTENSE_TRACK (looping, since how long the moment lasts isn't known in
  // advance); active=false crossfades back to the ambient track that was
  // paused mid-track when intense started, resuming it exactly where it
  // left off rather than restarting the rotation. Calling either state
  // redundantly (already active/already inactive) is a harmless no-op.
  function setIntense(active) {
    if (!started || stopped) return;
    if (active) {
      if (mode === "intense") return;
      mode = "intense";
      const targetDeck = otherDeck(activeDeckId);
      loadTrack(targetDeck, INTENSE_TRACK, { loop: true });
      crossfadeTo(targetDeck, INTENSE_CROSSFADE_DUR);
    } else {
      if (mode !== "intense") return;
      mode = "ambient";
      const ambientDeckId = otherDeck(activeDeckId); // still holds its paused position -- never reloaded
      decks[ambientDeckId].audio.play().catch(() => {});
      crossfadeTo(ambientDeckId, INTENSE_CROSSFADE_DUR);
    }
  }

  return { start, fadeOutAndStop, duckForCue, setIntense };
})();

/* ============================================================================
   LEGACY: live MIDI-resynthesis engine (superseded by the real-mp3 engine
   above, kept verbatim rather than deleted).

   TO REVERT to this engine: delete (or comment out) the active `const Music
   = (() => {...})();` block above, then uncomment everything from here down
   to the closing `*\/` at the bottom of this file. No other file needs to
   change -- every level's index.html already still loads music-data.js and
   music-data-2.js (harmless, just unused globals under the current engine),
   and every level's own game.js calls the same Music.start()/
   fadeOutAndStop()/duckForCue() API either engine provides (this old one
   never had setIntense -- any level using that will need it stubbed out or
   removed if you revert).
   ============================================================================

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

  const FILTER_MUFFLED_CUTOFF = 800;
  const FILTER_OPEN_CUTOFF = 16000;
  const DUCK_GAIN_FLOOR = 0.35;
  let filterNode = null;
  let duckGain = null;

  let ctx = null;
  let masterGain = null;
  let started = false;
  let stopped = true;
  let playStartCtxTime = 0;
  let noteIdx = 0;
  let loopOffset = 0;
  let schedulerTimer = null;
  let currentTrack = null;
  let noiseBuffer = null;

  function pickTrackIndex() {
    return Math.floor(Math.random() * TRACKS.length);
  }

  function noteFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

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

    duckGain = ctx.createGain();
    duckGain.gain.value = 1;

    masterGain.connect(duckGain);
    duckGain.connect(filterNode);
    filterNode.connect(limiter);
    limiter.connect(ctx.destination);

    const noiseLen = Math.ceil(ctx.sampleRate * 0.03);
    noiseBuffer = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const noiseData = noiseBuffer.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) noiseData[i] = Math.random() * 2 - 1;
  }

  function start() {
    if (started) return;
    if (TRACKS.length === 0) return;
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

  function fadeOutAndStop() {
    if (stopped || !ctx) return;
    stopped = true;
    if (schedulerTimer) { clearInterval(schedulerTimer); schedulerTimer = null; }
    const now = ctx.currentTime;
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setValueAtTime(masterGain.gain.value, now);
    masterGain.gain.exponentialRampToValueAtTime(0.0001, now + FADE_OUT_DUR);
  }

  function duckForCue(closeness) {
    if (!filterNode || !duckGain) return;
    const v = Math.max(0, Math.min(1, closeness));
    const freq = FILTER_OPEN_CUTOFF - (FILTER_OPEN_CUTOFF - FILTER_MUFFLED_CUTOFF) * v;
    filterNode.frequency.setTargetAtTime(freq, ctx.currentTime, 0.3);
    const gainMult = 1 - v * (1 - DUCK_GAIN_FLOOR);
    duckGain.gain.setTargetAtTime(gainMult, ctx.currentTime, 0.3);
  }

  return { start, fadeOutAndStop, duckForCue };
})();

*/
