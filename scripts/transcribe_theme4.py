"""
Transcribes the string section PLUS Harp and Keyboards out of 'maze
puzzle theme 4.mid' into the same [startSec, durSec, midiNote, velocity,
partIndex] note-list format shared/music-data.js already uses for theme
2 -- see shared/music.js, which resynthesizes MUSIC_DATA.notes live with
Web Audio oscillators (no actual .mid playback at runtime).

Tracks used: 26-30 (Violin 1, Violin 2, Viola, Cello, Contrabass -- the
sustained/bowed voices, PART_TONE indices 0-4), plus 19 (Harp) and 20
(Keyboards/piano) as new PART_TONE indices 5-6, given a plucked/struck
envelope in music.js rather than the strings' bowed one (see PLUCKED_PARTS
there) since a harp/piano note decays on its own rather than being held.

Drops each part's single note-0 "keyswitch" artifact at the very start
where present, same cleanup the original theme-2 transcription applied
(harp/keyboards don't have one, but the check is harmless either way).

One-off asset build script -- not part of the runtime. Writes
shared/music-data-2.js (kept alongside the original as MUSIC_DATA_2,
rather than overwriting MUSIC_DATA, so both themes are selectable).
"""
import json
from pathlib import Path
import mido

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "maze puzzle theme 4.mid"
OUT = ROOT / "shared" / "music-data-2.js"

# track index -> (part name, PART_TONE index in music.js)
PARTS = [
    (26, "violin"),
    (27, "violin2"),
    (28, "viola"),
    (29, "cello"),
    (30, "contrabass"),
    (19, "harp"),
    (20, "keyboards"),
]


def tempo_map(mid):
    """[(abs_tick, tempo_usec_per_beat), ...] from track 0, sorted."""
    events = []
    t = 0
    for msg in mid.tracks[0]:
        t += msg.time
        if msg.type == "set_tempo":
            events.append((t, msg.tempo))
    if not events or events[0][0] != 0:
        events.insert(0, (0, 500000))
    events.sort(key=lambda e: e[0])
    return events


def make_tick2sec(mid):
    events = tempo_map(mid)
    tpb = mid.ticks_per_beat

    def tick2sec(tick):
        sec = 0.0
        for i in range(len(events)):
            seg_start_tick, seg_tempo = events[i]
            seg_end_tick = events[i + 1][0] if i + 1 < len(events) else tick
            if tick <= seg_start_tick:
                break
            span = min(tick, seg_end_tick) - seg_start_tick
            if span > 0:
                sec += (span / tpb) * (seg_tempo / 1_000_000)
            if tick <= seg_end_tick:
                break
        return sec

    return tick2sec


def extract_part(mid, track_idx, part_idx, tick2sec):
    track = mid.tracks[track_idx]
    t = 0
    open_notes = {}  # note -> (abs_tick_start, velocity)
    out = []
    for msg in track:
        t += msg.time
        if msg.type == "note_on" and msg.velocity > 0:
            open_notes[msg.note] = (t, msg.velocity)
        elif msg.type == "note_off" or (msg.type == "note_on" and msg.velocity == 0):
            if msg.note in open_notes:
                start_tick, vel = open_notes.pop(msg.note)
                if msg.note == 0:
                    continue  # keyswitch artifact, same cleanup theme 2 needed
                start_sec = tick2sec(start_tick)
                dur_sec = tick2sec(t) - start_sec
                out.append([round(start_sec, 3), round(max(dur_sec, 0.01), 3), msg.note, vel, part_idx])
    return out


def main():
    mid = mido.MidiFile(SRC)
    tick2sec = make_tick2sec(mid)

    all_notes = []
    for part_idx, (track_idx, name) in enumerate(PARTS):
        notes = extract_part(mid, track_idx, part_idx, tick2sec)
        print(f"{name}: {len(notes)} notes")
        all_notes.extend(notes)

    all_notes.sort(key=lambda n: n[0])
    duration = max(n[0] + n[1] for n in all_notes)

    parts_names = [p[1] for p in PARTS]
    lines = []
    lines.append("const MUSIC_DATA_2 = {")
    lines.append(f"  duration: {round(duration, 3)},")
    lines.append(f"  parts: {json.dumps(parts_names)},")
    lines.append("  notes: [")
    for n in all_notes:
        lines.append(f"    [{n[0]},{n[1]},{n[2]},{n[3]},{n[4]}],")
    lines.append("  ],")
    lines.append("};")
    OUT.write_text("\n".join(lines), encoding="utf-8")
    print(f"wrote {OUT} -- {len(all_notes)} notes, duration {duration:.3f}s")


if __name__ == "__main__":
    main()
