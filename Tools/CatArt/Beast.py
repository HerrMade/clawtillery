import json,urllib.request as http, time, urllib.parse as url, pathlib, sys
import os
host=os.environ.get('COMFYUI_URL', 'http://127.0.0.1:8188').rstrip('/')
def api(path,data=None):
    req=http.Request(host+'/'+path, data=json.dumps(data).encode() if data else None,headers={'Content-Type':'application/json'})
    try:
        with http.urlopen(req,timeout=40) as res:return json.load(res)
    except http.HTTPError as ex:print(ex.read()[:800]);raise
materials=dict(Velour='cat undercoat pale silver short silky fur. orderly dense downy hair flows vertically down, delicate groups of fine soft fibers, subtly curved parallel strands like close cropped plush, pearlescent, pale silver.',Ermine='flat soft pale silver short mink fur. exquisite hair whorls, fine vertical grain, overlapping wisps of newborn cashmere gently pointed, monochrome gray.',Lynx='short smooth marbled silver lynx pelt swirls, tightly flowing mackerel fur flecks like a woodcut engraving, subdued medium grey, no stripes, all over coverage',Filament='very detailed platinum silk hair fibers brush strokes, silvery grey graphite, natural groupings of parallel strands, subtle tonal variation, moving from top to bottom, intricate fine nib lines on gray',Papilla='Pale gold iris stroma stringy radial fibers texture unwrapped into parallel vertical fibers. biomorphic undulating fibres like tree roots, monochrome, groups of fine filaments in plumes, subtle cellular detail, silver')
jobs=[(k,'Extremely detailed seamless material scan. Surface fills the entire frame, flat diffuse light. '+v+' Orthographic top down albedo texture, uniform color all the way to edges, 8k photorealistic macro photography, no objects, no vignette or shadows',1024,1024) for k,v in materials.items()]
folder=pathlib.Path('plates')
folder.mkdir(exist_ok=True)
for i,(k,p,w,h) in enumerate(jobs):
    dest=folder/(k+'.png')
    if dest.exists() or sys.argv[1:] and k not in sys.argv[1:]: continue
    def n(type,**args):return dict(class_type=type, inputs=args)
    graph={'1':n('CheckpointLoaderSimple',ckpt_name='sd_xl_base_1.0.safetensors'),'2':n('CLIPTextEncode',clip=['1',1],text=p),'3':n('CLIPTextEncode',clip=['1',1],text='text, signature, humans, animals, logo, words, UI, watermark, collage, frame, border, letters, blurry, bad CGI, flat cartoon, grid overlay, compilation, split screen'),'4':n('EmptyLatentImage',width=w,height=h,batch_size=1),'5':n('KSampler',model=['1',0],positive=['2',0],negative=['3',0],latent_image=['4',0],seed=735890+i*251,steps=34,cfg=6.9,sampler_name='dpmpp_2m',scheduler='karras',denoise=1.),'6':n('VAEDecode',samples=['5',0],vae=['1',2]),'7':n('SaveImage',images=['6',0],filename_prefix='Clawtillery/Atelier_'+k)}
    ident=api('prompt',{'prompt':graph,'client_id':'clawtillery-atelier'})['prompt_id']
    print(k,ident,flush=True)
    for _ in range(600):
        time.sleep(1)
        job=api('history/'+ident).get(ident)
        if not job:continue
        if not job['outputs']:print(str(job['status'])[-600:]);raise Exception('failed')
        im=job['outputs']['7']['images'][0]
        dest.write_bytes(http.urlopen(host+'/view?'+url.urlencode(im),timeout=45).read())
        break
    else: raise TimeoutError(ident)