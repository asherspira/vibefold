import * as THREE from 'three';
import type {
  MouthOverlapWarning,
  MultiverseGraph,
  WormholeEdge,
  WormholeMouthPlacement,
} from './wormholeMultiverse.ts';
import { TETRA_LOBE_AXES, type WormholeShapeId } from './wormholeSdf.ts';
import { getLoadedPolyhedron, isPolyhedronShape } from './polyhedra/polyhedronLibrary.ts';
import type { WormholeThemeColors } from './paletteTheme.ts';

function mergeLineGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  for (const g of geos) {
    const pos = g.getAttribute('position');
    if (pos) totalVerts += pos.count;
  }
  const merged = new Float32Array(totalVerts * 3);
  let offset = 0;
  for (const g of geos) {
    const pos = g.getAttribute('position');
    if (pos) {
      for (let i = 0; i < pos.count; i++) {
        merged[offset++] = pos.getX(i);
        merged[offset++] = pos.getY(i);
        merged[offset++] = pos.getZ(i);
      }
    }
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(merged, 3));
  return out;
}

function makeEdges(geo: THREE.BufferGeometry, threshold = 18): THREE.BufferGeometry {
  const edges = new THREE.EdgesGeometry(geo, threshold);
  geo.dispose();
  return edges;
}

function makeWire(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const wire = new THREE.WireframeGeometry(geo);
  geo.dispose();
  return wire;
}

function makePipeSegmentEdges(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  radius: number
): THREE.BufferGeometry {
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  const cyl = new THREE.CylinderGeometry(radius, radius, len, 14, 1, false);
  const angle = Math.atan2(dy, dx) - Math.PI * 0.5;
  cyl.rotateZ(angle);
  cyl.translate((ax + bx) * 0.5, (ay + by) * 0.5, 0);
  return makeEdges(cyl, 20);
}

function makeExtrudedCenteredEdges(
  shape: THREE.Shape,
  halfZ: number,
  curveSegments = 12
): THREE.BufferGeometry {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: halfZ * 2,
    bevelEnabled: false,
    curveSegments,
  });
  geo.translate(0, 0, -halfZ);
  return makeEdges(geo, 16);
}

function signedPow(v: number, p: number): number {
  return Math.sign(v) * Math.pow(Math.abs(v), p);
}

/**
 * Creates a wireframe LineSegments geometry matching wormholeSdf.ts proportions
 * at unit radius (scaled afterwards by [radius * sx, radius * sy, radius * sz]).
 */
