"""Renders the tiling ground pictures in Tools/Surfaces as real geometry.

blender -b --factory-startup -P Tools/RenderSurfaces.py -- [Reef Lawn ...] [--out DIR] [--size 2048] [--samples 384]

Every scene is one square tile whose stones, blades or planks may cross the border. The tile is
placed nine times side by side and the camera sees exactly the middle one, so the picture repeats
without a seam. The pictures in WALLS dress the houses of the backdrop. They have no colour of their own, so
one file is enough: slope in red and green, brightness in blue (WHITE is the mean). For all others a second picture, <name>_Form.png, holds the slope in red and green (.5 is level,
STEEP the largest value) and the roughness in blue. Mean colour and contrast come from TARGET,
because the ground material of BuildMaterials.py divides by the mean.
"""
import argparse
import math
import os
import sys

import bpy
import numpy as np

W = 10.0
# Mean linear colour and relative contrast of the pictures these replace, so every venue keeps its look.
TARGET = {
    'Reef': ((.6918, .4630, .2578), .38),
    'Lawn': ((.0716, .1573, .0238), .62),
    'Slate': ((.0181, .0655, .1248), .33),
    'Stone': ((.3665, .3253, .2912), .28),
    'Timber': ((.6425, .3085, .1030), .25),
    'Enamel': ((.7872, .8088, .7721), .085),
    'Alloy': ((.2072, .2543, .2739), .26),
    'Felt': ((.4576, .4788, .4980), .40),
    'Grain': ((.7573, .5312, .2054), .14),
    'Frost': ((.7423, .8367, .9401), .065),
}

# Walls and roofs of the backdrop with their relative contrast. Facades.cjs lays them 128 units wide.
WALLS = {'Wall_brick': .26, 'Wall_roof': .30, 'Wall_board': .26, 'Wall_plaster': .10, 'Wall_block': .22, 'Wall_leaf': .42,
         'Wall_cloth': .15, 'Wall_metal': .13, 'Wall_rock': .34}
WHITE = .4


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def field(rng, size, low, high, fall=1.0):
    """Seamless noise with waves between low and high cycles per tile, scaled to -1..1."""
    f = np.fft.fftfreq(size, 1 / size)
    r = np.hypot(f[:, None], f[None, :])
    gain = np.where((r >= low) & (r <= high), np.maximum(r, 1e-9) ** -fall, 0)
    wave = np.fft.ifft2(np.fft.fft2(rng.standard_normal((size, size))) * gain).real
    return wave / (np.abs(wave).max() + 1e-9)


def read(grid, x, y):
    n = len(grid)
    u, v = np.mod(x / W * n, n), np.mod(y / W * n, n)
    i, j = np.floor(u).astype(int) % n, np.floor(v).astype(int) % n
    a, b = u - np.floor(u), v - np.floor(v)
    k, m = (i + 1) % n, (j + 1) % n
    return ((grid[j, i] * (1 - a) + grid[j, k] * a) * (1 - b) + (grid[m, i] * (1 - a) + grid[m, k] * a) * b)


class Pile:
    """Collects many small meshes with a colour and a private texture space per corner."""

    def __init__(self):
        self.verts, self.faces, self.tint, self.place, self.count = [], [], [], [], 0

    def add(self, verts, faces, tint, place):
        self.verts.append(verts)
        self.faces.append(faces + self.count)
        self.tint.append(np.broadcast_to(tint, (len(verts), 3)))
        self.place.append(place)
        self.count += len(verts)

    def build(self, name, material, normals=None):
        verts, faces = np.concatenate(self.verts), np.concatenate(self.faces)
        mesh = bpy.data.meshes.new(name)
        mesh.vertices.add(len(verts))
        mesh.vertices.foreach_set('co', verts.astype(np.float32).ravel())
        sides = faces.shape[1]
        mesh.loops.add(faces.size)
        mesh.loops.foreach_set('vertex_index', faces.astype(np.int32).ravel())
        mesh.polygons.add(len(faces))
        mesh.polygons.foreach_set('loop_start', np.arange(0, faces.size, sides, dtype=np.int32))
        mesh.update(calc_edges=True)
        mesh.shade_smooth()
        if normals is not None:
            mesh.normals_split_custom_set_from_vertices(normals)
        for key, kind, data in (('Tint', 'FLOAT_VECTOR', self.tint), ('Place', 'FLOAT_VECTOR', self.place)):
            slot = mesh.attributes.new(key, kind, 'POINT')
            slot.data.foreach_set('vector', np.concatenate(data).astype(np.float32).ravel())
        mesh.materials.append(material)
        for x in (-W, 0, W):
            for y in (-W, 0, W):
                item = bpy.data.objects.new(name, mesh)
                item.location = (x, y, 0)
                bpy.context.collection.objects.link(item)


class Term:
    """A node output that can be combined with + - * and numbers. Vectors and values mix freely."""

    def __init__(self, brush, socket, wide=False):
        self.brush, self.socket, self.wide = brush, socket, wide

    def _with(self, other, kind):
        brush = self.brush
        wide = self.wide or (other.wide if isinstance(other, Term) else isinstance(other, tuple))
        node = brush.tree.nodes.new('ShaderNodeVectorMath' if wide else 'ShaderNodeMath')
        node.operation = kind
        for slot, item in ((0, self), (1, other)):
            if isinstance(item, Term):
                brush.tree.links.new(item.socket, node.inputs[slot])
            else:
                node.inputs[slot].default_value = ((item,) * 3 if not isinstance(item, tuple) else item) if wide else item
        return Term(brush, node.outputs[0], wide)

    def __add__(self, other):
        return self._with(other, 'ADD')

    def __sub__(self, other):
        return self._with(other, 'SUBTRACT')

    def __mul__(self, other):
        return self._with(other, 'MULTIPLY')

    def __pow__(self, other):
        return self._with(other, 'POWER')

    def inv(self):
        return self * -1.0 + 1.0

    def ramp(self, low, high):
        node = self.brush.tree.nodes.new('ShaderNodeMapRange')
        node.interpolation_type = 'SMOOTHSTEP'
        # Smoothstep needs rising limits.
        flip = low > high
        node.inputs['From Min'].default_value, node.inputs['From Max'].default_value = (high, low) if flip else (low, high)
        node.inputs['To Min'].default_value, node.inputs['To Max'].default_value = (1, 0) if flip else (0, 1)
        self.brush.tree.links.new(self.socket, node.inputs['Value'])
        return Term(self.brush, node.outputs['Result'])

    def sine(self):
        return self._with(0.0, 'SINE')

    def fract(self):
        return self._with(0.0, 'FRACT')


