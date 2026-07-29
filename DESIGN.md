# Single Fork Prototype — Engine & Level Design Reference

A series of browser-based maze/puzzle levels. Plain HTML5 Canvas 2D + Web
Audio API, **no build step, no bundler, no external dependencies**. Every
level is `python -m http.server`-able as-is. This doc exists so a fresh
Claude session (or a human) can get oriented without re-reading 24 levels
of source.

## Directory layout

```
single-fork-prototype/
  levels.html          # hub page listing all levels, links to each
  shared/engine-core.js  # the shared engine (see below)
  shared/tiger-trap.js   # opt-in predator hazard (see below) -- used by most levels from 12 onward
  Sounds/               # tiger-trap.js's mp3 sound-effect files (roars, meows, screams, chomp, burp)
  index.html, style.css, maze-data.js, audio.js, game.js   # Level 1 (root)
  level2/ .. level25/   # same 4-file pattern per level
```

Every level's `index.html` loads scripts in this fixed order:
`shared/engine-core.js` → `maze-data.js` → `audio.js` → `game.js`. All are
plain global `<script>` tags (no modules), each exposing one global:
`Engine`, `MAZE`, `SFX`. Every script tag has a `?v=N` cache-busting query
string, bumped whenever that specific file changes — the browser caches
aggressively otherwise and serves stale code.

Each level also has a small inline `<style>` block for a `#levelsLink`
("← Levels") back-link to the hub, positioned absolute top-left inside
`#app`.

## The shared engine (`shared/engine-core.js`)

A single global `Engine` object (IIFE). Nothing in it knows about any
level's puzzle logic — it only owns movement/collision, input, the frame
loop, and generic rendering primitives. Every level's `game.js` calls into
it rather than reimplementing this per level.

**Collision** — floor-rect-union model. A level's walkable space is the
union of a list of `{x,y,w,h}` rects (never rotated). `Engine.resolveFloor(px, py, floors, playerR)`
takes a desired position and either returns it unchanged (already inside
some rect) or snaps to the nearest valid point across all rects. This is
the *only* collision primitive in the whole project — every wall, corridor,
and hidden branch is just another rect in the list (or absent from it).

**Input** — `Engine.initInput()` returns `{ getMoveVec() }`, combining a
touch/mouse virtual joystick and WASD/arrow keys (keyboard wins when both
are active). Every level's `#app` has `#stickZone > #stickBase > #stickKnob`
in its HTML for this.

**Core loop** — `Engine.startLoop(update, render)` owns `requestAnimationFrame`
and clamps `dt` to 0.05s (protects against a backgrounded tab taking one
huge simulation step on return).

**Fog of war** — `Engine.renderWithFog(ctx, canvasW, canvasH, player, fogRadius, drawScene)`
does the clear → black fill → circle-clip around the player → call
`drawScene()` → restore → draw a faint ring at the fog edge. `FOG_RADIUS`
is always a fixed 130px — no shrinking, no memory of previously-seen areas.

**Draw primitives** (all take an explicit `ctx`, nothing is implicit):
- `Engine.drawPlayer(ctx, player, playerR)` — the default player visual: a
  non-directional stick figure with three poses (running while moving,
  idle-standing, and — after 2s motionless — a head-scratching "thinking"
  pose). Tracks its own clock/position-delta internally; the caller never
  passes velocity or timing.
- `Engine.drawPlayerFigure(ctx, player, playerR, {color, ringColor})` — the
  same figure, drawn at the *current* canvas transform instead of doing its
  own translate. Used by levels whose player has custom effects layered on
  top (electrify jitter, death spin, stun flicker) — they do their own
  `ctx.save()/translate()/scale()/rotate()` and call this in the middle,
  passing color overrides the same way they used to for a plain circle.
- `Engine.drawOrb(ctx, pos, r, {color, glow})` — the filled-disc-plus-ring
  shape used for every goal/exit/objective circle in every level. `glow:
  true` adds a soft outer halo ring (used when something is "the real one";
  omit/false for a neutral/fake marker).
- `Engine.drawFloors(ctx, floors, {hiddenKeys, litKeys, litColor, neutralColor})` —
  fills floor rects by key; `hiddenKeys` are skipped entirely (rendered as
  pure black — this is how "hidden" branches stay invisible while still
  being part of the walkable union). Omit `litKeys` for a flat single-tone
  room; pass it for the lit-corridor/neutral-junction two-tone scheme most
  levels use.
- `Engine.drawScuffs` / `Engine.drawTorches` / `Engine.drawDecor` — floor
  scuff ellipses and wall-torch glow+dot, individually or combined.
- `Engine.torchesForHorizCorridor(rect)` / `Engine.randomScuffsForRect(rect)` —
  generators for the above (torch placement rule: 2 pairs for a wide
  corridor, 1 centered pair for a short one; scuffs: 2-5 random ellipses
  per rect, regenerated fresh each boot or room transition).

**Randomness** — `Engine.dampenedFlip(streakState)`: a coin flip that
avoids long same-result runs. Switch probability climbs 0.5 → 0.64 → 0.78
→ 0.92 (capped) per consecutive repeat, resets to 0.5 on any actual switch.
`streakState` is a small `{}` object the caller owns per call-site (e.g.
`sideStreak`, `decoyStreak`) — used wherever a level randomizes a
fork/decoy assignment and a visibly "streaky" RNG would read as broken.

**Contract a level must satisfy** to use the engine: a `floorList()` (or
constant) giving the current walkable rects, `MAZE.playerR`, and the
`#stickBase`/`#stickKnob` elements in its HTML.

