#!/usr/bin/env python3
"""ShortcutForge icon by A.R.J. Clean flat 2D, transparent outside the
frame, glossy black only inside, a gold launcher window with a vivid red
shortcut arrow. No white or off-white anywhere. The frame occupies about
75% of the canvas so circle, squircle, and rounded launcher masks never
crop it."""
from PIL import Image, ImageDraw, ImageChops
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S = 4096  # supersample canvas, downscaled for clean edges
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
u = S / 512.0

def rr(box, r, **kw): d.rounded_rectangle([v * u for v in box], radius=r * u, **kw)

GOLD = (230, 178, 45, 255)
GOLD_DARK = (150, 105, 20, 255)
RED = (216, 28, 40, 255)
BLACK = (10, 10, 12, 255)

# Frame: glossy black rounded square with a gold rim, inset to ~75% (64..448).
rr([64, 64, 448, 448], 88, fill=BLACK)
rr([64, 64, 448, 448], 88, outline=(212, 160, 32, 255), width=int(9 * u))
# Gloss: soft diagonal sheen, clipped strictly inside the frame.
# Alpha-composite the clipped sheen. (Pasting with a mask would replace the
# frame's alpha with the sheen's near-zero alpha and erase the frame fill.)
sheen = Image.new("RGBA", (S, S), (0, 0, 0, 0))
ImageDraw.Draw(sheen).polygon(
    [(96 * u, 448 * u), (300 * u, 64 * u), (410 * u, 64 * u), (210 * u, 448 * u)],
    fill=(255, 205, 80, 14))
mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle([72 * u, 72 * u, 440 * u, 440 * u],
                                       radius=82 * u, fill=255)
sheen.putalpha(ImageChops.multiply(sheen.getchannel("A"), mask))
img.alpha_composite(sheen)
d = ImageDraw.Draw(img)

# Launcher window: thick gold outline, red title bar, two gold dots and a
# gold app tile grid inside. Flat shapes only, no white.
rr([132, 140, 380, 372], 26, outline=GOLD, width=int(17 * u))
# Title bar (red band across the top of the window).
d.rounded_rectangle([140 * u, 148 * u, 372 * u, 196 * u], radius=18 * u, fill=RED)
d.rectangle([140 * u, 178 * u, 372 * u, 196 * u], fill=RED)
for cx in (172, 208):
    d.ellipse([(cx - 11) * u, 161 * u, (cx + 11) * u, 183 * u], fill=GOLD)
# App tiles inside the window: gold, dark gold, gold / dark gold, gold.
tiles = [(162, 224, GOLD), (232, 224, GOLD_DARK), (302, 224, GOLD),
         (162, 294, GOLD_DARK), (232, 294, GOLD)]
for x, y, color in tiles:
    d.rounded_rectangle([x * u, y * u, (x + 48) * u, (y + 48) * u],
                        radius=12 * u, fill=color)
# Shortcut arrow badge overlapping the lower-right corner: a red disc with a
# bold gold arrow pointing up and to the right (the shortcut overlay mark).
d.ellipse([292 * u, 292 * u, 412 * u, 412 * u], fill=RED,
          outline=BLACK, width=int(8 * u))
# Arrow shaft.
d.line([326 * u, 378 * u, 378 * u, 326 * u], fill=GOLD, width=int(22 * u))
# Arrow head: two strokes forming the corner.
d.line([340 * u, 322 * u, 382 * u, 322 * u], fill=GOLD, width=int(22 * u))
d.line([382 * u, 322 * u, 382 * u, 364 * u], fill=GOLD, width=int(22 * u))

master = img.resize((1024, 1024), Image.LANCZOS)
master.save(os.path.join(ROOT, "icon-1024.png"))
for size, name in [(512, "icon-512.png"), (192, "icon-192.png"),
                   (180, "apple-touch-icon.png"), (512, "icon-maskable-512.png")]:
    master.resize((size, size), Image.LANCZOS).save(os.path.join(ROOT, name))
master.resize((64, 64), Image.LANCZOS).save(
    os.path.join(ROOT, "favicon.ico"), sizes=[(16, 16), (32, 32), (48, 48), (64, 64)])

# Framing contact sheet: circle / squircle / rounded masks plus small sizes,
# on a mid-gray backdrop so transparency and cropping are visible.
sheet = Image.new("RGB", (1400, 900), (70, 70, 78))
sd = ImageDraw.Draw(sheet)
def masked(size, shape):
    im = master.resize((size, size), Image.LANCZOS)
    m = Image.new("L", (size, size), 0)
    md = ImageDraw.Draw(m)
    if shape == "circle": md.ellipse([0, 0, size, size], fill=255)
    elif shape == "squircle": md.rounded_rectangle([0, 0, size, size], radius=int(size * 0.36), fill=255)
    else: md.rounded_rectangle([0, 0, size, size], radius=int(size * 0.22), fill=255)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(im, (0, 0), m)
    return out
x = 40
for shape in ["circle", "squircle", "rounded"]:
    sheet.paste(masked(300, shape), (x, 40), masked(300, shape))
    sd.text((x + 90, 355), shape, fill=(240, 220, 160))
    x += 340
x = 40
for size in [192, 128, 96, 64, 48, 32]:
    im = master.resize((size, size), Image.LANCZOS)
    sheet.paste(im, (x, 460), im)
    sd.text((x, 470 + size), f"{size}px", fill=(240, 220, 160))
    x += size + 60
sheet.save(os.path.join(ROOT, "icon-contact-sheet.png"))
print("icons written")
