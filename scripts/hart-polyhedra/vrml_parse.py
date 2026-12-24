"""Minimal VRML 2.0 / 1.0 parser: extracts IndexedFaceSet (and IndexedLineSet) geometry
with accumulated Transform matrices, DEF/USE, and per-shape diffuse colours."""
import re
import numpy as np

TOKEN = re.compile(r'"(?:[^"\\]|\\.)*"|[^\s,\[\]{}]+|[],\[\]{}]')

def tokenize(text):
    text = re.sub(r'#[^\n]*', lambda m: m.group(0) if m.group(0).startswith('#VRML') and m.start() == 0 else '', text)
    first = text.lstrip().split('\n', 1)[0]
    body = text.lstrip()
    header = body.split('\n', 1)[0]
    body = body.split('\n', 1)[1] if '\n' in body else ''
    return header.strip(), TOKEN.findall(body)

class Parser:
    def __init__(self, tokens):
        self.t = tokens; self.i = 0
        self.defs = {}
        self.shapes = []   # dicts: kind, points(np Nx3 world), faces, color, defname
        self.notes = set()
        self.v1 = False

    def peek(self): return self.t[self.i] if self.i < len(self.t) else None
    def next(self):
        x = self.t[self.i]; self.i += 1; return x

    def parse_nodes(self, stop_at_bracket=False):
        nodes = []
        while self.i < len(self.t):
            tok = self.peek()
            if tok == ']':
                self.next()
                if stop_at_bracket: return nodes
                continue
            if tok in (',', '{', '}'):
                self.next(); continue
            nodes.append(self.parse_node())
        return nodes

    def parse_node(self):
        tok = self.next()
        name = None
        if tok == 'DEF':
            name = self.next(); tok = self.next()
        if tok == 'USE':
            ref = self.next()
            return ('USE', ref)
        if tok == 'PROTO' or tok == 'EXTERNPROTO':
            self.notes.add('PROTO present (ignored)')
            # skip to matching ]
            depth = 0
            while self.i < len(self.t):
                x = self.next()
                if x == '[': depth += 1
                elif x == ']':
                    depth -= 1
                    if depth == 0: break
            if self.peek() == '{':
                self.skip_braces()
            return ('PROTO', None)
        nodetype = tok
        if self.peek() != '{':
            # bare identifier? skip
            return (nodetype, {})
        self.next()  # {
        fields = {}
        while self.peek() != '}':
            if self.peek() is None: break
            f = self.next()
            if f in (',',): continue
            fields[f] = self.parse_value()
        if self.peek() == '}': self.next()
        node = (nodetype, fields)
        if name: self.defs[name] = node
        return node

    def skip_braces(self):
        depth = 0
        while self.i < len(self.t):
            x = self.next()
            if x == '{': depth += 1
            elif x == '}':
                depth -= 1
                if depth == 0: return

    def parse_value(self):
        tok = self.peek()
        if tok == '[':
            self.next(); vals = []
            while self.peek() != ']':
                if self.peek() == ',': self.next(); continue
                if self.peek() is None: break
                # node or scalar
                if self.looks_like_node():
                    vals.append(self.parse_node())
                else:
                    vals.append(self.next())
            if self.peek() == ']': self.next()
            return vals
        if self.looks_like_node():
            return self.parse_node()
        # scalar sequence: read numbers/strings until next field name or brace
        vals = [self.next()]
        while True:
            p = self.peek()
            if p is None or p in ('}', ']', '{'): break
            if p == ',': self.next(); continue
            if self.is_field_name_ahead(): break
            vals.append(self.next())
        return vals

    def looks_like_node(self):
        p = self.peek()
        if p in ('DEF', 'USE'): return True
        if p and re.match(r'^[A-Za-z_][A-Za-z0-9_]*$', p):
            # node type if followed by { or if USE/DEF already handled
            q = self.t[self.i+1] if self.i + 1 < len(self.t) else None
            return q == '{'
        return False

    def is_field_name_ahead(self):
        p = self.peek()
        if not p or not re.match(r'^[A-Za-z_][A-Za-z0-9_]*$', p): return False
        if p in ('TRUE', 'FALSE'): return False
        q = self.t[self.i+1] if self.i + 1 < len(self.t) else None
        # a field name is followed by a value start; a bare enum like EXAMINE is followed by ] or another enum
        return True

