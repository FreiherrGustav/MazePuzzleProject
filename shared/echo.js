// Echo -- record-and-replay "previous incarnation" system (Chamber of Echoes).
//
// While a life is running, the system samples the player's position at a
// fixed rate (SAMPLE_HZ) against the life's own clock. When the player dies,
// that recording is kept as an "echo": on the next life it replays from the
// start of the life, in lockstep with the new player (same clock), and when
// the recording runs out it SETTLES -- it stays where the previous life
// ended, standing in for the body that is no longer there.
//
// Why this is deterministic without any physics replay: an echo never
// simulates anything. It just plays back recorded positions by elapsed time,
// so frame-rate differences between lives (Engine.startLoop clamps dt to
// 0.05s but is otherwise variable) cannot make it drift. Anything that wants
// to react to an echo (a plate, a door) just reads Echo positions the same
// way it reads the player's.
//
// Same IIFE-and-global convention as Tiger/Minotaur/DialPedestal. Opt-in via
// tools/levels.json ("modules": ["echo"]).
"use strict";

const Echo = (() => {
  const SAMPLE_HZ = 30;
  const STEP = 1 / SAMPLE_HZ;
  const MOVING_SPEED = 12; // px/s below which a replaying echo reads as standing still

  function create(opts) {
    opts = opts || {};
    const sys = {
      maxEchoes: opts.maxEchoes || 2,
      lifeTime: 0,
      rec: [],
      echoes: [], // { samples:[{x,y}], t, settledFired }
    };

    // Start a fresh life: restart the life clock, start a new recording at
    // (x,y), and rewind every existing echo to its own beginning.
    function beginLife(x, y) {
      sys.lifeTime = 0;
      sys.rec = [{ x, y }];
      for (const e of sys.echoes) { e.t = 0; e.settledFired = false; }
    }

    // Call once per playing frame with the player's post-collision position.
    // Samples land on the fixed STEP grid of the life clock, so the stored
    // recording is independent of the frame rate it was made at.
    function record(dt, x, y) {
      sys.lifeTime += dt;
      while (sys.rec.length * STEP <= sys.lifeTime) sys.rec.push({ x, y });
    }

    // Advance every echo's playback clock. Only call on playing frames, in
    // lockstep with record(), so echoes and the player share one clock.
    function advance(dt) {
      for (const e of sys.echoes) e.t += dt;
    }

    // The player died at (x,y): close the recording with the exact death
    // position and keep it as the newest echo (dropping the oldest when over
    // the cap). Call at the moment of death, before the death animation.
    function commitDeath(x, y) {
      sys.rec.push({ x, y });
      sys.echoes.push({ samples: sys.rec, t: 0, settledFired: false });
      while (sys.echoes.length > sys.maxEchoes) sys.echoes.shift();
      sys.rec = [];
    }

    function setMax(n) {
      sys.maxEchoes = n;
      while (sys.echoes.length > n) sys.echoes.shift();
    }

    function clear() { sys.echoes.length = 0; }

    // Current state of every echo: position, whether it has finished its
    // replay (settled), a rough velocity for drawing, and a stable index.
    function states() {
      const out = [];
      sys.echoes.forEach((e, index) => {
        const n = e.samples.length;
        const f = e.t * SAMPLE_HZ;
        const i = Math.floor(f);
        if (i >= n - 1) {
          const last = e.samples[n - 1];
          out.push({ x: last.x, y: last.y, vx: 0, vy: 0, settled: true, moving: false, index, echo: e });
        } else {
          const a = e.samples[i];
          let b = e.samples[i + 1];
          if (Math.hypot(b.x - a.x, b.y - a.y) > 100) b = a; // a fall or climb: jump, never slide between
          const u = f - i;
          const vx = (b.x - a.x) * SAMPLE_HZ, vy = (b.y - a.y) * SAMPLE_HZ;
          out.push({
            x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u,
            vx, vy, settled: false, moving: Math.hypot(vx, vy) > MOVING_SPEED, index, echo: e,
          });
        }
      });
      return out;
    }

    return { sys, beginLife, record, advance, commitDeath, setMax, clear, states, SAMPLE_HZ };
  }

  return { create, SAMPLE_HZ };
})();
