import math

import bmesh
import bpy
from mathutils import Matrix, Vector

TARGET = Vector((0.0, 0.0, 1.7))
RIM_R, RIM_Z, BADGE_Z = 1.13, 2.72, 1.84
HALF = [(math.cos(math.pi * k / 32), math.sin(math.pi * k / 32)) for k in range(33)]
EAR = ((-0.36, 0.0, 0.14), (0.0, 0.0, 0.8), (0.36, 0.0, 0.14), (0.243, 0.352, 0.7), (0.07, 0.68, 0.095), (-0.17, 0.356, 0.7))
BOWL = ((0.0, 0.91), (0.46, 0.96), (0.80, 1.17), (1.01, 1.48), (1.09, 1.85), (1.095, 2.2), (1.10, 2.5), (1.14, 2.70))
INSIDE = ((1.08, 2.72), (1.04, 2.45), (1.03, 2.1), (0.97, 1.6), (0.70, 1.2), (0.30, 1.05), (0.0, 1.03))
STEM = ((0.32, 0.55), (0.17, 0.68), (0.27, 0.745), (0.32, 0.795), (0.27, 0.845), (0.17, 0.885), (0.32, 0.965))
PLINTH = ((0.0, 0.0, 0.0), (0.92, 0.0, 0.2), (0.92, 0.11, 0.35), (0.80, 0.135, 0.0), (0.0, 0.135, 0.0))
FOOT = ((0.80, 0.12, 0.0), (0.80, 0.27, 0.2), (0.765, 0.29, 0.0), (0.72, 0.385), (0.52, 0.445), (0.38, 0.49), (0.33, 0.58))
RINGS = ((RIM_R, RIM_Z, 0.06), (1.0, 1.48, 0.026), (0.785, 0.285, 0.036), (0.345, 0.565, 0.042))
HANDLE = ((1.04, 2.4), (1.26, 2.56), (1.51, 2.52), (1.66, 2.22), (1.57, 1.86), (1.36, 1.58), (1.12, 1.42), (0.9, 1.36))
PAD = ((0.0, 0.055), (0.12, 0.025), (0.21, -0.08), (0.295, -0.21), (0.31, -0.325), (0.22, -0.41), (0.115, -0.345), (0.0, -0.4))
TOES = ((0.145, 0.275, 0.105, 0.155, 0.14), (0.355, 0.075, 0.105, 0.15, 0.45))
LIGHTS = (
    ((-4.0, -6.0, 5.6), 4.0, 4.0, 520.0, (1.0, 0.96, 0.90)),
    ((5.2, -0.2, 2.2), 1.6, 6.0, 240.0, (1.0, 0.90, 0.74)),
    ((-5.2, 0.2, 2.2), 1.6, 6.0, 240.0, (1.0, 0.93, 0.82)),
    ((3.8, 4.6, 3.4), 2.0, 5.0, 380.0, (1.0, 0.76, 0.44)),
    ((-3.8, 4.6, 3.4), 2.0, 5.0, 380.0, (1.0, 0.76, 0.44)),
    ((-1.0, -7.0, -0.2), 5.0, 2.4, 45.0, (1.0, 0.90, 0.76)),
)
scene = bpy.context.scene
points = []

def aim(location):
    turn = (TARGET - Vector(location)).to_track_quat('-Z', 'Y')
    return Matrix.Translation(location) @ turn.to_matrix().to_4x4()

def smooth(keys, closed=False, steps=14):
    path = []
    for i, (x, y, *cut) in enumerate(keys):
        t = cut[0] if cut else 0.5 * (closed or 0 < i < len(keys) - 1)
        (ax, ay), (bx, by) = keys[i - 1][:2], keys[(i + 1) % len(keys)][:2]
        for k in range(steps if t else 1):
            a, b = t * (1.0 - k / steps) ** 2, t * (k / steps) ** 2
            path.append((x + (ax - x) * a + (bx - x) * b, y + (ay - y) * a + (by - y) * b))
    return path

def circle(radius, count):
    return [(radius * math.cos(math.tau * i / count), radius * math.sin(math.tau * i / count)) for i in range(count)]

