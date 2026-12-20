"use strict";
// THE LINE BANK for "The Weighing" (shared/lore-passages.js is the engine).
// Plain data -- edit freely; no other file needs to change when you add,
// reword or remove a line.
//
// ENTRY FIELDS
//   id        unique string. Used to remember what has been shown.
//   kind      "anchor"   always shown when its chapter and when() match
//             "reactive" a few are drawn per appearance from those whose when() is true
//             "wildcard" exactly one "absurd measure" is drawn per appearance
//   slot      anchors only: "open" (top) or "close" (bottom). Default "open".
//   order     anchors only: sort within a slot, lowest first. Default 0.
//   chapters  "*" (every chapter end) or an array of level numbers,
//             e.g. [1, 12, 18, 25, 28, 32].
//   tags      free-form category labels, for your own filtering/searching.
//   when(s)   optional. Returns true if the line is eligible. `s` is the
//             stats snapshot plus the derived values listed below.
//   weight    relative draw chance within its pool. Default 1.
//   quiet     true = dim italic. Default false.
//   n, m      what {n} and {m} mean in the text: a key of `s`, or a function(s).
//   text      the line. Placeholders:
//               {n} {m}              the entry's n / m, rendered as an orange number
//               {key}                any snapshot/derived key, same rendering
//               {pl:n|time|times}    singular if that value is 1, else plural.
//                                    The key before | is n, m or any snapshot key.
//
// SNAPSHOT KEYS (see Stats.getSnapshot in shared/stats.js)
//   deaths, deathsByCause{tiger,minotaur,fall,crush,trap,skull,melt,fakeExit,other},
//   tigerKills, minotaurKills, tigerEncounters, minotaurEncounters, paces,
//   levelsCompletedCount, totalLevels, flawlessCompletions, flawlessLevelCount,
//   highestLevel, shortcuts, replays, idleSeconds, totalSeconds, level,
//   thisLevel{visits,deaths,completions,flawless,seconds,idleSeconds,...},
//   perLevel{...}
// DERIVED KEYS (added by LoreLines.derive below)
//   structuralDeaths  deaths from traps/falls/crushes/etc (everything but tiger/minotaur/fakeExit)
//   minutesIdle, minutesTotal, minutesThisLevel   whole minutes, rounded
//   visitsTotal       level pages entered, lifetime        completionsTotal  distinct levels completed
//   priorOfferings    offerings laid BEFORE the level just won
//   skipped           earlier levels never completed before this one
//
// VOICE: deadpan, ritual, bureaucratic-mythic. Never explain a measure.
// The arbiter never names itself and never says who is watching. Often
// notes that something "has not been disclosed". No exclamation marks, no
// modern idioms, no encouragement. Short sentences. Humour is solemnity
// applied to trivia.

