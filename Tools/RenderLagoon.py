"""Paint Tools/Surfaces/Lagoon.png, the view through open water behind the aquarium map.

    python Tools/RenderLagoon.py [width]        needs numpy and Pillow

Half a panorama like the other skies: the left edge looks towards the light, the right edge away
from it, and AClawStage::BuildSky mirrors it. Row .76 is the horizon. BEND and CROP undo the mapping
used there, so that shafts and ripples keep their shape in the game.
"""
import os
import sys

import numpy as np
from PIL import Image

WIDTH = int(sys.argv[1]) if len(sys.argv) > 1 else 4096
HEIGHT = WIDTH // 2
SKYLINE, CROP, BEND = .76, .014, 1.7
rng = np.random.default_rng(71)
TABLE = rng.random((256, 256)).astype(np.float32)


def noise(x, y):
    """Value noise with period 256."""
    i, j = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64)
    u, v = x - i, y - j
    u, v = u * u * (3 - 2 * u), v * v * (3 - 2 * v)
    a, b = i & 255, j & 255
    c, d = (i + 1) & 255, (j + 1) & 255
    return (TABLE[b, a] * (1 - u) + TABLE[b, c] * u) * (1 - v) + (TABLE[d, a] * (1 - u) + TABLE[d, c] * u) * v


def cloud(x, y, octaves=4):
    total, weight = 0, 0
    for k in range(octaves):
        total = total + noise(x * 2.03 ** k + 17 * k, y * 2.03 ** k + 31 * k) * .5 ** k
        weight += .5 ** k
    return total / weight


def ease(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def colour(code):
    """Linear light from an sRGB code."""
    c = np.array([int(code[k:k + 2], 16) / 255 for k in (0, 2, 4)])
    return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)


def mix(a, b, t):
    return a + (b - a) * t[..., None]


x = (np.arange(WIDTH) + .5) / WIDTH
y = (np.arange(HEIGHT) + .5) / HEIGHT
turn = np.pi * np.clip((x - CROP) / (1 - 2 * CROP), 0, 1)
part = np.clip((y - CROP) / (SKYLINE - CROP), 0, None)
rise = np.where(part < 1, 1 - part ** (1 / BEND), (1 - part) / BEND)
turn, pitch = np.meshgrid(turn, rise * np.pi / 2)
turn, pitch = turn.astype(np.float64), pitch.astype(np.float64)
up = np.clip(np.sin(pitch), 0, 1)

# Open water: deep at eye level, bright below the surface, brighter on the side of the light.
facing = .5 + .5 * np.cos(turn)
image = mix(colour('17606f'), colour('2c8f9c'), ease(0, .30, up))
image = mix(image, colour('6cc9cb'), ease(.18, .92, up))
image = image * (.74 + .46 * facing ** 1.5)[..., None]
image = image * (.93 + .14 * cloud(turn * 2.2 + 3, pitch * 5, 3))[..., None]

# The surface from below: a net of light that grows finer and calmer with distance.
reach = 1 / np.tan(np.clip(pitch, .10, 1.55))
px, pz = reach * np.cos(turn) * 3.4, reach * np.sin(turn) * 3.4
wx, wz = cloud(px * .9 + 7, pz * .9, 3) * 2.6, cloud(px * .9, pz * .9 + 41, 3) * 2.6
net = 1 - np.abs(2 * noise(px * 1.15 + wx, pz * 1.15 + wz) - 1)
fine = 1 - np.abs(2 * noise(px * 2.5 - wz + 90, pz * 2.5 + wx + 20) - 1)
light = np.clip(net ** 6 * .85 + fine ** 7 * .45, 0, 1.2) * ease(.24, .66, up)
window = ease(.52, .84, up + .13 * (cloud(px * .8 + 60, pz * .8, 3) - .5))
image = mix(image, colour('b9ece4'), .40 * window)
image = image + colour('d8fff4') * (light * (.16 + .34 * window) * (.55 + .6 * facing))[..., None]

