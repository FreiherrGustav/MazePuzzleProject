"use strict";
// The in-game counterpart to shared/ambient-fragments.js -- instead of one
// quiet line at the bottom of the hub, this surfaces periodic, short-lived
// lines at the top of the game screen itself, while actually playing.
// Self-initializing: the <script> tag alone is the entire hook a level
// needs, no other edits to its index.html/game.js.
//
// Two sources, mixed: a majority of lines are DYNAMIC, built fresh from
// shared/stats.js's own lifetime counters (deaths, hazard encounters,
// paces, etc.) -- these only ever appear once their underlying number is
// actually > 0, so a fresh level 1 attempt doesn't open with "you have
// died 0 times." The rest fall back to the same static FRAGMENTS pool
// (shared/fragments.js) the hub already uses, sharing its seen-list so
// the two surfaces don't repeat the same line back to back.
//
// ENABLED is the single flag gating this whole feature -- flip it to
// false and init() returns immediately before touching the DOM, timers,
// or storage, leaving the level exactly as it behaved before this file
// existed.
const GameplayFragments = (() => {
  const ENABLED = true;

  const INITIAL_DELAY_SEC = 25; // grace period before the very first appearance -- never opens a fresh level
  const MIN_INTERVAL_SEC = 60;
  const MAX_INTERVAL_SEC = 110;
  const FADE_MS = 1000;
  const HOLD_MS = 3200; // how long it sits at full opacity between the two fades
  const DYNAMIC_CHANCE = 0.6;
  const SEEN_KEY = "sf_fragments_seen_v1"; // shared with ambient-fragments.js on purpose -- one rotation across both surfaces

  function loadSeen() {
    try {
      const raw = localStorage.getItem(SEEN_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.filter((n) => Number.isInteger(n)) : [];
    } catch (e) {
      return [];
    }
  }

  function saveSeen(seen) {
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(seen)); } catch (e) { /* purely cosmetic -- fine to lose this */ }
  }

  function pickStaticFragment() {
    if (typeof FRAGMENTS === "undefined" || !FRAGMENTS.length) return null;
    let seen = loadSeen();
    if (seen.length >= FRAGMENTS.length) seen = [];
    const remaining = FRAGMENTS.map((_, i) => i).filter((i) => seen.indexOf(i) === -1);
    const idx = remaining[Math.floor(Math.random() * remaining.length)];
    saveSeen(seen.concat(idx));
    return FRAGMENTS[idx];
  }

  // Vague, never-explaining lines built from real numbers -- "gameplay
  // stats" the way the project's own narrative voice would report them:
  // observed, tallied, never contextualized. Each only offered while its
  // number is genuinely > 0 (steps needs a slightly higher floor so it
  // doesn't fire "3 paces" moments into a fresh level).
  function dynamicCandidates(s) {
    const list = [];
    const pl = Stats.pl;
    if (s.deaths > 0) list.push("You have died in this place " + s.deaths + " " + pl(s.deaths, "time", "times") + " now.");
    if (s.tigerEncounters > 0) list.push("The beast has crossed your path " + s.tigerEncounters + " " + pl(s.tigerEncounters, "time", "times") + ".");
    if (s.minotaurEncounters > 0) list.push("Something else has taken notice of you " + s.minotaurEncounters + " " + pl(s.minotaurEncounters, "time", "times") + ".");
    if (s.paces >= 70) list.push("You have walked some " + s.paces.toLocaleString() + " " + pl(s.paces, "pace", "paces") + " since this began.");
    if (s.levelsCompletedCount > 0) list.push(s.levelsCompletedCount + " of " + s.totalLevels + " " + pl(s.levelsCompletedCount, "trial lies", "trials lie") + " behind you.");
    if (s.flawlessCompletions > 0) {
      list.push(s.flawlessCompletions === 1
        ? "Your one clean passage has not been acknowledged."
        : "Not one of your " + s.flawlessCompletions + " clean passages has been acknowledged.");
    }
    return list;
  }

  function pickText() {
    const useDynamic = Math.random() < DYNAMIC_CHANCE && typeof Stats !== "undefined";
    if (useDynamic) {
      const candidates = dynamicCandidates(Stats.getSnapshot());
      if (candidates.length) return candidates[Math.floor(Math.random() * candidates.length)];
    }
    return pickStaticFragment();
  }

  // Absolutely positioned within #app, pointer-events:none the entire
  // time so it can never intercept a click or block movement input, no
  // matter when it happens to be visible. #app itself fills the whole
  // viewport with the canvas centered inside it (see every level's own
  // style.css), so a fixed CSS "top" would land in the empty space ABOVE
  // the canvas rather than atop the game screen itself -- positionEl()
  // below reads the canvas's own live bounding rect instead, re-measured
  // on every appearance so a resize between two appearances can't leave
  // it stranded.
  function ensureEl(app) {
    let el = document.getElementById("gameplay-fragment");
    if (el) return el;
    el = document.createElement("div");
    el.id = "gameplay-fragment";
    el.setAttribute("aria-hidden", "true");
    el.style.cssText = [
      "position:absolute", "left:50%", "transform:translateX(-50%)",
      "max-width:78%", "text-align:center", "z-index:40", "pointer-events:none",
      "font:italic 13px/1.5 Georgia, 'Times New Roman', serif",
      "color:rgba(255,255,255,0.38)", "text-shadow:0 1px 3px rgba(0,0,0,0.6)",
      "letter-spacing:0.01em", "user-select:none",
      "opacity:0", "transition:opacity " + FADE_MS + "ms ease",
    ].join(";");
    app.appendChild(el);
    return el;
  }

  const CANVAS_TOP_INSET = 16; // just inside the canvas's own top edge
  function positionEl(app, el) {
    const canvas = document.getElementById("game");
    if (!canvas) { el.style.top = "18px"; return; }
    const appRect = app.getBoundingClientRect();
    const canvasRect = canvas.getBoundingClientRect();
    el.style.top = Math.max(4, canvasRect.top - appRect.top + CANVAS_TOP_INSET) + "px";
  }

  function showOnce(app) {
    const text = pickText();
    if (!text) return;
    const el = ensureEl(app);
    el.textContent = text;
    positionEl(app, el);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        el.style.opacity = "1";
        setTimeout(() => { el.style.opacity = "0"; }, FADE_MS + HOLD_MS);
      });
    });
  }

  function scheduleNext(app) {
    const delay = (MIN_INTERVAL_SEC + Math.random() * (MAX_INTERVAL_SEC - MIN_INTERVAL_SEC)) * 1000;
    setTimeout(() => {
      if (document.visibilityState === "visible") showOnce(app);
      scheduleNext(app);
    }, delay);
  }

  function init() {
    if (!ENABLED) return;
    function start() {
      const app = document.getElementById("app");
      if (!app) return; // not a level page (e.g. the hub) -- nothing to mount into
      setTimeout(() => scheduleNext(app), INITIAL_DELAY_SEC * 1000);
    }
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", start);
    } else {
      start();
    }
  }

  return { init };
})();

GameplayFragments.init();