def lathe(profile, count=256, flute=0.0):
    loops = []
    for r, z in profile:
        depth = flute * math.sin(math.pi * min(max((z - 0.95) / 0.55, 0.0), 1.0))
        sizes = [r + depth * abs(math.sin(math.pi * 24.0 * i / count)) for i in range(count)]
        loops.append([(q * c, q * s, z) for q, (c, s) in zip(sizes, circle(1.0, count))])
    return loops

def ball(center, radius):
    x, y, z = center
    arc = [(radius * math.sin(math.pi * i / 10), radius * math.cos(math.pi * i / 10)) for i in range(11)]
    return [[(x + r * c, y + r * s, z + h) for c, s in circle(1.0, 20)] for r, h in arc]

def sweep(path):
    loops = []
    for i, (x, z) in enumerate(path):
        (ax, az), (bx, bz) = path[max(i - 1, 0)], path[min(i + 1, len(path) - 1)]
        width = 0.075 + 0.035 * math.sin(math.pi * i / (len(path) - 1))
        nx, nz = (az - bz) / math.hypot(bx - ax, bz - az), (bx - ax) / math.hypot(bx - ax, bz - az)
        loops.append([(x + nx * width * c, 1.15 * width * s, z + nz * width * c) for c, s in circle(1.0, 32)])
    return loops

def badge(u, v, h):
    return u, -(1.17 + h - 0.25 * (u * u + v * v) + 0.06 * v), BADGE_Z + v

def ear(u, v, h):
    angle, radius = math.radians(40.0) + u / RIM_R, RIM_R + h + 0.05 * v
    return radius * math.sin(angle), -radius * math.cos(angle), RIM_Z + v

def plate(outline, profile, place, cx=0.0, cy=0.0):
    return [[place(cx + (x - cx) * s, cy + (y - cy) * s, h) for x, y in outline] for s, h in profile]

def dome(scale, base, height):
    return [(scale, base - 0.03)] + [(scale * c ** 0.55, base + height * s) for c, s in HALF[:17]]

def bezel(outline, width, height):
    normals = []
    for (ax, ay), (bx, by) in zip(outline[-1:] + outline[:-1], outline[1:] + outline[:1]):
        size = math.hypot(bx - ax, by - ay)
        normals.append(((by - ay) / size * width, (ax - bx) / size * width))
    return [[badge(x + nx * c, y + ny * c, height * s - 0.004) for (x, y), (nx, ny) in zip(outline, normals)] for c, s in HALF]

def add(name, parts, mat, mirror=False):
    if mirror:
        parts = parts + [[[(-x, y, z) for x, y, z in loop] for loop in loops] for loops in parts]
    verts, faces = [], []
    for loops in parts:
        size, base = len(loops[0]), len(verts)
        verts.extend(point for loop in loops for point in loop)
        for a in range(base, len(verts) - size, size):
            faces.extend((a + j, a + (j + 1) % size, a + size + (j + 1) % size, a + size + j) for j in range(size))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    cage = bmesh.new()
    cage.from_mesh(mesh)
    bmesh.ops.remove_doubles(cage, verts=cage.verts, dist=1.0e-5)
    cage.to_mesh(mesh)
    cage.free()
    mesh.polygons.foreach_set('use_smooth', [True] * len(mesh.polygons))
    mesh.set_sharp_from_angle(angle=math.radians(38.0))
    mesh.materials.append(mat)
    scene.collection.objects.link(bpy.data.objects.new(name, mesh))
    points.extend(verts)

def node(tree, kind, inputs=None, **props):
    item = tree.nodes.new(kind)
    for key, value in props.items():
        setattr(item, key, value)
    for key, value in (inputs or {}).items():
        if isinstance(value, bpy.types.NodeSocket):
            tree.links.new(value, item.inputs[key])
        else:
            item.inputs[key].default_value = value
    return item