def nums(v):
    if v is None: return []
    if isinstance(v, tuple): return []
    out = []
    for x in v:
        if isinstance(x, str):
            try: out.append(float(x))
            except ValueError: pass
    return out

def resolve(node, defs):
    if isinstance(node, tuple) and node[0] == 'USE':
        return defs.get(node[1], ('?', {}))
    return node

def rot_matrix(axis, angle):
    a = np.array(axis, float); n = np.linalg.norm(a)
    if n == 0: return np.eye(3)
    a = a / n; x, y, z = a
    c, s, C = np.cos(angle), np.sin(angle), 1 - np.cos(angle)
    return np.array([[c + x*x*C, x*y*C - z*s, x*z*C + y*s],
                     [y*x*C + z*s, c + y*y*C, y*z*C - x*s],
                     [z*x*C - y*s, z*y*C + x*s, c + z*z*C]])

def axis_rot(axis, angle):
    return rot_matrix(axis, angle)

def transform_matrix(fields, v1=False):
    g = lambda k, d: nums(fields.get(k)) or d
    if v1:
        t = g('translation', [0, 0, 0]); r = g('rotation', [0, 0, 1, 0]); s = g('scaleFactor', [1, 1, 1])
        so = g('scaleOrientation', [0, 0, 1, 0]); c = g('center', [0, 0, 0])
    else:
        t = g('translation', [0, 0, 0]); r = g('rotation', [0, 0, 1, 0]); s = g('scale', [1, 1, 1])
        so = g('scaleOrientation', [0, 0, 1, 0]); c = g('center', [0, 0, 0])
    T = np.eye(4); T[:3, 3] = t
    C = np.eye(4); C[:3, 3] = c
    Ci = np.eye(4); Ci[:3, 3] = -np.array(c)
    R = np.eye(4); R[:3, :3] = rot_matrix(r[:3], r[3])
    SO = np.eye(4); SO[:3, :3] = rot_matrix(so[:3], so[3])
    SOi = np.eye(4); SOi[:3, :3] = SO[:3, :3].T
    S = np.diag(list(s) + [1.0])
    return T @ C @ R @ SO @ S @ SOi @ Ci

def split_index(idx):
    faces = []; cur = []
    for i in idx:
        i = int(i)
        if i == -1:
            if cur: faces.append(cur)
            cur = []
        else:
            cur.append(i)
    if cur: faces.append(cur)
    return faces

