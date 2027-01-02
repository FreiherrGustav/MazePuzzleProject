# Changelog — Echo trials

- The anvil is drawn again in XXXVIII and XXXIX.
- In the echo trials the fast track plays through once it starts, deaths or not, then rests for three minutes.
- Chamber of Echoes: no plate-to-door lines, no orb or blue glow at the first room's door.
- A fifth Waiting Room, "the Waltz" (`index.html?return=5`, `waltz.js`). Not yet linked into the chapters.
- The red alarm death (levels 13-15, 17, 26) has a new animation: `shared/squish.js`.
- No chapter break after level 1 any more: the first chapter runs from 1 to 7.
- Winning level 1 now shows its old closing line on its own, as an introduction to the ledger.
- Trials XXXIII–XL added to the game: the echo levels, listed on the hub and chained with "Next Trial".
- Retired the hidden "Ask the Other Statue" level and three echo prototypes (notes kept in DESIGN.md).
- The verdict ending moved to Trial XL; two of its lines were reworded, and level 32 lost its duplicate closing line.
- Stats: 40 levels, chapter end added at 40, tiger deaths in trials XXXV–XXXVII now counted.
- New art: anvil, iron gate, lock signs, plates, bells, floor damage, ladder, bones. Gates slide, swords swing.

# Changelog — The Weighing overhaul

## Phase 1 — data fixes
- `shared/stats.js` rewritten. Storage is now `sf_stats_v2`; `sf_stats_v1` is read once and migrated, never deleted or modified. Migration: deaths kept (filed under cause `other`), v1 frame-"steps" converted to paces (frames / 60 * 230 px/s / 80 px), completed levels and flawless count carried over.
- **Paces** replace steps: accumulated player displacement (80 px = 1 pace) while a move input is held. Refresh-rate independent; pressing against a wall adds nothing. `steps` remains in the snapshot as an alias of `paces`.
- **Death cause** per death, counted in `deathsByCause` (tiger, minotaur, fall, crush, trap, skull, melt, fakeExit, other), plus `tigerKills` and `minotaurKills`. Read from the level's own `state.phase` at `noteDeath()` time, so no level file changed. One-line hook added to `shared/tiger-trap.js` (`Stats.recordTigerCatch()`).
- **Per-level data** (`perLevel[n]`): visits, deaths, completions, flawless, persisted `attemptDeaths`, seconds, idleSeconds, bestSeconds. "Flawless" now survives reloads (attempt deaths clear only on a win).
- New totals: highestLevel, bonusReached, shortcuts (first arrival at a level with an earlier one uncompleted), replays, idleSeconds, totalSeconds.
- Fixed: level 33 no longer inflates "levels completed" (was 33 of 32).
- `Stats.pl(n, one, many)` pluralisation helper; used in `lore-passages.js` and `gameplay-fragments.js` ("1 time", "1 offering", "1 pace", "one clean passage", "1 trial lies").
- `debugLedger(level, fakeStats)` (in `lore-passages.js`), also exposed on the shell's top window.
- Unchanged by design: level 28's "He has not caught you" — the Minotaur is non-lethal in all levels (see AUDIT.md).

## Phase 2 — line engine
- All ledger text moved to **shared/lore-lines.js** (46 entries): `{id, kind, slot, order, chapters, tags, when(s), weight, quiet, n, m, text}`. Header of that file documents every field, placeholder and derived key. Loaded on every level page via tools/levels.json (`lore-lines`, before `lore-passages`).
- Placeholders: `{n}`, `{m}`, `{anyKey}` (orange numbers) and `{pl:key|one|many}`. A placeholder with no numeric value renders empty and logs one console warning.
- **Selection** (`LorePassages.compose`): matching opening anchors, then N reactive lines (2 for levels 1/12/28, 3 for 18/25, 4 for 32) by weight, then one wildcard "absurd measure", then closing anchors. Reactive/wildcard ids shown are remembered in `sf_lore_seen_v1` and not repeated until their pool is exhausted. `debugLedger` previews never record.
- Existing lines kept, logic fixed: the vault line is now only for structural deaths (fall/crush/trap/skull/melt/other); new cause lines for falls, crushes, fake exit and tiger kills; level 28 "He has not caught you" now only after the Minotaur has actually spoken and has 0 kills; "offerings" line plural-aware.
- Seed lines added (all eight). "Doors regarded/trusted" uses level pages entered vs distinct levels completed. "Only {n} offerings / a clerk" fires when earlier levels were never completed (weight 6, so it usually wins when true).
- Marked `TODO(category)` slots in the file: deaths, tiger, minotaur, paces, flawless, time, doors/returns, wildcard.

## Phase 3 — new appearances
- **Micro-entries** (`LoreLines.MICRO`, shown by `shared/lore-passages.js`): one dim italic line at the foot of the canvas, 0.5s in / 3.2s hold / 0.9s out, `pointer-events:none`, z-index below the full passage, held back while a passage is up or the tab is hidden, queue of at most two. First-time only (`sf_micro_seen_v1`): first death, first of each death cause, first tiger, first Minotaur, and the 3rd / 7th / 13th death. Fed by a new `Stats.on(fn)` event feed. Preview with `debugMicro("micro.death.7")`.
- **Level 33 verdict**: the win now shows the same passage engine in "verdict" form -- `engine-core.js` asks `LorePassages.isChapterEnd()` (which now includes 33). Anchors that name 33; lines stay on screen (no fade-out); a table of true figures (`LoreLines.LEDGER_ROWS`); a quiet **copy ledger** button (clipboard API with a textarea fallback; clicking or pressing keys on it does not dismiss the screen); tall content scrolls. `*` anchors no longer apply to level 33.
- **Miscount**: `LoreLines.CONFIG.miscount.enabled`, **default false**. When on, about 1 in 12 numbers (value >= 5, reactive/wildcard lines only) is off by 1-3, at most once per appearance, and the next appearance opens with a correction line. Never applies to the opening line, the ledger table, the copied ledger, or the verdict.
- `LoreLines.CONFIG` now also holds `reactiveCount` (per level) and micro timings.

## Final note — unverified items and assumptions
Unverified:
- The overlay and micro-entry **timing and look at full size in a visible window**. My browser pane throttles animation, so I checked structure, text and layout in screenshots, not the exact feel of the fades.
- **Clipboard**: a real click reported "copied" and the verdict stayed up, but my tooling cannot read the clipboard back, so I did not see the pasted text. The text builder itself (`LorePassages.ledgerText`) was checked directly.
- Death-cause attribution in real play for every level (see Phase 1), and micro-entries triggered by real tiger / Minotaur events in a full play-through (the event feed was tested by calling the recorders).
- Other browsers; touch devices (the copy button is a normal button).
Assumptions:
- Micro-entries show only the first matching unseen entry per event (a first-time cause on the 3rd death shows the milestone, not both).
- A "visit" is a level page load; "doors regarded / trusted" = visits vs distinct levels completed.
- Players migrated from v1 will see the first-time micro-entries for death causes (their causes were not recorded), but not "first death" or "first tiger".
- Level 33 counts as a visit and a win but is excluded from "offerings".
- All new text is a draft written in the brief's voice and needs your edit.
