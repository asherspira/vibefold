import sys,glob,os,time,collections; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import convert as cv, vrml_parse as vp, scaling as sc, numpy as np
meta=cv.metadata()
res={}
for p in sorted(glob.glob('../raw/*/*.vrml')):
    rel=os.path.relpath(p,'../raw')[:-5]+'.wrl'
    try:
        d=vp.load(p); V,faces,*_=sc.assemble(d['geometries'],1e-4)
        if len(V)==0: res[rel]='noverts'; continue
        Vc=V-V.mean(0)
        t=time.time(); sols=cv.integer_search(Vc,faces) if len(V)<=400 else None; dt=time.time()-t
        res[rel]=(len(V),len(faces),None if sols is None else len([s for s in sols if s['gcd']==1]),round(dt,2), meta.get(rel,{}).get('category'))
    except Exception as e: res[rel]='ERR '+repr(e)
ints=[k for k,v in res.items() if isinstance(v,tuple) and v[2]]
non=[k for k,v in res.items() if isinstance(v,tuple) and v[2]==0]
print(len(res),'int',len(ints),'non',len(non))
print(collections.Counter(v[4] for v in res.values() if isinstance(v,tuple) and v[2]))
print('slow', sorted([v[3] for v in res.values() if isinstance(v,tuple)])[-5:])
for k in sorted(res):
    v=res[k]
    if not isinstance(v,tuple) or not v[2]: print(k[:70], v)
