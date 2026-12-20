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
