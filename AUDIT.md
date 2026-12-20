# The Weighing — audit (Phase 0)

Method: code read of every file that touches the ledger, plus a live run of
`level18` (standalone mode, local dev server) to confirm that `Stats`, the
`state` global and localStorage behave as the code suggests. Nothing here was
checked by a full human-style play-through.

## Where the ledger lives

| Piece | File |
|---|---|
| Counters, localStorage `sf_stats_v1` | `shared/stats.js` |
| Overlay text + rendering | `shared/lore-passages.js` |
| Trigger (win-panel MutationObserver) | `shared/engine-core.js` ~1145 |
| Death hook | `shared/music.js` `noteDeath()` (also the shell-mode wrapper at line 46) |
| Tiger encounter hook | `shared/tiger-trap.js` ~172 (fires on wake) |
| Minotaur encounter hook | `shared/minotaur.js` ~480 (fires when it "notices") |
| Step hook | `shared/engine-core.js` `getMoveVec()` ~151 |
| In-level one-liners | `shared/gameplay-fragments.js` ~60 |

The root `index.html` (opening sequence / waiting rooms) does **not** load
`stats.js`, so nothing is tracked there. Every `levelN/index.html` does.

## Reported problems — confirmed or corrected

1. **Steps = frames. CONFIRMED.** `recordStepTick` adds 1 per call while a
   move key is held, and `getMoveVec()` is called once per frame. 60 Hz and
   144 Hz players get different numbers for the same walk. The 200-step
   threshold is crossed after about 3 seconds of walking. Also: the unsaved
   remainder (up to 59 ticks) is lost on page unload.
2. **Deaths line is fixed text. CONFIRMED.** `lineDeaths` always says
   "subterranean vault ... stone opening ... invisible flame ... corridor",
   whatever killed the player. No cause is recorded anywhere.
3. **Level 28 "He has not caught you". CORRECTED.** The Minotaur is
   non-lethal by design (`shared/minotaur.js` header; charging only crashes it
   into walls; no level routes a Minotaur contact into a death phase). So the
   line is accurate rather than hardcoded-wrong. A `minotaurKills` counter will
   exist as requested, but will read 0 unless a level is later changed to let
   it kill. What *is* wrong: the line is attached to nothing; it appears
   whether or not the player had any death.
4. **"Flawless" resets on load. CONFIRMED, plus two more faults.**
   `deathsThisAttempt` is a module variable, so a reload mid-level forgives
   earlier deaths. Also `flawlessCompletions` increments on every win, replays
   included (my test profile read 35 flawless clears out of 33 levels), so it
   is not a count of distinct levels.
5. **Offerings are this-browser-only. CONFIRMED, plus a new bug.** Jumping to
   level 18 and winning shows "1 of 32". New bug: `levelsCompleted` includes
   level 33 (the hidden bonus), so a full clear reads **33 of 32**. The
   in-level fragment prints the same overshoot.
6. **Pluralisation. CONFIRMED for `gameplay-fragments.js`.** "died ... 1
   times", "crossed your path 1 times", "noticed you 1 times", "Not one of
   your 1 clean passages". `lore-passages.js` already pluralises the "time(s)"
   lines but not "offerings" or "steps" ("laid 1 upon the altar" with no noun
   to agree).
7. **Six appearances, identical every replay. CONFIRMED.** Text is chosen
   purely by level number and whichever stat > 0 conditions apply. Nothing is
   remembered between appearances.

## Other findings

- **`fired` is per page load.** The overlay shows once per load of a level
  page. "Play again" restarts in place (or reloads); a reload shows the same
  text again. Dismissing records nothing.
- **Reload mid-level:** deaths so far persist in the lifetime counter, but the
  "this attempt" counter is lost (see 4).
- **Direct jump** (levels menu, or URL): nothing is recorded about it. The
  ledger cannot tell a player who arrived by skipping from one who played
  through.
- **Tiger encounters count every wake**, so one level with three deaths
  counts three. That is intentional per the code comment, kept as is.
- **Minotaur encounters** count whenever a Minotaur instance flips to
  "noticed". If a level rebuilds its Minotaur on respawn the same room can
  count again. Not changed; noted.
- **Level 1's one death** (falling for the fake exit) calls `noteDeath()` at
  the end of the deflate sequence. It is the only level-1 failure.
- **All levels** have `state.player`, and `state.phase` is `eaten` / `falling`
  / `squishing` / `dying` / `skullTrap` / `melting` at the moment `noteDeath()`
  runs. That is what makes cause detection possible without touching any
  level's `game.js`.
- **Test profile pollution:** the localhost profile I used contained
  `levelsCompleted` for all 33 levels from earlier automated testing. This
  affects only the dev browser's localStorage.

## What I could not verify

- Behaviour in non-Chromium browsers.
- Real play of every death type in every level (the cause mapping is derived
  from phase names in code and spot-checked in the browser; see CHANGELOG).
