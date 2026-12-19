"use strict";
// Surfaces a rare, quiet fragment of a previous traveler's own account on
// the hub page (levels.html only, this pass) -- no modal, no dismiss
// button, nothing the player has to interact with. Self-initializing: the
// <script> tag alone is the entire hook levels.html needs, no other edits
// to its existing markup/logic.
//
// ENABLED is the single flag gating this whole feature -- flip it to
// false and init() returns immediately before touching the DOM,
// localStorage, or anything else, leaving the hub exactly as it behaved
// before this file existed.
const AmbientFragments = (() => {
  const ENABLED = true;

  const SHOW_CHANCE = 0.85; // frequent -- a near-fixture of the hub, not a rare easter egg
  const STORAGE_KEY = "sf_fragments_seen_v1"; // isolated to this feature only, no other project state lives here
  const FADE_IN_MS = 2400;

  function loadSeen() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.filter((n) => Number.isInteger(n)) : [];
    } catch (e) {
      return []; // private browsing, quota, corrupted value -- just fall back to "nothing seen yet"
    }
  }

  function saveSeen(seen) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(seen)); } catch (e) { /* purely cosmetic feature -- fine to lose this */ }
  }

  // Picks one fragment without repeating an already-seen one until the
  // whole pool has been shown at least once, then reshuffles (clears the
  // seen list) so it can start repeating instead of jamming forever once
  // the pool is exhausted.
  function pickFragment() {
    if (typeof FRAGMENTS === "undefined" || !FRAGMENTS.length) return null;
    let seen = loadSeen();
    if (seen.length >= FRAGMENTS.length) seen = [];
    const remaining = FRAGMENTS.map((_, i) => i).filter((i) => seen.indexOf(i) === -1);
    const idx = remaining[Math.floor(Math.random() * remaining.length)];
    saveSeen(seen.concat(idx));
    return FRAGMENTS[idx];
  }

  // Small, quiet text appended in normal document flow, after whatever
  // else is on the page -- NOT position:fixed pinned to a screen corner,
  // since a fixed corner element would sit on top of the level list
  // whenever the page scrolls past it (this list is long enough to
  // scroll). Living at the true end of the page instead means it can
  // never overlap anything: it's just quietly the last thing there, no
  // interaction required to see or ignore it. Fades in, then just sits;
  // no fade-out, no timer, no dismiss control -- navigating away is the
  // only "dismissal".
  function mount(text) {
    const el = document.createElement("p");
    el.id = "ambient-fragment";
    el.textContent = text;
    el.setAttribute("aria-hidden", "true"); // atmosphere only, not content a screen reader needs to announce
    el.style.cssText = [
      "margin:48px 0 0",
      "font:italic 12.5px/1.6 Georgia, 'Times New Roman', serif",
      "color:rgba(255,255,255,0.28)",
      "letter-spacing:0.01em",
      "user-select:none",
      "opacity:0",
      "transition:opacity " + FADE_IN_MS + "ms ease",
    ].join(";");
    // Appended inside <main> (not as a sibling of it under body's own
    // flex row) so it inherits the same centered, max-width column the
    // level list already sits in, instead of landing beside it.
    (document.querySelector("main") || document.body).appendChild(el);
    // Double rAF so the initial opacity:0 actually paints before the
    // transition target changes -- a single rAF can still coalesce with
    // the element's own insertion on some engines and skip the fade.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => { el.style.opacity = "1"; });
    });
  }

  function init() {
    if (!ENABLED) return;
    if (Math.random() > SHOW_CHANCE) return;
    const text = pickFragment();
    if (!text) return;
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => mount(text));
    } else {
      mount(text);
    }
  }

  return { init };
})();

AmbientFragments.init();
