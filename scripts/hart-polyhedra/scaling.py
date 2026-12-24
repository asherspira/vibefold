import itertools
"""Scaling / orientation logic: put vertices on an integer grid where possible."""
import itertools, math
import numpy as np

PHI = (1 + 5 ** 0.5) / 2

# ---------- model assembly ----------

def assemble(geoms, tol):
    """Merge IndexedFaceSet geometries into deduped vertices + faces (+parts)."""
    verts = []
    faces = []
    face_part = []
    face_color = []
    parts = []
    lines = []
    grid = {}
    cell = max(tol, 1e-12)

    def key(p):
        return tuple(np.floor(p / cell).astype(int))

    def find(p):
        k = key(p)
        best = None
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for dz in (-1, 0, 1):
                    for idx in grid.get((k[0] + dx, k[1] + dy, k[2] + dz), ()):
                        d = np.linalg.norm(verts[idx] - p)
                        if d <= tol and (best is None or d < best[0]):
                            best = (d, idx)
        return None if best is None else best[1]

    def add(p):
        i = find(p)
        if i is None:
            i = len(verts)
            verts.append(np.array(p, float))
            grid.setdefault(key(p), []).append(i)
        return i

    part_id = 0
    for g in geoms:
        if g['kind'] == 'IndexedFaceSet':
            P = g['points']
            fl = []
            for f in g['faces']:
                ids = []
                for vi in f:
                    if vi < 0 or vi >= len(P):
                        ids.append(None); continue
                    ids.append(add(P[vi]))
                # drop consecutive duplicates and None
                clean = []
                for i in ids:
                    if i is None: continue
                    if clean and clean[-1] == i: continue
                    clean.append(i)
                if len(clean) > 1 and clean[0] == clean[-1]:
                    clean.pop()
                if len(set(clean)) >= 3:
                    faces.append(clean)
                    face_part.append(part_id)
                    face_color.append(g.get('color'))
                    fl.append(len(faces) - 1)
            if fl:
                parts.append({'part': part_id, 'color': g.get('color'), 'faces': fl})
                part_id += 1
        elif g['kind'] == 'IndexedLineSet':
            P = g['points']
            for l in g['faces']:
                ids = [add(P[i]) for i in l if 0 <= i < len(P)]
                for a, b in zip(ids, ids[1:]):
                    if a != b: lines.append((a, b))
    V = np.array(verts) if verts else np.zeros((0, 3))
    return V, faces, face_part, face_color, parts, lines

# ---------- helpers ----------

def decimals_tol(strings_prec=5e-6):
    return strings_prec

def is_int_coords(X, tol):
    return np.all(np.abs(X - np.round(X)) <= tol)

def max_int_err(X):
    return float(np.max(np.abs(X - np.round(X)))) if X.size else 0.0

def try_integer(X, tol_src, max_mult=12, max_coord=40):
    """Vectorised: return (scale, max_err, rounded) if some scale makes all coords integer."""
    A = np.abs(X[np.abs(X) > 1e-9])
    if A.size == 0: return None
    vals = np.unique(np.round(A, 9))
    S = (np.arange(1, max_mult + 1)[None, :] / vals[:, None]).ravel()
    flat = X.ravel()
    Y = S[:, None] * flat[None, :]
    mx = np.max(np.abs(Y), axis=1)
    ok = (mx <= max_coord) & (mx >= 0.5)
    err = np.max(np.abs(Y - np.round(Y)), axis=1)
    # absolute tolerance grows with scale because source rounding error is scaled too
    ok &= err <= tol_src * np.maximum(S, 1.0) + 1e-9
    if not np.any(ok): return None
    best = None
    for i in np.where(ok)[0]:
        R = np.round(Y[i]).astype(int)
        score = (int(np.max(np.abs(R))), float(err[i]))
        if best is None or score < best[0]:
            best = (score, float(S[i]), float(err[i]), R.reshape(X.shape))
    return best[1], best[2], best[3]

def unique_dirs(dirs, tol=1e-4):
    out = []
    for d in dirs:
        n = np.linalg.norm(d)
        if n < 1e-9: continue
        d = d / n
        # canonical sign
        for c in d:
            if abs(c) > 1e-9:
                if c < 0: d = -d
                break
        if not any(np.linalg.norm(d - e) < tol or np.linalg.norm(d + e) < tol for e in out):
            out.append(d)
    return out

def face_normal(V, f):
    # Newell's method
    n = np.zeros(3)
    for i in range(len(f)):
        a = V[f[i]]; b = V[f[(i + 1) % len(f)]]
        n += np.cross(a, b)
    return n

def candidate_rotations(V, faces, max_dirs=28):
    normals = [face_normal(V, f) for f in faces]
    dirs = unique_dirs(normals + [v for v in V])
    # world axes always included
    axes = [np.array(a, float) for a in np.eye(3)]
    dirs = axes + [d for d in dirs if not any(np.linalg.norm(np.abs(d) - np.abs(a)) < 1e-6 for a in axes)]
    dirs = dirs[:max_dirs]
    rots = [np.eye(3)]
    for z in dirs:
        for x0 in dirs:
            x = x0 - np.dot(x0, z) * z
            if np.linalg.norm(x) < 1e-3: continue
            x /= np.linalg.norm(x)
            y = np.cross(z, x)
            R = np.vstack([x, y, z])  # rows: new axes
            if np.linalg.det(R) < 0: continue
            rots.append(R)
    # dedupe rotations
    uniq = []
    for R in rots:
        if not any(np.max(np.abs(R - Q)) < 1e-6 for Q in uniq):
            uniq.append(R)
    return uniq

def rotation_angle(R):
    c = (np.trace(R) - 1) / 2
    return math.degrees(math.acos(max(-1.0, min(1.0, c))))

