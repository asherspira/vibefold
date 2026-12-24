"""Glue-mode classification: mirror plane (-> mirror-xy), star-shaped from centroid (-> radial-star), else approximate."""
import math, itertools
import numpy as np

def _uniq(dirs, tol=1e-4):
    """Unique unit directions up to sign. Vectorised: bucket on a rounded grid (was O(n^2))."""
    D = np.asarray([np.asarray(d, float) for d in dirs], float).reshape(-1, 3)
    if len(D) == 0: return []
    n = np.linalg.norm(D, axis=1)
    D = D[n > 1e-9] / n[n > 1e-9, None]
    if len(D) == 0: return []
    # canonical sign: first non-negligible component positive
    idx = np.argmax(np.abs(D) > 1e-9, axis=1)
    sgn = np.sign(D[np.arange(len(D)), idx]); sgn[sgn == 0] = 1
    D = D * sgn[:, None]
    _, first = np.unique(np.round(D / tol).astype(np.int64), axis=0, return_index=True)
    return list(D[np.sort(first)])

def face_normal(V, f):
    n = np.zeros(3)
    for i in range(len(f)):
        n += np.cross(V[f[i]], V[f[(i + 1) % len(f)]])
    return n

def candidate_normals(V, faces, edges, max_pairs=60000):
    ext = np.max(np.linalg.norm(V, axis=1))
    groups = []
    groups.append([np.eye(3)[i] for i in range(3)])
    groups.append(list(V))
    groups.append([V[a] + V[b] for a, b in edges])
    groups.append([face_normal(V, f) for f in faces])
    n = len(V)
    if n * (n - 1) // 2 <= max_pairs:
        pr = [(i, j) for i, j in itertools.combinations(range(n), 2)]
    else:
        rng = np.random.default_rng(0)
        pr = [tuple(x) for x in rng.integers(0, n, size=(max_pairs, 2)) if x[0] != x[1]]
    groups.append([V[i] - V[j] for i, j in pr])
    groups.append([V[a] - V[b] for a, b in edges])
    out = []
    for g in groups:
        out.extend(_uniq(g))
    return _uniq(out)

def _signature(V, faces, edges, tol):
    """rotation-invariant signature used to prefilter mirror candidates."""
    P = [V]
    if faces:
        P.append(np.array([V[f].mean(0) for f in faces]))
    if edges:
        P.append(np.array([(V[a] + V[b]) / 2 for a, b in edges]))
    sig = []
    for Q in P:
        r = np.round(np.linalg.norm(Q, axis=1), 5)
        sig.append(np.sort(r))
    return sig

def _reflect(P, n):
    return P - 2.0 * np.outer(P @ n, n)

