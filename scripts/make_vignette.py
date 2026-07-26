"""
Generates the shared grayscale mist-style vignette border used by the
polish pass (shared/engine-core.js), from the user-supplied reference
'map border.png' (a purple/violet pixel-block noise frame).

v2: blended/misty rather than sharp pixel blocks, per follow-up feedback
("blend the pixels more... more of a mist effect", "animation too
subtle... more pronounced but slow"). Two independent grayscale layers,
both derived from the source and then Gaussian-blurred so hard pixel
edges soften into smooth cloud-like density:

  - An ALPHA mask: the source's own per-pixel luminance (its vignette
    density -- bright/dense near the edges, near-black toward the
    center), blurred so the mist's inner edge fades smoothly rather than
    following the source's blocky boundary exactly.
  - A GRAY layer per variant: independently seeded random noise, blurred
    into soft blobs -- this is what makes each of the three variants a
    genuinely different cloud shape (not just the same shape jittered a
    little), so cross-fading between them visibly drifts/shifts rather
    than just flickering brightness in place.

engine-core.js cross-fades slowly between the three for the "very
subtle but slow" animated shimmer.

One-off asset build script -- not part of the runtime. Re-run only if
'map border.png' changes or the look needs retuning (see the constants
below for the knobs: MAX_ALPHA for overall density, MASK_BLUR/GRAY_BLUR
for how misty vs. blocky it reads, GRAY_MIN/MAX for contrast).
"""
import random
from pathlib import Path
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "map border.png"
OUT_DIR = ROOT / "shared"

MAX_ALPHA = 190       # "lite" vignette -- capped well below fully opaque
ALPHA_FLOOR_LUMA = 28  # source luma at/below this contributes zero density
MASK_BLUR = 14         # softens the density mask's own edge into the mist
GRAY_CELLS = 22        # low-res "cloud anchor" grid, smoothly upscaled below
GRAY_UPSCALE_SMOOTH = 6  # small extra blur, just to erase bicubic grid artifacts
GRAY_MIN, GRAY_MAX = 55, 195  # contrast range for the cloud texture
VARIANTS = 3


def build_alpha_mask(src):
    w, h = src.size
    sp = src.load()
    mask = Image.new("L", (w, h))
    mp = mask.load()
    for y in range(h):
        for x in range(w):
            r, g, b, _ = sp[x, y]
            luma = 0.299 * r + 0.587 * g + 0.114 * b
            if luma <= ALPHA_FLOOR_LUMA:
                mp[x, y] = 0
            else:
                frac = min(1.0, (luma - ALPHA_FLOOR_LUMA) / (255 - ALPHA_FLOOR_LUMA))
                mp[x, y] = round(frac * 255)
    mask = mask.filter(ImageFilter.GaussianBlur(MASK_BLUR))
    # Blurring a mask whose high-density band is fairly thin knocks its
    # peak well below 255 (neighboring lower values drag it down) --
    # stretch the blurred result back out so the mist's densest point
    # still reaches full strength before MAX_ALPHA is applied, rather
    # than the whole vignette reading faint no matter how MAX_ALPHA is
    # tuned.
    peak = mask.getextrema()[1]
    if peak > 0 and peak < 255:
        mask = mask.point(lambda v: min(255, round(v * 255 / peak)))
    return mask


def build_gray_layer(w, h, seed):
    # Low-res random "cloud anchor" grid, smoothly upscaled -- blurring
    # genuine full-resolution per-pixel noise just averages it out to a
    # flat constant (central limit theorem), which is why the first
    # version of this script produced almost no visible texture at all.
    # Generating the randomness at a coarse grid and letting bicubic
    # resizing interpolate between anchors is what actually produces
    # soft, blobby, cloud-like gradients.
    rng = random.Random(seed)
    small = Image.new("L", (GRAY_CELLS, GRAY_CELLS))
    sp = small.load()
    for y in range(GRAY_CELLS):
        for x in range(GRAY_CELLS):
            sp[x, y] = rng.randint(GRAY_MIN, GRAY_MAX)
    big = small.resize((w, h), Image.BICUBIC)
    return big.filter(ImageFilter.GaussianBlur(GRAY_UPSCALE_SMOOTH))


def main():
    src = Image.open(SRC).convert("RGBA")
    w, h = src.size

    alpha_mask = build_alpha_mask(src)
    amp = alpha_mask.load()

    for v in range(1, VARIANTS + 1):
        gray = build_gray_layer(w, h, seed=3000 + v)
        gp = gray.load()
        out = Image.new("RGBA", (w, h))
        op = out.load()
        for y in range(h):
            for x in range(w):
                a = round(amp[x, y] * MAX_ALPHA / 255)
                if a == 0:
                    op[x, y] = (0, 0, 0, 0)
                    continue
                gval = gp[x, y]
                op[x, y] = (gval, gval, gval, a)
        path = OUT_DIR / f"vignette-{v}.png"
        out.save(path)
        print(f"wrote {path} ({w}x{h})")


if __name__ == "__main__":
    main()
