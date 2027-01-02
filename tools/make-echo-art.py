#!/usr/bin/env python3
"""Draws the pixel art for the echo trials (levels 33-40) into art/.
Replace any art/*.png with your own piece of the same shape and it is used
instead. Run from the repo root: python3 tools/make-echo-art.py"""
import math, random
from PIL import Image, ImageDraw

OUT = (10, 10, 14, 255)
def canvas(w, h): return Image.new("RGBA", (w, h), (0, 0, 0, 0))

def plate(down):
    rnd = random.Random(7)
    im = canvas(26, 26); px = im.load()
    for y in range(26):
        for x in range(26):
            dx, dy = x - 12.5, y - 12.5; d = math.hypot(dx, dy); lit = -(dx + dy) / 18
            if d > 13: continue
            if d > 12: c = OUT[:3]
            elif d > 9.6:                      # the fixed stone collar
                v = 66 + 30 * lit + rnd.choice((-5, 0, 0, 5)); c = (v, v, v + 8)
                if int((math.atan2(dy, dx) + math.pi) / (math.pi / 4) * 6) % 6 == 0: c = (30, 31, 40)
            elif d > 8.6: c = OUT[:3]
            else:                              # the slab: proud, or sunk
                if down: v = 38 - 14 * lit * (d > 6.5) + rnd.choice((-3, 0, 3)); c = (v, v, v + 12)
                else: v = 84 + (34 * lit if d > 6.8 else 8 * lit) + rnd.choice((-6, 0, 0, 0, 6)); c = (v, v - 1, v + 6)
            px[x, y] = tuple(int(max(0, min(255, k))) for k in c) + (255,)
    return im

def jagged(d, rnd, x, y, a, steps, length, colour, width):
    for _ in range(steps):
        nx, ny = x + math.cos(a) * length, y + math.sin(a) * length
        d.line([(x, y), (nx, ny)], fill=colour, width=width)
        x, y, a = nx, ny, a + rnd.uniform(-0.7, 0.7)

def crack():
    rnd = random.Random(3); im = canvas(40, 40); d = ImageDraw.Draw(im)
    for i in range(7):
        a = i * math.tau / 7 + rnd.uniform(-0.25, 0.25)
        jagged(d, rnd, 20, 20, a, 4, 4.6, (6, 6, 9, 235), 1)
        jagged(d, rnd, 20 + math.cos(a) * 9, 20 + math.sin(a) * 9, a + 1.1, 2, 2.5, (6, 6, 9, 170), 1)
    d.ellipse([17, 17, 22, 22], fill=(6, 6, 9, 255))
    return im

def hole():
    rnd = random.Random(11); im = canvas(48, 48); d = ImageDraw.Draw(im)
    def ring(r, j): return [(23.5 + math.cos(i * math.tau / 22) * (r + rnd.uniform(-j, j)),
                             23.5 + math.sin(i * math.tau / 22) * (r + rnd.uniform(-j, j))) for i in range(22)]
    d.polygon(ring(22, 1.6), fill=(74, 72, 82, 255), outline=OUT)
    d.polygon(ring(19, 1.8), fill=(38, 37, 46, 255))
    d.polygon(ring(16, 1.6), fill=(0, 0, 0, 255))
    for i in range(6):
        a = i * 1.1 + 0.4
        jagged(d, rnd, 23.5 + math.cos(a) * 20, 23.5 + math.sin(a) * 20, a, 2, 2.4, (8, 8, 12, 220), 1)
    return im

def ladder():
    im = canvas(16, 36); d = ImageDraw.Draw(im)
    for y in range(4, 34, 6):
        d.rectangle([2, y - 1, 13, y + 2], fill=OUT); d.line([(3, y), (12, y)], fill=(160, 118, 68, 255)); d.line([(3, y + 1), (12, y + 1)], fill=(104, 74, 42, 255))
    for x in (1, 12):
        d.rectangle([x, 0, x + 3, 35], fill=OUT); d.line([(x + 1, 1), (x + 1, 34)], fill=(172, 130, 78, 255)); d.line([(x + 2, 1), (x + 2, 34)], fill=(108, 78, 46, 255))
    return im

def bone():
    im = canvas(13, 8); d = ImageDraw.Draw(im); pale, shade = (196, 190, 168, 255), (134, 128, 112, 255)
    for x, y in ((0, 0), (0, 4), (9, 0), (9, 4)): d.rectangle([x, y, x + 3, y + 3], fill=OUT); d.rectangle([x + 1, y + 1, x + 2, y + 2], fill=pale)
    d.rectangle([2, 2, 10, 5], fill=OUT); d.line([(3, 3), (9, 3)], fill=pale); d.line([(3, 4), (9, 4)], fill=shade)
    return im

def bell():
    im = canvas(18, 20); d = ImageDraw.Draw(im)
    d.rectangle([7, 0, 10, 3], fill=OUT); d.point([(8, 1), (9, 1)], fill=(150, 112, 50, 255))
    body = [(6, 3), (11, 3), (13, 6), (14, 12), (17, 15), (17, 16), (0, 16), (0, 15), (3, 12), (4, 6)]
    d.polygon(body, fill=(178, 134, 58, 255), outline=OUT)
    d.line([(6, 5), (5, 11)], fill=(244, 212, 130, 255), width=2); d.line([(12, 7), (13, 13)], fill=(112, 80, 36, 255), width=2)
    d.line([(2, 15), (15, 15)], fill=(214, 170, 84, 255))
    d.rectangle([7, 17, 10, 19], fill=OUT); d.point([(8, 18), (9, 18)], fill=(112, 80, 36, 255))
    return im

ART = {"plate": plate(False), "plate-down": plate(True), "crack": crack(), "hole": hole(), "ladder": ladder(), "bone": bone(), "bell": bell()}
for name, im in ART.items(): im.save(f"art/{name}.png", optimize=True)
sheet = canvas(8 * 200, 220); ImageDraw.Draw(sheet).rectangle([0, 0, 1600, 220], fill=(44, 48, 73, 255))
for i, im in enumerate(ART.values()):
    k = 190 // max(im.size); sheet.alpha_composite(im.resize((im.width * k, im.height * k), 0), (i * 200 + 5, 10))
import sys
if len(sys.argv) > 1: sheet.save(sys.argv[1])
