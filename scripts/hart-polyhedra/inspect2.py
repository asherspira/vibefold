
import json,os,glob,collections
os.chdir('/workspace/hart-polyhedra')
d=json.load(open('json/index.json')); print(d['count'], d['failures'])
for m in d['models']: print(m['slug'], m['vertices'], m['integer'], round(m['scale_factor'],4), m['rotated'])
j=json.load(open('json/vrml__snub_cube_reflected.json'))
print({k:(v if k not in('vertices','faces') else len(v)) for k,v in j.items()})
c=json.load(open('crawl.json')); print(list(c.keys()), len(c['models'])); print(json.dumps(c['models'][0])[:600])
for f in ['download_log.json','download_retry_log.json']:
  x=json.load(open(f)); print(f, type(x).__name__, list(x.keys()) if isinstance(x,dict) else len(x))
  print(json.dumps(x)[:1500])
print(open('retry.out').read()[:1500])
print(collections.Counter(os.path.splitext(p)[1] for p in glob.glob('raw/*/*')))
