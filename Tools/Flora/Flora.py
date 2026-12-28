"""Plants and stones for the Ultra scenery, modelled in Blender 5.3.

blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python Flora.py [-- --preview sheet.png]

Every shape is grown from code, with no outside assets. Z is up here and becomes Y in the
game. Ambient occlusion is measured with rays against the finished shape and baked into the
colours. The result goes to runtime/Flora.json. runtime/Flora.cjs reads it.
"""
import base64, json, math, random, struct, sys
from pathlib import Path
import bmesh, bpy
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

TAU = 2 * math.pi
UP = Vector((0, 0, 1))
OUT = Path(__file__).resolve().parents[2] / 'runtime' / 'Flora.json'


def hexa(text):
    return Vector(tuple(int(text[i:i + 2], 16) / 255 for i in (0, 2, 4)))


def mix(a, b, t):
    return a.lerp(b, max(0.0, min(1.0, t)))


class Shape:
    """Indexed triangles with a colour per point. Smooth normals come from Blender."""

    def __init__(self, seed):
        self.p, self.c, self.f, self.n = [], [], [], {}
        self.dice = random.Random(seed)

    def roll(self, low, high):
        return low + (high - low) * self.dice.random()

    def point(self, p, c, n=None):
        self.p.append(Vector(p))
        self.c.append(Vector(c))
        if n is not None:
            self.n[len(self.p) - 1] = Vector(n).normalized()
        return len(self.p) - 1

    def grid(self, rows, closed=False):
        """Rows of point ids joined into quads. A row with one id is a tip."""
        for a, b in zip(rows, rows[1:]):
            if len(a) == 1 and len(b) == 1:
                continue
            n = max(len(a), len(b))
            for k in range(n if closed else n - 1):
                l = (k + 1) % n
                if len(a) == 1:
                    self.f.append((a[0], b[l], b[k]))
                elif len(b) == 1:
                    self.f.append((a[k], a[l], b[0]))
                else:
                    self.f += [(a[k], a[l], b[l]), (a[k], b[l], b[k])]

    def tube(self, path, radii, colours, sides=6, cap=True):
        rows, side = [], None
        for i, here in enumerate(path):
            here = Vector(here)
            ahead = (Vector(path[min(i + 1, len(path) - 1)]) - Vector(path[max(i - 1, 0)])).normalized()
            side = (side - ahead * side.dot(ahead)).normalized() if side else ahead.orthogonal().normalized()
            over = ahead.cross(side)
            rows.append([self.point(here + (side * math.cos(TAU * k / sides) + over * math.sin(TAU * k / sides)) * radii[i],
                                    colours[i]) for k in range(sides)])
        if cap:
            rows.append([self.point(Vector(path[-1]) + ahead * radii[-1] * .5, colours[-1])])
        self.grid(rows, True)

    def blade(self, root, ahead, lift, length, width, low, high, steps=4, droop=.35, fold=.25, blunt=.75, rib=None):
        """A leaf along `ahead`, bent down by its own weight. Three points across, folded at the rib."""
        root, ahead = Vector(root), Vector(ahead).normalized()
        side = ahead.cross(UP)
        side = side.normalized() if side.length > .05 else Vector((1, 0, 0))
        rows = []
        for i in range(steps + 1):
            t = i / steps
            centre = root + ahead * (length * t) + UP * (length * (lift * t - droop * t * t))
            half = width * math.sin(math.pi * min(1, .1 + .9 * t) ** blunt) * .5
            tone = mix(low, high, t)
            if i == steps:
                rows.append([self.point(centre, tone)])
                break
            edge = UP * (half * fold)
            rows.append([self.point(centre - side * half + edge, tone),
                         self.point(centre, rib(t) if rib else tone * .9),
                         self.point(centre + side * half + edge, tone)])
        self.grid(rows)

    def blob(self, centre, radii, colour, cuts=2, rough=0.0, scale=1.0, flat=0.0, seed=0.0):
        """Subdivided icosphere, pushed in and out by noise. `flat` presses the underside."""
        ball = bmesh.new()
        bmesh.ops.create_icosphere(ball, subdivisions=cuts, radius=1)
        ids = {}
        for v in ball.verts:
            d = v.co.normalized()
            push = 1 + rough * (noise.noise(d * scale + Vector((seed, seed * .7, -seed))) + .45 * noise.noise(d * scale * 2.7 + Vector((-seed, 3, seed))))
            q = d * push
            if q.z < 0:
                q.z *= 1 - flat
            ids[v.index] = self.point(Vector(centre) + Vector((q.x * radii[0], q.y * radii[1], q.z * radii[2])), colour(d, push) if callable(colour) else colour)
        for face in ball.faces:
            self.f.append(tuple(ids[v.index] for v in face.verts))
        ball.free()

    def add(self, other, matrix):
        start, turn = len(self.p), matrix.to_3x3().inverted().transposed()
        for i, (p, c) in enumerate(zip(other.p, other.c)):
            self.point(matrix @ p, c, turn @ other.n[i] if i in other.n else None)
        self.f += [tuple(start + k for k in f) for f in other.f]


