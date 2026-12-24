
import json,os,glob,collections
os.chdir('/workspace/hart-polyhedra')
c=json.load(open('crawl.json')); print(list(c.keys()), len(c['models'])); print(json.dumps(c['models'][0])[:600])
print({k:(v if not isinstance(v,(list,dict)) else type(v).__name__+str(len(v))) for k,v in c.items()})
for f in ['download_log.json','download_retry_log.json']:
  x=json.load(open(f)); print('==',f, type(x).__name__, list(x.keys()) if isinstance(x,dict) else len(x))
  if isinstance(x,dict):
    for k,v in x.items():
      print(' ',k, type(v).__name__, len(v) if hasattr(v,'__len__') else v)
      if isinstance(v,list) and v: print('   sample', json.dumps(v[0])[:300])
      if isinstance(v,dict) and v: kk=list(v)[0]; print('   sample', kk, json.dumps(v[kk])[:300])
  else: print(json.dumps(x[0])[:300])
r=open('retry.out').read(); print(r[:800]); print('...'); print(r[-1200:])
print(sorted(glob.glob('raw/VRML/*')), sorted(glob.glob('raw/sculpture/*')))
