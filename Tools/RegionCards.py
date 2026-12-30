"""blender -b --factory-startup -P Tools/RegionCards.py -- <mesh directory> <Showcase directory> [venue ...]"""
import bpy
import sys
import json
import numpy as np
from pathlib import Path
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
src, dst = map(Path, args[:2])
# Width, focal height, slant, horizon colour and key.
cards = {
    'casa': (20.0, 3.28, .14, (.32, .64, 1.), (1., .86, .65)),
    'hdorf': (20.6, 3.29, -.04, (.46, .74, 1.), (1., .87, .70)),
    'hirnsdorf': (19.9, 3.08, .075, (.48, .73, 1.0), (1., .79, .53)),
    'graz': (22.1, 5.49, .10, (.78, .43, .32), (1., .68, .47)),
    'schloss': (21.2, 4.12, -.055, (.52, .31, .62), (1., .63, .37)),
    'weedshop': (17.9, 3.09, .03, (.15, .12, .29), (.51, .92, .86))
}
prefs = bpy.context.preferences.addons['cycles'].preferences
try:
    prefs.compute_device_type = 'OPTIX'
    prefs.get_devices()
except TypeError:
    pass
for device in prefs.devices:
    device.use = device.type == 'OPTIX'
use_gpu = any(d.use for d in prefs.devices)
print('Cycles devices:', [d.name for d in prefs.devices if d.use] or ['CPU'], flush=True)


def surface(part):
    a = np.fromfile(src / part['file'], dtype='<f4').reshape(-1, 9)
    # Core y is up. Rotate the scene by 90 degrees about x.
    verts = ((a[:, :3] + part['pos'])[:, [0, 2, 1]] * [.01, -.01, .01]).astype('f')
    mesh = bpy.data.meshes.new(part['name'])
    n = len(verts)
    mesh.vertices.add(n)
    mesh.vertices.foreach_set('co', verts.ravel())
    mesh.loops.add(n)
    mesh.loops.foreach_set('vertex_index', np.arange(n, dtype='i'))
    mesh.polygons.add(n // 3)
    mesh.polygons.foreach_set('loop_start', np.arange(0, n, 3, dtype='i'))
    mesh.update()
    # Facades.cjs encodes material and UVs in even multiples of two.
    col = np.ones((n, 4), dtype='f')
    col[:, :3] = np.clip(np.remainder(a[:, 6:] + .001, 2.), 0, 1) ** 2.18
    colors = mesh.color_attributes.new(name='Cd', type='FLOAT_COLOR', domain='POINT')
    colors.data.foreach_set('color', col.ravel())
    obj = bpy.data.objects.new(part['name'], mesh)
    bpy.context.collection.objects.link(obj)
    mat = bpy.data.materials.new(part['name'])
    mat.use_nodes = True
    tree = mat.node_tree
    shader = tree.nodes['Principled BSDF']
    vc = tree.nodes.new('ShaderNodeVertexColor')
    vc.layer_name = 'Cd'
    tree.links.new(vc.outputs['Color'], shader.inputs['Base Color'])
    shader.inputs['Roughness'].default_value = .58
    if part['emissive'] > .1:
        tree.links.new(vc.outputs['Color'], shader.inputs['Emission Color'])
        shader.inputs['Emission Strength'].default_value = 2.4
    obj.data.materials.append(mat)


def light(pos, target, kind, energy, color):
    bpy.ops.object.light_add(type=kind, location=pos)
    lamp = bpy.context.object
    lamp.rotation_euler = (Vector(target) - lamp.location).to_track_quat('-Z', 'Y').to_euler()
    lamp.data.energy = energy
    lamp.data.color = color
    if kind == 'SUN':
        lamp.data.angle = .12
    else:
        lamp.data.shape = 'DISK'
        lamp.data.size = 5


def render(name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'GPU' if use_gpu else 'CPU'
    scene.cycles.samples = 24
    scene.cycles.max_bounces = 4
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 1024, 256
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    width, height, slant, sky, tint = cards[name]
    world = scene.world = bpy.data.worlds.new('Dusk')
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (*sky, 1.)
    bg.inputs['Strength'].default_value = .89
    for part in json.loads((src / (name + '.json')).read_text(encoding='utf-8')):
        surface(part)
    light((-7, -5, 11), (0, 3, 1), 'SUN', 3.45, tint)
    light((5, 7, 9), (0, 2, 1), 'AREA', 1650, (1., .58, .34))
    light((5, -2, 6), (0, 3, 2), 'AREA', 800, (.45, .68, 1.))
    if name == 'weedshop':
        light((-6, -.4, 4), (-4, 3, 2), 'AREA', 650, (1., .08, .31))
        light((5, -.8, 3), (4, 3, 2), 'AREA', 570, (.17, 1., .49))
    # The HUD crops from the left, then overlays a dark title panel.
    # Place the landmark in the exposed part of the banner, clear of the arrows.
    landmark = {'hirnsdorf': 1.50, 'graz': -.97, 'schloss': 0., 'weedshop': -1.26, 'casa': .95, 'hdorf': .33}[name]
    depth = {'casa': -8.6, 'hdorf': -12.8}.get(name, 3.)
    target = Vector((landmark - width * .268, depth, height))
    bpy.ops.object.camera_add(location=target + Vector((slant * 20, -20, 3.55)))
    camera = scene.camera = bpy.context.object
    camera.rotation_euler = (target - camera.location).to_track_quat('-Z', 'Y').to_euler()
    camera.data.type = 'ORTHO'
    camera.data.ortho_scale = width
    scene.render.filepath = str(src / (name + '.png'))
    bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(scene.render.filepath, check_existing=False)
    image.colorspace_settings.name = 'Non-Color'
    data = np.empty(1024 * 256 * 4, dtype='f')
    image.pixels.foreach_get(data)
    rgba = np.rint(data.reshape(256, 1024, 4) * 255).astype('uint8')
    assert np.all(rgba[:, :, 3] == 255) and np.std(rgba[:, :, 1]) > 8
    np.flipud(rgba)[:, :, [2, 1, 0, 3]].tofile(dst / (name + '.bgra'))


for venue in args[2:] or cards:
    render(venue)
