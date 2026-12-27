import math

import bpy
from mathutils import Matrix, Vector

TAU = math.tau
FIELD_R = 0.93
FIELD_H = 0.05
TARGET = (0.0, 0.2, 0.0)
EAR = ((0.10, 0.74), (0.95, 0.33), (0.82, 1.60))
FLUKE = ((0.535, 0.0), (0.275, -0.20), (0.61, -0.315))
CROWN = ((-0.13, -0.60), (0.0, -0.72), (0.13, -0.60))
STAR = (0.52, 0.29)
WHISKERS = (
    ((0.785, 0.10), (1.08, 0.145), (1.36, 0.285)),
    ((0.78, -0.075), (1.10, -0.055), (1.42, -0.095)),
    ((0.765, -0.245), (1.07, -0.29), (1.36, -0.46)),
)
LIGHTS = (
    ('Key', (-4.2, 5.2, 5.5), 4.6, 4.6, 700.0, (1.0, 0.97, 0.92)),
    ('Fill', (5.6, 1.2, 4.6), 3.0, 5.0, 240.0, (0.88, 0.95, 1.0)),
    ('Strip', (0.6, 6.4, 1.6), 6.5, 1.1, 360.0, (1.0, 1.0, 1.0)),
    ('Low', (1.8, -5.6, 2.4), 6.0, 1.4, 200.0, (1.0, 0.93, 0.82)),
    ('Sheen', (-3.9, 4.3, 9.0), 3.4, 3.4, 60.0, (0.92, 0.97, 1.0)),
    ('Back', (0.0, -0.6, -6.0), 5.0, 5.0, 110.0, (1.0, 0.88, 0.68)),
)

scene = bpy.context.scene
points = []


def clamp(value, low=0.0, high=1.0):
    return max(low, min(high, value))


def field_z(x, y):
    return FIELD_H * (1.0 - (x * x + y * y) / (FIELD_R * FIELD_R))


def aim(location, target):
    origin = Vector(location)
    forward = (Vector(target) - origin).normalized()
    right = forward.cross(Vector((0.0, 1.0, 0.0))).normalized()
    up = right.cross(forward)
    basis = Matrix((right, up, -forward)).transposed().to_4x4()
    return Matrix.Translation(origin) @ basis, right, up, forward


def add(name, verts, faces, mat, smooth=True):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.polygons.foreach_set('use_smooth', [smooth] * len(mesh.polygons))
    mesh.materials.append(mat)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    points.extend(verts)
    return obj


def add_pair(name, verts, faces, mat, smooth=True):
    add(name + '_R', verts, faces, mat, smooth)
    mirrored = [(-x, y, z) for x, y, z in verts]
    flipped = [tuple(reversed(face)) for face in faces]
    add(name + '_L', mirrored, flipped, mat, smooth)


def skin(loops, first_cap=True, last_cap=True):
    count = len(loops[0])
    verts = [point for loop in loops for point in loop]
    faces = []
    for i in range(len(loops) - 1):
        a = i * count
        b = a + count
        for j in range(count):
            k = (j + 1) % count
            faces.append((a + j, a + k, b + k, b + j))
    if first_cap:
        faces.append(tuple(range(count - 1, -1, -1)))
    if last_cap:
        start = (len(loops) - 1) * count
        faces.append(tuple(range(start, start + count)))
    return verts, faces


def lathe(profile, segments=256):
    ring = [(math.cos(TAU * i / segments), math.sin(TAU * i / segments)) for i in range(segments)]
    return [[(r * c, r * s, z) for c, s in ring] for r, z in profile]


def segment(px, py, ax, ay, bx, by):
    ex, ey = bx - ax, by - ay
    wx, wy = px - ax, py - ay
    t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey))
    return math.hypot(wx - ex * t, wy - ey * t)


def polygon(px, py, outline):
    best = 1.0e9
    sign = 1.0
    bx, by = outline[-1]
    for ax, ay in outline:
        ex, ey = bx - ax, by - ay
        wx, wy = px - ax, py - ay
        t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey))
        qx, qy = wx - ex * t, wy - ey * t
        best = min(best, qx * qx + qy * qy)
        above = py >= ay
        below = py < by
        side = ex * wy > ey * wx
        if (above and below and side) or not (above or below or side):
            sign = -sign
        bx, by = ax, ay
    return sign * math.sqrt(best)


def blend(a, b, k=0.035):
    h = max(k - abs(a - b), 0.0) / k
    return min(a, b) - h * h * k * 0.25