const LoreLines = (() => {
  function sum(o, keys) { return keys.reduce((a, k) => a + ((o && o[k]) || 0), 0); }

  function derive(s) {
    const per = s.perLevel || {};
    let visits = 0, completed = 0;
    Object.keys(per).forEach((k) => { visits += per[k].visits || 0; if ((per[k].completions || 0) > 0) completed += 1; });
    const justWon = s.level >= 1 && s.level <= s.totalLevels ? 1 : 0;
    const prior = Math.max(0, s.levelsCompletedCount - justWon);
    return {
      structuralDeaths: sum(s.deathsByCause, ["fall", "crush", "trap", "skull", "melt", "other"]),
      minutesIdle: Math.round((s.idleSeconds || 0) / 60),
      minutesTotal: Math.round((s.totalSeconds || 0) / 60),
      minutesThisLevel: Math.round(((s.thisLevel && s.thisLevel.seconds) || 0) / 60),
      visitsTotal: visits,
      completionsTotal: completed,
      priorOfferings: prior,
      skipped: Math.max(0, (s.level - 1) - prior),
    };
  }

  const cause = (k) => (s) => (s.deathsByCause && s.deathsByCause[k]) || 0;

  const LINES = [
    // ======================================================================
    // ANCHORS -- OPENING. The same ritual line every time, on purpose.
    // ======================================================================
    { id: "open.offerings", kind: "anchor", slot: "open", chapters: "*", tags: ["opening", "offerings"],
      text: "The trial demands {totalLevels} {pl:totalLevels|offering|offerings}. You have laid {levelsCompletedCount} upon the altar." },

    // ======================================================================
    // ANCHORS -- CLOSING. One per chapter end (the old per-chapter codas).
    // ======================================================================
    { id: "close.1", kind: "anchor", slot: "close", chapters: [1], quiet: true, tags: ["closing"],
      text: "No name has been given to whoever keeps this ledger. None has been asked for." },
    { id: "close.12", kind: "anchor", slot: "close", chapters: [12], quiet: true, tags: ["closing"],
      text: "Whether the tally amuses anyone has not been disclosed. It seldom is." },
    { id: "close.18", kind: "anchor", slot: "close", chapters: [18], quiet: true, tags: ["closing"],
      text: "The ledger is kept without comment, and without pause." },
    { id: "close.25", kind: "anchor", slot: "close", chapters: [25], quiet: true, tags: ["closing"],
      text: "The entries were read aloud to an empty room. The room raised no objection." },
    { id: "close.28", kind: "anchor", slot: "close", chapters: [28], quiet: true, tags: ["closing"],
      text: "Whoever else is watching this has not said whether that disappoints them." },
    { id: "close.32", kind: "anchor", slot: "close", order: 1, chapters: [32], quiet: true, tags: ["closing"],
      text: "Whoever has been counting has not said whether the counting is finished." },
    { id: "close.32.final", kind: "anchor", slot: "close", order: 2, chapters: [32], tags: ["closing", "verdict"],
      text: "The weighing is complete. You will be informed. You will not be informed." },

    // ======================================================================
    // ANCHORS -- CHAPTER 28 (the Minotaur chapter). Fixed logic: the
    // Minotaur is non-lethal in every level, so "has not caught you" is a
    // true statement, and it is only said once he has actually spoken.
    // ======================================================================
    { id: "min.met", kind: "anchor", slot: "open", order: 1, chapters: [28], tags: ["minotaur"],
      when: (s) => s.minotaurEncounters > 0, n: "minotaurEncounters",
      text: "The Minotaur awaits you in the deep. He speaks his ancient name {n} {pl:n|time|times} now, unchanged, bound to a ritual he did not design and cannot break." },
    { id: "min.notcaught", kind: "anchor", slot: "open", order: 2, chapters: [28], tags: ["minotaur"],
      when: (s) => s.minotaurEncounters > 0 && s.minotaurKills === 0,
      text: "He has not caught you. That was never truly the arrangement." },
    { id: "min.unmet", kind: "anchor", slot: "open", order: 1, chapters: [28], tags: ["minotaur"],
      when: (s) => s.minotaurEncounters === 0,
      text: "Something vast has been sharing these halls with you. It has not yet spoken its name." },

    // ======================================================================
    // REACTIVE -- DEATHS (cause-aware; each only when its own count > 0)
    // ======================================================================
    { id: "death.nosnare", kind: "reactive", chapters: "*", quiet: true, tags: ["deaths"],
      when: (s) => s.deaths === 0,
      text: "No snare has closed on you yet. The overseers have marked this too." },
    { id: "death.vault", kind: "reactive", chapters: "*", tags: ["deaths", "vault"],
      n: "structuralDeaths", when: (s) => s.structuralDeaths > 0,
      text: "{n} {pl:n|time|times} the subterranean vault claimed your breath. The stone opening beneath you, the invisible flame, the corridor that exists only to deceive — each was prescribed before you ever stepped into the dark." },
    { id: "death.fall", kind: "reactive", chapters: "*", tags: ["deaths", "fall"],
      n: cause("fall"), when: (s) => cause("fall")(s) > 0,
      text: "The floor opened beneath you {n} {pl:n|time|times}. It was not asked to. It had been told." },
    { id: "death.crush", kind: "reactive", chapters: "*", tags: ["deaths", "crush"],
      n: cause("crush"), when: (s) => cause("crush")(s) > 0,
      text: "The stone closed upon you {n} {pl:n|time|times}. It closed correctly each time." },
    { id: "death.fakeexit", kind: "reactive", chapters: "*", tags: ["deaths", "fakeexit"],
      n: cause("fakeExit"), when: (s) => cause("fakeExit")(s) > 0,
      text: "The door that only pretended to lead outward was believed {n} {pl:n|time|times}. It took no offence." },
    { id: "death.tigerkills", kind: "reactive", chapters: "*", tags: ["deaths", "tiger"],
      n: "tigerKills", when: (s) => s.tigerKills > 0,
      text: "Of those crossings, {n} ended in the beast's favour. The beast keeps no tally of its own." },
    { id: "death.first", kind: "reactive", chapters: "*", quiet: true, tags: ["deaths"],
      when: (s) => s.deaths > 0,
      text: "The first closing is always entered in a larger hand." },
    { id: "death.many", kind: "reactive", chapters: [18, 25, 28, 32], tags: ["deaths"],
      n: "deaths", when: (s) => s.deaths >= 15,
      text: "{n} closings. The ledger has begun to abbreviate." },
    { id: "death.prescribed", kind: "reactive", chapters: "*", quiet: true, tags: ["deaths", "fall"],
      when: (s) => s.structuralDeaths > 0,
      text: "The floor was prescribed. Your arrival was merely scheduled around it." },
    // TODO(deaths): 3-5 more. Ideas: a death on the same level twice; many
    // deaths on one level (perLevel); a death streak; a death in the first
    // minute of a level; deaths by skull/melt (rare causes).

    // ======================================================================
    // REACTIVE -- TIGER
    // ======================================================================
    { id: "tiger.crossed", kind: "reactive", chapters: "*", tags: ["tiger"],
      n: "tigerEncounters", when: (s) => s.tigerEncounters > 0,
      text: "The beast of Opar has crossed your scent {n} {pl:n|time|times}." },
    { id: "tiger.woken", kind: "reactive", chapters: [18, 25, 32], tags: ["tiger"],
      n: "tigerEncounters", when: (s) => s.tigerEncounters >= 3,
      text: "The beast has been woken {n} {pl:n|time|times}. No one has told it why." },
    // TODO(tiger): 2-4 more. Ideas: the beast and the player compared; the
    // beast's patience; a level where it was never met.

    // ======================================================================
    // REACTIVE -- MINOTAUR (chapter 32 only; ch 28 has its own anchors)
    // ======================================================================
    { id: "min.reactive", kind: "reactive", chapters: [32], tags: ["minotaur"],
      n: "minotaurEncounters", when: (s) => s.minotaurEncounters > 0,
      text: "The Minotaur awaits you in the deep. He speaks his ancient name {n} {pl:n|time|times} now, unchanged, bound to a ritual he did not design and cannot break." },
    // TODO(minotaur): 1-3 more for chapter 32 and 25 (levels 24-26 use him).

    // ======================================================================
    // REACTIVE -- PACES
    // ======================================================================
    { id: "paces.measured", kind: "reactive", chapters: "*", tags: ["paces"],
      n: "paces", when: (s) => s.paces >= 70,
      text: "You have measured {n} {pl:n|pace|paces} across the dust. The gods do not count your progress by distance, but by how many times you rise after the vault closes." },
    { id: "paces.far", kind: "reactive", chapters: [25, 28, 32], quiet: true, tags: ["paces"],
      n: "paces", when: (s) => s.paces >= 5000,
      text: "{n} paces. The distance to the nearest exit, by the shortest path, has not been disclosed." },
    // TODO(paces): 2-3 more. Ideas: paces per level; paces versus offerings.

    // ======================================================================
    // REACTIVE -- FLAWLESS
    // ======================================================================
    { id: "flawless.passed", kind: "reactive", chapters: "*", quiet: true, tags: ["flawless"],
      n: "flawlessCompletions", when: (s) => s.flawlessCompletions > 0,
      text: "{n} {pl:n|time|times} you walked without stain. The rest of the path is still paying its debt." },
    { id: "flawless.unack", kind: "reactive", chapters: [18, 25, 28, 32], quiet: true, tags: ["flawless"],
      n: "flawlessLevelCount", when: (s) => s.flawlessLevelCount >= 3,
      text: "{n} clean {pl:n|passage|passages} {pl:n|has|have} been entered. None has been acknowledged." },
    // TODO(flawless): 1-2 more.

    // ======================================================================
    // REACTIVE -- STILLNESS / TIME
    // ======================================================================
    { id: "idle.position", kind: "reactive", chapters: "*", tags: ["idle"],
      n: "minutesIdle", when: (s) => s.minutesIdle >= 2,
      text: "You have stood still for {n} {pl:n|minute|minutes}. This has been recorded as a position." },
    { id: "idle.hesitation", kind: "reactive", chapters: "*", quiet: true, tags: ["idle"],
      when: (s) => s.idleSeconds >= 45,
      text: "Your hesitations have been entered as thoughtful. The category is under review." },
    { id: "time.spent", kind: "reactive", chapters: [18, 25, 28, 32], quiet: true, tags: ["time"],
      n: "minutesTotal", when: (s) => s.minutesTotal >= 30,
      text: "{n} {pl:n|minute|minutes} have been spent here. They were not requested." },
    { id: "time.level", kind: "reactive", chapters: "*", tags: ["time"],
      n: "minutesThisLevel", when: (s) => s.minutesThisLevel >= 1,
      text: "This trial held you for {n} {pl:n|minute|minutes}. Its standard is not disclosed." },
    // TODO(time): 2-3 more. Ideas: fastest level; slowest level; a level
    // finished faster than a stated, undisclosed limit.

    // ======================================================================
    // REACTIVE -- DOORS / RETURNS / SHORTCUTS
    // ======================================================================
    { id: "doors.trusted", kind: "reactive", chapters: "*", tags: ["doors"],
      n: "visitsTotal", m: "completionsTotal", when: (s) => s.visitsTotal > s.completionsTotal + 1,
      text: "Doors regarded: {n}. Doors trusted: {m}. The difference has been forwarded." },
    { id: "return.before", kind: "reactive", chapters: "*", tags: ["replay"],
      when: (s) => s.thisLevel && s.thisLevel.visits > 1,
      text: "You have been here before. The ledger has been informed, and is unmoved." },
    { id: "return.many", kind: "reactive", chapters: [18, 25, 28, 32], quiet: true, tags: ["replay"],
      n: "replays", when: (s) => s.replays >= 5,
      text: "{n} returns to places already weighed. The ledger notes the preference." },
    { id: "shortcut.clerk", kind: "reactive", chapters: "*", weight: 6, tags: ["shortcut"],
      n: "priorOfferings", when: (s) => s.skipped > 0,
      text: "You came to this trial having laid only {n} {pl:n|offering|offerings}. A clerk has been sent to look into it. The clerk has not returned." },
    { id: "shortcut.threshold", kind: "reactive", chapters: [18, 25, 28, 32], quiet: true, tags: ["shortcut"],
      n: "shortcuts", when: (s) => s.shortcuts >= 2,
      text: "{n} {pl:n|threshold was|thresholds were} crossed out of order. The order has not been amended." },
    // TODO(doors/returns): 2-3 more.

    // ======================================================================
    // WILDCARD -- "absurd measures". Exactly one is drawn per appearance.
    // Keep them trivial, exact, and unexplained.
    // ======================================================================
    { id: "wild.shadow", kind: "wildcard", chapters: "*", quiet: true, tags: ["wildcard"],
      text: "Your shadow has been weighed separately. It was found to be in agreement." },
    { id: "wild.dust", kind: "wildcard", chapters: "*", quiet: true, tags: ["wildcard"],
      text: "The dust you disturbed has been returned to the ledger, by weight." },
    { id: "wild.feather", kind: "wildcard", chapters: "*", quiet: true, tags: ["wildcard"],
      n: "paces", when: (s) => s.paces >= 70,
      text: "A feather was set against pace number {n}. The feather has been dismissed." },
    { id: "wild.torches", kind: "wildcard", chapters: "*", quiet: true, tags: ["wildcard"],
      n: "minutesTotal", when: (s) => s.minutesTotal >= 5,
      text: "The torches along your route burned {n} {pl:n|minute|minutes} in your name. They were not consulted." },
    { id: "wild.bellows", kind: "wildcard", chapters: "*", quiet: true, tags: ["wildcard"],
      text: "Your breathing was measured against a bellows. The bellows has asked to be excused." },
    { id: "wild.footprints", kind: "wildcard", chapters: "*", quiet: true, tags: ["wildcard"],
      text: "Three of your footprints have been preserved. They have not been told which." },
    { id: "wild.twice", kind: "wildcard", chapters: "*", quiet: true, tags: ["wildcard"],
      n: "levelsCompletedCount", when: (s) => s.levelsCompletedCount >= 2,
      text: "One of the {n} {pl:n|offering|offerings} was weighed twice. The error has been entered as a feature of the method." },
    { id: "wild.walls", kind: "wildcard", chapters: "*", quiet: true, tags: ["wildcard"],
      text: "The walls along your route were counted by a junior office. The figure differs from the senior office's. Both stand." },
    { id: "wild.witness", kind: "wildcard", chapters: "*", quiet: true, tags: ["wildcard"],
      text: "A stone from the path has been entered as a witness. It has declined to speak." },
    { id: "wild.lamp", kind: "wildcard", chapters: "*", quiet: true, tags: ["wildcard"],
      text: "The light you were permitted has been measured. The remainder was never lit." },
    // TODO(wildcard): the biggest slot -- write 6-10 more. A measure of
    // something no one could measure, stated as settled fact.
  ];

  return { LINES, derive };
})();
