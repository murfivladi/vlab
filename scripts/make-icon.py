# Draws assets/icon.png (atom on a gradient tile). Run: python scripts/make-icon.py
from PIL import Image, ImageDraw
import os
S = 1024
im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
bg = Image.new("RGBA", (S, S)); d = ImageDraw.Draw(bg)
for y in range(S):
    t = y / S
    d.line([(0, y), (S, y)], fill=(int(31 + 81 * t), int(111 - 39 * t), int(235 - 3 * t), 255))
mask = Image.new("L", (S, S), 0); ImageDraw.Draw(mask).rounded_rectangle([40, 40, S - 40, S - 40], radius=220, fill=255)
im.paste(bg, (0, 0), mask)
for ang in (0, 60, 120):
    e = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(e).ellipse([170, 400, 854, 624], outline=(255, 255, 255, 235), width=34)
    im = Image.alpha_composite(im, e.rotate(ang, resample=Image.BICUBIC, center=(512, 512)))
ImageDraw.Draw(im).ellipse([442, 442, 582, 582], fill=(255, 212, 59, 255))
os.makedirs("assets", exist_ok=True); im.save("assets/icon.png")