function createUnitShapeWireframeGeometry(shape: WormholeShapeId): THREE.BufferGeometry {
  if (isPolyhedronShape(shape)) {
    const mesh = getLoadedPolyhedron(shape);
    if (mesh && mesh.faceEdges && mesh.faceEdges.length > 0) {
      const positions = new Float32Array(mesh.faceEdges.length);
      const scale = mesh.unitScale;
      for (let i = 0; i < mesh.faceEdges.length; i++) {
        positions[i] = mesh.faceEdges[i] * scale;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      return geo;
    }
    if (mesh && mesh.triangleCount > 0) {
      const positions = new Float32Array(mesh.triangleCount * 6 * 3);
      let w = 0;
      const scale = mesh.unitScale;
      for (let t = 0; t < mesh.triangleCount; t++) {
        const ids = [mesh.indices[t * 3], mesh.indices[t * 3 + 1], mesh.indices[t * 3 + 2], mesh.indices[t * 3]];
        for (let e = 0; e < 3; e++) {
          const a = ids[e] * 3;
          const b = ids[e + 1] * 3;
          positions[w++] = mesh.positions[a] * scale;
          positions[w++] = mesh.positions[a + 1] * scale;
          positions[w++] = mesh.positions[a + 2] * scale;
          positions[w++] = mesh.positions[b] * scale;
          positions[w++] = mesh.positions[b + 1] * scale;
          positions[w++] = mesh.positions[b + 2] * scale;
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      return geo;
    }
  }
  switch (shape) {
    case 1:
      return makeEdges(new THREE.BoxGeometry(2.4, 1.44, 1.8), 15);
    case 2:
      return makeEdges(new THREE.CylinderGeometry(0.85, 0.85, 2.9, 24, 2), 18);
    case 3:
      return makeWire(new THREE.TorusGeometry(1.0, 0.36, 10, 28));
    case 4:
      return makeEdges(new THREE.OctahedronGeometry(1.55, 0), 5);
    case 5: {
      const profile = [
        new THREE.Vector2(0.0001, -1.5),
        new THREE.Vector2(1.0, 0),
        new THREE.Vector2(0.0001, 1.5),
      ];
      return makeEdges(new THREE.LatheGeometry(profile, 20), 18);
    }
    case 6: {
      const y1 = 0.30;
      const y2 = 0.98;
      const r1 = 0.045;
      const r2 = 0.43;
      const sinA = (r2 - r1) / (y2 - y1);
      const alpha = Math.asin(sinA);
      const profile: THREE.Vector2[] = [];
      for (let i = 0; i <= 3; i++) {
        const theta = -Math.PI * 0.5 + (i / 3) * (Math.PI * 0.5 - alpha);
        profile.push(
          new THREE.Vector2(Math.max(r1 * Math.cos(theta), 0.0001), y1 + r1 * Math.sin(theta))
        );
      }
      for (let i = 0; i <= 6; i++) {
        const theta = -alpha + (i / 6) * (Math.PI * 0.5 + alpha);
        profile.push(
          new THREE.Vector2(Math.max(r2 * Math.cos(theta), 0.0001), y2 + r2 * Math.sin(theta))
        );
      }

      const unitWire = makeWire(new THREE.LatheGeometry(profile, 14));
      const basePos = unitWire.getAttribute('position');
      const vertsPerLobe = basePos.count;
      const merged = new Float32Array(vertsPerLobe * 3 * TETRA_LOBE_AXES.length);
      const upVec = new THREE.Vector3(0, 1, 0);
      const axisVec = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      const tmp = new THREE.Vector3();

      for (let l = 0; l < TETRA_LOBE_AXES.length; l++) {
        const [ax, ay, az] = TETRA_LOBE_AXES[l];
        axisVec.set(ax, ay, az).normalize();
        quat.setFromUnitVectors(upVec, axisVec);
        const offset = l * vertsPerLobe * 3;
        for (let i = 0; i < vertsPerLobe; i++) {
          tmp.set(basePos.getX(i), basePos.getY(i), basePos.getZ(i)).applyQuaternion(quat);
          merged[offset + i * 3] = tmp.x;
          merged[offset + i * 3 + 1] = tmp.y;
          merged[offset + i * 3 + 2] = tmp.z;
        }
      }
      unitWire.dispose();
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(merged, 3));
      return geo;
    }
    case 7: {
      // Tube / Washer: R=0.95, t=0.36 (outer 1.13, inner 0.77), hz=0.42
      const ring = new THREE.Shape();
      ring.absarc(0, 0, 1.13, 0, Math.PI * 2, false);
      const hole = new THREE.Path();
      hole.absarc(0, 0, 0.77, 0, Math.PI * 2, true);
      ring.holes.push(hole);
      return makeExtrudedCenteredEdges(ring, 0.42, 24);
    }
    case 8: {
      // Capped Torus: half-angle 2.15 rad around +Y, major 1.0, minor 0.32
      const arc = new THREE.TorusGeometry(1.0, 0.32, 8, 22, 4.3);
      arc.rotateZ(Math.PI * 0.5 - 2.15);
      return makeWire(arc);
    }
    case 9: {
      // Chain Link: le=0.48, r1=0.72, r2=0.28
      const topArc = new THREE.TorusGeometry(0.72, 0.28, 8, 14, Math.PI);
      topArc.translate(0, 0.48, 0);
      const botArc = new THREE.TorusGeometry(0.72, 0.28, 8, 14, Math.PI);
      botArc.rotateZ(Math.PI);
      botArc.translate(0, -0.48, 0);
      const leftBar = new THREE.CylinderGeometry(0.28, 0.28, 0.96, 8, 1, true);
      leftBar.translate(-0.72, 0, 0);
      const rightBar = new THREE.CylinderGeometry(0.28, 0.28, 0.96, 8, 1, true);
      rightBar.translate(0.72, 0, 0);
      return mergeLineGeometries([
        makeWire(topArc),
        makeWire(botArc),
        makeWire(leftBar),
        makeWire(rightBar),
      ]);
    }
    case 10: {
      // Hemisphere: r=1.15, h=0, shifted y=-0.35
      const pts: THREE.Vector2[] = [new THREE.Vector2(0.0001, -0.35), new THREE.Vector2(1.15, -0.35)];
      for (let i = 1; i <= 10; i++) {
        const a = (i / 10) * (Math.PI * 0.5);
        pts.push(new THREE.Vector2(Math.max(1.15 * Math.cos(a), 0.0001), -0.35 + 1.15 * Math.sin(a)));
      }
      return makeWire(new THREE.LatheGeometry(pts, 18));
    }
    case 11: {
      // Cut Sphere: r=1.15, h=0.28, shifted y=-0.62
      const a0 = Math.asin(0.28 / 1.15);
      const w = Math.sqrt(1.15 * 1.15 - 0.28 * 0.28);
      const pts: THREE.Vector2[] = [new THREE.Vector2(0.0001, 0.28 - 0.62), new THREE.Vector2(w, 0.28 - 0.62)];
      for (let i = 1; i <= 9; i++) {
        const a = a0 + (i / 9) * (Math.PI * 0.5 - a0);
        pts.push(new THREE.Vector2(Math.max(1.15 * Math.cos(a), 0.0001), -0.62 + 1.15 * Math.sin(a)));
      }
      return makeWire(new THREE.LatheGeometry(pts, 18));
    }
    case 12: {
      // Hollow Bowl: r=1.1, h=0.16, t=0.14, shifted y=+0.15 (keeps y <= h)
      const aRim = Math.asin(0.16 / 1.1);
      const rOut = 1.24;
      const rIn = 0.96;
      const pts: THREE.Vector2[] = [];
      for (let i = 0; i <= 9; i++) {
        const a = -Math.PI * 0.5 + (i / 9) * (aRim + Math.PI * 0.5);
        pts.push(new THREE.Vector2(Math.max(rOut * Math.cos(a), 0.0001), 0.15 + rOut * Math.sin(a)));
      }
      for (let i = 9; i >= 0; i--) {
        const a = -Math.PI * 0.5 + (i / 9) * (aRim + Math.PI * 0.5);
        pts.push(new THREE.Vector2(Math.max(rIn * Math.cos(a), 0.0001), 0.15 + rIn * Math.sin(a)));
      }
      return makeWire(new THREE.LatheGeometry(pts, 18));
    }
    case 13: {
      // Death Star: ra=1.1 minus rb=0.85 at x=0.95
      const ra = 1.1;
      const rb = 0.85;
      const d = 0.95;
      const a = (ra * ra - rb * rb + d * d) / (2 * d);
      const thetaOuter = Math.acos(a / ra);
      const thetaInner = Math.acos((d - a) / rb);
      const pts: THREE.Vector2[] = [];
      for (let i = 0; i <= 10; i++) {
        const ang = Math.PI - (i / 10) * (Math.PI - thetaOuter);
        pts.push(new THREE.Vector2(Math.max(ra * Math.sin(ang), 0.0001), ra * Math.cos(ang)));
      }
      for (let i = 1; i <= 6; i++) {
        const ang = thetaInner * (1 - i / 6);
        pts.push(new THREE.Vector2(Math.max(rb * Math.sin(ang), 0.0001), d - rb * Math.cos(ang)));
      }
      const lathe = new THREE.LatheGeometry(pts, 18);
      lathe.rotateZ(-Math.PI * 0.5); // revolve around +X
      return makeWire(lathe);
    }
    case 14: {
      // Solid Angle: half-aperture 0.65 rad, ra=1.35, shifted y=-0.58
      const alpha = 0.65;
      const ra = 1.35;
      const pts: THREE.Vector2[] = [new THREE.Vector2(0.0001, -0.58)];
      for (let i = 0; i <= 8; i++) {
        const a = alpha * (1 - i / 8);
        pts.push(new THREE.Vector2(Math.max(ra * Math.sin(a), 0.0001), -0.58 + ra * Math.cos(a)));
      }
      return makeWire(new THREE.LatheGeometry(pts, 16));
    }
    case 15:
      return makeWire(new THREE.CapsuleGeometry(0.55, 1.7, 5, 16));
    case 16: {
      // Round Cone along Y: y1=-0.75 r1=0.72, y2=0.75 r2=0.28
      const y1 = -0.75;
      const y2 = 0.75;
      const r1 = 0.72;
      const r2 = 0.28;
      const sinA = (r2 - r1) / (y2 - y1);
      const alpha = Math.asin(sinA);
      const pts: THREE.Vector2[] = [];
      for (let i = 0; i <= 6; i++) {
        const th = -Math.PI * 0.5 + (i / 6) * (Math.PI * 0.5 - alpha);
        pts.push(new THREE.Vector2(Math.max(r1 * Math.cos(th), 0.0001), y1 + r1 * Math.sin(th)));
      }
      for (let i = 0; i <= 5; i++) {
        const th = -alpha + (i / 5) * (Math.PI * 0.5 + alpha);
        pts.push(new THREE.Vector2(Math.max(r2 * Math.cos(th), 0.0001), y2 + r2 * Math.sin(th)));
      }
      return makeWire(new THREE.LatheGeometry(pts, 18));
    }
    case 17:
      return makeEdges(new THREE.CylinderGeometry(0.42, 0.95, 2.1, 22, 1), 18);
    case 18: {
      // Rounded Cylinder: ra=0.9, rb=0.25, h=1.15
      const ra = 0.9;
      const rb = 0.25;
      const h = 1.15;
      const rCore = ra - rb;
      const hCore = h - rb;
      const pts: THREE.Vector2[] = [new THREE.Vector2(0.0001, -h)];
      for (let i = 0; i <= 4; i++) {
        const a = -Math.PI * 0.5 + (i / 4) * (Math.PI * 0.5);
        pts.push(new THREE.Vector2(rCore + rb * Math.cos(a), -hCore + rb * Math.sin(a)));
      }
      for (let i = 0; i <= 4; i++) {
        const a = (i / 4) * (Math.PI * 0.5);
        pts.push(new THREE.Vector2(rCore + rb * Math.cos(a), hCore + rb * Math.sin(a)));
      }
      pts.push(new THREE.Vector2(0.0001, h));
      return makeEdges(new THREE.LatheGeometry(pts, 20), 22);
    }
    case 19: {
      // Round Box: outer (1.15, 0.85, 0.95), bevel 0.28
      const outer = makeEdges(new THREE.BoxGeometry(2.3, 1.7, 1.9), 15);
      const inner = makeEdges(new THREE.BoxGeometry(2.3 - 0.56, 1.7 - 0.56, 1.9 - 0.56), 15);
      return mergeLineGeometries([outer, inner]);
    }
    case 20: {
      // Box Frame: b=(1.05,1.05,1.05), e=0.18 => outer 2.10, inner cutout 1.74
      const outer = makeEdges(new THREE.BoxGeometry(2.1, 2.1, 2.1), 15);
      const inner = makeEdges(new THREE.BoxGeometry(1.74, 1.74, 1.74), 15);
      return mergeLineGeometries([outer, inner]);
    }
    case 21: {
      // Hex Prism along Z: apothem hx=0.98, hz=0.72
      const rCirc = 0.98 / (Math.sqrt(3) * 0.5);
      const hex = new THREE.Shape();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const x = rCirc * Math.cos(a);
        const y = rCirc * Math.sin(a);
        if (i === 0) hex.moveTo(x, y);
        else hex.lineTo(x, y);
      }
      hex.closePath();
      return makeExtrudedCenteredEdges(hex, 0.72, 1);
    }
    case 22: {
      // Tri Prism along Z: r=1.15, hz=0.72
      const k = Math.sqrt(3);
      const tri = new THREE.Shape();
      tri.moveTo(-1.15, -1.15 / k);
      tri.lineTo(1.15, -1.15 / k);
      tri.lineTo(0, (2 * 1.15) / k);
      tri.closePath();
      return makeExtrudedCenteredEdges(tri, 0.72, 1);
    }
    case 23: {
      // Rhombic Prism along Z: la=1.2, lb=0.75, hz=0.62, ra=0.08
      const rhomb = new THREE.Shape();
      rhomb.moveTo(1.28, 0);
      rhomb.lineTo(0, 0.83);
      rhomb.lineTo(-1.28, 0);
      rhomb.lineTo(0, -0.83);
      rhomb.closePath();
      return makeExtrudedCenteredEdges(rhomb, 0.62, 1);
    }
    case 24: {
      // Star Prism along Z: 5-pointed star, r=1.18, m=3.15, hz=0.62
      const n = 5;
      const rOut = 1.18;
      const an = Math.PI / n;
      const en = Math.PI / 3.15;
      // Inner vertex radius where adjacent star edges meet on angle an
      const rIn = (rOut * Math.sin(en)) / Math.sin(an + en);
      const star = new THREE.Shape();
      for (let i = 0; i < n * 2; i++) {
        const rad = i % 2 === 0 ? rOut : rIn;
        const ang = Math.PI * 0.5 - i * an;
        const x = rad * Math.cos(ang);
        const y = rad * Math.sin(ang);
        if (i === 0) star.moveTo(x, y);
        else star.lineTo(x, y);
      }
      star.closePath();
      return makeExtrudedCenteredEdges(star, 0.62, 1);
    }
    case 25: {
      // Square Pyramid: baseScale=1.8, hNorm=0.95 => base 1.8x1.8, height 1.71, shifted y=+0.1368
      const h = 1.8 * 0.95;
      const cone = new THREE.ConeGeometry(0.9 * Math.SQRT2, h, 4);
      cone.rotateY(Math.PI * 0.25);
      cone.translate(0, (0.5 - 0.42) * h, 0);
      return makeEdges(cone, 10);
    }
    case 26: {
      // Supertoroid: R=0.98, rt=0.36, n1=0.55, n2=0.55, hole along Z
      const R = 0.98;
      const rt = 0.36;
      const n1 = 0.55;
      const n2 = 0.55;
      const segU = 24;
      const segV = 10;
      const verts: number[] = [];
      const evalPt = (u: number, v: number): [number, number, number] => {
        const cv = signedPow(Math.cos(v), n2);
        const sv = signedPow(Math.sin(v), n2);
        const rad = R + rt * cv;
        const x = rad * signedPow(Math.cos(u), n1);
        const y = rad * signedPow(Math.sin(u), n1);
        const z = rt * sv;
        return [x, y, z];
      };
      for (let i = 0; i < segU; i++) {
        const u0 = (i / segU) * Math.PI * 2;
        const u1 = ((i + 1) / segU) * Math.PI * 2;
        for (let j = 0; j < segV; j++) {
          const v0 = (j / segV) * Math.PI * 2;
          const v1 = ((j + 1) / segV) * Math.PI * 2;
          const p00 = evalPt(u0, v0);
          const p10 = evalPt(u1, v0);
          const p01 = evalPt(u0, v1);
          verts.push(...p00, ...p10, ...p00, ...p01);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      return geo;
    }
    case 27: {
      // Faceted Gem: N=8, shifted y=-0.25, girdle=1.05, table=0.58, crown=0.38, pavilion=0.92
      const invCos = 1 / Math.cos(Math.PI / 8);
      const pts = [
        new THREE.Vector2(0.0001, -0.25 - 0.92),
        new THREE.Vector2(1.05 * invCos, -0.25),
        new THREE.Vector2(0.58 * invCos, -0.25 + 0.38),
        new THREE.Vector2(0.0001, -0.25 + 0.38),
      ];
      const lathe = new THREE.LatheGeometry(pts, 8);
      lathe.rotateY(Math.PI / 8);
      return makeEdges(lathe, 5);
    }
    case 28: {
      // Step Pyramid: 5 stacked boxes
      const tiers: THREE.BufferGeometry[] = [];
      const hStep = 0.16;
      const baseY = -0.8;
      for (let i = 0; i < 5; i++) {
        const w = 1.15 - i * 0.2;
        const cy = baseY + (2 * i + 1) * hStep;
        const box = new THREE.BoxGeometry(w * 2, hStep * 2, w * 2);
        box.translate(0, cy, 0);
        tiers.push(makeEdges(box, 15));
      }
      return mergeLineGeometries(tiers);
    }
    case 29: {
      // Pipe Elbow in XY plane: offset (-0.25, -0.25), L=1.2, rOut=0.42
      return mergeLineGeometries([
        makePipeSegmentEdges(-1.45, -0.25, -0.25, -0.25, 0.42),
        makePipeSegmentEdges(-0.25, -0.25, -0.25, 0.95, 0.42),
      ]);
    }
    case 30: {
      // Pipe T-Joint in XY plane: offset (0, -0.22), L=1.2, rOut=0.40
      return mergeLineGeometries([
        makePipeSegmentEdges(-1.2, -0.22, 1.2, -0.22, 0.4),
        makePipeSegmentEdges(0, -0.22, 0, 0.98, 0.4),
      ]);
    }
    case 31: {
      // Pipe Y-Joint in XY plane: L=1.18, rOut=0.38
      const d = 1.18 * Math.SQRT1_2;
      return mergeLineGeometries([
        makePipeSegmentEdges(0, -1.18, 0, 0, 0.38),
        makePipeSegmentEdges(0, 0, d, d, 0.38),
        makePipeSegmentEdges(0, 0, -d, d, 0.38),
      ]);
    }
    case 32: {
      // Pipe Cross in XY plane: L=1.2, rOut=0.38
      return mergeLineGeometries([
        makePipeSegmentEdges(-1.2, 0, 1.2, 0, 0.38),
        makePipeSegmentEdges(0, -1.2, 0, 1.2, 0.38),
      ]);
    }
    case 33: {
      // Spur Gear: 10 teeth, rRoot=0.74, rTip=1.06, rBore=0.30, hz=0.28
      const N = 10;
      const sector = (Math.PI * 2) / N;
      const gear = new THREE.Shape();
      for (let i = 0; i < N; i++) {
        const a0 = i * sector;
        const aBaseL = a0 - 0.18;
        const aTipL = a0 - 0.07;
        const aTipR = a0 + 0.07;
        const aBaseR = a0 + 0.18;
        const p0x = 0.74 * Math.cos(aBaseL);
        const p0y = 0.74 * Math.sin(aBaseL);
        if (i === 0) gear.moveTo(p0x, p0y);
        else gear.lineTo(p0x, p0y);
        gear.lineTo(1.06 * Math.cos(aTipL), 1.06 * Math.sin(aTipL));
        gear.lineTo(1.06 * Math.cos(aTipR), 1.06 * Math.sin(aTipR));
        gear.lineTo(0.74 * Math.cos(aBaseR), 0.74 * Math.sin(aBaseR));
      }
      gear.closePath();
      const bore = new THREE.Path();
      bore.absarc(0, 0, 0.3, 0, Math.PI * 2, true);
      gear.holes.push(bore);
      return makeExtrudedCenteredEdges(gear, 0.28, 12);
    }
    case 0:
    default:
      return makeWire(new THREE.SphereGeometry(1.0, 18, 12));
  }
}

/**
 * Builds a small orientation crosshair (+Z portal forward & +Y up tick)
 * so rotating a mouth's Yaw/Pitch/Roll is immediately readable in 3D space.
 */
function createOrientationAxisGeometry(): THREE.BufferGeometry {
  const positions = new Float32Array([
    // +Z forward axis
    0, 0, 0,
    0, 0, 1.45,
    // Arrowhead on +Z
    0, 0, 1.45,
    0.14, 0, 1.22,
    0, 0, 1.45,
    -0.14, 0, 1.22,
    // +Y up indicator
    0, 0, 0,
    0, 0.7, 0,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  return geo;
}

export function disposeOverlayGroup(group: THREE.Group): void {
  group.traverse((obj) => {
    if (
      obj instanceof THREE.Line ||
      obj instanceof THREE.LineSegments ||
      obj instanceof THREE.Mesh
    ) {
      obj.geometry.dispose();
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) m.dispose();
      } else {
        obj.material.dispose();
      }
    }
  });
  group.clear();
}

export interface OverlayKeyframeMarker {
  position: readonly [number, number, number];
  isStart: boolean;
  isEnd: boolean;
}

export interface OverlaySyncParams {
  graph: MultiverseGraph;
  activeUniverseIndex: number;
  selectedWormholeId: string | null;
  selectedEnd?: 'A' | 'B' | null;
  overlaps: readonly MouthOverlapWarning[];
  /** Optional sampled camera trajectory polylines inside the active universe. */
  cameraPathPolylines?: ReadonlyArray<ReadonlyArray<readonly [number, number, number]>>;
  /** Optional camera keyframe positions inside the active universe. */
  keyframeMarkers?: readonly OverlayKeyframeMarker[];
  /** Optional theme palette colors for 3D wireframes, orientation axes, and camera paths. */
  palette?: WormholeThemeColors['overlay3d'];
}

/**
 * Rebuilds the translucent 3D wireframe placement overlay for all wormhole mouths
 * residing in the observer's active universe.
 *
 * Uses depthTest: false so cages draw cleanly over the raymarched full-screen quad
 * without requiring a depth buffer or altering shader rendering.
 */
export function syncWormholeOverlayGroup(
  group: THREE.Group,
  params: OverlaySyncParams
): void {
  disposeOverlayGroup(group);

  const universe = params.graph.universes[params.activeUniverseIndex];
  if (!universe) return;

  // Track which (wormholeId, end) pairs are currently flagged as overlapping
  const overlappingKeys = new Set<string>();
  for (const w of params.overlaps) {
    if (w.universeId === universe.id) {
      overlappingKeys.add(`${w.wormholeAId}:${w.endA}`);
      overlappingKeys.add(`${w.wormholeBId}:${w.endB}`);
    }
  }

  const addMouthWireframe = (wh: WormholeEdge, end: 'A' | 'B', mouth: WormholeMouthPlacement) => {
    const key = `${wh.id}:${end}`;
    const isOverlapping = overlappingKeys.has(key);
    const isSelected =
      params.selectedWormholeId === wh.id &&
      (!params.selectedEnd || params.selectedEnd === end);
    const isSameWormholeOtherEnd =
      params.selectedWormholeId === wh.id && params.selectedEnd && params.selectedEnd !== end;

    const pal = params.palette;
    const color = isOverlapping
      ? (pal?.overlap ?? 0xfb7185) // Rose warning
      : isSelected
        ? (pal?.selected ?? 0xf0abfc) // Bright fuchsia selected
        : isSameWormholeOtherEnd
          ? (pal?.partner ?? 0xc084fc) // Soft violet partner mouth in same universe
          : (pal?.normal ?? 0x38bdf8); // Calm cyan

    const opacity = isOverlapping ? 0.92 : isSelected ? 0.85 : isSameWormholeOtherEnd ? 0.65 : 0.42;

    const holder = new THREE.Group();
    holder.userData = { wormholeId: wh.id, end };
    holder.position.set(mouth.position[0], mouth.position[1], mouth.position[2]);
    holder.quaternion.set(
      mouth.quaternion[0],
      mouth.quaternion[1],
      mouth.quaternion[2],
      mouth.quaternion[3]
    ).normalize();

    const r = Math.max(wh.radius, 0.05);
    const sx = Math.max(wh.scale[0], 0.05);
    const sy = Math.max(wh.scale[1], 0.05);
    const sz = Math.max(wh.scale[2], 0.05);

    const wireGeo = createUnitShapeWireframeGeometry(wh.shape);
    const wireMat = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthTest: false,
      depthWrite: false,
    });
    const wireLines = new THREE.LineSegments(wireGeo, wireMat);
    wireLines.scale.set(r * sx, r * sy, r * sz);
    wireLines.renderOrder = isOverlapping ? 30 : isSelected ? 20 : 10;
    holder.add(wireLines);

    // Local orientation arrow scaled to uniform radius so it's readable without distortion
    const axisGeo = createOrientationAxisGeometry();
    const axisMat = new THREE.LineBasicMaterial({
      color: isOverlapping
        ? (pal?.axisOverlap ?? 0xfda4af)
        : isSelected
          ? (pal?.axisSelected ?? 0xfef08a)
          : (pal?.axisNormal ?? 0x94a3b8),
      transparent: true,
      opacity: isSelected || isOverlapping ? 0.9 : 0.45,
      depthTest: false,
      depthWrite: false,
    });
    const axisLines = new THREE.LineSegments(axisGeo, axisMat);
    const axisScale = Math.max(0.45, r * Math.max(sx, sy, sz) * 0.85);
    axisLines.scale.setScalar(axisScale);
    axisLines.renderOrder = isOverlapping ? 31 : isSelected ? 21 : 11;
    holder.add(axisLines);

    group.add(holder);
  };

  for (const wh of params.graph.wormholes) {
    if (wh.mouthA.universeId === universe.id) {
      addMouthWireframe(wh, 'A', wh.mouthA);
    }
    if (wh.mouthB.universeId === universe.id) {
      addMouthWireframe(wh, 'B', wh.mouthB);
    }
  }

  // Stage 4: Camera trajectory preview curve inside the active universe
  if (params.cameraPathPolylines && params.cameraPathPolylines.length > 0) {
    for (const poly of params.cameraPathPolylines) {
      if (poly.length < 2) continue;
      const flat = new Float32Array(poly.length * 3);
      for (let i = 0; i < poly.length; i++) {
        flat[i * 3] = poly[i][0];
        flat[i * 3 + 1] = poly[i][1];
        flat[i * 3 + 2] = poly[i][2];
      }
      const lineGeo = new THREE.BufferGeometry();
      lineGeo.setAttribute('position', new THREE.BufferAttribute(flat, 3));
      const lineMat = new THREE.LineBasicMaterial({
        color: params.palette?.cameraPath ?? 0xfacc15,
        transparent: true,
        opacity: 0.85,
        depthTest: false,
        depthWrite: false,
      });
      const line = new THREE.Line(lineGeo, lineMat);
      line.renderOrder = 35;
      group.add(line);
    }
  }

  // Stage 4: Keyframe waypoint diamond markers inside the active universe
  if (params.keyframeMarkers && params.keyframeMarkers.length > 0) {
    for (const marker of params.keyframeMarkers) {
      const oct = new THREE.OctahedronGeometry(0.16, 0);
      const edges = new THREE.EdgesGeometry(oct, 5);
      oct.dispose();
      const color = marker.isStart
        ? (params.palette?.keyframeStart ?? 0x34d399)
        : marker.isEnd
          ? (params.palette?.keyframeEnd ?? 0xf472b6)
          : (params.palette?.keyframeMid ?? 0xfacc15);
      const mat = new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity: 0.95,
        depthTest: false,
        depthWrite: false,
      });
      const diamond = new THREE.LineSegments(edges, mat);
      diamond.position.set(marker.position[0], marker.position[1], marker.position[2]);
      diamond.renderOrder = 40;
      group.add(diamond);
    }
  }
}

