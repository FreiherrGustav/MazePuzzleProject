"use strict";
// Lifetime gameplay stats — the first persistent (localStorage, survives a
// tab close/reopen) counter set anywhere in this project. Purely additive
// flavor data for two narrative surfaces: shared/gameplay-fragments.js (a
// periodic in-level line built from these numbers) and
// shared/lore-passages.js (a fuller end-of-chapter passage). Nothing here
// affects gameplay itself — every recordX() is a fire-and-forget counter
// bump, never a gate on anything.
//
// Every hazard/death already funnels through a small number of SHARED
// files (shared/music.js's noteDeath(), shared/tiger-trap.js's wake
// transition, shared/minotaur.js's "noticed" transition,
// shared/engine-core.js's getMoveVec()/win-panel observer), so those are
// where the recordX() calls actually live -- no level's own game.js needs
// to change for this to work everywhere.
const Stats = (() => {
  const STORAGE_KEY = "sf_stats_v1";
  const TOTAL_LEVELS = 32; // matches engine-core.js's own LAST_LEVEL -- duplicated independently rather than reaching into Engine's internals, same convention music.js already uses for its own MUSIC_DIR/victoryClipPath

  // The chapter groupings maze-codex.html already documents in prose, with
  // no code representation anywhere until now. Level 33 (hidden bonus) is
  // deliberately absent -- it's outside the LAST_LEVEL/nextLevelHref()
  // progression entirely, so it gets no chapter-end beat.
  const CHAPTER_ENDS = [1, 12, 18, 25, 28, 32];

  function defaultStats() {
    return {
      deaths: 0,
      tigerEncounters: 0,
      minotaurEncounters: 0,
      steps: 0,
      levelsCompleted: [], // distinct level numbers, so a replay doesn't double count
      flawlessCompletions: 0,
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultStats();
      const parsed = JSON.parse(raw);
      const d = defaultStats();
      return {
        deaths: Number.isFinite(parsed.deaths) ? parsed.deaths : d.deaths,
        tigerEncounters: Number.isFinite(parsed.tigerEncounters) ? parsed.tigerEncounters : d.tigerEncounters,
        minotaurEncounters: Number.isFinite(parsed.minotaurEncounters) ? parsed.minotaurEncounters : d.minotaurEncounters,
        steps: Number.isFinite(parsed.steps) ? parsed.steps : d.steps,
        levelsCompleted: Array.isArray(parsed.levelsCompleted) ? parsed.levelsCompleted.filter((n) => Number.isInteger(n)) : d.levelsCompleted,
        flawlessCompletions: Number.isFinite(parsed.flawlessCompletions) ? parsed.flawlessCompletions : d.flawlessCompletions,
      };
    } catch (e) {
      return defaultStats(); // private browsing, quota, corrupted value -- just start fresh
    }
  }

  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(stats)); } catch (e) { /* purely cosmetic feature -- fine to lose this */ }
  }

  let stats = load();

  // Deaths since THIS level attempt started -- never persisted, reset on
  // every win (see recordLevelWin()). A level that respawns the player
  // in-place after a death (every level in this project) never reloads
  // the page, so this naturally counts "deaths this attempt," not
  // "deaths this page load" vs "this attempt" -- they're the same thing
  // here.
  let deathsThisAttempt = 0;

  function recordDeath() {
    stats.deaths += 1;
    deathsThisAttempt += 1;
    save();
  }

  function recordTigerEncounter() {
    stats.tigerEncounters += 1;
    save();
  }

  function recordMinotaurEncounter() {
    stats.minotaurEncounters += 1;
    save();
  }

  // Called every frame with whether the player is currently moving --
  // a frame-tick proxy for distance, not real pixel measurement (every
  // level runs its own MAX_SPEED, not exposed here). Flavor-only, so
  // approximate is fine. Saved only occasionally (not every single frame)
  // to avoid hammering localStorage during normal play.
  let pendingStepSave = 0;
  function recordStepTick(isMoving) {
    if (!isMoving) return;
    stats.steps += 1;
    pendingStepSave += 1;
    if (pendingStepSave >= 60) { pendingStepSave = 0; save(); } // ~once/second at 60fps
  }

  // Called once, the instant a level's win panel appears (see
  // engine-core.js's own MutationObserver). Returns whether this
  // particular attempt was flawless (no deaths since the level loaded),
  // for lore-passages.js's own phrasing.
  function recordLevelWin(levelNum) {
    const flawless = deathsThisAttempt === 0;
    if (Number.isInteger(levelNum) && stats.levelsCompleted.indexOf(levelNum) === -1) {
      stats.levelsCompleted.push(levelNum);
    }
    if (flawless) stats.flawlessCompletions += 1;
    deathsThisAttempt = 0;
    save();
    return flawless;
  }

  function isChapterEnd(levelNum) {
    return CHAPTER_ENDS.indexOf(levelNum) !== -1;
  }

  // Mirrors nextLevelHref()'s own fallback in engine-core.js exactly: no
  // "/levelN/" segment in the path means we're at the root, i.e. level 1.
  function currentLevelNumber() {
    if (typeof location === "undefined") return 1;
    const m = location.pathname.match(/\/level(\d+)\//);
    return m ? parseInt(m[1], 10) : 1;
  }

  function getSnapshot() {
    return {
      deaths: stats.deaths,
      tigerEncounters: stats.tigerEncounters,
      minotaurEncounters: stats.minotaurEncounters,
      steps: stats.steps,
      levelsCompletedCount: stats.levelsCompleted.length,
      totalLevels: TOTAL_LEVELS,
      flawlessCompletions: stats.flawlessCompletions,
    };
  }

  return {
    recordDeath, recordTigerEncounter, recordMinotaurEncounter, recordStepTick,
    recordLevelWin, isChapterEnd, currentLevelNumber, getSnapshot,
  };
})();