**Win-panel buttons** — `Engine.wireWinButtons()` wires up both
`#restartBtn` ("Play again," reloads) and `#nextLevelBtn` ("Next Level").
The next-level href is derived purely from `location.pathname` — no root
(`/index.html`) means "on level 1, go to `level2/index.html`"; `/levelN/`
means `../level(N+1)/index.html`, or `../levels.html` (the hub) once
`N >= LAST_LEVEL`. `LAST_LEVEL` is the one constant that has to be bumped
by hand whenever a new level is appended at the end of the sequence —
every level's own `game.js` just calls `Engine.wireWinButtons()` once
(replacing what used to be each level's own `document.getElementById(
"restartBtn").addEventListener(...)` line) and never needs to know what
comes after it.

**Background score** (`shared/music.js` + `shared/music-data.js`) — a
continuous string-ensemble bed playing across every level. Source is
`maze puzzle theme 2.mid` (project root): a 32-track orchestral template
where every instrument except the string section (Violin, Violins 1/2,
Viola, Cello, Contrabass — tracks 25-30) turned out to be an empty
placeholder with no notes, so the whole piece's actual content already
*was* the string writing the user asked to default to. A one-off Node
script (not part of the shipped code) parsed the raw SMF, built a tempo
map from track 0's `FF51` events, converted every note-on/off pair in the
string tracks to absolute seconds, dropped 6 note-0 keyswitch artifacts,
and wrote the result as a flat `[startSec, durSec, midiNote, velocity,
partIndex]` array (`MUSIC_DATA.notes`, 1317 entries, `MUSIC_DATA.duration`
≈ 180.6s) — `music.js` never parses MIDI at runtime, only plays back this
pre-extracted note list.

Playback is a lookahead scheduler (same pattern as any Web Audio
step-sequencer): every 120ms, `music.js` schedules whatever notes fall in
the next 200ms onto a fresh pair of detuned sawtooth oscillators per note
(through a lowpass filter tuned per part, a vibrato LFO on notes held
>0.45s, and a `StereoPannerNode` positioned violin-left to cello-right) —
the same "no samples, plain oscillators" approach `SFX` already uses, just
long-form instead of one-shot. `Music.start()` (called from the same
user-gesture `unlockAudio()` every level already has, right next to
`SFX.start()`) fades in over 1.4s; the note list loops seamlessly once its
180s runs out.

Continuity across levels — each level is a full page load, not an SPA, so
there's no in-memory way to carry playback across a navigation. Instead
`Music.fadeOutAndStop()` (called the instant `triggerWin()` fires, right
after `SFX.winChime()`, in every level's `game.js`) writes the current
song position to `sessionStorage` before the player even sees the win
panel, then fades to silence over 2.2s. The next level's `Music.start()`
reads that position back and resumes from there — whether the player
clicks Next Level or just hits Play Again (a page reload) on the level
they just won. `sessionStorage` clears when the tab closes, so a fresh
browsing session naturally restarts the score from the top instead of
carrying a stale position forever.

## The tiger trap (`shared/tiger-trap.js`)

An opt-in hazard, not part of the core engine every level needs — a global
`Tiger` object (same IIFE-and-global convention as `Engine`/`MAZE`/`SFX`).
A level wires it in itself; nothing here assumes any particular room/maze
structure. First (and currently only) user: level 17's wrong rooms.

- `Tiger.preload()` — constructs the `Audio` elements for every sound file
  in `Sounds/` (roar ×3, meow ×2, scream ×2, chomp ×1, burp ×1). Call once
  at boot, same moment a level unlocks its own `SFX` (no user-gesture
  requirement to *construct* an `Audio`, only to `.play()` one, but
  grouping the setup together keeps both audio systems in one place).
- `Tiger.spawn(pos, opts)` — creates a tiger object at a position the level
  chooses (a level decides *which* hazard spots actually get one — usually
  a per-spot coin flip, re-rolled by the level on every restart — see
  below).
- `Tiger.update(tiger, dt, player, floors, playerR, playerMaxSpeed, playerMoved)` —
  moves the tiger once "awake" (fires the roar/meow cue the instant it
  wakes — meow replaces roar 20% of the time), fires the scream cue the
  first time `playerMoved` is true after waking (the player's own flee
  attempt), and returns `{ caught: true }` the instant it reaches the
  player (firing chomp always, burp <50% of the time, ~0.28s later for
  comic timing). The tiger moves at `playerMaxSpeed * speedMult` (default
  1.4×) directly toward the player, resolved through the same
  `Engine.resolveFloor` every level already uses. Every frame it's moving,
  it also sets `tiger.facing` (the angle toward the player, so `draw()` can
  orient the whole figure) and advances `tiger.runPhase` (a leg-swing
  clock, frozen the instant it's caught — a mid-stride freeze reads fine).
- `Tiger.draw(ctx, tiger, eatProgress)` — a real pixel-art tiger cub, not
  a procedurally-generated shape. The art (`SPRITE_ROWS` + `SPRITE_PALETTE`,
  a 54×54 grid, 12 colors) is extracted pixel-exact from a reference PNG
  the user supplied — read via PIL directly (`img.load()` per-pixel RGBA),
  cropped to the sprite's own bounding box, columns flipped once so the
  stored art faces right (this codebase's convention: `facing=0` draws
  facing +x; the reference itself was drawn facing left). Rendered by
  iterating the grid and one `fillRect` per cell — no outline-derivation
  pass needed this time, since the outline is already part of the source
  pixel data (its own black pixels trace the shape).

  This is the *third* rebuild of this sprite, and the whole sequence is
  worth keeping as the reference case for "how pixel-art work should go
  in this project":
  - **Round 1**: a procedurally-generated side-view pose (geometric body/
    head shapes + hand-placed cell-lists for ears/eyes/stripes). Went
    through several iterations of bugs (an off-center body ellipse, an
    incorrect mirror-reflection formula for a 16-wide grid — the axis
    falls *between* columns 7 and 8, so the correct reflection is
    `col' = 15 - col`, not naive "±offset from column 8" arithmetic),
    each one only found by actually rendering the generated grid to a PNG
    and looking at it, never by reasoning about the coordinate math alone.
  - **Round 2**: the user supplied a MakeBead bead-pattern PDF export.
    Its 16 per-board pages each embed the exact hex color of every bead
    as PDF text at a precise coordinate — extracted with PyMuPDF
    (`page.get_text("words")`, clustering positions per board),
    reassembled into a 128×115 grid (7353 filled cells — matching the
    legend's stated bead count exactly, confirming correct extraction),
    rendered to a PNG and viewed. It turned out to be a front-facing pose
    (two ears, two eyes side by side), not the side-view round 1 had
    built — a different pose, not just more detail. It's also a
    photo-converted pattern with hundreds of subtle dithered shade
    variations that would have been even more noise at this sprite's
    scale — what was actually useful from it was the SHAPE, not its
    literal per-pixel color data, so round 2 reproduced the proportions
    as a small handful of bold flat regions rather than the literal data.
  - **Round 3** (current): the user pointed out the real problem wasn't
    detail level, it was resolution mismatch — supplied a small, already
    hand-pixel-authored PNG (sharp discrete color blocks, no
    anti-aliasing, unlike the bead pattern's photo-dithering) and asked
    for a pixel-exact match. This time the art is used verbatim rather
    than re-derived from geometry — the "design" work is in extraction
    and integration, not shape math: flipping to match the facing
    convention, and decoupling the *visual* render size from `tiger.r`
    (used for physics/collision) via `SPRITE_VISUAL_SCALE`, since
    reproducing 54 columns of real detail needs meaningfully more screen
    space than the ~55-60px the earlier procedural sprites used — cramming
    fine detail into a small area just reintroduces the original "muddled"
    complaint. Verification here needed one more fix beyond "render the
    grid and look at it": `fillRect` antialiases fractional pixel
    coordinates the same as any other shape, and at this sprite's ~1.5px
    cell size that softened every single cell boundary — fixed by
    `Math.round`-ing each cell's edges (not just its size) so neighboring
    cells share exact integer boundaries, the actual crisp "pixel art"
    look rather than a blurred wash of the right colors. Confirmed via a
    live-canvas pixel-sample check against six landmark cells, isolated
    from the fog-of-war clip (which has its own soft edge, an unrelated,
    pre-existing property of `Engine.renderWithFog` that would otherwise
    look like a rendering bug if sampled too close to its boundary) — all
    six matched the source data exactly.

  A follow-up round (still real reference art, no redraw) tuned the feel
  once it was actually visible in gameplay:
  - **Smaller** — `SPRITE_VISUAL_SCALE` 3.6 → 2.8 (~62px wide instead of
    ~79px), which had been reading oversized relative to the maze's 70px
    corridors.
  - **Oriented toward the player without flipping upside down** — pure
    `ctx.rotate(tiger.facing)` was avoided on purpose: rotation reverses
    both axes together, so pointing a "legs on the ground" side-view
    sprite straight up or down would flip it upside down, legs pointing
    away from the floor. Instead: `ctx.scale(-1, 1)` still handles
    left/right (as before), and a *bounded* tilt (`MAX_TILT` = 0.35 rad,
    ~20°, scaled by the vertical component of `tiger.facing`) is layered
    on top for a "looking toward you" cue when the player is above or
    below, without ever fully inverting the sprite.
  - **Limb animation from a single static image** — there's no
    second hand-authored pose to swap to (it's one real reference image,
    not a procedural shape with cell-lists to vary), so the source art is
    split into two horizontal bands at `LEG_ROW_START` (row 37, identified
    by rendering the grid with row-index gridlines and looking at exactly
    where the legs begin below the body) and only the leg band gets a
    horizontal shear (`Math.sin(tiger.runPhase) * MAX_LEG_SHIFT_CELLS`),
    plus a smaller whole-sprite vertical bob — the head/body stays fixed
    while the legs swing, verified by comparing the leftmost non-background
    pixel in each band across two opposite `runPhase` values (head: same
    position both times; legs: 3px apart).
  - **Smoothing, explicitly undoable** — `SPRITE_SMOOTH_EDGES` (a single
    boolean) switches between two complete rendering paths: `true`
    pre-renders the sprite once to an offscreen canvas at native 54×54
    resolution (`getSpriteCanvas()`) and scales it up via `ctx.drawImage`
    (the browser's default bilinear filtering actually blends neighboring
    source colors, unlike the crisp path's per-cell `fillRect`); `false`
    restores the exact crisp per-cell-`fillRect`-with-rounded-edges
    behavior from the previous round, with zero other code changes needed
    to fully revert. Both paths apply the same two-band leg-shear split.

  Pixel art should never be arbitrarily rotated for the reason above —
  this is why the mirror/tilt scheme exists instead of one uniform
  `ctx.rotate`. `eatProgress` (0..1) scales the whole sprite up slightly
  for a comic "gulp" once caught.
- `Tiger.drawEaten(ctx, player, progress, playerR)` — the "getting eaten"
  flail/shrink/fade sequence. Deliberately self-contained (not built on
  `Engine.drawPlayerFigure`'s shared pose clock, which assumes exactly one
  call per frame) — always safe to call alongside whatever a level already
  does for its own player.
- `Tiger.reset(tiger)` — snaps a tiger back to dormant at its home
  position. Exported for reuse but not currently called by level 17 itself
  (see below — level 17 rebuilds its tiger set from scratch each restart
  rather than resetting individual objects in place); still useful for a
  level that wants a lighter-weight "just re-arm this one" reset instead.

**What guarantees "the tiger always catches you"** is *not* confinement —
a tiger can chase the player through any number of room transitions, same
as everything else in the room-chain model. The guarantee is that the
*gap* between tiger and player, measured the instant before a room
transition, is preserved (not reset) when both land in the new room: the
tiger reappears the same distance behind the player, pushed back along the
corridor they just arrived through (using the exit's `toSide` to know which
way "behind" is). Since the tiger is strictly faster, that gap can only
shrink over time, transition after transition, however many rooms the
chase crosses — never a free reset the player could exploit by repeatedly
ducking through doorways. See level 17's `game.js`
(`relocateChasingTiger()`, called from `update()` right after a room
transition whenever `state.chasingTiger` is set) for the concrete pattern
— any level adding a tiger should follow the same shape. A level owns a
single "which tiger is currently chasing" reference (level 17:
`state.chasingTiger`) rather than tracking hazards strictly per-room, since
a woken tiger is no longer tied to the room it started in.

## Per-level file convention

- **`maze-data.js`** — defines geometry as a global `MAZE` object: room/
  corridor rects, button/exit positions, colors, and any per-room data
  (numerals, sides, etc). Pure data + small generator functions, no game
  logic. `MAZE.hiddenFloorKeys` lists which floor keys should never be
  rendered (still walkable, just invisible).
- **`audio.js`** — a global `SFX` object (IIFE), Web Audio synth, one
  function per sound effect. `SFX.start()` unlocks the AudioContext on
  first user interaction (browsers require this).
- **`game.js`** — `state` object, `update(dt)`, `render()`, and
  `Engine.startLoop(update, render)` at the bottom. This is 100%
  puzzle-specific logic; nothing here duplicates engine plumbing.
- **`index.html` / `style.css`** — near-identical boilerplate across every
  level (canvas, stick zone, win panel). `style.css` is copy-pasted per
  level (not yet extracted to shared/ — see below).

## Testing approach

No browser test framework — verification is a Node.js `vm` harness written
per fix: stub `document.getElementById` (fake element with `getContext`,
`classList`, etc.), stub `window.AudioContext` and `requestAnimationFrame`,
then `vm.runInContext` the level's actual source files in order
(engine-core → maze-data → audio → game) and directly call `update(dt)`,
trigger functions, etc., asserting on `state`. This catches logic bugs
before ever opening a browser. Geometry bugs (rect overlaps/gaps) get an
additional check: walk a simulated player through waypoints and assert
`Engine.resolveFloor` never snaps far from the intended path. Live browser
checks (via the preview tooling) catch anything a headless harness can't —
actual rendering, real console errors, cache staleness.

## Level-by-level mechanics summary

Levels 1-5 are all direct geometric variants of level 1's single-fork
maze (a fake/real exit pair plus a hidden button or two gating an
electrified wall), each swapping one mechanic; levels 6-9 share a "find
the hidden thing via sound and unlock the exit" shape; levels 10-11 are
the exit-locking mirror pair; levels 12-16 all reuse the same base layout
(large room + 10 numbered hidden side-rooms, `hiddenRoomsList()`) but
split into two mechanically distinct groups within it — levels 12-14 and
16 share a rock-counting/button-role formula (level 14 adding an 11th
unnumbered door), while level 15 reuses only the geometry for something
entirely different: a fixed ten-color sequence with no rocks, buttons, or
traps of any kind, the hidden rooms serving purely as (permanently, once
found) informational clues rather than a single correct-vs-wrong choice;
levels 17-20 are a fourth sub-family (a branching maze
where the solving principle, not a hidden object, is the puzzle); level 21
is a fifth sub-family of one so far — a lazily-generated wandering maze
with no solving principle at all (its lights are pure decoration), where
the actual challenge is a single
scripted stealth encounter triggered by the player's own movement
history. Level 22 reuses that same lazily-generated wandering shape and
adds a second, independent mechanic on top — a locked door that only
springs open if the player stands still, followed by the level 21 tiger
encounter run in reverse (moving keeps it asleep; stopping wakes it).
Level 23 starts in that same wandering shape too, but turns it into a
prologue for something else entirely: a scripted, four-stage light-coded
gauntlet (reusing level 19/20's own light-count-to-direction table) where
every dead end throughout the whole level is a portal, and whether a given
portal helps or kills is never visible — only whether it was reached by
going the one indicated direction or not. Level 24 is a sixth sub-family
of one — not a new mechanic but a deliberate composite: one four-corner
hub sends the player down four independent, previously-established
room-chain paths (level 20's light-count code, level 18's direct
pointing-torches code, level 19's inverted pointing-torches code, and an
uncoded decorative-lights approach corridor), each terminating in a
different borrowed set piece (a level-15-style color reveal, a
level-12/15-style numeral reveal, a new patrolling-Minotaur hazard, and a
repurposed Atmosphere Factory room), with the four paths' own discoveries
gating a single electrified door via AND rather than any one path solving
the level alone. Level 25 is a seventh sub-family of one — a single-room
logic puzzle (Knights and Knaves, physicalized) where the whole challenge
is deducing that the answer given is always the wrong one. All levels
share the fog-of-war, floor-union collision, and (as of the engine
retrofit) the shared draw primitives.

1. **Fake/real exit + hidden button.** Two visible exits; one is fake
   (triggers a "YOU ESCAPED! ...oh." fakeout, full reset). A secret wall
   electrifies on every contact until a hidden button (down an
   unmarked branch) is found, after which it's permanently passable.
2. **The Back Door.** Same geometry as level 1, one mechanic swapped: the
   hidden button no longer disarms the electrified wall — Route B is now
   a permanent dead end, no exception. Instead the button opens
   `shortcutFloor`, a new connector dropping from the bottom of the
   hidden path straight into `bHoriz2` on the far side of the wall's
   block rect, close enough to the real exit that the wall's blocked
   seam never has to be crossed at all. Not part of `MAZE.floors` (so
   it's undrawn and non-collidable) until the button is pressed —
   `game.js` builds the live floor list as `floorList()` instead of a
   static array, appending it only once `state.shortcutOpen` is true.
3. **Two Switches.** Same wall-disarm mechanic as level 1, but it now
   takes two hidden buttons instead of one — the original at the end of
   `phantomBack`, plus a second at the bottom of `phantomDrop` (already
   inside the hidden path's existing collidable span, so no new floor
   rects needed). The wall stays live until *both* have been pressed, in
   either order — `wallDisarmed()` is a plain AND over
   `button1Pressed`/`button2Pressed`.
4. **Switching Sides.** Same two-button geometry as level 3, with one
   more twist layered on: each button press also swaps which of the two
   orbs is currently the real escape, by parity of total presses so far.
   0 presses: the lower orb (behind the wall) is correct, matching level
   1/3's original assignment. 1 press: swaps to the upper orb (Route A,
   always freely reachable, no wall) — a legitimate quick win that never
   requires finding the second button or opening the wall at all. 2
   presses: swaps *again*, back to lower-correct, in the same instant the
   wall opens (same AND-gate as level 3) — so the "full" solution and the
   "one-button shortcut" solution are both genuinely valid, not one an
   exploit of the other. The blue "this one's real" glow every other
   level's true exit gets follows whichever orb `upperIsCorrect()`
   currently says is correct, live — not fixed to one orb, since a static
   glow would lie half the time here. Buttons are also uncapped: walking
   off and back onto one (`button1Inside`/`button2Inside` edge-detection,
   not a one-shot flag) fires it again, toggling correctness as many
   times as the player wants; only `button1Found`/`button2Found` (once
   true, permanent) gate the wall, so extra presses after both are found
   never re-lock it.
5. **Three Strikes.** Level 4's geometry and orb-swap plumbing verbatim,
   with the two hidden buttons wired to nothing — finding and standing on
   them does nothing at all, `upperIsCorrect()` always returns `false`, so
   the lower orb stays correct the entire level. The wall instead unlocks
   after the player has slammed into it 3 separate times
   (`wallHitCount`/`WALL_HITS_TO_UNLOCK`, edge-triggered off
   `wallWasBlocked` the same way level 4's buttons are, so leaning on the
   wall continuously only counts as one hit, not one per frame). No
   button-flash UI, since there's no button event left to flash for.
6. **Pitch-guess fork.** Two corridors, each carrying a high or low audio
   tone (randomized every attempt via `dampenedFlip`); entering the
   low-pitch one 3 times in a row wins, high kills (restart, progress
   resets).
7-9. **Room-chain forks**, escalating: a repeated fork (7), a hidden
   button that arms the *next* room's objective (8), a 3-stage
   high→medium→low pitch sequence (9). All use `currentFloors()` /
   `floorList()` indirection since the floor set changes per room
   (`floorsStart` for room 0, `floorsRoom` after).
10-11. **Exit-locking mirror pair.** A hidden corridor exists alongside the
   visible fork; a button locks/unlocks it. Level 10: exit starts locked,
   button opens it. Level 11: inverted — exit starts open, pressing the
   button *locks* it (the button goes from "the key" to "the trap"). Both
   locks are scoped to the current room — leaving any direction resets it.
12. **Count the rocks.** One large room ringed by 10 hidden side-rooms
   (Roman numerals I-X, mirror-symmetric layout). A random number of
   rocks (1-10) scattered on the floor is the clue — the room whose
   numeral matches the rock count has the *correct* button. Every
   button falls into one of four roles, rolled once at boot: 1 correct
   (makes an electrified wall passable + starts a 4s collapse countdown
   to the escape orb), 6 falseCollapse (same alarm/countdown, but the
   wall never opens — a trap), 2 death (instant), 1 tiger (reuses
   `shared/tiger-trap.js` as-is — same wake/catch cues as levels 17-19 —
   with one new twist: entering the room starts a 2s warm-up timer
   (`TIGER_WAKE_DELAY`) instead of waking the tiger immediately; the
   timer resets to 0 the instant the player leaves the room's own
   branch floor before it fires, so a quick "check and back out" is
   genuinely safe). The trap tiger spawns at `room.roomMouth`, not
   `room.button` — a second anchor point mirroring `button`'s own
   `BUTTON_INSET` but from the branch's inner, room-facing end. Spawning
   at the button (the original version) put the tiger right on top of
   the player the instant it woke, since the player has to be standing at
   the button for the warm-up timer to elapse at all — wake and catch
   landed on the same frame, so the roar and the player's own scream cue
   (both fired by `Tiger.update()` itself, not by this level) never had
   time to register as separate beats before the chomp. `roomMouth` gives
   the tiger the branch's full depth to close instead, without changing
   `TIGER_WAKE_DELAY` itself — this fix applies identically to levels
   12/13/14/15, the whole room+rocks family. The collapse timer is a boolean+timer pair
   *independent* of momentary player phase, so getting stunned by the
   wall mid-collapse can't pause/cheese the countdown — the new `eaten`
   phase (tiger catch) gets the same early-return treatment as `dying`/
   `squishing`, so a catch mid-collapse simply freezes that countdown
   too rather than fighting it.
13. **Two-stage: count, then chase the light.** Same room+rocks base as
   11, but the rock-count room's role is `"reveal"` — always safe, no
   collapse. Pressing it relocates one of the two side-wall torches
   (whichever wall is *not* visible from that room — i.e. the far one)
   onto a second, randomly-chosen door on that wall (excluding the two
   doors the torches already happen to sit over, IV and IX, by the
   room's own symmetry). *That* second door is the real "correct" room
   from level 12's playbook. Roles: 1 reveal + 1 correct + 5 falseCollapse
   + 2 death + 1 tiger.
14. **Ten Doors, One Truth.** Same one-room, 10-numbered-door geometry as
   level 13, plus an 11th, unnumbered door (the Invisible Door) tucked into
   the one wall slot the symmetric layout otherwise leaves empty — 11 doors
   total, each with its own fixed riddle phrase (`MAZE.puzzlePhrases`).
   Unlike every other hidden branch in this project (always walkable, just
   undrawn), the Invisible Door's own floor rect is excluded from
   collision entirely — not present in `currentFloorList()`'s output at
   all — on every roll where it isn't this round's actual answer;
   `Engine.resolveFloor` simply won't let the player cross into that
   80x150 slot, same as any real wall, so it's not just visually hidden
   but structurally absent. Only when `puzzle.target === "EXTRA"` does
   `currentFloorList()` include it, at which point it's a completely
   ordinary walkable branch like the other ten. `EXTRA_FLOOR_KEY` is
   resolved once via `MAZE.hiddenFloorKeys[MAZE.extraRoomIndex]`; the list
   itself is rebuilt every frame in `update()` (cheap at 11 rects) so it
   always reflects the current roll, including immediately after a reroll.

   The room's only clue is a single phrase, displayed at its own center in
   a small, dim, mysterious-looking serif (`Luminari, Papyrus, Georgia,
   serif`, low alpha for a faint/ghostly presence rather than a HUD-style
   label), freshly re-rolled from that fixed pool of 11 every time the
   puzzle is (re)entered — on first load and again on every respawn after
   a trap, so no attempt can be solved from memory of a previous one.
   Crucially,
   `target` for each pool entry is the phrase's *own* door, never whatever
   door number the wording names — most of the wording is a deliberate red
   herring ("Door Nine" is display text that always means door I is safe,
   not IX; "Door Six" always means IX, not VI; two are non-numeric flavor
   text for VII and VIII; three name the Invisible Door by description
   instead of a number — "Indiscernible," "Veiled," "Extra Door"). Since
   the pairing itself never changes between attempts, it's a fixed lookup a
   player can eventually learn through repeated deaths, not a cipher to
   decode from the words.

   Every other door is a real trap, and the button/collapse state machine
   is deliberately borrowed wholesale from level 12/13's model rather than
   reinventing one, right down to the fixed counts: 1 tiger (same
   dormant-in-its-own-room wake/chase as level 13, reusing
   `shared/tiger-trap.js`), 2 death (instant), and the rest falseCollapse —
   7 of the 9 remaining numbered doors when a numbered door is correct, 8
   of the 10 when the Invisible Door is. The correct door *also* triggers
   the same alarm/collapse sequence falseCollapse does — `wallPassable`
   flips true immediately, but the escape orb only actually opens up a
   `COLLAPSE_DURATION` (4s) race against `state.collapseTimer`, exactly
   like every other room+rocks level; a falseCollapse door runs the
   identical alarm and countdown but never sets `wallPassable`, so it's
   unsurvivable by design. `checkButtons()` ignores further presses once
   `state.collapsing` is true, matching level 12/13's "the sequence is
   already committed" rule.
15. **Atmosphere Factory.** Reuses `hiddenRoomsList()` verbatim from level
   12 — the same ring-of-10 mirror-symmetric hidden-branch generator every
   room+rocks level shares — but drops the rock-counting/button-role
   machinery entirely rather than varying it again: no rocks, no button
   roles, no death/falseCollapse/tiger rooms, nothing here can kill the
   player at all. In their place, ten colored floor tiles sit directly in
   the central room's own floor — visible, walkable-over, one color each,
   never hidden — and the ten hidden rooms become purely informational:
   each one eventually reveals which color belongs at that room's own
   fixed sequence position. The numeral each room already carries (this
   family's own convention for "which room is which") is what tells the
   player WHEN in the ten-step order that room matters; the new part is a
   colored mist tint, tying that position to a specific color. `HIDDEN_
   ROOMS[i].requiredColorIndex = SOLUTION_ORDER[i]`, where `SOLUTION_ORDER`
   is a Fisher-Yates shuffle of all 10 color indices, generated once when
   the script loads and never rerolled (there's no death here to even
   trigger a fresh attempt) — room I always means step 1, but which color
   step 1 actually requires changes every session. The ten floor tiles
   themselves stay in a fixed, never-shuffled 2x5 grid (`COLOR_PALETTE`'s
   own array order maps 1:1 to grid position), so the palette's own
   layout stays learnable across replays even though the required ORDER
   never repeats. `TILE_R` is 18px (shrunk from an original 26px) so the
   ten stones sit comfortably inside the central room without crowding it
   or the entrance corridor's own mouth.

   Each tile renders as the same stone-tile artwork (`color stone.jpg`,
   originally a single cyan-glowing rune stone) recolored once per
   palette color by a one-off build script (`scripts/recolor_stones.py`):
   an HSV mask isolates the source's saturated, cyan-hued glow pixels
   (leaving its gray stone frame untouched) and re-hues just that glow to
   each of the ten palette colors, producing a `stone_<name>_lit.png` and
   a dimmer, less-saturated `stone_<name>_dull.png` per color in
   `level15/stones/`. `game.js` preloads all twenty into `STONE_IMAGES`
   keyed by color name. `drawTiles()` draws the dull variant by default —
   same hue, so the color is still identifiable at a glance, just muted —
   and switches to the lit variant the instant `state.illuminatedTiles[i]`
   is true. That flag is set the moment a tile is stepped correctly
   (alongside `sequenceProgress` advancing) and the WHOLE array is reset
   to false the instant any tile is stepped wrong, so a broken run's
   stones visibly go dark together with its progress, and a completed
   prefix of the sequence stays lit as a running visual readout of how far
   into the order the player currently is.

   The reveal itself reuses the project's existing dwell-time proximity
   tell verbatim — the exact same detection shape and constants as the
   root level's own secret-wall crack reveal (`TELL_RANGE` 55px,
   `TELL_STATIONARY_SPEED` 20px/s, `TELL_DWELL_SEC` 0.6s, measured against
   each room's own `button` anchor point, the same point convention this
   family already places there for its press-buttons elsewhere) — with
   one deliberate departure: the original version's reveal is only visible
   while still actively lingering (`state.tellDwell` resets to 0 the
   instant the player leaves range or picks up speed); here, crossing the
   threshold once sets `state.revealed[i]` PERMANENTLY and never resets it
   — "does not reset which carvings they've already found and read," per
   the request. `state.tellDwell[i]` itself still resets normally on
   leaving/moving; it's only the boolean it eventually flips that becomes
   sticky.

   The mist's own VISUAL is a separate, purely cosmetic layer on top of
   that permanent flag: `drawMist()` renders five overlapping, softly
   drifting radial-gradient puffs per room (`Math.sin`/`Math.cos`-driven
   offsets seeded off the room's own index, `globalCompositeOperation =
   "lighter"` so overlaps glow instead of muddying) rather than the single
   static gradient it used before, so it reads as smoke/fog instead of a
   flat glow. It only draws while `state.mistTimer[i]` is above zero, and
   that timer counts down to 0 over `MIST_FADE_SECONDS` (5s) once set,
   easing out with a `Math.pow(timer / duration, 1.4)` alpha curve rather
   than a linear cut. `checkReveals()` sets it to a full 5s the instant
   `revealed[i]` first flips true, AND refreshes it back to a full 5s on
   every later frame the player is back within `TELL_RANGE` of an
   already-revealed room's anchor (no re-dwelling required, just
   proximity) — so the mist reappears as a reminder on revisit and eases
   back out roughly 5s after the player walks away again, while
   `revealed[i]` itself never resets either way.

   Stepping the ten tiles is untimed and interruptible by design — nothing
   here decays on its own. `state.sequenceProgress` (0-10) only ever moves
   in two ways: forward by exactly 1, the instant an as-yet-DULL tile
   whose color equals `MAZE.solutionOrder[state.sequenceProgress]` is
   stepped (edge-triggered per tile via a `touchingTiles` flag array, same
   "fire once on the rising edge, not every frame you're standing there"
   shape this family's own button presses already use); or straight back
   to 0, the instant any OTHER still-dull tile is stepped instead. The
   `!state.illuminatedTiles[i]` guard in `checkTiles()` is what makes
   "still-dull" the operative word: walking back over a tile that's
   already lit from earlier in the current run is a complete no-op —
   no progress change, no reset, no sound — since it can only ever be a
   step the player already correctly took, never a new wrong one. A
   player can complete steps 1-3, wander back across tile 1 or 2 on the
   way to explore more hidden rooms, and come back to continue from step
   4 with zero penalty either for the pause or for retracing already-lit
   ground — only stepping a genuinely still-dull, out-of-turn tile costs
   anything. `checkTiles()` also goes inert entirely once
   `state.wallPassable` is true, so nothing about finishing the sequence
   can be undone by absent-mindedly
   re-crossing a tile afterward.

   Landing all 10 steps correctly in one unbroken run reuses the family's
   own electrified-wall/sealed-wall-becomes-passable pattern in its
   simplest form — a straight `state.wallPassable = true` toggle, no
   `COLLAPSE_DURATION` race against a closing-in timer like levels 13/14
   use, since nothing in this level is meant to threaten the player at
   all. The wall's own contact-zone stun (brief comic knockback, same
   `ELECTRIFY_DURATION` and knockback-clear-of-the-zone technique every
   other room+rocks level already uses) still fires on every touch until
   that toggle flips, and the escape orb stays invisible and uncollectable
   until it does, exactly like every other level in this family.

   Verified via direct state manipulation: `SOLUTION_ORDER` sampled across
   many trials is a genuine permutation of all 10 indices every time, never
   a repeat or omission; stepping tiles in `SOLUTION_ORDER`'s own sequence
   reliably advances `sequenceProgress` to exactly 10 and flips
   `wallPassable`; stepping any wrong tile at any point (including on the
   very first step, where progress is already 0) reliably resets progress
   without needing to be "in the middle" of a run first; a dwell timer
   crossing `TELL_DWELL_SEC` reliably flips `revealed[i]` permanently, and
   explicitly moving the player back out of `TELL_RANGE` afterward leaves
   `revealed[i]` untouched while `tellDwell[i]` itself resets to 0 — the
   dwell timer and the permanent flag it fed genuinely operate
   independently once triggered; `mistTimer[i]` reliably hits a full 5s on
   first reveal, counts down to exactly 0 within ~5s of the player leaving
   range, and jumps straight back to a full 5s on later re-approach
   without needing to re-dwell; a correct tile step reliably flips that
   tile's own `illuminatedTiles[i]` true, and a subsequent wrong step
   anywhere reliably clears the entire array back to false alongside
   `sequenceProgress`; re-crossing an already-lit tile repeatedly leaves
   both `sequenceProgress` and every `illuminatedTiles` entry completely
   unchanged, and a later correct step still advances normally afterward
   — confirming the `!state.illuminatedTiles[i]` guard in `checkTiles()`
   only ever suppresses re-crossings of a tile the run has already used,
   never a genuinely new step. Live in-browser (level15/index.html
   against the local preview server): confirmed all 20 recolored stone
   PNGs (`level15/stones/stone_<color>_{lit,dull}.png`) load with 200s
   and render at the new smaller size; walked into a hidden room and
   watched its mist render as several soft drifting puffs rather than one
   flat gradient, confirmed via direct state sampling that it fades from
   5 to 0 over six ~1s steps and refreshes to 5 again on revisit; stepped
   a tile and watched it visibly switch from its dull to its lit art
   while its still-untouched neighbors stayed dull, then walked back and
   forth across that same lit tile several times and confirmed via state
   sampling that progress held steady at 1 throughout; confirmed
   `Sounds/stone 1.mp3` and `stone 2.mp3` (loaded once by
   `Engine.initIdleVoice()`, played via the new `Engine.playStoneStep()`)
   both fetch successfully and a step actually starts audio playback
   (200/206 responses in the network log); then stepped a deliberately
   wrong tile first (confirmed no visible effect, since progress was
   already 0), stepped 3 tiles correctly, walked away to visit another
   hidden room, came back and continued from step 4, and finally
   completed all 10 in order to watch the wall's contact stun stop firing
   and the escape orb appear.
16. **Two-stage: count, then take the hidden way out.** Same base again,
   but the rock-count room's role is `"unlockPath"` — completely silent
   (just the shared click, no alarm), and the electrified wall is now
   *permanent* (no button ever opens it — it's a full red herring, and
   the knockback-on-contact still fully blocks it). What the button
   actually does: adds a hidden corridor to the floor union — a spoke
   from that one room's dead end out to a ring that runs around the
   *entire outside* of the room and all 10 branches, with mirrored
   west/east connectors dropping down to the escape orb from *below* the
   wall's contact zone, bypassing it entirely. The ring is kept a hard
   40px clear of every branch (not just the correct one) specifically so
   walking it can never brush a *different* room's button — only the
   one per-session spoke is narrow/short enough to reach a button, and
   it only reaches its own room's. Roles: 1 unlockPath + 6 falseCollapse
   + 2 death + 1 tiger (same 1s-warm-up tiger trap as level 12, minus
   the "3 death" entry 12's original ratio used — one of those three
   became the tiger slot here too).
17. **No Left Turns.** A third sub-family — the trick lives in the maze's
   own branching structure, not in a hidden object or a counting clue.
   Standard free movement (no special input handling at all — reused
   `Engine.initInput()`/`Engine.resolveFloor()` exactly like every other
   level). Generalizes the room-chain technique from levels 6-10 from a
   fixed linear sequence into a small graph: `state.roomId` (a string
   key, not an index) selects which room's floors are live, and each
   room carries an `exits` array of `{side, trigger, toRoom, toSpawn}` —
   crossing ANY branch's far-edge trigger transitions into a genuinely
   new room, no "correct vs. decoy" special-casing anywhere in `game.js`.
   Every branch, right or wrong, is a real full-length corridor reaching
   almost to the canvas edge (`branchLength()`/`EDGE_MARGIN`), so leaving
   a room always reads as walking into a new space, never hitting a local
   stub. Room 0 (the start) is hand-built with one exception to the
   generic graph: north is a permanent electrified wall/shaft (never
   opens, exactly like level 16's fence), with the escape orb positioned
   close enough beyond it to be visible in the fog once you're actually
   at the wall (~82px away, well inside the 130px fog radius). East leads
   through rooms 1-5 — each a hub where only the clockwise turn (relative
   to the heading the player arrived with) continues the loop; every
   other side is a real, walkable connection into a "wrong" room instead
   of a dead stub. Room 5's correct exit is the graph's one deliberately
   one-directional edge, bypassing the wall to land at a second spawn
   point right by the orb.

   Wrong rooms are ordinary rooms — same `connect()` machinery, same
   render path — with two differences that only become visible once
   you're actually standing in one (`room.isWrong`): a smaller hub
   (`WRONG_HUB_SIZE` 92 vs. `MAIN_HUB_SIZE` 100) and a darker floor tint
   (`floorLitWrong` `#24273a` vs. `floorLitMain` `#2c3049`). Every wrong
   room's only way forward is back out the side you came in (or, for two
   of them, one further branch into a *second* wrong room with no further
   exit) — `connect()` is symmetric, so the same trigger pair that carries
   you in also carries you back out. Wrong-branch chains are capped at
   depth 2 (`w0w`→`w0w2` and `w3b`→`w3b2`; every other wrong branch
   dead-ends immediately). Torches are placed at each room's own solid
   corners (`cornerTorches()`, inset from the hub's own bounding box) —
   corners are always clear of a branch opening regardless of which sides
   a given room has connections on, since `CORR_W` (70) is narrower than
   even the smallest hub.

   One subtlety the geometry has to respect: since every branch is now a
   live exit in *both* directions, a freshly-spawned player must land
   safely on the near side of their own room's back-exit trigger, not
   past it — `SPAWN_INSET` (65) is deliberately larger than
   `TRIGGER_INSET` (40) so arriving doesn't immediately re-fire the exit
   just walked through.

   Some of the terminal wrong rooms (the ones with nothing past them but a
   way back — never the two mid-chain rooms, `w0w`/`w3b`, that continue on
   to a second wrong room) also have a `shared/tiger-trap.js` hazard: a
   50%-per-room coin flip against `MAZE.tigerRoomCandidates`, re-rolled by
   `game.js`'s own `rollTigers()` — called at boot AND on every
   death-respawn (`resetAfterDeath()`), so "restarted" covers both a true
   page reload and just getting caught, not only the former. A tiger that
   wakes isn't confined to its room: `state.chasingTiger` tracks the one
   currently-active chase, and `relocateChasingTiger()` carries it along
   through room transitions (gap-preserving — see the tiger-trap section
   above for why that's what actually guarantees the catch now, since
   exits are never blocked).

   Went through three earlier, discarded designs: (1) an enforced
   "auto-run + only-clockwise-turns-honored" control scheme — technically
   correct but felt like the game "wasn't responding," since a run that
   starts moving on page load leaves no time to get oriented before the
   first decision point; (2) a continuous single-map outer loop the
   player physically walked all the way around; (3) a room-chain with
   short local dead-end stubs for wrong turns (functionally correct, but
   didn't sell "you just walked into a new room" for a wrong turn the way
   it did for the right one, and gave no way to tell a wrong room from a
   right one once inside it) — replaced by the current graph, where every
   branch (right or wrong) behaves identically as a real room transition
   and the only difference is the subtle, post-entry visual tell.

18. **Follow the Light.** A second room-chain-with-tigers level (reuses
   level 17's `shared/tiger-trap.js` as-is), but with a completely
   different navigation rule and a fresh randomization layer: instead of
   level 17's fixed "always turn clockwise," which direction is correct
   at each junction is rolled fresh every page load, and the room you're
   currently standing in — not a memorized rule — tells you which way to
   go. Torch placement is the signal: `pointingTorches(hub, side)` puts
   both torches flanking one side (correct-path rooms only, aimed at
   whichever exit continues the path); `diagonalTorches(hub)` (level 17's
   default NW+SE placement) means "no hint," used for both the blind
   first room and every wrong room — the same tell doing double duty as
   "you haven't chosen yet" and "you chose wrong," distinguishable only by
   whether you're in room 0 or somewhere deeper.

   Room 0 (the start) is a full 4-way hub with all four sides open — no
   permanent wall this level — and one randomly chosen side is correct.
   Rooms 1-5 each have an entry side (fixed, from the previous room) plus
   three more open sides: one correct (revealed by its own pointing
   torches) and two wrong, for six correct choices total across rooms
   0-5. Every wrong branch leads to its own terminal room (13 across a
   typical maze — 3 off room 0, 2 off each of rooms 1-5), independently
   assigned one of three fates at load time: a tiger trap (identical
   mechanic to level 17's, including the guaranteed catch via
   gap-preserving cross-room following — see level 17's entry above for
   why that's what actually makes the catch certain), a floor-collapse
   trap (new this level — see below), or nothing (genuinely safe,
   freely backtrackable). None of the three gets its own visual tell;
   the room looks like any other wrong room (diagonal torches, smaller/
   darker per level 17's convention) until you're standing in it and
   find out.

   After room 5's correct exit: two straight corridor rooms (built from
   the exact same room template as every junction room, just with only
   the entry+exit sides populated — "no option to turn the wrong way" is
   simply "no wrong sides exist here," not a separate mechanic), then the
   final room, where the escape orb sits at the far end of one more
   branch (walkable floor, but not a room-transition exit — reaching the
   orb wins directly). Crossing the room's own midpoint
   (`room.midTrigger`, computed once from the entry and orb positions)
   spawns a tiger at the entry point behind the player
   (`room.tigerSpawnPoint`) and starts a chase that is deliberately
   *not* guaranteed: unlike every other tiger in this project, this one
   never blocks the exit (there's nothing to block — reaching the orb
   ends the run regardless of the tiger), so it's a pure race. The
   existing 1.4× speed multiplier makes the math work out on its own: a
   tiger spawning at the entrance when the player is already halfway
   only needs to close a gap equal to half the room's length, while the
   player only has to cover the other half — the tiger's 0.4× *relative*
   closing speed means it takes 2.5× longer to close that gap than the
   player takes to finish the run, so "don't hesitate" is genuinely
   survivable with room to spare, while stopping partway is genuinely
   fatal. (If a trap tiger from an earlier wrong turn is still chasing
   when the player reaches the final room, the finale tiger doesn't
   spawn a second one — the existing chase, being a guaranteed catch,
   already settles the outcome.)

   The floor-collapse trap is new: walking into a `trapType: "floor"`
   room's own hub (not just crossing its entry threshold) triggers an
   immediate, unavoidable "falling" phase — a descending slide-whistle
   SFX (`SFX.fallWhistle()`, a fast exponential pitch ramp from 1200Hz to
   90Hz) plus a comic shrink/spin/fade of the player into a growing dark
   hole (`drawFallingSequence` in level 18's `game.js`, deliberately not
   built on any shared pose clock, same self-containment principle as
   `Tiger.drawEaten`). No real floor-removal physics — like every other
   trap in this project, it's a scripted death-then-respawn sequence,
   not a simulated collapse.

   Maze topology (which side is correct at each junction) and trap-type
   assignment both re-roll on every death (`buildMaze()` in
   `level18/maze-data.js` is called again from `resetAfterDeath()`, not
   just once at page load) — a deliberate reversal of the original design
   (which held them fixed for the session, level-17-tiger-style); playtesting
   showed a re-rolled layout per life reads as "the maze is alive," not
   "the maze is unlearnable," so the fixed-per-session version was dropped.
   `Tiger.reset` (exported by the shared module for exactly this kind of
   reuse, though not called by level 17 itself) resets each trap tiger's
   dormant/chasing state alongside the fresh maze.

   The final room also drops fog of war entirely (see `render()`'s early
   branch for `state.roomId === "finalRoom"`, skipping
   `Engine.renderWithFog`) — the finale tiger chase is a fair, visible
   race, not a stealth reveal; with the ordinary fog radius the tiger's
   spawn point behind the player was invisible, which read as an unfair
   ambush rather than a race the player could see coming and beat.

19. **Against the Light.** Level 18 with one rule inverted: both torches
   flanking a side still means "the light is on this side," but the
   correct exit is now `OPPOSITE[indicated]`, not `indicated` itself.
   Everything else — geometry, room-chain plumbing, trap-type roll, the
   two straight final corridors, the race-tiger finale, reroll-on-death,
   no-fog-in-the-final-room — is `level18`'s code untouched; only the
   middle section of `level19/maze-data.js`'s `buildMaze()` (rooms 1-5)
   differs from `level18/maze-data.js`. Room 0 stays exactly as before
   (diagonal, uninformative torches — a blind first guess), since there's
   no "indicated side" there to invert.

   The one added twist: exactly one junction among rooms 1-5 is a false
   detour that requires an immediate backtrack. A room becomes this
   junction when its indicated side happens to be *straight ahead* (the
   natural "keep going" reading) — inverted, `OPPOSITE[straight ahead]`
   is the room's own entry side, so the correct move is to walk right
   back out the door just used. That room is real (correctly reached by
   applying the rule faithfully) and has no forward continuation of its
   own — all three non-entry branches are ordinary dead ends, so pressing
   on instead of backtracking just finds a trap or an empty room. The
   genuine path onward was never a branch of this room at all: the room
   immediately *before* it reserves one of what would otherwise be one of
   its own two dead-end branches (`reservedForwardSide`) as the real
   continuation, revealed only once the player backtracks into it and
   tries the door the lit tell never pointed at.

   Every *other* junction's indicated side is restricted to a left/right
   turn — deliberately excluding "straight ahead" — which is what
   guarantees exactly one false-detour junction per maze (never zero,
   since `backtrackIndex` is chosen unconditionally before rooms 1-5 are
   built; never two, let alone two in a row, since only the one room at
   `backtrackIndex` is ever allowed to roll "straight ahead" as its
   indicated side). `backtrackIndex` is restricted to **3-5**, not 1-5 —
   the double-back never happens on the first or second correct-path
   choice (room0→room1 or room1→room2), so the player always gets at
   least two "clean" inverted-rule junctions before the trick junction can
   appear. Because of that restriction, room 0 can never be the anchor
   room, so `buildMaze()` no longer needs the `backtrackIndex === 1`
   special case room 0 originally had.

   Traps are held back near the start the same way: `makeWrongRoom` takes
   a `distance` (how many correct choices from room0 the wrong branch's
   parent sits at) and only rolls tiger/floor when `distance >=
   TRAP_MIN_DISTANCE` (3) — every wrong branch off room0, room1, or room2
   is unconditionally `"empty"`. Combined with `backtrackIndex >= 3`, the
   first two junctions of every maze are trap-free no matter what the
   player does there, wrong turn or not.

   The anchor room's torches aren't static after a backtrack happens: the
   room's `isBacktrack` flag carries an `anchorId` back-reference, and
   `game.js`'s `checkExits()` checks, on every room transition, whether
   the room just left `isBacktrack` and the destination is its own
   `anchorId` — if so, it overwrites `MAZE.rooms[anchorId].torches` with
   `pointingTorches(hub, OPPOSITE[reservedForwardSide])`. That reveal
   stays on the *same* inverted rule as every other room in the level
   (torches point away from the real path, not at it) — an earlier
   version pointed directly at `reservedForwardSide`, which broke the
   "always walk opposite the light" habit the rest of the level trains
   the player on and, ~52% of the time, sent a player following that
   habit straight back into the room they'd just left (an infinite
   two-room bounce; caught via a bug report, fixed and reverified with a
   2000-trial simulation). This reveal only ever fires once per life
   (there's only one backtrack junction to trigger it), and re-rolls
   fresh with everything else on death since it mutates the same
   `buildMaze()`-generated room object the rest of the level already
   reads from.

   Verified via a dedicated Node harness (`verify_level13.js`, updated
   for all of the above) that re-derives the correct move at every step
   purely by reading `MAZE.rooms` from the outside (indicated side →
   `OPPOSITE`, backtrack detection via `room.isBacktrack`, forward
   continuation via `anchor.reservedForwardSide`), separately drives the
   anchor room through detour-then-backtrack in an isolated sandbox to
   confirm the torch reveal matches `pointingTorches(hub,
   OPPOSITE[reservedForwardSide])` exactly, and drives a full win walk
   through the mandatory backtrack — passing across dozens of trials
   spanning every valid `backtrackIndex` (3, 4, and 5).

20. **Four Corners.** Level 19's room-chain architecture (geometry, the
   wrong-room trap-type roll gated by `TRAP_MIN_DISTANCE`, the two
   straight final corridors, the race-tiger finale, reroll-on-death,
   no-fog-in-the-final-room) with the torch mechanic replaced entirely —
   no inversion, no false-detour backtrack. Each correct-path room's hub
   shows some number of its four corner lights, lit clockwise starting
   upper-left (`cornerLights(hub, count)`): 1 = upper-left only, 2 = +
   upper-right, 3 = + lower-right, 4 = all four. The **count**, not which
   corners, is what encodes the exit — `DIRECTION_FOR_LIGHT_COUNT` maps
   1→west, 2→north, 3→east, 4→south, a fixed compass code rather than a
   direction relative to the room. Room 0 keeps the same blind diagonal
   (NW+SE) placement every level in this family uses for "no hint,"
   since a first choice always has to be a guess; every wrong room gets
   the same diagonal treatment. Because the code is a direct, truthful
   read with no trick to invert, `correctSide` for rooms 1-5 is chosen
   freely from all three non-entry sides (no "turn only" restriction
   level 19 needed to keep its false-detour to exactly one junction).

   The second hazard is unrelated to the lights: `corridor2` (the second-
   to-last room — a straight pass-through room identical in shape to
   `corridor1`, both built from the same template as every junction
   room but with only entry+exit sides populated) has its entire
   100×100 hub square rendered as pure black void. `floors.hub` and both
   of the room's own branch floors are left completely untouched from
   `connect()`'s normal output (full 35px overlap, identical to every
   other room) — collision is never special-cased here, so there's no
   seam for `Engine.resolveFloor` to snag on. (An earlier version trimmed
   the branch rects back to stop exactly at the hub's edge for a cleaner-
   looking void; that broke movement outright, opening a real
   player-radius-wide dead zone right at the seam where neither the
   shortened branch nor the hub satisfied `isInsideAnyFloor`'s margin
   check, so `resolveFloor` kept snapping the player back to whichever
   rect's clamped edge was nearest instead of ever letting them cross —
   reported as "can't fall in, can't cross the bridge," which was really
   "can't even get near either one.") The clean black square is achieved
   purely on the render side instead: `room.voidDrawRects` (built once in
   `maze-data.js`) holds pre-cropped, draw-only copies of the two branch
   rects that stop exactly at the hub edge, and `game.js`'s `drawFloors()`
   swaps those in for `corridor2` specifically (plus skips `hub` outright,
   same `hiddenFloorKeys` convention every other level already uses) —
   collision keeps reading the real, overlapping `floors` the whole time.

   The bridge itself is a straight diagonal band running corner-to-corner
   between the room's own two lights — `room.torches` is left at its
   `makeRoom()` default (`diagonalTorches`, the same NW+SE placement every
   wrong room and room 0 already use for "no hint"), not overridden, so
   the two corners a player already knows to look for from every other
   room in this level ARE where the safe crossing actually is. Stored as
   a line segment plus a half-width (`room.bridge = {x1,y1,x2,y2,
   halfWidth}`, `BRIDGE_HALF_WIDTH` 30 — full band 60px, nearly double the
   old axis-aligned version's 32px, since holding a diagonal line by feel
   is harder than holding a straight lateral lane) rather than a rect,
   since this engine's collision primitives (`Engine.resolveFloor`/
   `isInsideRect`) only know axis-aligned rects and a rotated one isn't
   expressible that way — `game.js` instead measures point-to-segment
   distance each frame (`distToSegment`/`sideOfSegment`, standard
   projection-and-clamp math) purely for the fall check and the audio
   cue below; movement itself is never blocked either way, since
   `floors.hub` already covers the entire square regardless of exactly
   where the bridge line runs. The bridge's endpoints re-roll with the
   rest of the maze on every death, so its exact corner-to-corner path
   can vary in effective length/shape only insofar as `corridorDir`
   itself changes — the NW/SE corners stay fixed by the hub's own
   geometry, so what actually re-rolls is the surrounding maze topology,
   not the bridge's position within a fixed void the way the old
   axis-aligned version's lateral offset did.

   It also gets an audio cue — a soft persistent hum
   (`SFX.setBridgeCue(closeness, pan)` in `level20/audio.js`, same
   persistent-oscillator-with-a-gain-bus technique as level 10's
   `hiddenExitVoice`) that gets louder the closer the player is to the
   bridge's centerline (`distToSegment`) and pans toward whichever side
   it's actually on (`sideOfSegment`, via a `StereoPannerNode`). Without
   it the bridge is invisible in literally every sense — not just unseen
   but undiscoverable by a real player through blind trial — so
   `game.js`'s `update()` recomputes both every frame while `room.isVoid`,
   and explicitly zeroes the cue via `else { SFX.setBridgeCue(0, 0); }`
   the instant the player is anywhere else, so it never bleeds into
   another room.

   Verified with a Node harness driving `buildMaze()` across 500+ trials:
   every correct room's light count decodes back to its own `correctSide`
   via `DIRECTION_FOR_LIGHT_COUNT`; `corridor2`'s two torches always
   exactly match the bridge segment's two endpoints; standing at either
   endpoint always measures as on-bridge, standing at the OTHER diagonal
   (NE/SW) always measures as off-bridge. Confirmed live in-browser via
   real per-frame `update()` calls (not just direct state pokes): walking
   the diagonal itself, then straightening out toward the exit branch
   once near the far corner (exactly how a player naturally would, rather
   than holding one fixed heading forever), crosses cleanly with zero
   stuck frames and reaches `finalRoom`; walking the room's dead-center
   default path (ignoring the diagonal) reliably falls and triggers
   `"falling"` within a handful of frames.

**Wrong turns in levels 18-20 open into a small branching "little maze,"
not a single dead-end room or corridor.** Originally, EVERY wrong branch
off a junction in this sub-family was one terminal room — you could stand
at any junction and know which sides were "obviously" wrong by pure
elimination (a correct room always has exactly one non-obvious option),
never actually needing to read the level's own trick. A first pass turned
that into a single linear CHAIN (1-3 rooms in a row before a dead end),
which fixed the elimination problem but still read as "an extended
corridor" rather than a place you could get lost in — so `makeWrongRoom`
in each of the three files was rewritten again into a real recursive tree:
each room that isn't a dead end rolls `rollBranchCount()` (25% one more
room — a plain hallway continuation — 40% two, 35% three) and opens that
many of its own non-entry sides into fresh rooms via `shuffledSides()`,
same `connect()` machinery as everything else. Whether a given room is a
dead end at all is `depth`-dependent (`depth` here means *how many rooms
deep into this specific wrong-turn subtree*, unrelated to the room-chain's
own `distance`-from-room0 concept used for trap-eligibility gating): 30%
at depth 0 (the room right off the real junction), 55% at depth 1, and
`MAX_WRONG_DEPTH` (2) forces every depth-2 room to terminate regardless —
capping the whole subtree's depth so it can never approach the main path's
own length, while still giving real room to wander (average ~3.9 rooms per
wrong turn, and depth-0 rooms alone open into an immediate 2-3-way fork
roughly half the time). Only LEAF rooms (no further children) ever get a
`trapType`; every junction/pass-through room inside a subtree — however
many branches it has — stays permanently safe to stand in and look around,
so a trap only ever waits at a genuine dead end, never blindsides you
mid-explore. Immediate (depth-0) dead ends keep the boosted trap odds from
the chain-only pass (`rollTrapType(boostedOdds)`: 45% tiger / 45% floor /
10% empty vs. the plain 1/3-each a deeper leaf still uses) — "some wrong
turns should certainly dead-end right away, and those should almost always
punish you." Every room in a subtree, junction or leaf, keeps `makeRoom()`'s
default plain diagonal (NW+SE, "no hint") torches — never overridden — so
the lights snapping back to their uninformative placement the instant
you're off the correct path holds automatically no matter how the subtree
branches. Level 17 doesn't get this treatment — its wrong rooms already
aren't a process-of-elimination puzzle (the rule there is a fixed "always
turn clockwise," not "read the room"), so branching its dead ends wouldn't
address the same problem. Verified via a Node harness that BFS-walks the
reconstructed subtree off every wrong-turn origin across 300 trials per
level: ~3.85-3.91 average rooms per origin, ~52-54% of origins present a
real fork (2+ children) at depth 0 itself, zero traps ever land on a
non-leaf room, and zero subtree rooms (leaf or junction) ever have
anything but the default 2-torch diagonal placement. Confirmed live in
each level's actual `MAZE.rooms` too — real 4-exit intersections (entry +
3 branches) show up alongside simple 1-exit dead ends and 2-exit
pass-throughs in the same maze.

21. **Sneak Past the Tiger.** A genuinely different architecture from
   every level before it: 16-19 all pre-build their ENTIRE room graph in
   one `buildMaze()` call, because they need to know the whole thing
   upfront (a correct path to light, trap-type rolls gated by distance,
   etc). This level has no correct path — every room's 1-4 corner lights
   (same visual language as level 20's `cornerLights`) are pure decoration
   — and the only thing that matters is a runtime counter `game.js` keeps
   of cumulative RIGHT turns the player has made while wandering (not
   consecutive — a right turn made ten minutes and several backtracks ago
   still counts). Since which room the player is standing in in when that
   counter hits 3 depends entirely on which doors they happened to choose,
   there's no way to decide in advance which node of a pre-built tree
   should become the special encounter room, so `maze-data.js` generates
   the maze LAZILY instead — one room at a time, exactly when the player
   is about to step into it for the first time. Each room's exits are
   either a short, dead-end alcove (fully built immediately, since it has
   nowhere further to go — and, unless it belongs to the boss room
   specifically OR is attached to `FIRST_ROOM_OFF_START_INDEX` (the very
   first room generated off room0 — room0's own dead ends are unaffected,
   only the next one out), rolls the same even three-way `trapType` split
   every other level's dead/wrong rooms use: 1/3 tiger, 1/3 floor-collapse,
   1/3 genuinely empty, same "ambush the instant you're standing in it"
   convention as levels 12/17-19's own dead-end tiger traps and identical
   floor-collapse mechanics — that first-room-off-start exception forces
   "empty" unconditionally, so the player's very first step out of the
   start always gets a genuine look around before any hazard can appear,
   a rule shared identically across every level in this lazy-generation
   family (20/21/22) — `state.chasingTiger` is a separate slot from
   the boss room's own sneak-past tiger, so an ambient trap firing can
   never interfere with that mechanic or vice versa) or `pending: true`
   with `toRoom: null`;
   `MAZE.ensureRoom(exit, wantsBoss)` (called from `checkExits()` the
   instant a `pending` exit's trigger is crossed) is what actually
   generates the room on the other side, right then. Each open side
   independently has a 78% chance of continuing this way rather than
   dead-ending, deliberately biased so almost every junction really is a
   real 4-way intersection, per the request that most paths should lead to
   another one rather than the shallower dead-end-heavy trees levels
   16-18 use. (A branching-heavy tree built all at once, rather than only
   as far as the player actually explores, would be computationally
   enormous at this density — lazy generation is what makes that density
   affordable at all.) Turn direction is computed relative to the heading
   that got the player into their CURRENT room — clockwise compass order
   N→E→S→W→N, so a right turn is exactly one step clockwise from the
   previous exit's side (`isRightTurn` in `game.js`) — a formula that
   naturally treats going straight through a 2-exit room and doubling back
   the way you came as "not a right turn" without needing separate cases.

   The moment the counter clears 3 AND no boss room has been generated yet
   this life, the next room the player is about to enter (not a room
   they've already been in — retroactively changing an already-fixed room
   isn't possible, nor does it need to be, since "the next NEW room" is
   exactly what was asked for) becomes it instead of an ordinary room:
   `torches: []` (the one lightless room in the whole level) and exactly
   3 non-entry exits, shuffled — 2 plain dead-end alcoves, always built
   with `noTrap` set (the boss room's own two dead ends stay
   unconditionally safe regardless of what ordinary dead ends elsewhere
   roll) — and 1 straight-through corridor room (`isTigerRoom`, entry on
   one side, a real exit on the opposite side) with a tiger asleep at its
   hub center. The escape orb does NOT sit in this tiger room's own far
   branch — `attachFinalRoom` connects one more room straight through the
   tiger room's far wall, and THAT room (`isFinalRoom`, same
   entry-plus-orb-branch shape every other level's `finalRoom` already
   uses) is where the orb actually is, so reaching the goal means actually
   putting the tiger's own square behind you, not just walking to its far
   wall.

   The sneak mechanic itself lives entirely in `game.js`, not the shared
   `Tiger` module: `state.holdTimer` accumulates every frame the current
   move input stays nonzero and resets to 0 the instant it's released;
   `isRunning` is simply `holdTimer > RUN_HOLD_THRESHOLD` (0.16s) — so a
   quick tap (or several separate taps in a row) never crosses the
   threshold ("sneaking"), while holding a direction key down does almost
   immediately ("running"). No speed penalty is applied to sneaking; the
   need to keep releasing and re-pressing to stay under the threshold
   already makes it slower in practice without an artificial cap. The
   tiger only cares about run-vs-sneak once the player is actually past
   the tiger room's own entry branch (`Engine.isInsideRect` against
   `room.floors["b_" + room.entrySide]`) — the approach corridor leading
   in is unconditionally safe regardless of how it's walked, matching "the
   corridor they enter on... will not awake the tiger." From the hub
   onward (including the far corridor beyond the tiger, all the way to the
   escape orb), running at any point flips `state.tigerAwake`, at which
   point `Tiger.update()` takes over exactly like every other trap tiger
   in this project — the shared module fires its own roar/meow cue the
   instant `tiger.chasing` flips true and the scream cue the first time it
   sees the player moving after that, so "the usual scream and tiger
   sounds" needed no new plumbing at all, just calling into the same
   function every other level already does. Once awake it's a guaranteed
   catch, same `relocateChasingTiger` cross-room-following technique as
   every other trap tiger — fleeing back through the (now already proven
   safe) entry branch doesn't help once it's chasing.

   The tiger's dormant pose is new: `Tiger.drawSleeping(ctx, tiger, t)` in
   `shared/tiger-trap.js` (alongside `draw`/`drawEaten`, reusing the same
   `getSpriteCanvas()` pixel art — this is a genuinely reusable addition
   to the shared module, not level-21-only code, even though only level 21
   calls it so far). "Curled in" legs and body come from a uniform
   vertical squash (`SLEEP_CURL` 0.62) rather than touching the sprite's
   actual pixel grid — squashing pulls the leg rows up underneath the body
   for free, the same trick the ordinary `draw()` already uses for its own
   upper/lower split, just applied to the whole sprite at once instead of
   independently. "Eyes closed" is a small dark arc stroked directly onto
   the canvas at an approximate eye position, layered on top of the
   (squashed) sprite — deliberately not an edit to `SPRITE_ROWS` itself,
   since pinpointing the source art's actual eye pixels precisely enough
   to edit safely wasn't worth the risk for a pose this project only ever
   shows in one place. Three drifting "z"s complete it, each a third of a
   `SLEEP_Z_CYCLE` (2.2s) out of phase with the last so at least one is
   always visible, rising and fading via a `Math.sin(phase * PI)` envelope
   — the same rise-then-fall shape used elsewhere in this project (e.g.
   the collapse-overlay pulse in levels 12, 13, and 15) for anything meant
   to loop smoothly rather than snap.

   No purr sample exists in `Sounds/`, so `SFX.purr()` in `level21/audio.js`
   synthesizes one instead — a low triangle oscillator with a ~28Hz sine
   LFO riding its own frequency (the rhythmic "buzz" a real purr has, not
   a flat drone), firing once the instant the player first steps into the
   tiger's room.

   Verified live in-browser via real per-frame `update()` calls (not just
   direct state manipulation): forcing `rightTurnCount` to 3 and crossing
   any pending exit reliably produces a boss room with zero torches and
   exactly 2 dead-end + 1 tiger-room children; walking the tiger room's
   full danger zone (hub through the far corridor to the orb) via repeated
   short taps never wakes it and reaches a win; holding a direction key
   continuously from well inside the entry branch never wakes it either,
   confirming the entry corridor really is unconditionally safe regardless
   of hold duration; holding it continuously from the same starting point
   all the way through DOES wake the tiger the instant the player's
   position clears the hub boundary, and the ensuing guaranteed-catch
   chase correctly ends the run.

   A follow-up pass fixed two gaps: ordinary dead ends elsewhere in the
   maze were unconditionally safe (only the boss room's own three branches
   could ever hold anything dangerous), and the escape orb sat in the
   tiger room's own far branch rather than a room actually past it. Both
   fixed as described above — dead ends now roll the standard `tiger`/
   `floor`/`empty` split unless explicitly marked `noTrap`, and
   `attachFinalRoom` adds the one further room the orb now lives in.
   Re-verified with an updated Node harness (200 trials, random-walking
   with lazy generation exactly like a real client would): whenever the
   boss room is found, its tiger room now always has exactly 2 exits and
   no `escapeOrb` of its own, and the room one hop past it is always a
   genuine `isFinalRoom` with the orb, 1 exit, and no further branches;
   zero traps ever land on the boss room's own 2 dead ends; ordinary dead
   ends elsewhere land close to the intended even three-way split across
   thousands of samples. Confirmed live in-browser too, including that
   `state.chasingTiger` (ambient dead-end traps) and `state.sneakTiger`
   (the boss room's own tiger) stay fully independent — walking into a
   `tiger`-role dead end wakes and is caught by a normal instant-ambush
   trap tiger with zero effect on the sneak mechanic, and a full sneak run
   through the (now separated) tiger room and into the real final room
   still reaches `"won"` without ever touching `sneakTigerAwake`.

   That "instant-ambush" claim initially had a real bug in it, though: the
   very first version spawned and activated an ambient trap tiger inside
   `checkExits()`, at the exact moment of crossing INTO its room — placing
   it correctly at the room's true hub center, but then, because `exit`
   was truthy that same frame, immediately running it through
   `relocateChasingTiger()` anyway. That function's whole job is
   preserving an ALREADY-chasing tiger's gap distance across a room
   transition, computed from the player's position in the room just left
   — for a tiger that had never chased anyone yet and was only just
   placed in the room being entered, that's a meaningless calculation, and
   in practice it dragged the tiger onto (or very near) the player instead
   of leaving it at center. Fixed by moving the spawn/activate check out
   of `checkExits()` entirely and into its own step in `update()`, keyed
   off whatever room the player is ALREADY standing in this frame (exactly
   levels 12/17-19's own "dormant tiger tied to a room, wakes the instant
   you're found in it" pattern, evaluated a frame after the transition
   itself rather than mid-transition) — `relocateChasingTiger` then only
   ever runs for a tiger that was genuinely already chasing before this
   frame's exit crossing, which is the only case it was ever meant for.
   Re-verified with real per-frame `update()` calls: the tiger now
   reliably appears within a few px of the room's true (450,325) center on
   the first frame after entry — 220+ px from the player, who's still back
   in the entry branch — and visibly closes that gap frame by frame from
   there, instead of starting on top of the player.

22. **Hold Still, Then Run.** Level 21's lazy-generation room-chain shape
   reused wholesale — rooms are ordinary 4-way hubs (entry plus up to 3
   further branches), generated one at a time exactly when the player is
   about to step into a not-yet-built one, via `MAZE.ensureRoom` — with a
   second, independent mechanic layered on top, unrelated to level 21's own
   right-turn-counter boss room (there's no turn counting here at all). As
   in level 20, every room's 1-4 corner lights are ambient and meaningless
   (`ambientLights`), with one deliberate exception per the request: room0,
   the very start, keeps the plain 2-torch NW+SE diagonal placement every
   other undecorated room in this project defaults to (`diagonalTorches`)
   — its own "usual diagonal position," rather than joining the random
   ambient scheme immediately.

   Starting with the 4th room `buildMaze()` generates
   (`roomsGeneratedCount`), exactly one of that room's branches gets a
   locked exit. Nothing about it reads as locked — the corridor is a full,
   ordinary length, same floor color, no icon, no visual tell of any kind
   ("not visibly so," per the request) — the lock lives entirely in
   `exit.locked`, which `game.js`'s `checkExits()` checks before it ever
   checks `crossedTrigger()`: a locked exit's trigger is simply never
   evaluated, so walking all the way down it just stops the player at the
   corridor's own natural end, indistinguishable at a glance from an
   ordinary dead end. The only way through is standing completely
   motionless (`useVec.x === 0 && useVec.y === 0`) for `unlockHoldTime`
   (5) seconds anywhere in that room — `state.stillTimer` accumulates
   every frame movement is zero and resets to 0 the instant it isn't, and
   the unlock itself doubles as its own edge trigger: the moment
   `stillTimer` clears 5 with any locked exits still present, `game.js`
   flips every one of them back to `locked: false` and plays
   `SFX.doorUnlock()` (a real sample, `heavy-door-unlocking.mp3`) — the
   very next frame there are no locked exits left in the room, so the
   branch (and the sound) can never repeat without the timer first
   resetting and climbing back to 5 all over again.

   That 4th room's lock is the ONLY one ever wired to matter: `maze-data.js`
   picks one of its (shuffled) open sides and calls `attachSolutionChain`,
   which builds the whole rest of the level eagerly, right then, rather
   than waiting for `ensureRoom` to lazily fill it in later — the same
   "buildMaze() already knows exactly what belongs here" reasoning level
   19 uses for its own boss room's tiger-then-final-room tail. The chain is
   one plain, trap-free pass-through corridor, then a room with a sleeping
   tiger at its hub center (`isTigerRoom`), then the escape orb's own room
   straight through the tiger room's far wall (`isFinalRoom`, same shape
   every other level's `finalRoom` already uses) — "1 empty corridor and
   then the trap with the sleeping tiger," per the request. The 4th room's
   other two branches roll the ordinary continue/dead-end split and are
   never locked; finding which of the three doors is the (indistinguishable
   at a glance) locked one, and then actually waiting it out, is the whole
   puzzle, not guessing correctly among three otherwise-identical corridors.

   If the player leaves a room while one of its exits is STILL locked —
   backing out through a different door instead of waiting it out —
   `checkExits()` sets `state.lockDebtActive` for the rest of the life
   (checked at the exact moment a transition fires, by asking whether the
   room being LEFT still has any `locked` exit). From then on, every newly
   generated room independently has a 33% chance (`LOCK_DEBT_CHANCE`,
   `1/3`) of also getting a locked exit, on a random one of its own
   CONTINUING branches specifically (never a dead-end alcove — a lock
   guarding a cul-de-sac would just be pointless friction) — pure friction
   from here on, never solution-bearing, since the 4th room's branch is the
   only one the fixed tail is ever wired behind. Ignoring a later lock and
   pushing on some other way never actually costs the win, just a possible
   trip back to deal with it eventually. Dead ends keep the standard even
   three-way `tiger`/`floor`/`empty` trap-type split every other level in
   this family's wrong/dead rooms use, unrelated to either mechanic —
   except the very first room generated off the starting room
   (`FIRST_ROOM_OFF_START_INDEX`), whose dead ends are unconditionally
   forced "empty" regardless of the roll, same rule shared identically
   across every level in this lazy-generation family (20/21/22); room0's
   own dead ends are unaffected, only the next room out.

   Every room also gets a genuine two-way connection back through its own
   entry side, not just the earlier one-way corridor every level in this
   family originally had (`generateRoom` threading `opts.parentRoomId`
   through from `checkExits()`, which already knows which room it's
   leaving FROM at the exact moment it calls `MAZE.ensureRoom` on a fresh
   exit). Reported as "the locked door always seems to be behind me" —
   empirically, that wasn't actually a bias in which side got picked (the
   locked side and a room's own `entrySide` never coincided across
   thousands of sampled trials, and both were uniformly distributed), it
   was the real consequence of there being no way back once a wrong door
   had been chosen: since only one of the 4th room's three non-entry sides
   is ever the lock, three times out of four a player's first guess would
   be wrong, and with no return path that wrong guess was permanent. The
   4th room additionally remembers which of its sides is the real lock
   (`room.puzzleLockSide`) even after that exit's own `locked` flag has
   flipped to false — `checkExits()` re-arms it (sets `locked: true`
   again) the instant the player leaves via any OTHER exit, whether the
   lock had never been found at all or had already been solved and simply
   not used — the literal "if the player doesn't exit through the correct
   path, consider the puzzle restarted... locked again... unlocked via the
   same wait" request. Note the lock still can't be assigned to `entrySide`
   itself — a room only has 4 sides total and one is always spoken for by
   the connection back to wherever the player came from — but that no
   longer matters in practice now that returning to try again is always
   possible.

   The tiger room itself inverts level 20's own sneak-past-the-tiger
   mechanic rather than reusing it: "instead of having to sneak past the
   tiger, this time you have to run past the tiger and it won't wake up."
   `room.quarterTrigger` marks the point 25% of the way from the room's own
   entry spawn to its far spawn along whichever axis the player is
   traveling (computed once, at generation time, the same way level 20's
   `midTrigger` marks its own 50% point) — before that line, the player is
   held to `EARLY_ZONE_SPEED_MULT` (0.5x `MAX_SPEED`), a real, mechanical
   speed cap rather than just a suggestion, giving "players can not run in
   the very first part of the room" concrete teeth even though this
   engine has no other run/sneak speed distinction anywhere else. Past that
   line, full speed is available, and the wake condition inverts level 20's
   entirely: ANY single frame with zero movement input wakes the tiger
   (`!playerMoved`, no hold-duration grace period in either direction),
   while continuous movement at any point past the line keeps it asleep —
   "if they stop moving anywhere in the room after that the tiger will wake
   up and chase them," read completely literally. Once awake,
   `state.chasingTiger = state.raceTiger` hands off to the exact same
   `Tiger.update()`/`relocateChasingTiger` guaranteed-catch chase every
   other trap tiger in this project already uses — fleeing back through the
   entry branch doesn't help once it's hunting, same as everywhere else.
   The tiger's dormant pose reuses `Tiger.drawSleeping` verbatim (level 21's
   own addition to the shared module), and its purr on first entering the
   room plays the real `sleeping tiger purr.mp3` sample instead of level
   20's synthesized version, since this room only ever exists once per
   life and a real sample fit the sound the request specifically named.
   Both this tiger room and the final orb room past it drop fog of war
   entirely, same "a run/race challenge only works if you can actually see
   it and judge distance" reasoning level 20/21's own finales use.

   Verified via direct state manipulation: forcing `roomsGeneratedCount` to
   4 and generating reliably produces exactly one locked exit among that
   room's three branches, with `attachSolutionChain`'s corridor → tiger
   room → final room all wired correctly and the escape orb present only
   in the last of the three; `checkExits()` never fires a transition for a
   `locked` exit regardless of how far past its trigger the player's
   position is pushed; `state.stillTimer` climbing to 5 with a locked exit
   present flips it open and fires the SFX exactly once, never again on
   subsequent frames without an intervening reset; leaving a room with a
   lock still sprung reliably sets `lockDebtActive`, and generating further
   rooms afterward lands close to the intended 33% locked-continuing-branch
   rate over many trials, never landing on a dead-end alcove. In the tiger
   room specifically: holding still before `quarterTrigger` never wakes it
   (regardless of duration); a single motionless frame anywhere past that
   line wakes it immediately; continuous movement past the line all the
   way to the final room's own orb never wakes it and reaches `"won"`.
   Re-verified live in-browser with real per-frame `update()` calls
   (holding a direction key, releasing it mid-room, walking the full
   solution chain start to finish) with the same results. The backtracking
   fix and first-room-off-start exclusion were verified the same two ways:
   every sampled 4th room has a working, unlocked back-exit on its own
   `entrySide`; leaving via a wrong exit re-arms `puzzleLockSide` whether
   or not it had already been unlocked, while leaving via the correct one
   never does; and across hundreds of sampled mazes the very first room
   off the start never produced a `tiger`/`floor` dead end while room0's
   own dead ends and every room from the third generated onward still
   could. Live in-browser: crossed the (real, working) back-exit into the
   parent room, walked back in, confirmed the lock had re-armed, waited it
   out again for real, and reached the solution corridor.

23. **Portal Progression.** Level 22's lazy wandering-maze shape (level 20's
   own `ensureRoom` technique) reused for exactly one purpose: giving the
   player somewhere genuine to explore before the level reveals what it
   actually is. `state.stage` (0-4) is the level's real spine, and it's a
   completely different kind of state than every other level's `phase` —
   `phase` still tracks playing/eaten/falling/won same as always, `stage`
   tracks which of five entirely different MAZE shapes is currently live,
   rebuilt from scratch (`buildMazeForStage(state.stage)`) on every
   transition, same "reroll everything" convention every lazy-gen level in
   this project already follows on death.

   **Stage 0** is the wandering maze itself: every room, uniformly, shows
   the plain 2-torch diagonal ("upon first entering the level, the lights
   in every room are the standard diagonal" — deliberately NOT level 20/
   21's own per-room random ambient scheme, since there's no "meaningless
   hint" fiction to maintain here). Dead-end alcoves roll a trap type same
   as ever, except a brand new fourth option, `portal`, is weighted well
   above the original even three-way tiger/floor/empty split (0.4/0.2/0.2/
   0.2) — "more of the portal traps" — and is entirely excluded from the
   first `PORTAL_SAFE_ROOM_COUNT` (3) rooms generated, so the player always
   gets a genuinely portal-free look around first. Separately, and more
   strictly, the very first room generated off the starting room
   (`FIRST_ROOM_OFF_START_INDEX`) forces "empty" unconditionally — tiger
   and floor included, not just portal — same rule shared identically
   across every level in this lazy-generation family (20/21/22); room0's
   own dead ends are unaffected. Every stage-0 portal is
   unconditionally `portalTrue: true` — there's no wrong direction yet to
   fail at, so whichever one the player happens to find first is simply
   the level's real first checkpoint.

   The purely-random roll above has no upper bound on how long the FIRST
   portal can take to find, which turned out to matter in practice — a
   player who kept landing on the ~60% "no portal" side of the coin could
   wander a genuinely long while. `game.js` tracks two streaks across
   every stage-0 room transition (`updateStreaksAndCheckForce`), including
   transitions into already-built rooms, not just freshly-generated ones:
   consecutive exits taken in the identical compass direction
   (`sameDirectionStreak`), and consecutive turns in the same rotational
   direction (`turnStreakCount`/`turnStreakDir`, using the same clockwise
   `DIR_INDEX` formula level 20/21's own right-turn counters already
   establish — a right turn is one step clockwise from the heading that
   led into the current room, a left turn one step counter-clockwise; a
   straight-through neither extends nor breaks a turn streak already in
   progress, since it was never a turn either way, while a genuine reversal
   resets it). Once either streak clears its threshold (4 for straight
   repetition, 3 for consecutive turns the same way — "if the player makes
   a complete circle") the NEXT room about to be lazily generated
   (`exit.pending`) is generated with `opts.forcePortal: true`, which
   `maze-data.js`'s `generateRoom` uses to pick one random open side and
   unconditionally attach a real, `portalTrue: true` dead end there via
   `attachForcedPortalDeadEnd` (skipping the normal roll for that one
   side only — every other side of that same room still goes through the
   ordinary `attachPending`/`attachDeadEnd` split, unaffected). This only
   guarantees the room CONTAINS a portal somewhere among its branches, not
   that the player immediately walks into it, and only ever applies to
   stage 0 (guided stages 1-4 already place their one portal
   deterministically and never call any of this) — otherwise nothing about
   generation changed, matching the request precisely.

   **Stages 1-4** abandon the wandering shape entirely for something fixed
   and small: three hub rooms in a dead-straight line, all in ONE compass
   direction — but unlike the level's first version, that direction is no
   longer tied to the stage number. `buildGuidedStage(stageNum)` rolls a
   fresh `lightCount` (1-4) independently every time a stage is built,
   feeding it through the exact same `DIRECTION_FOR_LIGHT_COUNT` table
   level 19/20 already established (1=W, 2=N, 3=E, 4=S) to pick that
   stage's one safe direction — so the sequence a player actually sees
   across a full run is whatever four (or fewer, on a restart) directions
   happened to roll, not a fixed W/N/E/S march. Only roomA — the room the
   player is standing in the instant they recenter after falling through
   the previous portal — actually shows the `cornerLights(hub, lightCount)`
   hint (`makeGuidedRoom`'s new `lit` parameter, true only for that one
   call). RoomB, roomC, and the stage's own terminus (a portal, or for
   whichever stage turns out to be last, the real final room) are all
   built with `torches: []` — deliberately unlit, so "you fall through the
   portal, see some assortment of lights, go that direction" is the ONLY
   confirmation the player ever gets; the two rooms after that require
   holding onto the remembered direction with nothing further to check it
   against. Unlike stage 0's lazy generation, the whole stage is still
   built eagerly up front — it's tiny, fully determined once `lightCount`
   is rolled, and there's no reason to defer any of it. Every one of the
   three rooms' non-correct exits leads to a short dead-end alcove holding
   a FALSE portal (`portalTrue: false`) — this IS the entire "took any
   other path than the lights indicated, restart from the beginning" rule;
   there's no separate wrong-turn mechanic layered on top, a wrong turn
   just walks the player into a portal that happens to be false. The third
   room's own correct exit is a TRUE portal for whichever stages aren't
   last (advancing into a brand new stage with its own freshly-rolled
   light count and direction) or, for the stage that IS last, a real
   `finalRoom` with the actual escape orb instead of any portal at all —
   reusing the family's ordinary final-room shape, just unlit like every
   other non-first room on the path, rather than inventing a fourth kind
   of portal.

   **What a portal actually does**, `game.js`: any dead-end room with
   `trapType === "portal"` fires the exact same proximity check as the
   floor-collapse trap (`FLOOR_TRAP_TRIGGER_DIST` from the room's own hub
   center) but branches on `room.portalTrue` — true calls
   `triggerPortalAdvance()`, false calls the ordinary `triggerFall()`.
   Both play the identical falling-hole visual (`drawFallingSequence`,
   copied verbatim from every other level's own comic collapse), so
   there's no visual tell between a portal that's about to help you and
   one that's about to kill you — same "not visibly so" ethos level 22's
   locked door already established for this family. The only thing that
   differs is the SOUND: `triggerFall()` keeps the usual
   `SFX.fallWhistle()` + `Engine.playFallScream()` pairing (a genuine
   death, whether from a false portal, the ambient tiger, or the ambient
   floor trap), while `triggerPortalAdvance()` calls `SFX.portalFallCue()`
   instead — the real `Ah portal fall.mp3` sample, and no scream at all,
   per the request that level-progression portals replace the falling-
   scream cue specifically. That cue itself was swapped once already
   (originally `hmm long.mp3`/`hmm short.mp3`, picked at random) and
   carries an echo effect on top, added in a follow-up request and tuned
   entirely by rendering the exact node graph through an
   `OfflineAudioContext` and inspecting the actual output samples rather
   than by ear (this assistant can't hear the result any more than it can
   see one): a feedback `DelayNode` (`ctx.createDelay`'s own first
   argument is the node's MAXIMUM delay and silently clamps `delayTime`
   past it, not just an initial value — worth remembering, since it cost a
   debugging pass) with the delay set past the sample's own audible tail
   (2.0s, needed since `Ah portal fall.mp3` runs a genuine ~2s of content
   inside a 3s file) rather than the file's total length, or the repeat
   overlaps the original and reads as a slightly longer decay instead of a
   real echo — confirmed both ways by inspecting windowed RMS energy in
   the rendered output for a second (and third, and fourth) rise-then-fall
   bump timed exactly at the delay interval, not just a monotonic decline.
   A separate real bug surfaced the same way: an earlier version gave the
   wet (echo) signal its own independent fade starting the instant the
   sound played, which had already decayed it to near-silence by the time
   the first delayed copy actually arrived — the feedback gain (0.5, each
   repeat roughly half the last) is what should carry the decay, not a
   second competing timer. `state.pendingAdvance` is the only thing
   distinguishing true from false once the fall animation is already
   playing — set by whichever trigger fired, read once the shared
   `FALL_DURATION` timer runs out, to
   decide between `advanceStage()` (next stage's fresh maze, recentered at
   its own start) and `resetToStageZero()` (all the way back to a brand
   new stage-0 maze) — a true portal and every other kind of death are
   visually identical all the way through, differing only in that one
   branch at the very end.

   Verified via direct state manipulation: `buildStage0Maze()` sampled
   across many trials never produces a `portal` trap type among the first
   3 generated rooms and lands close to the intended 40% rate afterward;
   `buildGuidedStage(n)` sampled across many trials always rolls a
   `lightCount` uniformly across 1-4, always produces exactly one correct
   compass exit per room matching `DIRECTION_FOR_LIGHT_COUNT[lightCount]`,
   exactly 2 (room A) or 1 (rooms B/C, since entry consumes one side)
   false-portal dead ends elsewhere, torches present ONLY on roomA (rooms
   B/C and the terminus all resolve to `torches: []`), and a true portal
   or a real `finalRoom` with a working `escapeOrb` at the very end
   depending on whether more stages remain. Live in-browser: falling into
   a false portal in a guided stage reliably plays the ordinary fall
   whistle/scream and lands back in a fresh stage-0 maze; falling into
   stage 0's own (always-true) portal reliably plays a hmm sample instead
   and advances into a freshly-lit, freshly-directioned stage-1 corridor
   whose roomB/roomC are confirmed dark; chaining four correct directions
   in sequence — reading each one fresh from whatever roomA happened to
   roll, not a fixed W/N/E/S march — through their respective portals
   reliably reaches the real final room and wins.

24. **The Minotaur's Maze.** A composite level rather than a new mechanic
   of its own: `room0` is the only room in the whole level with all four
   corner lights lit at once (every other room's light state means
   something specific; this one just marks "the choice point"), and its
   four sides lead to four independent, borrowed-mechanic paths, each a
   3-room (or, for the fourth, 4-room) light-coded chain terminating in
   its own set piece:
   - **Path A** reuses level 20's light-COUNT code (1=W, 2=N, 3=E, 4=S)
     verbatim, including its wrong-turn tiger/floor traps. Its dead end,
     after a 2s dwell, reveals one color from the Atmosphere Factory's own
     ten-color palette via the same drifting-mist technique level 15 uses
     for its hidden-room reveals — just one fixed puff-set instead of
     per-room, since there's only ever one color to show here.
   - **Path B** reuses level 18's direct pointing-torches code (two
     lights flank the correct exit). Its dead end, after a 2s dwell,
     reveals a Roman numeral I-X — the same ring numbering levels 12/15
     already use for their ten hidden branch rooms.
   - **Path C** reuses level 19's inverted pointing-torches code (two
     lights flank a side, the correct exit is the OPPOSITE side,
     restricted to a left/right turn so "straight ahead" is never the
     false read — level 19's own constraint, reused unchanged). It
     terminates in a large, fog-free room holding a new hazard,
     `shared/minotaur.js`: a patrolling NPC (drawn from the real
     `minotaur.png` reference art, mirrored to face its direction of
     travel with a walk-cycle bob rather than a pixel-extracted sprite
     like `Tiger`) that never chases or catches the player — it just
     paces a fixed waypoint loop, "notices" the player after a short
     dwell (firing a one-shot `Minotaur hello..mp3`), and occasionally
     speaks one of three flavor-line phrase clips while the player
     lingers (each at most once ever, never closer than 8s apart — an
     edge-triggered "already fired" flag per line, the same one-shot
     pattern `Tiger`'s own wake cue already established, not a generic
     cooldown utility). The room also has several hidden (invisible but
     walkable) decoy wall-paths that lead nowhere, added via the
     project's existing `hiddenKeys`-per-room convention.
   - **Path D** has no code to read at all — its torches sit at random
     (but never all four, room0's own reserved look) corner positions
     purely for decoration, every exit is equally valid, and wrong turns
     are plain trap-free dead ends (`makePlainDeadEnd`, deliberately
     omitting the trap roll the other three paths' wrong turns keep).
     It ends in a plain dead end with one hidden path (an invisible floor
     rect, same `hiddenKeys` convention as Path C's decoys) into a
     repurposed Atmosphere Factory room.

   **The Atmosphere Factory room** reuses level 15's `ROOM` rect,
   `hiddenRoomsList()` ring, and ten-tile floor grid outright — its
   horizontal center (450) already matches this file's own hub
   convention, so the generic `branchRect`/`connect()` machinery every
   other room in this level uses wires straight into it with no bespoke
   geometry needed. Its mechanic is different from level 15's full
   ten-step sequence, though: the room's own north exit is an electrified
   door (level 15's `wallBlock`/`wallContactZone` stun-until-passable
   pattern, reused unchanged) gated on three independently-earned
   conditions instead of one puzzle — stepping the one tile matching Path
   A's revealed color (`state.stoneActivated`), pressing the one
   hidden-ring button matching Path B's revealed numeral
   (`state.hiddenRoomActivated`), and having triggered the Minotaur's
   hello in Path C's room (`state.minotaurTriggered`); `state.doorUnlocked`
   is just the AND of all three, recomputed every frame. The other nine
   hidden-ring buttons keep level 12's usual button-role assortment
   (falseCollapse/death/tiger, plus the same timed collapse race and
   `COLLAPSE_DURATION` squish) — but the one CORRECT button (Path B's
   target) deliberately never starts that timer at all, activating
   cleanly with its own calm `safeConfirm()` chime instead of
   `collapseAlarm()`, matching the request that the correct room "will
   not trigger the timer death as normal."

   Beyond the door: a second large, fog-free room (the Escape Room) with
   the level's escape orb and a second Minotaur instance patrolling its
   own waypoint loop — ambiance only at this point, since Path C already
   satisfied the door's third condition — that plays a one-shot
   `Minotaur escape cue.mp3` once the player has walked far enough in
   (`room.deepTriggerY`, a plain distance-from-entry threshold).

   As with every room-chain level in this family, the ENTIRE maze
   (topology, wrong-turn trap rolls, and both hint indices/button-role
   assignment) rerolls fresh via `buildMaze()` on every death — a
   `falseCollapse`/`death`/tiger catch anywhere in any of the four paths
   sends the player back to a brand new room0 with fresh hints, not a
   forgiving "keep your progress" respawn.

   Verified via direct state manipulation (300 rerolled `buildMaze()`
   calls checked for dangling room references and correct button-role
   distribution; live-page probes confirming the full three-condition
   door sequence — dwell reveals, tile activation, correct-button
   activation without triggering `collapsing`, the gated exit refusing to
   fire locked and succeeding once unlocked, and reaching the escape orb
   landing in `"won"` — plus separately confirming a `falseCollapse`
   button still starts and expires into `"squishing"`, a `death` button
   still triggers `"dying"`, room0 always shows exactly 4 torches, and
   the door's contact zone still stuns while locked).

25. **Ask the Other Statue.** A sixth sub-family of one — the Knights and
   Knaves riddle, built up from first principles across three rooms
   instead of dropped on the player pre-assembled. `state.roomId`
   ("room1"/"room2"/"room3") selects which room's floors/statues/tokens
   are live, same room-chain convention levels 17-20 use, except here all
   three rooms reuse the *identical* `ROOM`/`ENTRY_VERT` template
   (`MAZE.rooms.room1/2/3` in `maze-data.js`) rather than each occupying a
   different patch of the coordinate space — harmless, since only one is
   ever rendered/collided against at a time.

   **The query mechanism — a WHO/DOOR token altar, replacing the single
   bare lever the mechanism used to be.** Walking over a WHO pickup
   (`self`, or — once discovered in room 2 — `other`) sets
   `state.carriedWho`; walking over a DOOR pickup sets `state.carriedDoor`
   the same way (`checkTokenPickups()` — idempotent re-acquisition, no
   edge-triggering needed, since carrying isn't a one-shot action). Both
   are cleared on every room transition and on `resetToStart()` — a token
   only ever makes sense within the room it came from. Walking into an
   altar zone (`checkAltars()`, edge-triggered per altar) while carrying
   both fires `fireAltar()`; each statue's own altar seals after firing —
   same one-shot spirit the original bare lever had, just requiring two
   tokens deposited together instead of one touch.

   **Room 1 — self, verified.** One statue, one door, dead-centered, zero
   real risk. `room1Truthful` (rolled once) is this room's one statue's
   fixed nature; ground truth is always "yes, this is the way" (it's the
   only door there is), so the query's answer reduces to `room1Truthful`
   directly. The door always eventually works — there's nothing else it
   *could* lead to — but if the answer was a deny and the player crosses
   the threshold anyway, the FIRST crossing bounces them back a short,
   harmless distance (`state.room1.bounced`, `SFX.bounceThud()`) rather
   than letting them straight through; the second crossing lets them
   pass. This is the whole lesson, entirely non-punishing: sometimes the
   statue's self-report checks out on the first try, sometimes it takes a
   "wait, that wasn't right" beat first — either way you get through,
   nothing is ever lost.

   **Room 2 — self vs other, contrast.** Two statues, opposite session-
   rolled natures (`room2NatureA`/`room2NatureB`, always one true one
   false), a real `room2CorrectDoor`. `room2Query(statueKey, who, door)`
   is the actual proof, not asserted: Self reports `nature ? (door===
   correct) : !(door===correct)` — since the two natures are always
   opposite, querying the SAME door on both statues via Self always
   produces opposite answers regardless of what the correct door actually
   is, so it's provably contradictory no matter how many times or which
   door it's tried on, not just unlucky on one particular session. Other
   reports the OTHER statue's own opinion filtered through the querying
   statue's nature — working both nature assignments (X truthful/Y lying,
   X lying/Y truthful) always collapses to `!(door===correct)`: a
   guaranteed, invertible liar regardless of which statue answers. An
   Other token sits in the room "not explained," per spec — no tutorial
   text anywhere in this project, so its only introduction is being
   physically there to find. Wrong-door failure here is recoverable, not
   a hard fail: crossing the wrong threshold plays `SFX.bounceThud()` and
   repositions the player back to room 2's own spawn, no phase change, no
   reset — still a teaching room, just one with two real doors instead of
   one fake one.

   **Room 3 — final chamber.** The original single-room version's own
   wiring, untouched: `trapDoor`/`correctDoor` rolled once, whichever
   statue answers a query always ends up pointing at `trapDoor` regardless
   of which altar it was fired from or which statue happens to be which
   (see the classic-riddle proof this project's earlier single-room
   version already established), `buildPulsePath`/`pointAlongPath` for the
   travel animation, and the door-identity-keyed left/right arm angle
   (`armState==="A"` always left, `"B"` always right — no relative-
   position degenerate case to default an arbitrary side for). The only
   thing that changed is what fires it: the altar rejects anything but
   WHO=`other` (`fireAltar()` returns early with `SFX.leverJammed()` on a
   Self attempt, consuming nothing), matching the riddle's actual
   requirement — asking a statue about itself never helped, in any of the
   three rooms.

   **The commit step** closes the "stand between both doors having
   already seen the answer, pick after" loophole a purely informational
   one-shot doesn't fully solve on its own: a commit lever at each door's
   own mouth (`commitTo()`), independent of the query altars. Pulling one
   is final — `state.room3.sealedDoor` is set to whichever door *wasn't*
   chosen and its floor rect is dropped from `currentFloorList()`
   entirely that frame (a real portcullis, not a visual — confirmed via
   `Engine.resolveFloor` refusing to resolve any desired position inside
   the sealed branch, same "excluded from the floor union" technique
   level 14's Invisible Door uses), and if the chosen door wasn't
   `correctDoor`, `triggerFall()` fires immediately rather than waiting
   for the player to walk the rest of the way into the trap zone. The
   original point-based `trapTriggerY` check remains, unconditionally, as
   the fallback for a player who wanders straight into `trapDoor`'s branch
   without ever touching a commit lever at all. `resetToStart()` clears
   `committed`/`sealedDoor` (transient per-attempt state — a fresh attempt
   finds both doors open again) but leaves every altar's own sealed/armed
   state alone, same "broken stays broken, only transient failure state
   resets" convention every other room+rocks level already follows.

   **Statues, sprite, and arm** are otherwise unchanged from the single-
   room version: `statue.png`/`sword.png` (background flood-filled to
   transparent, the sword a tight 16x122 crop of the staff the statue was
   already holding, erased from the body art at that same spot so nothing
   doubles up), `resolveStatueObstacles()` (solid, `STATUE_COLLIDE_R`
   30px, pushed out along the gap vector same shape as `Tiger.update()`'s
   own resolution), and `drawStatue()` — except it now takes a `mode`
   param, since rooms 1-2 need a completely different axis than room 3.
   `mode: "vertical"` (rooms 1-2, self-report) maps `null`→a relaxed idle
   tilt (`ARM_IDLE_TILT`, deliberately NOT dead-vertical, so it's never
   confused with a firm answer), `false`→straight down (`ARM_DENY`),
   `true`→a full flip to straight up (`ARM_AFFIRM`). `mode: "horizontal"`
   (room 3) is the original door-identity-keyed left/right logic,
   untouched. `armSwing(positive)` in `audio.js` picks up an optional
   pitch nudge for the vertical axis (up for affirm, down for deny, flat
   for room 3's call site, which omits the argument) so the two answers
   read as different events even before the arm itself is visible through
   fog.

   Verified via direct state manipulation for every room's logic — room
   2's `room2Query` checked live against the actual rolled natures/correct
   door for both doors, confirming Self always contradicts between A/B
   and Other always agrees; room 1's bounce-then-pass on a forced deny;
   room 2's wrong-door bounce vs. correct-door advance; room 3's Self
   rejection at the altar, Other correctly waking the *other* statue's
   arm to `trapDoor`, a correct commit provably sealing the trap door
   (`Engine.resolveFloor` can no longer resolve into it) and a wrong
   commit triggering an immediate fall, the point-based fallback trap
   still firing for an uncommitted wrong-door wander, and a correct-door
   win reachable with or without ever having committed — then a full real
   walk-through (genuine per-frame `getMoveVec()`-driven movement, not
   direct position pokes) chaining all three rooms start to finish:
   collecting both tokens, depositing at an altar, reading the statue's
   answer, bouncing off room 1's harmless deny and passing on the second
   try, reading room 2's Other-query agreement and walking the correct
   door, then room 3's full altar → pulse-travel → commit → correct-door
   sequence into `"won"`.

## Conventions worth knowing before editing

- **Cache-busting**: bump `?v=N` on any script tag whose file you edit —
  the dev server / browser will otherwise serve a stale copy. This isn't
  optional bookkeeping: level 10's `maze-data.js` was edited (task 99,
  the outer-path geometry fix) without bumping its `?v=1`, and a real
  browser that had visited the page before that edit kept serving the
  pre-fix file indefinitely — silent mismatch against the current
  `game.js`, symptom was a fully black screen with zero response to
  input. Every edited file's version needs bumping, not just the one you
  were thinking about when you started the change.
- **Hidden = invisible-but-walkable**: a "hidden" branch/corridor is a
  normal floor rect that's simply never drawn (via `hiddenFloorKeys` or,
  for level 16's outer path, by never being added to `MAZE.floors` at
  all). There's no separate "fog of unknown" system — discovery is
  purely "you walked into the dark and it turned out to be floor."
  Overlap margins between adjacent rects are generally kept generous
  (~30-40px, well past `playerR`'s 26px pinch-point minimum) to avoid
  corner-snagging.
- **Session-persistent state doesn't reset on death/retry.** Rolled-once
  values (`buttonRoles`, `rockCount`, `pathUnlocked`/`lightRevealed`
  flags) survive a `resetToStart()` — only transient failure state
  (timers, phase, position) resets. Only a full page reload re-rolls
  anything.
- **Geometry bugs are the slow category.** Logic/state-machine bugs are
  usually a quick harness check. Spatial bugs (rect gaps/overlaps,
  especially across multiple symmetric variants like levels 8-10's 10
  rooms × 4 wall sides) need a walk-the-path verification, not just a
  state assertion — budget more time for those.

## Not yet done (known follow-ups, unprompted)

- `style.css` and the hazard SFX set (`buttonClick`/`zapBuzz`/`deathZap`/
  `collapseAlarm`/`squishThud`/`winChime`) are still copy-pasted
  per-level rather than shared — real duplication, low urgency.
- The room+rocks family's `maze-data.js` (ROOM rect + `hiddenRoomsList()`)
  is ~90% identical across levels 8-10 — a shared layout generator would
  remove that copy-paste if more variants are planned.