const _pickRaycaster = new THREE.Raycaster();
const _pickNdc = new THREE.Vector2();
const _pickInvQuat = new THREE.Quaternion();
const _pickLocalOrigin = new THREE.Vector3();
const _pickLocalDir = new THREE.Vector3();
const _pickCenter = new THREE.Vector3();

/**
 * Picks the nearest wormhole mouth cage in the active universe intersected by a screen-space NDC ray.
 * Used when 3D Guides are enabled so tapping a 3D cage selects that mouth.
 */
export function pickMouthCageFromNdc(
  ndcX: number,
  ndcY: number,
  camera: THREE.Camera,
  graph: MultiverseGraph,
  activeUniverseIndex: number
): { wormholeId: string; end: 'A' | 'B' } | null {
  const universe = graph.universes[activeUniverseIndex];
  if (!universe) return null;

  _pickNdc.set(ndcX, ndcY);
  _pickRaycaster.setFromCamera(_pickNdc, camera);
  const rayOrigin = _pickRaycaster.ray.origin;
  const rayDir = _pickRaycaster.ray.direction;

  let bestT = Number.POSITIVE_INFINITY;
  let bestHit: { wormholeId: string; end: 'A' | 'B' } | null = null;

  const testMouth = (wh: WormholeEdge, end: 'A' | 'B', mouth: WormholeMouthPlacement) => {
    _pickCenter.set(mouth.position[0], mouth.position[1], mouth.position[2]);
    _pickInvQuat
      .set(mouth.quaternion[0], mouth.quaternion[1], mouth.quaternion[2], mouth.quaternion[3])
      .normalize()
      .invert();

    const r = Math.max(wh.radius, 0.15);
    const sx = Math.max(wh.scale[0], 0.1) * r;
    const sy = Math.max(wh.scale[1], 0.1) * r;
    const sz = Math.max(wh.scale[2], 0.1) * r;

    _pickLocalOrigin.copy(rayOrigin).sub(_pickCenter).applyQuaternion(_pickInvQuat);
    _pickLocalOrigin.set(_pickLocalOrigin.x / sx, _pickLocalOrigin.y / sy, _pickLocalOrigin.z / sz);

    _pickLocalDir.copy(rayDir).applyQuaternion(_pickInvQuat);
    _pickLocalDir.set(_pickLocalDir.x / sx, _pickLocalDir.y / sy, _pickLocalDir.z / sz);

    // Intersect against a generous unit-shape bounding sphere (r = 1.25) for comfortable touch tapping
    const boundR = 1.25;
    const a = _pickLocalDir.dot(_pickLocalDir);
    if (a < 1e-8) return;
    const b = 2 * _pickLocalOrigin.dot(_pickLocalDir);
    const c = _pickLocalOrigin.dot(_pickLocalOrigin) - boundR * boundR;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return;

    const sqrtDisc = Math.sqrt(disc);
    let t = (-b - sqrtDisc) / (2 * a);
    if (t < 0) t = (-b + sqrtDisc) / (2 * a);
    if (t >= 0 && t < bestT) {
      bestT = t;
      bestHit = { wormholeId: wh.id, end };
    }
  };

  for (const wh of graph.wormholes) {
    if (wh.mouthA.universeId === universe.id) testMouth(wh, 'A', wh.mouthA);
    if (wh.mouthB.universeId === universe.id) testMouth(wh, 'B', wh.mouthB);
  }

  return bestHit;
}