def anchor_shape(x, y):
    x = abs(x)
    ring = abs(math.hypot(x, y - 0.555) - 0.135) - 0.073
    shank = segment(x, y, 0.0, 0.34, 0.0, -0.57) - 0.105
    stock = segment(x, y, 0.0, 0.22, 0.22, 0.22) - 0.088
    radius = 0.47
    limit = math.radians(-20.0)
    qy = y + 0.10
    if math.atan2(qy, x) <= limit:
        arc = abs(math.hypot(x, qy) - radius)
    else:
        arc = math.hypot(x - radius * math.cos(limit), qy - radius * math.sin(limit))
    arms = arc - 0.10
    fluke = polygon(x, y, FLUKE) - 0.03
    crown = polygon(x, y, CROWN) - 0.02
    result = blend(ring, shank)
    result = blend(result, stock)
    result = blend(result, arms)
    result = blend(result, fluke)
    return blend(result, crown)


def star_outline(radius):
    outline = []
    for i in range(10):
        angle = math.pi * 0.5 + math.pi * i / 5.0
        r = radius if i % 2 == 0 else radius * 0.5
        outline.append((STAR[0] + r * math.cos(angle), STAR[1] + r * math.sin(angle)))
    return outline


def sample(x0, x1, y0, y1, step, shape):
    xs = [x0 + step * i for i in range(int(round((x1 - x0) / step)) + 1)]
    ys = [y0 + step * i for i in range(int(round((y1 - y0) / step)) + 1)]
    depth = [-shape(x, y) for y in ys for x in xs]
    return xs, ys, depth


def relief(grid, height, low):
    xs, ys, depth = grid
    nx = len(xs)
    index = {}
    verts = []
    faces = []

    def vertex(i, j):
        key = j * nx + i
        if key not in index:
            index[key] = len(verts)
            x, y = xs[i], ys[j]
            verts.append((x, y, field_z(x, y) + height(depth[key])))
        return index[key]

    for j in range(len(ys) - 1):
        for i in range(nx - 1):
            k = j * nx + i
            if max(depth[k], depth[k + 1], depth[k + nx], depth[k + nx + 1]) <= low:
                continue
            faces.append((vertex(i, j), vertex(i + 1, j), vertex(i + 1, j + 1), vertex(i, j + 1)))
    return verts, faces


def lip(peak, top):
    def height(depth):
        t = (depth - peak) / peak
        value = top * (1.0 - t * t)
        return max(value, 0.02) if depth > peak else value
    return height


def pillow(depth):
    t = (depth - 0.036) / 0.036
    if t < 0.0:
        return 0.075 + 0.10 * t
    rest = 1.0 - min(t, 1.0)
    return 0.075 + 0.05 * (1.0 - rest * rest)


def ear_loop(inset, z, arc_steps=12, edge_steps=28):
    radius = max(0.02, 0.07 - 0.45 * inset)
    count = len(EAR)
    dirs = []
    for i in range(count):
        ax, ay = EAR[i]
        bx, by = EAR[(i + 1) % count]
        length = math.hypot(bx - ax, by - ay)
        dirs.append(((bx - ax) / length, (by - ay) / length))
    cores = []
    for i in range(count):
        d0, d1 = dirs[i - 1], dirs[i]
        n0, n1 = (-d0[1], d0[0]), (-d1[1], d1[0])
        k = (inset + radius) / (1.0 + n0[0] * n1[0] + n0[1] * n1[1])
        cores.append((EAR[i][0] + (n0[0] + n1[0]) * k, EAR[i][1] + (n0[1] + n1[1]) * k))
    loop = []
    for i in range(count):
        d0, d1 = dirs[i - 1], dirs[i]
        cx, cy = cores[i]
        a0 = math.atan2(-d0[0], d0[1])
        a1 = math.atan2(-d1[0], d1[1])
        if a1 < a0:
            a1 += TAU
        for k in range(arc_steps + 1):
            angle = a0 + (a1 - a0) * k / arc_steps
            loop.append((cx + radius * math.cos(angle), cy + radius * math.sin(angle), z))
        ox, oy = d1[1], -d1[0]
        px, py = cx + radius * ox, cy + radius * oy
        nx, ny = cores[(i + 1) % count]
        qx, qy = nx + radius * ox, ny + radius * oy
        for k in range(1, edge_steps):
            t = k / edge_steps
            bulge = 0.035 * 16.0 * t * t * (1.0 - t) * (1.0 - t)
            loop.append((px + (qx - px) * t + ox * bulge, py + (qy - py) * t + oy * bulge, z))
    return loop