# ------------------------------------------------------------------ large plants
def unit_leaf(broad):
    """One leaf in a unit box: X root to tip, Y -1..1 across, Z 0..1 rise. Red is the share of the
    lighter colour, green the brightness. The game stretches it to the old folded blade."""
    s = Shape(3)
    rows, steps, across = [], 9 if broad else 8, (-1, -.55, 0, .55, 1)
    for i in range(steps + 1):
        t = i / steps
        rise = t * (1.75 - .75 * t)
        half = (math.sin(math.pi * t ** .8) ** .72 if broad else math.sin(math.pi * (.07 + .93 * t) ** .8) ** 1.1 * .92) if t < 1 else 0
        if broad and i == 0:
            half = .05
        row = []
        for v in across if i < steps else (0,):
            ripple = .05 * math.sin(9 * t + 2 * v) * abs(v)
            cup = (.1 if broad else .2) * abs(v) ** 1.4 * math.sin(math.pi * t)
            vein = (.5 + .5 * math.cos(t * steps * math.pi)) * (1 - abs(v)) * .12 if broad else 0
            share = .3 + .35 * abs(v) + .3 * t - (.1 if v == 0 else 0)
            light = .8 + .2 * t - (.12 if v == 0 else 0) + vein
            row.append(s.point((t, half * v, rise + cup + ripple), (share, light, 0)))
        rows.append(row)
    s.grid(rows)
    return s


def palm():
    """Height 1 from the sand to the crown."""
    s = Shape(11)
    path, radii, dyes = [], [], []
    rings = 15
    for i in range(rings + 1):
        t = i / rings
        lean = -.085 * math.sin(math.pi * t) + .02 * t
        for step, wide in ((0, 1.08), (.72 / rings, .92)):
            if i == rings and step:
                break
            path.append((lean, .02 * math.sin(4 * t), t + step))
            radii.append((.052 - .024 * t + .024 * max(0, 1 - 9 * t)) * wide)
            dyes.append(mix(hexa('8b6b4b'), hexa('a78c69'), t) * (1.0 if wide > 1 else .66) * s.roll(.92, 1.06))
    s.tube(path, radii, dyes, 8)
    top = Vector(path[-1])
    for ring, (count, lift, long, sag) in enumerate(((6, 1.15, .42, .92), (7, .55, .5, .9), (6, .05, .45, .72))):
        for k in range(count):
            a = TAU * (k + .45 * ring) / count + s.roll(-.14, .14)
            out, length = Vector((math.cos(a), math.sin(a), 0)), long * s.roll(.9, 1.1)
            side = out.cross(UP)
            at = lambda t: top + out * (length * t * (1 - .12 * t)) + UP * (length * (lift * t - sag * t * t))
            old = ring == 2 and k % 3 == 0
            green, pale = (hexa('8d7a3c'), hexa('b39a55')) if old else (hexa('3a8040'), hexa('98c258'))
            s.tube([at(t / 5) for t in range(6)], [.0075 * (1.1 - t / 5) + .001 for t in range(6)], [mix(pale, green, .3)] * 6, 3)
            pairs = 15
            for j in range(pairs):
                t = .1 + .9 * j / (pairs - 1)
                here, ahead = at(t), (at(min(1, t + .02)) - at(t - .02)).normalized()
                reach = .185 * math.sin(math.pi * (.14 + .8 * t)) ** .8 * s.roll(.9, 1.08)
                for hand in (-1, 1):
                    way = (side * hand * (1 - .35 * t) + ahead * (.5 + .75 * t) - UP * s.roll(.25, .5)).normalized()
                    tip = here + way * reach - UP * reach * .22
                    broad = ahead * .0125
                    mid = here + way * reach * .5
                    tone = mix(green, pale, s.roll(0, .7) + .2 * t)
                    a0, a1 = s.point(here - broad * .5, tone * .75), s.point(here + broad * .5, tone * .75)
                    b0, b1 = s.point(mid - broad, tone), s.point(mid + broad, tone)
                    c0 = s.point(tip, mix(tone, pale, .45))
                    s.f += [(a0, a1, b1), (a0, b1, b0), (b0, b1, c0)]
    for k in range(5):
        a = TAU * k / 5 + .3
        s.blob(top + Vector((math.cos(a) * .04, math.sin(a) * .04, -.045 - .012 * (k % 2))), (.03, .03, .035), hexa('6d4a2c') * s.roll(.85, 1.1), 1, .08, 2, 0, k)
    return s


