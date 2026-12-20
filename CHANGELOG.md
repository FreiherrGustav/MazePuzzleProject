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