class Brush:
    """Nodes for one material. floor=True wraps all patterns around the tile, so they have no seam."""

    def __init__(self, tree, floor):
        self.tree, self.floor = tree, floor
        self.tint, self.place = self.read('Tint'), self.read('Place')

    def read(self, name):
        node = self.tree.nodes.new('ShaderNodeAttribute')
        node.attribute_name = name
        return Term(self, node.outputs['Vector'], True)

    def _wrap(self, scale):
        # A torus in four dimensions: both directions close after one tile.
        split = self.tree.nodes.new('ShaderNodeSeparateXYZ')
        self.tree.links.new(self.place.socket, split.inputs[0])
        parts = []
        for slot in (0, 1):
            turn = Term(self, split.outputs[slot]) * (2 * math.pi / W)
            for kind in ('COSINE', 'SINE'):
                parts.append(turn._with(0.0, kind) * (scale[slot] * W / (2 * math.pi)))
        join = self.tree.nodes.new('ShaderNodeCombineXYZ')
        for slot in range(3):
            self.tree.links.new(parts[slot].socket, join.inputs[slot])
        return Term(self, join.outputs[0], True), parts[3]

    def _pattern(self, kind, scale, **values):
        scale = scale if isinstance(scale, tuple) else (scale,) * 3
        node = self.tree.nodes.new(kind)
        for key, value in values.items():
            if key.islower():
                setattr(node, key, value)
        if self.floor:
            for key in ('noise_dimensions', 'voronoi_dimensions'):
                if hasattr(node, key):
                    setattr(node, key, '4D')
            where, fourth = self._wrap(scale)
            self.tree.links.new(fourth.socket, node.inputs['W'])
        else:
            where = self.place * scale
        self.tree.links.new(where.socket, node.inputs['Vector'])
        for key, value in values.items():
            if not key.islower():
                node.inputs[key].default_value = value
        return node

    def noise(self, scale, detail=5.0, rough=.6, bend=0.0):
        """Soft pattern around .5."""
        return Term(self, self._pattern('ShaderNodeTexNoise', scale, Scale=1.0, Detail=detail, Roughness=rough,
                                        Distortion=bend).outputs[0])

    def vary(self, scale, amount, detail=5.0, bend=0.0):
        """Factor around 1."""
        return (self.noise(scale, detail, .6, bend) - .5) * (2 * amount * 1.6) + 1.0

    def crack(self, scale, width):
        """1 on the borders of irregular cells."""
        node = self._pattern('ShaderNodeTexVoronoi', scale, feature='DISTANCE_TO_EDGE', Scale=1.0, Randomness=1.0)
        # Bend the straight borders a little.
        return Term(self, node.outputs['Distance']).ramp(width, 0.0)

    def spots(self, scale, size, share=1.0):
        """Round dots. share is the part of the cells that has one."""
        node = self._pattern('ShaderNodeTexVoronoi', scale, feature='F1', Scale=1.0, Randomness=1.0)
        dot = Term(self, node.outputs['Distance']).ramp(size, size * .45)
        if share < 1:
            split = self.tree.nodes.new('ShaderNodeSeparateColor')
            self.tree.links.new(node.outputs['Color'], split.inputs[0])
            dot = dot * Term(self, split.outputs[0]).ramp(share + .01, share)
        return dot

    def hollow(self, reach):
        """1 deep inside joints and under edges."""
        node = self.tree.nodes.new('ShaderNodeAmbientOcclusion')
        node.samples = 8
        node.inputs['Distance'].default_value = reach
        return Term(self, node.outputs['AO']).inv()

    def edge(self):
        """1 on worn, outward bent edges."""
        node = self.tree.nodes.new('ShaderNodeNewGeometry')
        return Term(self, node.outputs['Pointiness']).ramp(.52, .62)

    def mix(self, a, b, t):
        node = self.tree.nodes.new('ShaderNodeMix')
        node.data_type = 'VECTOR'
        for item, slot in ((t, node.inputs[0]), (a, node.inputs[4]), (b, node.inputs[5])):
            if isinstance(item, Term):
                self.tree.links.new(item.socket, slot)
            else:
                slot.default_value = item
        return Term(self, node.outputs[1], True)


SWITCHES = []
STEEP = 1.5  # Largest slope a relief picture can store. BuildMaterials.py multiplies by the same number.


def skin(name, look, bump=.02, floor=False):
    """look(brush) returns colour, height (0..1) and roughness. bump is the height of 1 in tile units.

    A switch replaces the lit surface by its slope and roughness for the second picture."""
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    tree = material.node_tree
    shader = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
    shader.inputs['Specular IOR Level'].default_value = 0.0
    brush = Brush(tree, floor)
    colour, height, rough = look(brush)
    tree.links.new(colour.socket, shader.inputs['Base Color'])
    shader.inputs['Roughness'].default_value = 1.0
    swell = tree.nodes.new('ShaderNodeBump')
    swell.inputs['Strength'].default_value = 1.0
    swell.inputs['Distance'].default_value = bump
    if isinstance(height, Term):
        tree.links.new(height.socket, swell.inputs['Height'])
    tree.links.new(swell.outputs[0], shader.inputs['Normal'])
    split = tree.nodes.new('ShaderNodeSeparateXYZ')
    tree.links.new(swell.outputs[0], split.inputs[0])
    up = Term(brush, split.outputs[2])._with(.25, 'MAXIMUM')
    join = tree.nodes.new('ShaderNodeCombineXYZ')
    # The picture runs downwards, so the second slope keeps its sign.
    for slot, sign in ((0, -1), (1, 1)):
        lean = Term(brush, split.outputs[slot])._with(up, 'DIVIDE') * (sign * .5 / STEEP) + .5
        tree.links.new(lean.socket, join.inputs[slot])
    if isinstance(rough, Term):
        tree.links.new(rough.socket, join.inputs[2])
    else:
        join.inputs[2].default_value = rough
    glow, swap = tree.nodes.new('ShaderNodeEmission'), tree.nodes.new('ShaderNodeMixShader')
    tree.links.new(join.outputs[0], glow.inputs[0])
    tree.links.new(shader.outputs[0], swap.inputs[1])
    tree.links.new(glow.outputs[0], swap.inputs[2])
    end = next(n for n in tree.nodes if n.type == 'OUTPUT_MATERIAL')
    tree.links.new(swap.outputs[0], end.inputs['Surface'])
    swap.inputs[0].default_value = 0.0
    SWITCHES.append(swap.inputs[0])
    return material


def plain(name, rough=.9, vary=0.0, scale=10.0):
    return skin(name, lambda k: (k.tint * k.vary(scale, vary) if vary else k.tint, 0, rough), floor=True)


def lattice(nx, ny):
    j, i = np.mgrid[0:ny, 0:nx]
    a = (j * (nx + 1) + i).ravel()
    return np.stack([a, a + 1, a + nx + 2, a + nx + 1], 1)


def ground(height, tint, material, cells=512):
    """A closed floor. height and tint are functions of x and y that repeat with the tile."""
    j, i = np.mgrid[0:cells + 1, 0:cells + 1]
    x, y = (i / cells - .5).ravel() * W, (j / cells - .5).ravel() * W
    pile = Pile()
    z = height(x, y)
    # Normals that know the neighbouring tile. Each copy alone would bend them at its border.
    grid = z.reshape(cells + 1, cells + 1)[:-1, :-1]
    lean = [np.pad((np.roll(grid, -1, axis) - np.roll(grid, 1, axis)) * cells / (2 * W), (0, 1), 'wrap').ravel()
            for axis in (1, 0)]
    normals = np.stack([-lean[0], -lean[1], np.ones_like(z)], 1)
    normals /= np.linalg.norm(normals, axis=1, keepdims=True)
    pile.add(np.stack([x, y, z], 1), lattice(cells, cells), tint(x, y), np.stack([x, y, x * 0], 1))
    pile.build('Floor', material, normals)


def slab(pile, rng, centre, size, tall, round_, tint, waves, tilt=(0, 0), wobble=.0, dent=.0, base=0.0, step=.03, turn=False):
    """Rounded plate. waves are seamless fields for the outline and the worn top."""
    nx, ny = max(6, int(size[0] / step)), max(6, int(size[1] / step))

    def spread(n, half):
        # More rows close to the rim, where the rounding needs them.
        t = np.linspace(-1, 1, n + 1)
        t = np.sign(t) * (1 - (1 - np.abs(t)) ** 1.35)
        return t * half
    v, u = np.meshgrid(spread(ny, size[1] / 2), spread(nx, size[0] / 2), indexing='ij')
    u, v = u.ravel(), v.ravel()
    near = np.minimum(size[0] / 2 - np.abs(u), size[1] / 2 - np.abs(v))
    # Corner rounding: distance to a rounded rectangle.
    qx, qy = np.abs(u) - (size[0] / 2 - round_), np.abs(v) - (size[1] / 2 - round_)
    out = np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0)
    inside = np.clip(round_ - out, 0, round_) / round_
    x, y = centre[0] + u, centre[1] + v
    worn = read(waves[1], x * 1.0 + 1.7 * rng.integers(9), y) if dent else 0
    z = base + tall * np.sqrt(np.clip(1 - (1 - inside) ** 2, 0, 1)) + dent * worn * smooth(0, 1, inside)
    # The square corners of the grid lie outside the rounded outline. They sink below the floor.
    z = z + tilt[0] * u + tilt[1] * v - 2.5 * np.maximum(out - round_, 0)
    if wobble:
        fade = 1 - smooth(0, .35, near)
        x = x + wobble * read(waves[0], x, y) * fade
        y = y + wobble * read(waves[0], y + 3.1, x) * fade
    seed = rng.uniform(0, 400, 3)
    place = np.stack([v if turn else u, u if turn else v, u * 0], 1) + seed
    pile.add(np.stack([x, y, z], 1), lattice(nx, ny), tint, place)


def ball(detail=3):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=detail, radius=1)
    item = bpy.context.object
    mesh = item.data
    verts = np.array([v.co[:] for v in mesh.vertices])
    faces = np.array([p.vertices[:] for p in mesh.polygons])
    bpy.data.objects.remove(item)
    return verts, faces