def fir(snow, small=False):
    """Height 1. Boughs droop with age and carry flat sprays of twigs."""
    s = Shape(21)
    tiers = 5 if small else 11
    s.tube([(0, 0, -.06), (0, 0, .3), (0, 0, .96)], [.034, .024, .004], [hexa('5a4131'), hexa('644a37'), hexa('4c5a36')], 6)
    for i in range(tiers):
        t = i / (tiers - 1)
        level = .13 + .8 * t ** .92
        reach = (.34 * (1 - t) ** .85 + .035) * (1.12 if small else 1)
        count = (5 if small else 9) - int(3 * t)
        for k in range(count):
            a = TAU * (k + .5 * (i % 2)) / count + s.roll(-.13, .13)
            out = Vector((math.cos(a), math.sin(a), 0))
            side, length = out.cross(UP), reach * s.roll(.86, 1.1)
            lift, sag = .1 + .75 * t, .62 - .3 * t
            at = lambda q: Vector((0, 0, level)) + out * (length * q) + UP * (length * (lift * q - sag * q * q + .16 * q ** 4))
            deep, fresh = hexa('2a6045') * s.roll(.85, 1.15), hexa('659c5e')
            pairs = 4 if small else 7
            spine = [s.point(at(j / pairs), mix(deep, fresh, .7 * j / pairs) * .8) for j in range(pairs + 1)]
            for j in range(pairs):
                q = j / pairs
                here, spread = at(q + .06), length * (.46 * (1 - q) + .12)
                for hand in (-1, 1):
                    tip = here + (side * hand * .82 + out * .62).normalized() * spread - UP * spread * s.roll(.12, .3)
                    tone = mix(deep, fresh, .25 + .6 * q + s.roll(-.1, .15))
                    white = snow and s.dice.random() < .8
                    # The upper side of a loaded bough is white, its tips stay green.
                    a0 = s.point(at(q) + UP * .004, hexa('dfe8ee') if white else tone * .85)
                    a1 = s.point(at(min(1, q + .62 / pairs)) + UP * .004, hexa('e9f0f4') if white else tone)
                    m0 = s.point((here + tip) * .5 + UP * spread * .07, hexa('eef3f6') * s.roll(.94, 1) if white else tone)
                    c0 = s.point(tip, mix(tone, hexa('dfe8ee'), .35) if snow else mix(tone, fresh, .5))
                    s.f += [(a0, m0, a1), (a0, c0, m0), (m0, c0, a1)]
            for u, v in zip(spine, spine[1:]):
                drop = s.point((s.p[u] + s.p[v]) * .5 - UP * length * .07, deep * .55)
                s.f.append((u, v, drop))
    s.blade((0, 0, .9), (.05, 0, 1), 0, .1, .02, hexa('3c6844'), hexa('5f8a52'), 2, 0)
    if snow and small:
        s.blob((0, 0, -.015), (.13, .12, .05), hexa('e4ecf1'), 2, .2, 1.6, .5, 4)
    return s