class Tree:
    """Tiny nearest-neighbour helper (scipy is unavailable)."""
    def __init__(self, Q):
        self.Q = np.asarray(Q, float)
    def max_nn(self, P):
        Q = self.Q
        worst = 0.0
        step = max(1, 4_000_000 // max(1, len(Q)))
        for i in range(0, len(P), step):
            blk = P[i:i + step]
            d2 = np.min(np.sum((blk[:, None, :] - Q[None, :, :]) ** 2, axis=2), axis=1)
            worst = max(worst, float(np.max(d2)))
        return math.sqrt(worst)

def _matches(tree, P, tol):
    return tree.max_nn(P) <= tol

def check_mirror(V, faces, edges, n, tol, trees, sigs):
    W = _reflect(V, n)
    if not _matches(trees[0], W, tol): return False
    k = 1
    if faces:
        C = np.array([V[f].mean(0) for f in faces])
        if not _matches(trees[k], _reflect(C, n), tol): return False
        k += 1
    if edges:
        M = np.array([(V[a] + V[b]) / 2 for a, b in edges])
        if not _matches(trees[k], _reflect(M, n), tol): return False
    return True

def find_mirror_planes(V, faces, edges, tol, limit=None):
    trees = [Tree(V)]
    if faces: trees.append(Tree(np.array([V[f].mean(0) for f in faces])))
    if edges: trees.append(Tree(np.array([(V[a] + V[b]) / 2 for a, b in edges])))
    found = []
    cands = candidate_normals(V, faces, edges)
    rng = np.random.default_rng(0)
    S = V[rng.choice(len(V), size=min(8, len(V)), replace=False)]
    N = np.array(cands).reshape(-1, 3)
    for p in S:  # vectorised prefilter over all candidate normals, one sample vertex at a time
        if len(N) == 0: break
        W = p[None, :] - 2.0 * (N @ p)[:, None] * N
        keep = np.zeros(len(N), bool)
        step = max(1, 4_000_000 // max(1, len(V)))
        for i in range(0, len(W), step):
            blk = W[i:i + step]
            d2 = np.min(np.sum((blk[:, None, :] - V[None, :, :]) ** 2, axis=2), axis=1)
            keep[i:i + step] = d2 <= tol * tol
        N = N[keep]
    for n in N:
        if check_mirror(V, faces, edges, n, tol, trees, None):
            found.append(n)
    return found, len(cands)

def rotation_mapping_to_z(n):
    """Proper rotation taking unit vector n to +z."""
    n = n / np.linalg.norm(n)
    z = np.array([0, 0, 1.0])
    c = float(np.dot(n, z))
    if c > 1 - 1e-12: return np.eye(3)
    if c < -1 + 1e-12: return np.diag([1.0, -1.0, -1.0])
    v = np.cross(n, z)
    vx = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + vx + vx @ vx / (1 + c)

def signed_permutations():
    out = []
    for perm in itertools.permutations(range(3)):
        for signs in itertools.product((1, -1), repeat=3):
            M = np.zeros((3, 3))
            for i, p in enumerate(perm): M[i, p] = signs[i]
            if np.linalg.det(M) > 0: out.append(M)
    return out

# ---------------- star-shaped test ----------------

def fib_dirs(k):
    i = np.arange(k) + 0.5
    phi = np.arccos(1 - 2 * i / k)
    theta = math.pi * (1 + 5 ** 0.5) * i
    return np.stack([np.cos(theta) * np.sin(phi), np.sin(theta) * np.sin(phi), np.cos(phi)], axis=1)

def triangulate(V, faces):
    tris = []
    for f in faces:
        if len(f) == 3:
            tris.append(f); continue
        # fan from centroid vertex? use fan from first vertex (ok for planar convex faces; for non-planar, fan is fine for crossing counts mostly)
        for i in range(1, len(f) - 1):
            tris.append([f[0], f[i], f[i + 1]])
    return np.array(tris, dtype=int).reshape(-1, 3)

def ray_crossings(V, tris, dirs, eps=1e-9):
    """Count intersections of rays from origin along dirs with triangles (Moller-Trumbore)."""
    A = V[tris[:, 0]]; B = V[tris[:, 1]]; C = V[tris[:, 2]]
    E1 = B - A; E2 = C - A
    counts = np.zeros(len(dirs), dtype=int)
    grazing = np.zeros(len(dirs), dtype=bool)
    for di, d in enumerate(dirs):
        P = np.cross(d, E2)
        det = np.einsum('ij,ij->i', E1, P)
        ok = np.abs(det) > 1e-12
        inv = np.zeros_like(det); inv[ok] = 1.0 / det[ok]
        u = np.einsum('ij,ij->i', -A, P) * inv
        Q = np.cross(-A, E1)
        v = (Q @ d) * inv
        t = np.einsum('ij,ij->i', E2, Q) * inv
        hit = ok & (u >= -1e-9) & (v >= -1e-9) & (u + v <= 1 + 1e-9) & (t > 1e-9)
        ts = np.sort(t[hit])
        # merge duplicate hits (ray passing through shared edge / duplicated coplanar faces)
        if len(ts):
            keep = np.concatenate([[True], np.diff(ts) > 1e-6 * max(1.0, ts.max())])
            ts = ts[keep]
        counts[di] = len(ts)
        # grazing: hit very close to triangle edge -> unreliable
        if np.any(hit):
            uu = u[hit]; vv = v[hit]
            if np.any((uu < 1e-6) | (vv < 1e-6) | (np.abs(uu + vv - 1) < 1e-6)):
                grazing[di] = True
    return counts, grazing

def star_shaped(V, faces, n_rays=500):
    if not faces: return False, {"reason": "no faces"}
    tris = triangulate(V, faces)
    if len(tris) == 0: return False, {"reason": "no faces"}
    dirs = fib_dirs(n_rays)
    counts, grazing = ray_crossings(V, tris, dirs)
    bad = counts != 1
    # retry grazing failures with slightly perturbed directions
    if np.any(bad & grazing):
        idx = np.where(bad & grazing)[0]
        pert = dirs[idx] + 1e-4 * np.roll(dirs[idx], 1, axis=1)
        pert /= np.linalg.norm(pert, axis=1)[:, None]
        c2, _ = ray_crossings(V, tris, pert)
        counts[idx] = c2
        bad = counts != 1
    info = {"rays": int(n_rays), "rays_with_one_crossing": int(np.sum(counts == 1)),
            "rays_with_zero_crossings": int(np.sum(counts == 0)),
            "rays_with_multiple_crossings": int(np.sum(counts > 1)),
            "max_crossings": int(counts.max()) if len(counts) else 0}
    # centroid inside? if many zero crossings, centre is outside or surface open
    return bool(not np.any(bad)), info