# ---------- irrational hints ----------

def hint_quadratic(vals, tol):
    """Try to express values as (a + b*sqrt(d))/c with small ints. Returns dict value->string."""
    res = {}
    for v in vals:
        best = None
        for d in (5, 2, 3, 6, 7, 13):
            sd = math.sqrt(d)
            for c in range(1, 13):
                for b in range(-12, 13):
                    a = v * c - b * sd
                    ar = round(a)
                    if abs(a - ar) <= tol * c and (b != 0 or True):
                        if b == 0 and d: pass
                        comp = abs(ar) + abs(b) + c
                        if best is None or comp < best[0]:
                            best = (comp, ar, b, c, d)
        res[v] = best
    return res

def fmt_quad(t):
    _, a, b, c, d = t
    if b == 0:
        s = f"{a}"
    else:
        bs = "" if abs(b) == 1 else str(abs(b))
        term = f"{bs}√{d}"
        if a == 0:
            s = ("-" if b < 0 else "") + term
        else:
            s = f"{a} {'-' if b < 0 else '+'} {term}"
        if a != 0: s = "(" + s + ")"
    if c != 1: s += f"/{c}"
    return s

def symmetry_axes(V, faces, orders=(2, 3, 4, 5, 6)):
    """Directions of rotational symmetry axes (given orders) of the vertex set about the origin.
    Solves analytically for rotations of each order mapping one vertex onto another."""
    n = len(V)
    if n < 4: return []
    ext = np.max(np.linalg.norm(V, axis=1))
    tol = 3e-4 * ext
    rad = np.linalg.norm(V, axis=1)
    axes = []
    for i, j in itertools.combinations(range(n), 2):
        if abs(rad[i] - rad[j]) > tol: continue
        vi, vj = V[i], V[j]
        for o in orders:
            th = 2 * math.pi / o
            c = math.cos(th)
            if o == 2:
                a = vi + vj
                if np.linalg.norm(a) < 1e-6 * ext: continue
                cands = [a]
            else:
                h2 = (np.dot(vi, vj) - rad[i] ** 2 * c) / (1 - c)
                if h2 < -tol * ext: continue
                h = math.sqrt(max(h2, 0.0))
                u = vj - vi
                if np.linalg.norm(u) < 1e-9: continue
                un = u / np.linalg.norm(u)
                tmp = np.array([1.0, 0, 0]) if abs(un[0]) < 0.9 else np.array([0, 1.0, 0])
                e1 = np.cross(un, tmp); e1 /= np.linalg.norm(e1)
                e2 = np.cross(un, e1)
                A1, A2 = np.dot(e1, vi), np.dot(e2, vi)
                Rn = math.hypot(A1, A2)
                cands = []
                for hh in ([h, -h] if h > 1e-9 else [0.0]):
                    if Rn < 1e-12:
                        continue
                    if abs(hh) > Rn + tol: continue
                    base = math.atan2(A2, A1)
                    off = math.acos(max(-1.0, min(1.0, hh / Rn)))
                    for sg in (1, -1):
                        phi = base + sg * off
                        cands.append(math.cos(phi) * e1 + math.sin(phi) * e2)
            for a in cands:
                for sgn in (1, -1):
                    R = axis_angle(a, sgn * th)
                    if np.linalg.norm(R @ vi - vj) > tol: continue
                    W = V @ R.T
                    dist = np.min(np.linalg.norm(W[:, None, :] - V[None, :, :], axis=2), axis=1)
                    if np.max(dist) <= tol:
                        axes.append(a / np.linalg.norm(a))
    return unique_dirs(axes, tol=1e-3)

def candidate_rotations2(V, faces, max_dirs=40):
    axes = [np.array(a, float) for a in np.eye(3)]
    sym = symmetry_axes(V, faces)
    normals = unique_dirs([face_normal(V, f) for f in faces])
    verts = unique_dirs([v for v in V])
    mids = []
    E = set()
    for f in faces:
        for a, b in zip(f, f[1:] + f[:1]):
            E.add((min(a, b), max(a, b)))
    for a, b in E:
        mids.append(V[a] + V[b])
    mids = unique_dirs(mids)
    dirs = list(axes)
    for group in (sym, normals, verts, mids):
        for d in group:
            if len(dirs) >= max_dirs: break
            if not any(np.linalg.norm(d - e) < 1e-4 or np.linalg.norm(d + e) < 1e-4 for e in dirs):
                dirs.append(d)
    # also symmetry axes as z with x from world? handled by pairs
    rots = [np.eye(3)]
    # pairs: z from any dir, x from any dir (projected)
    for z in dirs:
        for x0 in dirs:
            x = x0 - np.dot(x0, z) * z
            if np.linalg.norm(x) < 1e-3: continue
            x /= np.linalg.norm(x)
            y = np.cross(z, x)
            R = np.vstack([x, y, z])
            rots.append(R)
    # additionally: for each symmetry axis as z, allow twist so that some vertex projects onto x
    uniq = []
    keys = set()
    for R in rots:
        k = tuple(np.round(R.ravel(), 5))
        if k not in keys:
            keys.add(k); uniq.append(R)
    return uniq, len(sym)

def axis_angle(axis, angle):
    a = np.array(axis, float); a = a / np.linalg.norm(a); x, y, z = a
    c, sn, C = np.cos(angle), np.sin(angle), 1 - np.cos(angle)
    return np.array([[c + x*x*C, x*y*C - z*sn, x*z*C + y*sn],
                     [y*x*C + z*sn, c + y*y*C, y*z*C - x*sn],
                     [z*x*C - y*sn, z*y*C + x*sn, c + z*z*C]])
