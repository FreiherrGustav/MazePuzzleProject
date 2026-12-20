"use strict";
// Two one-shot cues plus the intro theme for the opening sequence --
// deliberately NOT going through shared/music.js's ambient-rotation
// machinery (this is a single scripted piece, never part of any level's
// own background score) or a synthesized SFX bank like every level's own
// audio.js builds -- all three here are real samples already sitting in
// the project's shared Sounds/Music folders. Root-relative paths, same
// convention the old root-level audio.js (now level1/audio.js) used
// before it moved into its own folder.
const SFX = (() => {
  const SOUND_DIR = "Sounds/";
  const MUSIC_DIR = "Music/";

  // Created eagerly, at script load, with preload="auto" -- so the
  // browser has a head start fetching/decoding well before the player's
  // first click. Building a fresh `new Audio(...)` at the exact moment of
  // playback (the old approach) meant that FIRST play always carried a
  // network+decode lag, breaking the sync between the click and the pulse
  // the player should hear right as they click. `pulse`/`doorUnlock` are
  // reused (rewound to 0 before each play) rather than reconstructed.
  const pulseAudio = new Audio(SOUND_DIR + encodeURIComponent("Intro pulse.mp3"));
  pulseAudio.preload = "auto";
  pulseAudio.volume = 0.8;

  const doorAudio = new Audio(SOUND_DIR + encodeURIComponent("heavy-door-unlocking.mp3"));
  doorAudio.preload = "auto";
  doorAudio.volume = 0.85;

  // Inside play.html (see shellBridge() in engine-core.js) the intro theme is
  // built from the SHELL's Audio constructor so it keeps playing, as one
  // continuous element, across the navigation into level1 -- introMusic()
  // below publishes it as the shell's bridge clip for Music.start() to pick up.
  const shell = shellBridge();
  const introMusicAudio = shell
    ? new window.parent.Audio(new URL(MUSIC_DIR + encodeURIComponent("maze puzzle Intro faster.mp3"), document.baseURI).href)
    : new Audio(MUSIC_DIR + encodeURIComponent("maze puzzle Intro faster.mp3"));
  introMusicAudio.preload = "auto";
  introMusicAudio.volume = 0; // game.js fades this in itself once Phase 2 begins

  function playFromStart(audio, offset) {
    audio.currentTime = offset || 0;
    audio.play().catch(() => {});
  }

  // The intro mp3 opens with ~0.8s of digital silence (first audible sound at
  // ~1.0s, measured with tools/audio-analysis) -- skipped by starting
  // playback just before the first sound, so the choir enters ~0.9s sooner.
  const INTRO_START_OFFSET = 0.9;

  function pulse() { playFromStart(pulseAudio); }
  function doorUnlock() { playFromStart(doorAudio); }

  // Returns the Audio element so game.js owns its own fade-in (same
  // "ramp in over a fixed duration" shape engine-core.js's own
  // victory-clip fade-in already uses). Never loops -- it plays through
  // once and then stays silent, same as the room the player lands in
  // right after: no other music takes over until level1's own
  // Music.start() does, once the player actually gets there.
  function introMusic() {
    playFromStart(introMusicAudio, INTRO_START_OFFSET);
    if (shell) shell.clip = { kind: "intro", audio: introMusicAudio };
    return introMusicAudio;
  }

  // ==========================================================================
  // Return-room tone system -- chapter-2's "Listen closely..." puzzle needs
  // three continuous, independently-volumed ambient tones (one per
  // still-unopened wall) plus a fourth for the hidden spot, all mixed by
  // proximity in game.js. Chapter-3's "Capture the light..." puzzle needs
  // one soft one-shot chime when a sconce lights. Both are Web Audio (the
  // plain <audio> elements above can't do continuous tones or fine-grained
  // volume), gated behind ensureToneContext() rather than created eagerly
  // -- unlike pulse/doorAudio/introMusicAudio, there's no benefit to
  // preloading an oscillator, and AudioContext itself needs a user gesture
  // to ever leave "suspended" in most browsers anyway.
  let toneCtx = null, toneMaster = null;
  const toneVoices = {}; // { up, left, down, spot } -> { osc, osc2, gain }

  // A3 root, major triad (root/3rd/5th) for the three wall tones, plus a
  // major 7th above the root for the hidden spot -- the one added tension
  // tone, audible only in that one small area, is what should make the
  // spot read as "different" rather than "louder." Which literal tone
  // lands on which wall is arbitrary (see maze-data.js's own comment) --
  // only these frequency values themselves matter.
  const TONE_FREQS = {
    up: 220.0,           // A3 -- root
    left: 277.18,        // C#4 -- major 3rd
    down: 329.63,        // E4 -- perfect 5th
    spot: 415.3,         // G#4 -- major 7th above the root
  };

  function ensureToneContext() {
    if (toneCtx) return;
    toneCtx = new (window.AudioContext || window.webkitAudioContext)();
    toneMaster = toneCtx.createGain();
    toneMaster.gain.value = 1;
    toneMaster.connect(toneCtx.destination);
    // Same two-oscillator shape levels 7-12's own makeToneVoice() uses
    // (see e.g. level10/audio.js) -- a clean sine fundamental plus a very
    // quiet octave-up shimmer, rather than this room's earlier bare single
    // sine. Just a touch more body/presence, not a different character.
    Object.keys(TONE_FREQS).forEach((key) => {
      const freq = TONE_FREQS[key];
      const gain = toneCtx.createGain();
      gain.gain.value = 0;
      gain.connect(toneMaster);

      const osc = toneCtx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      osc.connect(gain);
      osc.start();

      const osc2 = toneCtx.createOscillator(); // quiet octave-up shimmer, just for a touch of body
      osc2.type = "sine";
      osc2.frequency.value = freq * 2;
      const osc2Gain = toneCtx.createGain();
      osc2Gain.gain.value = 0.15;
      osc2.connect(osc2Gain);
      osc2Gain.connect(gain);
      osc2.start();

      toneVoices[key] = { osc, osc2, gain };
    });
  }

  // Called from a real user gesture (see game.js's unlockToneAudio()) --
  // safe to call redundantly, same "resume if suspended" shape every
  // level's own SFX.start() already uses.
  function startTones() {
    ensureToneContext();
    if (toneCtx.state === "suspended") toneCtx.resume();
  }

  // v is 0..1 proximity -- scaled down per-voice since up to four of these
  // can be audible at once and the mix should stay soft/ambient, never as
  // loud as a single-voice SFX cue. The three wall tones share one peak;
  // the spot tone gets its own, quieter one -- it now has a much wider
  // audible range than the wall tones (see game.js's SPOT_AUDIO_RADIUS),
  // so it needs to stay subtle even near its own center, or it would read
  // as a fourth wall-strength drone rather than a faint, hard-to-place hue
  // under the real mix.
  const TONE_PEAK = { up: 0.12, left: 0.12, down: 0.12, spot: 0.07 };
  function setToneVolume(key, v) {
    if (!toneCtx || !toneVoices[key]) return;
    const target = Math.max(0, Math.min(1, v)) * (TONE_PEAK[key] || 0.12);
    toneVoices[key].gain.gain.setTargetAtTime(target, toneCtx.currentTime, 0.15);
  }

  // Soft ascending two-note chime -- the "a sconce just lit" cue, distinct
  // from doorUnlock's heavier mechanical sound (that one's reserved for
  // the wall actually unlocking).
  function sconceChime() {
    ensureToneContext();
    if (toneCtx.state === "suspended") toneCtx.resume();
    const now = toneCtx.currentTime;
    [523.25, 659.25].forEach((f, i) => {
      const osc = toneCtx.createOscillator();
      const gain = toneCtx.createGain();
      osc.type = "sine";
      osc.frequency.value = f;
      const t = now + i * 0.13;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.22, t + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      osc.connect(gain);
      gain.connect(toneMaster);
      osc.start(t);
      osc.stop(t + 0.55);
    });
  }

  return { pulse, doorUnlock, introMusic, startTones, setToneVolume, sconceChime };
})();
