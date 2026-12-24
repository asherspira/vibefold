import sys,glob,os,time,signal; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import convert as cv, vrml_parse as vp, scaling as sc, numpy as np
class TO(Exception): pass
signal.signal(signal.SIGALRM, lambda *a: (_ for _ in ()).throw(TO()))
tot=0
for p in sorted(glob.glob('../raw/*/*.vrml')):
    d=vp.load(p); V,faces,*_=sc.assemble(d['geometries'],1e-4)
    if len(V)==0: continue
    Vc=V-V.mean(0)
    t=time.time(); signal.alarm(5)
    try: a=sc.symmetry_axes(Vc,faces); n=len(a)
    except TO: n='TIMEOUT'
    signal.alarm(0); dt=time.time()-t; tot+=dt
    if dt>0.5: print(round(dt,1), n, len(V), len(faces), p.split('raw/')[1], flush=True)
print('total',round(tot,1),flush=True)