def scatter(rng, rows, tight=.9, tries=60):
    """Dart throwing on a torus. rows holds (count, smallest, largest), biggest first."""
    cells = {}
    spots = []
    size = .5
    many = int(W / size)

    def fits(x, y, r):
        reach = int(math.ceil((r + rows[0][2]) / size))
        cx, cy = int(x / size), int(y / size)
        for i in range(cx - reach, cx + reach + 1):
            for j in range(cy - reach, cy + reach + 1):
                for (a, b, q) in cells.get((i % many, j % many), ()):
                    dx, dy = abs(a - x), abs(b - y)
                    dx, dy = min(dx, W - dx), min(dy, W - dy)
                    if dx * dx + dy * dy < (tight * (q + r)) ** 2:
                        return False
        return True
    for count, low, high in rows:
        done = 0
        for _ in range(count * tries):
            r = rng.uniform(low, high)
            x, y = rng.uniform(0, W, 2)
            if fits(x, y, r):
                cells.setdefault((int(x / size) % many, int(y / size) % many), []).append((x, y, r))
                spots.append((x - W / 2, y - W / 2, r))
                done += 1
                if done == count:
                    break
    return spots


def pebble(pile, rng, shape, spot, tint, lift, flat=.62, rugged=.10):
    verts, faces = shape
    x, y, r = spot
    v = verts.copy()
    bend = np.ones(len(v))
    for _ in range(4):
        way = rng.standard_normal(3)
        way /= np.linalg.norm(way)
        bend += rugged * np.sin(v @ way * rng.uniform(1.2, 2.8) + rng.uniform(0, 6))
    v = v * bend[:, None]
    v = np.sign(v) * np.abs(v) ** .92
    long = rng.uniform(1.0, 1.22)
    v = v * (r * long, r / long, r * flat)
    a = rng.uniform(0, 6.283)
    c, s = math.cos(a), math.sin(a)
    place = v / .3 + rng.uniform(0, 400, 3)
    v = np.stack([v[:, 0] * c - v[:, 1] * s + x, v[:, 0] * s + v[:, 1] * c + y, v[:, 2] + lift], 1)
    pile.add(v, faces, tint, place)


def cobble(k):
    grit, wide = k.noise(26, 6), k.noise(1.6, 3)
    pits = k.spots(9, .34, .5) * k.noise(3, 2).ramp(.42, .62)
    split = k.crack((.55, .55, .55), .012) * k.noise(.9, 2).ramp(.52, .60)
    dark, pale = k.noise(70, 2).ramp(.60, .72), k.noise(64, 2).ramp(.62, .74)
    lichen = k.noise(2.6, 7, .7).ramp(.60, .66) * k.noise(.5, 1).ramp(.50, .62)
    colour = k.tint * k.vary(1.6, .20) * k.vary(9, .16)
    colour = colour * (dark * -.42 + 1.0) * (pale * .38 + 1.0)
    colour = k.mix(colour, (.50, .50, .37), lichen * .62)
    colour = colour * (pits * -.45 + 1.0) * (split * -.75 + 1.0) * (k.edge() * .22 + 1.0)
    colour = k.mix(colour, (.115, .085, .055), k.hollow(.22).ramp(.28, .85) * .85)
    return colour, grit * .5 + wide * .8 + k.noise(6, 5) - pits * .7 - split * 1.2 + lichen * .15, grit * .5 + .55


def mortar(k):
    moss = k.noise(.9, 5).ramp(.50, .60)
    stones = k.spots(7, .36, .6)
    colour = k.tint * k.vary(12, .35) * (stones * .45 + 1.0)
    return k.mix(colour, (.075, .105, .030), moss * .8), k.noise(14, 5) + stones * .6 + moss * k.noise(30, 3), 1.0


def shingle(k):
    # Split slate: thin layers break off in terraces, with fine cleavage lines across.
    layers = k.noise((.9, .55, 1), 4, .55, .4) * 7.0
    step = layers.fract()
    rim = step.ramp(.90, 1.0) * k.noise(1.1, 2).ramp(.42, .58)
    lines = k.noise((3, 24, 1), 4)
    rust = k.noise(.8, 5).ramp(.60, .74)
    lichen = k.noise(3.2, 8, .72).ramp(.63, .67) * k.noise(.45, 1).ramp(.48, .60)
    colour = k.tint * k.vary((1.4, 5, 1), .30) * k.vary(26, .16) * (rim * -.45 + 1.0)
    colour = k.mix(colour, (.115, .085, .060), rust * .42)
    colour = k.mix(colour, (.19, .22, .17), lichen * .62)
    colour = colour * (k.edge() * .55 + 1.0)
    colour = k.mix(colour, (.012, .017, .017), k.hollow(.18).ramp(.3, .9) * .7)
    return colour, layers * .10 - rim * .5 + lines * .45 + k.noise(18, 4) * .35 + lichen * .25, lines * .35 + .45


def wood(k):
    cell = Term(k, k._pattern('ShaderNodeTexVoronoi', (.62, .17, 1), feature='F1', Scale=1.0, Randomness=1.0).outputs['Distance'])
    knot = cell.ramp(.115, .03)
    # Growth rings run along the board and swirl around the knots.
    wave = k.noise((1.0, .11, 1), 2, .35) * 17.0 + cell.ramp(.42, .0) * 3.2 + k.noise((5, .35, 1), 3) * .9
    ring = wave.fract()
    late = ring.ramp(.35, .97) * ring.ramp(1.0, .97)
    pores = k.noise((70, 1.7, 1), 3).ramp(.56, .74)
    split = k.noise((8, .22, 1), 2).ramp(.715, .745)
    grey = k.noise((.8, .20, 1), 4).ramp(.40, .72)
    scuff = k.noise((14, 9, 1), 6, .7).ramp(.60, .72)
    colour = k.tint * k.vary((1.2, .25, 1), .24) * (late * -.40 + 1.0) * (pores * -.40 + 1.0)
    colour = k.mix(colour, k.tint * (.52, .58, .75), grey * .45)
    colour = k.mix(colour, (.085, .033, .012), knot * .88)
    colour = colour * (scuff * .20 + 1.0) * (split * -.86 + 1.0) * (k.edge() * .25 + 1.0)
    colour = k.mix(colour, (.050, .028, .014), k.hollow(.14).ramp(.3, .9) * .85)
    return colour, late * .55 - pores * .5 - split * 2.2 - knot * .4 + k.noise((3, .4, 1), 3) * .8, late * -.15 + grey * .3 + .5


def glaze(k):
    # Crazed porcelain with a chipped rim and a little grime.
    craze = k.crack(2.6, .012) * k.noise(.7, 2).ramp(.42, .56)
    chip = k.edge() * k.noise(3.4, 5, .7).ramp(.56, .60)
    stain = k.noise(1.1, 6).ramp(.50, .78)
    dots = k.spots(5, .10, .12)
    colour = k.tint * k.vary(.9, .05) * (craze * -.30 + 1.0) * (dots * -.30 + 1.0)
    colour = k.mix(colour, (.66, .59, .46), stain * .26)
    colour = k.mix(colour, (.50, .33, .22), chip * .9)
    colour = k.mix(colour, (.36, .29, .20), k.hollow(.13).ramp(.2, .9) * .7)
    return colour, k.noise(1.3, 2) * 1.6 - craze * .35 - chip * 1.6 - dots * .3, stain * .28 + chip * .5 + craze * .2 + .16


def grout(k):
    dirt = k.noise(1.2, 5).ramp(.36, .66)
    return k.mix(k.tint * k.vary(24, .30), (.20, .155, .10), dirt * .65), k.noise(22, 5), .95


def plate(k):
    brushed = k.noise((1.1, 46, 1), 3)
    # Long thin scratches in two directions.
    marks = (k.noise((.35, 26, 1), 1, .4, .25).ramp(.70, .735) + k.noise((21, .5, 1), 1, .4, .3).ramp(.72, .75))._with(1.0, 'MINIMUM')
    marks = marks * k.noise(.8, 2).ramp(.42, .60)
    bare = (k.edge() * k.noise(4.5, 5, .7).ramp(.38, .56))._with(marks * .8, 'MAXIMUM')
    oil = k.noise(.55, 5, .6, .6).ramp(.55, .72)
    dust = k.noise(2.2, 7, .7).ramp(.46, .74)
    colour = k.tint * k.vary((1.1, 46, 1), .10) * k.vary(.6, .16)
    colour = k.mix(colour, (.105, .095, .080), oil * .42)
    colour = k.mix(colour, (.33, .30, .26), dust * .22)
    colour = k.mix(colour, (.60, .61, .60), bare * .8)
    colour = k.mix(colour, (.040, .032, .025), k.hollow(.16).ramp(.25, .85) * .85)
    return colour, brushed * .18 - marks * .8 + k.noise(.9, 2) * 1.4, dust * .25 + oil * -.16 + bare * -.15 + brushed * .2 + .36