# Shafts fan out from the light at fifty degrees.
sun = np.radians(52)
dx, dy = turn * np.cos(pitch * .6), pitch - sun
span, angle = np.hypot(dx, dy), np.arctan2(dx, -dy)
beam = cloud(angle * 11 + 5, span * .16, 2) * .55 + cloud(angle * 31 + 50, span * .22, 2) * .45
beam = ease(.36, .80, beam) * np.exp(-span * .80) * ease(-.05, .42, pitch) * ease(1.95, 1.2, np.abs(angle))
image = image + colour('c9f7ea') * (.50 * beam)[..., None]
image = image + colour('effff0') * (.55 * np.exp(-(span / .20) ** 2) + .26 * np.exp(-span / .34))[..., None]

# Four rows of reefs fade into the water: broad backs with single towers.
degree = np.degrees(pitch)
across = np.degrees(turn)
for layer, (tall, shade, veil, soft) in enumerate(((17, '2a7d87', .84, 1.1), (13, '2a7d87', .70, .8), (9, '1d6470', .52, .5), (5.5, '124a56', .34, .3))):
    seed = 37 * layer + 11
    line = across * (.036 + .020 * layer)
    # The rock leans and has ledges, so its outline moves with the height.
    edge = line + .10 * (cloud(line * 5 + seed, degree * .45 + 9, 3) - .5)
    broad = cloud(edge + seed, edge * 0 + seed, 3)
    tower = ease(.60, .80, noise(edge * 2.6 + seed * 3, edge * 0 + 77 + seed))
    crest = tall * (.14 + .44 * ease(.30, .70, broad) + .56 * tower * ease(.35, .6, broad))
    crest = crest + tall * .10 * (cloud(line * 9 + seed, line * 0 + 3, 4) - .5)
    cover = ease(soft, -soft, degree - crest) * ease(-3, 0, degree)
    lit = colour(shade) * (1 - veil) + colour('2f8f99') * veil
    relief = .84 + .30 * cloud(across * .55 + seed, degree * .8, 4)
    paint = lit * (.80 + .34 * facing ** 1.5)[..., None] * relief[..., None] * (.86 + .18 * ease(0, tall, degree))[..., None]
    image = mix(image, paint, cover * .94)

# A distant shoal: small slanted flecks that share one direction.
for k in range(230):
    a, r = rng.random() * 6.283, rng.random() ** .6
    cx, cy = 96 + 17 * r * np.cos(a) + 3 * np.sin(a * 2), 25 + 5.2 * r * np.sin(a)
    size = .20 + .16 * rng.random()
    i, j = int(cx / 180 * WIDTH), int((SKYLINE - (SKYLINE - CROP) * (1 - (1 - cy / 90) ** BEND)) * HEIGHT)
    box = (slice(j - WIDTH // 180, j + WIDTH // 180), slice(i - WIDTH // 110, i + WIDTH // 110))
    u, v = (across[box] - cx) / size / 2.4, (degree[box] - cy) / size
    body = ease(1.25, .75, np.hypot(u, v * 1.15)) + ease(.6, .2, np.abs(v) - (-u - .8) * .8) * ease(-1.7, -1.5, u) * ease(-.8, -1, u)
    image[box] = mix(image[box], colour('2b7d88'), np.clip(body, 0, 1) * .42)

# Everything below the horizon is the haze of the sea floor.
image = mix(image, colour('1d6672') * .92, ease(0, -.09, pitch))
grain = rng.random((HEIGHT, WIDTH, 1)) - .5
image = np.clip(image, 0, 1)
image = np.where(image <= .0031308, image * 12.92, 1.055 * image ** (1 / 2.4) - .055)
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'Surfaces', 'Lagoon.png')
if len(sys.argv) > 2:
    out = sys.argv[2]
Image.fromarray(np.clip(image * 255 + .5 + grain, 0, 255).astype(np.uint8)).save(out, optimize=True)
print(out, WIDTH, HEIGHT)