def bush():
    """Leafy ball of radius 1. Green is the brightness, the game supplies the colour."""
    s = Shape(31)
    s.blob((0, 0, 0), (.8, .8, .8), (0, .42, 0), 2, .3, 1.9, 0, 5)
    count = 900
    for i in range(count):
        z = 1 - 2 * (i + .5) / count
        a = i * 2.399963
        d = Vector((math.sqrt(1 - z * z) * math.cos(a), math.sqrt(1 - z * z) * math.sin(a), z))
        push = 1 + .3 * noise.noise(d * 2.2 + Vector((4, 1, 7)))
        here = d * push * s.roll(.8, .98)
        way = (d * .7 + Vector((s.roll(-1, 1), s.roll(-1, 1), s.roll(-1, .5)))).normalized()
        side = way.cross(d)
        side = side.normalized() if side.length > .05 else d.orthogonal().normalized()
        long, wide = s.roll(.15, .22), s.roll(.045, .07)
        light = s.roll(.72, 1.08) * (.86 + .2 * d.z)
        soft = (d + UP * .15).normalized()
        ids = [s.point(here, (0, light * .72, 0), soft), s.point(here + way * long * .5 + side * wide + d * .02, (0, light, 0), soft + side * .35),
               s.point(here + way * long, (0, light * 1.08, 0), soft), s.point(here + way * long * .5 - side * wide + d * .02, (0, light, 0), soft - side * .35)]
        # A two-sided material turns the normal of a back face, so the front has to look outwards.
        a, b, c = (s.p[i] for i in ids[:3])
        if (b - a).cross(c - a).dot(d) < 0:
            ids.reverse()
        s.f += [(ids[0], ids[1], ids[2]), (ids[0], ids[2], ids[3])]
    return s


# ------------------------------------------------------------- scattered on the ground
def tuft(seed, count, tall, low, high, spread=3.2, wide=.62):
    s = Shape(seed)
    for i in range(count):
        a, d = i * 2.4 + s.roll(-.3, .3), spread * math.sqrt(s.dice.random())
        root = (d * math.cos(a), d * math.sin(a), -.8)
        b = a + s.roll(-.7, .7)
        h = tall * s.roll(.55, 1.05) * (1 - .06 * d)
        out, side = Vector((math.cos(b), math.sin(b), 0)), Vector((-math.sin(b), math.cos(b), 0))
        bend, tone = h * s.roll(.18, .55), mix(high, hexa('c9c27a'), s.roll(0, .4))
        rows = []
        for j in range(4):
            t = j / 4
            c = Vector(root) + out * (bend * t * t) + UP * (h * (1.35 * t - .35 * t * t))
            w = side * (wide * (.8 + .5 * t - 1.1 * t * t) * .5)
            tint = mix(low, tone, 1.15 * t)
            rows.append([s.point(c - w, tint), s.point(c + w, tint)])
        rows.append([s.point(Vector(root) + out * bend + UP * h, mix(tone, hexa('d8cf8e'), .3))])
        s.grid(rows)
    return s


def rosette(s, base, leaves, reach, rise, width, low, high, seedy=0.0):
    for k in range(leaves):
        a = k * 2.4 + seedy
        t = k / leaves
        s.blade(Vector(base), (math.cos(a), math.sin(a), 0), rise * (.35 + 1.5 * t), reach * (1.1 - .55 * t) * s.roll(.88, 1.1), width * (1 - .25 * t),
                low * s.roll(.9, 1.1), high, 4, .28 * rise, .35)