export interface OverlayWireframeExportItem {
  wormholeId: string;
  wormholeName: string;
  end: 'A' | 'B';
  /** Pairs of world-space endpoints [ax, ay, az, bx, by, bz] for the 3D shape cage. */
  cageSegments: Array<[number, number, number, number, number, number]>;
  /** Pairs of world-space endpoints for the mouth's local orientation axis arrow. */
  axisSegments: Array<[number, number, number, number, number, number]>;
}

/**
 * Extracts world-space 3D wireframe cage & orientation axis segments for every
 * wormhole mouth residing in `activeUniverseIndex` (for vector SVG projection).
 */
export function extractUniverseWireframeSegments(
  graph: MultiverseGraph,
  activeUniverseIndex: number
): OverlayWireframeExportItem[] {
  const universe = graph.universes[activeUniverseIndex];
  if (!universe) return [];

  const items: OverlayWireframeExportItem[] = [];
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const mat = new THREE.Matrix4();

  const extractGeo = (
    geo: THREE.BufferGeometry,
    matrix: THREE.Matrix4
  ): Array<[number, number, number, number, number, number]> => {
    const out: Array<[number, number, number, number, number, number]> = [];
    const attr = geo.getAttribute('position');
    if (attr) {
      for (let i = 0; i + 1 < attr.count; i += 2) {
        tmpA.set(attr.getX(i), attr.getY(i), attr.getZ(i)).applyMatrix4(matrix);
        tmpB.set(attr.getX(i + 1), attr.getY(i + 1), attr.getZ(i + 1)).applyMatrix4(matrix);
        out.push([tmpA.x, tmpA.y, tmpA.z, tmpB.x, tmpB.y, tmpB.z]);
      }
    }
    geo.dispose();
    return out;
  };

  const processMouth = (wh: WormholeEdge, end: 'A' | 'B', mouth: WormholeMouthPlacement) => {
    const r = Math.max(wh.radius, 0.05);
    const sx = Math.max(wh.scale[0], 0.05);
    const sy = Math.max(wh.scale[1], 0.05);
    const sz = Math.max(wh.scale[2], 0.05);

    pos.set(mouth.position[0], mouth.position[1], mouth.position[2]);
    quat
      .set(mouth.quaternion[0], mouth.quaternion[1], mouth.quaternion[2], mouth.quaternion[3])
      .normalize();
    scale.set(r * sx, r * sy, r * sz);
    mat.compose(pos, quat, scale);

    const cageSegments = extractGeo(createUnitShapeWireframeGeometry(wh.shape), mat);

    const axisScale = Math.max(0.45, r * Math.max(sx, sy, sz) * 0.85);
    scale.set(axisScale, axisScale, axisScale);
    mat.compose(pos, quat, scale);
    const axisSegments = extractGeo(createOrientationAxisGeometry(), mat);

    items.push({
      wormholeId: wh.id,
      wormholeName: wh.name,
      end,
      cageSegments,
      axisSegments,
    });
  };

  for (const wh of graph.wormholes) {
    if (wh.mouthA.universeId === universe.id) processMouth(wh, 'A', wh.mouthA);
    if (wh.mouthB.universeId === universe.id) processMouth(wh, 'B', wh.mouthB);
  }

  return items;
}

