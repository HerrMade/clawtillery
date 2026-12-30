"""Blender 4.5 Cycles. Run with -- /path/to/ExportGear-output size samples name."""
from pathlib import Path
import math,sys,json,bpy,numpy as np
from mathutils import Vector, Matrix
folder,pixels,samples,tag=sys.argv[sys.argv.index('--')+1:]
root=Path(folder)
order=json.loads((root/'order.json').read_text())
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene
sc.render.engine='CYCLES'
sc.cycles.samples=int(samples)
sc.cycles.max_bounces=4
sc.cycles.use_denoising=True
sc.cycles.use_adaptive_sampling=True
sc.cycles.adaptive_threshold=.03
sc.cycles.seed=431
cp=bpy.context.preferences.addons['cycles'].preferences
for backend in ['OPTIX','CUDA']:
 try:
  cp.compute_device_type=backend
  cp.get_devices()
  for d in cp.devices:d.use=d.type==backend
  if any(d.use for d in cp.devices):
   sc.cycles.device='GPU'
   print('Rendering with',backend,[d.name for d in cp.devices if d.use])
   break
 except Exception as e: print(e)
sc.world=bpy.data.worlds.new('Studio')
sc.world.color=(.36,.40,.55)
sc.render.resolution_x=int(pixels)*8
sc.render.resolution_y=int(pixels)*8
sc.render.resolution_percentage=100
sc.render.film_transparent=True
sc.render.image_settings.file_format='PNG'
sc.render.image_settings.color_mode='RGBA'
sc.render.filepath=str(root/(tag+'.png'))
sc.view_settings.view_transform='AgX'
sc.view_settings.look='AgX - High Contrast'
sc.view_settings.exposure=-.64
bpy.ops.object.camera_add(location=(0,0,45))
sc.camera=bpy.context.object
sc.camera.data.type='ORTHO'
sc.camera.data.ortho_scale=32
def softbox(name,loc,light,energy,width,height):
 data=bpy.data.lights.new(name,'AREA')
 data.energy=energy;data.color=light;data.shape='RECTANGLE';data.size=width;data.size_y=height
 ob=bpy.data.objects.new(name,data);sc.collection.objects.link(ob)
 ob.location=loc
 ob.rotation_euler=Vector(loc).to_track_quat('Z','Y').to_euler()
softbox('Pearl',(-28,38,53),(1,.81,.65),62000,36,23)
softbox('Cool',(42,4,36),(.44,.69,1),28000,16,42)
softbox('Rim',(8,32,-27),(.62,.85,1),93000,58,14)
softbox('Amber',(-38,-24,-20),(1,.42,.18),37000,15,34)
def paint(name,metal,rough):
 m=bpy.data.materials.new(name);m.use_nodes=True
 p=m.node_tree.nodes.get('Principled BSDF')
 p.inputs['Metallic'].default_value=metal
 p.inputs['Roughness'].default_value=rough
 p.inputs['Coat Weight'].default_value=.36 if metal>.1 else .09
 c=m.node_tree.nodes.new('ShaderNodeVertexColor');c.layer_name='Pigment'
 m.node_tree.links.new(c.outputs['Color'],p.inputs['Base Color'])
 return m
materials=[paint('Enamel',.29,.29),paint('Thread',.06,.53),paint('Steel',.65,.235)]
def pose(id):
 custom={
  'yarnRocket':(12,-36,38),'clawShotgun':(23,-34,33),'alleySMG':(16,-12,12),'sniper':(13,-23,41),
  'laserMissile':(7,-14,44),'fishStrike':(10,-6,25),'fishbone':(13,-17,19),'kamikaze':(15,-13,34),
  'parachute':(0,-14,-13),'royalClaw':(36,18,-23),'tomcatAce':(39,-34,25),'scratchDig':(22,-23,40),
  'blowDryer':(11,-38,3),'dot':(15,-36,44),'hoover':(27,-7,31),'flamethrower':(24,-22,27),
  'hairball':(14,-36,-13),'pawSwipe':(14,-55,29),'chainTuna':(9,-12,-12),
  'tsunami':(5,-35,19),'saintBell':(8,-18,-12),'hound':(21,-31,10),'litter':(38,-33,-3),
  'yarnSwing':(12,-20,16),'life':(13,-22,8),'teleport':(5,-15,9),'sunbeam':(26,-15,-10),
  'thunder':(17,-24,-8),'roboVac':(18,-21,-17),'mouseTrap':(27,-36,12),'iceCannon':(14,-31,14),
  'wool':(18,-10,16),'magnet':(42,-7,37),'meteorStorm':(24,-25,-7),'tunaTnt':(30,-23,21),
 }
 if id in custom:return custom[id]
 if id in ['yarnRocket','clawShotgun','alleySMG','sniper','iceCannon','flamethrower','blowDryer','dot','laserMissile','hoover','slugger','scratchDig']:return (19,-29,26)
 if id in ['roboVac','mouseTrap','tunaTnt','litter','jetpack','plank','chainTuna','sardineSwarm','hideBox','tomcatAce']:return (34,-28,8)
 return (13,-15,6)