def flower(seed, petals, rows, petal, tip, heart, tall, size):
    s = Shape(seed)
    green, leaf = hexa('5c8a3c'), hexa('a3c566')
    bend = .13 * tall
    path = [(bend * t * t, 0, -1 + (tall + 1) * t) for t in (0, .35, .7, 1)]
    s.tube(path, [.36, .3, .26, .3], [green * .8, green, green, green], 5, False)
    rosette(s, (0, 0, -.2), 6, 3.9, .55, 1.35, green, leaf, seed)
    for t, a in ((.42, .6), (.62, 3.4)):
        s.blade((bend * t * t, 0, tall * t), (math.cos(a), math.sin(a), 0), .8, 2.1, .7, green, leaf, 3)
    top = Vector(path[-1])
    tilt = Matrix.Rotation(.38, 3, 'Y')
    for ring in range(rows):
        for k in range(petals):
            a = TAU * (k + .5 * ring) / petals + s.roll(-.06, .06)
            out, side = Vector((math.cos(a), math.sin(a), 0)), Vector((-math.sin(a), math.cos(a), 0))
            long = size * (1 - .24 * ring) * s.roll(.92, 1.06)
            grid = []
            for t, w, z in ((.12, .3, .0), (.5, .95, .16 + .12 * ring), (.85, .92, .13 + .22 * ring), (1, .4, .04 + .26 * ring)):
                half = side * (w * long * 1.9 / petals)
                c = out * (long * t) + UP * (long * z)
                dye = mix(petal, tip, t) * s.roll(.96, 1.03)
                grid.append([s.point(top + tilt @ (c - half + UP * long * .05), dye), s.point(top + tilt @ c, dye * .94), s.point(top + tilt @ (c + half + UP * long * .05), dye)])
            s.grid(grid)
    s.blob(top + tilt @ Vector((0, 0, .1 * size)), (.3 * size, .3 * size, .2 * size), lambda d, q: heart * (.72 + .4 * max(0, d.z)) * s.roll(.85, 1.1), 2, .12, 6)
    return s


def toadstools():
    s = Shape(51)
    for x, y, h, r in ((-3.6, .4, 9, 5.6), (4.2, -1, 5.6, 3.7), (.6, 3.6, 3.4, 2.2)):
        lean = s.roll(-.5, .5)
        cream = hexa('d8cbb0')
        s.tube([(x, y, -1.4), (x + lean * .3, y, h * .3), (x + lean * .8, y, h * .75), (x + lean, y, h)],
               [r * .36, r * .27, r * .22, r * .24], [cream * .68, cream * .92, cream, cream * .85], 9, False)
        s.tube([(x + lean * .85, y, h * .7), (x + lean * .85, y, h * .78)], [r * .42, r * .24], [cream * .9, cream], 9, False)
        rows, segments = [], 16
        profile = ((.2, -.05), (.72, -.1), (.97, -.02), (1, .1), (.9, .32), (.68, .53), (.38, .67))
        for j, (q, z) in enumerate(profile):
            row = []
            for k in range(segments):
                a = TAU * k / segments
                wave = 1 + .05 * math.sin(3 * a + x) * q
                red = mix(hexa('ad2a22'), hexa('dc4a35'), z * 1.4) * s.roll(.95, 1.04)
                row.append(s.point((x + lean + math.cos(a) * r * q * wave, y + math.sin(a) * r * q * wave, h + z * r), hexa('cdbd9c') * (.62 + .2 * (k % 2)) if j < 2 else red))
            rows.append(row)
        rows.append([s.point((x + lean, y, h + .72 * r), hexa('d2432f'))])
        s.grid(rows, True)
        for k in range(9 if r > 3 else 5):
            a, q = k * 2.4, .28 + .62 * ((k * .37) % 1)
            z = .72 - .62 * q ** 2.6
            s.blob((x + lean + math.cos(a) * r * q, y + math.sin(a) * r * q, h + z * r), (r * .1, r * .1, r * .05), hexa('e2d8c4'), 1, .25, 2, 0, k)
    return s


def pebbles(seed, dyes, layout):
    s = Shape(seed)
    for k, (x, y, r) in enumerate(layout):
        dye = hexa(dyes[k % len(dyes)])
        tone = lambda d, q, dye=dye: dye * (.84 + .5 * noise.noise(d * 2.3 + Vector((k, 0, 0))) + .12 * d.z)
        s.blob((x, y, r * .22), (r, r * s.roll(.68, .9), r * s.roll(.46, .62)), tone, 2, .26, 1.3, .3, k * 3.1 + seed)
    return s