class SceneFlattener:
    def __init__(self, parser, v1=False):
        self.p = parser; self.v1 = v1
        self.out = []
        self.material_stack = [None]

    def run(self, nodes):
        for n in nodes:
            self.visit(n, np.eye(4), None)
        return self.out

    def visit(self, node, M, mat):
        node = resolve(node, self.p.defs)
        if not isinstance(node, tuple) or not isinstance(node[1], dict): return mat
        typ, f = node
        if typ in ('Transform', 'Group', 'Collision', 'Anchor', 'Billboard', 'Separator', 'WWWAnchor'):
            M2 = M @ transform_matrix(f, self.v1) if typ == 'Transform' else M
            kids = f.get('children', [])
            if isinstance(kids, list):
                curmat = mat
                for k in kids:
                    if isinstance(k, tuple):
                        r = self.visit(k, M2, curmat)
                        if r is not None and self.v1: curmat = r
            return None
        if typ == 'Switch':
            kids = f.get('choice', [])
            which = nums(f.get('whichChoice')) or [-1]
            if isinstance(kids, list):
                if self.v1 or which[0] == -1:
                    for k in kids:
                        if isinstance(k, tuple): self.visit(k, M, mat)
                elif 0 <= int(which[0]) < len(kids):
                    self.visit(kids[int(which[0])], M, mat)
            return None
        if typ in ('Material',):
            return nums(f.get('diffuseColor')) or [0.8, 0.8, 0.8]
        if typ == 'Appearance':
            m = f.get('material')
            if isinstance(m, tuple):
                return resolve(m, self.p.defs)[1] and (nums(resolve(m, self.p.defs)[1].get('diffuseColor')) or [0.8, 0.8, 0.8])
            return mat
        if typ == 'Shape':
            app = f.get('appearance'); color = mat
            if isinstance(app, tuple):
                c = self.visit(app, M, mat)
                if c is not None: color = c
            geo = f.get('geometry')
            if isinstance(geo, tuple):
                self.geometry(geo, M, color)
            return None
        if typ in ('IndexedFaceSet', 'IndexedLineSet', 'Coordinate3', 'Sphere', 'Cone', 'Cylinder', 'Box', 'PointSet', 'ElevationGrid', 'Extrusion'):
            self.geometry(node, M, mat)
            return None
        # VRML1 container nodes with children fields other than listed
        return None

    def geometry(self, geo, M, color):
        geo = resolve(geo, self.p.defs)
        typ, f = geo
        if typ == 'IndexedFaceSet' or typ == 'IndexedLineSet':
            coord = f.get('coord')
            pts = []
            if isinstance(coord, tuple):
                cn = resolve(coord, self.p.defs)
                pts = nums(cn[1].get('point'))
            P = np.array(pts, float).reshape(-1, 3) if pts else np.zeros((0, 3))
            Ph = np.hstack([P, np.ones((len(P), 1))])
            W = (M @ Ph.T).T[:, :3] if len(P) else P
            idx = nums(f.get('coordIndex'))
            faces = split_index(idx)
            colors = None
            col = f.get('color')
            if isinstance(col, tuple):
                colors = nums(resolve(col, self.p.defs)[1].get('color'))
            self.out.append({'kind': typ, 'points': W, 'faces': faces, 'color': color,
                             'per_face_colors': colors, 'colorIndex': nums(f.get('colorIndex')),
                             'colorPerVertex': f.get('colorPerVertex'),
                             'matrix': M})
        elif typ in ('Sphere', 'Cone', 'Cylinder', 'Box', 'PointSet', 'ElevationGrid', 'Extrusion', 'Text'):
            self.p.notes.add(f'non-IndexedFaceSet geometry: {typ}')
            self.out.append({'kind': typ, 'points': np.zeros((0, 3)), 'faces': [], 'color': color, 'matrix': M})

def load(path):
    text = open(path, encoding='latin-1').read()
    header, toks = tokenize(text)
    p = Parser(toks)
    v1 = 'V1.0' in header
    p.v1 = v1
    nodes = p.parse_nodes()
    if v1:
        # VRML1: Coordinate3 sets state; handle simply
        geos = flatten_v1(nodes, p)
    else:
        geos = SceneFlattener(p).run(nodes)
    title = None
    for n in nodes:
        n = resolve(n, p.defs)
        if isinstance(n, tuple) and n[0] == 'WorldInfo':
            t = n[1].get('title')
            if isinstance(t, list) and t: title = t[0].strip('"')
    return {'header': header, 'title': title, 'geometries': geos, 'notes': sorted(p.notes)}

def flatten_v1(nodes, p):
    """Simple VRML 1.0 traversal with Separator state saving."""
    out = []
    def walk(nodes, M, state):
        for n in nodes:
            n = resolve(n, p.defs)
            if not isinstance(n, tuple) or not isinstance(n[1], dict): continue
            typ, f = n
            if typ in ('Separator', 'Group', 'Switch', 'WWWAnchor'):
                st = dict(state); MM = M.copy()
                kids = f.get('children', []) if 'children' in f else [v for v in []]
                # VRML1 children are the nodes inside; stored? our parser keeps fields only -> VRML1 nodes have no field names
                walk(state.get('_children', {}).get(id(n), []), MM, st)
            elif typ == 'Transform':
                state['M'] = M @ transform_matrix(f, True)
            elif typ == 'Coordinate3':
                state['pts'] = nums(f.get('point'))
            elif typ == 'Material':
                state['color'] = nums(f.get('diffuseColor'))[:3]
            elif typ in ('IndexedFaceSet', 'IndexedLineSet'):
                P = np.array(state.get('pts', []), float).reshape(-1, 3)
                MM = state.get('M', M)
                W = (MM @ np.hstack([P, np.ones((len(P), 1))]).T).T[:, :3] if len(P) else P
                out.append({'kind': typ, 'points': W, 'faces': split_index(nums(f.get('coordIndex'))), 'color': state.get('color'),
                            'per_face_colors': None, 'colorIndex': [], 'colorPerVertex': None, 'matrix': MM})
    walk(nodes, np.eye(4), {})
    if not out:
        p.notes.add('VRML1 file: parser fallback found no faces')
    return out
