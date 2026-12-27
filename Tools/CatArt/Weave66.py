# Blender, linear scene-space textile channels for the UE Coat and Iris materials.
import bpy, numpy as np
from pathlib import Path
out=Path(__file__).parent
n=1024
def fibres(name):
    t=bpy.data.images.load(str(out/'plates'/(name+'.png')))
    assert tuple(t.size)==(n,n)
    rgb=np.empty(n*n*4,dtype=np.float32); t.pixels.foreach_get(rgb)
    a=rgb.reshape(n,n,4)[:,:,:3].mean(axis=-1)
    # Isolate the strand-scale variation. Zero derivative weights drop the source borders.
    low=a.copy()
    for r in (1,2,4,8,16,32):
        for axis in (0,1): low=(low*2+np.roll(low,r,axis)+np.roll(low,-r,axis))*.25
    a-=low
    for axis in (0,1):
        w=np.sin(np.arange(n)*np.pi/n)**2
        if not axis: w=w[:,None]
        a=w*a+(1-w)*np.roll(a,n//2,axis)
    return (a-a.mean())/a.std()
sheet=bpy.data.images.new('Pelt',width=n,height=n,alpha=False,float_buffer=True)
p=np.ones((n,n,4),dtype=np.float32)
p[:,:,0]=.5+.128*fibres('Ruff')+.084*fibres('Velour')+.078*fibres('Ermine')
p[:,:,1]=.5+.122*fibres('Tabby')+.114*fibres('Lynx')
p[:,:,2]=.5+.122*fibres('Silk')+.083*fibres('Filament')+.075*fibres('Papilla')
sheet.pixels.foreach_set(np.clip(p,0,1).ravel())
sheet.filepath_raw=str(out/'Pelt.png')
sheet.file_format='PNG'
sheet.save()