def pebble_look(k):
    # Quartz bands, speckles and a dull film of sediment.
    band = ((k.noise(.55, 3) * 26.0).sine()).ramp(.35, .95) * k.noise(.13, 1).ramp(.50, .56)
    specks, pale = k.noise(9, 3).ramp(.60, .70), k.noise(7.5, 3).ramp(.62, .72)
    pits = k.spots(3.4, .22, .45)
    colour = k.tint * k.vary(.8, .22) * (band * .35 + 1.0) * (specks * -.40 + 1.0) * (pale * .28 + 1.0) * (pits * -.35 + 1.0)
    colour = k.mix(colour, (.30, .19, .10), k.hollow(.12).ramp(.32, .9) * .75)
    return colour, k.noise(4, 5) - pits * .6 + band * .2, k.noise(3, 4) * .5 + .32


def sediment(k):
    return k.tint * k.vary(34, .40) * k.vary(2, .2), k.noise(30, 4), .95


def reef(rng):
    shape = ball()
    tones = np.array([(.86, .74, .55), (.80, .62, .42), (.90, .82, .68), (.74, .52, .35), (.84, .68, .52)])
    pile = Pile()
    # A lower layer closes the gaps between the stones on top.
    for layer, rows in ((0, [(500, .13, .19), (2200, .07, .12)]), (1, [(260, .17, .24), (900, .10, .16), (1700, .05, .09)])):
        for spot in scatter(rng, rows, tight=.86):
            coral = layer and spot[2] > .1 and rng.random() < .06
            tint = np.array((.72, .40, .31)) if coral else tones[rng.integers(5)] * rng.uniform(.82, 1.08)
            pebble(pile, rng, shape, spot, tint, .10 + layer * .10 + rng.uniform(-.02, .05), rugged=.2 if coral else .10)
    pile.build('Pebbles', skin('Pebble', pebble_look, .012))
    ground(lambda x, y: x * 0 + .13, lambda x, y: np.tile((.62, .40, .23), (len(x), 1)), skin('Bed', sediment, .012, True))


def lawn(rng):
    size = 256
    sway, bright = field(rng, size, 5, 22, .5), field(rng, size, 6, 48, .5)
    dry = field(rng, size, 4, 16, .5)
    count, rings = 52000, 5
    x, y = rng.uniform(-W / 2, W / 2, (2, count))
    way = read(sway, x, y) * 7 + rng.normal(0, .75, count)
    tall, wide = rng.uniform(.30, .62, count), rng.uniform(.017, .030, count)
    lean, z = rng.uniform(.35, 1.15, count), rng.uniform(-.1, .22, count)
    t = np.linspace(0, 1, rings)[None, :]
    # A blade rises and bends over. The two rims dip a little, so each blade has a soft fold.
    along = tall[:, None] * (np.sin(lean[:, None] * t) / lean[:, None] + .35 * t * t)
    up = z[:, None] + tall[:, None] * (1 - .5 * t) * t * .9
    dx, dy = np.cos(way)[:, None], np.sin(way)[:, None]
    slim = wide[:, None] * np.sqrt(np.clip(1 - t ** 2.2, 0, 1)) + .0008
    mid = np.stack([x[:, None] + dx * along, y[:, None] + dy * along, up], 2)
    side = np.stack([-dy * slim, dx * slim, -.45 * slim], 2)
    other = np.stack([dy * slim, -dx * slim, -.45 * slim], 2)
    verts = np.stack([mid + side, mid, mid + other], 2).reshape(-1, 3)
    faces = []
    for r in range(rings - 1):
        for c in range(2):
            a = r * 3 + c
            faces.append((a, a + 1, a + 4, a + 3))
    faces = (np.arange(count)[:, None, None] * rings * 3 + np.array(faces)[None]).reshape(-1, 4)
    green = np.array((.085, .27, .035)) * (1 + .22 * read(bright, x, y) + rng.normal(0, .24, count))[:, None]
    straw = np.clip(read(dry, x, y) * .3 + rng.normal(-.05, .2, count), 0, .55)[:, None]
    green = np.clip(green * (1 - straw) + np.array((.27, .30, .06)) * straw, .01, 1)
    wilt = np.clip(rng.normal(-.35, .55, count), 0, 1)[:, None, None, None] * smooth(.45, 1, t)[:, :, None, None]
    tint = green[:, None, None, :] * (1 - wilt) + np.array((.30, .22, .07)) * wilt
    tint = tint * (.45 + .85 * t[:, :, None, None]) * np.array((1.08, .9, 1.0))[None, None, :, None]
    pile = Pile()
    place = np.repeat(rng.uniform(0, 400, (count, 3)), rings * 3, 0)
    pile.add(verts, faces, tint.reshape(-1, 3), place)
    pile.build('Blades', skin('Blade', lambda k: (k.tint, 0, .55)))
    ground(lambda x, y: x * 0 - .12, lambda x, y: np.tile((.03, .07, .015), (len(x), 1)), skin('Soil', sediment, .02, True))


def cuts(rng, count, spread=.18):
    steps = 1 + rng.uniform(-spread, spread, count)
    return np.concatenate([[0], np.cumsum(steps / steps.sum() * W)]) - W / 2


def slate(rng):
    waves = field(rng, 1024, 5, 150, .95), field(rng, 512, 3, 70, 1.0)
    pile, rows = Pile(), cuts(rng, 15, .16)
    for k in range(15):
        low, high = rows[k], rows[k + 1]
        across = cuts(rng, int(rng.integers(7, 10)), .28) + rng.uniform(0, 1.4)
        for a, b in zip(across, across[1:]):
            tone = np.array((.050, .125, .205)) * rng.uniform(.78, 1.22) * (1 + rng.normal(0, .02, 3))
            # The ground material puts the lower picture border at the top of a wall. The free rim of a
            # shingle therefore points to +y here and downwards in the game.
            tall = high - low + .16
            slab(pile, rng, ((a + b) / 2, (low + high) / 2 - .03), (b - a - .018, tall), .07, .05, tone, waves,
                 tilt=(rng.normal(0, .006), .13 + rng.normal(0, .012)), wobble=.045, dent=.03, base=.2 + rng.uniform(0, .02))
    pile.build('Shingles', skin('Shingle', shingle, .030))
    ground(lambda x, y: x * 0, lambda x, y: np.tile((.02, .045, .075), (len(x), 1)), plain('Batten'))


def stone(rng):
    waves = field(rng, 1024, 6, 160, 1.05), field(rng, 1024, 3, 200, .95)
    pile, n = Pile(), 11
    xs, ys = cuts(rng, n, .13), cuts(rng, n, .13)
    used = np.zeros((n, n), bool)
    for j in range(n):
        for i in range(n):
            if used[j, i]:
                continue
            i2, j2 = i, j
            if rng.random() < .24:
                if rng.random() < .6 and i + 1 < n and not used[j, i + 1]:
                    i2 = i + 1
                elif j + 1 < n and not used[j + 1, i]:
                    j2 = j + 1
            used[j:j2 + 1, i:i2 + 1] = True
            x0, x1, y0, y1 = xs[i], xs[i2 + 1], ys[j], ys[j2 + 1]
            tone = np.array((.47, .435, .40)) * rng.uniform(.80, 1.16) * (1 + rng.normal(0, .012, 3))
            slab(pile, rng, ((x0 + x1) / 2, (y0 + y1) / 2), (x1 - x0 - .055, y1 - y0 - .055), .16, .14, tone, waves,
                 tilt=tuple(rng.normal(0, .02, 2)), wobble=.085, dent=.075, base=rng.uniform(-.02, .03))
    pile.build('Cobbles', skin('Cobble', cobble, .045))
    pit = field(rng, 512, 10, 160, .6)
    ground(lambda x, y: .02 + .03 * read(pit, x, y), lambda x, y: np.tile((.17, .145, .12), (len(x), 1)),
           skin('Mortar', mortar, .035, True))


