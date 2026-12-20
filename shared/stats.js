"use strict";
// Lifetime gameplay stats -- the persistent (localStorage, survives a tab
// close/reopen) counter set behind the narrative surfaces:
// shared/gameplay-fragments.js (a periodic in-level line) and
// shared/lore-passages.js (the end-of-chapter "Weighing" passage).
// Nothing here affects gameplay -- every recordX() is a fire-and-forget
// counter bump, never a gate on anything.
//
// STORAGE: `sf_stats_v2` (versioned). If it is missing, the old
// `sf_stats_v1` blob is read once and migrated; the v1 key is never
// deleted or modified, so a rollback can't lose anyone's totals.
//
// Hooks (no level's own game.js needs to change):
//   shared/music.js        noteDeath()      -> recordDeath()
//   shared/tiger-trap.js   wake / catch     -> recordTigerEncounter() / recordTigerCatch()
//   shared/minotaur.js     "noticed"        -> recordMinotaurEncounter()
//   shared/engine-core.js  getMoveVec()     -> recordStepTick(isMoving)   (once per frame)
//                          win-panel observer -> recordLevelWin(n)
//   this file              DOMContentLoaded -> beginLevel()  (visit bookkeeping + clock)
//
// Cause of death is read, not passed: every level's respawn function calls
// noteDeath() while its own `state.phase` is still the death phase
// ("eaten", "falling", "squishing", ...). Classic <script>s share one global
// lexical scope, so `state` (a top-level const in each level's game.js) is
// visible from here.
const Stats = (() => {
  const STORAGE_KEY = "sf_stats_v2";
  const LEGACY_KEY = "sf_stats_v1";
  const TOTAL_LEVELS = 32;   // matches engine-core.js's own LAST_LEVEL -- duplicated independently, same convention music.js uses
  const BONUS_LEVEL = 33;    // hidden level: tracked per-level, never counted toward totals / highest / shortcuts
  const CHAPTER_ENDS = [1, 7, 12, 18, 25, 28, 32];

  // A "pace" is accumulated player travel, not frames: PACE_PX of actual
  // movement. Every level runs MAX_SPEED = 230 px/s, so 80 px is ~2.9
  // paces/s at full tilt -- roughly a brisk human walk. Independent of
  // refresh rate and of pausing against a wall (no displacement, no pace).
  const PACE_PX = 80;
  const REF_SPEED_PX = 230;
  const TELEPORT_PX = 150;   // a single-frame jump bigger than this is a respawn/warp, not walking
  const IDLE_AFTER_SEC = 1;  // standing still this long starts counting as idle time
  const TIGER_CATCH_WINDOW_MS = 20000;

  const CAUSES = ["tiger", "minotaur", "fall", "crush", "trap", "skull", "melt", "fakeExit", "other"];
  const PHASE_CAUSE = {
    eaten: "tiger", falling: "fall", squishing: "crush", dying: "trap",
    skullTrap: "skull", melting: "melt", fakeVictory: "fakeExit",
  };

  // ---- small shared helpers -------------------------------------------------
  // pl(1, "time") -> "time", pl(2, "time") -> "times", pl(2, "offering", "offerings") explicit
  function pl(n, one, many) {
    return n === 1 ? one : (many === undefined ? one + "s" : many);
  }
  function num(x, d) { return Number.isFinite(x) ? x : d; }

  function defaultLevelEntry() {
    return {
      visits: 0,          // page loads of this level ("attempts" at the page level)
      deaths: 0,          // lifetime deaths here
      completions: 0,
      flawless: 0,        // completions with zero deaths in that attempt
      attemptDeaths: 0,   // deaths in the CURRENT unfinished attempt -- persisted, so a reload can't forgive them
      attemptSeconds: 0,  // time spent in the current unfinished attempt
      seconds: 0,         // lifetime seconds on this level
      idleSeconds: 0,
      bestSeconds: null,  // fastest completed attempt
    };
  }

  function defaultStats() {
    const byCause = {};
    CAUSES.forEach((c) => { byCause[c] = 0; });
    return {
      v: 2,
      deaths: 0,
      deathsByCause: byCause,
      tigerKills: 0,
      minotaurKills: 0,          // Minotaur is non-lethal in every level today; kept so a future level can use it
      tigerEncounters: 0,
      minotaurEncounters: 0,
      paces: 0,
      paceRemainder: 0,          // sub-pace px carried between saves
      levelsCompleted: [],       // distinct level numbers (replays don't double count)
      flawlessCompletions: 0,    // every flawless win, replays included (kept for v1 continuity)
      highestLevel: 0,           // highest level REACHED (1..32)
      bonusReached: false,
      shortcuts: 0,              // first arrivals at a level with an earlier level still uncompleted
      replays: 0,                // arrivals at a level already completed
      idleSeconds: 0,
      totalSeconds: 0,
      perLevel: {},
      migratedFromV1: false,
    };
  }

  function normalizeLevelEntry(e) {
    const d = defaultLevelEntry();
    if (!e || typeof e !== "object") return d;
    Object.keys(d).forEach((k) => {
      if (k === "bestSeconds") d[k] = Number.isFinite(e[k]) ? e[k] : null;
      else d[k] = num(e[k], d[k]);
    });
    return d;
  }

  function normalize(p) {
    const d = defaultStats();
    d.deaths = num(p.deaths, 0);
    CAUSES.forEach((c) => { d.deathsByCause[c] = num(p.deathsByCause && p.deathsByCause[c], 0); });
    d.tigerKills = num(p.tigerKills, 0);
    d.minotaurKills = num(p.minotaurKills, 0);
    d.tigerEncounters = num(p.tigerEncounters, 0);
    d.minotaurEncounters = num(p.minotaurEncounters, 0);
    d.paces = num(p.paces, 0);
    d.paceRemainder = num(p.paceRemainder, 0);
    d.levelsCompleted = Array.isArray(p.levelsCompleted) ? p.levelsCompleted.filter((n) => Number.isInteger(n)) : [];
    d.flawlessCompletions = num(p.flawlessCompletions, 0);
    d.highestLevel = num(p.highestLevel, 0);
    d.bonusReached = !!p.bonusReached;
    d.shortcuts = num(p.shortcuts, 0);
    d.replays = num(p.replays, 0);
    d.idleSeconds = num(p.idleSeconds, 0);
    d.totalSeconds = num(p.totalSeconds, 0);
    d.migratedFromV1 = !!p.migratedFromV1;
    if (p.perLevel && typeof p.perLevel === "object") {
      Object.keys(p.perLevel).forEach((k) => { d.perLevel[k] = normalizeLevelEntry(p.perLevel[k]); });
    }
    return d;
  }

  // One-time v1 -> v2. v1 had no cause, no per-level data and counted
  // FRAMES as "steps" (assumed 60 fps) -- converted to an equivalent number
  // of paces at full speed. Deaths keep their total, filed under "other"
  // (the cause was never recorded).
  function migrateV1(p) {
    const d = defaultStats();
    d.deaths = num(p.deaths, 0);
    d.deathsByCause.other = d.deaths;
    d.tigerEncounters = num(p.tigerEncounters, 0);
    d.minotaurEncounters = num(p.minotaurEncounters, 0);
    d.paces = Math.round(num(p.steps, 0) / 60 * REF_SPEED_PX / PACE_PX);
    d.levelsCompleted = Array.isArray(p.levelsCompleted) ? p.levelsCompleted.filter((n) => Number.isInteger(n)) : [];
    d.flawlessCompletions = num(p.flawlessCompletions, 0);
    d.highestLevel = d.levelsCompleted.filter((n) => n <= TOTAL_LEVELS).reduce((a, b) => Math.max(a, b), 0);
    d.migratedFromV1 = true;
    return d;
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return normalize(JSON.parse(raw));
      const old = localStorage.getItem(LEGACY_KEY);
      if (old) return migrateV1(JSON.parse(old));
    } catch (e) { /* private browsing, quota, corrupted value -- start fresh */ }
    return defaultStats();
  }

  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(stats)); } catch (e) { /* cosmetic feature -- fine to lose */ }
  }

  let stats = load();
  // Persist the migration immediately so v2 exists from the first load on.
  if (stats.migratedFromV1) save();

  // ---- level identity -------------------------------------------------------
  function levelFromPath() {
    if (typeof location === "undefined") return null;
    const m = location.pathname.match(/\/level(\d+)\//);
    return m ? parseInt(m[1], 10) : null;
  }
  // Legacy: no "/levelN/" segment means we're at the root, i.e. level 1.
  function currentLevelNumber() {
    const n = levelFromPath();
    return n === null ? 1 : n;
  }
  function levelEntry(n) {
    const k = String(n);
    if (!stats.perLevel[k]) stats.perLevel[k] = defaultLevelEntry();
    return stats.perLevel[k];
  }

  // ---- live-state readers (never throw) -------------------------------------
  function readState() {
    try { return typeof state !== "undefined" ? state : null; } catch (e) { return null; }
  }
  function currentPhase() {
    const s = readState();
    return s && typeof s.phase === "string" ? s.phase : null;
  }
  function playerPos() {
    const s = readState();
    return s && s.player && Number.isFinite(s.player.x) && Number.isFinite(s.player.y) ? s.player : null;
  }

  // ---- per-level session ----------------------------------------------------
  let begun = false;
  let ended = false;         // set at win: clock stops
  let sessionLevel = null;
  let lastMoveAt = 0;
  let lastClockAt = 0;
  let lastPos = null;
  let lastFrameAt = 0;
  let lastTigerCatchAt = -Infinity;
  let dirty = false;

  // Visit bookkeeping. Called once per level page load.
  function beginLevel() {
    if (begun) return;
    const n = levelFromPath();
    if (n === null) return; // not a level page
    begun = true;
    sessionLevel = n;
    const e = levelEntry(n);
    const firstVisit = e.visits === 0;
    const alreadyCompleted = stats.levelsCompleted.indexOf(n) !== -1;
    e.visits += 1;
    if (n === BONUS_LEVEL) {
      stats.bonusReached = true;
    } else {
      if (n > stats.highestLevel) stats.highestLevel = n;
      if (alreadyCompleted) stats.replays += 1;
      if (firstVisit && n > 1) {
        let skipped = false;
        for (let i = 1; i < n; i++) if (stats.levelsCompleted.indexOf(i) === -1) { skipped = true; break; }
        if (skipped) stats.shortcuts += 1;
      }
    }
    lastMoveAt = lastClockAt = (typeof performance !== "undefined" ? performance.now() : 0);
    save();
    setInterval(clockTick, 250);
  }

  // Time on level / idle time. A plain interval (not rAF) so a throttled
  // background tab can't inflate it; hidden tabs don't count at all.
  function clockTick() {
    const now = performance.now();
    const dt = Math.min(1, (now - lastClockAt) / 1000);
    lastClockAt = now;
    if (ended || sessionLevel === null || (typeof document !== "undefined" && document.hidden)) return;
    const e = levelEntry(sessionLevel);
    e.seconds += dt; e.attemptSeconds += dt; stats.totalSeconds += dt;
    const ph = currentPhase();
    if ((ph === null || ph === "playing") && now - lastMoveAt > IDLE_AFTER_SEC * 1000) {
      e.idleSeconds += dt; stats.idleSeconds += dt;
    }
    dirty = true;
  }

  function flush() { if (dirty) { dirty = false; save(); } }
  if (typeof document !== "undefined") {
    document.addEventListener("DOMContentLoaded", beginLevel);
    document.addEventListener("visibilitychange", () => { if (document.hidden) { flush(); save(); } });
    window.addEventListener("pagehide", () => { flush(); save(); });
    setInterval(flush, 5000);
  }

  // ---- event feed (for the micro-entries in shared/lore-passages.js) ----------
  // on(fn) -> fn({type: "death"|"tiger"|"minotaur", ...counts}) after each record.
  const listeners = [];
  function on(fn) { if (typeof fn === "function") listeners.push(fn); }
  function emit(ev) {
    for (const fn of listeners) { try { fn(ev); } catch (e) { /* a listener must never break a record */ } }
  }

  // ---- recorders ------------------------------------------------------------
  function inferCause() {
    const phase = currentPhase();
    if (phase && PHASE_CAUSE[phase]) return PHASE_CAUSE[phase];
    if (performance.now() - lastTigerCatchAt < TIGER_CATCH_WINDOW_MS) return "tiger";
    if (currentLevelNumber() === 1) return "fakeExit";
    return "other";
  }

  // `cause` is optional: callers that know it can pass one of CAUSES.
  function recordDeath(cause) {
    const c = CAUSES.indexOf(cause) !== -1 ? cause : inferCause();
    stats.deaths += 1;
    stats.deathsByCause[c] += 1;
    if (c === "tiger") stats.tigerKills += 1;
    if (c === "minotaur") stats.minotaurKills += 1;
    const e = levelEntry(sessionLevel !== null ? sessionLevel : currentLevelNumber());
    e.deaths += 1;
    e.attemptDeaths += 1;
    save();
    emit({ type: "death", cause: c, deaths: stats.deaths, causeCount: stats.deathsByCause[c] });
    return c;
  }

  function recordTigerEncounter() { stats.tigerEncounters += 1; save(); emit({ type: "tiger", tigerEncounters: stats.tigerEncounters }); }
  function recordTigerCatch() { lastTigerCatchAt = performance.now(); }
  function recordMinotaurEncounter() { stats.minotaurEncounters += 1; save(); emit({ type: "minotaur", minotaurEncounters: stats.minotaurEncounters }); }

  // Called every frame by getMoveVec(). Counts real displacement while a
  // move input is held, so it is independent of refresh rate and doesn't
  // tick while pressed against a wall.
  function recordStepTick(isMoving) {
    const now = performance.now();
    const frameDt = lastFrameAt ? Math.min(0.1, (now - lastFrameAt) / 1000) : 0;
    lastFrameAt = now;
    const p = playerPos();
    if (isMoving) lastMoveAt = now;
    if (isMoving) {
      if (p && lastPos) {
        const d = Math.hypot(p.x - lastPos.x, p.y - lastPos.y);
        if (d < TELEPORT_PX) stats.paceRemainder += d;
      } else if (!p) {
        stats.paceRemainder += REF_SPEED_PX * frameDt; // no player object found: assume full speed
      }
    }
    lastPos = p ? { x: p.x, y: p.y } : null;
    if (stats.paceRemainder >= PACE_PX) {
      const whole = Math.floor(stats.paceRemainder / PACE_PX);
      stats.paces += whole;
      stats.paceRemainder -= whole * PACE_PX;
      dirty = true;
    }
  }

  // Called once, the instant a level's win panel appears. Returns whether
  // this attempt was flawless -- measured from the PERSISTED per-level death
  // count, so reloading mid-level can't forgive earlier deaths.
  function recordLevelWin(levelNum) {
    const n = Number.isInteger(levelNum) ? levelNum : currentLevelNumber();
    const e = levelEntry(n);
    const flawless = e.attemptDeaths === 0;
    if (stats.levelsCompleted.indexOf(n) === -1) stats.levelsCompleted.push(n);
    e.completions += 1;
    if (flawless) { e.flawless += 1; stats.flawlessCompletions += 1; }
    if (e.attemptSeconds > 0 && (e.bestSeconds === null || e.attemptSeconds < e.bestSeconds)) e.bestSeconds = e.attemptSeconds;
    e.attemptDeaths = 0;
    e.attemptSeconds = 0;
    ended = true;
    save();
    return flawless;
  }

  function isChapterEnd(levelNum) { return CHAPTER_ENDS.indexOf(levelNum) !== -1; }

  function getSnapshot() {
    const completed = stats.levelsCompleted.filter((n) => n >= 1 && n <= TOTAL_LEVELS);
    const cur = levelEntry(sessionLevel !== null ? sessionLevel : currentLevelNumber());
    const flawlessLevels = Object.keys(stats.perLevel).filter((k) => stats.perLevel[k].flawless > 0).length;
    return {
      deaths: stats.deaths,
      deathsByCause: Object.assign({}, stats.deathsByCause),
      tigerKills: stats.tigerKills,
      minotaurKills: stats.minotaurKills,
      tigerEncounters: stats.tigerEncounters,
      minotaurEncounters: stats.minotaurEncounters,
      paces: stats.paces,
      steps: stats.paces, // deprecated alias for older callers
      levelsCompletedCount: completed.length,
      totalLevels: TOTAL_LEVELS,
      flawlessCompletions: stats.flawlessCompletions,
      flawlessLevelCount: flawlessLevels,
      highestLevel: stats.highestLevel,
      bonusReached: stats.bonusReached,
      shortcuts: stats.shortcuts,
      replays: stats.replays,
      idleSeconds: Math.round(stats.idleSeconds),
      totalSeconds: Math.round(stats.totalSeconds),
      level: sessionLevel !== null ? sessionLevel : currentLevelNumber(),
      thisLevel: Object.assign({}, cur),
      perLevel: JSON.parse(JSON.stringify(stats.perLevel)),
    };
  }

  return {
    recordDeath, recordTigerEncounter, recordTigerCatch, recordMinotaurEncounter, recordStepTick,
    recordLevelWin, beginLevel, isChapterEnd, currentLevelNumber, getSnapshot,
    pl, on, CAUSES, PACE_PX,
  };
})();