def pot_plant(seed, clay, low, high):
    s = Shape(seed)
    clay = hexa(clay)
    rows = []
    for r, z, dye in ((1.7, -1, .7), (2.35, 1.9, .95), (2.75, 1.95, 1.05), (2.8, 2.7, 1.1), (2.5, 2.75, 1), (2.35, 2.3, .6)):
        rows.append([s.point((r * math.cos(TAU * k / 14), r * math.sin(TAU * k / 14), z), clay * dye * s.roll(.92, 1.05)) for k in range(14)])
    rows.append([s.point((0, 0, 2.4), hexa('3d2c20'))])
    s.grid(rows, True)
    rosette(s, (0, 0, 2.3), 15, 4, 1.05, 1.15, hexa(low), hexa(high), seed)
    return s


def coral(seed, low, high):
    s = Shape(seed)
    def grow(root, way, length, r, level):
        root, way = Vector(root), way.normalized()
        bend = Vector((s.roll(-.2, .2), s.roll(-.2, .2), .2))
        path = [root + way * (length * t) + bend * (length * t * t) for t in (0, .35, .7, 1)]
        shade = [mix(hexa(low), hexa(high), (p.z + 1) / 8) for p in path]
        s.tube(path, [r, r * .88, r * .82, r * .9], shade, 5 if level else 4)
        if level:
            for k in range(2):
                a = s.roll(0, TAU)
                out = Vector((math.cos(a), math.sin(a), 0))
                grow(path[1 + k % 3], way * .8 + out * .8 + UP * .35, length * s.roll(.5, .72), r * .74, level - 1)
    for a in (0, 2.2, 4.3):
        grow((.7 * math.cos(a), .7 * math.sin(a), -1), Vector((.32 * math.cos(a), .32 * math.sin(a), 1)), s.roll(3.8, 5), .82, 2)
    return s


def succulent(seed, low, high, reach, rise, width):
    s = Shape(seed)
    rosette(s, (0, 0, -.5), 17, reach, rise, width, hexa(low), hexa(high), seed)
    return s


GROUND = [(0, 0, 2.3), (5.2, 1.7, 1.5), (-4.3, 3.1, 1.2), (-2.6, -4.4, 1.7), (3.4, -3.9, .8), (1.1, 5.2, .7)]
MODELS = {
    'blade': lambda: unit_leaf(False),
    'broad': lambda: unit_leaf(True),
    'palm': palm,
    'fir': lambda: fir(False),
    'firsnow': lambda: fir(True),
    'bush': bush,
    'grass': lambda: tuft(41, 19, 13, hexa('4a7030'), hexa('a9c858'), 3.4, .95),
    'daisy': lambda: flower(42, 15, 2, hexa('d9d2bf'), hexa('f0ebdc'), hexa('d69a22'), 14, 5),
    'toadstool': toadstools,
    'daisylet': lambda: flower(43, 12, 1, hexa('dad3c1'), hexa('eee8d8'), hexa('d8a02c'), 8.5, 2.7),
    'poppy': lambda: flower(44, 6, 2, hexa('d2443c'), hexa('ef7a66'), hexa('3a2c22'), 8.8, 2.6),
    'marigold': lambda: flower(45, 11, 2, hexa('e8842a'), hexa('ffc04e'), hexa('a55c1e'), 7, 2.6),
    'pebbles': lambda: pebbles(46, ['d2c5ae', 'a8a099', 'c4ab90', '93969b', 'dccfb8'], GROUND),
    'agave': lambda: succulent(47, '3a7358', 'a6c680', 6.6, .95, 1.75),
    'potted': lambda: pot_plant(48, 'a5573a', '3a7358', 'a4c682'),
    'coralred': lambda: coral(49, 'c4524a', 'f4b39c'),
    'coralgold': lambda: coral(50, 'cf9446', 'f5dfae'),
    'sprig': lambda: fir(True, True),
}
SCALE = {'sprig': 9.5}