def timber(rng):
    waves = field(rng, 512, 2, 24, .9), field(rng, 512, 2, 30, 1.1)
    pile, nails, shape, xs = Pile(), Pile(), ball(2), cuts(rng, 11, .07)
    for k in range(11):
        ends = np.sort(rng.uniform(0, W, 2 if rng.random() < .75 else 1))
        if len(ends) == 2 and min(ends[1] - ends[0], W - ends[1] + ends[0]) < 2.4:
            ends = np.array([ends[0], ends[0] + rng.uniform(3.5, 6.5)])
        ends = np.append(ends, ends[0] + W) - W / 2
        for a, b in zip(ends, ends[1:]):
            for end, inward in ((a, .13), (b, -.13)):
                for side in (-.27, .27):
                    x = (xs[k] + xs[k + 1]) / 2 + side + rng.normal(0, .015)
                    head = shape[0] * (.026, .026, .012) + (x, end + inward + rng.normal(0, .015), .112 + rng.uniform(0, .012))
                    nails.add(head, shape[1], np.array((.050, .042, .038)) * rng.uniform(.7, 1.3), shape[0] + rng.uniform(0, 400, 3))
            tone = np.array((.54, .265, .095)) * rng.uniform(.78, 1.18) * (1 + rng.normal(0, .03, 3))
            slab(pile, rng, ((xs[k] + xs[k + 1]) / 2, (a + b) / 2), (xs[k + 1] - xs[k] - .035, b - a - .03), .10, .05, tone, waves,
                 tilt=(rng.normal(0, .012), 0), wobble=.02, dent=.02, base=rng.uniform(0, .025), step=.025)
    nails.build('Nails', skin('Nail', lambda k: (k.tint * k.vary(8, .4), k.noise(8, 4), .6), .004))
    pile.build('Planks', skin('Wood', wood, .016))
    ground(lambda x, y: x * 0, lambda x, y: np.tile((.10, .045, .02), (len(x), 1)), plain('Gap'))


def enamel(rng):
    waves = field(rng, 512, 5, 40, .8), field(rng, 512, 2, 26, 1.1)
    pile, n = Pile(), 8
    for j in range(n):
        for i in range(n):
            blue = np.clip(rng.normal(.35, .35), 0, 1)
            tone = (np.array((.80, .80, .755)) * (1 - blue) + np.array((.66, .775, .775)) * blue) * rng.uniform(.94, 1.04)
            cell = W / n
            slab(pile, rng, ((i + .5) * cell - W / 2 + rng.normal(0, .008), (j + .5) * cell - W / 2 + rng.normal(0, .008)),
                 (cell - .075, cell - .075), .075, .075, tone, waves, tilt=tuple(rng.normal(0, .006, 2)), wobble=.022, dent=.012, base=0)
    pile.build('Tiles', skin('Glaze', glaze, .012))
    pit = field(rng, 512, 20, 200, .5)
    ground(lambda x, y: .02 + .012 * read(pit, x, y), lambda x, y: np.tile((.42, .39, .34), (len(x), 1)),
           skin('Grout', grout, .02, True))


def alloy(rng):
    flat = np.zeros((8, 8))
    waves = flat, field(rng, 256, 1, 6, 1.2)
    pile, bolts = Pile(), Pile()
    xs = np.array([0, 1.25, 3.15, 5.0, 6.85, 8.75, 10]) - 5.0
    ys = np.array([0, 1.25, 2.75, 5.0, 7.25, 8.75, 10]) - 5.0
    shape = ball(3)
    metal = np.array((.255, .315, .335))

    def bolt(x, y, r=.085):
        v = shape[0] * (r, r, r * .62) + (x, y, .115)
        bolts.add(v, shape[1], metal * rng.uniform(1.0, 1.25), shape[0] + rng.uniform(0, 400, 3))
    socket = Pile()
    six = np.linspace(0, 2 * math.pi, 6, endpoint=False)

    def key(x, y):
        turn = rng.uniform(0, 1)
        rim = np.stack([np.cos(six + turn) * .036 + x, np.sin(six + turn) * .036 + y, six * 0 + .1692], 1)
        socket.add(rim, np.array([(0, 1, 2, 3), (0, 3, 4, 5)]), (.012, .013, .015), rim)
    for j in range(6):
        for i in range(6):
            x0, x1, y0, y1 = xs[i], xs[i + 1], ys[j], ys[j + 1]
            # Seams at the outer border and around the middle are wider, the rest is tight.
            left, right = (.034 if i in (1, 5) else .016), (.034 if i in (0, 4) else .016)
            cx, cy = (x0 + left + x1 - right) / 2, (y0 + y1) / 2
            wide, tall = x1 - x0 - left - right, y1 - y0 - .034
            vent = i in (2, 3) and j in (0, 5)
            tone = metal * rng.uniform(.90, 1.10)
            if vent:
                # Four strips and slats leave a real opening in the plate.
                hole = (.62, .42)
                for sx, sy, w, h in ((0, (tall + hole[1]) / 4, wide, (tall - hole[1]) / 2), (0, -(tall + hole[1]) / 4, wide, (tall - hole[1]) / 2),
                                     ((wide + hole[0]) / 4, 0, (wide - hole[0]) / 2, hole[1] + .04), (-(wide + hole[0]) / 4, 0, (wide - hole[0]) / 2, hole[1] + .04)):
                    slab(pile, rng, (cx + sx, cy + sy), (w, h), .10, .022, tone, waves, dent=.004)
                for k in range(5):
                    slab(pile, rng, (cx, cy - .16 + k * .08), (hole[0], .035), .07, .015, metal * .8, waves, step=.012)
            else:
                slab(pile, rng, (cx, cy), (wide, tall), .10, .06, tone, waves, tilt=tuple(rng.normal(0, .003, 2)), dent=.006)
            for bx in (x0 + left + .17, x1 - right - .17):
                for by in (y0 + .2, y1 - .2):
                    bolt(bx, by)
                    key(bx, by)
    pile.build('Plates', skin('Plate', plate, .006))
    bolts.build('Bolts', skin('Bolt', plate, .004))
    socket.build('Sockets', plain('Socket', .8))
    ground(lambda x, y: x * 0, lambda x, y: np.tile((.03, .035, .04), (len(x), 1)), plain('Below'))


def felt(rng):
    """Stocking stitch: two plump twisted strands per stitch, each row tucked into the next."""
    pile, fuzz, columns, rows = Pile(), Pile(), 14, 18
    dx, dy = W / columns, W / rows
    rings, around = 44, 30
    s = np.linspace(0, 1, rings + 1)
    angle = np.linspace(0, 2 * math.pi, around, endpoint=False)
    faces = []
    for a in range(rings):
        for b in range(around):
            c = (b + 1) % around
            faces.append((a * around + b, a * around + c, (a + 1) * around + c, (a + 1) * around + b))
    faces = np.array(faces)
    soft = field(rng, 256, 1, 10, .9)
    for j in range(rows):
        for i in range(columns):
            x0, y0 = (i + .5) * dx - W / 2, j * dy - W / 2
            for side in (-1, 1):
                off = rng.normal(0, .012, 3)
                # From the middle below to the outside above, dipping under the next row at the end.
                px = x0 + side * dx * (.10 + .30 * smooth(0, .9, s)) + off[0]
                py = y0 + dy * (-.42 + 1.95 * s) + off[1]
                pz = .20 + .17 * np.sin(np.pi * np.clip(s * 1.05, 0, 1)) - .20 * s + off[2] * .5
                fat = dx * .235 * (.35 + .65 * np.sin(np.pi * np.clip(.10 + .84 * s, 0, 1)) ** .6)
                path = np.stack([px, py, pz], 1)
                run = np.gradient(path, axis=0)
                run /= np.linalg.norm(run, axis=1)[:, None]
                flat = np.cross(run, (0, 0, 1.0))
                flat /= np.linalg.norm(flat, axis=1)[:, None]
                top = np.cross(flat, run)
                twist = angle[None, :] + side * 2.6 * s[:, None]
                # Three plies, each made of fine threads.
                r = fat[:, None] * (1 + .10 * np.abs(np.cos(1.5 * twist)) + .022 * np.cos(14 * twist + rng.uniform(0, 6)))
                body = path[:, None, :] + r[..., None] * (np.cos(angle)[None, :, None] * flat[:, None, :]
                                                         + .85 * np.sin(angle)[None, :, None] * top[:, None, :])
                tone = .60 * (1 + .03 * read(soft, np.array([x0]), np.array([y0]))[0] + rng.normal(0, .022))
                place = np.stack(np.broadcast_arrays(twist * 1.0, s[:, None] * 3, twist * 0), 2).reshape(-1, 3)
                # The noise must close around the strand, so it runs on a circle.
                place = np.stack([np.cos(place[:, 0]) * 2, place[:, 1], np.sin(place[:, 0]) * 2], 1) + rng.uniform(0, 400, 3)
                pile.add(body.reshape(-1, 3), faces, (tone, tone * .995, tone * .985), place)
                for _ in range(3):
                    k, a = rng.integers(4, rings - 8), rng.uniform(.4, 2.7)
                    foot = path[k] + fat[k] * (math.cos(a) * flat[k] + .85 * math.sin(a) * top[k])
                    way = run[k] * rng.uniform(.6, 1.2) + flat[k] * rng.normal(0, .6) + top[k] * rng.uniform(.1, .5)
                    t = np.linspace(0, 1, 6)[:, None]
                    line = foot + way * t * .22 + np.array((0, 0, -.12)) * t * t
                    thin = np.cross(way, (0, 0, 1.0))
                    thin = thin / np.linalg.norm(thin) * .0022
                    hair = np.stack([line - thin, line + thin], 1).reshape(-1, 3)
                    quads = np.array([(2 * q, 2 * q + 1, 2 * q + 3, 2 * q + 2) for q in range(5)])
                    fuzz.add(hair, quads, (.60, .60, .59), hair)
    pile.build('Yarn', skin('Wool', lambda k: (k.tint * k.vary((7, .8, 7), .24) * k.vary((22, 1.6, 22), .16), k.noise((9, .8, 9), 4), .97), .018))
    fuzz.build('Fuzz', skin('Hair', lambda k: (k.tint, 0, 1.0)))
    ground(lambda x, y: x * 0 - .15, lambda x, y: np.tile((.20, .20, .22), (len(x), 1)), plain('Inside', 1.0))


