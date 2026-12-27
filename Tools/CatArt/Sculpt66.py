# Production sculpt for Clawtillery. Object space x forward, y up.
import bpy, math, os, numpy as np, struct, base64, json
from pathlib import Path
from math import sin,cos,pi
out=Path(__file__).parent
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene
sc.render.engine='CYCLES'
pref=bpy.context.preferences.addons['cycles'].preferences
pref.compute_device_type='OPTIX';pref.get_devices()
for gpu in pref.devices:
    gpu.use='4090' in gpu.name and gpu.type=='OPTIX'
    if gpu.use: print('Baking',gpu.name,flush=True)
sc.cycles.device='GPU' if any(d.use for d in pref.devices) else 'CPU'
sc.cycles.samples=144;sc.cycles.use_denoising=False
sc.render.bake.target='VERTEX_COLORS'
def ease(a,b,x):
    t=min(1.,max(0.,(x-a)/(b-a)))
    return t*t*(3-2*t)
def masks(p,i):
    x,y,z=p; w=abs(z)
    if i==8: return [0,0,0,0]
    if i>8:return [0,0,0,.91*ease(-4.4,.78,y)]
    chin=ease(4.3,9.3,x)*ease(3.11,.86,y)*ease(5.5,2.,w)
    pad=ease(6.,10.45,x)*ease(5.42,3.54,y)*ease(.56,2.55,y)*ease(5.8,2.62,w)
    arch=ease(4.2,8.35,x)*ease(6.78,8.25,y)*ease(11.,8.32,y)*ease(7.23,4.6,w)*ease(.3,1.97,w)
    neck=.43*ease(3.,-4.1,x)*ease(5.1,-.4,y)
    return [chin,pad,arch,neck]
assets={}

def union(a,b,k):
    return np.minimum(a,b)-.25/k*np.maximum(k-np.abs(a-b),0)**2
def ell(x,y,z,a,b,c,p=2):
    if p==2:return (np.sqrt((x/a)**2+(y/b)**2+(z/c)**2)-1)*min(a,b,c)
    return ((abs(x/a)**p+abs(y/b)**p+abs(z/c)**p)**(1/p)-1)*min(a,b,c)
