/**
 * Polyhedron geometry derived from George W. Hart's Virtual Polyhedra
 * (georgehart.com/virtual-polyhedra), used under its noncommercial terms.
 * See ATTRIBUTION.md.
 */

export type PolyhedronGlueMode = 'mirror-xy' | 'radial-star' | 'approximate';
export type PolyhedronGridKind = 'integer' | 'scaled';
export type PolyhedronSeverity = 'ok' | 'minor' | 'major';
export type PolyhedronSdfSign = 'winding' | 'shell' | 'none';

export interface PolyhedronQuality {
  grid: PolyhedronGridKind;
  grid_note: string;
  glue: PolyhedronGlueMode;
  glue_note: string;
  mirror_planes: number;
  flags: string[];
  severity: PolyhedronSeverity;
  components: number;
  boundary_edges: number;
  non_manifold_edges: number;
}

export interface PolyhedronIndexAttribution {
  author: string;
  title: string;
  collection?: string;
  url: string;
  terms_url: string;
  licenseNote: string;
  terms?: string;
  notice?: string;
  derived?: string;
}

export interface PolyhedronIndexModel {
  slug: string;
  name: string;
  category: string;
  source_url: string;
  integer: boolean;
  glueMode: PolyhedronGlueMode;
  closed: boolean;
  manifold: boolean;
  sdfCapable: boolean;
  sdfSign: PolyhedronSdfSign;
  unavailableReason: string | null;
  vertices: number;
  faces: number;
  circumradius: number;
  shapeId: number;
  quality: PolyhedronQuality;
}

export interface PolyhedronIndex {
  schema: number;
  count: number;
  shapeIdBase: number;
  attribution: PolyhedronIndexAttribution;
  summary: {
    integer_grid: string[];
    needs_radial_glue: string[];
    needs_approximate_glue: string[];
    quality_major: string[];
    quality_minor: string[];
    flag_legend: Record<string, string>;
  };
  sdfNotes?: Record<string, string>;
  models: PolyhedronIndexModel[];
}

export interface PackedPolyhedronModel {
  schema: number;
  slug: string;
  name: string;
  category: string;
  source_url: string;
  attribution: string;
  integer: boolean;
  glueMode: PolyhedronGlueMode;
  closed: boolean;
  manifold: boolean;
  sdfCapable: boolean;
  sdfSign: PolyhedronSdfSign;
  circumradius: number;
  quality: PolyhedronQuality;
  vertices: number[][];
  faces: number[][];
}

export interface PolyhedronBvhNode {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  left: number;
  right: number;
  start: number;
  count: number;
}

export interface LoadedPolyhedron {
  meta: PolyhedronIndexModel;
  positions: Float32Array;
  indices: Uint32Array;
  triangleCount: number;
  circumradius: number;
  unitScale: number;
  shellThickness: number;
  sdfSign: PolyhedronSdfSign;
  glueMode: PolyhedronGlueMode;
  bvhNodes: PolyhedronBvhNode[];
  bvhOrder: Uint32Array;
  radialMap: Float32Array | null;
  radialFaceSize: number;
  /** Outward unit half-space planes [nx, ny, nz, d, ...] for closed convex solids or convex unions. */
  convexPlanes: Float32Array | null;
  convexPlaneCount: number;
  /** Plane count per convex component (length 1 for single convex solid, 2..32 for convex compounds). */
  convexComponentSizes: Uint16Array | null;
  /** True when all convex plane offsets d > 0 (exact analytical ray-surface distance r(d)). */
  convexOriginInside: boolean;
  /** Deduplicated polygon boundary edge segments [ax,ay,az, bx,by,bz, ...] for clean wireframes. */
  faceEdges: Float32Array | null;
}

export const HART_VP_URL = 'https://www.georgehart.com/virtual-polyhedra/vp.html';
export const HART_COPYRIGHT_URL = 'https://www.georgehart.com/virtual-polyhedra/copyright.html';
export const HART_CREDIT_CAPTION = "Polyhedra from George W. Hart's Virtual Polyhedra";
export const POLYHEDRON_ASSET_ROOT = '/assets/polyhedra';
export const RADIAL_FACE_SIZE = 32;