def grain(rng):
    size = 2048
    tiny, small, wide = field(rng, size, 260, 620, .2), field(rng, size, 60, 260, .5), field(rng, 512, 1, 12, 1.1)
    # Single grains: a few are darker or paler than the rest.
    salt = field(rng, size, 300, 800, 0)

    def tint(x, y):
        light = 1 + .20 * read(tiny, x, y) + .16 * read(small, x, y) + .03 * read(wide, x, y)
        light -= .30 * smooth(.42, .70, read(salt, x, y))
        light += .22 * smooth(.42, .70, -read(salt, x, y))
        return np.array((.70, .475, .19)) * light[:, None]
    ground(lambda x, y: .07 * read(wide, x, y) + .020 * read(small, x, y) + .012 * read(tiny, x, y), tint, plain('Sand', .92), 2048)
    shape = ball(1)
    crowd = field(rng, 512, 1, 7, .8)
    bits = Pile()
    tones = np.array([(.55, .30, .12), (.42, .20, .10), (.76, .60, .34), (.50, .40, .28), (.82, .68, .46)])
    for _ in range(4200):
        x, y = rng.uniform(-W / 2, W / 2, 2)
        if read(crowd, np.array([x]), np.array([y]))[0] < rng.uniform(-.7, .8):
            continue
        r = min(.02 + rng.exponential(.014), .085)
        v = shape[0] * (1 + rng.normal(0, .16, (len(shape[0]), 1))) * (r * rng.uniform(1, 1.9), r * rng.uniform(.6, 1), r * .55)
        a = rng.uniform(0, 6.283)
        c, s = math.cos(a), math.sin(a)
        z = .07 * read(wide, np.array([x]), np.array([y]))[0] + r * .12
        v = np.stack([v[:, 0] * c - v[:, 1] * s + x, v[:, 0] * s + v[:, 1] * c + y, v[:, 2] + z], 1)
        bits.add(v, shape[1], tones[rng.integers(5)] * rng.uniform(.8, 1.15), v)
    bits.build('Bits', skin('Shell', lambda k: (k.tint, 0, .5)))


def frost(rng):
    size = 2048
    drift, bend, near = field(rng, 512, 1, 3, 1.0), field(rng, 512, 2, 7, 1.0), field(rng, 512, 1, 4, 1.0)
    crisp, crumbs = field(rng, size, 200, 560, .2), field(rng, size, 40, 200, .7)

    def height(x, y):
        # Wind ridges: a slow rise and a short, soft drop. They fade in and out along their length.
        phase = 3 * (x + y) / W + 1.15 * read(drift, x, y) + .22 * read(bend, x, y)
        t = np.mod(phase, 1)
        ridge = smooth(0, .74, t) * (1 - smooth(.74, 1.0, t))
        ridge *= .30 + .70 * smooth(-.35, .45, read(near, x, y))
        return .34 * ridge + .10 * read(bend, x, y) + .030 * read(crumbs, x, y) + .010 * read(crisp, x, y)

    def tint(x, y):
        light = 1 + .05 * read(crisp, x, y) + .05 * read(crumbs, x, y)
        return np.array((.74, .82, .93)) * light[:, None]
    ground(height, tint, plain('Snow', .75), 2048)
    shape, ice = ball(1), Pile()
    for _ in range(2600):
        x, y = rng.uniform(-W / 2, W / 2, 2)
        r = min(.012 + rng.exponential(.008), .045)
        v = shape[0] * (1 + rng.normal(0, .2, (len(shape[0]), 1))) * (r * rng.uniform(1, 1.7), r, r * .5)
        v = v + (x, y, height(np.array([x]), np.array([y]))[0] + r * .2)
        ice.add(v, shape[1], np.array((.70, .79, .90)) * rng.uniform(.85, 1.1), v)
    ice.build('Ice', skin('Crystal', lambda k: (k.tint, 0, .2)))


def rows_of(rng, courses, across, gap, round_, tall, look, tone, vary, waves, shift=.5, wobble=.03, dent=.03, uneven=0.0):
    """Masonry in running bond. An even number of courses closes the pattern at the border."""
    pile, high = Pile(), W / courses
    for j in range(courses):
        ends = cuts(rng, across, uneven) + (j % 2) * shift * W / across
        for a, b in zip(ends, ends[1:]):
            shade = np.array(tone) * (1 + rng.normal(0, vary)) * (1 + rng.normal(0, .015, 3))
            slab(pile, rng, ((a + b) / 2, (j + .5) * high - W / 2), (b - a - gap, high - gap), tall, round_, np.clip(shade, .02, 1), waves,
                 tilt=tuple(rng.normal(0, .014, 2)), wobble=wobble, dent=dent, base=rng.uniform(-.015, .02))
    pile.build('Courses', look)


def clay(k):
    pits, soot = k.spots(11, .30, .5), k.noise(1.3, 5).ramp(.50, .74)
    colour = k.tint * k.vary(2.2, .16) * k.vary(24, .14) * (pits * -.35 + 1.0) * (k.edge() * .25 + 1.0) * (soot * -.28 + 1.0)
    return colour * (k.hollow(.10).ramp(.3, .9) * -.45 + 1.0), k.noise(22, 5) + k.noise(3, 3) * .6 - pits * .8, .85


def lime(k):
    return k.tint * k.vary(20, .22) * k.vary(1.3, .14), k.noise(26, 5), .95


def brick(rng):
    waves = field(rng, 512, 6, 90, .9), field(rng, 512, 4, 60, 1.0)
    rows_of(rng, 16, 6, .085, .05, .11, skin('Clay', clay, .020), (.40, .40, .40), .17, waves)
    pit = field(rng, 512, 20, 200, .5)
    # Pale joints. The material takes everything above the mean brightness by a third for lime.
    ground(lambda x, y: .045 + .012 * read(pit, x, y), lambda x, y: np.tile((.80, .80, .80), (len(x), 1)), skin('Lime', lime, .02, True))


def roof(rng):
    """Beaver tails: every course covers the joints of the one below, with a round free rim."""
    waves = field(rng, 512, 6, 90, .9), field(rng, 512, 4, 50, 1.0)
    pile, courses, across = Pile(), 8, 8
    high, wide = W / courses, W / across
    for j in range(courses):
        for i in range(across):
            # As in slate() the free rim points to +y here and downwards in the game.
            shade = np.array((.42, .42, .42)) * (1 + rng.normal(0, .15))
            slab(pile, rng, ((i + .5 + .5 * (j % 2)) * wide - W / 2 + rng.normal(0, .012), (j + .5) * high - W / 2 - .10 + rng.normal(0, .012)),
                 (wide - .045, high + .34), .11, .40, np.clip(shade, .05, 1), waves,
                 tilt=(rng.normal(0, .010), .17 + rng.normal(0, .010)), wobble=.02, dent=.02, base=.22)
    pile.build('Tiles', skin('Clay', clay, .020))
    ground(lambda x, y: x * 0, lambda x, y: np.tile((.06, .06, .06), (len(x), 1)), plain('Batten'))


