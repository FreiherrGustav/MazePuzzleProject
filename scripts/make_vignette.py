"""
Generates the shared grayscale pixel-noise vignette border used by the
polish pass (shared/engine-core.js), from the user-supplied reference
'map border.png' (a purple/violet pixel-block noise frame, RGBA but with
no real alpha -- its "transparent" center is just near-black RGB).

Produces three variants (shared/vignette-1.png .. vignette-3.png): same
overall vignette shape/density as the source (derived from its own
per-pixel luminance), recolored to pure grayscale, with independent
per-pixel jitter so the three frames differ slightly from each other.
engine-core.js cross-fades between them slowly at runtime for a "very
subtle" animated shimmer, rather than a static image.

Luminance also becomes the actual alpha channel (dark center -> fully
transparent, bright edge speckles -> partially opaque), and alpha is
scaled down for a "lite" vignette rather than the source's fairly dense,
fully-opaque one.

One-off asset build script -- not part of the runtime. Re-run only if
'map border.png' changes.
"""
import random
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "map border.png"
OUT_DIR = ROOT / "shared"

# "Lite" vignetting -- the source reads as fairly dense/opaque; cap our
# max alpha well below fully opaque so it stays a subtle frame, not a wall.
MAX_ALPHA = 150
# How much luminance can be reduced by the source's own center-to-edge
# gradient before it starts contributing alpha at all -- skips the empty
# middle so low-density speckles near the inner edge don't get promoted
# to visible pixels.
ALPHA_FLOOR_LUMA = 35

JITTER = 22       # per-pixel per-variant random gray jitter, +/-
VARIANTS = 3


def main():
    src = Image.open(SRC).convert("RGBA")
    w, h = src.size
    sp = src.load()

    for v in range(1, VARIANTS + 1):
        rng = random.Random(1000 + v)
        out = Image.new("RGBA", (w, h))
        op = out.load()
        for y in range(h):
            for x in range(w):
                r, g, b, _ = sp[x, y]
                luma = 0.299 * r + 0.587 * g + 0.114 * b
                # Alpha follows the source's own vignette density directly.
                if luma <= ALPHA_FLOOR_LUMA:
                    alpha = 0
                else:
                    frac = min(1.0, (luma - ALPHA_FLOOR_LUMA) / (255 - ALPHA_FLOOR_LUMA))
                    alpha = round(frac * MAX_ALPHA)
                if alpha == 0:
                    op[x, y] = (0, 0, 0, 0)
                    continue
                gray = max(0, min(255, round(luma) + rng.randint(-JITTER, JITTER)))
                op[x, y] = (gray, gray, gray, alpha)
        path = OUT_DIR / f"vignette-{v}.png"
        out.save(path)
        print(f"wrote {path} ({w}x{h})")


if __name__ == "__main__":
    main()
