import json,urllib.request as http, time, urllib.parse as url, pathlib, sys
import os
host=os.environ.get('COMFYUI_URL', 'http://127.0.0.1:8188').rstrip('/')
def api(path,data=None):
    req=http.Request(host+'/'+path, data=json.dumps(data).encode() if data else None,headers={'Content-Type':'application/json'})
    try:
        with http.urlopen(req,timeout=40) as res:return json.load(res)
    except http.HTTPError as ex:print(ex.read()[:800]);raise
materials=dict(Ruff='A close view of groomed smoky grey longhair tufts. Long tapered wavy overlapping soft silver wisps of fur, gentle brushed curlicues. Fine clumps, dense uniform flowing grain, silver grey monochrome. No faces.',Tabby='Dense short glossy fur. Fine pale grey fur with richly detailed delicate brushed guard hairs resting on a velvet undercoat. Dense and smooth. Monochrome. No large stripes.',Silk='Fine wavy parallel fibres with subtle angular breakup. Fine silver chinchilla fur. Delicate pale charcoal and white graphite lines, even overall value.')
jobs=[(k,'Extremely detailed seamless material scan. Surface fills the entire frame, flat diffuse light. '+v+' Orthographic top down albedo texture, uniform color all the way to edges, 8k photorealistic macro photography, no objects, no vignette or shadows',1024,1024) for k,v in materials.items()]
folder=pathlib.Path('plates')
folder.mkdir(exist_ok=True)
for i,(k,p,w,h) in enumerate(jobs):
    dest=folder/(k+'.png')
    if dest.exists() or sys.argv[1:] and k not in sys.argv[1:]: continue
    def n(type,**args):return dict(class_type=type, inputs=args)
    graph={'1':n('CheckpointLoaderSimple',ckpt_name='sd_xl_base_1.0.safetensors'),'2':n('CLIPTextEncode',clip=['1',1],text=p),'3':n('CLIPTextEncode',clip=['1',1],text='text, signature, humans, animals, logo, words, UI, watermark, collage, frame, border, letters, blurry, bad CGI, flat cartoon, grid overlay, compilation, split screen'),'4':n('EmptyLatentImage',width=w,height=h,batch_size=1),'5':n('KSampler',model=['1',0],positive=['2',0],negative=['3',0],latent_image=['4',0],seed=890621+i*251,steps=34,cfg=6.9,sampler_name='dpmpp_2m',scheduler='karras',denoise=1.),'6':n('VAEDecode',samples=['5',0],vae=['1',2]),'7':n('SaveImage',images=['6',0],filename_prefix='Clawtillery/Atelier66_'+k)}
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