def sculpt(pt,breed):
    x,y,z=pt.T;z=abs(z)
    if breed==8:
        d=ell(x+.9,y-.42,z,10.48,6.52,6.39)
        d=union(d,ell(x-5.58,y-.06,z,5.48,6.81,6.21),2.1)
        d=union(d,ell(x+5.25,y+.11,z-2.27,5.48,6.49,4.87),1.35)
        d=union(d,ell(x-3.7,y-1.42,z-3.09,4.32,5.25,3.68),1.95)
        d=union(d,ell(x-6.02,y-3.81,z,5.44,4.26,5.83),2.3)
        return union(d,ell(x-6.62,y+2.64,z,4.46,4.57,5.72),1.91)
    if breed>=9:
        back=breed==10
        d=ell(x+(y+2.2)*.13*(1 if back else -1),y+1.65,z,3.53 if back else 3.05,4.81,2.95)
        d=union(d,ell(x+.46,y+3.46,z,2.36,2.42,2.46),1.28)
        d=union(d,ell(x-.33,y+6.32,z,3.09,1.91,2.91,2.36),.88)
        for dz in [0,1.54]:
            d=union(d,ell(x-2.37+.17*dz,y+6.84,z-dz,1.65,1.47,1.14),.21)
        return d
    # Skull width, jaw, cheek half-width, cheek height, bridge, temple height,
    # pad fullness and orbital inclination. Keep the nose, eye, ear and hat pivots.
    width,chin,cheek,rise,bridge,crown,puff,tilt=[
      (8.13,3.54,2.52,3.95,1.93,7.36,2.26,.105),  # alley tom
      (8.69,4.56,3.82,3.48,2.43,7.86,2.60,.159),  # Maine Coon
      (7.24,2.83,1.70,4.44,1.53,7.28,1.94,.206),  # wedge
      (9.16,4.42,4.07,3.96,2.55,7.64,2.78,.033),   # Persian
      (7.95,3.29,2.69,4.53,1.83,7.15,2.26,.201),
      (7.96,3.38,2.38,3.87,1.79,7.73,2.22,.079),
      (8.95,4.59,3.67,3.93,2.32,7.53,2.58,.062),
      (7.17,2.73,2.28,4.83,1.61,7.47,1.92,.201)][breed]
    # The high braincase rolls into a tapered, sloping ramus. The lateral
    # cheek peaks just below the outside canthus, well above the jaw pivot.
    taper=1.+np.minimum(0.,y-4.8)*(.045 if breed in (2,4,7) else .025)
    d=ell(x-1.89,y-5.45,z/taper,7.51,crown,width,2.06)
    d=union(d,ell(x-4.69,y-rise-.16*(z-5.),z-5.48,3.74,2.70,cheek,2.13),1.52)
    d=union(d,ell(x-5.56,y-2.37,z,3.73,3.28,chin*1.25,2.15),1.51)
    d=union(d,ell(x-8.28,y-1.35,z,2.52,1.97,chin*.80,2.14),.86)
    # Paired projecting vibrissal pads. The short philtrum ends where the
    # pads meet the lip, preserving a shadow notch as the jaw opens.
    d=union(d,ell(x-8.06+.21*(y-5.87),y-6.02,z,2.18,3.41,bridge),1.14)
    d=union(d,ell(x-8.45,y-3.57-.134*(z-1.66),z-1.58,2.67,1.70,puff,2.08),.53)
    # Continuous arch and infraorbital rim, followed by a shallow socket.
    n=(x-8.78)*.875+(z-4.14)*.485
    u=(z-4.14)*.875-(x-8.78)*.485
    h=y-6.19-tilt*u
    d=union(d,ell(n+1.49+.08*u*u,h-1.67,u+.24,1.83,1.65,3.19),.93)
    d=union(d,ell(n+1.6+.07*u*u,h+1.19,u-.15,1.74,1.48,3.0),.81)
    # Keep eye pivots unchanged. Frame the wide faces with low cheek ruffs
    # and break the top plane of the hairless skull with brow folds.
    if breed in (1,3,6):
        w={1:8.07,3:8.14,6:7.85}[breed]
        d=union(d,ell(x-2.27,y-3.77-.22*(z-7.),z-w,3.1,2.54,1.52),1.69)
        if breed==1:
            d=union(d,ell(x-1.42,y-1.97+.19*(z-7.),z-6.92,2.73,2.86,1.86),1.5)
    if breed==7:
        d+=.11*np.sin(6.7*y+.41*z*z)*np.exp(-.55*(y-9.85)**2-.11*z*z)*np.clip((x-5.)/2.,0,1)
    socket=ell(n-.54,h,u,1.18,1.94,2.52,2.14)
    return -union(-d,socket,.44)