def whisker_loops(path, extra, lift, flat, steps=72, sides=28):
    (ax, ay), (cx, cy), (bx, by) = path
    length = math.hypot(bx - ax, by - ay)
    extend = extra / length
    centers = []
    sizes = []
    for i in range(steps + 1):
        u = 0.5 - 0.5 * math.cos(math.pi * i / steps)
        s = -extend + u * (1.0 + 2.0 * extend)
        m = 1.0 - s
        x = m * m * ax + 2.0 * s * m * cx + s * s * bx
        y = m * m * ay + 2.0 * s * m * cy + s * s * by
        r = math.hypot(x, y)
        rise = clamp((r - 0.76) / 0.22)
        rise = rise * rise * (3.0 - 2.0 * rise)
        fall = clamp((r - 1.06) / 0.36)
        centers.append(Vector((x, y, 0.055 + 0.09 * rise - 0.03 * fall * fall + lift)))
        width = 0.058 - 0.024 * clamp(s) ** 1.5 + extra
        distance = min(u, 1.0 - u) * (1.0 + 2.0 * extend) * length
        cap = 1.0
        if distance < width:
            rest = 1.0 - distance / width
            cap = max(0.03, math.sqrt(max(0.0, 1.0 - rest * rest)))
        sizes.append((width * cap, (flat if flat > 0.0 else width) * cap))
    loops = []
    for i, center in enumerate(centers):
        tangent = (centers[min(i + 1, steps)] - centers[max(i - 1, 0)]).normalized()
        side = Vector((0.0, 0.0, 1.0)).cross(tangent).normalized()
        up = tangent.cross(side)
        wide, tall = sizes[i]
        loop = []
        for j in range(sides):
            angle = TAU * j / sides
            p = center + side * (wide * math.cos(angle)) + up * (tall * math.sin(angle))
            loop.append((p.x, p.y, p.z))
        loops.append(loop)
    return loops


def put(node, name, value):
    socket = node.inputs.get(name)
    if socket is not None:
        socket.default_value = value


