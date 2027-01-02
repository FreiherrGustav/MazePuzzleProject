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
  const CHAPTER_ENDS = [7, 12, 18, 25, 28, 32, 40];
  // The last level gets the "verdict" version of the same passage.
  const VERDICT_LEVEL = 40;
  // Winning this level shows one line introducing the ledger; no chapter ends here.
  const INTRO_LEVEL = 1;

  function isChapterEnd(levelNum) {
    return CHAPTER_ENDS.indexOf(levelNum) !== -1 || levelNum === VERDICT_LEVEL;
  }

  function hasPassage(levelNum) { return levelNum === INTRO_LEVEL || isChapterEnd(levelNum); }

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
  const MISCOUNT_KEY = "sf_lore_miscount_v1";
  const FALLBACK_REACTIVE_COUNT = 2;

  function cfg() { return (typeof LoreLines !== "undefined" && LoreLines.CONFIG) || {}; }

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
  function warn(entry, token) {
    const k = entry.id + token;
    if (warned[k] || typeof console === "undefined") return;
    warned[k] = true;
    console.warn("[lore] " + entry.id + ": placeholder " + token + " has no numeric value");
  }

  // Deliberate miscount (CONFIG.miscount, default OFF): maybe returns a
  // slightly wrong figure for an entry's {n}; `mc.found` collects it.
  function maybeMiscount(entry, truth, mc) {
    if (!mc || !mc.enabled || entry.kind === "anchor" || !Number.isFinite(truth) || truth < mc.minValue) return truth;
    if (mc.rng() >= mc.chance) return truth;
    const off = 1 + Math.floor(mc.rng() * mc.maxOffset);
    const shown = mc.rng() < 0.5 ? truth + off : Math.max(1, truth - off);
    if (shown === truth) return truth;
    mc.found = { shown, truth };
    return shown;
  }

  // Renders one entry's text. {n}/{m}/{key} -> number (orange span, or plain
  // text when `plain`); {pl:key|one|many} -> the right word for that value.
  function format(entry, s, mc, plain) {
    const render = (v) => (plain ? v.toLocaleString() : num(v));
    const nTruth = val(entry.n, s);
    const nShown = maybeMiscount(entry, nTruth, mc);
    const lookup = (k) => (k === "n" ? nShown : k === "m" ? val(entry.m, s) : s[k]);
    return entry.text.replace(/\{(\w+)(?::([^}]*))?\}/g, (whole, key, rest) => {
      if (key === "pl") {
        const parts = (rest || "").split("|");
        const v = lookup(parts[0]);
        if (!Number.isFinite(v)) { warn(entry, whole); return ""; }
        return v === 1 ? parts[1] : parts[2];
      }
      const v = lookup(key);
      if (!Number.isFinite(v)) { warn(entry, whole); return ""; }
      return render(v);
    });
  }

  function applies(entry, levelNum, s) {
    // "*" means every chapter end -- the verdict (the last level) takes only anchors that name it.
    if (entry.chapters === "*" && entry.kind === "anchor" && levelNum === VERDICT_LEVEL) return false;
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

  function loadMiscount() {
    try { return JSON.parse(localStorage.getItem(MISCOUNT_KEY)); } catch (e) { return null; }
  }

  // Returns [{id, html, quiet}]. opts: {preview (remember nothing), rng,
  // miscount (override CONFIG.miscount.enabled)}
  function compose(levelNum, snapshot, opts) {
    opts = opts || {};
    if (typeof LoreLines === "undefined") return [];
    const rng = opts.rng || Math.random;
    const C = cfg();
    const s = Object.assign({}, snapshot, LoreLines.derive(snapshot));
    const eligible = LoreLines.LINES.filter((e) => applies(e, levelNum, s));
    const anchors = (slot) => eligible
      .filter((e) => e.kind === "anchor" && (e.slot || "open") === slot)
      .sort((a, b) => (a.order || 0) - (b.order || 0));
    // The introduction is that one line: no reactive or wildcard lines, no miscount.
    if (levelNum === INTRO_LEVEL) {
      return anchors("open").filter((e) => e.chapters !== "*").map((e) => ({ id: e.id, html: format(e, s, null), quiet: !!e.quiet }));
    }
    const seen = loadSeen();
    const count = (C.reactiveCount && C.reactiveCount[levelNum]) || FALLBACK_REACTIVE_COUNT;
    const reactive = draw(eligible.filter((e) => e.kind === "reactive"), count, seen, rng);
    const wild = draw(eligible.filter((e) => e.kind === "wildcard"), 1, seen, rng);
    const entries = [].concat(anchors("open"), reactive, wild, anchors("close"));

    // Miscount: never on the verdict screen. One miscount per appearance at most.
    const mcCfg = C.miscount || {};
    const mcOn = (opts.miscount !== undefined ? !!opts.miscount : !!mcCfg.enabled) && levelNum !== VERDICT_LEVEL;
    const mc = mcOn ? { enabled: true, rng, chance: mcCfg.chance || 1 / 12, minValue: mcCfg.minValue || 5, maxOffset: mcCfg.maxOffset || 3, found: null } : null;

    const out = [];
    let pendingNew = null;
    entries.forEach((e) => {
      const keep = mc && mc.found; // already used this appearance's one miscount
      const html = format(e, s, keep ? null : mc);
      if (mc && mc.found && !pendingNew) pendingNew = mc.found;
      if (html) out.push({ id: e.id, html, quiet: !!e.quiet });
    });

    // A correction owed from an EARLIER appearance goes right after the opening.
    if (mcOn && !opts.preview) {
      const owed = loadMiscount();
      if (owed && Number.isFinite(owed.shown) && mcCfg.correction) {
        const text = mcCfg.correction.replace(/\{shown\}/g, num(owed.shown)).replace(/\{truth\}/g, num(owed.truth));
        const at = Math.min(anchors("open").length, out.length);
        out.splice(at, 0, { id: "correction", html: text, quiet: false });
      }
    }

    if (!opts.preview) {
      const picked = reactive.concat(wild).map((e) => e.id);
      saveSeen(seen.filter((id) => picked.indexOf(id) === -1).concat(picked));
      if (mcOn) {
        try {
          if (pendingNew) localStorage.setItem(MISCOUNT_KEY, JSON.stringify(pendingNew));
          else localStorage.removeItem(MISCOUNT_KEY);
        } catch (e) { /* cosmetic */ }
      }
    }
    return out;
  }

  // The verdict's table and the "copy ledger" text. TRUE figures only.
  function ledgerRows(snapshot) {
    if (typeof LoreLines === "undefined" || !LoreLines.LEDGER_ROWS) return [];
    const s = Object.assign({}, snapshot, LoreLines.derive(snapshot));
    const rows = [];
    LoreLines.LEDGER_ROWS.forEach((r, i) => {
      if (r.when) { try { if (!r.when(s)) return; } catch (e) { return; } }
      const entry = { id: "ledger.row" + i, kind: "ledger", text: r.text, n: r.n, m: r.m };
      rows.push({
        label: r.label,
        html: format(entry, s, null, false),
        plain: format(entry, s, null, true),
      });
    });
    return rows;
  }

  function stripTags(html) { return html.replace(/<[^>]+>/g, ""); }

  function ledgerText(snapshot, paragraphs) {
    const lines = ["THE WEIGHING — LEDGER", ""];
    ledgerRows(snapshot).forEach((r) => lines.push(r.label + ": " + r.plain));
    if (paragraphs && paragraphs.length) {
      lines.push("");
      paragraphs.forEach((p) => lines.push(stripTags(p.html)));
    }
    return lines.join("\n");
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
      /* Final verdict: tall content scrolls instead of clipping; paragraphs stay once shown. */
      .lore-overlay.lore-verdict { overflow-y: auto; align-items: flex-start; padding: 6vh 6vw; }
      .lore-verdict .lore-passage { margin: auto; max-width: 520px; font-size: 1rem; line-height: 1.65; }
      .lore-verdict .lore-passage p { margin-bottom: 1.1rem; }
      @keyframes lore-p-in { 0% { opacity: 0; transform: translateY(9px); } 100% { opacity: 1; transform: translateY(0); } }
      .lore-ledger {
        margin-top: 1.6rem; padding-top: 1.1rem; border-top: 1px solid rgba(114,111,124,0.35);
        font-size: 0.86rem; line-height: 1.9; opacity: 0;
      }
      .lore-ledger-row { display: flex; justify-content: space-between; gap: 1.5rem; }
      .lore-ledger-row > span:first-child { color: #726f7c; }
      .lore-copy {
        margin-top: 1.3rem; background: none; border: 1px solid rgba(114,111,124,0.5); color: #9a96a3;
        font: italic 0.8rem Georgia, serif; letter-spacing: 0.04em; padding: 0.45rem 1.1rem;
        cursor: pointer; opacity: 0;
      }
      .lore-copy:hover, .lore-copy:focus-visible { color: #cbc7bd; border-color: #9a96a3; outline: none; }
      .lore-continue {
        margin-top: 2.2rem; color: #726f7c; opacity: 0.5;
        font: italic 0.78rem Georgia, serif; letter-spacing: 0.04em;
        opacity: 0; transition: opacity 0.9s ease;
      }
      .lore-passage.lore-p-visible .lore-continue { opacity: 0.5; }
    `;
    document.head.appendChild(style);
  }

  // Clipboard with a fallback for contexts where navigator.clipboard is
  // unavailable (insecure origin, iframe without permission).
  function copyText(text) {
    const fallback = () => {
      try {
        const ta = document.createElement("textarea");
        ta.value = text; ta.setAttribute("readonly", "");
        ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
        document.body.appendChild(ta); ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        return ok;
      } catch (e) { return false; }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(() => true, () => fallback());
    }
    return Promise.resolve(fallback());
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

    const verdict = levelNum === VERDICT_LEVEL;
    const overlay = document.createElement("div");
    overlay.className = "lore-overlay" + (verdict ? " lore-verdict" : "");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-label", "A passage");

    const passage = document.createElement("div");
    passage.className = "lore-passage";

    const mark = document.createElement("div");
    mark.className = "lore-mark";
    mark.textContent = levelNum === INTRO_LEVEL ? "· The Ledger ·" : "· The Weighing ·";
    passage.appendChild(mark);

    // Each paragraph runs its own fade-in -> hold -> fade-out cycle (see
    // the "lore-p-cycle" keyframes in injectStyle above), started at a
    // staggered offset so they read top-to-bottom rather than all at once.
    // A single "animation" assignment drives the whole arc -- no separate
    // exit step needed, the cycle fades itself back out on its own.
    const FADE_IN_SEC = 2, HOLD_SEC = 5, FADE_OUT_SEC = 2;
    const CYCLE_SEC = FADE_IN_SEC + HOLD_SEC + FADE_OUT_SEC;
    const STAGGER_SEC = verdict ? 1.6 : 2; // gap between one paragraph's start and the next's
    paragraphs.forEach((para, i) => {
      const el = document.createElement("p");
      if (para.quiet) el.className = "lore-quiet";
      el.innerHTML = para.html;
      el.style.animation = verdict
        ? "lore-p-in 1.6s ease-out " + (i * STAGGER_SEC) + "s 1 both" // verdict: lines stay
        : "lore-p-cycle " + CYCLE_SEC + "s ease-in-out " + (i * STAGGER_SEC) + "s 1 both";
      passage.appendChild(el);
    });

    // The continue prompt fades in once (ordinary transition, not the
    // fade-out cycle above -- it's the one thing on screen that should
    // stay put) right as the last paragraph finishes its own fade-in, and
    // never disappears on its own; only dismissing the whole passage takes
    // it away.
    let verdictExtra = 0;
    if (verdict) {
      const rows = ledgerRows(snapshot);
      const tableDelay = paragraphs.length * STAGGER_SEC + 0.6;
      if (rows.length) {
        const table = document.createElement("div");
        table.className = "lore-ledger";
        rows.forEach((r) => {
          const row = document.createElement("div");
          row.className = "lore-ledger-row";
          const a = document.createElement("span"); a.textContent = r.label;
          const b = document.createElement("span"); b.innerHTML = r.html;
          row.appendChild(a); row.appendChild(b); table.appendChild(row);
        });
        table.style.animation = "lore-p-in 1.6s ease-out " + tableDelay + "s 1 both";
        passage.appendChild(table);
      }
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "lore-copy";
      copyBtn.textContent = "copy ledger";
      copyBtn.style.animation = "lore-p-in 1.2s ease-out " + (tableDelay + 1.2) + "s 1 both";
      copyBtn.addEventListener("click", (ev) => {
        ev.stopPropagation(); // a click here must not dismiss the verdict
        copyText(ledgerText(snapshot, paragraphs)).then((ok) => {
          copyBtn.textContent = ok ? "copied" : "copy failed";
          setTimeout(() => { copyBtn.textContent = "copy ledger"; }, 2200);
        });
      });
      copyBtn.addEventListener("keydown", (ev) => { ev.stopPropagation(); }); // Enter/Space on the button must not dismiss either
      passage.appendChild(copyBtn);
      verdictExtra = tableDelay + 1.2;
    }

    const continueLine = document.createElement("div");
    continueLine.className = "lore-continue";
    continueLine.textContent = "(click, or press any key, to continue)";
    continueLine.style.transitionDelay = (verdict ? verdictExtra + 1 : Math.max(0, paragraphs.length - 1) * STAGGER_SEC + FADE_IN_SEC) + "s";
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

  // ---------------------------------------------------------------------
  // MICRO-ENTRIES. A single dim line near the foot of the play area when a
  // first-time event happens (see LoreLines.MICRO). pointer-events:none, so
  // it can never take input; short fade; held back while a full passage is
  // up; at most two wait in the queue. Each id is shown once per player
  // (sf_micro_seen_v1).
  // ---------------------------------------------------------------------
  const MICRO_SEEN_KEY = "sf_micro_seen_v1";
  const microQueue = [];
  let microBusy = false;

  function microSeen() {
    try { const a = JSON.parse(localStorage.getItem(MICRO_SEEN_KEY)); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }

  function microEl(app) {
    let el = document.getElementById("lore-micro");
    if (el) return el;
    el = document.createElement("div");
    el.id = "lore-micro";
    el.setAttribute("aria-hidden", "true");
    el.style.cssText = [
      "position:absolute", "left:50%", "transform:translateX(-50%)",
      "max-width:70%", "text-align:center", "z-index:41", "pointer-events:none",
      "font:italic 13px/1.5 Georgia, 'Times New Roman', serif",
      "color:rgba(255,255,255,0.34)", "text-shadow:0 1px 3px rgba(0,0,0,0.6)",
      "letter-spacing:0.01em", "user-select:none", "opacity:0",
    ].join(";");
    app.appendChild(el);
    return el;
  }

  function microNext() {
    if (microBusy || !microQueue.length) return;
    const app = document.getElementById("app");
    const C = (cfg().micro) || {};
    if (!app) { microQueue.length = 0; return; }
    if (document.querySelector(".lore-overlay") || document.hidden) {
      setTimeout(microNext, 1500); // wait out a full passage / a hidden tab
      return;
    }
    microBusy = true;
    const text = microQueue.shift();
    const el = microEl(app);
    const canvas = document.getElementById("game");
    const appRect = app.getBoundingClientRect();
    const cRect = canvas ? canvas.getBoundingClientRect() : null;
    el.style.top = ""; el.style.bottom = "";
    if (cRect) el.style.bottom = Math.max(4, appRect.bottom - cRect.bottom + 16) + "px";
    else el.style.bottom = "18px";
    el.textContent = text;
    const fin = C.fadeInMs || 500, hold = C.holdMs || 3200, fout = C.fadeOutMs || 900;
    el.style.transition = "opacity " + fin + "ms ease";
    requestAnimationFrame(() => requestAnimationFrame(() => {
      el.style.opacity = "1";
      setTimeout(() => {
        el.style.transition = "opacity " + fout + "ms ease";
        el.style.opacity = "0";
        setTimeout(() => { microBusy = false; microNext(); }, fout + 300);
      }, fin + hold);
    }));
  }

  function onStatsEvent(ev) {
    const C = cfg().micro;
    if (!C || !C.enabled || typeof LoreLines === "undefined" || !LoreLines.MICRO) return;
    const seen = microSeen();
    const hit = LoreLines.MICRO.find((m) => m.event === ev.type && seen.indexOf(m.id) === -1 && (() => { try { return m.when(ev); } catch (e) { return false; } })());
    if (!hit) return;
    seen.push(hit.id);
    try { localStorage.setItem(MICRO_SEEN_KEY, JSON.stringify(seen)); } catch (e) { /* cosmetic */ }
    if (microQueue.length < 2) microQueue.push(hit.text);
    microNext();
  }
  try { if (typeof Stats !== "undefined" && Stats.on) Stats.on(onStatsEvent); } catch (e) { /* never break a level */ }

  // Preview a micro-entry by id: debugMicro("micro.death.7")
  function debugMicro(id) {
    const m = (LoreLines.MICRO || []).find((x) => x.id === id);
    if (!m) return;
    microQueue.push(m.text);
    microNext();
  }
  try {
    window.debugMicro = debugMicro;
    if (window.parent && window.parent !== window) window.parent.debugMicro = debugMicro;
  } catch (e) { /* standalone only */ }

  // Preview helper: debugLedger(level, fakeStats) renders any chapter's
  // passage with the real snapshot overridden by fakeStats, e.g.
  //   debugLedger(18, { deaths: 1, tigerEncounters: 3, paces: 4200 })
  // Works on any level page (it mounts into #app). Inside the play.html
  // shell it is also exposed on the top window, so the console works there.
  function debugLedger(level, fake, opts) {
    document.querySelectorAll(".lore-overlay").forEach((el) => el.remove());
    const snap = Object.assign({}, Stats.getSnapshot(), fake || {});
    if (fake && fake.paces !== undefined && fake.steps === undefined) snap.steps = fake.paces;
    show(level, snap, !!(fake && fake.flawless), Object.assign({ preview: true }, opts || {}));
  }
  try {
    window.debugLedger = debugLedger;
    if (window.parent && window.parent !== window) window.parent.debugLedger = debugLedger;
  } catch (e) { /* cross-origin parent: standalone only */ }

  return { isChapterEnd, hasPassage, show, compose, ledgerText, ledgerRows, debugLedger, debugMicro };
})();