def board(rng):
    """Ten boards of the same width, so Facades.cjs can lay a single beam on one of them."""
    waves = field(rng, 512, 2, 24, .9), field(rng, 512, 2, 30, 1.1)
    pile = Pile()
    for k in range(10):
        start = rng.uniform(0, W)
        shade = np.array((.42, .42, .42)) * rng.uniform(.80, 1.18)
        slab(pile, rng, (k + .5 - W / 2, start - W / 2), (.955, W - .03), .10, .05, shade, waves,
             tilt=(rng.normal(0, .014), 0), wobble=.014, dent=.02, base=rng.uniform(0, .03), step=.03)
    pile.build('Boards', skin('Wood', wood, .018))
    ground(lambda x, y: x * 0, lambda x, y: np.tile((.05, .05, .05), (len(x), 1)), plain('Gap'))


def plaster(rng):
    size = 1024
    trowel, grit, wide = field(rng, size, 6, 40, .9), field(rng, size, 90, 380, .3), field(rng, 512, 1, 6, 1.0)

    def look(k):
        cracks = k.crack(.55, .008) * k.noise(.8, 2).ramp(.56, .64)
        damp = k.noise(.7, 6).ramp(.48, .74)
        return k.tint * k.vary(9, .06) * (damp * -.14 + 1.0) * (cracks * -.45 + 1.0), k.noise(30, 4) * .5 - cracks, .95
    ground(lambda x, y: .05 * read(trowel, x, y) + .016 * read(grit, x, y) + .03 * read(wide, x, y),
           lambda x, y: np.full((len(x), 3), .5) * (1 + .05 * read(trowel, x, y) + .05 * read(grit, x, y))[:, None],
           skin('Plaster', look, .03, True), 1024)


def block(rng):
    waves = field(rng, 512, 5, 120, 1.0), field(rng, 512, 3, 120, .95)
    rows_of(rng, 6, 4, .075, .09, .15, skin('Ashlar', cobble, .045), (.42, .42, .42), .12, waves, wobble=.05, dent=.07, uneven=.22)
    pit = field(rng, 512, 20, 200, .5)
    ground(lambda x, y: .05 + .02 * read(pit, x, y), lambda x, y: np.tile((.30, .30, .30), (len(x), 1)), skin('Lime', lime, .02, True))


def foliage(rng):
    """Overlapping leaves of a treetop. Their tips point to +y here and downwards in the game."""
    count, rows, cols = 2300, 9, 4
    level = np.sort(rng.uniform(0, 1, count))
    x, y = rng.uniform(-W / 2, W / 2, (2, count))
    long, wide = rng.uniform(.72, 1.15, count), rng.uniform(.40, .52, count)
    turn, tip = rng.normal(0, .62, count), rng.normal(.10, .22, count)
    roll, curl = rng.normal(0, .22, count), rng.uniform(.10, .45, count)
    v, u = np.meshgrid(np.linspace(0, 1, rows + 1), np.linspace(-1, 1, cols + 1), indexing='ij')
    u, v = u.ravel()[None], v.ravel()[None]
    # Broad below the middle, pointed at the end, folded along the vein.
    half = wide[:, None] * .5 * np.sin(np.pi * np.clip(v, 0, 1) ** .72) ** .8
    a, b = u * half, (v - .5) * long[:, None]
    up = .75 * level[:, None] + .22 * np.abs(a) + roll[:, None] * a - tip[:, None] * b - curl[:, None] * v * v * .35
    c, s = np.cos(turn)[:, None], np.sin(turn)[:, None]
    verts = np.stack([x[:, None] + a * c - b * s, y[:, None] + a * s + b * c, up], 2)
    # Leaves deep inside the crown lie in shadow. The mean is levelled later.
    tone = (.10 + .42 * level ** 1.4) * (1 + rng.normal(0, .13, count))
    vein = 1 + .28 * (np.abs(u) < .1) * (v < .96)
    tint = np.clip(tone[:, None] * vein * (1.06 - .16 * v), .02, 1)[:, :, None] * np.ones(3)
    faces = (np.arange(count)[:, None, None] * u.size + lattice(cols, rows)[None]).reshape(-1, 4)
    pile = Pile()
    pile.add(verts.reshape(-1, 3), faces, tint.reshape(-1, 3), np.repeat(rng.uniform(0, 400, (count, 3)), u.size, 0))
    pile.build('Leaves', skin('Leaf', lambda k: (k.tint * k.vary(9, .10), k.noise(16, 3), .7), .010))
    ground(lambda x, y: x * 0 - .3, lambda x, y: np.tile((.03, .03, .03), (len(x), 1)), plain('Shade'))


def cloth(rng):
    """Canvas of awnings, sails and flags: a plain weave with thicker threads, gentle folds and a seam."""
    size, threads = 1024, 72
    slub, tone = field(rng, size, 3, 60, .7), field(rng, size, 2, 40, .8)
    fold, stain = field(rng, 512, 1, 5, 1.0), field(rng, 512, 1, 14, 1.1)
    yarn = 1 + .16 * rng.standard_normal((2, threads))

    def weave(x, y):
        # The border of the picture runs along the middle of a thread.
        x, y = x + W / threads / 2, y + W / threads / 2
        a, b = x / W * threads * np.pi, y / W * threads * np.pi
        over = np.sin(a) * np.sin(b) > 0
        warp, weft = np.abs(np.sin(a)) ** .6, np.abs(np.sin(b)) ** .6
        i, j = np.floor(x / W * threads).astype(int) % threads, np.floor(y / W * threads).astype(int) % threads
        thick = np.where(over, yarn[0][i], yarn[1][j]) * (1 + .25 * read(slub, x, y))
        return np.where(over, warp * (.55 + .45 * weft), weft * (.55 + .45 * warp)) * thick

    def seam(x):
        # One doubled hem per picture, with a row of stitches on either side.
        d = np.abs(np.mod(x / W, 1) - .5) * W
        return smooth(.26, .22, d), np.exp(-((d - .17) / .022) ** 2)

    def stitches(x, y):
        return seam(x)[1] * (np.sin(y / W * 64 * np.pi) > -.35)
    ground(lambda x, y: .040 * weave(x, y) + .16 * read(fold, x, y) + .055 * seam(x)[0] - .035 * stitches(x, y),
           lambda x, y: np.clip(.50 * (.80 + .26 * weave(x, y)) * (1 + .16 * read(stain, x, y) + .10 * read(tone, x, y))
                                * (1 + .22 * stitches(x, y)), .02, 1)[:, None] * np.ones(3),
           plain('Canvas', .95), 1024)


def metal(rng):
    """Painted sheet metal: plates with rows of rivets, shallow dents, scratches and chipped edges."""
    size = 1024
    dent, grain = field(rng, size, 2, 12, 1.0), field(rng, size, 60, 380, .3)
    grime, chip = field(rng, size, 2, 60, 1.0), field(rng, size, 10, 160, .6)
    marks = [(rng.uniform(0, W), rng.uniform(0, W), rng.normal(0, .5), rng.uniform(.3, 1.5), rng.uniform(.006, .014)) for _ in range(150)]
    plate = W / 2

    def edge(x, y):
        # Two by two plates, every other row shifted by a half. No joint lies on the border of the picture.
        x, y = x + plate / 4, y + plate / 2
        row = np.floor(np.mod(y, W) / plate)
        u = np.mod(x + row * plate / 2, plate)
        v = np.mod(y, plate)
        return np.minimum(u, plate - u), np.minimum(v, plate - v), u, v

    def rivet(x, y):
        a, b, u, v = edge(x, y)
        step = plate / 9
        along, cross = np.mod(u, step) - step / 2, np.mod(v, step) - step / 2
        d = np.minimum(np.hypot(b - .24, along), np.hypot(a - .24, cross))
        return np.sqrt(np.clip(1 - (d / .095) ** 2, 0, 1))

    def scratch(x, y):
        out = np.zeros(len(x))
        for sx, sy, turn, long, wide in marks:
            dx, dy = np.mod(x - sx + W / 2, W) - W / 2, np.mod(y - sy + W / 2, W) - W / 2
            c, s = np.cos(turn), np.sin(turn)
            u, v = dx * c + dy * s, dy * c - dx * s
            out = np.maximum(out, np.exp(-(v / wide) ** 2) * smooth(long / 2, long / 2 - .15, np.abs(u)))
        return out

    def high(x, y):
        a, b, _, _ = edge(x, y)
        gap = smooth(.05, .0, np.minimum(a, b))
        return .10 * read(dent, x, y) + .004 * read(grain, x, y) - .07 * gap + .06 * rivet(x, y) - .012 * scratch(x, y)

    def tint(x, y):
        a, b, _, _ = edge(x, y)
        near = np.minimum(a, b)
        worn = smooth(.30, .0, near) * smooth(.12, .3, read(chip, x, y))
        run = 1 - .55 * smooth(.09, .0, near)
        tone = .46 * run * (1 + .22 * read(grime, x, y)) * (1 + .28 * worn) * (1 + .22 * scratch(x, y)) * (1 + .10 * rivet(x, y))
        return np.clip(tone, .02, 1)[:, None] * np.ones(3)
    ground(high, tint, plain('Sheet', .45), 1536)