export interface ExplorerParticleTrailLike {
  colorIndex: number;
  trail: readonly { x: number; y: number; z: number; universeIdx: number }[];
}

const TRAIL_COLORS_RGB01: readonly [number, number, number][] = [
  [0.22, 0.74, 0.97],
  [0.98, 0.75, 0.14],
  [0.20, 0.83, 0.60],
  [0.98, 0.44, 0.52],
  [0.75, 0.52, 0.99],
  [0.98, 0.45, 0.09],
];

const MAX_TRAIL_SEGMENTS = 48 * 72;

export interface ExplorerParticleTrailsHandle {
  lines: THREE.LineSegments;
  positions: Float32Array;
  colors: Float32Array;
  dispose: () => void;
}

/**
 * Pre-allocates a reusable vertex-colored LineSegments object for 3D particle trajectory
 * trails in the observer's current universe (zero per-frame GPU/JS allocation).
 */
export function createWormholeParticleTrailsHandle(): ExplorerParticleTrailsHandle {
  const maxVerts = MAX_TRAIL_SEGMENTS * 2;
  const positions = new Float32Array(maxVerts * 3);
  const colors = new Float32Array(maxVerts * 3);
  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const colAttr = new THREE.BufferAttribute(colors, 3);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('color', colAttr);
  geometry.setDrawRange(0, 0);

  const material = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.72,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const lines = new THREE.LineSegments(geometry, material);
  lines.frustumCulled = false;
  lines.renderOrder = 2;

  return {
    lines,
    positions,
    colors,
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}

/**
 * Updates the pre-allocated 3D trail buffers for all particles currently in
 * `activeUniverseIndex`, breaking cleanly across wormhole portal jumps.
 */
export function syncWormholeParticleTrails(
  handle: ExplorerParticleTrailsHandle,
  particles: readonly ExplorerParticleTrailLike[],
  activeUniverseIndex: number,
  isDarkTheme: boolean
): number {
  const { positions, colors, lines } = handle;
  const mat = lines.material as THREE.LineBasicMaterial;
  const desiredBlending = isDarkTheme ? THREE.AdditiveBlending : THREE.NormalBlending;
  if (mat.blending !== desiredBlending) {
    mat.blending = desiredBlending;
    mat.opacity = isDarkTheme ? 0.72 : 0.65;
    mat.needsUpdate = true;
  }

  let vertCount = 0;
  const maxVerts = MAX_TRAIL_SEGMENTS * 2;

  for (let pIdx = 0; pIdx < particles.length; pIdx++) {
    const p = particles[pIdx];
    const trail = p.trail;
    const len = trail.length;
    if (len < 2) continue;

    const paletteIdx =
      ((Math.floor(p.colorIndex) % TRAIL_COLORS_RGB01.length) + TRAIL_COLORS_RGB01.length) %
      TRAIL_COLORS_RGB01.length;
    const [baseR, baseG, baseB] = TRAIL_COLORS_RGB01[paletteIdx];

    for (let i = 1; i < len; i++) {
      if (vertCount + 2 > maxVerts) break;
      const a = trail[i - 1];
      const b = trail[i];
      if (a.universeIdx !== activeUniverseIndex || b.universeIdx !== activeUniverseIndex) continue;

      const t0 = (i - 1) / (len - 1);
      const t1 = i / (len - 1);
      const f0 = isDarkTheme ? t0 * t0 * 0.85 : 0.25 + t0 * 0.75;
      const f1 = isDarkTheme ? t1 * t1 * 0.95 : 0.25 + t1 * 0.75;

      const pOff = vertCount * 3;
      positions[pOff + 0] = a.x;
      positions[pOff + 1] = a.y;
      positions[pOff + 2] = a.z;
      positions[pOff + 3] = b.x;
      positions[pOff + 4] = b.y;
      positions[pOff + 5] = b.z;

      colors[pOff + 0] = baseR * f0;
      colors[pOff + 1] = baseG * f0;
      colors[pOff + 2] = baseB * f0;
      colors[pOff + 3] = baseR * f1;
      colors[pOff + 4] = baseG * f1;
      colors[pOff + 5] = baseB * f1;

      vertCount += 2;
    }
  }

  const posAttr = lines.geometry.getAttribute('position') as THREE.BufferAttribute;
  const colAttr = lines.geometry.getAttribute('color') as THREE.BufferAttribute;
  posAttr.needsUpdate = true;
  colAttr.needsUpdate = true;
  lines.geometry.setDrawRange(0, vertCount);
  lines.visible = vertCount > 0;
  return vertCount;
}