def bake(name, s):
    """Blender works out the smooth normals and measures the occlusion."""
    mesh = bpy.data.meshes.new(name)
    size = SCALE.get(name, 1)
    mesh.from_pydata([p * size for p in s.p], [], s.f)
    mesh.update()
    normals = [s.n.get(i) or v.normal.copy() for i, v in enumerate(mesh.vertices)]
    points = [v.co.copy() for v in mesh.vertices]
    tree = BVHTree.FromPolygons(points, s.f)
    span = max(max(p[a] for p in points) - min(p[a] for p in points) for a in range(3))
    dice = random.Random(5)
    rays = []
    while len(rays) < 56:
        d = Vector((dice.uniform(-1, 1), dice.uniform(-1, 1), dice.uniform(-1, 1)))
        if .1 < d.length < 1:
            rays.append(d.normalized())
    colours, unit = [], name in ('blade', 'broad')
    for p, n, c in zip(points, normals, s.c):
        if unit:
            colours.append(c)
            continue
        # Leaves are seen from both sides, so the open sky counts and not only the front.
        blocked = total = 0
        for d in rays:
            w = max(0, d.dot(n)) + .35 * max(0, d.z)
            if w <= .05:
                continue
            total += w
            hit = tree.ray_cast(p + n * span * .002 + d * span * .004, d, span * .3)
            if hit[0] is not None:
                blocked += w * (1 - .6 * hit[3] / (span * .3))
        colours.append(c * (1 - .5 * blocked / total))
    obj = bpy.data.objects.new(name, mesh)
    paint = mesh.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    for i, c in enumerate(colours):
        paint.data[i].color = (*[max(0, min(1, v)) ** 2.2 for v in c], 1)
    for poly in mesh.polygons:
        poly.use_smooth = True
    bpy.context.collection.objects.link(obj)
    reach = max(max(abs(v) for v in p) for p in points)
    data = bytearray()
    for p, n, c in zip(points, normals, colours):
        # Blender X, Y, Z to game X, Y up, -Z, which keeps the winding.
        q, m = (p.x, p.z, -p.y), (n.x, n.z, -n.y)
        data += struct.pack('<3h3b3B', *[round(v / reach * 32767) for v in q], *[round(max(-1, min(1, v)) * 127) for v in m],
                            *[round(max(0, min(1, v)) * 255) for v in c])
    for f in s.f:
        data += struct.pack('<3H', *f)
    print(f'{name}: {len(points)} points, {len(s.f)} triangles')
    return [len(points), round(reach, 5), base64.b64encode(bytes(data)).decode()]


def preview(file):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 32
    scene.render.resolution_x, scene.render.resolution_y = 1800, 1000
    paint = bpy.data.materials.new('paint')
    paint.use_nodes = True
    nodes, links = paint.node_tree.nodes, paint.node_tree.links
    dye = nodes.new('ShaderNodeVertexColor')
    dye.layer_name = 'Col'
    links.new(dye.outputs['Color'], nodes['Principled BSDF'].inputs['Base Color'])
    nodes['Principled BSDF'].inputs['Roughness'].default_value = .7
    shown = [o for o in bpy.context.collection.objects if o.type == 'MESH' and o.data.color_attributes]
    for i, o in enumerate(shown):
        o.data.materials.append(paint)
        reach = max(max(abs(v) for v in p.co) for p in o.data.vertices)
        o.scale = [1 / reach] * 3
        o.location = ((i % 6) * 2.3, -(i // 6) * 2.9, 0)
    world = bpy.data.worlds.new('sky')
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (.55, .65, .8, 1)
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy, sun.rotation_euler = 3.5, (.7, .3, .4)
    camera = bpy.data.objects.new('camera', bpy.data.cameras.new('camera'))
    camera.data.type, camera.data.ortho_scale = 'ORTHO', 14.4
    camera.location, camera.rotation_euler = (5.75, -15.9, 9.5), (math.radians(58), 0, 0)
    for o in (sun, camera):
        bpy.context.collection.objects.link(o)
    scene.camera, scene.render.filepath = camera, str(file)
    bpy.ops.render.render(write_still=True)


bpy.ops.wm.read_factory_settings(use_empty=True)
baked = {name: bake(name, make()) for name, make in MODELS.items()}
OUT.write_text(json.dumps(baked, separators=(',', ':')) + '\n', encoding='utf-8', newline='\n')
print(f'{OUT.name}: {OUT.stat().st_size // 1024} KB')
if '--preview' in sys.argv:
    preview(Path(sys.argv[sys.argv.index('--preview') + 1]).resolve())
