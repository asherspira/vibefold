
import json,os,glob,collections
os.chdir('/workspace/hart-polyhedra')
d=json.load(open('json/index.json')); print(d['count'], d['failures']); print(json.dumps(d['models'][0]))
for n in ['vrml__cube','vrml__snub_cube_reflected']:
  j=json.load(open('json/'+n+'.json')); j['faces']=j['faces'][:3]
  print(json.dumps(j,indent=0)[:3500])
c=json.load(open('crawl.json')); print(list(c.keys()), len(c['models'])); print(json.dumps(c['models'][0])[:800])
for f in ['download_log.json','download_retry_log.json']:
  x=json.load(open(f)); print(f, type(x).__name__, list(x.keys()) if isinstance(x,dict) else len(x))
  print(json.dumps(x)[:1200])
print(open('retry.out').read()[-3000:])
print(collections.Counter(os.path.splitext(p)[1] for p in glob.glob('raw/*/*')))
print(os.cpu_count())
