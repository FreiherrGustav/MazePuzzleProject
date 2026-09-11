// Small synth SFX library for level 29.
"use strict";

const SFX = (() => {
  let ctx = null;
  let masterGain = null;
  let exitOrbAudio = null; // "Exit Orb Warp.mp3", preloaded in start()

  const SOUND_DIR = "../Sounds/";
  const CRYSTALS_JOINED_FILE = "light crystal activated.mp3";
  const CRYSTALS_JOINED_LEVEL = 0.4; // "reduced level" -- this fires every time the live convergence re-forms, not just once, so it should sit under the chimes, not compete with them
  let crystalsJoinedAudio = null;

  const SECONDARY_LIGHT_FILE = "Secondary light crystal activated.mp3";
  let secondaryLightAudio = null;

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
    if (!crystalsJoinedAudio) {
      crystalsJoinedAudio = new Audio(SOUND_DIR + encodeURIComponent(CRYSTALS_JOINED_FILE));
      crystalsJoinedAudio.preload = "auto";
    }
    if (!secondaryLightAudio) {
      secondaryLightAudio = new Audio(SOUND_DIR + encodeURIComponent(SECONDARY_LIGHT_FILE));
      secondaryLightAudio.preload = "auto";
    }
  }

  // Fired on the rising edge of `allThreeMerged()` in game.js -- the instant
  // all three colors of light are simultaneously threading the shared prism
  // correctly, not a one-time-ever event (nudging a prism can break and
  // later re-form the convergence, and each re-forming gets its own cue).
  function crystalsJoined() {
    if (!crystalsJoinedAudio) return;
    const node = crystalsJoinedAudio.cloneNode();
    node.volume = CRYSTALS_JOINED_LEVEL;
    node.play().catch(() => {});
  }

  // "Secondary light crystal activated.mp3" -- fired once, the instant
  // EITHER the right or left crystal first lights (a one-time trigger, not
  // repeated on later re-convergence -- that's crystalsJoined()'s job).
  function secondaryLightActivated() {
    if (!secondaryLightAudio) return;
    const node = secondaryLightAudio.cloneNode();
    node.play().catch(() => {});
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

  return { start, crystalsJoined, secondaryLightActivated, reveal, winChime };
})();
