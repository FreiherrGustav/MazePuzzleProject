"use strict";
// The full-screen "lore interruption" shown at the end of each chapter --
// styled after a provided mockup (dark void, serif prose, orange-accented
// numbers, quiet dim asides), built from shared/stats.js's own lifetime
// counters. Never explains who is counting or why; the unstated idea is
// that the player is being tallied by some unseen authority (fates, gods,
// bureaucrats -- left deliberately open). Not self-initializing: exposes
// {isChapterEnd, show, compose, debugLedger} for shared/engine-core.js's own win-panel observer
// to call at the right moment. All TEXT is in shared/lore-lines.js; this
// file is only the line-selection engine and the overlay renderer.
const LorePassages = (() => {
  // Must match shared/stats.js's own CHAPTER_ENDS exactly -- duplicated
  // rather than reaching into that module's internals, same "small
  // independent constant" convention shared/music.js already uses for its
  // own MUSIC_DIR/victoryClipPath.
  const CHAPTER_ENDS = [1, 12, 18, 25, 28, 32];

  function isChapterEnd(levelNum) {
    return CHAPTER_ENDS.indexOf(levelNum) !== -1;
  }

  function num(n) {
    return '<span class="lore-num">' + n.toLocaleString() + "</span>";
  }

  // ---------------------------------------------------------------------
  // LINE ENGINE. All text lives in shared/lore-lines.js (LoreLines.LINES);
  // this file only chooses, formats and renders it.
  //
  // Each appearance is composed as:
  //   1. every matching ANCHOR with slot "open" (sorted by order)
  //   2. REACTIVE lines whose when() is true -- a few, weighted-random
  //   3. one WILDCARD ("absurd measure")
  //   4. every matching ANCHOR with slot "close"
  // Reactive and wildcard ids shown are remembered in localStorage
  // (sf_lore_seen_v1) and avoided until their pool is exhausted, so a replay
  // reads differently. Anchors are the ritual and repeat on purpose.
  // ---------------------------------------------------------------------
  const SEEN_KEY = "sf_lore_seen_v1";
  const REACTIVE_COUNT = { 1: 2, 12: 2, 18: 3, 25: 3, 28: 2, 32: 4 };

  function loadSeen() {
    try { const a = JSON.parse(localStorage.getItem(SEEN_KEY)); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function saveSeen(a) { try { localStorage.setItem(SEEN_KEY, JSON.stringify(a)); } catch (e) { /* cosmetic */ } }

  function val(spec, s) {
    if (typeof spec === "function") return spec(s);
    if (typeof spec === "string") return s[spec];
    return undefined;
  }

  const warned = {};
  // Renders one entry's text to html. {n}/{m}/{key} -> orange number span;
  // {pl:key|one|many} -> the right word for that value.
  function format(entry, s) {
    const lookup = (k) => (k === "n" ? val(entry.n, s) : k === "m" ? val(entry.m, s) : s[k]);
    return entry.text.replace(/\{(\w+)(?::([^}]*))?\}/g, (whole, key, rest) => {
      if (key === "pl") {
        const parts = (rest || "").split("|");
        const v = lookup(parts[0]);
        if (!Number.isFinite(v)) { warn(entry, whole); return ""; }
        return v === 1 ? parts[1] : parts[2];
      }
      const v = lookup(key);
      if (!Number.isFinite(v)) { warn(entry, whole); return ""; }
      return num(v);
    });
  }
  function warn(entry, token) {
    const k = entry.id + token;
    if (warned[k] || typeof console === "undefined") return;
    warned[k] = true;
    console.warn("[lore] " + entry.id + ": placeholder " + token + " has no numeric value");
  }

  function applies(entry, levelNum, s) {
    if (entry.chapters !== "*" && (!Array.isArray(entry.chapters) || entry.chapters.indexOf(levelNum) === -1)) return false;
    if (!entry.when) return true;
    try { return !!entry.when(s); } catch (e) { return false; }
  }

  // Weighted draw of `count` entries from `pool`, avoiding anything in
  // `seen`; when the unseen remainder runs out the pool's seen marks are
  // cleared and drawing continues from the whole pool.
  function draw(pool, count, seen, rng) {
    const chosen = [];
    while (chosen.length < count) {
      let cand = pool.filter((e) => chosen.indexOf(e) === -1 && seen.indexOf(e.id) === -1);
      if (!cand.length) {
        const ids = pool.map((e) => e.id);
        for (let i = seen.length - 1; i >= 0; i--) if (ids.indexOf(seen[i]) !== -1) seen.splice(i, 1);
        cand = pool.filter((e) => chosen.indexOf(e) === -1);
        if (!cand.length) break;
      }
      const total = cand.reduce((a, e) => a + (e.weight || 1), 0);
      let r = rng() * total;
      let pick = cand[cand.length - 1];
      for (const e of cand) { r -= (e.weight || 1); if (r <= 0) { pick = e; break; } }
      chosen.push(pick);
    }
    return chosen;
  }

  // Returns [{id, html, quiet}]. opts: {preview (don't remember), rng}
  function compose(levelNum, snapshot, opts) {
    opts = opts || {};
    if (typeof LoreLines === "undefined") return [];
    const rng = opts.rng || Math.random;
    const s = Object.assign({}, snapshot, LoreLines.derive(snapshot));
    const eligible = LoreLines.LINES.filter((e) => applies(e, levelNum, s));
    const anchors = (slot) => eligible
      .filter((e) => e.kind === "anchor" && (e.slot || "open") === slot)
      .sort((a, b) => (a.order || 0) - (b.order || 0));
    const seen = loadSeen();
    const reactive = draw(eligible.filter((e) => e.kind === "reactive"), REACTIVE_COUNT[levelNum] || 2, seen, rng);
    const wild = draw(eligible.filter((e) => e.kind === "wildcard"), 1, seen, rng);
    const entries = [].concat(anchors("open"), reactive, wild, anchors("close"));
    if (!opts.preview) {
      const picked = reactive.concat(wild).map((e) => e.id);
      saveSeen(seen.filter((id) => picked.indexOf(id) === -1).concat(picked));
    }
    return entries.map((e) => ({ id: e.id, html: format(e, s), quiet: !!e.quiet })).filter((p) => p.html);
  }

  let styleInjected = false;
  function injectStyle() {
    if (styleInjected) return;
    styleInjected = true;
    const style = document.createElement("style");
    style.textContent = `
      .lore-overlay {
        position: absolute; inset: 0; z-index: 70;
        background: #050506;
        display: flex; align-items: center; justify-content: center;
        padding: 10vh 6vw; box-sizing: border-box;
        cursor: pointer;
        opacity: 0; transition: opacity 0.8s ease;
      }
      .lore-overlay.lore-visible { opacity: 1; }
      .lore-passage {
        max-width: 480px; font-family: Georgia, 'Times New Roman', serif;
        font-size: 1.08rem; line-height: 1.75; color: #cbc7bd;
        cursor: default;
      }
      .lore-passage p {
        margin: 0 0 1.5rem;
        opacity: 0;
      }
      .lore-passage p:last-child { margin-bottom: 0; }
      /* Fade in (2s) -> hold (5s) -> fade out (2s) = 9s total, as a
         percentage-based keyframe cycle so a single "animation" assignment
         (see show() below, which sets duration/delay per paragraph) drives
         the whole in-hold-out arc. Keep these percentages in sync with
         FADE_IN_SEC/HOLD_SEC/FADE_OUT_SEC in show() if those ever change:
         22.222% = 2/9, 77.778% = 7/9. */
      @keyframes lore-p-cycle {
        0% { opacity: 0; transform: translateY(9px); }
        22.222% { opacity: 1; transform: translateY(0); }
        77.778% { opacity: 1; transform: translateY(0); }
        100% { opacity: 0; transform: translateY(-6px); }
      }
      .lore-num { color: #ff9d52; }
      .lore-quiet { color: #726f7c; font-style: italic; font-size: 0.98em; }
      .lore-mark {
        color: #726f7c; opacity: 0.55; margin-bottom: 2.2rem;
        letter-spacing: 0.28em; font-size: 0.68rem; text-transform: uppercase;
        text-align: center;
      }
      .lore-continue {
        margin-top: 2.2rem; color: #726f7c; opacity: 0.5;
        font: italic 0.78rem Georgia, serif; letter-spacing: 0.04em;
        opacity: 0; transition: opacity 0.9s ease;
      }
      .lore-passage.lore-p-visible .lore-continue { opacity: 0.5; }
    `;
    document.head.appendChild(style);
  }

  // Shown on top of everything, including the win panel (already visible
  // underneath, untouched) -- dismissing just fades this away, revealing
  // the ordinary "Play again"/"Next Trial" buttons exactly as they always
  // were.
  function show(levelNum, snapshot, flawless, opts) {
    const app = document.getElementById("app");
    if (!app) return;
    injectStyle();

    const paragraphs = compose(levelNum, snapshot, opts);
    if (!paragraphs.length) return;

    const overlay = document.createElement("div");
    overlay.className = "lore-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-label", "A passage");

    const passage = document.createElement("div");
    passage.className = "lore-passage";

    const mark = document.createElement("div");
    mark.className = "lore-mark";
    mark.textContent = "· The Weighing ·";
    passage.appendChild(mark);

    // Each paragraph runs its own fade-in -> hold -> fade-out cycle (see
    // the "lore-p-cycle" keyframes in injectStyle above), started at a
    // staggered offset so they read top-to-bottom rather than all at once.
    // A single "animation" assignment drives the whole arc -- no separate
    // exit step needed, the cycle fades itself back out on its own.
    const FADE_IN_SEC = 2, HOLD_SEC = 5, FADE_OUT_SEC = 2;
    const CYCLE_SEC = FADE_IN_SEC + HOLD_SEC + FADE_OUT_SEC;
    const STAGGER_SEC = 2; // gap between one paragraph's start and the next's
    paragraphs.forEach((para, i) => {
      const el = document.createElement("p");
      if (para.quiet) el.className = "lore-quiet";
      el.innerHTML = para.html;
      el.style.animation = "lore-p-cycle " + CYCLE_SEC + "s ease-in-out " + (i * STAGGER_SEC) + "s 1 both";
      passage.appendChild(el);
    });

    // The continue prompt fades in once (ordinary transition, not the
    // fade-out cycle above -- it's the one thing on screen that should
    // stay put) right as the last paragraph finishes its own fade-in, and
    // never disappears on its own; only dismissing the whole passage takes
    // it away.
    const continueLine = document.createElement("div");
    continueLine.className = "lore-continue";
    continueLine.textContent = "(click, or press any key, to continue)";
    continueLine.style.transitionDelay = (Math.max(0, paragraphs.length - 1) * STAGGER_SEC + FADE_IN_SEC) + "s";
    passage.appendChild(continueLine);

    overlay.appendChild(passage);
    app.appendChild(overlay);

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        overlay.classList.add("lore-visible");
        passage.classList.add("lore-p-visible");
      });
    });

    // Dismiss listeners are armed only after a short grace period, and
    // ignore auto-repeated keydowns -- without this, a player who wins the
    // level by walking (holding an arrow/WASD key) into the exit has that
    // same key still physically held down the instant this overlay
    // mounts, and the browser's own key-repeat fires another keydown on
    // this brand-new `window` listener within the same held press,
    // dismissing the passage before its fade-in has even finished (it
    // read as the "Next Trial" panel underneath immediately cutting the
    // passage off). A fresh, deliberate press is what should dismiss it.
    const DISMISS_ARM_MS = 500;
    let armed = false;
    setTimeout(() => { armed = true; }, DISMISS_ARM_MS);

    let dismissed = false;
    function dismiss(e) {
      if (!armed) return;
      if (e && e.type === "keydown" && e.repeat) return;
      if (dismissed) return;
      dismissed = true;
      overlay.classList.remove("lore-visible");
      passage.classList.remove("lore-p-visible");
      window.removeEventListener("keydown", dismiss);
      setTimeout(() => overlay.remove(), 850);
    }
    overlay.addEventListener("click", dismiss);
    window.addEventListener("keydown", dismiss);
  }

  // Preview helper: debugLedger(level, fakeStats) renders any chapter's
  // passage with the real snapshot overridden by fakeStats, e.g.
  //   debugLedger(18, { deaths: 1, tigerEncounters: 3, paces: 4200 })
  // Works on any level page (it mounts into #app). Inside the play.html
  // shell it is also exposed on the top window, so the console works there.
  function debugLedger(level, fake) {
    document.querySelectorAll(".lore-overlay").forEach((el) => el.remove());
    const snap = Object.assign({}, Stats.getSnapshot(), fake || {});
    if (fake && fake.paces !== undefined && fake.steps === undefined) snap.steps = fake.paces;
    show(level, snap, !!(fake && fake.flawless), { preview: true });
  }
  try {
    window.debugLedger = debugLedger;
    if (window.parent && window.parent !== window) window.parent.debugLedger = debugLedger;
  } catch (e) { /* cross-origin parent: standalone only */ }

  return { isChapterEnd, show, compose, debugLedger };
})();
