"use strict";
// The full-screen "lore interruption" shown at the end of each chapter --
// styled after a provided mockup (dark void, serif prose, orange-accented
// numbers, quiet dim asides), built from shared/stats.js's own lifetime
// counters. Never explains who is counting or why; the unstated idea is
// that the player is being tallied by some unseen authority (fates, gods,
// bureaucrats -- left deliberately open). Not self-initializing: exposes
// {isChapterEnd, show} for shared/engine-core.js's own win-panel observer
// to call at the right moment.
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

  // One hand-written passage per chapter ending, each built from whatever
  // of the snapshot's numbers are actually meaningful yet -- a stat still
  // at 0 this early (e.g. no tiger before level 13) is simply left out of
  // that passage rather than printed as an awkward zero. The final
  // passage (level 32, end of the normal progression) reads more
  // conclusive than the rest on purpose.
  //
  // Voice: the player's own numbers, read back as entries in a ledger kept
  // by some unseen, unnamed office -- Greek fate crossed with Kafkaesque
  // bureaucracy, never explained, never apologized for. Every passage
  // opens on the same ritual line (offerings laid on an altar) so the
  // recurrence itself reads as the ritual -- the player is filling out the
  // same form every time, whether they notice or not. Nothing here should
  // wink at the player or the fourth wall; the dread is that no one is
  // winking back.
  function plural(n) { return n === 1 ? "" : "s"; }
  const pl = (n, one, many) => (typeof Stats !== "undefined" && Stats.pl) ? Stats.pl(n, one, many) : (n === 1 ? one : (many === undefined ? one + "s" : many));

  function openingLine(s) {
    return "The trial demands " + num(s.totalLevels) + " " + pl(s.totalLevels, "offering", "offerings") + ". You have laid " + num(s.levelsCompletedCount) + " upon the altar.";
  }

  // A small fixed library of ledger-entry lines, one per tracked stat,
  // reused verbatim (just the number changing) across every milestone that
  // shows them -- lifted close to the user's own mock-up text rather than
  // paraphrased fresh per chapter. Deliberate: the SAME boilerplate
  // recurring at every threshold, word for word except the count, reads as
  // a form being filled out again rather than prose being freshly
  // authored -- reinforcing the bureaucratic-ritual voice rather than
  // undercutting it with variety for its own sake.
  function lineDeaths(s) {
    return num(s.deaths) + " time" + plural(s.deaths) + " the subterranean vault claimed your breath. The stone opening beneath you, the invisible flame, the corridor that exists only to deceive — each was prescribed before you ever stepped into the dark.";
  }
  function lineTiger(s) {
    return "The beast of Opar has crossed your scent " + num(s.tigerEncounters) + " time" + plural(s.tigerEncounters) + ".";
  }
  function lineMinotaur(s) {
    return "The Minotaur awaits you in the deep. He speaks his ancient name " + num(s.minotaurEncounters) + " time" + plural(s.minotaurEncounters) + " now, unchanged, bound to a ritual he did not design and cannot break.";
  }
  function lineSteps(s) {
    return "You have measured " + num(s.paces) + " " + pl(s.paces, "pace", "paces") + " across the dust. The gods do not count your progress by distance, but by how many times you rise after the vault closes.";
  }
  function lineFlawless(s) {
    return num(s.flawlessCompletions) + " time" + plural(s.flawlessCompletions) + " you walked without stain. The rest of the path is still paying its debt.";
  }
  const NO_SNARE = "No snare has closed on you yet. The overseers have marked this too.";

  function buildParagraphs(levelNum, s, flawless) {
    const p = [];
    const quiet = (html) => ({ html, quiet: true });
    const plain = (html) => ({ html, quiet: false });

    if (levelNum === 1) {
      p.push(plain(openingLine(s)));
      p.push(s.deaths > 0 ? plain(lineDeaths(s)) : quiet(NO_SNARE));
      p.push(quiet("No name has been given to whoever keeps this ledger. None has been asked for."));
    } else if (levelNum === 12) {
      p.push(plain(openingLine(s)));
      if (s.paces >= 70) p.push(plain(lineSteps(s)));
      p.push(quiet("Whether the tally amuses anyone has not been disclosed. It seldom is."));
    } else if (levelNum === 18) {
      p.push(plain(openingLine(s)));
      p.push(s.deaths > 0 ? plain(lineDeaths(s)) : quiet(NO_SNARE));
      if (s.tigerEncounters > 0) p.push(plain(lineTiger(s)));
      if (s.flawlessCompletions > 0) p.push(quiet(lineFlawless(s)));
      p.push(quiet("The ledger is kept without comment, and without pause."));
    } else if (levelNum === 25) {
      p.push(plain(openingLine(s)));
      if (s.tigerEncounters > 0) p.push(plain(lineTiger(s)));
      if (s.deaths > 0) p.push(plain(lineDeaths(s)));
      if (s.paces >= 70) p.push(quiet(lineSteps(s)));
    } else if (levelNum === 28) {
      p.push(plain(openingLine(s)));
      if (s.minotaurEncounters > 0) {
        p.push(plain(lineMinotaur(s)));
        p.push(plain("He has not caught you. That was never truly the arrangement."));
      } else {
        p.push(plain("Something vast has been sharing these halls with you. It has not yet spoken its name."));
      }
      p.push(quiet("Whoever else is watching this has not said whether that disappoints them."));
    } else if (levelNum === 32) {
      p.push(plain(openingLine(s)));
      if (s.deaths > 0) p.push(plain(lineDeaths(s)));
      if (s.tigerEncounters > 0) p.push(plain(lineTiger(s)));
      if (s.minotaurEncounters > 0) p.push(plain(lineMinotaur(s)));
      if (s.paces >= 70) p.push(plain(lineSteps(s)));
      if (s.flawlessCompletions > 0) p.push(quiet(lineFlawless(s)));
      p.push(quiet("Whoever has been counting has not said whether the counting is finished."));
    }

    return p;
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
  function show(levelNum, snapshot, flawless) {
    const app = document.getElementById("app");
    if (!app) return;
    injectStyle();

    const paragraphs = buildParagraphs(levelNum, snapshot, flawless);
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
    show(level, snap, !!(fake && fake.flawless));
  }
  try {
    window.debugLedger = debugLedger;
    if (window.parent && window.parent !== window) window.parent.debugLedger = debugLedger;
  } catch (e) { /* cross-origin parent: standalone only */ }

  return { isChapterEnd, show, debugLedger };
})();
