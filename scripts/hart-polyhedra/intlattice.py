"""Integer-lattice embedding search.

If a centred vertex set Vc can be rotated and uniformly scaled onto the integer lattice,
then all inner products s^2 <vi, vj> are integers. We enumerate candidate scales from one
inner product, keep those making (almost) all inner products integral, express every vertex
in a basis of three vertices, and enumerate integer placements of that basis with the
required Gram matrix. This does not depend on guessed axis directions."""
import math
import numpy as np

_CACHE = {}
def int_vectors_norm2(N, max_coord):
    k = (N, max_coord)
    if k in _CACHE: return _CACHE[k]
    out = []
    if N < 0: return np.zeros((0, 3))
    lim = min(int(math.isqrt(N)), max_coord)
    for a in range(-lim, lim + 1):
        r1 = N - a * a
        l2 = int(math.isqrt(r1))
        for b in range(-l2, l2 + 1):
            r2 = r1 - b * b
            c = int(math.isqrt(r2))
            if c * c == r2 and c <= max_coord:
                out.append((a, b, c))
                if c: out.append((a, b, -c))
    res = np.array(out, dtype=float).reshape(-1, 3)
    _CACHE[k] = res
    return res

def find_integer_embedding(Vc, tol_src=1.5e-5, max_coord=30, deadline=None, stats=None):
    """Return dict(scale, R, coords, max, err, det) or None. Vc centred. Raises TimeoutError via deadline check."""
    import time
    n = len(Vc)
    if n < 4: return None
    sv = np.linalg.svd(Vc, compute_uv=False)
    if len(sv) < 3 or sv[2] < 1e-6 * sv[0]: return None
    ext = float(np.max(np.linalg.norm(Vc, axis=1)))
    nrm = np.linalg.norm(Vc, axis=1)
    i0 = int(np.argmax(nrm))
    i1 = int(np.argmax(np.linalg.norm(np.cross(Vc[i0], Vc), axis=1)))
    nl = np.cross(Vc[i0], Vc[i1])
    i2 = int(np.argmax(np.abs(Vc @ nl)))
    P = Vc[[i0, i1, i2]]
    if abs(np.linalg.det(P)) < 1e-9 * ext ** 3: return None
    C = Vc @ np.linalg.inv(P)
    G = P @ P.T
    # inner products to test: all vertices against basis + all pairwise on a sample
    IP = Vc @ P.T
    allg = np.concatenate([IP.ravel(), (Vc * Vc).sum(1)])
    if n <= 120:
        PP = Vc @ Vc.T
        allg = np.concatenate([allg, PP[np.triu_indices(n, 1)]])
    gsel = np.unique(np.round(np.abs(G.ravel()[np.abs(G.ravel()) > 1e-7 * ext * ext]), 9))
    if gsel.size == 0: return None
    best = None
    seen = set()
    cands = []
    for g in gsel:
        mmax = int(math.floor(3 * max_coord * max_coord * g / (ext * ext))) + 1
        for m in range(1, mmax + 1):
            s2 = m / g
            key = round(s2, 6)
            if key in seen: continue
            seen.add(key)
            cands.append(s2)
    cands.sort()
    merged = []
    for c in cands:
        if merged and abs(c - merged[-1]) <= 2e-5 * max(1.0, c): continue
        merged.append(c)
    cands = merged
    for s2 in cands:
        if deadline and time.time() > deadline: raise TimeoutError('integer search deadline')
        s = math.sqrt(s2)
        tol_ip = 2.5 * tol_src * s2 * ext * 2.0 + 2e-6   # source rounding propagated to scaled inner products
        sg = s2 * allg
        if np.max(np.abs(sg - np.round(sg))) > tol_ip: continue
        Gs = s2 * G
        if np.max(np.abs(Gs - np.round(Gs))) > tol_ip: continue
        Gr = np.round(Gs)
        R0 = int_vectors_norm2(int(Gr[0, 0]), max_coord)
        if len(R0) == 0: continue
        V1 = int_vectors_norm2(int(Gr[1, 1]), max_coord)
        V2 = int_vectors_norm2(int(Gr[2, 2]), max_coord)
        if len(V1) == 0 or len(V2) == 0: continue
        for r0 in R0:
            c1 = V1[np.abs(V1 @ r0 - Gr[0, 1]) < 0.5]
            for r1 in c1:
                c2 = V2[(np.abs(V2 @ r0 - Gr[0, 2]) < 0.5) & (np.abs(V2 @ r1 - Gr[1, 2]) < 0.5)]
                for r2 in c2:
                    A = np.vstack([r0, r1, r2])
                    if abs(np.linalg.det(A)) < 1e-9: continue
                    M = C @ A
                    Mi = np.round(M)
                    if np.max(np.abs(M - Mi)) > max(2e-3, tol_src * s * 20): continue
                    Mi = Mi.astype(int)
                    g = int(np.gcd.reduce(np.abs(Mi.ravel())))
                    s_eff = s
                    if g > 1:
                        Mi = Mi // g; s_eff = s / g
                    # rotation (or reflection) mapping s*Vc to Mi
                    Rm = np.linalg.solve(s_eff * P, A).T
                    U, _, Vt = np.linalg.svd(Rm)
                    Rm = U @ Vt
                    Y = s_eff * Vc @ Rm.T
                    Yi = np.round(Y)
                    err = float(np.max(np.abs(Y - Yi)))
                    if err > tol_src * max(s_eff, 1.0) * 2: continue
                    Yi = Yi.astype(int)
                    det = float(np.linalg.det(Rm))
                    if det < 0:
                        # make it a proper rotation: negate z, and mirror the integer coords accordingly
                        Rm = Rm.copy(); Rm[2] *= -1
                        Yi = Yi.copy(); Yi[:, 2] *= -1
                    mx = int(np.abs(Yi).max())
                    ang = math.degrees(math.acos(max(-1.0, min(1.0, (np.trace(Rm) - 1) / 2))))
                    cand = dict(scale=float(s_eff), R=Rm, coords=Yi, max=mx, err=err, det=float(np.linalg.det(Rm)), angle=ang)
                    if best is None or (mx, round(ang, 2), err) < (best['max'], round(best['angle'], 2), best['err']):
                        best = cand
        if best is not None:
            # later candidates are larger scales; a primitive solution cannot get smaller than found
            if s2 > best['scale'] ** 2 * 1.0001 and best.get('primitive', True):
                break
    return best