def make(name,idx,center,n,m,high,low):
    dirs=[(0,-1,0)];faces=[]
    for j in range(1,m):
        a=j*pi/m
        for i in range(n):
            t=2*pi*i/n
            dirs.append((sin(a)*cos(t),-cos(a),sin(a)*sin(t)))
    dirs.append((0,1,0))
    def ix(j,i):
        return 0 if j==0 else len(dirs)-1 if j==m else 1+(j-1)*n+i%n
    for j in range(m):
        for i in range(n):
            a,d,e,f=ix(j,i),ix(j+1,i),ix(j+1,i+1),ix(j,i+1)
            if j<m-1:faces.append((a,d,e))
            if j>0:faces.append((a,e,f))
    rays=np.array(dirs);lo=np.zeros((len(dirs),1));hi=lo+15
    for i in range(21):
        mid=(lo+hi)*.5
        inside=(sculpt(center+mid*rays,idx)<0)[:,None]
        lo=np.where(inside,mid,lo);hi=np.where(inside,hi,mid)
    vertices=center+lo*rays
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(vertices.tolist(),[],faces);mesh.update()
    obj=bpy.data.objects.new(name,mesh);sc.collection.objects.link(obj)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active=obj;obj.select_set(True)
    bpy.ops.object.shade_smooth()
    def decimate(target):
        mod=obj.modifiers.new('Screen budget','DECIMATE');mod.ratio=min(1,target/len(obj.data.polygons));mod.use_collapse_triangulate=True
        bpy.ops.object.modifier_apply(modifier=mod.name)
    decimate(high)
    mesh=obj.data
    layer=mesh.color_attributes.new(name='Occlusion',domain='POINT',type='FLOAT_COLOR')
    mesh.color_attributes.active_color=layer
    bpy.ops.object.bake(type='AO',target='VERTEX_COLORS')
    def export(key):
        mesh=obj.data;ao=mesh.color_attributes['Occlusion'].data;buf=bytearray()
        for i,v in enumerate(mesh.vertices):
            p=v.co;n=v.normal;shade=round((.55+.45*min(1,max(0,ao[i].color[0])))*200)
            buf.extend(struct.pack('<hhhbbbB',*[round(t*1800) for t in p],*[round(t*124) for t in n],shade))
        for tri in mesh.polygons:buf.extend(struct.pack('<HHH',*tri.vertices))
        weights=bytes(round(255*w) for v in mesh.vertices for w in masks(v.co,idx))
        data[key]=[len(mesh.vertices),base64.b64encode(buf).decode(),base64.b64encode(weights).decode()]
        print(key,len(mesh.vertices),len(mesh.polygons),flush=True)
    export(name)
    hiMesh=obj.data.copy()
    decimate(low)
    export(name+'L')
    obj.data=hiMesh
    assets[name]=(obj,idx)
    obj.hide_render=True
    obj.location=(0,(idx//4)*18,(idx%4)*24)
data={}
for i in range(8):
    make('face'+str(i),i,[2.4,5.,0.],160,116,11120,480)
make('chest',8,[0.,0.,0.],96,60,4830,200)
for i in range(2):make('paw'+str(i),9+i,[0.,-3.35,0.],64,56,1490,108)
# Editable shape keys and armature in the same bind space as the live vertex path.
rig=bpy.data.armatures.new('Biscuit')
doll=bpy.data.objects.new('Biscuit',rig)
sc.collection.objects.link(doll)
bpy.context.view_layer.objects.active=doll
bpy.ops.object.mode_set(mode='EDIT')
bind={'body':(-3.4,9.3,0),'head':(4,12,0),'fore.L':(6.18,8.3,4.19),'fore.R':(6.18,8.3,-4.19),'hind.L':(-9.03,8.3,4.19),'hind.R':(-9.03,8.3,-4.19)}
from mathutils import Vector
for name,p in bind.items():
    bone=rig.edit_bones.new(name);bone.head=p;bone.tail=Vector(p)+Vector((0,5 if name in ['head','body'] else -6,0))
    if name!='body':bone.parent=rig.edit_bones['body']
bpy.ops.object.mode_set(mode='OBJECT')
for part,(o,i) in assets.items():
    o.hide_render=False
    if i<8:
        o.shape_key_add(name='Basis')
        for side in (-1,1):
            brow=o.shape_key_add(name='Brow '+('L' if side>0 else 'R'))
            smile=o.shape_key_add(name='Cheek '+('L' if side>0 else 'R'))
            for v in o.data.vertices:
                a,m,b,n=masks(v.co,i)
                if v.co.z*side>0:
                    brow.data[v.index].co+=Vector((-.20,.84,0))*b
                    smile.data[v.index].co+=Vector((0,.49,.22*side))*m
        for key in ['Ah','Oh','Mm']:
            k=o.shape_key_add(name=key)
            for v in o.data.vertices:
                a,m,b,n=masks(v.co,i)
                k.data[v.index].co+=Vector((-.16*a,-.65*a,0) if key=='Ah' else (.27*m,0,-.09*v.co.z*m) if key=='Oh' else (0,.16*a-.1*m,0))
    if i in range(1,8):
        o.location=(0,12,24*i)
        continue
    for side in range(2 if i>=9 else 1):
        bone='head' if i==0 else 'body' if i==8 else ('fore' if i==9 else 'hind')+('.L' if not side else '.R')
        obj=o if not side else bpy.data.objects.new(bone,o.data.copy())
        if side:sc.collection.objects.link(obj)
        obj.location=bind[bone]
        for group in dict.fromkeys([bone,'body']):obj.vertex_groups.new(name=group)
        for v in obj.data.vertices:
            w=masks(v.co,i)[3];obj.vertex_groups[bone].add([v.index],1-w,'REPLACE')
            if w:obj.vertex_groups['body'].add([v.index],w,'REPLACE')
        mod=obj.modifiers.new('Shoulder and neck','ARMATURE');mod.object=doll
sc.frame_end=48
for fr,angle in [(1,0),(12,.3),(24,0),(36,-.3),(48,0)]:
    for name in bind:
        if name=='body':continue
        p=doll.pose.bones[name];p.rotation_mode='XYZ';p.rotation_euler[2]=angle*(.38 if name=='head' else -1 if name in ['fore.L','hind.R'] else 1)
        p.keyframe_insert(data_path='rotation_euler',frame=fr)
sc.frame_set(1)

bpy.ops.wm.save_as_mainfile(filepath=str((out/'Ensemble.blend').resolve()))
(out/'sculpt.json').write_text(json.dumps(data,separators=(',',':')))