def transform(rx,ry,rz):
 return np.array(Matrix.Rotation(math.radians(rz),3,'Z')@Matrix.Rotation(math.radians(rx),3,'X')@Matrix.Rotation(math.radians(ry),3,'Y'))
def add(i,id):
 a=np.fromfile(root/(id+'.mesh'),dtype=np.float32).reshape(-1,9)
 tr=transform(*pose(id))
 p=a[:,:3]@tr.T;n=a[:,3:6]@tr.T
 n=n/np.maximum(np.linalg.norm(n,axis=1)[:,None],1e-8)
 c=np.clip(a[:,6:9],0,1)
 c=np.clip(c.mean(1)[:,None]+(c-c.mean(1)[:,None])*1.22,0,1)**2.1
 p-=.5*(p.max(0)+p.min(0));p*=3.53/max(np.ptp(p,axis=0)[:2])
 tri=np.arange(len(p)).reshape(-1,3)
 f=np.cross(p[1::3]-p[::3],p[2::3]-p[::3])
 flip=(f*n[::3]).sum(1)<0;tri[flip]=tri[flip,::-1]
 # Keep hard color boundaries and authored corner normals on welded geometry.
 points,idx=np.unique(p.round(5),axis=0,return_inverse=True)
 faces=idx.reshape(-1)[tri];keep=np.linalg.norm(f,axis=1)>1.e-8
 mesh=bpy.data.meshes.new(id)
 mesh.from_pydata(points.tolist(),[],faces[keep].tolist())
 mesh.update()
 corners=tri[keep].ravel()
 mesh.polygons.foreach_set('use_smooth',np.ones(len(mesh.polygons),dtype=bool))
 mesh.normals_split_custom_set(n[corners].tolist())
 tint=mesh.color_attributes.new(name='Pigment',type='FLOAT_COLOR',domain='CORNER')
 tint.data.foreach_set('color',np.c_[c[corners],np.ones(len(corners))].astype('f').ravel())
 ob=bpy.data.objects.new(id,mesh);sc.collection.objects.link(ob)
 for m in materials:mesh.materials.append(m)
 cloth=id in ['hairball','wool','life','tomcatAce','hound','pawSwipe','parachute','zoomies','yarnSwing','yarnRocket']
 ix=np.where(c[tri[keep,0]].mean(1)<.115,2,1 if cloth else 0)
 mesh.polygons.foreach_set('material_index',ix.astype('i'))
 ob.location=((i%8-3.5)*4,(3.5-i//8)*4,0)
 if id not in ['yarnRocket','hairball','wool','tsunami','life','royalClaw','nova']:
  mod=ob.modifiers.new('Edge light','BEVEL');mod.width=.027;mod.segments=3;mod.limit_method='ANGLE';mod.angle_limit=.78
  mod.harden_normals=True
def snooze(i):
 m=bpy.data.materials.new('Moon');m.diffuse_color=(1,.5,.04,1)
 s=bpy.data.curves.new('Nap','CURVE');s.dimensions='2D';s.fill_mode='BOTH';s.extrude=.18;s.bevel_depth=.06;s.bevel_resolution=4
 def poly(pts):
  b=s.splines.new('POLY');b.points.add(len(pts)-1);b.use_cyclic_u=True
  for o,(x,y) in zip(b.points,pts):o.co=(x,y,0,1)
 def arc(cx,cy,r,a,b):
  return [(cx+r*math.cos(t),cy+r*math.sin(t)) for t in np.linspace(a,b,48)]
 poly(arc(0,0,1.63,1.44,6.03)+arc(.74,.58,1.16,5.50,2.1))
 poly([(.7+(.52 if j%2==0 else .22)*math.sin(j*math.pi/5),.72+(.52 if j%2==0 else .22)*math.cos(j*math.pi/5)) for j in range(10)])
 ob=bpy.data.objects.new('Nap',s);sc.collection.objects.link(ob);ob.location=((i%8-3.5)*4,(3.5-i//8)*4,0);s.materials.append(m)
for i,id in enumerate(order):
 if id=='skip':snooze(i)
 else:add(i,id)
bpy.ops.render.render(write_still=True)