def material(name, color, metallic, roughness, coat=0.0, glow=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = next(node for node in mat.node_tree.nodes if node.type == 'BSDF_PRINCIPLED')
    rgba = (color[0], color[1], color[2], 1.0)
    put(shader, 'Base Color', rgba)
    put(shader, 'Metallic', metallic)
    put(shader, 'Roughness', roughness)
    put(shader, 'Coat Weight', coat)
    put(shader, 'Coat Roughness', 0.04)
    put(shader, 'Emission Color', rgba)
    put(shader, 'Emission Strength', glow)
    return mat, shader


def navy_field():
    mat, shader = material('NavyField', (0.006, 0.026, 0.12), 0.0, 0.32, 1.0)
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    coord = nodes.new('ShaderNodeTexCoord')
    length = nodes.new('ShaderNodeVectorMath')
    length.operation = 'LENGTH'
    ramp = nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position = 0.10
    ramp.color_ramp.elements[0].color = (0.010, 0.045, 0.19, 1.0)
    ramp.color_ramp.elements[1].position = 0.92
    ramp.color_ramp.elements[1].color = (0.003, 0.012, 0.06, 1.0)
    links.new(coord.outputs['Object'], length.inputs[0])
    links.new(length.outputs['Value'], ramp.inputs[0])
    links.new(ramp.outputs[0], shader.inputs['Base Color'])
    return mat


def build_medallion(gold, navy, teal):
    profile = []
    for i in range(7):
        angle = math.pi * 0.5 * i / 6
        profile.append((1.01 + 0.05 * math.sin(angle), -0.21 - 0.05 * math.cos(angle)))
    for i in range(25):
        angle = math.pi * i / 24
        profile.append((0.985 + 0.075 * math.cos(angle), 0.04 + 0.075 * math.sin(angle)))
    profile.append((0.908, -0.03))
    verts, faces = skin(lathe(profile), True, False)
    add('Rim', verts, faces, gold)

    radii = [FIELD_R + (0.01 - FIELD_R) * i / 40 for i in range(41)]
    verts, faces = skin(lathe([(r, field_z(r, 0.0)) for r in radii]), False, True)
    add('Enamel', verts, faces, navy)

    band = []
    for i in range(17):
        angle = math.radians(-30.0 + 240.0 * i / 16)
        band.append((0.852 + 0.026 * math.cos(angle), 0.010 + 0.026 * math.sin(angle)))
    verts, faces = skin(lathe(band), False, False)
    add('Band', verts, faces, teal)


def build_ears(gold, teal):
    profile = []
    for i in range(6):
        angle = math.pi * 0.5 * i / 5
        profile.append((0.04 - 0.04 * math.sin(angle), -0.21 - 0.04 * math.cos(angle)))
    for i in range(21):
        angle = math.pi * i / 20
        profile.append((0.0575 - 0.0575 * math.cos(angle), -0.0675 + 0.0575 * math.sin(angle)))
    profile.append((0.118, -0.12))
    verts, faces = skin([ear_loop(inset, z) for inset, z in profile], True, False)
    add_pair('Ear', verts, faces, gold)

    base = ear_loop(0.11, 0.0)
    mx = sum(p[0] for p in base) / len(base)
    my = sum(p[1] for p in base) / len(base)
    loops = []
    for i in range(16):
        t = i / 16
        z = -0.092 + 0.062 * (1.0 - (1.0 - t) ** 3)
        loops.append([(x + (mx - x) * t, y + (my - y) * t, z) for x, y, _ in base])
    verts, faces = skin(loops, False, True)
    add_pair('EarEnamel', verts, faces, teal)


def build_anchor(gold, white):
    grid = sample(-0.70, 0.70, -0.80, 0.80, 0.004, anchor_shape)
    verts, faces = relief(grid, lip(0.03, 0.11), -0.012)
    add('AnchorGold', verts, faces, gold)
    verts, faces = relief(grid, pillow, 0.024)
    add('AnchorEnamel', verts, faces, white)


def build_stars(gold, gem):
    outline = star_outline(0.178)
    grid = sample(STAR[0] - 0.24, STAR[0] + 0.24, STAR[1] - 0.24, STAR[1] + 0.24, 0.004,
                  lambda x, y: polygon(x, y, outline) - 0.04)
    verts, faces = relief(grid, lip(0.021, 0.07), -0.010)
    add_pair('StarBezel', verts, faces, gold)

    base = field_z(*STAR)
    facets = star_outline(0.184)
    verts = [(x, y, base - 0.03) for x, y in facets]
    verts += [(x, y, base + 0.05) for x, y in facets]
    verts.append((STAR[0], STAR[1], base + 0.165))
    faces = []
    for j in range(10):
        k = (j + 1) % 10
        faces.append((j, k, 10 + k, 10 + j))
        faces.append((10 + j, 10 + k, 20))
    add_pair('StarGem', verts, faces, gem, False)


def build_whiskers(gold, navy):
    for number, path in enumerate(WHISKERS):
        verts, faces = skin(whisker_loops(path, 0.026, -0.018, 0.04))
        add_pair('WhiskerKey%d' % number, verts, faces, navy)
        verts, faces = skin(whisker_loops(path, 0.0, 0.0, 0.0))
        add_pair('Whisker%d' % number, verts, faces, gold)


def build_studio():
    for name, location, width, height, power, color in LIGHTS:
        light = bpy.data.lights.new(name, 'AREA')
        light.shape = 'RECTANGLE'
        light.size = width
        light.size_y = height
        light.energy = power
        light.color = color
        obj = bpy.data.objects.new(name, light)
        scene.collection.objects.link(obj)
        obj.matrix_world = aim(location, TARGET)[0]
        obj.visible_camera = False

    world = bpy.data.worlds.new('CrestStudio')
    scene.world = world
    world.use_nodes = True
    nodes, links = world.node_tree.nodes, world.node_tree.links
    nodes.clear()
    coord = nodes.new('ShaderNodeTexCoord')
    split = nodes.new('ShaderNodeSeparateXYZ')
    remap = nodes.new('ShaderNodeMath')
    remap.operation = 'MULTIPLY_ADD'
    remap.inputs[1].default_value = 0.5
    remap.inputs[2].default_value = 0.5
    ramp = nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].color = (0.02, 0.03, 0.05, 1.0)
    ramp.color_ramp.elements[1].color = (0.95, 0.97, 1.0, 1.0)
    ramp.color_ramp.elements.new(0.45).color = (0.10, 0.12, 0.16, 1.0)
    ramp.color_ramp.elements.new(0.72).color = (0.42, 0.46, 0.52, 1.0)
    background = nodes.new('ShaderNodeBackground')
    output = nodes.new('ShaderNodeOutputWorld')
    links.new(coord.outputs['Generated'], split.inputs[0])
    links.new(split.outputs['Y'], remap.inputs[0])
    links.new(remap.outputs[0], ramp.inputs[0])
    links.new(ramp.outputs[0], background.inputs['Color'])
    links.new(background.outputs[0], output.inputs['Surface'])


