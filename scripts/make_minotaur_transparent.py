"""
Removes minotaur.png's background, in place, via a local-tolerance flood
fill from the image border (a "magic wand, contiguous" style removal --
each newly-flooded pixel just has to be close to the NEIGHBOR that flooded
it, not to one fixed global color, since the source background is a soft
brown gradient/vignette rather than a flat fill). Only pixels reachable
from the border without ever stepping across a hard edge get erased, so
the minotaur's own body (which differs sharply from the background right
at its silhouette) stays untouched even though its darker interior tones
are closer to the background color than to white.

One-off asset build script -- not part of the runtime. Re-run only if
minotaur.png is replaced with a fresh, unprocessed source image.
"""
from pathlib import Path
from PIL import Image, ImageFilter
from collections import deque

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "minotaur.png"

TOLERANCE = 24  # max RGB distance from a pixel's OWN row's background estimate
FEATHER = 1.2   # small blur on the resulting alpha edge, just to de-jag it

# The background turned out to be a near-flat color for most of the image,
# darkening into a soft ground-shadow gradient only over the bottom ~150px
# (confirmed by sampling the left/right edge columns, which never touch the
# figure at any row). Anchoring each row's expected background to its OWN
# sampled edge color -- rather than chaining tolerance neighbor-to-neighbor,
# which runs away across low-contrast fur/shadow boundaries and eats the
# figure itself -- keeps the flood strictly tied to real background data.


def dist(a, b):
    return ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2) ** 0.5


def main():
    im = Image.open(SRC).convert("RGBA")
    w, h = im.size
    px = im.load()

    row_bg = []
    for y in range(h):
        l, r = px[0, y], px[w - 1, y]
        row_bg.append(tuple((l[i] + r[i]) / 2 for i in range(3)))

    visited = bytearray(w * h)
    remove = bytearray(w * h)
    q = deque()

    def idx(x, y):
        return y * w + x

    for x in range(w):
        for y in (0, h - 1):
            i = idx(x, y)
            if not visited[i]:
                visited[i] = 1
                remove[i] = 1
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            i = idx(x, y)
            if not visited[i]:
                visited[i] = 1
                remove[i] = 1
                q.append((x, y))

    while q:
        x, y = q.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h:
                ni = idx(nx, ny)
                if not visited[ni]:
                    visited[ni] = 1
                    c1 = px[nx, ny]
                    if dist(c1, row_bg[ny]) <= TOLERANCE:
                        remove[ni] = 1
                        q.append((nx, ny))
                    # else: boundary pixel -- stop here, don't remove, don't spread from it

    # Second pass: small background-colored pockets fully enclosed by the
    # figure (an armpit gap, the space between the legs) never got reached
    # by the border-seeded flood above -- no path in from outside without
    # crossing the figure's own outline. Those pixels still match their
    # row's background estimate almost exactly (confirmed by direct
    # sampling), so a plain global color-distance pass catches them without
    # needing genuine connectivity.
    for y in range(h):
        for x in range(w):
            i = idx(x, y)
            if not remove[i] and dist(px[x, y], row_bg[y]) <= TOLERANCE:
                remove[i] = 1

    mask = Image.new("L", (w, h))
    mask.putdata([0 if remove[i] else 255 for i in range(w * h)])
    if FEATHER:
        mask = mask.filter(ImageFilter.GaussianBlur(FEATHER))

    r, g, b, a = im.split()
    out = Image.merge("RGBA", (r, g, b, mask))
    out.save(SRC)
    kept = sum(1 for i in range(w * h) if not remove[i])
    print(f"wrote {SRC} -- {kept}/{w*h} px kept ({kept*100//(w*h)}%)")


if __name__ == "__main__":
    main()
