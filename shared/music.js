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
  // Seamless-audio shell (play.html): when this page is running inside that
  // shell's iframe, the shell already owns ONE long-lived Music engine (its
  // own copy of this file) -- so instead of building a second engine here
  // (which would die with this page, restarting the score on every
  // navigation), just bind to the shell's and tell it a new page began.
  // Stats' death counter lives in THIS page's realm, so noteDeath() is
  // wrapped to keep feeding it. Standalone pages (no shell) fall through
  // to the normal engine below, completely unchanged.
  const shellMusic = (() => {
    try { return window.parent !== window && window.parent.__shell ? window.parent.__shell.Music : null; }
    catch (e) { return null; }
  })();
  if (shellMusic) {
    shellMusic.beginPage();
    return Object.assign({}, shellMusic, {
      noteDeath() { shellMusic.noteDeath(); if (typeof Stats !== "undefined") Stats.recordDeath(); },
    });
  }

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
  // Two interchangeable "fast" tracks -- whichever gets picked, picked
  // fresh at random every time setIntense(true) actually activates (not
  // once per page), so two intense moments in the same level don't
  // necessarily play the same one.
  const INTENSE_TRACKS = [
    { file: "maze puzzle theme 2-2 - fast.mp3" },
    { file: "maze puzzle theme fast 1.mp3" },
  ];
  // Same file engine-core.js's own fireWinBeat() plays on a win -- MUSIC_DIR
  // sits one level up from every level folder, same as engine-core.js's own
  // victoryClipPath construction, just computed independently here so this
  // file doesn't need to reach into Engine's internals for it.
  const victoryClipPath = MUSIC_DIR + encodeURIComponent("maze puzzle victory 1 .mp3");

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

  // Victory-clip handoff: "Next Trial"/"Play again" navigate immediately
  // now (see engine-core.js's wireWinButtons()) rather than blocking on the
  // victory clip finishing, so it stashes {elapsed: <seconds into the clip>}
  // here right before navigating. The ambient score on the page that loads
  // stays silent, and a freshly-created copy of the same victory clip picks
  // up right where the last page's cut off, continuing across the
  // navigation instead of vanishing. Only once THAT clip's own timeline
  // reaches VICTORY_CROSSFADE_MARK_SEC does the ambient score actually
  // crossfade in (immediately, if the elapsed time stashed was already
  // past the mark) -- so the win always gets to breathe for a few seconds
  // before the next level's score arrives, however long the click-through
  // and page load actually took.
  const VICTORY_RESUME_KEY = "sf_victory_resume_v1";
  const VICTORY_CROSSFADE_MARK_SEC = 5;
  const VICTORY_CROSSFADE_DUR = 1.4;
  const VICTORY_VOLUME = 0.6; // matches engine-core.js's own fireWinBeat() volume -- the handoff shouldn't have an audible jump in loudness

  // Intro -> Trial I continuity: the opening sequence's own theme (root
  // index.html/game.js, which manages it directly via a plain <audio>
  // element and deliberately doesn't load this file) shouldn't just vanish
  // the instant the player crosses into level1 -- its own triggerExit()
  // stashes {elapsed} here right before navigating (same shape as
  // wireWinButtons' own stashVictoryContinuation in engine-core.js), and
  // start() below picks it up: a fresh copy of the same intro clip
  // continues from that position, and only once IT reaches its own natural
  // end (not a fixed time mark, unlike the victory handoff above -- the
  // request was explicitly "wait for conclusion") does the ambient score
  // actually fade in.
  const INTRO_RESUME_KEY = "sf_intro_resume_v1";
  const introClipPath = MUSIC_DIR + encodeURIComponent("maze puzzle Intro faster.mp3");
  // Seamless intro -> main-theme join (measured with tools/audio-analysis):
  // the intro mp3's sound decays from ~40.0s and is silent by ~42.7s (file
  // ends 43.4s), and the main theme opens with ~0.85s of digital silence
  // before its first note, which then rises to full level within ~0.3s. So
  // the main theme is held ready, paused, seeked just before its first note,
  // and started at full volume (no fade-in) the moment the intro reaches
  // INTRO_HANDOFF_AT_SEC -- its opening lands on the intro's fading tail.
  const INTRO_HANDOFF_AT_SEC = 42.5;   // tail is ~-60dB by 41.4s, silent by ~42.7s -- the theme enters once it has effectively died away (was 40.0, which overlapped the audible tail)
  const MAIN_THEME_INDEX = 0;          // AMBIENT_TRACKS[0] = "main theme"
  const MAIN_THEME_HEAD_SKIP_SEC = 0.85;
  const INTRO_VOLUME = 0.55; // matches the intro's own in-game volume (root game.js's fadeAudioTo target)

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
  // Shell mode (only ever true inside play.html's own copy of this engine,
  // see enableShell()): this engine outlives every level page, so start()
  // can be called many times -- once per page, gated by pageFresh (set by
  // beginPage() from each new page's own binding, see the top of this IIFE).
  let shellMode = false;
  let pageFresh = false;
  let introPending = false; // main theme is held paused, waiting for the intro to reach its handoff point -- ensurePlaying() must not start it early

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

  // Reads back whatever wireWinButtons() stashed right before navigating
  // (see VICTORY_RESUME_KEY above), consuming it immediately so it can
  // only ever apply to the very next start().
  function consumeVictoryResume() {
    try {
      const raw = sessionStorage.getItem(VICTORY_RESUME_KEY);
      sessionStorage.removeItem(VICTORY_RESUME_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (typeof parsed.elapsed !== "number" || !(parsed.elapsed >= 0)) return null;
      return parsed;
    } catch (e) {
      return null; // sessionStorage unavailable/corrupted -- start() just falls back to a normal start, no continuation
    }
  }

  // Reads back whatever the intro's own triggerExit() stashed (see
  // INTRO_RESUME_KEY above), consuming it immediately so it can only ever
  // apply to the very next start().
  function consumeIntroResume() {
    try {
      const raw = sessionStorage.getItem(INTRO_RESUME_KEY);
      sessionStorage.removeItem(INTRO_RESUME_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (typeof parsed.elapsed !== "number" || !(parsed.elapsed >= 0)) return null;
      return parsed;
    } catch (e) {
      return null; // sessionStorage unavailable/corrupted -- start() just falls back to a normal start, no continuation
    }
  }

  // Keeps the opening sequence's theme audible across the page transition
  // into level1: a fresh Audio() of the same intro clip, seeked to pick up
  // where the last page's copy left off (the currentTime-before-metadata
  // dance mirrors loadTrack()'s own resume handling above). `onEnded` (the
  // ambient score's own fade-in) fires only once this clip reaches its own
  // natural end -- no time-based mark like beginVictoryHandoff() above,
  // since the intro theme should always get to play all the way through
  // before the ambient score arrives.
  // level1's autoplay attempt fires from a DOMContentLoaded listener (see
  // engine-core.js's own best-effort autoplay block), which browsers do
  // NOT treat as a user gesture -- unlike beginVictoryHandoff() above,
  // whose autoplay attempt rides a navigation that a real button click
  // just triggered. If a stricter browser blocks this clip's play() call
  // outright, waiting on its 'ended' event would wait forever and the
  // score would stay silent indefinitely (the exact "music cut off
  // entering the first trial" symptom this guards against) -- so a
  // rejected play() calls onEnded() immediately instead, skipping the
  // literal continuation but never leaving the score stuck silent.
  function beginIntroHandoff(introResume, onEnded) {
    const clip = new Audio(introClipPath);
    clip.volume = INTRO_VOLUME;
    clip.currentTime = introResume.elapsed;
    clip.addEventListener("loadedmetadata", () => { clip.currentTime = introResume.elapsed; }, { once: true });
    let settled = false;
    function settle(fn) { if (settled) return; settled = true; fn(); }
    clip.addEventListener("ended", () => settle(onEnded), { once: true });
    clip.play().catch(() => settle(onEnded));
  }

  // Keeps the just-won level's victory clip audible across the page
  // transition: a fresh Audio() of the same file, seeked to pick up where
  // the last page's copy left off (the currentTime-before-metadata dance
  // mirrors loadTrack()'s own resume handling above), playing at the same
  // volume engine-core.js's own fireWinBeat() used. `onMarkReached` (the
  // ambient score's own fade-in) fires the instant this clip's timeline
  // actually reaches VICTORY_CROSSFADE_MARK_SEC -- immediately, if the
  // elapsed time stashed by the previous page was already past the mark --
  // and only then does this clip start fading itself out, over
  // VICTORY_CROSSFADE_DUR, so the two never just abruptly swap.
  function beginVictoryHandoff(victoryResume, onMarkReached) {
    const clip = new Audio(victoryClipPath);
    clip.volume = VICTORY_VOLUME;
    clip.currentTime = victoryResume.elapsed;
    clip.addEventListener("loadedmetadata", () => { clip.currentTime = victoryResume.elapsed; }, { once: true });
    clip.play().catch(() => {});

    let fading = false;
    let fadeStart = 0;
    (function tick() {
      if (!fading && (clip.currentTime >= VICTORY_CROSSFADE_MARK_SEC || clip.ended)) {
        fading = true;
        fadeStart = performance.now();
        onMarkReached();
      }
      if (fading) {
        const t = Math.min(1, (performance.now() - fadeStart) / (VICTORY_CROSSFADE_DUR * 1000));
        clip.volume = VICTORY_VOLUME * (1 - t);
        if (t >= 1) { clip.pause(); return; }
      }
      requestAnimationFrame(tick);
    })();
  }

  // Holds the main theme ready on deck A (paused, seeked past its leading
  // silence, preloading) and starts it at FULL volume the instant the intro
  // clip `introEl` reaches INTRO_HANDOFF_AT_SEC -- no fade-in, no crossfade;
  // the intro's own natural decay is the only fade. `fallbackFadeIn` is the
  // old gentle fade-in, used only if the intro isn't actually playing
  // (autoplay blocked, paused, already over) so the score never stays silent.
  function beginIntroSeamless(introEl, fallbackFadeIn) {
    rotationIdx = MAIN_THEME_INDEX;
    const deck = decks.A;
    deck.audio.src = MUSIC_DIR + encodeURIComponent(AMBIENT_TRACKS[rotationIdx].file);
    deck.audio.loop = false;
    deck.audio.preload = "auto";
    deck.audio.currentTime = MAIN_THEME_HEAD_SKIP_SEC;
    deck.audio.addEventListener("loadedmetadata", () => { if (deck.audio.paused) deck.audio.currentTime = MAIN_THEME_HEAD_SKIP_SEC; }, { once: true });
    deck.audio.load();

    let done = false;
    introPending = true;
    function go() {
      if (done) return; done = true; introPending = false;
      const now = ctx.currentTime;
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setValueAtTime(MASTER_VOLUME, now);
      decks.A.gain.gain.cancelScheduledValues(now);
      decks.A.gain.gain.setValueAtTime(1, now);
      deck.audio.currentTime = Math.max(deck.audio.currentTime, MAIN_THEME_HEAD_SKIP_SEC);
      deck.audio.play().catch(() => {});
    }
    if (introEl.ended || introEl.paused) {
      done = true; introPending = false; // intro not audibly playing -- plain gentle start instead
      deck.audio.currentTime = 0;
      deck.audio.play().catch(() => {});
      fallbackFadeIn();
      return;
    }
    // A short setInterval, not requestAnimationFrame: rAF stops entirely in a
    // background tab, which would let the handoff slip far past its mark.
    const watch = setInterval(() => {
      const at = isFinite(introEl.duration) ? Math.min(INTRO_HANDOFF_AT_SEC, introEl.duration - 0.6) : INTRO_HANDOFF_AT_SEC;
      if (done) { clearInterval(watch); return; }
      if (introEl.ended || introEl.paused || introEl.currentTime >= at) { clearInterval(watch); go(); }
    }, 15);
  }

  // Standalone (no shell) equivalent of the shell's live intro element: a
  // fresh copy of the intro clip picked up at the stashed position.
  function makeIntroCopy(introResume) {
    const clip = new Audio(introClipPath);
    clip.volume = INTRO_VOLUME;
    clip.currentTime = introResume.elapsed;
    clip.addEventListener("loadedmetadata", () => { clip.currentTime = introResume.elapsed; }, { once: true });
    clip.play().catch(() => {});
    return clip;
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

  // ---- Shell mode ---------------------------------------------------------
  // The shell holds at most one in-flight "bridge" clip (the intro theme, or
  // a just-won level's victory clip) in window.__shell.clip as
  // {kind, audio}; the page that created it set it, and since the Audio
  // element itself belongs to the shell's document it keeps playing right
  // through the iframe's navigation -- no sessionStorage stash, no fresh copy
  // seeked to a saved position, no audible seam.
  function takeShellClip() {
    if (!shellMode || !window.__shell) return null;
    const clip = window.__shell.clip;
    window.__shell.clip = null;
    return clip && clip.audio && !clip.audio.ended ? clip : null;
  }

  // Same two timings as beginVictoryHandoff()/beginIntroHandoff() above, but
  // driven by the live element rather than a copy: a victory clip lets the
  // ambient score in once it reaches VICTORY_CROSSFADE_MARK_SEC (then fades
  // itself out); the intro clip plays out to its natural end first.
  function beginSharedClipHandoff(clip, onReady) {
    const a = clip.audio;
    if (a.ended || a.paused) { onReady(); return; }
    if (clip.kind === "intro") {
      let done = false;
      const go = () => { if (done) return; done = true; onReady(); };
      a.addEventListener("ended", go, { once: true });
      a.addEventListener("pause", go, { once: true });
      return;
    }
    const startVol = a.volume;
    let fading = false, fadeStart = 0;
    (function tick() {
      if (!fading && (a.currentTime >= VICTORY_CROSSFADE_MARK_SEC || a.ended || a.paused)) {
        fading = true; fadeStart = performance.now(); onReady();
      }
      if (fading) {
        const t = Math.min(1, (performance.now() - fadeStart) / (VICTORY_CROSSFADE_DUR * 1000));
        a.volume = startVol * (1 - t);
        if (t >= 1) { a.pause(); return; }
      }
      requestAnimationFrame(tick);
    })();
  }

  // A new level page called start() on an engine that's already running.
  // Still playing (an ordinary transition, a mid-level restart): do nothing
  // audible -- that continuity IS the feature (only an intense interlude is
  // put back to ambient, since a fresh attempt starts calm). Stopped by the
  // previous level's win: bring the score back the way the sessionStorage
  // resume used to -- same track from where it paused if it was still under
  // RESUME_ELIGIBLE_RATIO, otherwise a freshly-rolled track.
  function reenter() {
    if (ctx.state === "suspended") ctx.resume();
    const sharedClip = takeShellClip();
    if (!stopped) {
      if (mode === "intense") setIntense(false);
      if (!pollTimer) pollTimer = setInterval(pollTick, POLL_MS);
      return;
    }
    stopped = false;
    if (mode === "intense") activeDeckId = otherDeck(activeDeckId); // back to the score, not the fast track
    const cur = decks[activeDeckId] && decks[activeDeckId].audio;
    const ratio = cur && cur.duration ? cur.currentTime / cur.duration : NaN;
    const resumeSame = !!cur && !isNaN(ratio) && ratio < RESUME_ELIGIBLE_RATIO;
    mode = "ambient";
    crossfadeInProgress = false;
    function beginAmbientFadeIn() {
      const dur = resumeSame ? RESUME_CROSSFADE_DUR : FADE_IN_DUR;
      const now = ctx.currentTime;
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setValueAtTime(0.0001, now);
      masterGain.gain.exponentialRampToValueAtTime(MASTER_VOLUME, now + dur);
      if (resumeSame) {
        cur.play().catch(() => {});
        crossfadeTo(activeDeckId, dur);
      } else {
        rotationIdx = Math.floor(Math.random() * AMBIENT_TRACKS.length);
        const next = otherDeck(activeDeckId);
        loadTrack(next, AMBIENT_TRACKS[rotationIdx]);
        crossfadeTo(next, dur);
      }
    }
    if (sharedClip) beginSharedClipHandoff(sharedClip, beginAmbientFadeIn);
    else beginAmbientFadeIn();
    pollTimer = setInterval(pollTick, POLL_MS);
  }

  function beginPage() {
    pageFresh = true;
    deathCount = 0;
    pendingIntenseOnMove = false;
    holdFast = false;
    fastRestsUntil = 0;
  }

  function enableShell() { shellMode = true; }

  // Read-only snapshot for tests/reviewers (nothing in the game calls this).
  function state() {
    const d = activeDeckId && decks[activeDeckId];
    return {
      started, stopped, mode, shellMode, rotationIdx, activeDeckId,
      ctxState: ctx ? ctx.state : null,
      masterGain: masterGain ? +masterGain.gain.value.toFixed(3) : null,
      track: d ? decodeURIComponent(d.audio.src.split("/").pop()) : null,
      position: d ? +d.audio.currentTime.toFixed(2) : null,
      paused: d ? d.audio.paused : null,
    };
  }

  // A level calls this once, from the same user-gesture unlock that calls
  // SFX.start(). Normally picks a random point in the ambient rotation (so
  // a fresh page load doesn't always open on the same track) and starts
  // playing through it from there. But if the PREVIOUS level's own
  // fadeOutAndStop() left a resume record (won while under
  // RESUME_ELIGIBLE_RATIO through its track), that same track picks back
  // up from that position instead. Either way, the deck itself loads (and
  // starts playing internally) right away -- what's actually gated is
  // when it becomes AUDIBLE: immediately, normally, but held silent and
  // deferred to beginVictoryHandoff()'s own timing if the previous page's
  // "Next Trial"/"Play again" click stashed a victory clip still playing
  // (see VICTORY_RESUME_KEY above).
  function start() {
    if (AMBIENT_TRACKS.length === 0) return;
    if (started) {
      if (!(shellMode && pageFresh)) return;
      pageFresh = false;
      reenter();
      return;
    }
    pageFresh = false;
    started = true;
    ensureContext();
    if (ctx.state === "suspended") ctx.resume();

    const sharedClip = takeShellClip();
    const victoryResume = consumeVictoryResume();
    const introResume = consumeIntroResume(); // always consumed so a stale stash can't leak into some later, unrelated start() -- the two paths just never both apply to the same page load in practice
    const resume = consumeResumeInfo();
    mode = "ambient";
    activeDeckId = "A";
    decks.A.gain.gain.value = 0;
    decks.B.gain.gain.value = 0;

    // Intro just played (live shell element, or the stashed copy in standalone
    // mode): the seamless join owns the whole start -- see beginIntroSeamless().
    const introEl = (sharedClip && sharedClip.kind === "intro") ? sharedClip.audio
      : (!sharedClip && !victoryResume && introResume) ? makeIntroCopy(introResume) : null;
    if (introEl) {
      stopped = false;
      masterGain.gain.cancelScheduledValues(ctx.currentTime);
      masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      beginIntroSeamless(introEl, () => {
        const now = ctx.currentTime;
        masterGain.gain.cancelScheduledValues(now);
        masterGain.gain.setValueAtTime(0.0001, now);
        masterGain.gain.exponentialRampToValueAtTime(MASTER_VOLUME, now + FADE_IN_DUR);
        crossfadeTo("A", FADE_IN_DUR);
      });
      pollTimer = setInterval(pollTick, POLL_MS);
      return;
    }

    if (resume) {
      rotationIdx = resume.trackIndex;
      loadTrack("A", AMBIENT_TRACKS[rotationIdx], { startAt: resume.position });
    } else {
      rotationIdx = Math.floor(Math.random() * AMBIENT_TRACKS.length);
      loadTrack("A", AMBIENT_TRACKS[rotationIdx]);
    }

    stopped = false;
    const ambientFadeDur = resume ? RESUME_CROSSFADE_DUR : FADE_IN_DUR;
    function beginAmbientFadeIn() {
      const now = ctx.currentTime;
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setValueAtTime(0.0001, now);
      masterGain.gain.exponentialRampToValueAtTime(MASTER_VOLUME, now + ambientFadeDur);
      crossfadeTo("A", ambientFadeDur);
    }
    if (sharedClip) {
      beginSharedClipHandoff(sharedClip, beginAmbientFadeIn);
    } else if (victoryResume) {
      beginVictoryHandoff(victoryResume, beginAmbientFadeIn);
    } else if (introResume) {
      beginIntroHandoff(introResume, beginAmbientFadeIn);
    } else {
      beginAmbientFadeIn();
    }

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
      if (shellMode) {
        // nothing to persist -- this engine (and its paused deck) survives into the next page
      } else if (audio && !isNaN(ratio) && ratio < RESUME_ELIGIBLE_RATIO) {
        sessionStorage.setItem(RESUME_KEY, JSON.stringify({ trackIndex: rotationIdx, position: audio.currentTime }));
      } else {
        sessionStorage.removeItem(RESUME_KEY);
      }
    } catch (e) { /* sessionStorage unavailable -- next level just starts fresh, same as before this existed */ }

    const now = ctx.currentTime;
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setValueAtTime(masterGain.gain.value, now);
    masterGain.gain.exponentialRampToValueAtTime(0.0001, now + FADE_OUT_DUR);
    setTimeout(() => { if (!stopped) return; Object.values(decks).forEach((d) => d.audio.pause()); }, FADE_OUT_DUR * 1000 + 100);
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

  // Fires once, the instant the currently-playing intense track reaches
  // its own natural end (see setIntense(true)'s own 'ended' listener
  // below) -- NOT a blind timer. An earlier version of this used a fixed
  // INTENSE_MAX_DURATION_MS safety timeout instead, which cut the track
  // off mid-play (audibly "randomly" reverting to ambient) regardless of
  // the track's own length or whether the level's own trigger condition
  // was still active. Letting the track play through in full and reverting
  // exactly on its own 'ended' event is both simpler and correct: it can
  // never loop forever (the track isn't set to loop -- see loadTrack()
  // below), so noteDeath()/notePlayerMoved()'s own death-streak escalation
  // still can't get stuck playing intense indefinitely, but nothing ever
  // cuts it short before its conclusion either.
  function handleIntenseEnded() {
    if (mode !== "intense") return; // already reverted for some other reason (a death's own respawn, etc.) -- nothing to do
    setIntense(false, true);
  }

  // The rule for levels built on dying on purpose (they call this once, from
  // their game.js): the fast track, once it starts, plays through to its own
  // end -- a death neither cuts it off nor starts it over -- and then stays
  // away for FAST_REST_MS, so the level isn't nothing but fast music.
  const FAST_REST_MS = 180000;
  let holdFast = false;
  let fastRestsUntil = 0;

  function holdFastTrack() { holdFast = true; }

  // Swaps to/from the "fast" secondary track -- a level's own call, for
  // whatever in-level moment (a chase, a countdown) it decides warrants a
  // more intense cue, or noteDeath()/notePlayerMoved()'s own death-streak
  // escalation below. active=true crossfades onto a freshly-restarted,
  // randomly-picked member of INTENSE_TRACKS -- played once through, not
  // looped, so it always has a natural conclusion (see
  // handleIntenseEnded() above) rather than needing an arbitrary cutoff;
  // active=false (whether called by a level directly, e.g. a death's own
  // respawn, or by the track finishing on its own) crossfades back to the
  // ambient track that was paused mid-track when intense started, resuming
  // it exactly where it left off rather than restarting the rotation.
  // Calling either state redundantly (already active/already inactive) is
  // a harmless no-op.
  function setIntense(active, trackEnded) {
    if (!started || stopped) return;
    if (active) {
      if (mode === "intense") return;
      if (holdFast && performance.now() < fastRestsUntil) return;
      mode = "intense";
      const targetDeck = otherDeck(activeDeckId);
      const track = INTENSE_TRACKS[Math.floor(Math.random() * INTENSE_TRACKS.length)];
      loadTrack(targetDeck, track);
      decks[targetDeck].audio.addEventListener("ended", handleIntenseEnded, { once: true });
      crossfadeTo(targetDeck, INTENSE_CROSSFADE_DUR);
    } else {
      if (mode !== "intense") return;
      if (holdFast) {
        if (!trackEnded) return;
        fastRestsUntil = performance.now() + FAST_REST_MS;
      }
      mode = "ambient";
      const ambientDeckId = otherDeck(activeDeckId); // still holds its paused position -- never reloaded
      decks[ambientDeckId].audio.play().catch(() => {});
      crossfadeTo(ambientDeckId, INTENSE_CROSSFADE_DUR);
    }
  }

  // Death-streak escalation, layered on top of whatever level-specific
  // conditions already call setIntense() directly (a chase, a skull-trap
  // proximity, whatever) -- this is a second, independent trigger, not a
  // replacement. A simple in-memory counter, reset for free every time
  // this module reloads (a genuine "Play again"/new-level page load), so
  // it naturally means "deaths on THIS attempt at this level," never
  // carrying over.
  //
  // Every level that has a real death calls noteDeath() from its own
  // respawn function the instant a death happens (see each level's own
  // resetToStart()/resetAfterDeath()/resetToStageZero()/
  // resetPositionOnly()). From the 2nd death on, this doesn't switch the
  // score immediately -- it arms a pending flag instead, and every level's
  // OWN existing Music.setIntense(false) call (already part of that same
  // respawn) still puts the score back to ambient right away, same as
  // before this existed. notePlayerMoved(true) is what actually fires the
  // escalation, the instant the player takes their first step afterward --
  // called every frame, for every level, from Engine.initInput()'s own
  // getMoveVec() (see engine-core.js), so no level needs to call this
  // itself. The crossfade this produces (via setIntense(true)'s own
  // INTENSE_CROSSFADE_DUR) reads as the score reacting to the player
  // moving again, not to the death itself.
  const DEATH_STREAK_THRESHOLD = 2;
  let deathCount = 0;
  let pendingIntenseOnMove = false;

  function noteDeath() {
    deathCount += 1;
    if (deathCount >= DEATH_STREAK_THRESHOLD) pendingIntenseOnMove = true;
    // Also the one place every level's own death funnels through, so it's
    // the natural hook for the lifetime death counter shared/stats.js
    // keeps for the narrative-fragment features -- guarded since stats.js
    // is an independent, optional module or load order isn't guaranteed.
    if (typeof Stats !== "undefined") Stats.recordDeath();
  }

  function notePlayerMoved(isMoving) {
    if (!isMoving || !pendingIntenseOnMove) return;
    if (!started || stopped) return; // not ready yet -- stays armed for the next real movement tick
    pendingIntenseOnMove = false;
    setIntense(true);
  }

  // Best-effort recovery for the one case start() can get itself stuck
  // silent: its own autoplay attempt (used for the intro/victory
  // continuation paths above, both of which fire from a non-gesture
  // context -- a DOMContentLoaded listener, or a navigation microtask)
  // gets blocked by a strict browser, leaving the currently active deck
  // paused with no code left anywhere that will ever retry it (start()
  // itself already ran, and calling it again is a guaranteed no-op behind
  // its own `started` guard). The very first REAL gesture the player makes
  // on the page is a trusted event a `.play()` call can reliably ride, so
  // this just double-checks the active deck actually caught on and, if
  // not, gives it that one retry. A harmless no-op the overwhelming
  // majority of the time (the ordinary click-gated Music.start() call
  // already succeeds on its own).
  function ensurePlaying() {
    if (!started || stopped || !ctx) return;
    if (ctx.state === "suspended") ctx.resume();
    if (introPending) return;
    const active = activeDeckId && decks[activeDeckId];
    if (active && active.audio.paused) active.audio.play().catch(() => {});
  }
  try {
    window.addEventListener("pointerdown", ensurePlaying);
    window.addEventListener("keydown", ensurePlaying);
  } catch (e) {
    // no window -- this file loaded somewhere without a real DOM (a test
    // harness, say); nothing to recover, nothing to attach to
  }

  return { start, fadeOutAndStop, duckForCue, setIntense, holdFastTrack, noteDeath, notePlayerMoved, beginPage, enableShell, ensurePlaying, state };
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
