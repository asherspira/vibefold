import sys,os,cProfile,pstats; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import convert as cv, vrml_parse as vp, scaling as sc, numpy as np, signal
p=sys.argv[1]
d=vp.load(p); V,faces,*_=sc.assemble(d['geometries'],1e-4)
Vc=V-V.mean(0)
pr=cProfile.Profile(); pr.enable()
signal.signal(signal.SIGALRM, lambda *a: pr.disable() or pstats.Stats(pr).sort_stats('cumtime').print_stats(15) or os._exit(0))
signal.alarm(10)
s=cv.integer_search(Vc,faces)
pr.disable(); print(len(s)); pstats.Stats(pr).sort_stats('cumtime').print_stats(15)
