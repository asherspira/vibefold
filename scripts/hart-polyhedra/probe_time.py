import sys,glob,os,time,signal; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import convert as cv, vrml_parse as vp, scaling as sc, numpy as np
class TO(Exception): pass
signal.signal(signal.SIGALRM, lambda *a: (_ for _ in ()).throw(TO()))
for p in sorted(glob.glob('../raw/*/*.vrml')):
    d=vp.load(p); V,faces,*_=sc.assemble(d['geometries'],1e-4)
    if len(V)==0 or len(V)>400: print('skip',p,len(V),flush=True); continue
    Vc=V-V.mean(0)
    t=time.time()
    signal.alarm(8)
    try:
        sols=cv.integer_search(Vc,faces); n=len(sols)
    except TO: n='TIMEOUT'
    signal.alarm(0)
    dt=time.time()-t
    if dt>1: print(round(dt,1), n, len(V), p, flush=True)
print('done',flush=True)