def rock(rng):
    """Weathered reef rock and coral: ridges, hollows and pores."""
    size = 1024
    broad, crest, fine = field(rng, size, 2, 10, 1.0), field(rng, size, 3, 40, 1.0), field(rng, size, 30, 320, .5)
    count = 620
    px, py = rng.uniform(0, W, (2, count))
    pr = .05 + .20 * rng.random(count) ** 3
    cell = [[] for _ in range(400)]
    for k in range(count):
        for i in range(-1, 2):
            for j in range(-1, 2):
                cell[(int(px[k] * 2) + i) % 20 * 20 + (int(py[k] * 2) + j) % 20].append(k)
    slots = max(map(len, cell))
    book = np.array([c + [count] * (slots - len(c)) for c in cell])
    ax, ay, ar = np.append(px, 1e6), np.append(py, 1e6), np.append(pr, 1e-3)

    def pore(x, y):
        a, b = np.mod(x, W), np.mod(y, W)
        near = book[np.minimum((a * 2).astype(int), 19) * 20 + np.minimum((b * 2).astype(int), 19)]
        dx = np.abs(a[:, None] - ax[near])
        dy = np.abs(b[:, None] - ay[near])
        d = np.hypot(np.minimum(dx, np.abs(W - dx)), np.minimum(dy, np.abs(W - dy))) / ar[near]
        return smooth(1.0, .35, d.min(1))

    def high(x, y):
        fold = 1 - np.abs(read(crest, x, y)) * 2.2
        return .30 * read(broad, x, y) + .11 * fold + .03 * read(fine, x, y) - .10 * pore(x, y)

    def tint(x, y):
        fold = 1 - np.abs(read(crest, x, y)) * 2.2
        tone = .42 * (1 + .45 * read(broad, x, y) + .30 * (fold - .6) + .30 * read(fine, x, y)) * (1 - .62 * pore(x, y))
        return np.clip(tone, .02, 1)[:, None] * np.ones(3)
    ground(high, tint, plain('Reef', .95), 1024)


SCENES = {'Reef': reef, 'Lawn': lawn, 'Slate': slate, 'Stone': stone, 'Timber': timber, 'Enamel': enamel,
          'Alloy': alloy, 'Felt': felt, 'Grain': grain, 'Frost': frost,
          'Wall_brick': brick, 'Wall_roof': roof, 'Wall_board': board, 'Wall_plaster': plaster, 'Wall_block': block, 'Wall_leaf': foliage,
          'Wall_cloth': cloth, 'Wall_metal': metal, 'Wall_rock': rock}


def stage(size, samples):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    SWITCHES.clear()
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for kind in ('OPTIX', 'CUDA', 'HIP', 'ONEAPI'):
        try:
            prefs.compute_device_type = kind
        except TypeError:
            continue
        prefs.get_devices()
        cards = [d for d in prefs.devices if d.type == kind]
        if cards:
            for device in prefs.devices:
                device.use = device.type == kind
            scene.cycles.device = 'GPU'
            break
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 3
    scene.render.resolution_x = scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.render.filter_size = 1.2
    scene.view_settings.view_transform = 'Raw'
    scene.render.image_settings.file_format = 'OPEN_EXR'
    scene.render.image_settings.color_depth = '32'
    scene.render.image_settings.color_mode = 'RGB'
    world = bpy.data.worlds.new('Sky')
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1)
    world.node_tree.nodes['Background'].inputs[1].default_value = 1.0
    lens = bpy.data.cameras.new('Camera')
    lens.type, lens.ortho_scale = 'ORTHO', W
    lens.clip_end = 100
    eye = bpy.data.objects.new('Camera', lens)
    eye.location = (0, 0, 20)
    scene.collection.objects.link(eye)
    scene.camera = eye
    return scene


def load(raw):
    image = bpy.data.images.load(raw)
    image.colorspace_settings.name = 'Non-Color'
    wide, high = image.size
    data = np.empty(wide * high * image.channels, np.float32)
    image.pixels.foreach_get(data)
    bpy.data.images.remove(image)
    return data.reshape(high, wide, -1)[..., :3].astype(np.float64)


def finish(name, data):
    """Give the linear picture the wanted mean and contrast and return it as sRGB."""
    mean = data.reshape(-1, 3).mean(0)
    if name in TARGET:
        goal, wanted = np.array(TARGET[name][0]), TARGET[name][1]
        rate = data / mean
        for _ in range(6):
            light = (rate * goal) @ (.3, .59, .11)
            rate = 1 + (rate - 1) * min(1.6, wanted / (light.std() / light.mean()))
            rate = np.clip(rate, .02, None)
            shot = np.clip(rate * goal, 0, 1)
            rate = shot / shot.reshape(-1, 3).mean(0)
        data = np.clip(rate * goal, 0, 1)
    data = np.where(data <= .0031308, data * 12.92, 1.055 * np.maximum(data, 1e-9) ** (1 / 2.4) - .055)
    return np.clip(data, 0, 1), mean


def save(path, data):
    high, wide = data.shape[:2]
    image = bpy.data.images.new('Out', wide, high, alpha=False)
    image.colorspace_settings.name = 'Non-Color'
    flat = np.ones((high, wide, 4), np.float32)
    # Half a step of fixed noise keeps slow gradients free of bands.
    flat[..., :3] = data + np.random.default_rng(5).uniform(-.5, .5, data.shape) / 255
    image.pixels.foreach_set(np.clip(flat, 0, 1).ravel())
    image.filepath_raw, image.file_format = path, 'PNG'
    image.save()


def main():
    own = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    asked = argparse.ArgumentParser()
    asked.add_argument('names', nargs='*')
    asked.add_argument('--out', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), 'Surfaces'))
    asked.add_argument('--size', type=int, default=2048)
    asked.add_argument('--samples', type=int, default=384)
    asked = asked.parse_args(own)
    for name in asked.names or SCENES:
        scene = stage(asked.size, asked.samples)
        SCENES[name](np.random.default_rng(sum(map(ord, name))))
        where = os.path.abspath(asked.out)
        raw = os.path.join(bpy.app.tempdir, name + '.exr')
        scene.render.filepath = raw
        bpy.ops.render.render(write_still=True)
        data, mean = finish(name, load(raw))
        if name in WALLS:
            light = load(raw) @ (.3, .59, .11)
            light /= light.mean()
            light = 1 + (light - 1) * WALLS[name] / light.std()
        else:
            save(os.path.join(where, name + '.png'), data)
        # Second look at the same scene: slope along both picture axes and roughness.
        for switch in SWITCHES:
            switch.default_value = 1.0
        scene.cycles.samples = max(32, asked.samples // 4)
        bpy.ops.render.render(write_still=True)
        form = load(raw)
        lean = np.abs(form[..., :2] - .5).mean() * 2 * STEEP
        # Level on average, also after the steepest spots are cut off.
        for _ in range(8):
            form[..., :2] += .5 - np.clip(form[..., :2], 0, 1).mean((0, 1))
        if name in WALLS:
            form[..., 2] = light * WHITE
        save(os.path.join(where, name + ('.png' if name in WALLS else '_Form.png')), np.clip(form, 0, 1))
        print('CLAW', name, 'raw mean', mean.round(3), 'slope', lean.round(3), 'rough', form[..., 2].mean().round(2))


main()