def build_camera():
    direction = Vector((0.20, -0.24, 1.0)).normalized()
    location = Vector(TARGET) + direction * 8.5
    matrix, right, up, forward = aim(location, TARGET)
    us = []
    vs = []
    for point in points:
        offset = Vector(point) - location
        depth = offset.dot(forward)
        us.append(offset.dot(right) / depth)
        vs.append(offset.dot(up) / depth)
    left, high_u, bottom, high_v = min(us), max(us), min(vs), max(vs)
    half = max(high_u - left, high_v - bottom) * 0.5 / 0.93
    data = bpy.data.cameras.new('CrestCamera')
    data.sensor_fit = 'HORIZONTAL'
    data.sensor_width = 36.0
    data.lens = 18.0 / half
    data.shift_x = (left + high_u) * 0.5 / (2.0 * half)
    data.shift_y = (bottom + high_v) * 0.5 / (2.0 * half)
    obj = bpy.data.objects.new('CrestCamera', data)
    scene.collection.objects.link(obj)
    obj.matrix_world = matrix
    scene.camera = obj


def configure():
    render = scene.render
    render.engine = 'CYCLES'
    render.resolution_x = 1024
    render.resolution_y = 1024
    render.resolution_percentage = 100
    render.film_transparent = True
    render.use_compositing = False
    render.use_sequencer = False
    render.image_settings.file_format = 'PNG'
    render.image_settings.color_mode = 'RGBA'
    render.image_settings.color_depth = '8'
    cycles = scene.cycles
    cycles.samples = 96
    cycles.use_adaptive_sampling = False
    cycles.sample_clamp_indirect = 6.0
    cycles.use_denoising = True
    try:
        cycles.denoiser = 'OPENIMAGEDENOISE'
        cycles.denoising_input_passes = 'RGB_ALBEDO_NORMAL'
    except TypeError:
        print('Crest: default denoiser')
    for transform in ('Khronos PBR Neutral', 'AgX'):
        try:
            scene.view_settings.view_transform = transform
            break
        except TypeError:
            continue
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0


def use_optix():
    found = False
    try:
        bpy.context.preferences.use_preferences_save = False
        prefs = bpy.context.preferences.addons['cycles'].preferences
        prefs.compute_device_type = 'OPTIX'
        prefs.refresh_devices()
        for device in prefs.devices:
            device.use = device.type == 'OPTIX'
            found = found or device.use
    except (AttributeError, KeyError, RuntimeError, TypeError):
        found = False
    scene.cycles.device = 'GPU' if found else 'CPU'
    print('Crest: ' + ('OPTIX' if found else 'CPU'))
    return found


def main():
    target = scene.render.filepath
    if not target or target.endswith(('/', '\\')):
        raise RuntimeError('Crest: output file missing, pass -o before -P')
    for obj in list(scene.objects):
        bpy.data.objects.remove(obj, do_unlink=True)

    gold = material('Gold', (0.96, 0.60, 0.17), 1.0, 0.19)[0]
    white = material('WhiteEnamel', (0.88, 0.87, 0.84), 0.0, 0.28, 1.0)[0]
    teal = material('TealEnamel', (0.004, 0.34, 0.33), 0.0, 0.25, 1.0)[0]
    gem = material('TealGem', (0.014, 0.745, 0.631), 0.0, 0.08, 1.0, 0.28)[0]
    key = material('NavyKey', (0.004, 0.015, 0.07), 0.0, 0.30, 1.0)[0]

    build_medallion(gold, navy_field(), teal)
    build_ears(gold, teal)
    build_anchor(gold, white)
    build_stars(gold, gem)
    build_whiskers(gold, key)
    build_studio()
    build_camera()
    configure()

    accelerated = use_optix()
    try:
        bpy.ops.render.render(write_still=True)
    except RuntimeError:
        if not accelerated:
            raise
        print('Crest: OPTIX failed, retry on CPU')
        scene.cycles.device = 'CPU'
        bpy.ops.render.render(write_still=True)


main()
