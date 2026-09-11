"""
Generates level16's ten colored-stone tile images from the source
'color stone.jpg' (a gray stone tile with a cyan glowing rune pattern).

Isolates the glow (high-saturation, cyan-hued pixels) via an HSV mask,
leaving the gray stone frame untouched, then recolors the glow region
to each of level16's ten palette colors -- producing a "lit" (vivid,
full-brightness glow, used once a tile has been stepped on) and a
"dull" (muted, low-saturation, unstepped) variant per color, so the
color is always identifiable at a glance but visibly brightens on
activation.

One-off asset build script -- not part of the runtime. Re-run only if
'color stone.jpg' changes.
"""
import colorsys
import math
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "color stone.jpg"
OUT_DIR = ROOT / "level16" / "stones"
OUT_SIZE = 128  # square render target; canvas scales down at draw time

COLORS = [
    ("red", "#e5484d"), ("orange", "#f5a623"), ("yellow", "#f2d94e"),
    ("green", "#3ecf6c"), ("teal", "#22c7c7"), ("blue", "#4c8dff"),
    ("violet", "#9b6bf2"), ("magenta", "#e964c6"), ("brown", "#b5651d"),
    ("white", "#f0f0f0"),
]

CYAN_HUE_DEG = 180.0  # source glow's hue center


def hex_to_hsv(hexstr):
    hexstr = hexstr.lstrip("#")
    r, g, b = (int(hexstr[i:i + 2], 16) / 255 for i in (0, 2, 4))
    return colorsys.rgb_to_hsv(r, g, b)


def hue_dist_deg(h1, h2):
    d = abs(h1 - h2) % 360
    return min(d, 360 - d)


def build_variant(src_img, target_hue, target_sat, sat_scale, val_scale, val_floor):
    w, h = src_img.size
    src = src_img.convert("RGB")
    out = Image.new("RGB", (w, h))
    sp = src.load()
    op = out.load()
    for y in range(h):
        for x in range(w):
            r, g, b = sp[x, y]
            hh, ss, vv = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            hue_deg = hh * 360
            # Soft mask: how "glow-like" is this pixel (saturated + near cyan)?
            sat_component = max(0.0, min(1.0, (ss - 0.12) / 0.35))
            hue_component = max(0.0, 1.0 - hue_dist_deg(hue_deg, CYAN_HUE_DEG) / 45.0)
            mask = sat_component * hue_component
            if mask <= 0.001:
                op[x, y] = (r, g, b)
                continue
            new_v = max(val_floor, min(1.0, vv * val_scale))
            new_s = max(0.0, min(1.0, target_sat * sat_scale + ss * (1 - sat_scale) * 0.0 + ss * sat_scale * 0.0))
            new_s = max(0.0, min(1.0, target_sat))
            nr, ng, nb = colorsys.hsv_to_rgb(target_hue / 360, new_s, new_v)
            nr, ng, nb = round(nr * 255), round(ng * 255), round(nb * 255)
            fr = round(r + (nr - r) * mask)
            fg = round(g + (ng - g) * mask)
            fb = round(b + (nb - b) * mask)
            op[x, y] = (fr, fg, fb)
    return out


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    src_img = Image.open(SRC).convert("RGB")
    # Crop to a tight square around the stone (source has no external padding
    # to speak of, but keep this robust) then resize to OUT_SIZE.
    w, h = src_img.size
    side = min(w, h)
    left = (w - side) // 2
    top = (h - side) // 2
    src_img = src_img.crop((left, top, left + side, top + side)).resize(
        (OUT_SIZE, OUT_SIZE), Image.LANCZOS
    )

    for name, hexval in COLORS:
        th, ts, tv = hex_to_hsv(hexval)
        target_hue = th * 360
        # Lit: vivid, near-full saturation/brightness glow.
        lit = build_variant(
            src_img, target_hue, target_sat=max(ts, 0.55), sat_scale=1.0,
            val_scale=1.15, val_floor=0.35,
        )
        lit_path = OUT_DIR / f"stone_{name}_lit.png"
        lit.save(lit_path)

        # Dull: same hue (still identifiable), muted saturation, dimmed.
        dull = build_variant(
            src_img, target_hue, target_sat=max(ts * 0.35, 0.18), sat_scale=1.0,
            val_scale=0.55, val_floor=0.12,
        )
        dull_path = OUT_DIR / f"stone_{name}_dull.png"
        dull.save(dull_path)

        print(f"{name}: {lit_path.name}, {dull_path.name}")


if __name__ == "__main__":
    main()