def material(name, color, roughness, metal=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    tree = mat.node_tree
    tree.nodes.clear()
    look = {'Base Color': (*color, 1.0), 'Roughness': roughness, 'Coat Weight': 1.0, 'Coat Roughness': 0.04}
    if metal:
        spot = node(tree, 'ShaderNodeTexCoord').outputs['Object']
        wear = node(tree, 'ShaderNodeTexNoise', {'Vector': spot, 'Scale': 9.0, 'Detail': 8.0}).outputs[0]
        polish = node(tree, 'ShaderNodeMath', {0: wear, 1: 0.3, 2: roughness - 0.15}, operation='MULTIPLY_ADD')
        crease = node(tree, 'ShaderNodeAmbientOcclusion', {'Color': (*color, 1.0), 'Distance': 0.1}, samples=8)
        bump = node(tree, 'ShaderNodeBump', {'Strength': 0.12, 'Distance': 0.01, 'Height': wear})
        look = {'Base Color': crease.outputs['Color'], 'Metallic': 1.0, 'Roughness': polish.outputs[0],
                'Normal': bump.outputs[0]}
    shader = node(tree, 'ShaderNodeBsdfPrincipled', look)
    node(tree, 'ShaderNodeOutputMaterial', {'Surface': shader.outputs[0]})
    return mat

def build_trophy():
    gold = material('Gold', (0.98, 0.61, 0.18), 0.16, True)
    satin = material('SatinGold', (0.96, 0.66, 0.25), 0.33, True)
    navy = material('NavyEnamel', (0.005, 0.017, 0.075), 0.26)
    teal = material('TealEnamel', (0.002, 0.115, 0.12), 0.24)
    cup = [lathe(smooth(BOWL), 480, 0.03)] + [lathe(smooth(keys)) for keys in (INSIDE, STEM, PLINTH)]
    for r, z, tube in RINGS:
        cup.append(lathe([(r + tube * c, z + tube * s) for c, s in circle(1.0, 24) + [(1.0, 0.0)]]))
    cup += [ball((x, y, 0.205), 0.036) for x, y in circle(0.80, 28)]
    add('Cup', cup, gold)
    grips = [sweep(smooth(HANDLE)), ball((1.09, 0.0, 2.43), 0.125), ball((0.95, 0.0, 1.385), 0.115)]
    add('Handles', grips, gold, True)
    add('Foot', [lathe(smooth(FOOT))], navy)
    outline = smooth(EAR, True)
    edge = [(0.0, -0.05)] + [(0.8 + 0.2 * s, -0.05 * c) for c, s in HALF]
    edge += [(0.72, 0.05), (0.69, 0.035), (0.67, 0.005), (0.0, 0.005)]
    add('Ears', [plate(outline, edge, ear, 0.033, 0.216)], gold, True)
    add('EarEnamel', [plate(outline, dome(0.68, 0.01, 0.03), ear, 0.033, 0.216)], teal, True)
    disc = circle(1.0, 192)
    edge = [(0.70, -0.32), (0.70, -0.06)] + [(0.655 + 0.045 * c, 0.045 * s) for c, s in HALF] + [(0.61, -0.03)]
    rim = [plate(disc, edge, badge), bezel(circle(0.535, 192), 0.016, 0.03)]
    rim += [ball(badge(x, y, 0.018), 0.022) for x, y in circle(0.573, 28)]
    paw = [(smooth(PAD + tuple((-x, y) for x, y in PAD[-2:0:-1]), True), 0.0, -0.18, 0.10)]
    for x, y, wide, tall, tilt in TOES + tuple((-x, y, w, t, -a) for x, y, w, t, a in TOES):
        c, s = math.cos(tilt), math.sin(tilt)
        oval = [(wide * p * (1.0 - 0.12 * q), tall * q) for p, q in circle(1.0, 72)]
        paw.append(([(x + p * c + q * s, y - p * s + q * c) for p, q in oval], x, y, 0.08))
    add('Badge', rim + [bezel(shape[0], 0.02, 0.045) for shape in paw], gold)
    add('BadgeField', [plate(disc, [(0.0225 * k, 0.0) for k in range(25)], badge)], satin)
    band = ((0.62, -0.01), (0.605, 0.006), (0.573, 0.014), (0.541, 0.006), (0.53, -0.01))
    add('BadgeBand', [plate(disc, band, badge)], navy)
    add('Paw', [plate(shape, dome(1.0, 0.0, high), badge, x, y) for shape, x, y, high in paw], teal)

def build_studio():
    for location, width, height, power, color in LIGHTS:
        light = bpy.data.lights.new('Softbox', 'AREA')
        light.shape, light.size, light.size_y = 'RECTANGLE', width, height
        light.energy, light.color = power, color
        obj = bpy.data.objects.new('Softbox', light)
        scene.collection.objects.link(obj)
        obj.matrix_world, obj.visible_camera = aim(location), False
    scene.world = bpy.data.worlds.new('TrophyStudio')
    scene.world.use_nodes = True
    tree = scene.world.node_tree
    tree.nodes.clear()
    axis = node(tree, 'ShaderNodeSeparateXYZ', {0: node(tree, 'ShaderNodeTexCoord').outputs['Generated']})
    level = node(tree, 'ShaderNodeMath', {0: axis.outputs['Z'], 1: 0.5, 2: 0.5}, operation='MULTIPLY_ADD')
    shade = node(tree, 'ShaderNodeValToRGB', {0: level.outputs[0]})
    for position, color in ((0.02, (0.06, 0.035, 0.018)), (0.40, (0.16, 0.11, 0.07)),
                            (0.56, (0.46, 0.39, 0.30)), (0.80, (0.95, 0.90, 0.80))):
        shade.color_ramp.elements.new(position).color = (*color, 1.0)
    sky = node(tree, 'ShaderNodeBackground', {'Color': shade.outputs[0]})
    node(tree, 'ShaderNodeOutputWorld', {'Surface': sky.outputs[0]})

def build_camera():
    matrix = aim(TARGET + Vector((0.15, -1.0, 0.17)).normalized() * 11.0)
    view = matrix.inverted()
    spots = [view @ Vector(point) for point in points]
    us, vs = [p.x / -p.z for p in spots], [p.y / -p.z for p in spots]
    left, right, low, high = min(us), max(us), min(vs), max(vs)
    half = max(right - left, high - low) * 0.5 / 0.86
    data = bpy.data.cameras.new('TrophyCamera')
    data.sensor_width, data.lens = 36.0, 18.0 / half
    data.shift_x, data.shift_y = (left + right) * 0.25 / half, (low + high) * 0.25 / half
    obj = bpy.data.objects.new('TrophyCamera', data)
    scene.collection.objects.link(obj)
    obj.matrix_world = matrix
    scene.camera = obj

def configure():
    for owner, values in (
        (scene.render, dict(engine='CYCLES', resolution_x=512, resolution_y=512, resolution_percentage=100, film_transparent=True)),
        (scene.render.image_settings, dict(file_format='PNG', color_mode='RGBA', color_depth='8')),
        (scene.cycles, dict(samples=384, use_adaptive_sampling=False, sample_clamp_indirect=6.0, use_denoising=True)),
        (scene.view_settings, dict(view_transform='Khronos PBR Neutral', exposure=0.0, gamma=1.0)),
    ):
        for key, value in values.items():
            setattr(owner, key, value)
    try:
        bpy.context.preferences.use_preferences_save = False
        prefs = bpy.context.preferences.addons['cycles'].preferences
        prefs.compute_device_type = 'OPTIX'
        prefs.refresh_devices()
        for device in prefs.devices:
            device.use = device.type == 'OPTIX'
        return any(device.use for device in prefs.devices)
    except (AttributeError, KeyError, RuntimeError, TypeError):
        return False

def main():
    target = scene.render.filepath
    if not target or target.endswith(('/', '\\')):
        raise RuntimeError('Trophy: output file missing, pass -o before -P')
    for obj in list(scene.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    build_trophy()
    build_studio()
    build_camera()
    accelerated = configure()
    scene.cycles.device = 'GPU' if accelerated else 'CPU'
    try:
        bpy.ops.render.render(write_still=True)
    except RuntimeError:
        if not accelerated:
            raise
        scene.cycles.device = 'CPU'
        bpy.ops.render.render(write_still=True)

main()
